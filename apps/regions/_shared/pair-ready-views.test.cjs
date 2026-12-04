// a ready pair counts a fixed box round each city, so it reads the same on
// every screen; the lead tradition needs enough places to be read by share;
// two views too far apart to outline together say so; a list from the
// comparison gives the comparison's count; the census marks a span across a
// change of basis; the place count names its map and date; a point chosen in
// place of a location; and the sentence and list under recorded starts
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
function constant(name) {
  const start = source.indexOf(`const ${name} = `);
  if (start < 0) throw new Error(`no constant ${name}`);
  return source.slice(start, source.indexOf(";\n", start) + 2);
}
const sandbox = {};
vm.createContext(sandbox);
vm.runInContext(["PAIR_MIN_EACH", "PAIR_MIN_ONE", "PAIR_MIN_GAP", "PAIR_ALIKE_GAP", "MIXED_CITIES"].map(constant).join("") +
  ["pairRowCanLead", "haversineMetres", "pairViewTotalWords", "boxAround", "marksClear", "pairFitPadding", "pairCopyText", "pairListHeadingWords", "pairListCountText",
    "mixedCity", "cityInBox", "readyPairCities", "compareYearNote", "censusBasisKey", "censusChangeLines", "compareLines", "listedStartsCount", "decadeSpanWords",
    "busiestDecadeSentence", "reportBannerWords", "escText", "censusPlaceTotalHtml", "shareText"].map(lift).join("\n") +
  "\nthis.json = (fn, ...args) => JSON.stringify(this[fn](...args));", sandbox);
const call = (fn, ...args) => JSON.parse(vm.runInContext(`json(${JSON.stringify(fn)}, ...${JSON.stringify(args)})`, sandbox));
let checks = 0;

// the lead tradition: 10 places in each view, or 10 in one with shares 10
// points apart; never the places with no tradition recorded
assert.equal(call("pairRowCanLead", { key: "muslim", a: 10, b: 10, aShare: 5, bShare: 6 }), true);
assert.equal(call("pairRowCanLead", { key: "muslim", a: 10, b: 0, aShare: 12, bShare: 0 }), true);
assert.equal(call("pairRowCanLead", { key: "muslim", a: 10, b: 0, aShare: 8, bShare: 0 }), false, "10 in one view, 8 points apart");
assert.equal(call("pairRowCanLead", { key: "muslim", a: 9, b: 9, aShare: 40, bShare: 2 }), false, "9 in each");
assert.equal(call("pairRowCanLead", { key: "unrecorded", a: 40, b: 40, aShare: 40, bShare: 2 }), false);
checks += 5;

// a column's total says how wide its view is
const box = call("boxAround", [174.7762, -41.2865], 6);
assert.equal(box.length, 4);
assert.match(call("pairViewTotalWords", box, 126), /^View about 6 km across: 126 places$/);
assert.equal(call("pairViewTotalWords", [174, -42, 176, -40], 1), "View about 168 km across: 1 place");
assert.equal(call("pairViewTotalWords", null, 1234), "1,234 places");
// the box is the same width wherever the city stands
const north = call("boxAround", [103.854, 1.301], 6);
assert.match(call("pairViewTotalWords", north, 168), /^View about 6 km across/);
checks += 5;

// both marks clear of the chrome and inside the screen, or the views are
// too far apart to outline together
const chrome = [{ left: 0, top: 500, right: 390, bottom: 844 }];
assert.equal(call("marksClear", [[100, 100], [300, 300]], chrome, 390, 844, 12), true);
assert.equal(call("marksClear", [[100, 100], [300, 495]], chrome, 390, 844, 12), false, "a mark under the sheet");
assert.equal(call("marksClear", [[5, 100]], [], 390, 844, 12), false, "a mark at the screen's edge");
const pad = call("pairFitPadding", [{ left: 12, top: 400, right: 378, bottom: 780 }, { left: 12, top: 12, right: 230, bottom: 74 }], 390, 844, { left: 12, top: 400 });
assert.ok(pad.bottom >= 844 - 400 + 24 && pad.top >= 74 + 24, JSON.stringify(pad));
checks += 4;

// Copy link: the finding, then the link
assert.equal(call("pairCopyText", "The largest difference is Christian.", "https://example.org/#map=1/2/3"), "The largest difference is Christian.\nhttps://example.org/#map=1/2/3");
assert.equal(call("pairCopyText", "", "https://example.org/"), "https://example.org/");
checks += 2;

// a list opened from the comparison is headed with the comparison's count
assert.equal(call("pairListHeadingWords", 1234), "1,234 places from the comparison");
assert.equal(call("pairListHeadingWords", 1), "1 place from the comparison");
assert.equal(call("pairListCountText", 1234, 50), "The 50 nearest the centre are listed");
assert.equal(call("pairListCountText", 17, 17), "Nearest the centre first");
checks += 4;

// the first-visit pair: the visitor's city beside the first mixed city,
// whatever the turn; "Somewhere mixed" takes the turn
const cities = [{ label: "Wellington", coords: [174.78, -41.29] }, { label: "London", coords: [-0.13, 51.5] }, { label: "Singapore", coords: [103.82, 1.35] }, { label: "Mauritius", coords: [57.55, -20.35] }];
assert.deepEqual(call("readyPairCities", cities, [166, -47.5, 179, -34]).map((c) => c.label), ["Wellington", "Singapore"]);
assert.deepEqual(call("readyPairCities", cities, [-8, 49, 2, 61]).map((c) => c.label), ["London", "Singapore"]);
assert.equal(call("mixedCity", cities, [], 0).label, "Singapore");
assert.equal(call("mixedCity", cities, [], 1).label, "Mauritius");
assert.equal(call("mixedCity", cities, [], 2).label, "London");
assert.equal(call("mixedCity", cities, [{ label: "London" }], 2).label, "Singapore", "a city taken is passed over");
assert.equal(call("mixedCity", cities, [], 7).label, "Singapore", "the turn wraps");
checks += 7;

// a span across a change of census basis keeps its two values, says so and
// has no change
const basisLines = call("censusChangeLines", [[1967, 6, "aged 15+"], [1999, 0, ""], [2009, 0.1, ""]], { percent: true });
assert.equal(basisLines[0].words, "1967 to 1999: 6.0% and 0.0% · Different census basis");
assert.equal(basisLines[0].delta, null);
assert.equal(basisLines[1].words, "1999 to 2009: up 0.1 points");
const changeLines = call("censusChangeLines", [[1967, 3, "aged 15+"], [1999, -1, ""]], { change: true, percent: true });
assert.equal(changeLines[0].words, "1967 to 1999: Different census basis");
assert.equal(call("censusBasisKey", { population_total_basis: "persons aged 15+ stating a religion" }), "aged 15+");
assert.equal(call("censusBasisKey", { quality_flag: "religion_published_by_island_not_area_council_2009" }), "island values");
assert.equal(call("censusBasisKey", { quality_flag: "province_2020_includes_urban_derived" }), "");
checks += 7;

// the comparison of two areas marks the year that starts a new basis
const years = [1967, 1999];
const cmp = vm.runInContext(`compareLines(${JSON.stringify(years)}, [[1967, 6], [1999, 1]], [[1967, 4], [1999, 2]], { percent: true, basisFor: (y) => (y === 1967 ? "aged 15+|aged 15+" : "|") })`, sandbox);
assert.match(cmp[cmp.length - 1].note, /Different census basis/);
const cmpChange = vm.runInContext(`compareLines(${JSON.stringify(years)}, [[1967, 6], [1999, 1]], [[1967, 4], [1999, 2]], { change: true, percent: true, basisFor: (y) => (y === 1967 ? "aged 15+|aged 15+" : "|") })`, sandbox);
assert.equal(cmpChange[cmpChange.length - 1].a.text, "Different census basis");
checks += 2;

// the area card's count of places: the map, its date and that it is the same
// for every census year; no tag name
const total = call("censusPlaceTotalHtml", 137, 8.94, "1 September 2026");
assert.match(total, /137 places of worship mapped in OpenStreetMap on 1 September 2026<\/strong>: today&#39;s map, the same for every census year\. That is 8\.9 per 10,000 residents\./);
assert.doesNotMatch(total, /amenity/);
assert.match(call("censusPlaceTotalHtml", 1, null, ""), /1 place of worship mapped in OpenStreetMap<\/strong>/);
checks += 3;

// a point chosen in place of a location
assert.equal(call("reportBannerWords", "point", true), "Tap the map to choose a point.");
assert.match(call("reportBannerWords", "point", false), /press Enter to place the pin at its centre/);
assert.equal(call("reportBannerWords", "report", true), "Tap the map where the missing place is.");
checks += 3;

// recorded starts: what a bar listed, and the closing sentence
const tally = [{ decade: 1840, count: 2 }, { decade: 1850, count: 1 }, { decade: 1860, count: 0 }];
assert.equal(call("listedStartsCount", tally, 1850, 10), 1);
assert.equal(call("listedStartsCount", tally, 1840, 20), 3);
assert.equal(call("decadeSpanWords", 1840, 20), "1840s and 1850s");
assert.equal(call("busiestDecadeSentence", { decade: 2000, count: 3, tied: [2000] }, 17, 11), "The 2000s added the most recorded starts here (3). Of 28 places, 17 have a recorded start and 11 have none.");
checks += 4;

// a ready pair's box is counted under the summary's own checks: a failed
// tile, or tiles still arriving when the wait ran out, make its count
// partial, so the pair gives counts only and says why
{
  const box = {
    SAMPLED_BELOW_ZOOM: 11, KNOWN_RELIGIONS: [], religionTags: {}, LAYERS: { places: "p", overview: "o" }, SOURCES: { places: "ps", overview: "os" }, DATED: { layer: "d", windowLayer: "dw", areaLayer: "da", source: "ds" },
    effectiveDotMode: () => "all", summaryLayers: () => ["p"], placesCountsSampled: () => false, drawnPlacesTileZooms: () => [14],
    traditionTally: (features) => ({ total: features.length, counts: {} }), religionTagMap: () => ({}),
    placesLoadProblem: null, settled: true,
    map: { getLayer: () => true, getZoom: () => 13, project: ([x, y]) => ({ x, y }), queryRenderedFeatures: () => [{ geometry: { type: "Point", coordinates: [1, 1] } }], isSourceLoaded: () => box.settled, getSource: () => ({}) }
  };
  vm.createContext(box);
  vm.runInContext(["sourceSettled", "measureBox"].map(lift).join("\n"), box);
  const measure = () => JSON.parse(vm.runInContext("JSON.stringify(measureBox([0, 0, 2, 2]))", box));
  assert.equal(measure().partial, false, "a settled box with no failure is whole");
  box.settled = false;
  assert.equal(measure().partial, true, "tiles still arriving make it partial");
  box.settled = true;
  box.placesLoadProblem = "tiles";
  const failed = measure();
  assert.equal(failed.partial, true, "a failed tile makes it partial");
  assert.equal(failed.coverage, "partial");
  checks += 4;
}

console.log(`pair-ready-views: ${checks} checks passed`);
