const assert = require("node:assert/strict");
const { EventEmitter } = require("node:events");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const { test } = require("node:test");
const { runInNewContext } = require("node:vm");

const runtime = readFileSync(join(__dirname, "region-map.js"), "utf8");

function block(start, end, optional = false) {
  const from = runtime.indexOf(`\n${start}`);
  if (optional && from < 0) return "";
  assert.ok(from >= 0, `Cannot find ${start}`);
  const to = runtime.indexOf(`\n${end}\n`, from);
  assert.ok(to > from, `Cannot find end of ${start}`);
  return runtime.slice(from, to + end.length + 2);
}

// Run the real lifecycle handlers in isolation from tiles and browser UI.
const restoreOnIdle = runtime.match(/^map\.once\("idle", restorePinFromAddress\);$/m);
assert.ok(restoreOnIdle, "the map registers shared-view restoration");
const setup = [
  runtime.match(/^const LABEL_FADE_MS = [^\n]*;$/m)[0],
  runtime.match(/^let initialStyleSettled = [^\n]*;$/m)[0],
  ...["nudgeMap", "refreshMapLayers"].map((name) => block(`function ${name}(`, "}", true)),
  ...["addCustomLayers", "rebuildCustomLayers", "ensureCustomLayers", "readHashParam",
    "writeHashParam", "parseCameraHash", "parsePlacesLayer", "restorePinFromAddress"]
    .map((name) => block(`function ${name}(`, "}")),
  block('map.on("style.load", () => {', "});"),
  block('map.on("load", () => {', "});"),
  restoreOnIdle[0],
].join("\n");

function makeMap(hash = "") {
  const map = new EventEmitter();
  const layers = new Set();
  const motion = [];
  const timers = [];
  const applied = [];
  const events = [];
  const location = { hash };
  const nothing = () => {};
  const places = "pow-places-points";
  let frameRequested = false;
  Object.assign(map, {
    _fadeDuration: 0,
    isStyleLoaded: () => true,
    getLayer: (id) => layers.has(id),
    removeLayer: (id) => layers.delete(id),
    getSource: () => undefined,
    getZoom: () => 12,
    getCenter: () => ({ lng: 174.8, lat: -41.3 }),
    jumpTo: (camera) => motion.push(["jumpTo", camera]),
    easeTo: (camera) => motion.push(["easeTo", camera]),
    flyTo: (camera) => motion.push(["flyTo", camera]),
    triggerRepaint: () => { frameRequested = true; },
  });
  const labelFadeMs = runInNewContext(`${setup}\nLABEL_FADE_MS`, {
    map, location,
    history: { replaceState: (state, title, next) => { location.hash = next; } },
    window: {},
    document: { dispatchEvent: (event) => events.push(event.type) },
    CustomEvent: class { constructor(type) { this.type = type; } },
    setTimeout: (callback) => { timers.push(callback); },
    addPlacesLayer: () => layers.add(places),
    LAYERS: { places, overview: "pow-overview-points" },
    RC: {}, SOURCES: {},
    HOME_SHADE: {},
    OVERVIEW_ENABLED: false,
    HAS_CENSUS: false,
    lastFixWasAbroad: false,
    contributorMap: false,
    applyPlacesLayer: (layer, year) => applied.push([layer, year]),
    applyStartsCutoff: (year) => applied.push(["starts", year]),
    possibleRingsWanted: () => false,
    removeCensusLayers: nothing,
    addCensusLayers: nothing,
    addPolygonsLayer: nothing,
    addBuildingsLayer: nothing,
    addHomeShadeLayers: nothing,
    applyFilters: nothing,
    syncPlaceDotEra: nothing,
    ensureNearestLine: nothing,
    initBasemapSelect: nothing,
    updateCounts: nothing,
  });
  const idle = () => {
    frameRequested = false;
    map.emit("idle");
  };
  const nextFrame = () => {
    assert.equal(frameRequested, true, "shared view requested a subsequent frame");
    idle();
  };
  return { map, places, layers, motion, timers, applied, events, location, idle, nextFrame, labelFadeMs,
    frameRequested: () => frameRequested };
}

test("style load restores place dots without moving the camera or scheduling retries", () => {
  const t = makeMap();
  t.map.emit("style.load");
  assert.equal(t.layers.has(t.places), true);
  t.layers.clear();
  t.map.emit("style.load");
  assert.equal(t.layers.has(t.places), true, "a style replacement recovers the place dots");
  assert.deepEqual(t.motion, []);
  assert.deepEqual(t.timers, []);
});

test("first idle restores missing place dots without synthetic motion", async () => {
  const t = makeMap();
  t.map.emit("style.load");
  t.layers.clear();
  t.map.emit("load");
  t.idle();
  await Promise.resolve();
  assert.equal(t.layers.has(t.places), true);
  assert.deepEqual(t.motion, []);
  assert.deepEqual(t.timers, []);
  assert.equal(t.frameRequested(), false);
  assert.deepEqual(t.events, ["datamap:first-idle"]);
});

for (const [hash, applied, finalHash] of [
  ["#by=1920", [["starts", 1920]], "#by=1920"],
  ["#places=period%3A2018", [["period", 2018], ["starts", null]], "#"],
]) {
  test(`shared link ${hash} restores its data layer without a camera gesture`, () => {
    const t = makeMap(hash);
    t.map.emit("style.load");
    t.map.emit("load");
    t.idle();
    t.nextFrame();
    assert.deepEqual(t.applied, applied);
    assert.deepEqual(t.motion, []);
    assert.deepEqual(t.timers, []);
    assert.equal(t.location.hash, finalHash);
  });
}

test("opening at zoom six keeps its transition and replacements restore their own", () => {
  const t = makeMap();
  t.map.getZoom = () => 6;
  const openingTransition = { duration: 300, delay: 15 };
  const opening = { transition: openingTransition };
  t.map.style = { stylesheet: opening };
  t.map.emit("style.load");
  assert.equal(opening.transition, openingTransition, "the opening paint transition stays in effect");
  t.map.emit("render");
  t.idle();

  const original = { duration: 180, delay: 25 };
  const first = { transition: original };
  const replacement = {};

  t.map.style = { stylesheet: first };
  t.map.emit("style.load");
  assert.equal(first.transition.duration, 0);
  assert.equal(first.transition.delay, 0);

  t.map.style = { stylesheet: replacement };
  t.map.emit("style.load");
  assert.equal(replacement.transition.duration, 0);
  assert.equal(replacement.transition.delay, 0);

  t.map.emit("render");
  assert.equal(first.transition, original);
  assert.equal(Object.hasOwn(replacement, "transition"), false);
  assert.equal(opening.transition, openingTransition);
});

test("an opening overview restores its style transition after rendering", () => {
  const t = makeMap();
  t.map.getZoom = () => 5.99;
  const original = { duration: 300, delay: 15 };
  const sheet = { transition: original };
  t.map.style = { stylesheet: sheet };

  t.map.emit("style.load");
  assert.equal(sheet.transition.duration, 0);
  assert.equal(sheet.transition.delay, 0);
  t.map.emit("render");
  assert.equal(sheet.transition, original);
});

for (const moveDuringReplacement of [false, true]) {
  const firstMove = moveDuringReplacement ? "during replacement loading" : "after opening idle";
  test(`label fades recover with the first move ${firstMove}`, () => {
    const t = makeMap();
    t.map.style = { stylesheet: {} };
    t.map.emit("style.load");
    assert.equal(t.map._fadeDuration, 0);
    t.map.emit("render");
    assert.equal(t.map._fadeDuration, 0);
    t.idle();
    assert.equal(t.map._fadeDuration, 300);

    if (!moveDuringReplacement) {
      t.map.emit("movestart");
      assert.equal(t.map._fadeDuration, t.labelFadeMs);
    }
    t.map.style = { stylesheet: {} };
    t.map.emit("style.load");
    t.map.emit("movestart");
    assert.equal(t.map._fadeDuration, 0, "movement cannot undo fade suppression during replacement");
    t.map.emit("render");
    assert.equal(t.map._fadeDuration, 0);
    t.idle();
    assert.equal(t.map._fadeDuration, t.labelFadeMs);
  });
}
