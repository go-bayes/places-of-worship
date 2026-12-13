// two census areas side by side, the census panel's "Choose on map", and the
// card's words for small shares and cells a census did not tabulate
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
vm.runInContext(["escText", "shareText", "compareLines", "compareAddressValue", "parseCompareAddress", "compareColumnHtml", "compareTableHtml", "compareYearNote", "readyComparePair", "pointInGeometry", "censusAreaAtPoint"].map(lift).join("\n") +
  "\nthis.api = { shareText, compareLines, compareAddressValue, parseCompareAddress, compareColumnHtml, compareTableHtml, compareYearNote, readyComparePair, pointInGeometry, censusAreaAtPoint };", sandbox);
const { api } = sandbox;
const plain = (v) => JSON.parse(JSON.stringify(v));
let checks = 0;

// a positive share under 0.05 per cent does not read as zero
const pct = (v) => `${v.toFixed(1)}%`;
assert.equal(api.shareText(0.03, true, pct), "<0.05%");
assert.equal(api.shareText(0, true, pct), "0.0%", "a true zero stays zero");
assert.equal(api.shareText(0.05, true, pct), "0.1%");
assert.equal(api.shareText(0.03, false, (v) => v.toFixed(2)), "0.03", "a measure that is not a share is formatted as it is");
assert.equal(api.shareText(null, true, pct), null);
checks += 5;

// one row per year, both areas on one scale; a missing figure says so
{
  const lines = plain(api.compareLines([1967, 1999, 2009], [[1967, 0.8], [1999, 0.3], [2009, null]], [[1967, 6], [1999, 0.03], [2009, 0.1]], { percent: true, format: pct }));
  assert.deepEqual(lines.map((l) => l.label), ["1967", "1999", "2009"]);
  assert.equal(lines[0].b.width, 100, "the largest value fills its track");
  assert.equal(lines[0].a.width, 13, "the other is drawn to the same scale");
  assert.equal(lines[1].b.text, "<0.05%");
  assert.equal(lines[2].a.text, "Not tabulated");
  assert.equal(lines[2].a.width, 0);
  checks += 6;
}
// a change measure: one row per pair of years, signed, a fall marked
{
  const fmt = (v) => `${v > 0 ? "+" : ""}${v.toFixed(1)} pt`;
  const lines = plain(api.compareLines([2013, 2018, 2023], [[2013, null], [2018, 2.5], [2023, -1.2]], [[2013, null], [2018, -5], [2023, 0]], { change: true, percent: true, format: fmt }));
  assert.deepEqual(lines.map((l) => l.label), ["2013 to 2018", "2018 to 2023"], "the first census has no pair");
  // a change reads in words, with the size alone
  assert.equal(lines[0].a.text, "up 2.5 points");
  assert.equal(lines[0].b.text, "down 5.0 points");
  assert.equal(lines[1].b.text, "no change");
  assert.equal(lines[0].b.down, true);
  assert.equal(lines[0].b.width, 100);
  assert.equal(lines[1].b.width, 0, "no change draws no bar");
  checks += 7;
}
// a census year's note comes from its rows' own record; the pair for the
// first-visit card is the two areas with the most mapped places
{
  assert.equal(api.compareYearNote([{ population_total_basis: "persons aged 15+ professing adherence" }]), "aged 15+");
  assert.equal(api.compareYearNote([{ population_total_basis: "total people" }, { quality_flag: "x;area_council_island_values" }]), "island values");
  assert.equal(api.compareYearNote([{ population_total_basis: "total people" }]), "");
  const pair = plain(api.readyComparePair([
    { area_code: "A", area_name: "Alpha", year: 2020, population_total: 10 }, { area_code: "B", area_name: "Beta", year: 2020, population_total: 30 },
    { area_code: "C", area_name: "Gamma", year: 2020, population_total: 20 }, { area_code: "A", area_name: "Alpha", year: 1999, population_total: 90 }
  ]));
  assert.deepEqual(pair.map((p) => p.name), ["Beta", "Gamma"], "the latest census decides");
  const vu = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "vu", "data", "area_summary_adm1.json"), "utf8"));
  assert.deepEqual(plain(api.readyComparePair(vu.rows)).map((p) => p.name), ["Shefa", "Sanma"], "Vanuatu opens on Shefa and Sanma");
  // a point in a polygon, and outside its hole
  const square = { type: "Polygon", coordinates: [[[0, 0], [10, 0], [10, 10], [0, 10], [0, 0]], [[4, 4], [6, 4], [6, 6], [4, 6], [4, 4]]] };
  assert.equal(api.pointInGeometry([2, 2], square), true);
  assert.equal(api.pointInGeometry([5, 5], square), false);
  assert.equal(api.pointInGeometry([12, 2], square), false);
  checks += 8;
}
// the address keeps the pair, and reads it back; a code with ~ or & survives
{
  assert.equal(api.compareAddressValue("VU-SEE", "VU-MAP"), "VU-SEE~VU-MAP");
  assert.equal(api.compareAddressValue("076", null), "076", "one pinned area");
  assert.equal(api.compareAddressValue(null, "x"), null);
  assert.deepEqual(plain(api.parseCompareAddress("VU-SEE~VU-MAP")), { a: "VU-SEE", b: "VU-MAP" });
  // the fragment reader decodes the value once before it is parsed
  const odd = api.compareAddressValue("a~b&c", "d");
  assert.ok(!/[&#]/.test(odd), "nothing in the value can end the fragment segment");
  assert.deepEqual(plain(api.parseCompareAddress(decodeURIComponent(odd))), { a: "a~b&c", b: "d" });
  assert.equal(api.parseCompareAddress(""), null);
  assert.deepEqual(plain(api.parseCompareAddress("%ZZ~076")), { a: "076", b: null }, "a malformed part is dropped");
  checks += 8;
}
// a column escapes its names and labels
{
  const lines = api.compareLines([2020], [[2020, 1]], [[2020, 2]], { format: String });
  const html = api.compareColumnHtml("<img src=x onerror=alert(1)>", lines, "a", "3 mapped places of worship");
  assert.ok(!html.includes("<img"), "no raw markup");
  assert.match(html, /<h3 dir="auto">&lt;img/);
  assert.match(html, /<p class="compare-places">3 mapped places of worship<\/p>/);
  checks += 3;
}
// the source: the card offers a comparison, a tap while choosing picks an
// area before anything else, the panel's "Choose on map" folds it, a pick
// has a visible Cancel, the pair goes in the address and a level change ends it
{
  assert.match(source, /compareButtonHtml\(code, name\) \+/);
  assert.match(lift("handleMapPlaceClick"), /if \(areaPick\) \{\n\s*markTapTaken\(e\);\n\s*pickAreaAt\(e\);\n\s*return;\n\s*\}\n[\s\S]*?if \(choosingSecondArea\(\)\) \{\n\s*markTapTaken\(e\);\n\s*chooseSecondAreaAt\(e\);\n\s*return;\n\s*\}\n\n\s*\/\/ reporting a missing place/);
  // one press does one thing: the press that chose the second area is marked,
  // and the layers' own handlers, which run after the choosing has ended,
  // open no card for it
  {
    const box = { areaPick: null, reportMode: false, choosingSecondArea: () => false };
    vm.createContext(box);
    vm.runInContext(["mapTapChoosesArea", "markTapTaken", "mapTapTaken"].map(lift).join("\n"), box);
    const press = { originalEvent: {} };
    box.choosingSecondArea = () => true;
    assert.equal(box.mapTapTaken({ originalEvent: {} }), true, "while choosing, a press opens no card");
    box.markTapTaken(press);
    box.choosingSecondArea = () => false;
    assert.equal(box.mapTapTaken(press), true, "the press that chose the area opens no card after the choosing ends");
    assert.equal(box.mapTapTaken({ originalEvent: {} }), false, "a later press opens cards again");
    ["openDatedPopup = (e) => {\n      if (mapTapTaken(e)) return;", "map.on(\"click\", DATED.areaLayer, (e) => {\n      if (mapTapTaken(e)) return;", "map.on(\"click\", PULOTU.layer, (e) => {\n      if (mapTapTaken(e)) return;"]
      .forEach((text) => assert.ok(source.includes(text), "a layer's own click handler checks the mark"));
  }
  assert.match(source, /<button type="button" id="census-area-pick" class="census-area-pick">Choose on map<\/button>/);
  assert.match(source, /censusPanelOpen = false;\n\s*syncCensusPanel\(\);\n\s*\}\n\s*startAreaPick\("open", "Tap an area to open its card"\);/);
  assert.match(lift("areaPickBar"), /<button type="button" class="area-pick-cancel">Cancel<\/button>/);
  assert.match(lift("setCompareSecond"), /writeHashParam\("compare", compareAddressValue\(compareState\.a\.code, area\.code\)\)/);
  assert.match(lift("renderCompare"), /compareState\.level !== censusState\.level\) \{ endCompare\(\); return; \}/);
  assert.match(source, /if \(HAS_CENSUS\) restoreCompareFromAddress\(\);/);
  assert.match(source, /\["period", "Places: recorded starts by this year"\]/);
  assert.match(source, /a recorded start does not show that a place was still in use/);
  assert.match(source, /const NOT_TABULATED = '<span class="cell-missing">Not tabulated<\/span>';/);
  checks += 11;
}
// the first-visit "Compare two areas" start reads the census store's rows,
// which carry area_code and area_name whatever the boundary file calls them
{
  const rows = [
    { area_code: "076", area_name: "Auckland", year: 2023, population_total: 1656486 },
    { area_code: "060", area_name: "Christchurch City", year: 2023, population_total: 391383 },
    { area_code: "047", area_name: "Wellington City", year: 2023, population_total: 202737 },
    { area_code: "076", area_name: "Auckland", year: 2018, population_total: 1571718 }
  ];
  assert.deepEqual(plain(api.readyComparePair(rows)).map((a) => a.name), ["Auckland", "Christchurch City"], "the two largest areas at the latest census");
  assert.equal(api.readyComparePair([rows[0]]), null, "one area is no pair");
  assert.match(lift("readyCompareFromStore"), /readyComparePair\(\[\.\.\.store\.byAreaYear\.values\(\)\]\)/, "read with the rows' own keys");
  // without a pair the area finder opens with focus in it
  assert.match(lift("openReadyCompare"), /openCensusStart\(\);[\s\S]*census-area-input[\s\S]*focus/);
  checks += 4;
}
// census layers asked for before the opening style are built, once it
// loads, for the level chosen by then: queue A, choose B, the style loads
{
  const added = [];
  const loads = [];
  const layers = new Set();
  const map = {
    style: null,
    once: (event, fn) => { if (event === "style.load") loads.push(fn); },
    getLayer: (id) => (map.style && layers.has(id) ? {} : undefined),
    getSource: () => undefined,
    addSource: (id, spec) => { added.push(spec.data.level); },
    addLayer: (spec) => { layers.add(spec.id); },
    removeLayer: (id) => { layers.delete(id); },
    removeSource: () => {}
  };
  const stores = { A: { geojson: { level: "A" } }, B: { geojson: { level: "B" } } };
  const box = {
    map, censusConfig: {}, censusState: { enabled: true, level: "A" },
    CENSUS: { source: "census", fill: "census-fill", hatch: "census-hatch", firstHatch: "census-first", line: "census-line", hover: "census-hover" },
    censusActive: () => stores[box.censusState.level], censusLevelDef: () => ({ codeProp: "code" }), censusBeforeId: () => undefined,
    censusFillExpression: () => "#000", censusHatchOpacityExpression: () => 0, censusFirstHatchOpacity: () => 0,
    ensureHatchImage: () => {}, attachCensusHandlers: () => {}, setCensusFillForSource: () => {}
  };
  vm.createContext(box);
  const start = source.indexOf("let censusLayersQueued = false;");
  assert.ok(start > 0, "the queued flag exists");
  const body = source.slice(start, source.indexOf("\n}\n", source.indexOf("function addCensusLayers(", start)) + 3);
  vm.runInContext(body + "\n" + lift("removeCensusLayers") + "\nthis.add = addCensusLayers; this.remove = removeCensusLayers;", box);
  box.add();
  box.censusState.level = "B";
  box.remove();
  box.add();
  assert.equal(loads.length, 1, "one build waits for the style, however often it is asked for");
  map.style = {};
  loads.forEach((fn) => fn());
  assert.deepEqual(added, ["B"], "the layers are built for the level chosen by the time the style loads");
  assert.ok(layers.has("census-fill"));
  checks += 3;
}
console.log(`census-compare.test.cjs ok (${checks} checks)`);
