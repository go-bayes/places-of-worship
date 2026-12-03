// the background map falls back to the plainer openstreetmap one when the
// chosen style is refused (a blocked key, no credit, too many requests),
// cannot be reached (connection refused, offline with nothing kept, a server
// error) or hangs past a short wait; the banner then says a plainer map is
// showing, and the places are not counted as missing
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const source = fs.readFileSync(path.join(__dirname, "region-map.js"), "utf8");
function lift(name) {
  const start = source.indexOf(`function ${name}(`);
  if (start < 0) throw new Error(`no function ${name}`);
  return source.slice(start, source.indexOf("\n}\n", start) + 3);
}
const sandbox = {};
vm.createContext(sandbox);
vm.runInContext(lift("basemapFailure"), sandbox);
const failure = (e, loaded) => sandbox.basemapFailure(e, loaded);
const STYLE = "https://api.maptiler.com/maps/backdrop/style.json?key=k";
let checks = 0;

// refused: the key, the credit or the rate
for (const status of [401, 402, 403, 429]) assert.equal(failure({ error: { status, url: STYLE } }, false), "refused");
assert.equal(failure({ error: { status: 403, url: "https://api.maptiler.com/tiles/v3/1/2/3.pbf?key=k" }, sourceId: "maptiler_planet" }, true), "refused", "a refused tile of a drawn style too");
checks += 5;

// unreachable: the style document never arrived
assert.equal(failure({ error: new TypeError("Failed to fetch") }, false), "unreachable", "connection refused or offline");
assert.equal(failure({ error: { status: 503, url: STYLE } }, false), "unreachable", "a server error");
assert.equal(failure({ error: { status: 404, url: STYLE } }, false), "unreachable");
checks += 3;

// not the basemap's to answer
assert.equal(failure({ error: new TypeError("Failed to fetch") }, true), null, "a drawn style keeps a flaky request to itself");
assert.equal(failure({ error: new TypeError("Failed to fetch"), sourceId: "maptiler_planet" }, true), null);
assert.equal(failure({ error: { status: 503, url: "https://tiles.placemap.org/places/1/2/3.pbf" }, sourceId: "places" }, false), null, "the places have their own banner");
assert.equal(failure({}, false), null);
checks += 4;

// the fallback, the wait and the words
assert.match(source, /const BASEMAP_STYLE_WAIT_MS = 6000;/);
const watch = lift("watchBasemapStyle");
assert.match(watch, /if \(map\.style && !map\.style\._loaded\) fallBackToPlainBasemap\(\);/, "a hung style takes the fallback");
assert.match(source, /watchBasemapStyle\(\);\nmap\.on\("error", \(e\) => \{/, "the opening style is watched from the start");
const fall = lift("fallBackToPlainBasemap");
assert.match(fall, /map\.setStyle\(cartoStyle\.style, basemapStyleOptions\(\)\);/);
assert.match(fall, /map\.once\("style\.load", \(\) => \{\n\s*if \(typeof showBasemapFallback === "function"\) showBasemapFallback\(true\);/, "the notice waits for the plainer map to load");
assert.match(source, /The chosen background map could not load, so a plainer one is showing\. The places are not affected\./);
assert.match(lift("renderMapBanner"), /const text = placesLoadProblem \? mapProblemMessage\(placesLoadProblem\) : notice \? BASEMAP_FALLBACK_MESSAGE : "";/, "a fault outranks the notice");
assert.doesNotMatch(lift("showBasemapFallback"), /placesLoadProblem = /, "the notice never marks the places as missing");
assert.match(source, /if \(activeBasemapId !== cartoStyle\.id \|\| \(e && e\.basemapFellBack\)\) return;/, "the failure that brought the fallback in is not read as the fallback's");
checks += 9;

console.log(`basemap-fallback.test.cjs ok (${checks} checks)`);
