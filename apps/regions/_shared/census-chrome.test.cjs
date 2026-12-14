// the census button follows the layer (jb 2026-10-14, option b): while the
// layer is off the panel hides and the country stays visible. The button
// turns the layer back on, the data maps pill's dot agrees, and the panel
// state survives for the layer's return. the folded panel is one bar that
// opens it, phones open folded, and the onboarding card folds an open panel
// while it shows (ui suggestions item 1, 2026-11-03). runs the real panel
// sync, onboarding fold, enable, click and place-dot code from
// region-map.js against stubs
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const runtime = fs.readFileSync(path.join(__dirname, "region-map.js"), "utf8");
const slice = (from, to) => {
  const a = runtime.indexOf(from);
  const b = runtime.indexOf(to, a);
  assert.ok(a >= 0 && b > a, `slice ${from}`);
  return runtime.slice(a, b);
};
const panelBody = slice("let censusPanelOpen = false;", "function censusActive()");
const onboardFoldBody = slice("let censusFoldedForOnboard = false;", "// unified timeline");
const enableBody = slice("function syncCensusChrome() {", "// switching geography swaps the source");
const clickBody = slice("if (censusToggle) {\n  syncCensusPanel();", "if (censusLevelSelect && HAS_CENSUS) {");
const foldBody = slice("function foldCensusForAbroad() {", "function judgeFix() {");
const dotsBody = slice("function syncPlaceDotEra() {", "function applyCensusPaint() {");
const focusBody = slice("function traditionCondition(", "function syncPlaceDotEra() {");
const settle = () => new Promise((r) => setImmediate(r));
// the credit is the compact disc on every screen (jb 2026-11-03), and an
// opened credit keeps the old width on a wide map
assert.match(runtime, /new maplibregl\.AttributionControl\(\{\s*compact: true,/, "the credit is compact on every screen");
assert.match(fs.readFileSync(path.join(__dirname, "..", "..", "shared", "map-shell.css"), "utf8"), /@media \(min-width: 641px\) and \(min-height: 481px\), \(min-width: 641px\) and \(pointer: fine\) \{\s*\.map-chrome \.maplibregl-ctrl-attrib\.maplibregl-compact-show \{\s*max-width: min\(560px, 44vw\);/, "an opened credit keeps its width on a wide map");
let checks = 0;
const focusLog = [];

function element(attrs = {}) {
  const listeners = {};
  const classes = new Set();
  return {
    hidden: false,
    textContent: "",
    attrs: { ...attrs },
    children: {},
    setAttribute(name, value) { this.attrs[name] = String(value); },
    getAttribute(name) { return name in this.attrs ? this.attrs[name] : null; },
    removeAttribute(name) { delete this.attrs[name]; },
    hasAttribute(name) { return name in this.attrs; },
    querySelector(sel) { return this.children[sel] || null; },
    addEventListener(type, fn) { (listeners[type] = listeners[type] || []).push(fn); },
    click() { (listeners.click || []).forEach((fn) => fn()); },
    focus() { focusLog.push(this); },
    classList: {
      toggle(name, on) { if (on) classes.add(name); else classes.delete(name); },
      contains(name) { return classes.has(name); }
    }
  };
}

function make({ mobile = false, loads = true } = {}) {
  const log = [];
  const toggle = element({ "aria-controls": "census-panel", "aria-expanded": "true" });
  toggle.children[".census-caret"] = Object.assign(element(), { textContent: "▴" });
  toggle.children[".census-label-short"] = Object.assign(element(), { textContent: "Census" });
  const panel = element();
  const fold = element();
  const close = element();
  const offerGo = element();
  const select = element();
  const periodOption = element();
  select.value = "all";
  select.children['option[value="period"]'] = periodOption;
  const layers = { overview: "visible", places: "visible", possible: "none" };
  const sandbox = {
    IS_MOBILE: mobile,
    HAS_CENSUS: true,
    countsUserEnabled: false,
    closeSummary() {},
    foldCredits() {},
    // the shared one-sheet rule, checked in next-steps.test.cjs
    claimPanelSide: () => [], darkPanels: () => [], activePlacePopup: null,
    timeOpacityFactorNow: () => null,
    censusFollower: null, censusConfig: { dataNoun: "Census" },
    RC: { dataNoun: "Census", datedPlaces: "x" },
    censusState: { enabled: false, level: "sa2", year: 2018, metric: "x" },
    censusToggle: toggle,
    censusPanel: panel,
    censusFold: fold,
    document: { getElementById: (id) => ({ "census-close": close, censusPoints: select, "census-points-future": element() }[id] || null) },
    loadCensusData: () => { log.push("load"); return Promise.resolve(loads ? {} : null); },
    censusActive: () => null,
    syncCensusYearSelect: () => {}, syncCensusTimeSlider: () => {},
    addCensusLayers: () => log.push("add"), applyCensusPaint: () => log.push("paint"),
    removeCensusLayers: () => log.push("remove"), syncPlaceDotEra: () => {},
    updateCensusLegend: () => {}, writeCensusHash: () => {},
    offerMode: "toggle",
    // the bottom pill's dot reads the same flag
    renderOfferToggle: () => offerGo.setAttribute("aria-pressed", sandbox.censusState.enabled ? "true" : "false"),
    // place-dot stubs
    activeDomainId: "religion",
    placesDotState: { mode: null, future: false, possible: false },
    effectivePointsMode: () => sandbox.placesDotState.mode || "all",
    placeSnapshotStale: () => false,
    syncDatedPlaces: () => {}, syncPulotuCultures: () => {},
    // the possible or former rings follow the mode they are given
    syncPossiblePlaces: (show) => { layers.possible = show ? "visible" : "none"; },
    // the key sync is in the slice; with no key element it returns at once
    keyWrap: null, countsToggle: null,
    // no tradition is shown alone, so the dot opacities are the plain ramps
    traditionFocus: null, KNOWN_RELIGIONS: ["christian", "muslim"], religionTags: null,
    LAYERS: { overview: "overview", places: "places", marks: "marks" }, DOT_MARK_MIN_ZOOM: 13,
    // no shapes at city zoom here (shapes.test.cjs checks them)
    dotShapesOn: false, dotMarkZoom: 13, SHAPE_MIN_ZOOM: 11, withShapeGap: (expr) => expr, shapedCondition: () => true,
    // the hollow ring and the neutral census dots are checked in palette.test.cjs
    hollowUnrecorded: (expr) => expr, timeState: { on: false }, unrecordedExpression: () => false, censusDotColour: () => "#f1f5f9",
    dotRingColour: () => "#0a0b0e", dotColourExpression: () => "#c8143a", dotRingWidthExpression: () => 1.1, timeLaterCondition: () => false, timeEndYear: () => null,
    map: {
      getLayer: () => true,
      setLayoutProperty: (id, key, value) => { layers[id] = value; },
      setPaintProperty: () => {}
    },
    log, toggle, panel, fold, close, offerGo, select, periodOption, layers
  };
  vm.createContext(sandbox);
  vm.runInContext(
    `${panelBody}\n${onboardFoldBody}\n${enableBody}\n${clickBody}\n${foldBody}\n` +
    `this.realSyncPlaceDotEra = (function () {\n${focusBody}\n${dotsBody}\nreturn syncPlaceDotEra;\n})();\n` +
    "this.state = () => ({ censusPanelOpen, censusLayerSettled, censusFoldedForOnboard });",
    sandbox
  );
  return sandbox;
}

const on = (t) => {
  assert.equal(t.panel.hidden, !t.state().censusPanelOpen, "the panel follows its own open state");
  assert.equal(t.fold.hidden, t.state().censusPanelOpen, "the folded bar shows exactly when the panel is folded");
  assert.equal(t.toggle.getAttribute("aria-controls"), "census-panel", "the button controls the panel");
  assert.equal(t.toggle.getAttribute("aria-expanded"), t.state().censusPanelOpen ? "true" : "false", "aria-expanded follows the panel");
  assert.equal(t.toggle.getAttribute("aria-label"), "Layers · Census data", "the layer picker names its source");
  assert.equal(t.toggle.children[".census-caret"].hidden, false, "the caret shows");
  assert.equal(t.toggle.children[".census-caret"].textContent, t.state().censusPanelOpen ? "▴" : "▾", "the caret follows the panel");
  assert.equal(t.toggle.children[".census-label-short"].textContent, "Census", "the short label is the noun");
  assert.equal(t.offerGo.getAttribute("aria-pressed"), "true", "the bottom dot reads on");
  checks += 9;
};
const off = (t) => {
  assert.equal(t.panel.hidden, true, "the panel hides while the layer is off");
  assert.equal(t.fold.hidden, false, "the country stays visible while the layer is off");
  assert.equal(t.toggle.hasAttribute("aria-expanded"), false, "no expanded state while off");
  assert.equal(t.toggle.hasAttribute("aria-controls"), false, "no controlled panel while off");
  assert.equal(t.toggle.getAttribute("aria-label"), "Layers · Show Census Data on the map", "the action names the layer");
  assert.equal(t.toggle.children[".census-caret"].hidden, true, "no fold caret while off");
  assert.equal(t.toggle.children[".census-label-short"].textContent, "Show Census", "the short label reads as the action");
  assert.equal(t.toggle.classList.contains("census-off"), true, "the off class is set");
  assert.equal(t.offerGo.getAttribute("aria-pressed"), "false", "the bottom dot reads off");
  checks += 9;
};

(async () => {
  // before the first enable the button reads as on, so loading shows no off state
  let t = make();
  assert.equal(t.panel.hidden, true, "the panel is folded before the default enable");
  assert.equal(t.fold.hidden, false, "the folded bar shows before the default enable");
  assert.equal(t.toggle.getAttribute("aria-expanded"), "false", "the button is a disclosure before the default enable");
  checks += 3;

  // default enable: desktop opens folded too (jb 2026-11-03)
  await t.setCensusEnabled(true);
  on(t);
  assert.equal(t.panel.hidden, true, "a desktop opens with the panel folded");
  checks += 1;
  // the visitor opens it from the bar; then off from the bottom pill, and
  // back on from the top button
  t.fold.click();
  on(t);
  await t.setCensusEnabled(false);
  off(t);
  assert.equal(t.state().censusPanelOpen, true, "turning off keeps the remembered open state");
  checks += 1;
  t.log.length = 0;
  t.toggle.click();
  await settle();
  assert.deepEqual(t.log, ["load", "add", "paint"], "the top button turns the layer back on");
  assert.equal(t.censusState.enabled, true, "the layer is on");
  checks += 2;
  on(t);
  // fold and unfold still work while on, and do not touch the layer
  t.toggle.click();
  assert.equal(t.state().censusPanelOpen, false, "a click while on folds the panel");
  assert.equal(t.censusState.enabled, true, "folding leaves the layer on");
  checks += 2;
  on(t);
  t.toggle.click();
  on(t);

  // a folded panel stays folded across off and on
  t.toggle.click();
  await t.setCensusEnabled(false);
  off(t);
  t.toggle.click();
  await settle();
  on(t);
  assert.equal(t.panel.hidden, true, "the folded panel returns folded");
  checks += 1;

  // a phone opens folded, and the layer going off and on keeps it folded
  t = make({ mobile: true });
  await t.setCensusEnabled(true);
  on(t);
  assert.equal(t.panel.hidden, true, "a phone opens with the panel folded");
  assert.equal(t.fold.hidden, false, "the folded bar names what is on");
  await t.setCensusEnabled(false);
  off(t);
  t.toggle.click();
  await settle();
  on(t);
  assert.equal(t.panel.hidden, true, "the phone panel returns folded");
  checks += 3;

  // the folded bar opens the panel and hands focus to the census button
  focusLog.length = 0;
  t.fold.click();
  on(t);
  assert.equal(t.panel.hidden, false, "the bar opens the panel");
  assert.equal(focusLog[0], t.toggle, "focus moves to the census button");
  // the phone x folds it back to the bar
  t.close.click();
  on(t);
  assert.equal(t.fold.hidden, false, "the x folds the panel to its bar");
  checks += 3;

  // the onboarding card folds an open desktop panel and reopens it on dismissal
  t = make();
  await t.setCensusEnabled(true);
  t.fold.click();
  t.foldCensusForOnboard();
  on(t);
  assert.equal(t.panel.hidden, true, "the card folds the panel");
  t.restoreCensusAfterOnboard();
  on(t);
  assert.equal(t.panel.hidden, false, "dismissing the card reopens the panel");
  // a gesture while the card shows wins over the card's fold
  t.foldCensusForOnboard();
  t.fold.click();
  t.toggle.click();
  t.restoreCensusAfterOnboard();
  on(t);
  assert.equal(t.panel.hidden, true, "the visitor's fold stands after the card");
  // a folded panel stays folded, and the card leaves it so
  t.foldCensusForOnboard();
  assert.equal(t.state().censusFoldedForOnboard, false, "the card did not fold a folded panel");
  t.restoreCensusAfterOnboard();
  assert.equal(t.panel.hidden, true, "the card opens nothing it did not fold");
  checks += 5;

  // on a phone the card's dismissal keeps the panel folded
  t = make({ mobile: true });
  await t.setCensusEnabled(true);
  t.fold.click();
  t.foldCensusForOnboard();
  t.restoreCensusAfterOnboard();
  on(t);
  assert.equal(t.panel.hidden, true, "a phone keeps the bar after the card");
  checks += 1;

  // a failed load leaves both pills off, and the button retries
  t = make({ loads: false });
  await t.setCensusEnabled(true);
  off(t);
  t.log.length = 0;
  t.toggle.click();
  await settle();
  assert.deepEqual(t.log, ["load"], "the button retries the load");
  checks += 1;
  off(t);

  // a foreign location fix turns the layer off without folding the panel
  t = make();
  await t.setCensusEnabled(true);
  t.fold.click();
  t.foldCensusForAbroad();
  await settle();
  off(t);
  assert.equal(t.state().censusPanelOpen, true, "the abroad fold keeps the remembered panel state");
  checks += 1;

  // the points select works in both states
  t = make();
  t.censusState.enabled = true;
  t.placesDotState.mode = "off";
  t.realSyncPlaceDotEra();
  assert.equal(t.layers.places, "none", "points off hides the dots with the census on");
  assert.equal(t.periodOption.disabled, false, "period is offered with the census on");
  t.censusState.enabled = false;
  t.realSyncPlaceDotEra();
  assert.equal(t.layers.places, "none", "points off hides the dots with the census off");
  assert.equal(t.select.value, "off", "the select keeps the chosen off mode");
  t.placesDotState.mode = "all";
  t.realSyncPlaceDotEra();
  assert.equal(t.layers.places, "visible", "points all shows the dots with the census off");
  t.placesDotState.mode = "period";
  t.realSyncPlaceDotEra();
  assert.equal(t.layers.places, "visible", "period falls back to all with the census off");
  assert.equal(t.select.value, "all", "the select shows the effective mode");
  assert.equal(t.periodOption.disabled, true, "period is unavailable with the census off");
  t.activeDomainId = "health";
  t.placesDotState.mode = "off";
  t.realSyncPlaceDotEra();
  assert.equal(t.layers.places, "visible", "another domain keeps its census-off dots");
  checks += 9;

  // the key's possible-or-former switch (jb ruling 2026-11-23): the rings
  // draw only beside today's snapshot dots. off by default; on, they follow
  // points all (and period with the census off, which shows all); points
  // off, period with the census on and any other domain drop them
  t = make();
  t.realSyncPlaceDotEra();
  assert.equal(t.layers.possible, "none", "the rings are off by default");
  t.placesDotState.possible = true;
  const cases = [
    [true, "all", "visible"], [true, "period", "none"], [true, "off", "none"],
    [false, "all", "visible"], [false, "period", "visible"], [false, "off", "none"]
  ];
  for (const [enabled, mode, rings] of cases) {
    t.censusState.enabled = enabled;
    t.placesDotState.mode = mode;
    t.realSyncPlaceDotEra();
    assert.equal(t.layers.possible, rings, `census ${enabled}, points ${mode}: rings ${rings}`);
    checks += 1;
  }
  t.placesDotState.mode = "all";
  t.placesDotState.possible = false;
  t.realSyncPlaceDotEra();
  assert.equal(t.layers.possible, "none", "the switch off drops the rings");
  t.placesDotState.possible = true;
  t.activeDomainId = "health";
  t.realSyncPlaceDotEra();
  assert.equal(t.layers.possible, "none", "another domain drops the rings with the dots");
  // the select keeps its own modes; the switch is no points mode
  assert.equal(t.select.value, "off");
  checks += 3;

  console.log(`census chrome: ${checks} checks passed`);
})().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
