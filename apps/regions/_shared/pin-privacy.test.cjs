// Pin this view keeps the address bar's location rule: a view Near me chose
// is never written (not to a link, not to this device), and a view within
// 2 km of a location fix is rounded to two decimal places. the pair is named
// by place where the map draws a name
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
vm.runInContext(["PLACE_LABEL_RANK"].map(constant).join("") +
  ["haversineMetres", "roundNearFixes", "cameraHashValue", "shareableView", "pinStoredRecord", "pinLinkHash", "placeLabelNear", "nameWithoutRepeats", "pinViewName", "pinColumnLabels"].map(lift).join("\n") +
  "\nthis.json = (fn, ...args) => JSON.stringify(this[fn](...args));", sandbox);
const call = (fn, ...args) => JSON.parse(vm.runInContext(`json(${JSON.stringify(fn)}, ...${JSON.stringify(args)})`, sandbox));
let checks = 0;

// the sequence that leaked a fix: Auckland pinned by hand, then Near me
// moves the map onto a fix in Wellington, then "Copy a link to this pair"
const fix = [174.7772, -41.2889];
const auckland = { label: "Auckland", c: [174.7633, -36.8485], z: 12, total: 285, counts: { christian: 243 } };
const located = { center: [174.7772, -41.2889], zoom: 14 };
const alone = call("pinLinkHash", auckland, located, true, [fix], ["f=abc", "map=14/-41.2889/174.7772", "pin=1/2/3"]);
assert.equal(alone.pair, false, "a view Near me chose stays out of the link");
assert.equal(alone.hash, "map=12/-36.8485/174.7633&f=abc", "the link offers the pinned view alone");
assert.doesNotMatch(alone.hash, /41\.28/, "no part of the fix reaches the link");
checks += 3;

// moved by hand a little: the view is shareable but within 2 km of the fix,
// so it is rounded to two decimal places
const nudged = { center: [174.7781, -41.2893], zoom: 14 };
const pair = call("pinLinkHash", auckland, nudged, false, [fix], []);
assert.equal(pair.pair, true);
assert.equal(pair.hash, "map=14/-41.29/174.78&pin=12/-36.8485/174.7633");
checks += 2;

// a view far from every fix keeps the address bar's own precision
const far = call("pinLinkHash", auckland, { center: [172.6362, -43.5321], zoom: 12 }, false, [fix], []);
assert.equal(far.hash, "map=12/-43.5321/172.6362&pin=12/-36.8485/174.7633");
checks += 1;

// a pinned view that lies near a fix is rounded in the link too
const wellingtonPinned = { label: "Wellington", c: [174.7762, -41.2865], z: 13 };
const back = call("pinLinkHash", wellingtonPinned, { center: [172.6362, -43.5321], zoom: 12 }, false, [fix], []);
assert.match(back.hash, /&pin=13\/-41\.29\/174\.78$/);
checks += 1;

// what this device keeps: the same rule
assert.deepEqual(call("pinStoredRecord", wellingtonPinned, [fix]).c, [174.78, -41.29]);
assert.deepEqual(call("pinStoredRecord", auckland, [fix]).c, [174.7633, -36.8485], "a view far from the fix is kept as it was");
assert.deepEqual(call("pinStoredRecord", wellingtonPinned, []).c, [174.7762, -41.2865], "no fix, no rounding");
checks += 3;

// pinning: nothing for a view Near me chose, rounded near a fix
assert.equal(call("shareableView", located, true, [fix]), null);
assert.deepEqual(call("shareableView", nudged, false, [fix]).center, [174.78, -41.29]);
assert.deepEqual(call("shareableView", { center: [172.6362, -43.5321], zoom: 12 }, false, [fix]).center, [172.6362, -43.5321]);
checks += 3;

// the pin handler, the link and the stored record go through the rule
assert.match(lift("pinPairUrl"), /pinLinkHash\(pinnedView, current, viewCameFromNearMe\(\), pinFixes\(\)/);
assert.match(lift("keepPinnedView"), /rec = pinStoredRecord\(rec, pinFixes\(\)\);/);
assert.match(source, /const view = shareableView\(\{ center: \[normaliseLng\(c\.lng\), c\.lat\], zoom: map\.getZoom\(\) \}, viewCameFromNearMe\(\), pinFixes\(\)\);/);
assert.doesNotMatch(source, /pinAddressValue/, "the unrounded camera writer is gone");
checks += 4;

// the pair names its views by place
const label = (cls, name, coords, extra = {}) => ({ properties: { class: cls, name, ...extra }, geometry: { type: "Point", coordinates: coords } });
const drawn = [
  label("suburb", "Te Aro", [174.776, -41.295]),
  label("city", "Wellington", [174.7762, -41.2865]),
  label("suburb", "Thorndon", [174.778, -41.279]),
  label("city", "Lower Hutt", [174.908, -41.209])
];
assert.equal(call("placeLabelNear", drawn, [174.777, -41.29]), "Wellington", "a city before a suburb, the nearest of equals");
assert.equal(call("placeLabelNear", drawn.slice(0, 1).concat(drawn.slice(2, 3)), [174.777, -41.293]), "Te Aro");
assert.equal(call("placeLabelNear", [label("city", "東京", [139.69, 35.69], { "name:en": "Tokyo" })], [139.7, 35.7]), "Tokyo", "the English name where the map has one");
assert.equal(call("placeLabelNear", [label("peak", "Mount Victoria", [174.79, -41.3])], [174.79, -41.3]), "", "a hill is not a place's name");
// a column is named by its place; two views with one name are told apart
assert.deepEqual(call("pinColumnLabels", "Auckland", "Wellington"), ["Auckland", "Wellington"]);
assert.deepEqual(call("pinColumnLabels", "Wellington", "Wellington"), ["Wellington (pinned)", "Wellington (now)"]);
assert.deepEqual(call("pinColumnLabels", "", ""), ["Pinned view", "This view"]);
checks += 7;

// the pin's messages are written into the summary, never as a floating
// message the open summary would cover
const handler = source.slice(source.indexOf('const button = event.target && event.target.closest ? event.target.closest("#countsPin [data-pin], #pin-pair [data-pin]")'), source.indexOf("// a count stopped at a recorded-start year: "));
assert.doesNotMatch(handler, /showClickHint/);
assert.match(handler, /pinStatus/);
checks += 2;

// no field this device keeps or a link carries gives back the centre more
// finely than the rule: near a fix the stored record drops its extent (four
// decimal places of an extent give the centre to about 10 m)
const decimals = (v) => (String(v).split(".")[1] || "").length;
const nearFixNumbers = (text) => (String(text).match(/-?\d+\.\d+/g) || []).map(Number)
  .filter((v) => Math.abs(v - fix[0]) < 0.5 || Math.abs(v - fix[1]) < 0.5);
const pinnedNearFix = { label: "Te Aro", c: [174.7781, -41.2893], z: 15, b: [174.7712, -41.2951, 174.785, -41.2835], total: 40, counts: { christian: 30 } };
const stored = call("pinStoredRecord", pinnedNearFix, [fix]);
assert.equal(stored.b, null, "near a fix the stored record keeps no extent");
assert.deepEqual(stored.c, [174.78, -41.29]);
assert.ok(nearFixNumbers(JSON.stringify(stored)).every((v) => decimals(v) <= 2), "no stored number near the fix finer than two decimal places");
const farPinned = { label: "Christchurch", c: [172.6362, -43.5321], z: 12, b: [172.5, -43.6, 172.77, -43.46] };
assert.deepEqual(call("pinStoredRecord", farPinned, [fix]).b, farPinned.b, "far from every fix the extent stays");
// a record already rounded and rewritten when a later fix arrives stays clear
assert.equal(call("pinStoredRecord", { ...pinnedNearFix, c: [174.78, -41.29] }, [fix]).b, null);
const shared = call("pinLinkHash", stored, { center: [172.6362, -43.5321], zoom: 12 }, false, [fix], []);
assert.ok(nearFixNumbers(shared.hash).every((v) => decimals(v) <= 2), "the pair's link carries nothing finer near the fix");
checks += 6;

// a country page's address from the global map follows the same rule: a
// view near a fix goes rounded, a located view with no view chosen by hand
// leaves no camera at all
{
  const box = { REGIONS_BASE: "../regions/", HAS_CENSUS: false, pulotuState: { active: false }, censusState: {}, normaliseLng: (v) => v };
  vm.createContext(box);
  vm.runInContext(["haversineMetres", "roundNearFixes", "cameraHashValue", "shareableView", "handoffCarrySegment", "handoffHref"].map(lift).join("\n") +
    "\nthis.go = (state) => { Object.assign(this, state); return handoffHref({ code: 'nz' }); };", box);
  const go = (state) => vm.runInContext(`go(${JSON.stringify(state)})`, box);
  const here = (center, zoom = 14) => ({ center, zoom, bearing: 0, pitch: 0 });
  box.currentView = () => box.__view;
  const run = (view, state) => { box.__view = view; return go(state); };
  assert.equal(run(here([174.7772, -41.2889]), { viewFromLocation: true, lastHandView: null, sessionFixes: [fix] }), "../regions/nz/", "a located view with none chosen by hand carries no camera");
  assert.equal(run(here([174.7772, -41.2889]), { viewFromLocation: true, lastHandView: here([172.6362, -43.5321], 12), sessionFixes: [fix] }), "../regions/nz/#map=12/-43.5321/172.6362");
  assert.equal(run(here([174.7781, -41.2893]), { viewFromLocation: false, lastHandView: null, sessionFixes: [fix] }), "../regions/nz/#map=14/-41.29/174.78", "a view panned by hand near a fix goes rounded");
  assert.equal(run(here([172.6362, -43.5321], 12), { viewFromLocation: false, lastHandView: null, sessionFixes: [fix] }), "../regions/nz/#map=12/-43.5321/172.6362");
  checks += 4;
}

// wired: the record this device keeps passes through the rule, and a fix
// that arrives later rewrites it
{
  const kept = {};
  const box = { PIN_KEY: "pow-pin", sessionFixes: [], userLocation: null, pinnedView: null,
    localStorage: { setItem: (k, v) => { kept[k] = v; }, removeItem: (k) => { delete kept[k]; } } };
  vm.createContext(box);
  vm.runInContext(["haversineMetres", "roundNearFixes", "pinStoredRecord", "pinFixes", "keepPinnedView"].map(lift).join("\n"), box);
  vm.runInContext(`keepPinnedView(${JSON.stringify(pinnedNearFix)})`, box);
  assert.ok(JSON.parse(kept["pow-pin"]).b, "before any fix the extent is kept");
  box.userLocation = fix;
  vm.runInContext("keepPinnedView(pinnedView)", box);
  const after = JSON.parse(kept["pow-pin"]);
  assert.equal(after.b, null, "a later fix rewrites the kept record without its extent");
  assert.deepEqual(after.c, [174.78, -41.29]);
  assert.match(source, /if \(pinnedView\) keepPinnedView\(pinnedView\);/, "the fix handler rewrites the pinned record");
  checks += 4;
}

console.log(`pin-privacy.test.cjs ok (${checks} checks)`);
