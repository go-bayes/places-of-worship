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
assert.match(lift("keepPinnedView"), /rec = pinStoredRecord\(rec, pinFixes\(\), rawCentre\);/);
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
  vm.runInContext(["haversineMetres", "roundNearFixes", "cameraHashValue", "shareableView", "allSessionFixes", "handoffCarrySegment", "handoffHref"].map(lift).join("\n") +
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

// every fix this session, the current one included: the visitor's present
// fix can be missing from the session's list (until the handler has kept
// it), and the address, the links and the hand-over still judge
// the 2 km rule against it. a centre 1,957 m from the visitor goes rounded
{
  const box = { REGIONS_BASE: "../regions/", HAS_CENSUS: false, pulotuState: { active: false }, censusState: {}, normaliseLng: (v) => v,
    sessionFixes: [], userLocation: null };
  vm.createContext(box);
  vm.runInContext(["haversineMetres", "roundNearFixes", "cameraHashValue", "shareableView", "allSessionFixes", "handoffCarrySegment", "handoffHref"].map(lift).join("\n"), box);
  const visitor = [174.7772, -41.2889];
  const centre = [174.7772, -41.2713];
  const metres = vm.runInContext(`haversineMetres(${JSON.stringify(centre)}, ${JSON.stringify(visitor)})`, box);
  assert.ok(metres > 1950 && metres < 1965, `the centre is about 1,957 m from the visitor (${Math.round(metres)} m)`);
  box.userLocation = visitor;
  box.currentView = () => ({ center: centre, zoom: 14, bearing: 0, pitch: 0 });
  Object.assign(box, { viewFromLocation: false, lastHandView: null });
  assert.equal(vm.runInContext("handoffHref({ code: 'nz' })", box), "../regions/nz/#map=14/-41.27/174.78", "the hand-over rounds against the current fix");
  assert.deepEqual(JSON.parse(vm.runInContext("JSON.stringify(allSessionFixes())", box)), [visitor]);
  // no place that applies the rule reads the session's list alone
  assert.doesNotMatch(source, /(roundNearFixes|shareableView)\([^;\n]*,\s*sessionFixes\)/, "no rule is judged against the session's list alone");
  assert.match(lift("writeCameraHash"), /roundNearFixes\(view, allSessionFixes\(\)\)/);
  assert.match(lift("viewForLinks"), /allSessionFixes\(\)/);
  assert.match(lift("pinFixes"), /return allSessionFixes\(\);/);
  checks += 7;
}

// nearness is judged once, from the camera as it was: a fix at
// [174.77, -41.28] and a view centred at [174.77, -41.2625] lie 1,946 m
// apart, but the centre rounded for sharing, [174.77, -41.26], lies 2,224 m
// away. the stored record still keeps no extent, judged from the camera's
// own centre or from the middle of the extent
{
  const fixB = [174.77, -41.28];
  const camera = [174.77, -41.2625];
  const shared = call("shareableView", { center: camera, zoom: 14 }, false, [fixB]);
  assert.deepEqual(shared.center, [174.77, -41.26], "the shared centre is rounded");
  const rec = { label: "Thorndon", c: shared.center, z: 14, b: [174.755, -41.272, 174.785, -41.253], total: 30, counts: { christian: 20 } };
  assert.equal(call("pinStoredRecord", rec, [fixB], camera).b, null, "judged from the camera, the record keeps no extent");
  assert.equal(call("pinStoredRecord", rec, [fixB]).b, null, "the middle of the extent lies within 2 km too");
  assert.deepEqual(call("pinStoredRecord", { ...rec, b: null }, [fixB], camera).c, [174.77, -41.26]);
  assert.ok(Array.isArray(call("pinStoredRecord", { ...rec, b: null, c: [174.77, -41.25] }, [fixB]).c));
  const keptFar = call("pinStoredRecord", { ...rec, c: [174.77, -41.25], b: [174.755, -41.26, 174.785, -41.24] }, [fixB], [174.77, -41.25]);
  assert.ok(keptFar.b, "beyond 2 km by every measure the extent stays");
  // Pin and Swap pass the camera's own centre
  assert.equal((source.match(/viewBoundsNow\(\)\), \[c\.lng, c\.lat\]\);/g) || []).length, 2, "Pin and Swap pass the unrounded centre");
  checks += 7;
}

// wired: the record this device keeps passes through the rule, and a fix
// that arrives later rewrites it
{
  const kept = {};
  const box = { PIN_KEY: "pow-pin", sessionFixes: [], userLocation: null, pinnedView: null,
    localStorage: { setItem: (k, v) => { kept[k] = v; }, removeItem: (k) => { delete kept[k]; } } };
  vm.createContext(box);
  vm.runInContext(["haversineMetres", "roundNearFixes", "pinStoredRecord", "allSessionFixes", "pinFixes", "keepPinnedView"].map(lift).join("\n"), box);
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

// every fix at a new place is kept, to four decimals: two fixes 150 m apart
// are both kept, so the rule is measured from where the visitor was even
// after location is off
{
  const box = {};
  vm.createContext(box);
  vm.runInContext(lift("sessionFixKey") + lift("haversineMetres"), box);
  const a = [174.7772, -41.2889];
  const b = [174.7790, -41.2889];
  assert.ok(box.haversineMetres(a, b) < 200);
  assert.notEqual(box.sessionFixKey(a), box.sessionFixKey(b), "fixes 150 m apart are both kept");
  assert.equal(box.sessionFixKey([174.77721, -41.28889]), box.sessionFixKey(a), "the same place to four decimals is kept once");
  assert.match(source, /const fixKey = sessionFixKey\(userLocation\);\n\s*if \(!sessionFixKeys\.has\(fixKey\)\) \{\n\s*sessionFixKeys\.add\(fixKey\);\n\s*sessionFixes\.push\(userLocation\);/);
  assert.doesNotMatch(source, /haversineMetres\(fix, userLocation\) < 200/);
  checks += 5;
}

// a fix accepted after a view was written: the address and the Data cell's
// link written from a hand view 1.5 km away are written again, rounded
{
  const box = {
    REGIONS_BASE: "../regions/", HAS_CENSUS: false, pulotuState: { active: false }, censusState: {}, normaliseLng: (v) => v,
    sessionFixes: [], userLocation: null, viewFromLocation: false, lastHandView: null,
    location: { hash: "" }, history: { replaceState: (a, b, next) => { box.location.hash = next; } },
    offerMode: "offer", offerRegion: { code: "nz" },
    offerGo: { href: null, setAttribute(k, v) { this[k] = v; } }
  };
  vm.createContext(box);
  vm.runInContext(["haversineMetres", "roundNearFixes", "cameraHashValue", "parseCameraHash", "readHashParam", "writeHashParam", "allSessionFixes", "writeCameraHash",
    "shareableView", "handoffCarrySegment", "handoffHref", "rewriteViewsForFix"].map(lift).join("\n"), box);
  const hand = { center: [174.7762, -41.2865], zoom: 15, bearing: 0, pitch: 0 };
  box.currentView = () => hand;
  vm.runInContext(`writeCameraHash(${JSON.stringify(hand)}); offerGo.setAttribute("href", handoffHref(offerRegion));`, box);
  assert.equal(box.location.hash, "#map=15/-41.2865/174.7762", "before any fix the hand view is written as it is");
  assert.match(box.offerGo.href, /map=15\/-41\.2865\/174\.7762/);
  // a fix 1.5 km south of the view
  const fix = [174.7762, -41.3000];
  assert.ok(box.haversineMetres(hand.center, fix) > 1400 && box.haversineMetres(hand.center, fix) < 1600);
  box.sessionFixes.push(fix);
  box.userLocation = fix;
  box.rewriteViewsForFix();
  assert.equal(box.location.hash, "#map=15/-41.29/174.78", "the address is written again, rounded");
  assert.match(box.offerGo.href, /map=15\/-41\.29\/174\.78$/, "and so is the Data cell's link");
  assert.match(source, /geolocate\.on\("geolocate", rewriteViewsForFix\);/);
  checks += 6;
}

console.log(`pin-privacy.test.cjs ok (${checks} checks)`);
