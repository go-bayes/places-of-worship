// a first visit spends its bandwidth on the map in view: the global map's
// country warm waits for the visitor's first press, key or wheel (or a quiet
// quarter-minute), the page opens its tile hosts' connections early, and the
// registry the page already holds is not fetched again
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const read = (p) => fs.readFileSync(path.join(__dirname, "..", "..", "..", p), "utf8");
const switcher = read("apps/shared/datamaps-switcher.js");
const runtime = read("apps/regions/_shared/region-map.js");
const global = read("apps/global/index.html");
let checks = 0;

assert.match(switcher, /afterEngagement\(warmHome\);/);
assert.match(switcher, /window\.datamapsPrefetchCountry = \(code\) => \{ afterEngagement\(\(\) => \{ void prefetchCountry\(code, true, true\); \}\); \};/);
assert.match(switcher, /const events = \["pointerdown", "keydown", "wheel"\];/);
assert.match(switcher, /timer = window\.setTimeout\(go, 15000\);/);
assert.match(switcher, /if \(currentCode\) \{ callback\(\); return; \}/, "a country page warms its neighbours as before");
checks += 5;
assert.match(global, /<link rel="preconnect" href="https:\/\/api\.maptiler\.com" crossorigin>/);
assert.match(global, /<link rel="preconnect" href="https:\/\/tiles\.placemap\.org" crossorigin>/);
checks += 2;
assert.match(runtime, /let doc = window\.POW_COUNTRY_REGISTRY \|\| null;/);
checks += 1;
console.log(`first-visit-weight.test.cjs ok (${checks} checks)`);
