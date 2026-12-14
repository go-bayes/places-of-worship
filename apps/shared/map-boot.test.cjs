// map-boot.js starts the opening view's requests before the runtime has
// arrived: the basemap style, its tile lists and the place tiles under the
// opening camera. checked here: the camera it chooses matches the runtime's
// rule, the tiles match the ones the map library asks for, its tile
// addresses match the runtime's, every map page loads it in the right place,
// and the runtime's style transform leaves out an unused sprite sheet and
// writes in the tile lists already fetched
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const apps = path.join(__dirname, "..");
const bootSource = fs.readFileSync(path.join(__dirname, "map-boot.js"), "utf8");
const runtime = fs.readFileSync(path.join(apps, "regions", "_shared", "region-map.js"), "utf8");
let checks = 0;

// loaded with no fetch, so it starts nothing and only exposes its functions
const ctx = vm.createContext({ window: {} });
vm.runInContext(bootSource, ctx);
const boot = ctx.window.PowBoot;
// values from the other realm, read as plain data
const J = (value) => JSON.parse(JSON.stringify(value));
assert.ok(boot && typeof boot.coveringTiles === "function");
checks += 1;

// the overview tiles the library asked for on a 390 × 844 phone opening on
// new zealand at zoom 4.5 (the kit's request log): four, wrapped at 180°
const nz = boot.placeTileUrls({ center: [174.7762, -41.2865], zoom: 4.5 }, 390, 844).map((u) => u.split("/").slice(-3).join("/")).sort();
assert.deepEqual(J(nz), ["4/0/10", "4/0/9", "4/15/10", "4/15/9"]);
checks += 1;
// from zoom 6 the places tier, at the whole zoom below the camera's
const city = boot.placeTileUrls({ center: [174.7762, -41.2865], zoom: 12.4 }, 390, 844);
assert.ok(city.length >= 1 && city.length <= 6);
assert.ok(city.every((u) => u.startsWith("https://tiles.placemap.org/places-v2-20260901-grid/12/")));
checks += 2;
// the overview never past its last zoom
assert.ok(boot.placeTileUrls({ center: [0, 0], zoom: 5.9 }, 390, 844).every((u) => /grid\/5\//.test(u)));
checks += 1;

// the camera: a link's own first, then the visitor's country, then the page's
const rc = { homeView: "auto", center: [1, 2], initialZoom: 4.5 };
const table = { zones: { "Pacific/Auckland": "nz" }, cameras: { nz: [174, -41, 5], fj: [178, -17, 6] } };
assert.deepEqual(J(boot.openingCamera(rc, "#map=10/-41.3/174.8", table, "Pacific/Auckland", null, true)), { center: [174.8, -41.3], zoom: 10 });
assert.deepEqual(J(boot.openingCamera(rc, "", table, "Pacific/Auckland", null, true)), { center: [174, -41], zoom: 5 });
assert.deepEqual(J(boot.openingCamera(rc, "", table, "Pacific/Auckland", "fj", true)), { center: [178, -17], zoom: 6 });
assert.deepEqual(J(boot.openingCamera({ center: [1, 2], initialZoom: 4.5 }, "#f=x", table, "Pacific/Auckland", null, true)), { center: [1, 2], zoom: 4.5 });
// held to the least zoom a phone's map allows
assert.equal(boot.openingCamera({ center: [1, 2], initialZoom: 1 }, "", null, null, null, true).zoom, 3);
assert.equal(boot.openingCamera({ center: [1, 2], initialZoom: 1 }, "", null, null, null, false).zoom, 1.5);
// a malformed link camera falls back
assert.deepEqual(J(boot.openingCamera({ center: [1, 2], initialZoom: 4.5 }, "#map=10/95/0", null, null, null, false)), { center: [1, 2], zoom: 4.5 });
checks += 7;
// the runtime's own rule names the same least zooms and phone test
assert.match(runtime, /mobileMinZoom: RC\.enableDensity \|\| RC\.homeView === "world" \? 0 : 3\.0,\n\s*desktopMinZoom: RC\.enableDensity \|\| RC\.homeView === "world" \? 0 : 1\.5,/);
// a world-scale link survives a switch back to dots on the main map
assert.equal(boot.openingCamera({ ...rc, enableDensity: true }, "#map=1/0/12", null, null, null, true).zoom, 1);
checks += 1;
const world = { homeView: "world", center: [12, 20], initialZoom: 0, defaultBasemap: "satellite" };
assert.equal(boot.openingCamera(world, "", table, "Pacific/Auckland", null, true).zoom, 0);
assert.equal(boot.openingCamera(world, "#map=12/35/139", table, null, null, false).zoom, 12);
ctx.window.REGION_CONFIG = world;
assert.equal(boot.styleUrl("k"), "https://api.maptiler.com/maps/satellite/style.json?key=k");
delete ctx.window.REGION_CONFIG;
checks += 3;
assert.ok(runtime.includes('const PHONE_MEDIA = "(max-width: 640px), (pointer: coarse) and (max-height: 480px)";'));
assert.ok(bootSource.includes('var PHONE_MEDIA = "(max-width: 640px), (pointer: coarse) and (max-height: 480px)";'));
checks += 3;

// the tile addresses are the runtime's
assert.ok(runtime.includes(`overview: "${boot.OVERVIEW_TILES}"`), "overview template matches the runtime");
assert.ok(runtime.includes(`places: "${boot.PLACES_TILES}"`), "places template matches the runtime");
assert.ok(runtime.includes(`url: \`https://api.maptiler.com/maps/backdrop/style.json?key=\${encodeURIComponent(MAPTILER_API_KEY)}\``));
assert.equal(boot.styleUrl("k"), "https://api.maptiler.com/maps/backdrop/style.json?key=k");
checks += 4;

// The first style request should overlap the runtime download. No second
// style should be needed for a signed-in overview or a street-level link.
for (const [session, choice, zoom, expected, worldLink = false, hostname = "example.org"] of [
  [null, "toner", 17, "backdrop"],
  ["blocked", null, 17, "backdrop"],
  ["powConvexAuth:v1", null, 4, "backdrop"],
  ["powConvexAuth:v1", null, 15.99, "backdrop"],
  ["powConvexAuth:v1", null, 16, "satellite"],
  ["powConvexAuth:v1", "backdrop", 17, "backdrop"],
  ["powConvexAuth:v1", "toner", 16, "toner"],
  ["powConvexAuth:v1", "satellite", 4, "satellite"],
  ["powConvexAuth:v1", "toner", 2, "satellite", true],
  ["powConvexAuth:v1", "carto-light", 4, null],
  ["powConvexAuth:v1", "unknown", 4, null],
  ["powConvexAuth:preview:v1", "toner", 4, "backdrop"],
  ["powConvexAuth:preview:v1", null, 16, "satellite", false, "test.places-of-worship.pages.dev"],
  ["powConvexAuth:v1", null, 16, "satellite", false, "0123abcd.places-of-worship.pages.dev"]
]) {
  const styles = [];
  const window = {
    REGION_CONFIG: worldLink ? world : rc,
    MAPTILER_API_KEY: "k",
    location: { hostname, hash: "#map=" + zoom + "/-41/174" },
    localStorage: { getItem: (k) => k === session ? "present" : k === "powBackdropChoice:v1" ? choice : null },
    fetch: async (url) => {
      if (url.includes("/maps/")) styles.push(url);
      return { ok: false, arrayBuffer: async () => new ArrayBuffer(0) };
    }
  };
  if (session === "blocked") Object.defineProperty(window, "localStorage", { get() { throw new Error("blocked"); } });
  vm.runInNewContext(bootSource, { window });
  assert.deepEqual(styles, expected ? ["https://api.maptiler.com/maps/" + expected + "/style.json?key=k"] : []);
  checks += 1;
}

// every map page: the key and config, then map-boot.js as a plain script,
// then the runtime; and early connections to the two hosts
const pages = [path.join(apps, "global", "index.html")].concat(
  fs.readdirSync(path.join(apps, "regions")).map((d) => path.join(apps, "regions", d, "index.html")).filter((p) => fs.existsSync(p) && fs.readFileSync(p, "utf8").includes("_shared/region-map.min.js"))
);
assert.ok(pages.length >= 100);
for (const page of pages) {
  const html = fs.readFileSync(page, "utf8");
  const at = (re) => html.search(re);
  const config = at(/<script src="[^"]*config\.public\.js"><\/script>/);
  const rcAt = html.indexOf("window.REGION_CONFIG");
  const bootAt = at(/<script src="[^"]*shared\/map-boot(?:-home)?\.js\?v=\w+"><\/script>/);
  const runtimeAt = at(/<script defer src="[^"]*_shared\/region-map\.min\.js\?v=\w+"><\/script>/);
  const rel = path.relative(apps, page);
  assert.ok(config >= 0 && config < bootAt, `${rel}: config.public.js runs before map-boot.js`);
  assert.ok(rcAt >= 0 && rcAt < bootAt, `${rel}: map-boot.js follows REGION_CONFIG`);
  assert.ok(bootAt < runtimeAt, `${rel}: map-boot.js before the runtime`);
  assert.ok(html.includes('<link rel="preconnect" href="https://api.maptiler.com" crossorigin>'), `${rel}: preconnect to the basemap host`);
  assert.ok(html.includes('<link rel="preconnect" href="https://tiles.placemap.org" crossorigin>'), `${rel}: preconnect to the place-tile host`);
  assert.doesNotMatch(html, /_shared\/region-map\.js\?v=/, `${rel}: loads the minified runtime, not the source`);
  // the map library, the runtime and the boot script are asked for from the
  // head, at high priority, by the same addresses the scripts load
  for (const re of [/<script src="([^"]*config\.public\.js)"><\/script>/, /<script defer src="([^"]*maplibre-gl\.js)"><\/script>/, /<script defer src="([^"]*_shared\/region-map\.min\.js\?v=\w+)"><\/script>/, /<script src="([^"]*shared\/map-boot(?:-home)?\.js\?v=\w+)"><\/script>/]) {
    const src = html.match(re)[1];
    const preload = html.indexOf(`<link rel="preload" href="${src}" as="script" fetchpriority="high">`);
    assert.ok(preload > 0 && preload < html.indexOf("</head>"), `${rel}: ${src} preloaded from the head`);
    checks += 1;
  }
  checks += 6;
}

// the global map takes its time-zone table and the boot script as one file,
// built from the two (scripts/build_runtime.mjs keeps it current)
{
  const global = fs.readFileSync(path.join(apps, "global", "index.html"), "utf8");
  assert.doesNotMatch(global, /<script src="[^"]*tz-home\.js/, "no separate time-zone script");
  assert.match(global, /<script src="\.\.\/shared\/map-boot-home\.js\?v=\w+"><\/script>/);
  const home = fs.readFileSync(path.join(__dirname, "map-boot-home.js"), "utf8");
  const table = fs.readFileSync(path.join(__dirname, "data", "tz-home.js"), "utf8");
  const source = vm.createContext({ window: {} });
  vm.runInContext(table, source);
  const hctx = vm.createContext({ window: {} });
  vm.runInContext(home, hctx);
  assert.deepEqual(J(hctx.window.POW_TZ_HOME), J(source.window.POW_TZ_HOME), "all zone names and camera coordinates survive packing");
  assert.deepEqual(J(hctx.window.PowBoot.openingCamera({ homeView: "auto" }, "", hctx.window.POW_TZ_HOME, "Pacific/Auckland")), J(boot.openingCamera({ homeView: "auto" }, "", source.window.POW_TZ_HOME, "Pacific/Auckland")));
  checks += 4;
}

// the runtime's style transform
function lift(marker) {
  const start = runtime.indexOf(marker);
  assert.ok(start >= 0, marker);
  return runtime.slice(start, runtime.indexOf("\n}\n", start) + 2);
}
const tctx = vm.createContext({});
vm.runInContext(`${runtime.match(/^const TILEJSON_FIELDS = [^\n]*;$/m)[0]}\n${lift("function spriteUsers(")}\n${lift("function preparedBasemapStyle(")}\nthis.spriteUsers = spriteUsers; this.preparedBasemapStyle = preparedBasemapStyle;`, tctx);
const style = {
  version: 8,
  sprite: "https://api.maptiler.com/sprites/general/sprite",
  sources: { planet: { type: "vector", url: "https://api.maptiler.com/tiles/v3/tiles.json?key=k" }, dem: { type: "raster-dem", url: "https://x/tiles.json" } },
  layers: [{ id: "water", type: "fill", paint: { "fill-color": "#00f" } }, { id: "label", type: "symbol", layout: { "text-field": "{name}" } }]
};
const out = tctx.preparedBasemapStyle(style, { "https://api.maptiler.com/tiles/v3/tiles.json?key=k": { tiles: ["https://t/{z}/{x}/{y}"], maxzoom: 15, attribution: "© x", vector_layers: [{ id: "water" }], extra: 1 } });
assert.equal(out.sprite, undefined, "no layer draws from the sprite: it is left out");
assert.equal(style.sprite, "https://api.maptiler.com/sprites/general/sprite", "the fetched style itself is untouched");
assert.deepEqual(JSON.parse(JSON.stringify(out.sources.planet)), { tiles: ["https://t/{z}/{x}/{y}"], maxzoom: 15, attribution: "© x", vector_layers: [{ id: "water" }], type: "vector" });
assert.equal(out.sources.dem.url, "https://x/tiles.json", "a tile list not yet fetched stays an address");
checks += 4;
for (const [part, key] of [["layout", "icon-image"], ["paint", "fill-pattern"], ["paint", "line-pattern"]]) {
  const withIcon = { ...style, layers: style.layers.concat([{ id: "poi", type: "symbol", [part]: { [key]: "x" } }]) };
  assert.deepEqual(Array.from(tctx.spriteUsers(withIcon)), ["poi"]);
  assert.equal(tctx.preparedBasemapStyle(withIcon, null).sprite, style.sprite, `a layer with ${key} keeps the sprite`);
  checks += 2;
}
// the opening style is taken whole from map-boot.js once it holds the style
// and its tile lists, for the same address only
{
  const hctx = vm.createContext({});
  vm.runInContext(`${runtime.match(/^const TILEJSON_FIELDS = [^\n]*;$/m)[0]}\n${lift("function spriteUsers(")}\n${lift("function preparedBasemapStyle(")}\n${lift("function heldOpeningStyle(")}\nthis.heldOpeningStyle = heldOpeningStyle;`, hctx);
  const url = "https://api.maptiler.com/maps/backdrop/style.json?key=k";
  const tj = { "https://api.maptiler.com/tiles/v3/tiles.json?key=k": { tiles: ["https://t/{z}/{x}/{y}"] } };
  const got = hctx.heldOpeningStyle({ held: { url, style }, tilejson: tj }, url);
  assert.deepEqual(J(got.sources.planet.tiles), ["https://t/{z}/{x}/{y}"], "the tile list is written in");
  assert.equal(got.sprite, undefined);
  assert.equal(hctx.heldOpeningStyle({ held: { url, style }, tilejson: tj }, "https://api.maptiler.com/maps/streets/style.json?key=k"), null, "another style is asked for by address");
  assert.equal(hctx.heldOpeningStyle({ held: null, tilejson: tj }, url), null, "nothing held yet");
  assert.equal(hctx.heldOpeningStyle(undefined, url), null);
  assert.match(bootSource, /boot\.held = style \? \{ url: styleUrl\(key\), style: style \} : null;/);
  checks += 6;
}
// every basemap load goes through the transform, with the local glyphs kept
assert.match(runtime, /map\.setStyle\(initialStyle, basemapStyleOptions\(\)\);/);
assert.match(runtime, /localIdeographFontFamily: "sans-serif",/);
assert.doesNotMatch(runtime, /new maplibregl\.Map\(\{\n\s*container: "map",\n\s*style:/, "the constructor sets no style of its own");
// a style that never loaded (a refused key) cannot hold back the fallback:
// the transform is asked for only when the style before it has loaded
assert.match(runtime, /if \(!map\.style \|\| map\.style\._loaded\) opts\.transformStyle = /);
checks += 4;

// The two possible orders of arrival for the opening style and the runtime.
// The stub makes the map library request a source list only when the handed-off
// style still refers to it by URL.
function openingHandoff() {
  const url = "https://api.maptiler.com/maps/backdrop/style.json?key=k";
  const sourceUrl = "https://example.invalid/tiles.json";
  const taxonomyUrl = "../../../schemas/denomination-taxonomy.json";
  const tilejson = { tiles: ["https://example.invalid/{z}/{x}/{y}"] };
  const source = { type: "vector", url: sourceUrl };
  const openingStyle = { version: 8, sources: { places: source }, layers: [] };
  const requests = [];
  const styles = [];
  const timers = [];
  let finishStyle;
  let finishList;
  const pendingStyle = new Promise((resolve) => { finishStyle = resolve; });
  const pendingList = new Promise((resolve) => { finishList = resolve; });
  const request = (owner, address) => {
    requests.push([owner, address]);
    if (address === url) return pendingStyle;
    if (address === taxonomyUrl) return Promise.resolve({ ok: true, json: () => ({ denominations: [] }) });
    assert.equal(address, sourceUrl);
    return pendingList;
  };
  const context = vm.createContext({
    window: {
      REGION_CONFIG: {},
      MAPTILER_API_KEY: "k",
      location: { hash: "" },
      fetch: (address) => request("boot", address),
    },
    MAPTILER_API_KEY: "k",
    hasMaptilerKey: true,
    initialStyle: url,
    setTimeout: (run) => timers.push(run),
    map: {
      setStyle(style) {
        styles.push(style);
        const address = typeof style === "string" ? style : style.sources.places.url;
        if (address) void request("runtime", address);
      },
    },
  });
  vm.runInContext(bootSource, context);
  vm.runInContext([
    runtime.match(/^const TILEJSON_FIELDS = [^\n]*;$/m)[0],
    runtime.match(/^const BOOT_STYLE_WAIT_MS = [^\n]*;$/m)[0],
    ...["spriteUsers", "preparedBasemapStyle", "basemapStyleOptions", "heldOpeningStyle", "setOpeningStyle"]
      .map((name) => lift(`function ${name}(`)),
  ].join("\n"), context);
  return {
    url, sourceUrl, taxonomyUrl, openingStyle, tilejson, requests, styles, timers,
    opening: context.window.PowBoot,
    startRuntime: () => vm.runInContext("setOpeningStyle()", context),
    replyStyle: () => finishStyle({ ok: true, json: () => openingStyle }),
    replyList: () => finishList({ ok: true, json: () => tilejson }),
  };
}

async function checkOpeningHandoff() {
  {
    const h = openingHandoff();
    h.startRuntime();
    h.replyStyle();
    await new Promise(setImmediate);
    assert.equal(h.opening.held?.url, h.url, "the style is held by its requested address");
    assert.deepEqual(h.requests, [["boot", h.url], ["boot", h.taxonomyUrl], ["runtime", h.sourceUrl]],
      "the ready runtime starts its own source request while the list is still pending");
    assert.equal(h.styles.length, 1, "runtime starts rendering before the list responds");
    assert.equal(h.styles[0].sources.places.url, h.sourceUrl, "the runtime still has the source address");
    h.replyList();
    for (const timer of h.timers) timer();
    assert.equal(h.styles.length, 1, "the watchdog does not set the opening style again");
    checks += 5;
  }
  {
    const h = openingHandoff();
    h.replyStyle();
    await h.opening.style;
    assert.deepEqual(h.requests, [["boot", h.url], ["boot", h.taxonomyUrl], ["boot", h.sourceUrl]],
      "boot starts the list request when the runtime has not arrived");
    h.startRuntime();
    assert.equal(h.styles.length, 0, "runtime waits for the list already in flight");
    h.replyList();
    const held = await h.opening.ready;
    assert.equal(held.url, h.url, "the held style retains the address of the original request");
    assert.equal(held.style.sources.places.url, h.sourceUrl, "the held style remains unmodified for caching");
    assert.equal(h.styles.length, 1);
    assert.deepEqual(J(h.styles[0].sources.places), { type: "vector", tiles: h.tilejson.tiles },
      "the runtime receives the already-fetched list inline");
    for (const timer of h.timers) timer();
    assert.deepEqual(h.requests, [["boot", h.url], ["boot", h.taxonomyUrl], ["boot", h.sourceUrl]], "no duplicate style or list request");
    checks += 7;
  }
}

async function checkTaxonomyHandoff() {
  const code = "christian.catholic";
  const taxonomy = { denominations: [{ code }], religions: [] };
  for (const [page, rc, useBoot, failures] of [
    ["apps/global/", { schemaBase: "../../schemas/" }, true, 0],
    ["apps/regions/nz/", {}, true, 0],
    ["apps/regions/nz/", {}, false, 0],
    ["apps/global/", { schemaBase: "../../schemas/" }, true, 1],
    ["apps/regions/nz/", {}, true, 1],
    ["apps/regions/nz/", {}, true, 2],
  ]) {
    const requests = [];
    const pageUrl = new URL(page, "https://example.invalid/");
    const fetch = async (address) => {
      requests.push(new URL(address, pageUrl).href);
      if (requests.length <= failures) throw new Error("offline");
      return { ok: true, json: () => taxonomy };
    };
    const context = vm.createContext({
      window: { REGION_CONFIG: rc, fetch, location: { hash: "" } },
      fetch, RC: rc, CHRISTIAN_BUCKET_CODES: [code], KNOWN_RELIGIONS: [],
      countLabels: [], religionFilterState: {}, denomFilterState: {},
      denominationLabelMap: () => new Map(),
      religionTagMap: () => new Map(),
      refreshTraditionSpellings() {},
      christianBuckets: null,
      searchTaxonomy: null,
      readHashParam: () => "catholic",
      buildFilterUi() {},
      filtersBootstrapped: false,
    });
    if (useBoot) vm.runInContext(bootSource, context);
    await vm.runInContext([
      runtime.match(/^const SCHEMA_BASE = [^\n]*;$/m)[0],
      lift("function applyTokensToFilterState("),
      lift("function filterStateToTokens("),
      lift("function christianTotals("),
      'function applyFilters() { window.tokens = filterStateToTokens().join(","); }',
      lift("async function loadDenominationBuckets("),
      "loadDenominationBuckets();",
    ].join("\n"), context);
    assert.deepEqual(requests, Array(failures ? 2 : 1).fill("https://example.invalid/schemas/denomination-taxonomy.json"),
      `${page} retries only a failed prefetch`);
    assert.equal(context.searchTaxonomy, failures === 2 ? null : taxonomy);
    assert.equal(context.filtersBootstrapped, true);
    if (failures < 2) {
      assert.equal(context.window.tokens, "catholic", "the shared exclusion survives filter bootstrap");
      checks += 1;
    }
    checks += 3;
    if (useBoot) {
      assert.equal(await context.window.PowBoot.taxonomy, failures ? null : taxonomy);
      checks += 1;
    }
  }
}

checkOpeningHandoff().then(checkTaxonomyHandoff).then(() => {
  console.log(`map-boot: ${checks} checks passed`);
}).catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
