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
  ["summaryFact", "pillAreaText", "searchAreaName", "traditionTally", "otherTraditionKey"].map(lift).join(""), sandbox);
const { summaryFact, pillAreaText, searchAreaName } = sandbox;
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

// a chosen area names the pill; an address or a street does not
assert.equal(pillAreaText("Kilbirnie", "30 mapped places · 3 traditions"), "Kilbirnie: 30 mapped places · 3 traditions");
assert.equal(pillAreaText(null, "30 mapped places"), "30 mapped places");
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
