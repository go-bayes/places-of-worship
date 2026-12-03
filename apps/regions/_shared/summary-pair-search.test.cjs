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
vm.runInContext(["SEARCH_MIN_CHARS", "SEARCH_LIMIT", "LABEL_KIND_WORD"].map(constant).join("") +
  ["searchFold", "fuzzyFold", "editDistance", "nearMiss", "haversineMetres", "summaryTotalLine", "summaryFooterLine",
    "pinnedViewRecord", "pinCoverageWords", "pinColumnFacts", "pinLargestDifference", "pinCompareRows", "pinLinkHash", "shareableView", "roundNearFixes", "cameraHashValue",
    "localSearchCandidates", "basemapLabelCandidates", "plausibleAddresses", "searchButtonWords", "readyCompareLabel"].map(lift).join("\n") +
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

// a pinned record keeps its snapshot and, under recorded starts, its year
const ready = { state: "ready", total: 10, counts: { christian: 8, muslim: 2 } };
const rec = call("pinnedViewRecord", ready, "Te Aro", [174.7765123, -41.2905123], 14.123, "2026-09-01");
assert.equal(rec.snap, "2026-09-01");
assert.equal(rec.by, null, "no recorded-start year without the control");
assert.equal(call("pinnedViewRecord", { ...ready, timeEnd: 1959 }, "Te Aro", [174.77, -41.29], 14).by, 1959);
assert.equal(call("pinnedViewRecord", { ...ready, timeEnd: 2026, timePresent: true }, "Te Aro", [174.77, -41.29], 14).by, null, "at present every place counts");
checks += 4;

// each column says what it counts: snapshot, scope and rule
assert.deepEqual(call("pinColumnFacts", { by: null }, "1 September 2026"), { snapshot: "OpenStreetMap snapshot 1 September 2026", scope: "the whole view", rule: "all places, dated or not" });
assert.equal(call("pinColumnFacts", { by: 1959, sampled: true }, null).rule, "only places with a recorded start by 1959");
assert.equal(call("pinColumnFacts", { sampled: true }, null).scope, "a sample drawn at this zoom");
assert.equal(call("pinColumnFacts", { partial: true }, null).scope, "partial: some places could not load");
checks += 4;

// one sentence names the largest difference in share
const rows = [
  { key: "christian", word: "Christian", aShare: 88.9, bShare: 87.5 },
  { key: "muslim", word: "Muslim", aShare: 2.8, bShare: 12.5 },
  { key: "unrecorded", word: "Tradition not recorded", aShare: 0, bShare: 40 }
];
assert.equal(call("pinLargestDifference", rows, ["Wellington", "Hataitai"]), "The largest difference is Muslim: 2.8% of mapped places in Wellington, 12.5% in Hataitai.");
assert.equal(call("pinLargestDifference", [{ key: "christian", word: "Christian", aShare: 50, bShare: 50 }], ["A", "B"]), "The traditions hold the same shares in A and B.");
assert.equal(call("pinLargestDifference", [], ["A", "B"]), "");
checks += 3;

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
checks += 5;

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
checks += 6;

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
