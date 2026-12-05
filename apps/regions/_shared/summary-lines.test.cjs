// the summary's lines: the changing line carries its place (its name opens
// the card), a chosen area names the pill, and a failed tile's stand-in is
// counted dot by dot, as the list shows it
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
vm.runInContext(["OTHER_TRADITION_NAMES", "OTHER_TRADITION_SPELLINGS"].map(constant).join("") +
  ["summaryFacts", "datedFactLine", "summaryFact", "pillAreaText", "areaViewHolds", "areaPointExtent", "countRowName", "searchAreaName", "traditionTally", "otherTraditionKey"].map(lift).join(""), sandbox);
const { summaryFact, pillAreaText, searchAreaName, areaViewHolds, areaPointExtent, countRowName } = sandbox;
const factsOf = (places) => JSON.parse(JSON.stringify(sandbox.summaryFacts(places, (r) => r, (k) => k, 2026), (k, v) => (k === "place" ? (v && v.name) : v)));
const tally = (features, opts) => JSON.parse(JSON.stringify(sandbox.traditionTally(features, ["christian", "muslim"], new Map(), opts)));
let checks = 0;

// the changing line names a place and carries it
const church = { name: "Old St Paul's", religion: "christian", start: "1866", feature: { id: 1 } };
const mosque = { name: "Kilbirnie Mosque", religion: "muslim", start: "", feature: { id: 2 } };
const early = summaryFact([church, mosque], (r) => r, (k) => k, 2026);
assert.equal(early.name, "Old St Paul's");
assert.equal(early.place, church, "the earliest start carries its place");
const alone = summaryFact([{ ...church, start: "" }, { ...church, name: "St Mary's", start: "" }, mosque], (r) => r, (k) => k, 2026);
assert.equal(alone.name, "Kilbirnie Mosque");
assert.equal(alone.place, mosque, "the only place of a tradition carries its place");
checks += 4;

// the line turns among the earliest start, the most recent and the only
// place of a tradition, and the dated places step in order of their start
{
  const hall = { name: "Kilbirnie Hall", religion: "christian", start: "1990", feature: { id: 3 } };
  const temple = { name: "Wat Lao", religion: "buddhist", start: "2005-03", feature: { id: 4 } };
  const all = factsOf([church, mosque, hall, temple, { ...church }]);
  assert.deepEqual(all.facts.map((f) => f.kind), ["earliest", "latest", "only", "only"]);
  assert.equal(all.facts[0].name, "Old St Paul's");
  assert.equal(all.facts[1].name, "Wat Lao");
  assert.equal(all.facts[1].tail, ", 2005");
  assert.deepEqual(all.facts.slice(2).map((f) => f.lead), ["The only buddhist place in view:", "The only muslim place in view:"]);
  assert.deepEqual(all.dated.map((d) => d.year), [1866, 1990, 2005], "a place drawn twice is dated once");
  const step = JSON.parse(JSON.stringify(sandbox.datedFactLine(sandbox.summaryFacts([church, hall, temple], (r) => r, (k) => k, 2026).dated, 4), (k, v) => (k === "place" ? undefined : v)));
  assert.equal(step.lead, "Recorded start 2 of 3 here:", "stepping wraps round");
  assert.equal(step.name, "Kilbirnie Hall");
  assert.equal(factsOf([]).facts.length, 0);
  checks += 9;
}

// a chosen area qualifies the count, never reads as the area's total
assert.equal(pillAreaText("Kilbirnie", "30 mapped places · 3 traditions"), "30 mapped places in view near Kilbirnie · 3 traditions");
assert.equal(pillAreaText("Kilbirnie", "3,366 places (sample) · mostly Christian"), "3,366 places (sample) in view near Kilbirnie · mostly Christian");
assert.equal(pillAreaText("Kilbirnie", "Showing Muslim: 3 of 30"), "Showing Muslim: 3 of 30 in view near Kilbirnie");
assert.equal(pillAreaText("Kilbirnie", "Loading…"), "Loading…", "a state without a count takes no name");
assert.equal(pillAreaText(null, "30 mapped places"), "30 mapped places");
// the name holds while the view stays on the area, and goes beyond it
{
  const area = { extent: [174.79, -41.33, 174.81, -41.31], zoom: 14 };
  assert.equal(areaViewHolds(area, { centre: [174.80, -41.32], zoom: 14.2 }), true);
  assert.equal(areaViewHolds(area, { centre: [174.80, -41.32], zoom: 13.5 }), true, "a small zoom out keeps it");
  assert.equal(areaViewHolds(area, { centre: [174.80, -41.32], zoom: 12 }), false, "zoomed out beyond the area");
  assert.equal(areaViewHolds(area, { centre: [174.70, -41.32], zoom: 14 }), false, "panned beyond the area");
  assert.equal(areaViewHolds(area, { centre: [-118.24, 34.05], zoom: 14 }), false, "another city");
  assert.equal(areaViewHolds(null, { centre: [174.80, -41.32], zoom: 14 }), false);
  const point = areaPointExtent([174.8, -41.3], 14);
  assert.ok(point[0] < 174.8 && point[2] > 174.8 && point[1] < -41.3 && point[3] > -41.3, "an area without an extent stands for a box round its point");
  checks += 12;
}
// a row's spoken name keeps the count apart from the word
assert.equal(countRowName("Theosophy", 1), "Theosophy: 1 place");
assert.equal(countRowName("Christian", 1200), "Christian: 1,200 places");
checks += 2;
assert.equal(searchAreaName({ areaKind: "Suburb", label: "Kilbirnie" }), "Kilbirnie");
assert.equal(searchAreaName({ areaKind: "Town", label: "Masterton" }), "Masterton");
assert.equal(searchAreaName({ areaKind: "Street", label: "Cuba Street" }), null);
assert.equal(searchAreaName({ areaKind: "Address", label: "1 Cuba Street" }), null);
checks += 6;

// a dot standing for two places counts two, unless the count is dot by dot
const dots = [
  { properties: { religion: "christian", osm_type: "node", osm_id: 1 } },
  { properties: { religion: "christian", osm_type: "node", osm_id: 2, n: 2 } },
  { properties: { religion: "muslim" }, geometry: { type: "Point", coordinates: [174.7, -41.3] } },
  // the same unnamed place drawn twice, by two tiles
  { properties: { religion: "muslim" }, geometry: { type: "Point", coordinates: [174.7, -41.3] } }
];
assert.equal(tally(dots).total, 4, "a stand-in counts the places it stands for");
assert.equal(tally(dots, { single: true }).total, 3, "dot by dot under a failed tile");
assert.equal(tally(dots).counts.muslim, 1, "a place without an id, drawn twice, counts once");
checks += 3;

console.log(`summary-lines.test.cjs ok (${checks} checks)`);
