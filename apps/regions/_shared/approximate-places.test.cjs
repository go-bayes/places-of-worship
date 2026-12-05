// a place shown at an approximate location is drawn, listed and measured as
// its published area: no dot at its point, no distance finer than its radius,
// never "Next nearest", and no line of the summary names it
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
const sandbox = { religionTags: null };
vm.createContext(sandbox);
vm.runInContext(
  ["publishedArea", "isApproximatePlace", "areaRadiusWords", "roundedDistanceWords", "approxDistanceWords", "datedAreaFeature", "onwardPlaces", "summaryFacts"].map(lift).join("") +
  "function normaliseLng(lng) { return ((((lng + 180) % 360) + 360) % 360) - 180; }\n" +
  // the tradition of a row, by its religion tag alone
  "function focusKeyFor(religion) { return religion || null; }\n" +
  "this.json = (fn, ...args) => JSON.stringify(this[fn](...args));", sandbox);
const call = (fn, ...args) => JSON.parse(vm.runInContext(`json(${JSON.stringify(fn)}, ...${JSON.stringify(args)})`, sandbox));
let checks = 0;

// which records are approximate
assert.equal(call("isApproximatePlace", { radius_m: 2000 }), true);
assert.equal(call("isApproximatePlace", { radius_m: "300" }), true);
for (const props of [{}, { radius_m: null }, { radius_m: 0 }, { radius_m: "" }, null]) {
  assert.equal(call("isApproximatePlace", props), false, JSON.stringify(props));
}
checks += 7;

// the feature moves to its published area's centre; an exact place stays put
const point = [174.776236, -41.28646];
const moved = call("datedAreaFeature", { type: "Feature", geometry: { type: "Point", coordinates: point }, properties: { name: "Old Mission", radius_m: 2000 } });
assert.deepEqual(moved.geometry.coordinates, [174.78, -41.29], "2 km: two decimals");
const small = call("datedAreaFeature", { type: "Feature", geometry: { type: "Point", coordinates: [174.781234, -41.311987] }, properties: { radius_m: 300 } });
assert.deepEqual(small.geometry.coordinates, [174.781, -41.312], "300 m: three decimals");
const exact = call("datedAreaFeature", { type: "Feature", geometry: { type: "Point", coordinates: point }, properties: { name: "Exact" } });
assert.deepEqual(exact.geometry.coordinates, point);
assert.equal(moved.properties.radius_m, 2000, "the record keeps its radius");
checks += 4;

// distances never finer than the area
assert.equal(call("approxDistanceWords", 10, 2000), "within about 2 km");
assert.equal(call("approxDistanceWords", 1999, 2000), "within about 2 km");
assert.equal(call("approxDistanceWords", 5300, 2000), "about 6 km");
assert.equal(call("approxDistanceWords", 120, 300), "within about 300 m");
assert.equal(call("approxDistanceWords", 1250, 300), "about 1.2 km");
assert.equal(call("approxDistanceWords", 30, 1500), "within about 1.5 km");
for (const [m, r] of [[10, 2000], [30, 300], [2500, 2000], [700, 300]]) {
  assert.doesNotMatch(call("approxDistanceWords", m, r), /about (10|20|30|40|50) m/, "no tens of metres");
}
checks += 10;

// "Next nearest" passes over an approximate place; "others nearby" still counts it
const rows = [
  { key: "a", props: { name: "Old Mission", religion: "christian", radius_m: 2000 }, metres: 10 },
  { key: "b", props: { name: "St Mary", religion: "christian" }, metres: 400 },
  { key: "c", props: { name: "Mosque", religion: "muslim" }, metres: 600 }
];
const onward = call("onwardPlaces", rows, "self", "christian", ["christian", "muslim"]);
assert.equal(onward.next.key, "b");
assert.equal(onward.same.length, 2);
assert.equal(call("onwardPlaces", rows.slice(0, 1), "self", "christian", []).next, null, "only an approximate place: no next");
checks += 3;

// the summary's changing line names no approximate place
const places = [
  { name: "Old Mission", religion: "christian", start: "1840", approximate: true },
  { name: "St Mary", religion: "christian", start: "1902" },
  { name: "The Mosque", religion: "muslim", start: "1990" }
];
const facts = vm.runInContext(`summaryFacts(${JSON.stringify(places)}, (r) => r, (k) => k, 2026)`, sandbox);
const text = JSON.stringify(facts);
assert.doesNotMatch(text, /Old Mission/);
assert.equal(facts.facts[0].name, "St Mary", "the earliest line starts from the exact places");
assert.equal(facts.dated.length, 2);
checks += 3;

// the map draws no dot for an approximate place, and its area at the true radius
assert.match(source, /const DATED_APPROX = \["all", \["has", "radius_m"\], \[">", \["to-number", \["get", "radius_m"\], 0\], 0\]\];\nconst DATED_EXACT = \["!", DATED_APPROX\];/);
assert.match(source, /map\.setFilter\(DATED\.layer, \["all", alive, \["!", window_\], DATED_EXACT\]\)/);
assert.match(source, /map\.setFilter\(DATED\.windowLayer, \["all", alive, window_, DATED_EXACT\]\)/);
assert.match(source, /map\.setFilter\(DATED\.futureLayer, \["all", datedFutureFilter\(censusState\.year\), DATED_EXACT\]\)/);
assert.match(source, /map\.setFilter\(DATED\.areaLayer, \["all", alive, DATED_APPROX\]\)/);
assert.match(source, /geo\.features = \(geo\.features \|\| \[\]\)\.map\(datedAreaFeature\);/, "the loader moves each approximate place before anything reads it");
assert.match(source, /"circle-radius": areaRadiusExpression\(\)/);
checks += 7;
// 2 km at latitude 41.3 south and zoom 13: 2000 m over (9.555 m a pixel x cos)
const pxPerM = 512 / 40075016.686;
const px = 2000 * pxPerM * Math.pow(2, 13) / Math.cos(41.29 * Math.PI / 180);
assert.ok(Math.abs(px - 278) < 2, `${px.toFixed(1)} px`);
assert.match(source, /const AREA_PX_PER_M_Z0 = 512 \/ 40075016\.686;/);
checks += 2;
console.log(`approximate-places.test.cjs ok (${checks} checks)`);
