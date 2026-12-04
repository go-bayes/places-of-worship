// the map's service worker (apps/map-sw.js), run against a fake cache store
// and network: a cached tile is read without being removed, a first offline
// reload gets the page from the cache, a failed or refused response is never
// kept, a full cache gives up its oldest entries first, the withdrawal switch
// unregisters the worker and empties its caches, a portal page, a sign-in
// or any request with credentials is left to the network, the basemap's
// glyph files are kept in their own bounded cache, and the last country
// pages opened keep their page and files past the caps
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const source = fs.readFileSync(path.join(__dirname, "..", "map-sw.js"), "utf8");
const ORIGIN = "https://example.test";
let checks = 0;

function fakeCaches() {
  const stores = new Map();
  const keyOf = (request) => (typeof request === "string" ? request : request.url);
  class FakeCache {
    constructor() { this.entries = []; }
    async match(request) {
      const hit = this.entries.find((e) => e.key === keyOf(request));
      return hit ? hit.response.clone() : undefined;
    }
    async put(request, response) {
      const key = keyOf(request);
      this.entries = this.entries.filter((e) => e.key !== key);
      this.entries.push({ key, response: response.clone() });
    }
    async delete(request) {
      const before = this.entries.length;
      this.entries = this.entries.filter((e) => e.key !== keyOf(request));
      return this.entries.length < before;
    }
    async keys() { return this.entries.map((e) => new Request(e.key)); }
  }
  return {
    stores,
    async open(name) {
      if (!stores.has(name)) stores.set(name, new FakeCache());
      return stores.get(name);
    },
    async keys() { return [...stores.keys()]; },
    async delete(name) { return stores.delete(name); },
    async has(name) { return stores.has(name); }
  };
}

function load({ network, clientUrls = {} } = {}) {
  const listeners = {};
  const calls = [];
  const registration = { unregistered: false, async unregister() { this.unregistered = true; return true; } };
  const caches = fakeCaches();
  const self = {
    location: new URL(`${ORIGIN}/apps/map-sw.js`),
    registration,
    addEventListener(type, fn) { listeners[type] = fn; },
    skipWaiting: async () => {},
    clients: {
      claim: async () => {},
      get: async (id) => (clientUrls[id] ? { url: clientUrls[id] } : undefined)
    }
  };
  const fetch = async (request, init) => {
    const url = typeof request === "string" ? request : request.url;
    calls.push(url);
    return network(url, init);
  };
  const sandbox = { self, caches, fetch, Request, Response, Headers, URL, console, setTimeout, clearTimeout, Promise };
  vm.createContext(sandbox);
  vm.runInContext(source, sandbox);
  const run = async (url, opts = {}) => {
    const waits = [];
    let responded = null;
    const request = new Request(url, { method: opts.method || "GET", headers: opts.headers || {} });
    Object.defineProperty(request, "mode", { value: opts.navigate ? "navigate" : "cors" });
    const event = {
      request,
      clientId: opts.clientId || "",
      respondWith(p) { responded = Promise.resolve(p); },
      waitUntil(p) { waits.push(Promise.resolve(p).catch(() => {})); }
    };
    listeners.fetch(event);
    const response = responded ? await responded : null;
    await Promise.all(waits);
    return { response, handled: Boolean(responded) };
  };
  const lifecycle = async (type, data, extra = {}) => {
    const waits = [];
    listeners[type]({ ...extra, data, waitUntil(p) { waits.push(Promise.resolve(p)); } });
    await Promise.all(waits);
  };
  return { listeners, calls, caches, registration, run, lifecycle, api: self.__powMapSw };
}
const ok = (body, type = "text/plain") => new Response(body, { status: 200, headers: { "Content-Type": type } });
const tile = (n) => `https://tiles.placemap.org/places-v2-20260901-grid/14/${n}/9.pbf`;
const page = `${ORIGIN}/apps/regions/nz/index.html`;
const entries = async (t, kind) => {
  const name = (await t.caches.keys()).find((n) => n.includes(kind));
  return name ? (await (await t.caches.open(name)).keys()).map((r) => r.url) : [];
};

(async () => {
  // 1. a cached tile is read from the cache, and the read leaves it there
  {
    let online = true;
    const t = load({ network: async () => { if (!online) throw new TypeError("offline"); return ok("tile"); }, clientUrls: { c: page } });
    await t.run(tile(1), { clientId: "c" });
    online = false;
    const again = await t.run(tile(1), { clientId: "c" });
    assert.equal(await again.response.text(), "tile", "the second read comes from the cache");
    assert.deepEqual(await entries(t, "places"), [tile(1)], "reading a cached tile does not remove it");
    const third = await t.run(tile(1), { clientId: "c" });
    assert.equal(await third.response.text(), "tile", "and it is there to read again");
    assert.equal(t.calls.filter((u) => u === tile(1)).length, 1, "the network was asked once");
    checks += 4;
  }
  // 2. a first offline reload: the page and its versioned script, kept when
  // the page warmed the cache on its first visit, are served from the cache
  {
    let online = true;
    const script = `${ORIGIN}/apps/regions/_shared/region-map.js?v=20261203f`;
    const t = load({ network: async (url) => {
      if (!online) throw new TypeError("offline");
      return url === page ? ok("<!doctype html><title>map</title>", "text/html") : ok("// script", "text/javascript");
    } });
    await t.lifecycle("message", { type: "warm", urls: [page, script, `${ORIGIN}/apps/regions/nz/verification.html`] });
    assert.ok((await entries(t, "shell")).includes(page), "the page is kept on its first visit");
    assert.ok(!(await entries(t, "shell")).some((u) => u.includes("verification")), "a portal page is never kept");
    online = false;
    const reload = await t.run(page, { navigate: true });
    assert.match(await reload.response.text(), /<title>map<\/title>/, "the offline reload gets the kept page");
    const js = await t.run(script, { clientId: "" });
    assert.equal(await js.response.text(), "// script", "and its versioned script");
    checks += 4;
  }
  // 3. a failed or refused response is passed on and never kept
  {
    const t = load({ network: async (url) => (url.includes("/404/") ? new Response("no", { status: 404 }) : url.includes("/500/") ? new Response("err", { status: 500 }) : url.includes("/204/") ? new Response(null, { status: 204 }) : ok("x")), clientUrls: { c: page } });
    await t.run("https://tiles.placemap.org/places-v2-20260901-grid/204/1/1.pbf", { clientId: "c" });
    assert.deepEqual(await entries(t, "places"), ["https://tiles.placemap.org/places-v2-20260901-grid/204/1/1.pbf"], "an empty tile (204) is a complete answer and is kept");
    (await t.caches.open(t.api.CACHES.places)).entries = [];
    const missing = await t.run("https://tiles.placemap.org/places-v2-20260901-grid/404/1/1.pbf", { clientId: "c" });
    assert.equal(missing.response.status, 404, "the page sees the 404");
    await t.run("https://api.maptiler.com/tiles/v3/500/1/1.pbf?key=k", { clientId: "c" });
    assert.deepEqual(await entries(t, "places"), [], "a 404 tile is not kept");
    assert.deepEqual(await entries(t, "basemap"), [], "a 500 basemap tile is not kept");
    const t2 = load({ network: async () => new Response("oops", { status: 503 }) });
    await t2.run(page, { navigate: true });
    assert.deepEqual(await entries(t2, "shell"), [], "a page that answered 503 is not kept");
    assert.equal(t.api.cacheable({ ok: true, status: 200, type: "opaque", headers: new Headers() }), false, "an opaque response is not kept");
    assert.equal(t.api.cacheable(new Response("x", { status: 200, headers: { "Cache-Control": "no-store" } })), false, "a no-store response is not kept");
    checks += 6;
  }
  // 4. a full cache gives up its oldest entries first
  {
    const t = load({ network: async () => ok("tile"), clientUrls: { c: page } });
    t.api.CAPS.places = 3;
    for (const n of [1, 2, 3, 4, 5]) await t.run(tile(n), { clientId: "c" });
    assert.deepEqual(await entries(t, "places"), [tile(3), tile(4), tile(5)], "the cap keeps the newest three, oldest out first");
    await t.run(tile(3), { clientId: "c" });
    assert.deepEqual(await entries(t, "places"), [tile(3), tile(4), tile(5)], "a read does not reorder or evict");
    checks += 2;
  }
  // 5. the withdrawal switch: the worker unregisters itself and empties its
  // caches, and from then on leaves every request to the network
  {
    let enabled = true;
    const t = load({ network: async (url) => (url.endsWith("/apps/sw-switch.json") ? ok(JSON.stringify({ enabled }), "application/json") : ok("x")), clientUrls: { c: page } });
    await t.run(tile(1), { clientId: "c" });
    assert.equal((await entries(t, "places")).length, 1);
    enabled = false;
    await t.run(page, { navigate: true });
    assert.equal(t.registration.unregistered, true, "the switch unregisters the worker");
    assert.deepEqual((await t.caches.keys()).filter((n) => n.startsWith("pow-map-")), [], "and deletes every cache it made");
    const after = await t.run(tile(2), { clientId: "c" });
    assert.equal(after.handled, false, "a withdrawn worker answers nothing");
    assert.deepEqual(await t.caches.keys(), [], "and keeps nothing");
    checks += 4;
  }
  // 5b. a first install reads no switch of its own: the page that
  // registered it has just read it. an update reads it on activation
  {
    const reads = (t) => t.calls.filter((u) => u.endsWith("/apps/sw-switch.json")).length;
    const first = load({ network: async (url) => (url.endsWith("/apps/sw-switch.json") ? ok(JSON.stringify({ enabled: true }), "application/json") : ok("x")) });
    await first.lifecycle("install");
    await first.lifecycle("activate");
    assert.equal(reads(first), 0, "a first install does not read the switch again");
    const update = load({ network: async (url) => (url.endsWith("/apps/sw-switch.json") ? ok(JSON.stringify({ enabled: false }), "application/json") : ok("x")) });
    await (await update.caches.open("pow-map-shell-19990101a")).put(page, ok("old"));
    await update.lifecycle("install");
    await update.lifecycle("activate");
    assert.equal(reads(update), 1, "an update reads it once");
    assert.equal(update.registration.unregistered, true, "and withdraws when it says so");
    checks += 3;
  }
  // 6. never the portal, a sign-in or credentials
  {
    const t = load({ network: async () => ok("x"), clientUrls: { portal: `${ORIGIN}/apps/regions/nz/verification.html`, c: page } });
    assert.equal((await t.run(`${ORIGIN}/apps/regions/nz/verification.html`, { navigate: true })).handled, false, "the portal page is not handled");
    assert.equal((await t.run(`${ORIGIN}/apps/regions/nz/review.html`, { navigate: true })).handled, false, "nor the review page");
    await t.run(tile(7), { clientId: "portal" });
    assert.deepEqual(await entries(t, "places"), [], "a tile the portal asks for is passed to the network and not kept");
    assert.equal((await t.run("https://accounts.google.com/gsi/client", { clientId: "c" })).handled, false, "a sign-in script is not handled");
    assert.equal((await t.run(tile(8), { clientId: "c", headers: { Authorization: "Bearer x" } })).handled, false, "a request with credentials is not handled");
    assert.equal((await t.run(tile(9), { clientId: "c", method: "POST" })).handled, false, "nor a POST");
    assert.equal(t.api.routeFor(new Request("https://example.convex.cloud/api/query")), null, "nor the contribution backend");
    const boundaries = t.api.routeFor(new Request(`${ORIGIN}/apps/regions/nz/data/territorial_authorities.geojson`));
    assert.equal(boundaries && boundaries.cache, "data", "census boundaries whose name contains 'auth' are still map data");
    // glyph ranges and sprites name their content: read from the cache first;
    // the style is read fresh. glyph ranges have their own cache
    const read = (u) => (t.api.routeFor(new Request(u)) || {}).read;
    assert.equal(read("https://api.maptiler.com/fonts/Noto%20Sans%20Bold/0-255.pbf?key=k"), "first");
    assert.equal(read("https://api.maptiler.com/sprites/general/sprite.png"), "first");
    assert.equal(read("https://api.maptiler.com/maps/backdrop/style.json?key=k"), "fresh");
    assert.equal(t.api.routeFor(new Request("https://api.maptiler.com/fonts/Noto%20Sans%20Bold/0-255.pbf?key=k")).cache, "glyphs");
    checks += 12;
    // the map library's own tile worker (a blob: address) counts for tiles,
    // never for the page's scripts
    const w = load({ network: async () => ok("x"), clientUrls: { worker: `blob:${ORIGIN}/4f2a` } });
    await w.run(tile(10), { clientId: "worker" });
    assert.deepEqual(await entries(w, "places"), [tile(10)], "a tile the map's worker asks for is kept");
    await w.run(`${ORIGIN}/apps/regions/_shared/region-map.js?v=1`, { clientId: "worker" });
    assert.deepEqual(await entries(w, "shell"), [], "a script asked for by a blob: worker is not kept");
    checks += 2;
  }
  // 7. a new version: the old worker's page cache is cleared on activation,
  // the tile caches stay, and a new stamp is a new entry fetched afresh
  {
    const t = load({ network: async () => ok("new"), clientUrls: { c: page } });
    const oldShell = await t.caches.open("pow-map-shell-19990101a");
    await oldShell.put(page, ok("old"));
    const places = await t.caches.open(t.api.CACHES.places);
    await places.put(tile(1), ok("kept"));
    await t.lifecycle("activate");
    assert.equal(await t.caches.has("pow-map-shell-19990101a"), false, "the old page cache goes");
    assert.equal(await t.caches.has(t.api.CACHES.places), true, "the tile cache stays");
    const fresh = await t.run(`${ORIGIN}/apps/regions/_shared/region-map.js?v=20991231a`, { clientId: "c" });
    assert.equal(await fresh.response.text(), "new");
    checks += 3;
  }
  // 8. a release: the new worker keeps the page, its scripts and styles in
  // its own cache before the old cache goes, so the first offline reload
  // after an update still finds the page
  {
    let online = true;
    const script = `${ORIGIN}/apps/regions/_shared/region-map.js?v=20261203f`;
    const t = load({ network: async () => { if (!online) throw new TypeError("offline"); return ok("new"); }, clientUrls: { c: page } });
    const oldShell = await t.caches.open("pow-map-shell-19990101a");
    await oldShell.put(page, ok("<!doctype html><title>kept page</title>", "text/html"));
    await oldShell.put(script, ok("// kept script", "text/javascript"));
    await t.lifecycle("install");
    await t.lifecycle("activate");
    assert.equal(await t.caches.has("pow-map-shell-19990101a"), false, "the old page cache goes");
    online = false;
    const reload = await t.run(page, { navigate: true });
    assert.ok(reload.response && reload.response.ok, "the first offline reload after a release gets a page");
    assert.match(await reload.response.text(), /kept page/, "the page kept before the release");
    const js = await t.run(script, { clientId: "c" });
    assert.equal(await js.response.text(), "// kept script", "and its versioned script");
    checks += 4;
  }
  // 9. the pages a visitor may open next: the other map page and the two
  // guides are kept with the scripts and styles they name, so they open
  // without a connection; other guides and outside pages are not
  {
    let online = true;
    const guide = `${ORIGIN}/apps/guides/definition.html`;
    const global = `${ORIGIN}/apps/global/`;
    const bodies = {
      [guide]: ok('<link rel="stylesheet" href="guide.css"><script src="guide.js" defer></script>', "text/html"),
      [global]: ok('<link href="../shared/map-shell.css?v=1" rel="stylesheet"><script defer src="../regions/_shared/region-map.min.js?v=1"></script><script src="https://elsewhere.test/x.js"></script>', "text/html")
    };
    const t = load({ network: async (url) => { if (!online) throw new TypeError("offline"); return bodies[url] ? bodies[url].clone() : ok("asset"); }, clientUrls: { g: guide } });
    assert.equal(t.api.isGuidePage(new URL(guide)), true);
    assert.equal(t.api.isGuidePage(new URL(`${ORIGIN}/apps/guides/pi.html`)), false, "only the two guides");
    assert.deepEqual(Array.from(t.api.pageAssets('<script src="a.js"></script><link rel="stylesheet" href="b.css"><script src="https://x.test/c.js"></script>', guide)),
      [`${ORIGIN}/apps/guides/a.js`, `${ORIGIN}/apps/guides/b.css`], "same-origin scripts and styles only");
    await t.lifecycle("message", { type: "warm-pages", urls: [global, guide, "https://elsewhere.test/page.html"] });
    const kept = (await entries(t, "shell")).sort();
    assert.ok(kept.includes(`${ORIGIN}/apps/global/index.html`), "the other map page");
    assert.ok(kept.includes(`${ORIGIN}/apps/regions/_shared/region-map.min.js?v=1`) && kept.includes(`${ORIGIN}/apps/shared/map-shell.css?v=1`), "and what it loads");
    assert.ok(kept.includes(guide) && kept.includes(`${ORIGIN}/apps/guides/guide.css`) && kept.includes(`${ORIGIN}/apps/guides/guide.js`), "the guide and its style and script");
    assert.ok(!kept.some((k) => k.includes("elsewhere.test")), "nothing from another site");
    online = false;
    const open = await t.run(guide, { navigate: true });
    assert.ok(open.response && open.response.ok, "the guide opens offline");
    const css = await t.run(`${ORIGIN}/apps/guides/guide.css`, { clientId: "g" });
    assert.ok(css.response && css.response.ok, "with its style");
    checks += 9;
  }
  // 10. the basemap's glyph files: kept in their own cache, read from it
  // without the network, never kept when refused, at most CAPS.glyphs of
  // them, and untouched by a long run of basemap tiles
  {
    let online = true;
    const glyph = (n) => `https://api.maptiler.com/fonts/Metropolis%20Bold,Noto%20Sans%20Bold/${n * 256}-${n * 256 + 255}.pbf?key=k`;
    const basemapTile = (n) => `https://api.maptiler.com/tiles/v3/6/${n}/34?key=k`;
    const t = load({
      network: async (url) => {
        if (!online) throw new TypeError("offline");
        if (url.includes("/fonts/") && url.includes("Bad")) return new Response("no", { status: 404 });
        return new Response("pbf", { status: 200, headers: { "Content-Type": "application/x-protobuf" } });
      },
      clientUrls: { c: page, worker: `blob:${ORIGIN}/9a1c` }
    });
    const is = (u) => t.api.isGlyphRequest(new URL(u));
    assert.equal(is(glyph(0)), true, "a glyph range");
    assert.equal(is("https://api.maptiler.com/fonts.json?key=k"), false, "the font list is not a glyph range");
    assert.equal(is("https://api.maptiler.com/sprites/general/sprite.png"), false, "nor a sprite");
    assert.equal(is(basemapTile(1)), false, "nor a tile");
    assert.equal(is("https://fonts.example.test/fonts/Noto%20Sans/0-255.pbf"), false, "nor another host's file");
    await t.run(glyph(0), { clientId: "c" });
    await t.run(glyph(1), { clientId: "worker" });
    assert.deepEqual(await entries(t, "glyphs"), [glyph(0), glyph(1)], "kept in the glyph cache, from the page or the map's worker");
    assert.ok(!(await entries(t, "basemap")).some((u) => u.includes("/fonts/")), "and not among the basemap tiles");
    t.api.CAPS.basemap = 2;
    for (const n of [1, 2, 3, 4, 5]) await t.run(basemapTile(n), { clientId: "c" });
    assert.deepEqual(await entries(t, "glyphs"), [glyph(0), glyph(1)], "a long run of tiles leaves the glyphs in place");
    online = false;
    const again = await t.run(glyph(0), { clientId: "c" });
    assert.equal(await again.response.text(), "pbf", "a warm or offline reload reads the kept glyphs");
    assert.equal(t.calls.filter((u) => u === glyph(0)).length, 1, "without asking the network again");
    online = true;
    const bad = "https://api.maptiler.com/fonts/Bad%20Font/0-255.pbf?key=k";
    const refused = await t.run(bad, { clientId: "c" });
    assert.equal(refused.response.status, 404, "the page sees a refused glyph range");
    assert.ok(!(await entries(t, "glyphs")).includes(bad), "and it is not kept");
    t.api.CAPS.glyphs = 3;
    for (const n of [2, 3, 4]) await t.run(glyph(n), { clientId: "c" });
    assert.deepEqual(await entries(t, "glyphs"), [glyph(2), glyph(3), glyph(4)], "past the cap the oldest go first");
    // a glyph range an earlier version kept among the basemap tiles still serves offline
    const old = "https://api.maptiler.com/fonts/Noto%20Sans%20Regular/0-255.pbf?key=k";
    await (await t.caches.open(t.api.CACHES.basemap)).put(old, ok("old pbf"));
    online = false;
    const carried = await t.run(old, { clientId: "c" });
    assert.equal(await carried.response.text(), "old pbf", "a glyph kept by an earlier version still reads");
    checks += 15;
  }
  // 11. the last country pages opened: each page and the files of this site
  // it fetched are held past the caps, so the last country opened reopens
  // without a connection; a third country releases the oldest
  {
    const regions = `${ORIGIN}/apps/regions`;
    const vu = `${regions}/vu/`;
    const to = `${regions}/to/`;
    const fj = `${regions}/fj/`;
    const keyOf = (u) => `${u}index.html`;
    const files = (cc) => [`${regions}/_shared/region-map.min.js?v=${cc}`, `${regions}/${cc}/data/adm1.geojson`, `${regions}/${cc}/data/area_summary_adm1.json`];
    // the pure parts first
    const api = load({ network: async () => ok("x") }).api;
    assert.equal(api.countryPageKey(new URL(vu)), keyOf(vu), "a country page by its directory");
    assert.equal(api.countryPageKey(new URL(`${vu}index.html?from=global`)), keyOf(vu), "or its index, without the query");
    assert.equal(api.countryPageKey(new URL(`${ORIGIN}/apps/global/`)), null, "the global map is not a country page");
    assert.equal(api.countryPageKey(new URL(`${regions}/vu/verification.html`)), null, "nor the portal");
    assert.equal(api.countryPageKey(new URL(`${regions}/_shared/region-map.js`)), null, "nor the shared runtime");
    let pages = api.withRecentPage([], "a", 2);
    pages = api.withRecentFiles(pages, "a", ["a1", "a2", "a1"], 3);
    assert.deepEqual(JSON.parse(JSON.stringify(pages)), [{ page: "a", files: ["a1", "a2"] }], "a page holds each file once");
    assert.equal(api.withRecentFiles(pages, "a", ["a2"], 3), pages, "a file already held changes nothing");
    assert.equal(api.withRecentFiles(pages, "z", ["z1"], 3), pages, "a page not in the list is left out");
    pages = api.withRecentFiles(pages, "a", ["a3", "a4"], 3);
    assert.deepEqual(Array.from(pages[0].files), ["a2", "a3", "a4"], "past its file limit a page's oldest file drops off");
    pages = api.withRecentPage(api.withRecentPage(pages, "b", 2), "c", 2);
    assert.deepEqual(Array.from(pages, (p) => p.page), ["c", "b"], "newest first, and past the page limit the oldest page drops off");
    assert.deepEqual(Array.from(api.withRecentPage(pages, "b", 2), (p) => p.page), ["b", "c"], "opening a page again moves it to the front");
    assert.deepEqual(Array.from(api.evictable(["p", "x", "q", "y"], 2, new Set(["p", "q"]))), ["x", "y"], "the caps pass over held entries");
    assert.deepEqual(Array.from(api.evictable(["p", "x"], 2, new Set())), [], "nothing to clear under the cap");
    checks += 13;

    // then the worker: small caps, a visit to Vanuatu, then the global map
    // and the guides filling the caches
    let online = true;
    const t = load({
      network: async (url) => { if (!online) throw new TypeError("offline"); return url.endsWith("/") || url.endsWith(".html") ? ok("<!doctype html><title>page</title>", "text/html") : ok("x"); },
      clientUrls: { vu: vu, to: to, fj: fj, global: `${ORIGIN}/apps/global/` }
    });
    t.api.CAPS.shell = 3;
    t.api.CAPS.data = 2;
    await t.run(vu, { navigate: true });
    for (const f of files("vu")) await t.run(f, { clientId: "vu" });
    for (let n = 0; n < 6; n += 1) {
      await t.run(`${ORIGIN}/apps/shared/map-shell.css?v=g${n}`, { clientId: "global" });
      await t.run(`${ORIGIN}/apps/shared/data/registry-${n}.json`, { clientId: "global" });
    }
    const shell = await entries(t, "shell");
    assert.ok(shell.includes(keyOf(vu)) && shell.includes(files("vu")[0]), "the country page and its script stay past the cap");
    assert.ok(!shell.includes(`${ORIGIN}/apps/shared/map-shell.css?v=g0`), "while other entries go oldest first");
    assert.ok((await entries(t, "data")).includes(files("vu")[1]) && (await entries(t, "data")).includes(files("vu")[2]), "its census files stay past the data cap");
    online = false;
    const reopen = await t.run(vu, { navigate: true });
    assert.ok(reopen.response && reopen.response.ok, "Vanuatu reopens without a connection");
    for (const f of files("vu")) {
      const got = await t.run(f, { clientId: "vu" });
      assert.ok(got.response && got.response.ok, `with ${f.slice(ORIGIN.length)}`);
    }
    checks += 7;

    // two more countries: Vanuatu is released and the caps clear it in turn
    online = true;
    for (const [u, id] of [[to, "to"], [fj, "fj"]]) {
      await t.run(u, { navigate: true });
      for (const f of files(id)) await t.run(f, { clientId: id });
    }
    const recent = await (await (await t.caches.open(t.api.CACHES.recent)).match(`${ORIGIN}/apps/map-sw-recent.json`)).json();
    assert.deepEqual(recent.pages.map((p) => p.page), [keyOf(fj), keyOf(to)], "the list holds the last two countries, newest first");
    for (let n = 6; n < 12; n += 1) await t.run(`${ORIGIN}/apps/shared/map-shell.css?v=g${n}`, { clientId: "global" });
    const after = await entries(t, "shell");
    assert.ok(!after.includes(keyOf(vu)), "the released page goes with the oldest");
    assert.ok(after.includes(keyOf(to)) && after.includes(keyOf(fj)), "the two held pages stay");
    checks += 3;

    // a country page loaded before the worker answered for it names what it
    // loaded, and becomes the most recent with its scripts and styles and the
    // census files its config names that the browser already holds; a file
    // the page never loaded is not fetched
    const html = '<script src="../_shared/region-map.min.js?v=vu"></script><script>window.REGION_CONFIG = { censusLevels: { adm1: { boundaries: "data/adm1.geojson", summary: "data/area_summary_adm1.json" }, adm2: { boundaries: "data/adm2.geojson" } }, pulotuCultures: { data: "../_shared/data/pulotu_cultures.geojson?v=1" }, elsewhere: "https://elsewhere.test/data/x.json" };</script>';
    assert.deepEqual(Array.from(api.pageDataFiles(html, keyOf(vu))), [`${regions}/vu/data/adm1.geojson`, `${regions}/vu/data/area_summary_adm1.json`, `${regions}/vu/data/adm2.geojson`],
      "the page's own data files; the shared cultures file and another site's are not the data cache's");
    const held = new Set([`${regions}/vu/data/adm1.geojson`, `${regions}/vu/data/area_summary_adm1.json`]);
    const asked = [];
    const w = load({ network: async (url, init) => {
      if (init && init.cache === "only-if-cached") {
        asked.push(url);
        if (!held.has(url)) throw new TypeError("not in the browser's cache");
        return ok("census");
      }
      return url === vu ? ok(html, "text/html") : ok("x");
    } });
    await w.lifecycle("message", { type: "warm", urls: [vu, files("vu")[0]] }, { source: { url: vu } });
    const listed = await (await (await w.caches.open(w.api.CACHES.recent)).match(`${ORIGIN}/apps/map-sw-recent.json`)).json();
    assert.deepEqual(listed.pages, [{ page: keyOf(vu), files: [files("vu")[0], ...held] }], "the warmed country page holds its script and the census files it loaded");
    assert.deepEqual((await entries(w, "data")).sort(), [...held].sort(), "those census files are kept");
    assert.ok(!w.calls.some((u, i) => u.endsWith("adm2.geojson") && !asked.includes(u)), "a file the page never loaded is only looked for in the browser's cache");
    checks += 4;

    // the opening view's public tiles, glyphs and style files are fetched and
    // kept in their own caches; any other address the page lists is not
    const tile = "https://tiles.placemap.org/places-v2-20260901-x/12/4032/2563.pbf";
    const glyph = "https://api.maptiler.com/fonts/Noto%20Sans%20Regular/0-255.pbf?key=k";
    const other = "https://elsewhere.test/analytics.js";
    assert.deepEqual(Array.from(w.api.openingFiles([tile, glyph, other, tile]), (f) => f.cache), ["places", "glyphs"], "tiles and glyphs only, once each");
    const o = load({ network: async (url) => (url === vu ? ok(html, "text/html") : ok("x")) });
    await o.lifecycle("message", { type: "warm", urls: [vu], opening: [tile, glyph, other] }, { source: { url: vu } });
    assert.deepEqual(await entries(o, "places"), [tile], "the opening tile is kept");
    assert.deepEqual(await entries(o, "glyphs"), [glyph], "the opening glyph range is kept");
    assert.ok(!o.calls.includes(other), "another site's address is never fetched");
    checks += 4;
  }

  // 9. a first visit downloads nothing twice: what the worker fetches for
  // itself is read from the browser's own cache (force-cache), each address
  // once however many lists name it, and a file kept moments ago is answered
  // with no refresh behind it
  {
    const lib = `${ORIGIN}/apps/vendor/maplibre-gl@3.6.1/dist/maplibre-gl.js`;
    const runtime = `${ORIGIN}/apps/regions/_shared/region-map.min.js?v=x`;
    const global = `${ORIGIN}/apps/global/index.html`;
    const html = '<script src="../vendor/maplibre-gl@3.6.1/dist/maplibre-gl.js"></script><script src="../regions/_shared/region-map.min.js?v=x"></script>';
    const modes = [];
    const t = load({ network: async (url, init) => {
      modes.push(init && init.cache);
      await new Promise((r) => setTimeout(r, 5));
      return url === global ? ok(html, "text/html") : ok("x");
    }, clientUrls: { g: global } });
    // the page's own list and the next pages' lists name the same files, at once
    await Promise.all([
      t.lifecycle("message", { type: "warm", urls: [global, lib, runtime] }, { source: { url: global } }),
      t.lifecycle("message", { type: "warm-pages", urls: [global] })
    ]);
    const count = (u) => t.calls.filter((c) => c === u).length;
    assert.equal(count(lib), 1, "the map library is fetched once");
    assert.equal(count(runtime), 1, "the runtime is fetched once");
    assert.equal(count(global), 1, "the page is fetched once");
    assert.ok(modes.length && modes.every((m) => m === "force-cache"), "every warm fetch reads the browser's cache first");
    // the page then asks for a file the worker kept moments ago: no refresh
    const before = t.calls.length;
    const data = `${ORIGIN}/apps/regions/nz/data/area_summary_ta.json`;
    await t.run(data, { clientId: "g" });
    const fetchedOnce = t.calls.length;
    await t.run(data, { clientId: "g" });
    assert.equal(t.calls.length, fetchedOnce, "a data file kept moments ago is answered without a refresh");
    assert.equal(fetchedOnce - before, 1, "and was fetched once");
    assert.equal(t.api.keptLately(data), true);
    assert.equal(t.api.keptLately(data, Date.now() + 11 * 60 * 1000), false, "after ten minutes it is refreshed behind the answer again");
    checks += 7;
  }
  {
    // a data file the page named but never fetched is not asked for; with
    // no list from the page, every named file stays a candidate
    const t = load();
    const named = [`${ORIGIN}/apps/regions/nz/data/area_summary_ta.json`, `${ORIGIN}/apps/regions/nz/data/sa2_2023.geojson`];
    assert.deepEqual(Array.from(t.api.loadedDataFiles(named, [`${ORIGIN}/apps/regions/nz/data/area_summary_ta.json`])), [named[0]]);
    assert.deepEqual(Array.from(t.api.loadedDataFiles(named, [])), []);
    assert.deepEqual(Array.from(t.api.loadedDataFiles(named, undefined)), named);
    // the basemap style and tile lists the page holds are kept as data: the
    // basemap's own json addresses alone
    const held = t.api.heldFiles([
      { url: "https://api.maptiler.com/maps/backdrop/style.json?key=k", json: { version: 8 } },
      { url: "https://api.maptiler.com/tiles/v3/tiles.json?key=k", json: { tiles: ["x"] } },
      { url: "https://api.maptiler.com/tiles/v3/tiles.json?key=k", json: { tiles: ["x"] } },
      { url: "https://evil.example/style.json", json: { version: 8 } },
      { url: "https://api.maptiler.com/tiles/v3/1/0/0.pbf?key=k", json: {} },
      { url: "https://api.maptiler.com/maps/backdrop/style.json?key=k", json: "not an object" }
    ]);
    assert.deepEqual(Array.from(held, (h) => h.key), ["https://api.maptiler.com/maps/backdrop/style.json?key=k", "https://api.maptiler.com/tiles/v3/tiles.json?key=k"]);
    assert.equal(held[0].body, '{"version":8}');
    checks += 5;
  }
  console.log(`map-sw.test.cjs ok (${checks} checks)`);
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
