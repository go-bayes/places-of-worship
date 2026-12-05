// what a first visit loads and keeps: the pages the worker is told to keep
// for a visit without a connection (idleWarmPages, lifted from the
// runtime), each country's own outline file in place of the whole manifest,
// and the display copy of new zealand's boundaries
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const runtime = fs.readFileSync(path.join(__dirname, "region-map.js"), "utf8");
const apps = path.join(__dirname, "..", "..");
let checks = 0;
function lift(marker) {
  const start = runtime.indexOf(marker);
  assert.ok(start >= 0, marker);
  return runtime.slice(start, runtime.indexOf("\n}\n", start) + 2);
}
const ctx = vm.createContext({ URL });
vm.runInContext(`${lift("function idleWarmPages(")}\n${lift("function firstVisitWarmPages(")}\nthis.idleWarmPages = idleWarmPages; this.firstVisitWarmPages = firstVisitWarmPages;`, ctx);
const J = (v) => JSON.parse(JSON.stringify(v));

// the global map keeps the visitor's own country page (when it has one) and the guides
assert.deepEqual(J(ctx.idleWarmPages({ here: "https://religionmap.org/apps/global/", regionsBase: "../regions/", guidesBase: "../regions/../guides/", countryCode: null, homeCode: "nz", pageCodes: ["nz", "vu"] })), [
  "https://religionmap.org/apps/regions/nz/",
  "https://religionmap.org/apps/guides/definition.html",
  "https://religionmap.org/apps/guides/ra.html"
]);
// a home country without a page: the guides alone
assert.deepEqual(J(ctx.idleWarmPages({ here: "https://religionmap.org/apps/global/", regionsBase: "../regions/", guidesBase: "../regions/../guides/", countryCode: null, homeCode: "fr", pageCodes: ["nz"] })).length, 2);
// a country page keeps the global map
assert.deepEqual(J(ctx.idleWarmPages({ here: "https://religionmap.org/apps/regions/vu/", regionsBase: "../", guidesBase: "../../guides/", countryCode: "VU", homeCode: null, pageCodes: [] }))[0], "https://religionmap.org/apps/global/");
checks += 3;
// a first visit keeps the other map page and the definition guide (which
// "About these counts" opens); the evidence guide waits for a visit the
// worker already answered
assert.deepEqual(J(ctx.firstVisitWarmPages([
  "https://religionmap.org/apps/regions/nz/",
  "https://religionmap.org/apps/guides/definition.html",
  "https://religionmap.org/apps/guides/ra.html"
])), ["https://religionmap.org/apps/regions/nz/", "https://religionmap.org/apps/guides/definition.html"]);
assert.match(runtime, /const warmNow = MAP_SW_CONTROLLED_AT_LOAD \? pages : firstVisitWarmPages\(pages\);/);
assert.match(runtime, /const urls = warmNow\.filter\(\(href\) => !ahead\.has\(pagePathKey\(href\)\)\);\n    if \(urls\.length\) worker\.postMessage\(\{ type: "warm-pages", urls \}\);/);
// each page fetched once on a first visit: the switcher leaves to the worker
// the pages it keeps
assert.match(runtime, /window\.__powWorkerPages = new Set\(warmNow\.map\(pagePathKey\)\);/);
assert.match(fs.readFileSync(path.join(__dirname, "..", "..", "shared", "datamaps-switcher.js"), "utf8"), /const kept = window\.__powWorkerPages;\n        if \(kept && kept\.has\(url\.pathname\.replace\(\/index\\\.html\$\/, ""\)\)\) return;/);
checks += 5;
// the opening script forces no layout to place the chrome: its measures wait
// for each resize observer's first call, and the short-screen check is a
// media query rather than a read of the window's height
assert.equal((runtime.match(/if \(typeof ResizeObserver !== "function"\) measure\(\);/g) || []).length, 5);
assert.match(runtime, /if \(window\.matchMedia\("\(max-height: 340px\)"\)\.matches\) \{/);
checks += 2;

// every outline file holds its manifest entry, and every country page has one
const manifest = JSON.parse(fs.readFileSync(path.join(apps, "regions", "_shared", "data", "region-bboxes.json"), "utf8"));
for (const region of manifest.regions.filter((r) => Array.isArray(r.rings) && r.rings.length)) {
  const file = JSON.parse(fs.readFileSync(path.join(apps, "regions", "_shared", "data", "outlines", `${region.code}.json`), "utf8"));
  assert.equal(JSON.stringify(file.regions), JSON.stringify([region]));
  checks += 1;
}
for (const dir of fs.readdirSync(path.join(apps, "regions"))) {
  const page = path.join(apps, "regions", dir, "index.html");
  if (!fs.existsSync(page) || !fs.readFileSync(page, "utf8").includes("countryCode:")) continue;
  const code = fs.readFileSync(page, "utf8").match(/countryCode: "([A-Z]{2})"/);
  if (!code) continue;
  assert.ok(fs.existsSync(path.join(apps, "regions", "_shared", "data", "outlines", `${code[1].toLowerCase()}.json`)), `${dir}: outline file`);
  checks += 1;
}

// the display copy: the same areas, names and codes, coordinates to five places
const source = JSON.parse(fs.readFileSync(path.join(apps, "regions", "nz", "data", "territorial_authorities.geojson"), "utf8"));
const display = JSON.parse(fs.readFileSync(path.join(apps, "regions", "nz", "data", "territorial_authorities.display.geojson"), "utf8"));
assert.equal(display.features.length, source.features.length);
assert.deepEqual(display.features.map((f) => f.properties), source.features.map((f) => f.properties));
const decimals = JSON.stringify(display.features.map((f) => f.geometry.coordinates)).match(/\.\d+/g).map((d) => d.length - 1);
assert.ok(Math.max(...decimals) <= 5);
assert.match(fs.readFileSync(path.join(apps, "regions", "nz", "index.html"), "utf8"), /boundaries: "data\/territorial_authorities\.display\.geojson"/);
checks += 4;

console.log(`first load: ${checks} checks passed`);
