// the map's service worker (apps/map-sw.js), run against a fake cache store
// and network: a cached tile is read without being removed, a first offline
// reload gets the page from the cache, a failed or refused response is never
// kept, a full cache gives up its oldest entries first, the withdrawal switch
// unregisters the worker and empties its caches, and a portal page, a
// sign-in or any request with credentials is left to the network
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
  const lifecycle = async (type, data) => {
    const waits = [];
    listeners[type]({ data, waitUntil(p) { waits.push(Promise.resolve(p)); } });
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
    // the style is read fresh
    const read = (u) => (t.api.routeFor(new Request(u)) || {}).read;
    assert.equal(read("https://api.maptiler.com/fonts/Noto%20Sans%20Bold/0-255.pbf?key=k"), "first");
    assert.equal(read("https://api.maptiler.com/sprites/general/sprite.png"), "first");
    assert.equal(read("https://api.maptiler.com/maps/backdrop/style.json?key=k"), "fresh");
    checks += 11;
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
  console.log(`map-sw.test.cjs ok (${checks} checks)`);
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
