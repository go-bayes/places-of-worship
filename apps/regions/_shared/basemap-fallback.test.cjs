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
assert.match(source, /const BASEMAP_STYLE_WAIT_MS = 4000;/);
const watch = lift("watchBasemapStyle");
assert.match(watch, /if \(!map\.style\._loaded\) fallBackToPlainBasemap\(\);/, "a hung style takes the fallback");
// behaviour: the watch over each state of the map's style
{
  const timers = [];
  const box = { BASEMAP_STYLE_WAIT_MS: 4000, cartoStyle: { id: "carto-light" }, activeBasemapId: "backdrop", basemapWatch: null, fellBack: 0,
    map: { style: undefined }, setTimeout: (fn) => { timers.push(fn); return timers.length; }, clearTimeout() {},
    fallBackToPlainBasemap() { box.fellBack += 1; } };
  vm.createContext(box);
  vm.runInContext(watch + "\nwatchBasemapStyle();", box);
  timers.shift()();
  assert.equal(box.fellBack, 0, "no style yet: the watch waits on, never acting on a missing style");
  assert.equal(timers.length, 1, "and is armed again");
  box.map.style = { _loaded: false };
  timers.shift()();
  assert.equal(box.fellBack, 1, "a style set but not loaded within the wait takes the fallback");
  box.map.style = { _loaded: true };
  vm.runInContext("watchBasemapStyle();", box);
  timers.shift()();
  assert.equal(box.fellBack, 1, "a loaded style stands");
}
// the opening style, set late, starts the watch afresh
assert.match(lift("setOpeningStyle"), /if \(!asHeld\(\)\) map\.setStyle\(initialStyle, basemapStyleOptions\(\)\);\n    \/\/ the style just set has the whole wait before the fallback\n    if \(typeof watchBasemapStyle === "function"\) watchBasemapStyle\(\);/);
// one fallback path: no other handler swaps the style on a maptiler error
assert.doesNotMatch(source, /map\.setStyle\(cartoStyle\.style\);/, "no leftover handler bypasses the fallback");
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
