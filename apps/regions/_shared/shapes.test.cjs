// the shapes drawn over place dots at city zoom, so a tradition reads by
// form as well as colour: when they are drawn (zoomed in, few enough places
// on screen, all mapped places shown), the clear gap that keeps a dot from
// showing beneath its shape, the outlines, and where the layer sits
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
vm.runInContext(["SHAPE_MIN_ZOOM", "SHAPE_MAX_DENSITY", "SHAPED_TRADITIONS", "SHAPE_GAP_CLEAR",
  "DOT_MARK_MIN_ZOOM", "SPARSE_MARK_ZOOM", "SPARSE_MARK_PLACES"].map(constant).join("") +
  ["dotShapesWanted", "withShapeGap", "regularPolygonPath", "dotMarkZoomFor", "syncDotShapes"].map(lift).join("\n") +
  "\nthis.json = (fn, ...args) => JSON.stringify(this[fn](...args));", sandbox);
const call = (fn, ...args) => JSON.parse(vm.runInContext(`json(${JSON.stringify(fn)}, ...${JSON.stringify(args)})`, sandbox));
let checks = 0;

// drawn only while the places on screen are few enough to tell apart: at
// most SHAPE_MAX_DENSITY places per 100 by 100 px, with every mapped place
// shown and recorded starts closed
const screen = 390 * 700;
assert.equal(call("dotShapesWanted", 300, screen, {}), true, "300 places on a phone screen");
assert.equal(call("dotShapesWanted", 400, screen, {}), false, "400 places are too dense");
assert.equal(call("dotShapesWanted", 30, screen, { allowed: false }), false);
assert.equal(call("dotShapesWanted", 30, screen, { timeOn: true }), false, "not under recorded starts");
assert.equal(call("dotShapesWanted", 30, screen, { mode: "possible" }), false, "not for another places layer");
assert.equal(call("dotShapesWanted", 30, 0, {}), false);
checks += 6;

// Samples, counts still loading, and empty views keep the threshold for marks.
let markZoom = 13;
for (const [summary, expected, explanation] of [
  [{ total: 0 }, 13, "an empty count keeps the dense threshold"],
  [{ total: 149, sampled: true }, 13, "a sparse sample keeps the dense threshold"],
  [{ total: 149, partial: true }, 13, "a partial count keeps the dense threshold"],
  [{ total: 149 }, 11, "149 places use the sparse threshold"],
  [{ total: 0 }, 11, "an empty count keeps the sparse threshold"],
  [{ total: 150, sampled: true }, 11, "a dense sample keeps the sparse threshold"],
  [{ total: 150, partial: true }, 11, "a partial count keeps the sparse threshold"],
  [{ total: 150 }, 13, "150 places use the dense threshold"],
]) {
  markZoom = sandbox.dotMarkZoomFor({ state: "ready", ...summary }, markZoom);
  assert.equal(markZoom, expected, explanation);
  checks += 1;
}

// Zero leaves the existing shape visibility alone. A mode change can still
// hide the shapes while the view is empty.
const visibilityChanges = [];
const timeState = { on: false };
Object.assign(sandbox, {
  map: {
    getLayer: (id) => id === "shapes",
    getCanvas: () => ({ clientWidth: 390, clientHeight: 700 }),
    setLayerZoomRange() {},
    setLayoutProperty: (layer, property, value) => visibilityChanges.push(value),
  },
  LAYERS: { shapes: "shapes" },
  dotShapesOn: false,
  dotShapesAllowed: true,
  dotMarkZoom: 13,
  timeState,
  effectiveDotMode: () => "all",
  syncPlaceDotEra() {},
  syncShapesKey() {},
});
const countForShapes = (total) => sandbox.syncDotShapes({ state: "ready", total });
countForShapes(400);
countForShapes(0);
assert.deepEqual(visibilityChanges, ["none"], "zero does not reveal shapes in a dense view");
countForShapes(150);
countForShapes(0);
assert.deepEqual(visibilityChanges, ["none", "visible"], "zero keeps visible shapes on");
timeState.on = true;
countForShapes(0);
assert.deepEqual(visibilityChanges, ["none", "visible", "none"], "recorded starts still hides shapes");
checks += 3;

// the dot beneath a shape is clear from the shapes' zoom to the marks' zoom,
// with crisp steps (a zoom interpolation would fade between whole zooms)
const cond = ["==", 1, 1];
assert.deepEqual(call("withShapeGap", "#c8143a", 11, 13, cond),
  ["step", ["zoom"], "#c8143a", 11, ["case", cond, "rgba(0, 0, 0, 0)", "#c8143a"], 13, "#c8143a"]);
assert.deepEqual(call("withShapeGap", ["step", ["zoom"], "a", 12, "b", 14, "c"], 11, 13, cond),
  ["step", ["zoom"], "a", 11, ["case", cond, "rgba(0, 0, 0, 0)", "a"], 12, ["case", cond, "rgba(0, 0, 0, 0)", "b"], 13, "b", 14, "c"]);
assert.deepEqual(call("withShapeGap", ["step", ["zoom"], "a", 13, "b"], 11, 13, cond),
  ["step", ["zoom"], "a", 11, ["case", cond, "rgba(0, 0, 0, 0)", "a"], 13, "b"], "a stop at the marks' zoom is kept as it was");
checks += 3;

// a regular polygon's outline, centred in the 12-unit icon box
assert.equal(call("regularPolygonPath", 4, 5), "M6.00 1.00L11.00 6.00L6.00 11.00L1.00 6.00z");
checks += 1;

// the source: eight traditions shaped; the layer starts hidden, sits under
// the marks, follows the filters, and is shown only from SHAPE_MIN_ZOOM
assert.deepEqual(JSON.parse(vm.runInContext("JSON.stringify(SHAPED_TRADITIONS)", sandbox)), ["christian", "muslim", "hindu", "buddhist", "jewish", "sikh", "shinto", "taoist"]);
const add = lift("addDotShapesLayer");
assert.match(add, /minzoom: SHAPE_MIN_ZOOM/);
assert.match(add, /visibility: "none"/);
assert.match(lift("applyFilters"), /LAYERS\.shapes/);
assert.match(lift("syncPlaceDotEra"), /withShapeGap\(/);
checks += 5;

console.log(`shapes.test.cjs ok (${checks} checks)`);
