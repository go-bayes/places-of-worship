// the map's service worker (apps/map-sw.js), run against a fake cache store
// and network: a cached tile is read without being removed, a first offline
// reload gets the page from the cache, a failed or refused response is never
// kept, a full cache gives up its oldest entries first, the withdrawal switch
// unregisters the worker and empties its caches, a portal page, a sign-in
// or any request with credentials is left to the network, the basemap's
// glyph files are kept in their own bounded cache, the last country
// pages opened keep their page and files past the caps, a page or file the
// origin withdraws (404, 410, no-store) is deleted, a response that followed
// a redirect never answers a navigation, and a write that ends after the
// withdrawal switch leaves no cache behind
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
  const fake = { putDelay: 0 };
  class FakeCache {
    constructor(name) { this.name = name; this.entries = []; }
    async match(request) {
      const hit = this.entries.find((e) => e.key === keyOf(request));
      return hit ? hit.response.clone() : undefined;
    }
    async put(request, response) {
      const key = keyOf(request);
      const copy = response.clone();
      if (fake.putDelay) await new Promise((r) => setTimeout(r, fake.putDelay));
      this.entries = this.entries.filter((e) => e.key !== key);
      this.entries.push({ key, response: copy });
      // a write that ends after its cache was deleted makes the cache again
      if (!stores.has(this.name)) stores.set(this.name, this);
    }
    async delete(request) {
      const before = this.entries.length;
      this.entries = this.entries.filter((e) => e.key !== keyOf(request));
      return this.entries.length < before;
    }
    async keys() { return this.entries.map((e) => new Request(e.key)); }
  }
  return Object.assign(fake, {
    stores,
    async open(name) {
      if (!stores.has(name)) stores.set(name, new FakeCache(name));
      return stores.get(name);
    },
    async keys() { return [...stores.keys()]; },
    async delete(name) { return stores.delete(name); },
    async has(name) { return stores.has(name); }
  });
}

function load({ network, clientUrls = {}, quickLimit = false } = {}) {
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
    return network(url, init, typeof request === "string" ? null : request);
  };
  // quickLimit: the worker's 20 s hold on an event passes in 20 ms
  const timer = quickLimit ? (fn, ms) => setTimeout(fn, ms === 20000 ? 20 : ms) : setTimeout;
  const sandbox = { self, caches, fetch, Request, Response, Headers, URL, console, setTimeout: timer, clearTimeout, Promise };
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
    // the read runs once the worker is active, outside the activate event
    // (an activating worker answers no request, so a slow read would hold
    // every page load)
    await new Promise((r) => setTimeout(r, 20));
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
    // glyph ranges name their content: read from the cache first; the style
    // and the sprites are read fresh. glyph ranges have their own cache
    const read = (u) => (t.api.routeFor(new Request(u)) || {}).read;
    assert.equal(read("https://api.maptiler.com/fonts/Noto%20Sans%20Bold/0-255.pbf?key=k"), "first");
    assert.equal(read("https://api.maptiler.com/sprites/general/sprite.png"), "fresh", "a sprite's address carries no edition: refreshed behind the cached copy");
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
  // 11. the origin withdraws a kept page or file: a 404 or 410, or a
  // no-store answer, deletes the kept copy and its place in the recent-page
  // list, so the next visit gets the origin's answer; a server error or a
  // failed connection leaves the offline copy as it is
  {
    const api = load({ network: async () => ok("x") }).api;
    assert.equal(api.withdrawsCopy(new Response("gone", { status: 410 })), true, "a 410 withdraws the copy");
    assert.equal(api.withdrawsCopy(new Response("no", { status: 404 })), true, "so does a 404");
    assert.equal(api.withdrawsCopy(new Response("x", { status: 200, headers: { "Cache-Control": "private, no-store" } })), true, "and a no-store answer");
    assert.equal(api.withdrawsCopy(new Response("err", { status: 503 })), false, "a server error does not");
    assert.equal(api.withdrawsCopy(ok("x")), false, "nor an ordinary answer");
    const listed = [{ page: "p", files: ["f1", "f2"] }, { page: "q", files: ["f2"] }];
    assert.deepEqual(JSON.parse(JSON.stringify(api.withoutRecent(listed, "p"))), [{ page: "q", files: ["f2"] }], "a withdrawn page leaves the list");
    assert.deepEqual(JSON.parse(JSON.stringify(api.withoutRecent(listed, "f2"))), [{ page: "p", files: ["f1"] }, { page: "q", files: [] }], "a withdrawn file leaves every page's files");
    assert.equal(api.withoutRecent(listed, "z"), listed, "a key not listed changes nothing");
    checks += 8;

    // a country page and one of its census files, kept on a visit
    const vu = `${ORIGIN}/apps/regions/vu/`;
    const vuKey = `${vu}index.html`;
    const census = `${ORIGIN}/apps/regions/vu/data/adm1.geojson`;
    const keptPage = () => ok("<!doctype html><title>kept</title>", "text/html");
    let answerWith = () => keptPage();
    const t = load({ network: async (url) => (url.endsWith("/apps/sw-switch.json") ? ok(JSON.stringify({ enabled: true }), "application/json") : answerWith(url)), clientUrls: { vu } });
    const recent = async () => {
      const hit = await (await t.caches.open(t.api.CACHES.recent)).match(`${ORIGIN}/apps/map-sw-recent.json`);
      return hit ? (await hit.json()).pages : [];
    };
    await t.run(vu, { navigate: true });
    await t.run(census, { clientId: "vu" });
    assert.ok((await entries(t, "shell")).includes(vuKey) && (await entries(t, "data")).includes(census), "the page and its census file are kept");
    assert.deepEqual(await recent(), [{ page: vuKey, files: [census] }], "and listed");
    checks += 2;

    // the origin now answers the census file with 404: the kept copy answers
    // once more while the refresh behind it deletes it
    t.api.keptAt.clear();
    answerWith = (url) => (url === census ? new Response("no", { status: 404 }) : keptPage());
    const stale = await t.run(census, { clientId: "vu" });
    assert.equal(stale.response.status, 200, "the kept copy answers at once");
    assert.ok(!(await entries(t, "data")).includes(census), "the 404 behind it deletes the kept file");
    assert.deepEqual(await recent(), [{ page: vuKey, files: [] }], "and takes it off the page's files");
    const next = await t.run(census, { clientId: "vu" });
    assert.equal(next.response.status, 404, "the next request gets the origin's 404");
    checks += 4;

    // the origin answers the page with 410 Gone
    t.api.keptAt.clear();
    answerWith = (url) => (url === vu ? new Response("gone", { status: 410 }) : keptPage());
    const before = await t.run(vu, { navigate: true });
    assert.match(await before.response.text(), /kept/, "the kept page answers once more");
    assert.ok(!(await entries(t, "shell")).includes(vuKey), "the 410 deletes the kept page");
    assert.deepEqual(await recent(), [], "and takes it off the recent-page list");
    const after = await t.run(vu, { navigate: true });
    assert.equal(after.response.status, 410, "the next navigation gets the origin's 410");
    checks += 4;

    // a no-store answer deletes the kept page too
    answerWith = () => keptPage();
    await t.run(vu, { navigate: true });
    assert.ok((await entries(t, "shell")).includes(vuKey), "kept again");
    t.api.keptAt.clear();
    answerWith = (url) => (url === vu ? new Response("private", { status: 200, headers: { "Cache-Control": "no-store" } }) : keptPage());
    await t.run(vu, { navigate: true });
    assert.ok(!(await entries(t, "shell")).includes(vuKey), "a no-store answer deletes the kept page");
    checks += 2;

    // a server error or a failed connection leaves the offline copy
    answerWith = () => keptPage();
    await t.run(vu, { navigate: true });
    t.api.keptAt.clear();
    answerWith = (url) => (url === vu ? new Response("err", { status: 503 }) : keptPage());
    await t.run(vu, { navigate: true });
    assert.ok((await entries(t, "shell")).includes(vuKey), "a 503 leaves the kept page");
    t.api.keptAt.clear();
    answerWith = (url) => { if (url === vu) throw new TypeError("offline"); return keptPage(); };
    const offline = await t.run(vu, { navigate: true });
    assert.match(await offline.response.text(), /kept/, "a failed connection is answered from the kept page");
    assert.ok((await entries(t, "shell")).includes(vuKey), "which stays");
    checks += 3;
  }

  // 12. a host that redirects a guide's ".html" address to its address
  // without it, and a host that serves the ".html" address itself. a
  // response that followed a redirect is never kept as it is, and never
  // answers a navigation: a guide fetched ahead through a redirect is kept
  // as a clean copy under the address asked for and, since the redirect
  // ended at the same guide, under its address without .html too. each form
  // is its own entry, so a 404 for one never deletes the other
  {
    // a response as a fetch that followed a redirect returns it; the cache
    // keeps the mark, as a browser's cache does
    const redirected = (response, url) => {
      const clone = response.clone.bind(response);
      Object.defineProperties(response, { redirected: { value: true }, url: { value: url }, clone: { value: () => redirected(clone(), url) } });
      return response;
    };
    // what a navigation's own fetch gets from a redirect: the browser follows it
    const opaqueRedirect = () => ({ type: "opaqueredirect", status: 0, ok: false, redirected: false, url: "", headers: new Headers(), clone() { return this; } });
    const guidesAt = `${ORIGIN}/apps/guides/`;
    // bare404: the host serves the .html address and answers 404 without it
    const host = ({ redirects, bare404 = false }) => {
      const state = { online: true, edition: 1, navigations: 0 };
      state.network = async (url, init, request) => {
        if (!state.online) throw new TypeError("offline");
        const u = new URL(url);
        const m = u.pathname.match(/^\/apps\/guides\/(definition|ra)(\.html)?$/);
        if (!m) return u.pathname.endsWith("/apps/sw-switch.json") ? ok(JSON.stringify({ enabled: true }), "application/json") : ok("asset");
        const body = () => ok(`<!doctype html><link rel="stylesheet" href="guide.css"><title>${m[1]} ${state.edition}</title>`, "text/html");
        if (!m[2] && bare404) return new Response("not found", { status: 404 });
        if (!m[2] || !redirects) return body();
        if (request && request.mode === "navigate") return opaqueRedirect();
        return redirected(body(), `${guidesAt}${m[1]}`);
      };
      return state;
    };
    const opens = async (t, url, title) => {
      const got = await t.run(url, { navigate: true });
      assert.ok(got.response && got.response.ok, `${url.slice(ORIGIN.length)} opens`);
      assert.equal(got.response.redirected, false, `${url.slice(ORIGIN.length)} is not answered with a redirected response`);
      assert.match(await got.response.text(), title);
      checks += 3;
    };
    const keptClean = async (t, key) => {
      const hit = await (await t.caches.open(t.api.CACHES.shell)).match(key);
      return Boolean(hit) && hit.redirected === false;
    };

    // the pure parts
    const api = load({ network: async () => ok("x") }).api;
    assert.equal(api.cacheable(redirected(ok("x"), `${guidesAt}ra`)), false, "a redirected response is not kept as it is");
    assert.equal(api.isGuidePage(new URL(`${guidesAt}definition`)), true, "a guide's address without .html is the guide");
    assert.equal(api.isGuidePage(new URL(`${guidesAt}definitions`)), false);
    assert.equal(api.pageKey(new URL(`${guidesAt}ra`)), `${guidesAt}ra`, "each form of a guide is kept under its own address");
    assert.equal(api.aliasKey(redirected(ok("guide"), `${guidesAt}ra`), `${guidesAt}ra.html`), `${guidesAt}ra`, "a redirect from .html to the same guide without it makes that address an alias");
    assert.equal(api.aliasKey(ok("guide"), `${guidesAt}ra.html`), null, "no redirect, no alias");
    assert.equal(api.aliasKey(redirected(ok("x"), `${guidesAt}definition`), `${guidesAt}ra.html`), null, "nor a redirect to another guide");
    assert.equal(api.aliasKey(redirected(ok("map"), `${ORIGIN}/apps/global/`), `${ORIGIN}/apps/global/index.html`), null, "a directory and its index.html are one key already");
    const clean = api.pageCopy(redirected(ok("guide"), `${guidesAt}ra`), `${guidesAt}ra.html`);
    assert.ok(clean && clean.redirected === false && clean.status === 200, "a redirect that ends at the same guide gives a clean copy");
    assert.equal(await clean.text(), "guide", "with the same body");
    assert.equal(api.pageCopy(redirected(ok("x"), `${guidesAt}pi.html`), `${guidesAt}ra.html`), null, "a redirect to another page gives none");
    assert.equal(api.pageCopy(redirected(ok("x"), "https://elsewhere.test/apps/guides/ra"), `${guidesAt}ra.html`), null, "nor one to another site");
    const index = api.pageCopy(redirected(ok("map"), `${ORIGIN}/apps/global/`), `${ORIGIN}/apps/global/index.html`);
    assert.ok(index && index.redirected === false, "a map page's index.html sent to its directory gives a clean copy");
    checks += 13;

    for (const redirects of [true, false]) {
      const label = redirects ? "redirecting host" : "host serving .html";
      const h = host({ redirects, bare404: !redirects });
      const t = load({ network: h.network });
      // the map warms the two guides while it is idle
      await t.lifecycle("message", { type: "warm-pages", urls: [`${guidesAt}definition.html`, `${guidesAt}ra.html`] });
      for (const g of ["definition", "ra"]) assert.ok(await keptClean(t, `${guidesAt}${g}.html`), `${label}: ${g} is kept, not as a redirected response`);
      assert.ok((await entries(t, "shell")).includes(`${guidesAt}guide.css`), `${label}: with its style`);
      const bare = (await entries(t, "shell")).filter((k) => /\/guides\/(definition|ra)$/.test(k)).sort();
      if (redirects) {
        assert.deepEqual(bare, [`${guidesAt}definition`, `${guidesAt}ra`], `${label}: the address each redirect ended at is kept too`);
        for (const g of ["definition", "ra"]) assert.ok(await keptClean(t, `${guidesAt}${g}`), `${label}: ${g} without .html is kept clean`);
      } else {
        assert.deepEqual(bare, [], `${label}: nothing is kept without .html`);
        // the host answers 404 without .html: that answer deletes nothing kept
        // under the .html address
        const missing = await t.run(`${guidesAt}ra`, { navigate: true });
        assert.equal(missing.response.status, 404, `${label}: the address without .html is 404`);
        assert.ok(await keptClean(t, `${guidesAt}ra.html`), `${label}: and the kept .html copy stays`);
        // nor does a 404 for a form that was kept: only that form goes
        await (await t.caches.open(t.api.CACHES.shell)).put(`${guidesAt}definition`, ok("<title>definition bare</title>", "text/html"));
        t.api.keptAt.clear();
        await t.run(`${guidesAt}definition`, { navigate: true });
        assert.ok(!(await entries(t, "shell")).includes(`${guidesAt}definition`), `${label}: a kept form the origin answers 404 is deleted`);
        assert.ok(await keptClean(t, `${guidesAt}definition.html`), `${label}: and the other form stays`);
      }
      checks += redirects ? 6 : 8;
      // the card's links, then (where kept) the addresses without .html,
      // without a connection
      h.online = false;
      await opens(t, `${guidesAt}definition.html`, /definition 1/);
      await opens(t, `${guidesAt}ra.html`, /ra 1/);
      if (redirects) await opens(t, `${guidesAt}definition`, /definition 1/);
      // online with a new edition: the kept copy answers at once, and the
      // refresh behind it replaces the copy with a clean one
      h.online = true;
      h.edition = 2;
      t.api.keptAt.clear();
      await opens(t, `${guidesAt}ra.html`, /ra 1/);
      assert.ok(await keptClean(t, `${guidesAt}ra.html`), `${label}: the refreshed copy is clean`);
      h.online = false;
      await opens(t, `${guidesAt}ra.html`, /ra 2/);
      if (redirects) await opens(t, `${guidesAt}ra`, /ra 2/);
      checks += 1;
    }

    // a first navigation online with nothing kept: the redirect goes to the
    // browser, which follows it to the address without .html; the worker
    // follows it too and keeps the guide under both addresses
    {
      const h = host({ redirects: true });
      const t = load({ network: h.network });
      const first = await t.run(`${guidesAt}ra.html`, { navigate: true });
      assert.equal(first.response.type, "opaqueredirect", "the redirect is passed to the browser");
      assert.ok(await keptClean(t, `${guidesAt}ra.html`) && await keptClean(t, `${guidesAt}ra`), "the worker keeps the page the redirect ends at under both addresses");
      await opens(t, `${guidesAt}ra`, /ra 1/);
      h.online = false;
      await opens(t, `${guidesAt}ra.html`, /ra 1/);
      checks += 2;
    }

    // entries an earlier version kept after a redirect: on activation, a
    // guide becomes a clean copy and a redirected script goes; one met when
    // answering a navigation is made clean first
    {
      const h = host({ redirects: true });
      const t = load({ network: h.network });
      const script = `${ORIGIN}/apps/guides/guide.js`;
      const old = await t.caches.open("pow-map-shell-19990101a");
      await old.put(`${guidesAt}ra.html`, redirected(ok("<title>ra kept</title>", "text/html"), `${guidesAt}ra`));
      await old.put(script, redirected(ok("// moved"), `${ORIGIN}/apps/guides/moved.js`));
      const current = await t.caches.open(t.api.CACHES.shell);
      await current.put(`${guidesAt}definition.html`, redirected(ok("<title>definition kept</title>", "text/html"), `${guidesAt}definition`));
      await t.lifecycle("install");
      await t.lifecycle("activate");
      assert.ok(await keptClean(t, `${guidesAt}ra.html`), "an earlier version's redirected guide is carried as a clean copy");
      assert.ok(await keptClean(t, `${guidesAt}definition.html`), "a redirected guide in this version's cache is made clean on activation");
      assert.ok(!(await entries(t, "shell")).includes(script), "a redirected script is deleted");
      checks += 3;
      h.online = false;
      await opens(t, `${guidesAt}ra.html`, /ra kept/);
      const met = load({ network: h.network });
      await (await met.caches.open(met.api.CACHES.shell)).put(`${guidesAt}ra.html`, redirected(ok("<title>ra met</title>", "text/html"), `${guidesAt}ra`));
      await opens(met, `${guidesAt}ra.html`, /ra met/);
      assert.ok(await keptClean(met, `${guidesAt}ra.html`), "a redirected entry met when answering is kept again as a clean copy");
      checks += 1;
    }
  }

  // 13. work in flight when the switch withdraws the worker: a write that
  // ends after the withdrawal deleted every cache, a fetch ahead that
  // arrives after it, and a 410 that arrives after it leave no cache
  {
    const slowSwitch = async (url) => {
      if (url.endsWith("/apps/sw-switch.json")) {
        await new Promise((r) => setTimeout(r, 20));
        return ok(JSON.stringify({ enabled: false }), "application/json");
      }
      return ok("<!doctype html><title>page</title>", "text/html");
    };
    const t = load({ network: slowSwitch });
    t.caches.putDelay = 60;
    await t.run(page, { navigate: true });
    await new Promise((r) => setTimeout(r, 100));
    assert.equal(t.registration.unregistered, true, "the switch unregisters the worker");
    assert.deepEqual((await t.caches.keys()).filter((n) => n.startsWith("pow-map-")), [], "a page kept while the switch was read leaves no cache");
    // a guide fetched ahead while the switch is read
    const w = load({ network: slowSwitch });
    w.caches.putDelay = 60;
    await Promise.all([
      w.lifecycle("message", { type: "warm-pages", urls: [`${ORIGIN}/apps/guides/definition.html`] }),
      w.run(page, { navigate: true })
    ]);
    await new Promise((r) => setTimeout(r, 200));
    assert.deepEqual((await w.caches.keys()).filter((n) => n.startsWith("pow-map-")), [], "nor does a page fetched ahead");
    checks += 3;

    // a fetch ahead whose response arrives after the withdrawal: nothing is
    // kept, no cache is opened again, and the warm-up reports nothing kept
    const slowGuide = async (url) => {
      if (url.endsWith("/apps/sw-switch.json")) {
        await new Promise((r) => setTimeout(r, 20));
        return ok(JSON.stringify({ enabled: false }), "application/json");
      }
      if (url.includes("/apps/guides/")) await new Promise((r) => setTimeout(r, 50));
      return ok("<!doctype html><title>page</title>", "text/html");
    };
    const a = load({ network: slowGuide });
    const [warmed] = await Promise.all([a.api.warmUrls([`${ORIGIN}/apps/guides/ra.html`]), a.run(page, { navigate: true })]);
    await new Promise((r) => setTimeout(r, 100));
    assert.deepEqual(Array.from(warmed), [], "a warm-up that ends after the withdrawal keeps nothing");
    assert.deepEqual((await a.caches.keys()).filter((n) => n.startsWith("pow-map-")), [], "and leaves no cache");
    checks += 2;

    // a 410 that arrives after the withdrawal deletes no entry in a cache
    // that is no longer there, and so makes no empty cache
    let enabled = true;
    const b = load({ network: async (url) => {
      if (url.endsWith("/apps/sw-switch.json")) {
        await new Promise((r) => setTimeout(r, 20));
        return ok(JSON.stringify({ enabled }), "application/json");
      }
      if (!enabled) {
        await new Promise((r) => setTimeout(r, 50));
        return new Response("gone", { status: 410 });
      }
      return ok("<!doctype html><title>page</title>", "text/html");
    } });
    await b.run(page, { navigate: true });
    assert.ok((await entries(b, "shell")).includes(page), "the page is kept");
    enabled = false;
    b.api.keptAt.clear();
    await b.run(page, { navigate: true });
    await new Promise((r) => setTimeout(r, 100));
    assert.equal(b.registration.unregistered, true, "the switch withdraws the worker");
    assert.deepEqual((await b.caches.keys()).filter((n) => n.startsWith("pow-map-")), [], "and the late 410 leaves no cache");
    checks += 3;
  }
  {
    // an updated worker waiting to take over: the warm-up asks the network
    // for nothing more, so the worker in control ends its event and the
    // update activates at once
    const c = load({ network: async () => ok("<!doctype html><title>page</title>", "text/html") });
    c.registration.waiting = { state: "installed" };
    const warmed = await c.api.warmUrls([`${ORIGIN}/apps/guides/ra.html`, `${ORIGIN}/apps/global/`]);
    assert.deepEqual(Array.from(warmed), [], "a warm-up under a waiting update keeps nothing");
    assert.deepEqual(c.calls, [], "and fetches nothing");
    delete c.registration.waiting;
    const after = await c.api.warmUrls([`${ORIGIN}/apps/guides/ra.html`]);
    assert.equal(after.length, 1, "with no update waiting, the warm-up runs");
    checks += 3;
  }
  {
    // a read that never answers lets go of the event after the limit: the
    // switch read on a page load, and the refresh behind a kept page
    let stall = false;
    const never = new Promise(() => {});
    const d = load({ quickLimit: true, network: async (url) => {
      if (url.endsWith("/apps/sw-switch.json")) return never;
      if (stall) return never;
      return ok("<!doctype html><title>page</title>", "text/html");
    } });
    const page = `${ORIGIN}/apps/global/`;
    const first = await Promise.race([d.run(page, { navigate: true }).then(() => "settled"), new Promise((r) => setTimeout(() => r("held"), 2000))]);
    assert.equal(first, "settled", "an unanswered switch read lets go of the page load's event");
    stall = true;
    d.api.keptAt.clear();
    const second = await Promise.race([d.run(page, { navigate: true }).then((r) => (r.response ? "settled" : "no answer")), new Promise((r) => setTimeout(() => r("held"), 2000))]);
    assert.equal(second, "settled", "a kept page answers and an unanswered refresh behind it lets go of the event");
    assert.deepEqual({ ...d.api.holding }, { waitUntil: 0, respondWith: 0 }, "and the worker holds no event open");
    checks += 3;
  }
  console.log(`map-sw.test.cjs ok (${checks} checks)`);
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
