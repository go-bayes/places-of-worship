// the summary's total and last line, the pinned pair's columns, sentence and
// link, the search's ranking (a city before places), the suburbs the
// background map draws, the address matches offered before the map moves,
// the search button's words and the ready comparison's name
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
const sandbox = {
  summaryRows: (s) => Object.entries(s.counts).map(([key, count]) => ({ key, count })),
  countLabels: {},
  lookupCandidate: (query) => ({ kind: "lookup", query }),
  geocodeZoom: (kind) => ({ City: 12, Town: 12, Suburb: 14, Village: 14, Locality: 14 }[kind] || 15)
};
vm.createContext(sandbox);
vm.runInContext(["SEARCH_MIN_CHARS", "SEARCH_LIMIT", "LABEL_KIND_WORD", "PAIR_MIN_TOTAL", "PAIR_MIN_EACH", "PAIR_MIN_ONE", "PAIR_MIN_GAP", "PAIR_ALIKE_GAP", "LOOKUP_TIMEOUT_MS", "MIXED_CITIES"].map(constant).join("") +
  ["searchFold", "fuzzyFold", "editDistance", "nearMiss", "haversineMetres", "summaryTotalLine", "summaryFooterLine", "summaryCoverageWords",
    "pinnedViewRecord", "pinCoverageWords", "pinColumnFacts", "pinSharedFacts", "pinRuleWhat", "pinGapReason", "pairRowCanLead", "pinPairReading", "pinLargestDifference", "pinOrderedRows", "nameWithoutRepeats", "pinViewName", "pinColumnTitle", "parsePlacesLayer",
    "pinCompareRows", "pinLinkHash", "shareableView", "roundNearFixes", "cameraHashValue", "readyPairCities", "mixedCity", "cityInBox",
    "localSearchCandidates", "basemapLabelCandidates", "withoutCityRepeats", "censusLevelsFromPage", "cachedAreaEntries", "cachedAreaCandidates",
    "plausibleAddresses", "searchButtonWords", "readyCompareLabel", "lookupStageWords", "noResultWords"].map(lift).join("\n") +
  "\nthis.json = (fn, ...args) => JSON.stringify(this[fn](...args));", sandbox);
const call = (fn, ...args) => JSON.parse(vm.runInContext(`json(${JSON.stringify(fn)}, ...${JSON.stringify(args)})`, sandbox));
let checks = 0;

// the summary's total says what it covers; its last line is one short line
assert.equal(call("summaryTotalLine", 126), "126 mapped places in this view");
assert.equal(call("summaryTotalLine", 1), "1 mapped place in this view");
assert.equal(call("summaryTotalLine", 30, "Kilbirnie"), "30 mapped places in view near Kilbirnie");
assert.equal(call("summaryTotalLine", 1204, "Wellington", true), "1,204 mapped places in this view of Wellington");
assert.equal(call("summaryFooterLine", { iso: "2026-09-01", words: "1 September 2026" }), "Snapshot 1 Sep 2026 · blank areas may be unmapped");
assert.equal(call("summaryFooterLine", null), "OpenStreetMap · blank areas may be unmapped");
checks += 6;

// beside the total: what it covers and how complete it is
assert.equal(call("summaryCoverageWords", { state: "ready" }), "Every place drawn in view. OpenStreetMap records, not reviewed by the project.");
assert.match(call("summaryCoverageWords", { state: "ready", sampled: true }), /^A sample drawn at this zoom; zoom in to count every place\./);
assert.match(call("summaryCoverageWords", { state: "ready", partial: true }), /^Still loading/);
assert.match(call("summaryCoverageWords", { state: "ready", coverage: "partial" }), /^Partial: some places in view could not load\./);
assert.equal(call("summaryCoverageWords", { state: "ready", period: true }), "Dated places drawn for the census year, in view.");
assert.equal(call("summaryCoverageWords", { state: "loading" }), "");
checks += 6;

// a pinned record keeps its snapshot and, under recorded starts, its year
const ready = { state: "ready", total: 10, counts: { christian: 8, muslim: 2 } };
const rec = call("pinnedViewRecord", ready, "Te Aro", [174.7765123, -41.2905123], 14.123, "2026-09-01");
assert.equal(rec.snap, "2026-09-01");
assert.equal(rec.by, null, "no recorded-start year without the control");
assert.equal(call("pinnedViewRecord", { ...ready, timeEnd: 1959 }, "Te Aro", [174.77, -41.29], 14).by, 1959);
assert.equal(call("pinnedViewRecord", { ...ready, timeEnd: 2026, timePresent: true }, "Te Aro", [174.77, -41.29], 14).by, null, "at present every place counts");
// on a country page the column keeps its own places layer and census year
const dated = call("pinnedViewRecord", { ...ready, period: true }, "Te Aro", [174.77, -41.29], 14, null, 2018);
assert.equal(dated.layer, "period");
assert.equal(dated.year, 2018);
assert.equal(rec.layer, "all");
assert.equal(rec.year, null);
checks += 8;

// each column says what it counts: snapshot, scope and rule
assert.deepEqual(call("pinColumnFacts", { by: null }, "1 September 2026"), { snapshot: "OpenStreetMap snapshot 1 September 2026", scope: "every mapped place in its view", rule: "all places, dated or not" });
assert.equal(call("pinColumnFacts", { by: 1959, sampled: true }, null).rule, "only places with a recorded start by 1959");
assert.equal(call("pinColumnFacts", { sampled: true }, null).scope, "a sample drawn at this zoom");
assert.equal(call("pinColumnFacts", { partial: true }, null).scope, "partial: some places could not load");
assert.deepEqual(call("pinColumnFacts", { layer: "period", year: 2018 }, "1 September 2026"), { snapshot: "dated places for the census year", scope: "every mapped place in its view", rule: "only places with a recorded start by 2018, the census year" });
checks += 5;

// the facts both columns share are said once, beneath them; those that
// differ are named per view
assert.equal(call("pinSharedFacts", { by: null }, { by: null }, ["the view near A", "the view near B"], ["1 September 2026", "1 September 2026"]),
  "Both: OpenStreetMap snapshot 1 September 2026; every mapped place in its view; all places, dated or not.");
assert.equal(call("pinSharedFacts", { layer: "period", year: 2018 }, { layer: "all" }, ["the view near A", "the view near B"], ["1 September 2026", "1 September 2026"]),
  "Both: every mapped place in its view. The view near A: dated places for the census year; only places with a recorded start by 2018, the census year. The view near B: OpenStreetMap snapshot 1 September 2026; all places, dated or not.");
checks += 2;

// a pinned view is named as a view near a place, with its count
assert.equal(call("pinViewName", "Wellington", "Pinned view"), "Wellington");
assert.equal(call("pinViewName", "", "Pinned view"), "Pinned view");
assert.equal(call("pinColumnTitle", "Wellington", 34), "Wellington (34 places)");
assert.equal(call("pinColumnTitle", "Wellington", 1), "Wellington (1 place)");
checks += 4;

// the pair is read once, for its sentence and its rows: a view under
// PAIR_MIN_TOTAL places gives counts alone, with no share anywhere; else the
// sentence leads with the largest difference among the traditions with
// PAIR_MIN_EACH places in each view or PAIR_MIN_ONE in one; else the views
// are alike in what can be compared
const rows = [
  { key: "christian", word: "Christian", a: 32, b: 7, aShare: 88.9, bShare: 77.8 },
  { key: "muslim", word: "Muslim", a: 1, b: 1, aShare: 2.8, bShare: 11.1 },
  { key: "unrecorded", word: "Tradition not recorded", a: 0, b: 4, aShare: 0, bShare: 40 }
];
assert.equal(call("pinPairReading", rows, [36, 9]).mode, "counts");
assert.equal(call("pinLargestDifference", rows, ["the view near Wellington", "the view near Kilbirnie"], [36, 9]),
  "Counts only: the view near Kilbirnie holds 9 mapped places, and a share means little under 20 places.");
assert.equal(call("pinLargestDifference", rows, ["A", "B"], [12, 9]),
  "Counts only: A holds 12 mapped places and B holds 9 mapped places, and a share means little under 20 places.");
assert.equal(call("pinPairReading", rows, [36, 20]).mode, "shares", "20 places in each view is enough");
// the pairs a check found misread: Wellington (34) beside Auckland (165)
const wellingtonAuckland = [
  { key: "christian", word: "Christian", a: 29, b: 146, aShare: 85.3, bShare: 88.5 },
  { key: "unrecorded", word: "Tradition not recorded", a: 0, b: 8, aShare: 0, bShare: 4.8 },
  { key: "other", word: "Other traditions", a: 1, b: 4, aShare: 2.9, bShare: 2.4 },
  { key: "muslim", word: "Muslim", a: 1, b: 3, aShare: 2.9, bShare: 1.8 },
  { key: "buddhist", word: "Buddhist", a: 2, b: 0, aShare: 5.9, bShare: 0 },
  { key: "hindu", word: "Hindu", a: 0, b: 2, aShare: 0, bShare: 1.2 },
  { key: "jewish", word: "Jewish", a: 1, b: 2, aShare: 2.9, bShare: 1.2 }
];
// Buddhist shows the wider gap (5.9 points) but has too few places to lead:
// the sentence says it speaks of the traditions with enough places
assert.equal(call("pinLargestDifference", wellingtonAuckland, ["the view near Wellington", "the view near Auckland"], [34, 165]),
  "Among traditions with enough places to compare, the largest difference is Christian: 29 of 34 mapped places in the view near Wellington (85.3%), 146 of 165 in the view near Auckland (88.5%).");
// when the named row shows the widest gap of all, the sentence is as before
assert.equal(call("pinLargestDifference", wellingtonAuckland.filter((r) => r.key === "christian" || r.key === "muslim"), ["the view near Wellington", "the view near Auckland"], [34, 165]),
  "The largest difference is Christian: 29 of 34 mapped places in the view near Wellington (85.3%), 146 of 165 in the view near Auckland (88.5%).");
// 42 beside 35
const fortyTwoThirtyFive = [
  { key: "christian", word: "Christian", a: 37, b: 32, aShare: 88.1, bShare: 91.4 },
  { key: "buddhist", word: "Buddhist", a: 2, b: 0, aShare: 4.8, bShare: 0 },
  { key: "jewish", word: "Jewish", a: 1, b: 1, aShare: 2.4, bShare: 2.9 },
  { key: "muslim", word: "Muslim", a: 1, b: 1, aShare: 2.4, bShare: 2.9 },
  { key: "other", word: "Other traditions", a: 1, b: 1, aShare: 2.4, bShare: 2.9 }
];
assert.equal(call("pinPairReading", fortyTwoThirtyFive, [42, 35]).best.key, "christian", "Buddhist's 2 places do not lead");
// 29 beside 106
const twentyNineHundredSix = [
  { key: "christian", word: "Christian", a: 26, b: 95, aShare: 89.7, bShare: 89.6 },
  { key: "buddhist", word: "Buddhist", a: 2, b: 1, aShare: 6.9, bShare: 0.9 },
  { key: "muslim", word: "Muslim", a: 1, b: 4, aShare: 3.4, bShare: 3.8 },
  { key: "jewish", word: "Jewish", a: 0, b: 3, aShare: 0, bShare: 2.8 }
];
// Christian's shares 0.1 points apart: no tradition is named as the difference
assert.equal(call("pinPairReading", twentyNineHundredSix, [29, 106]).mode, "alike");
assert.equal(call("pinPairReading", twentyNineHundredSix, [29, 106]).best, null);
// London beside Los Angeles: Christian 0.7 points apart leads no sentence,
// though Muslim's 5.5 against 1.0 sits below it (11 places and 1, short of
// the support rule)
const londonLosAngeles = [
  { key: "christian", word: "Christian", a: 179, b: 92, aShare: 89.5, bShare: 90.2 },
  { key: "muslim", word: "Muslim", a: 11, b: 1, aShare: 5.5, bShare: 1 },
  { key: "jewish", word: "Jewish", a: 6, b: 5, aShare: 3, bShare: 4.9 },
  { key: "hindu", word: "Hindu", a: 4, b: 4, aShare: 2, bShare: 3.9 }
];
assert.equal(call("pinPairReading", londonLosAngeles, [200, 102]).mode, "alike");
assert.equal(call("pinLargestDifference", londonLosAngeles, ["London", "Los Angeles"], [200, 102]),
  "The two views are alike in what can be compared: each tradition with enough places to compare has shares within 3 points of each other in London and Los Angeles.");
assert.doesNotMatch(call("pinLargestDifference", londonLosAngeles, ["London", "Los Angeles"], [200, 102]), /largest difference/);
assert.equal(call("pinOrderedRows", londonLosAngeles, call("pinPairReading", londonLosAngeles, [200, 102]))[0].key, "muslim", "no row is marked: the rows go by the size of the gap");
// Nassau: 1.6 points apart, alike
const nassau = [
  { key: "christian", word: "Christian", a: 120, b: 141, aShare: 96, bShare: 94.4 },
  { key: "other", word: "Other traditions", a: 5, b: 8, aShare: 4, bShare: 5.4 }
];
assert.equal(call("pinPairReading", nassau, [125, 149]).mode, "alike");
// 2.5 points apart is alike; 3 points apart names the tradition, first in the rows
assert.equal(call("pinPairReading", [{ key: "christian", word: "Christian", a: 175, b: 180, aShare: 87.5, bShare: 90 }], [200, 200]).mode, "alike");
const threeApart = [{ key: "muslim", word: "Muslim", a: 11, b: 1, aShare: 5.5, bShare: 0.5 }, { key: "christian", word: "Christian", a: 174, b: 180, aShare: 87, bShare: 90 }];
assert.equal(call("pinPairReading", threeApart, [200, 200]).best.key, "christian");
assert.equal(call("pinOrderedRows", threeApart, call("pinPairReading", threeApart, [200, 200]))[0].key, "christian", "the marked first row is the tradition the sentence names");
checks += 10;
// the adequate desktop pair, 42 beside 295: a gap on 2 and 4 places never leads
const fortyTwoTwoNinetyFive = [
  { key: "christian", word: "Christian", a: 37, b: 251, aShare: 88.1, bShare: 85.1 },
  { key: "buddhist", word: "Buddhist", a: 2, b: 4, aShare: 4.8, bShare: 1.4 }
];
// Buddhist's gap (3.4 points) is wider than the one named, so the sentence
// says it speaks of the traditions with enough places
assert.equal(call("pinLargestDifference", fortyTwoTwoNinetyFive, ["A", "B"], [42, 295]),
  "Among traditions with enough places to compare, the largest difference is Christian: 37 of 42 mapped places in A (88.1%), 251 of 295 in B (85.1%).");
// 10 places in one view lead only with shares 10 points apart
assert.equal(call("pinPairReading", [{ key: "muslim", word: "Muslim", a: 10, b: 0, aShare: 20, bShare: 0 }, { key: "christian", word: "Christian", a: 40, b: 48, aShare: 80, bShare: 96 }], [50, 50]).best.key, "muslim");
assert.equal(call("pinPairReading", [{ key: "muslim", word: "Muslim", a: 5, b: 0, aShare: 10, bShare: 0 }, { key: "christian", word: "Christian", a: 45, b: 48, aShare: 90, bShare: 96 }], [50, 50]).best.key, "christian", "5 places in one view and none in the other do not lead");
assert.equal(call("pinPairReading", [{ key: "muslim", word: "Muslim", a: 12, b: 3, aShare: 6, bShare: 1.5 }, { key: "christian", word: "Christian", a: 188, b: 197, aShare: 94, bShare: 98.5 }], [200, 200]).best.key, "christian", "12 places in one view 4.5 points apart do not lead");
// alike: no tradition qualifies, or none differs
assert.equal(call("pinLargestDifference", [{ key: "christian", word: "Christian", a: 25, b: 25, aShare: 50, bShare: 50 }, { key: "muslim", word: "Muslim", a: 2, b: 0, aShare: 4, bShare: 0 }], ["A", "B"], [50, 50]),
  "The two views are alike in what can be compared: each tradition with enough places to compare has shares within 3 points of each other in A and B.");
assert.equal(call("pinLargestDifference", [{ key: "christian", word: "Christian", a: 8, b: 9, aShare: 40, bShare: 45 }, { key: "muslim", word: "Muslim", a: 2, b: 0, aShare: 10, bShare: 0 }], ["A", "B"], [20, 20]),
  "The two views are alike in what can be compared: no tradition with 10 places in each view, or 10 in one and shares 10 points apart, differs in share between A and B.");
assert.equal(call("pinPairReading", [{ key: "unrecorded", word: "Tradition not recorded", a: 30, b: 10, aShare: 100, bShare: 100 }], [30, 20]).mode, "alike");
assert.equal(call("pinLargestDifference", [], ["A", "B"]), "");
// the rows follow the same reading: no share or bar in the counts reading
assert.match(lift("pairSheetHtml"), /const reading = pinPairReading\(rows, totals, gaps\);/);
assert.match(lift("pairSheetHtml"), /const small = reading\.mode === "counts";/);
assert.match(lift("pairSheetHtml"), /\$\{small \? "" : bar\(share, colour\)\}/);
checks += 15;

// the pair's link carries each view's recorded-start year beside its camera
const pinned = { c: [174.7765, -41.2905], z: 14, by: 1959 };
const link = call("pinLinkHash", pinned, { center: [174.8, -41.31], zoom: 14, by: 1909 }, false, [], ["f=x", "by=1800", "pinby=1700"]);
assert.equal(link.pair, true);
assert.match(link.hash, /^map=[^&]+&f=x&by=1909&pin=[^&]+&pinby=1959$/);
const plain = call("pinLinkHash", { ...pinned, by: null }, { center: [174.8, -41.31], zoom: 14 }, false, [], []);
assert.doesNotMatch(plain.hash, /by=/, "no year without one");
const alone = call("pinLinkHash", pinned, { center: [174.8, -41.31], zoom: 14, by: 1909 }, true, [], []);
assert.equal(alone.pair, false);
assert.match(alone.hash, /^map=[^&]+&by=1959$/, "the pinned view alone carries its own year");
// each column's places layer and census year ride the link, and read back
const layered = call("pinLinkHash", { c: [174.7765, -41.2905], z: 9, by: null, layer: "period", year: 2018 }, { center: [174.8, -41.31], zoom: 9, layer: "all" }, false, [], ["places=period:2013"]);
assert.match(layered.hash, /&pinplaces=period:2018$/);
assert.doesNotMatch(layered.hash, /&places=/, "a column of all mapped places carries no layer");
assert.deepEqual(call("parsePlacesLayer", "period:2018"), { layer: "period", year: 2018 });
assert.deepEqual(call("parsePlacesLayer", "period"), { layer: "period", year: null });
assert.equal(call("parsePlacesLayer", "all"), null);
checks += 10;

// the ready pair: two of the page's cities, inside the home country when it
// holds two
const cities = [{ label: "Wellington", coords: [174.78, -41.29] }, { label: "LA", coords: [-118.24, 34.05] }, { label: "Auckland", coords: [174.76, -36.85] }];
assert.deepEqual(call("readyPairCities", cities, [166, -47.5, 179, -34]).map((c) => c.label), ["Wellington", "Auckland"]);
assert.deepEqual(call("readyPairCities", cities, null).map((c) => c.label), ["Wellington", "LA"]);
assert.equal(call("readyPairCities", cities.slice(0, 1), null), null);
checks += 3;

// a typed city ranks above places whose names hold the text
const city = { kind: "address", label: "Wellington", detail: "City" };
const place = (n) => ({ kind: "place", label: `Wellington Church ${n}` });
const order = call("localSearchCandidates", { filter: null, places: [place(1), place(2), place(3), place(4), place(5)], cities: [city], countries: [], areas: [], labels: [] }, "welington", 6);
assert.equal(order[0].label, "Wellington", "the city first");
assert.equal(order.filter((o) => o.kind === "place").length, 5, "the places fill the rest");
assert.equal(order[order.length - 1].kind, "lookup", "the lookup row last");
const withLabels = call("localSearchCandidates", { filter: null, places: [place(1), place(2), place(3)], cities: [], countries: [], areas: [], labels: [{ kind: "address", label: "Kelburn", detail: "Suburb · on the map" }] }, "kel", 6);
assert.equal(withLabels[0].label, "Kelburn", "a suburb the map draws before places");
checks += 4;

// the suburbs and towns the background map draws, nearest first among equals
const label = (name, cls, coords) => ({ properties: { name, class: cls }, geometry: { type: "Point", coordinates: coords } });
const labels = [label("Kelburn", "suburb", [174.765, -41.285]), label("Kelburn", "suburb", [175.5, -40.0]), label("Kilbirnie", "suburb", [174.79, -41.32]), label("Kelburn Park", "park", [174.76, -41.28]), label("Wellington", "city", [174.776, -41.29])];
const found = call("basemapLabelCandidates", "kelb", labels, [174.77, -41.29]);
assert.equal(found.length, 1, "one Kelburn, the nearer, and no park");
assert.deepEqual(found[0].coords, [174.765, -41.285]);
assert.equal(found[0].detail, "Suburb · on the map");
assert.equal(found[0].areaKind, "Suburb");
assert.equal(call("basemapLabelCandidates", "welington", labels, [174.77, -41.29])[0].label, "Wellington", "a misspelt name too");
assert.deepEqual(call("basemapLabelCandidates", "k", labels, null), [], "too short");
// letters swapped are one slip ("auckalnd")
assert.equal(call("basemapLabelCandidates", "auckalnd", [label("Auckland", "city", [174.76, -36.85])], null)[0].label, "Auckland");
// one row per place: the page's own city is not offered again from the map
const welly = call("basemapLabelCandidates", "welington", labels, [174.77, -41.29]);
assert.deepEqual(call("withoutCityRepeats", welly, [{ label: "Wellington", coords: [174.7762, -41.2865] }]), []);
assert.equal(call("withoutCityRepeats", welly, [{ label: "Wellington", coords: [-81.07, 26.65] }]).length, 1, "a namesake far away is another place");
checks += 9;

// a country page's census levels, read from its own text, and its areas
const pageText = 'censusLevels: {\n  ta: {\n    label: "Territorial authority",\n    boundaries: "data/ta.geojson",\n    summary: "data/s.json",\n    codeProp: "TA_CODE",\n    nameProp: "TA_NAME"\n  }\n},\ndefaultLevel: "ta"';
assert.deepEqual(call("censusLevelsFromPage", pageText), [{ level: "ta", label: "Territorial authority", boundaries: "data/ta.geojson", codeProp: "TA_CODE", nameProp: "TA_NAME" }]);
assert.deepEqual(call("censusLevelsFromPage", "no census here"), []);
const entries = call("cachedAreaEntries", [{ properties: { TA_CODE: "047", TA_NAME: "Wellington City" } }, { properties: { TA_CODE: "", TA_NAME: "x" } }],
  { level: "ta", label: "Territorial authority", codeProp: "TA_CODE", nameProp: "TA_NAME" }, "New Zealand", "https://religionmap.org/apps/regions/nz/");
assert.deepEqual(entries, [{ name: "Wellington City", code: "047", kind: "Territorial authority", country: "New Zealand", href: "https://religionmap.org/apps/regions/nz/#area=ta:047" }]);
assert.deepEqual(call("cachedAreaCandidates", "welli", entries), [{ kind: "cached-area", label: "Wellington City", detail: "Territorial authority · New Zealand · opens its census card", href: "https://religionmap.org/apps/regions/nz/#area=ta:047" }]);
assert.deepEqual(call("cachedAreaCandidates", "w", entries), [], "too short");
checks += 5;

// a lookup names the service asked and its limit from the start, and says
// plainly when nothing was found
assert.equal(call("lookupStageWords", "zzqx", "Photon"), "Asking Photon for “zzqx” (up to 5 s)…");
assert.equal(call("lookupStageWords", "zzqx", "OpenStreetMap Nominatim", { service: "Photon", failed: false }), "Photon found nothing. Asking OpenStreetMap Nominatim for “zzqx” (up to 5 s)…");
assert.equal(call("noResultWords", "zzqx", [{ service: "Photon", failed: false }, { service: "OpenStreetMap Nominatim", failed: false }], false),
  "Nothing found for “zzqx”: Photon and OpenStreetMap Nominatim have no match. Try a street, a suburb or a town.");
assert.equal(call("noResultWords", "zzqx", [{ service: "Photon", failed: false }, { service: "OpenStreetMap Nominatim", failed: true }], false),
  "Nothing found for “zzqx”: Photon has no match. OpenStreetMap Nominatim could not be reached. Try a street, a suburb or a town.");
assert.equal(call("noResultWords", "zzqx", [{ service: "Photon", failed: true }, { service: "OpenStreetMap Nominatim", failed: true }], true),
  "Photon and OpenStreetMap Nominatim could not be reached. Check your connection, then try again.");
checks += 5;

// a lookup's matches: those that fit the text, true duplicates folded
const addr = (label, detail, coords) => ({ kind: "address", label, detail, coords });
const cuba = [
  addr("Cuba Street", "Street · Te Aro, Wellington", [174.776, -41.293]),
  addr("Cuba Street", "Street · Te Aro, Wellington", [174.7762, -41.2935]),
  addr("Cuba Street", "Street · Petone, Lower Hutt", [174.87, -41.22]),
  addr("Cuba", "Country", [-79.5, 21.5]),
  addr("Havana", "City · Cuba", [-82.38, 23.13])
];
const matches = call("plausibleAddresses", cuba, "cuba street");
assert.deepEqual(matches.map((m) => m.detail), ["Street · Te Aro, Wellington", "Street · Petone, Lower Hutt"], "both streets hold every word; the country does not");
assert.deepEqual(call("plausibleAddresses", cuba, "Cuba Street, Wellington").map((m) => m.detail), ["Street · Te Aro, Wellington"], "a named city settles it");
assert.deepEqual(call("plausibleAddresses", cuba, "cuba").map((m) => m.detail), ["Country"], "the place named exactly as typed");
const stops = cuba.concat([addr("Ghuznee Street at Cuba Street", "Address · Te Aro, Wellington", [174.775, -41.294])]);
assert.deepEqual(call("plausibleAddresses", stops, "Cuba Street, Wellington").map((m) => m.label), ["Cuba Street"], "a stop named after the street is not offered beside it");
const kil = [addr("Kilbirnie", "Suburb · Wellington", [174.79, -41.32]), addr("Kilbirnie Crescent", "Street · Kilbirnie, Wellington", [174.79, -41.31]), addr("Kilbirnie Plaza", "Street · Kilbirnie, Wellington", [174.795, -41.318])];
assert.deepEqual(call("plausibleAddresses", kil, "Kilbirnee, Wellington").map((m) => m.label), ["Kilbirnie"], "a name misspelt by a letter is the one meant");
assert.deepEqual(call("plausibleAddresses", [addr("Kilbirnie", "Suburb · Wellington", [174.794, -41.318]), addr("Kilbirnie", "Address · Wellington", [174.796, -41.316])], "Kilbirnie").map((m) => m.detail), ["Suburb · Wellington"], "a suburb and an address in it are one place");
assert.equal(call("plausibleAddresses", [addr("Zzz", "Town", [0, 0])], "qqqq").length, 1, "none fits: all are offered");
checks += 7;

// the search button says when it will send the text away
assert.equal(call("searchButtonWords", "cuba street", false), "Look up address");
assert.equal(call("searchButtonWords", "anglican", true), "Search");
assert.equal(call("searchButtonWords", "", false), "Search");
checks += 3;

// the ready comparison names its measure
assert.equal(call("readyCompareLabel", "Customary beliefs (%)", "Shefa", "Sanma"), "Customary beliefs in Shefa and Sanma");
assert.equal(call("readyCompareLabel", "", "Shefa", "Sanma"), "Compare Shefa and Sanma");
assert.equal(call("readyCompareLabel", "Customary beliefs %", "Shefa", "Sanma"), "Customary beliefs in Shefa and Sanma");
checks += 3;

console.log(`summary-pair-search.test.cjs ok (${checks} checks)`);
