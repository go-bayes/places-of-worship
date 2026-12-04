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
  ["haversineMetres", "roundNearFixes", "cameraHashValue", "shareableView", "pinStoredRecord", "pinLinkHash", "placeLabelNear", "pinViewName", "pinColumnLabels"].map(lift).join("\n") +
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
// a column is named as a view near a place, never as the place itself
assert.deepEqual(call("pinColumnLabels", "Auckland", "Wellington"), ["View near Auckland", "View near Wellington"]);
assert.deepEqual(call("pinColumnLabels", "Wellington", "Wellington"), ["View near Wellington (pinned)", "View near Wellington (now)"]);
assert.deepEqual(call("pinColumnLabels", "", ""), ["Pinned view", "This view"]);
checks += 7;

// the pin's messages are written into the summary, never as a floating
// message the open summary would cover
const handler = source.slice(source.indexOf('const button = event.target && event.target.closest ? event.target.closest("#countsPin [data-pin], #pin-pair [data-pin]")'), source.indexOf("// a count stopped at a recorded-start year: "));
assert.doesNotMatch(handler, /showClickHint/);
assert.match(handler, /pinStatus/);
checks += 2;

console.log(`pin-privacy.test.cjs ok (${checks} checks)`);
