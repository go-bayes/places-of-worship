// the pair compares like with like: each column's counting rule, the
// sentence that names a difference in rules before any difference in
// places, counts alone when the rules differ or a column is a sample, rows
// by the size of the difference with the named row first, the two names as
// the title, and each view named by its suburb and city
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
vm.runInContext(["PAIR_MIN_TOTAL", "PAIR_MIN_EACH", "PAIR_MIN_ONE", "PAIR_MIN_GAP", "PAIR_ALIKE_GAP", "SUBURB_NAME_ZOOM", "SUBURB_CLASSES", "TOWN_CLASSES", "REGION_NAME_ZOOM", "WORLD_NAME_ZOOM"].map(constant).join("") +
  ["haversineMetres", "pinRuleWhat", "pinColumnRuleLine", "pairRuleLines", "pairLeadLine", "pairShortNames", "pinRuleGaps", "pinGapReason", "pairRowCanLead", "pinPairReading", "pinLargestDifference", "pinOrderedRows",
    "nameWithoutRepeats", "wideViewName", "samePairView", "pinViewName", "pinViewPhrase", "pinColumnLabels", "pinPairTitle", "suburbCityName", "unionAcrossWorld", "viewBoundsAround"].map(lift).join("\n") +
  "\nthis.json = (fn, ...args) => JSON.stringify(this[fn](...args));", sandbox);
const call = (fn, ...args) => JSON.parse(vm.runInContext(`json(${JSON.stringify(fn)}, ...${JSON.stringify(args)})`, sandbox));
let checks = 0;

// each column's rule in words, directly under its heading
const all = { layer: "all", by: null, snap: "2026-09-01" };
const by1950 = { layer: "all", by: 1950, snap: "2026-09-01" };
const period = { layer: "period", year: 2018, by: null, snap: "2026-09-01" };
assert.equal(call("pinRuleWhat", all), "all mapped places");
assert.equal(call("pinRuleWhat", by1950), "places with a recorded start by 1950");
assert.equal(call("pinRuleWhat", period), "dated places for the 2018 census");
assert.equal(call("pinColumnRuleLine", all, "1 September 2026"), "All mapped places · snapshot 1 September 2026");
assert.equal(call("pinColumnRuleLine", { ...all, sampled: true }, null), "All mapped places · OpenStreetMap · a sample drawn at this zoom");
assert.equal(call("pinColumnRuleLine", { ...by1950, partial: true, sampled: true }, "1 September 2026"), "Places with a recorded start by 1950 · snapshot 1 September 2026 · partial: some places could not load");
checks += 6;

// what keeps the columns from a reading by share
assert.equal(call("pinGapReason", call("pinRuleGaps", all, { ...all })), null, "the same rule in full reads by share");
assert.equal(call("pinGapReason", call("pinRuleGaps", all, by1950)), "rule");
assert.equal(call("pinGapReason", call("pinRuleGaps", period, { ...period, year: 2013 })), "rule", "another census year is another rule");
assert.equal(call("pinGapReason", call("pinRuleGaps", all, { ...all, snap: "2026-12-01" })), "snapshot");
assert.equal(call("pinGapReason", call("pinRuleGaps", all, { ...all, sampled: true })), "sampled");
assert.equal(call("pinGapReason", call("pinRuleGaps", { ...all, partial: true }, { ...all, sampled: true })), "partial", "partial is named before a sample");
checks += 6;

// rows two adequate views would read by share
const rows = [
  { key: "christian", word: "Christian", a: 80, b: 65, aShare: 80, bShare: 65 },
  { key: "muslim", word: "Muslim", a: 5, b: 25, aShare: 5, bShare: 25 },
  { key: "buddhist", word: "Buddhist", a: 15, b: 10, aShare: 15, bShare: 10 }
];
const same = call("pinRuleGaps", all, { ...all });
const differ = call("pinRuleGaps", all, by1950);
const sampled = call("pinRuleGaps", all, { ...all, sampled: true });
assert.equal(call("pinPairReading", rows, [100, 100], same).mode, "shares");
const ruled = call("pinPairReading", rows, [100, 100], differ);
assert.equal(ruled.mode, "counts", "different rules: counts only");
assert.equal(ruled.why, "rule");
assert.equal(ruled.best, null, "no largest difference across different rules");
assert.equal(call("pinPairReading", rows, [100, 100], sampled).mode, "counts", "a sample: counts only");
assert.equal(call("pinPairReading", rows, [12, 100], same).why, "small");
checks += 6;

// the sentence names the difference in rules first, and no largest difference
const names = ["the Wellington view", "the Auckland view"];
const ruleSentence = call("pinLargestDifference", rows, names, [100, 100], differ, [all, by1950], ["1 September 2026", "1 September 2026"]);
assert.equal(ruleSentence, "The two views count different places, so the sheet gives counts only, not shares.");
assert.doesNotMatch(ruleSentence, /largest|differ most/i);
const sampleSentence = call("pinLargestDifference", rows, names, [100, 100], sampled, [all, { ...all, sampled: true }], [null, null]);
assert.match(sampleSentence, /^The Auckland view is a sample drawn at the zoom shown, so the sheet gives counts only./);
const both = call("pinLargestDifference", rows, names, [100, 100], call("pinRuleGaps", { ...all, sampled: true }, { ...all, sampled: true }), [all, all], [null, null]);
assert.match(both, /^Both views are samples/);
const snapSentence = call("pinLargestDifference", rows, names, [100, 100], call("pinRuleGaps", all, { ...all, snap: "2026-12-01" }), [all, { ...all, snap: "2026-12-01" }], ["1 September 2026", "1 December 2026"]);
assert.match(snapSentence, /^The Wellington view was counted from the snapshot of 1 September 2026, the Auckland view from 1 December 2026./);
const shared = call("pinLargestDifference", rows, names, [100, 100], same, [all, all], [null, null]);
assert.match(shared, /Muslim/, "the same rule names the largest difference");
checks += 6;

// rows by the size of the difference, the named row first
const reading = call("pinPairReading", rows, [100, 100], same);
const ordered = call("pinOrderedRows", rows, reading).map((r) => r.key);
assert.equal(ordered[0], reading.best.key, "the row the sentence names leads");
assert.deepEqual(ordered.slice(1), ["christian", "buddhist"], "then by the size of the difference");
assert.deepEqual(call("pinOrderedRows", rows, ruled).map((r) => r.key), ["christian", "muslim", "buddhist"], "counts keep the order by size");
checks += 3;

// the title is the two names alone; a view inside a sentence is a view
assert.equal(call("pinPairTitle", ["Wellington", "Los Angeles"]), "Wellington · Los Angeles");
assert.deepEqual(call("pinColumnLabels", "City Centre, Auckland", "Te Aro, Wellington"), ["City Centre, Auckland", "Te Aro, Wellington"]);
assert.equal(call("pinViewPhrase", "Los Angeles"), "the Los Angeles view");
assert.equal(call("pinViewPhrase", "Wellington (pinned)"), "the Wellington view (pinned)");
assert.equal(call("pinViewPhrase", "Pinned view"), "the pinned view");
assert.equal(call("pinViewPhrase", "This view"), "this view");
checks += 6;

// a view named by suburb and city from the labels the map draws
const label = (cls, name, coords, extra = {}) => ({ properties: { class: cls, name, ...extra }, geometry: { type: "Point", coordinates: coords } });
const drawn = [
  label("suburb", "City Centre", [174.7645, -36.8485]),
  label("city", "Auckland", [174.7633, -36.8485]),
  label("suburb", "Grafton", [174.769, -36.861])
];
assert.equal(call("suburbCityName", drawn, [174.765, -36.849], 14, ""), "City Centre, Auckland");
assert.equal(call("suburbCityName", drawn, [174.765, -36.849], 11, ""), "Auckland", "a wide view is named by its city");
assert.equal(call("suburbCityName", drawn, [174.765, -36.849], 14, "Auckland"), "City Centre, Auckland");
assert.equal(call("suburbCityName", [label("suburb", "Downtown", [-118.25, 34.05]), label("city", "LA", [-118.24, 34.05])], [-118.25, 34.05], 14, "Los Angeles"), "Downtown, Los Angeles", "the built-in city's full name");
assert.equal(call("suburbCityName", [], [0, 0], 14, ""), "");
checks += 5;

// "Show both views": a box round both extents, the short way round the world
const box = call("unionAcrossWorld", [170, -45, 179, -40], [-179, -20, -170, -15]);
assert.ok(box[2] - box[0] < 40, "across 180° the box stays narrow");
const near = call("viewBoundsAround", [174.78, -41.29], 12, 1280, 800);
assert.ok(near[0] < 174.78 && near[2] > 174.78 && near[1] < -41.29 && near[3] > -41.29, "a view's extent holds its centre");
checks += 2;

// the sheet: rules under the headings, the same-rule button, row buttons
const sheet = lift("pairSheetHtml");
assert.match(sheet, /pairRuleLines\(\[pinnedView, current\], words\)/);
assert.match(sheet, /data-pin="same">Use the same rule for both</);
assert.match(sheet, /data-pair-side=/);
assert.match(sheet, /data-pin="extent"/);
assert.match(sheet, /pinPairTitle\(\[pinnedName, currentName\]\)/);
assert.doesNotMatch(sheet, /beside view near/);
// one dark panel at a time: the pair claims the side before it opens
assert.match(lift("openPairSheet"), /claimPanelSide\("pair"\);/);
assert.doesNotMatch(lift("openPairSheet").split("if (IS_MOBILE)")[0], /IS_MOBILE/);
checks += 8;

// what the columns count, said once when they agree, under each name only
// when they differ, a shared snapshot said once
{
  const same = call("pairRuleLines", [all, all], ["1 September 2026", "1 September 2026"]);
  assert.deepEqual(same, { shared: "All mapped places · snapshot 1 September 2026", each: null });
  assert.equal(call("pairLeadLine", false, same.shared), "Shares of all mapped places · snapshot 1 September 2026");
  assert.equal(call("pairLeadLine", true, same.shared), "Counts of all mapped places · snapshot 1 September 2026");
  const differ = call("pairRuleLines", [all, by1950], ["1 September 2026", "1 September 2026"]);
  assert.deepEqual(differ, { shared: "Snapshot 1 September 2026", each: ["All mapped places", "Places with a recorded start by 1950"] });
  assert.equal(call("pairLeadLine", true, differ.shared), "Counts by tradition · snapshot 1 September 2026");
  const apart = call("pairRuleLines", [all, all], ["1 September 2026", "1 March 2026"]);
  assert.equal(apart.shared, null);
  assert.deepEqual(apart.each, ["All mapped places · snapshot 1 September 2026", "All mapped places · snapshot 1 March 2026"]);
  assert.equal(call("pairLeadLine", true, null), "Counts by tradition");
  assert.deepEqual(call("pairShortNames", ["Te Aro, Wellington", "Midtown, Auckland"]), ["Te Aro", "Midtown"]);
  assert.deepEqual(call("pairShortNames", ["Te Aro, Wellington", "Te Aro, Wellington (now)"]), ["Te Aro, Wellington", "Te Aro, Wellington (now)"]);
  const sheetSrc = lift("pairSheetHtml");
  assert.match(sheetSrc, /ruleLines\.each \? `<div class="pair-rules">/);
  assert.match(sheetSrc, /<div class="pair-scroll"><div class="pair-body/);
  assert.doesNotMatch(sheetSrc.slice(sheetSrc.indexOf('<div class="sheet-head">')).split('<div class="pair-scroll">')[0], /pair-sub/, "the fixed head holds the title and close only");
  checks += 13;
}
// names: a repeated part said once; a national view named by its country,
// never a town near its centre; a view of most of the world is "World"
assert.equal(call("nameWithoutRepeats", "San Nicolás, Buenos Aires, Buenos Aires"), "San Nicolás, Buenos Aires");
assert.equal(call("pinViewName", "San Nicolás, Buenos Aires, Buenos Aires", "x"), "San Nicolás, Buenos Aires");
assert.equal(call("nameWithoutRepeats", "Te Aro, Wellington"), "Te Aro, Wellington");
assert.equal(call("wideViewName", 5, "", "New Zealand"), "New Zealand");
assert.equal(call("wideViewName", 5.5, "Australia", "New Zealand"), "Australia");
assert.equal(call("wideViewName", 2, "Brazil", ""), "World");
assert.equal(call("wideViewName", 8, "", "New Zealand"), "", "a closer view is named by its places");
assert.match(lift("viewPlaceName"), /wideViewName\(map\.getZoom\(\)/);
// the pinned view and the view on screen the same: nothing compared yet
const here = { c: [103.85, 1.29], z: 12, layer: "all" };
assert.equal(call("samePairView", here, { c: [103.8501, 1.2901], z: 12, layer: "all" }), true);
assert.equal(call("samePairView", here, { c: [174.78, -41.29], z: 12, layer: "all" }), false);
assert.equal(call("samePairView", here, { ...here, by: 1950 }), false, "another rule is a second view");
assert.match(lift("pairSheetHtml"), /if \(samePairView\(pinnedView, current\)\) return pairChooseHtml\(/);
assert.match(lift("pairChooseHtml"), /is pinned\. /);
assert.doesNotMatch(lift("pairChooseHtml"), /\(now\)|alike/);
// "Try another pair" spells the cities out; a pin made before the labels
// drew takes their name when they arrive
assert.match(lift("showPairCities"), /pairToCity\(city\), \{ full: true, skip: pinnedCity \}\)/);
assert.match(lift("cityStartsElement"), /const short = opts\.full \? null : city\.shortLabel;/);
assert.match(lift("renamePinnedWhenNamed"), /map\.once\("idle", rename\);/);
assert.match(source, /renamePinnedWhenNamed\(pinnedView, \[c\.lng, c\.lat\], map\.getZoom\(\)\);/);
checks += 18;
// "Show these places" and a column's number list the places that view
// counted, held to its extent, so framing them recounts none
assert.match(lift("openPairTradition"), /const box = which === "a" \? pinnedView\.b : rec\.b;/);
assert.match(lift("openPairTradition"), /kind: "view", box: Array\.isArray\(box\) \? box : null/);
assert.match(lift("collectPlaceRows"), /if \(opts\.box && !lngLatInBox\(coords, opts\.box\)\) return;/);
assert.match(lift("renderPlacesPanel"), /box: placesContext\.box/);
{
  const s2 = {}; vm.createContext(s2); vm.runInContext(lift("lngLatInBox"), s2);
  assert.equal(s2.lngLatInBox([174.77, -36.85], [174.75, -36.86, 174.78, -36.84]), true);
  assert.equal(s2.lngLatInBox([174.80, -36.85], [174.75, -36.86, 174.78, -36.84]), false);
}
// both views outlined: the status is said before the sheet is measured, and
// a phone's outlined sheet keeps "Back to this view" alone
assert.ok(lift("togglePairExtents").indexOf("pairStatus(") < lift("togglePairExtents").indexOf("getBoundingClientRect"));
checks += 7;
console.log(`pair-rules: ${checks} checks passed`);
