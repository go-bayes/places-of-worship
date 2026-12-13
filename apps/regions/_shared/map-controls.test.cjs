// the public map's data-layer switches, the comparison's name and the pulotu
// panel away from its cultures: runs the real switch, toggle, legend and
// arming code from region-map.js against stubs
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const runtime = fs.readFileSync(path.join(__dirname, "region-map.js"), "utf8");
const slice = (from, to) => {
  const a = runtime.indexOf(from);
  const b = runtime.indexOf(to, a + from.length);
  assert.ok(a >= 0 && b > a, `slice ${from}`);
  return runtime.slice(a, b);
};
let checks = 0;

function element(attrs = {}) {
  const classes = new Set();
  const kids = {};
  return {
    hidden: false, textContent: "", innerHTML: "", attrs: { ...attrs }, kids,
    setAttribute(n, v) { this.attrs[n] = String(v); },
    getAttribute(n) { return n in this.attrs ? this.attrs[n] : null; },
    removeAttribute(n) { delete this.attrs[n]; },
    querySelector(sel) {
      if (sel in kids) return kids[sel];
      // the toggle's check is present while innerHTML names it
      if (sel === ".dm-check") return this.innerHTML.includes("dm-check") ? {} : null;
      return null;
    },
    classList: { toggle(n, on) { if (on) classes.add(n); else classes.delete(n); }, contains(n) { return classes.has(n); } }
  };
}

// 1. the census switch: the same name in both states, a check and a pressed
// state while on, and a title that says what a press does
{
  const button = element();
  button.kids[".census-switch-text"] = element();
  button.kids[".layer-check"] = element();
  const ctx = { censusConfig: { dataNoun: "Census" }, document: { getElementById: (id) => (id === "census-switch" ? button : null) }, censusLayerOff: () => false };
  vm.runInNewContext(slice("function dataSourceNoun(", "\n{\n  const button"), ctx);
  ctx.syncCensusSwitch(false);
  assert.equal(button.kids[".census-switch-text"].textContent, "Census data");
  assert.equal(button.getAttribute("aria-pressed"), "true");
  assert.equal(button.kids[".layer-check"].hidden, false);
  assert.equal(button.getAttribute("title"), "Hide census data on the map");
  ctx.syncCensusSwitch(true);
  assert.equal(button.kids[".census-switch-text"].textContent, "Census data");
  assert.equal(button.getAttribute("aria-pressed"), "false");
  assert.equal(button.kids[".layer-check"].hidden, true);
  assert.equal(button.getAttribute("title"), "Show census data on the map");
  // with pulotu's cultures on screen the switch names pulotu, and names the
  // census again once the census is the source
  ctx.pulotuState = { active: true };
  ctx.syncCensusSwitch(false);
  assert.equal(button.kids[".census-switch-text"].textContent, "Pulotu data");
  assert.equal(button.getAttribute("title"), "Hide Pulotu data on the map");
  ctx.pulotuState.active = false;
  ctx.syncCensusSwitch(false);
  assert.equal(button.kids[".census-switch-text"].textContent, "Census data");
  checks += 1;
}
// the switch's markup carries the check, not a dot
assert.match(runtime, /<button id="census-switch" class="shell-pill" type="button" aria-pressed="true"><span class="layer-check" aria-hidden="true">✓<\/span>/);
assert.doesNotMatch(runtime, /census-switch-dot|dm-dot/);
checks += 1;

// 2. the data maps pill's toggle: a check while on, none while off, one name
{
  const offerGo = element();
  const ctx = { censusConfig: { countryCode: "nz", dataNoun: "Census" }, censusState: { enabled: true }, offerGo };
  vm.runInNewContext(slice("function dataSourceNoun(", "// the census switch names the layer") + slice("function renderOfferToggle() {", "function setOffer("), ctx);
  ctx.renderOfferToggle();
  assert.match(offerGo.innerHTML, /<span class="dm-check" aria-hidden="true">✓<\/span><span>NZ Data<\/span>/);
  assert.equal(offerGo.getAttribute("aria-pressed"), "true");
  const onName = offerGo.getAttribute("aria-label");
  ctx.censusState.enabled = false;
  ctx.renderOfferToggle();
  assert.match(offerGo.innerHTML, /<span class="dm-check" aria-hidden="true" hidden>✓<\/span>/);
  assert.equal(offerGo.getAttribute("aria-pressed"), "false");
  assert.equal(offerGo.getAttribute("aria-label"), onName, "the toggle's name changes with its state");
  assert.match(onName, /^NZ Data/, "the name starts with the visible label");
  assert.equal(onName, "NZ Data: census data on the map");
  // a source switch with the state unchanged renders the new name
  ctx.pulotuState = { active: true };
  ctx.renderOfferToggle();
  assert.equal(offerGo.getAttribute("aria-label"), "NZ Data: Pulotu data on the map");
  ctx.pulotuState.active = false;
  ctx.renderOfferToggle();
  assert.equal(offerGo.getAttribute("aria-label"), onName);
  checks += 1;
}

// 3. white on the chrome's action blue clears 4.5:1
{
  const shell = fs.readFileSync(path.join(__dirname, "..", "..", "shared", "map-shell.css"), "utf8");
  const hex = shell.match(/--action:\s*(#[0-9a-f]{6})/i)[1];
  const lum = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255)
    .map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
    .reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i], 0);
  const ratio = 1.05 / (lum(hex) + 0.05);
  assert.ok(ratio >= 4.5, `white on ${hex}: ${ratio.toFixed(2)}:1`);
  const css = fs.readFileSync(path.join(__dirname, "region-map.css"), "utf8");
  assert.match(css, /#census-switch\[aria-pressed="true"\] \{\s*--pill-bg: var\(--action\);\s*--pill-border: var\(--action\);\s*color: #fff;/);
  const flat = fs.readFileSync(path.join(__dirname, "..", "..", "global", "styles", "maplibre-flat.css"), "utf8");
  assert.match(flat, /#datamaps-go\[aria-pressed="true"\] \{ background: var\(--action\); color: #fff; \}/);
  checks += 1;
}

// 4. the comparison is named for what it does
assert.match(runtime, /data-pin="pin">Compare this view with another<\/button>/);
assert.doesNotMatch(runtime, />Pin this view</);
checks += 1;

// 5. pulotu: the cultures in a view, across the antimeridian too
{
  const ctx = {};
  vm.runInNewContext(slice("function pulotuCulturesInView(", "function pulotuViewBounds("), ctx);
  const at = (id, lng, lat) => ({ properties: { culture_id: id }, geometry: { coordinates: [lng, lat] } });
  const cultures = [at("a", 167.5, -16), at("b", 168.2, -17.7), at("c", -178.1, -18)];
  const ids = (list) => list.map((f) => f.properties.culture_id);
  assert.deepEqual(ids(ctx.pulotuCulturesInView(cultures, { west: 166, south: -20, east: 170, north: -13 })), ["a", "b"]);
  assert.deepEqual(ids(ctx.pulotuCulturesInView(cultures, { west: 174, south: -42, east: 175, north: -41 })), [], "wellington holds none of them");
  assert.deepEqual(ids(ctx.pulotuCulturesInView(cultures, { west: 176, south: -20, east: 184, north: -15 })), ["c"], "a view across 180 degrees");
  assert.deepEqual(ids(ctx.pulotuCulturesInView(cultures, null)), ["a", "b", "c"]);
  checks += 1;
}
// the panel for a view without cultures: no counts, and the way on
{
  const ctx = { escText: (s) => String(s) };
  vm.runInNewContext(slice("function pulotuEmptyViewHtml(", "// what the panel last drew from"), ctx);
  const away = ctx.pulotuEmptyViewHtml({ code: "nz", name: "New Zealand" });
  assert.match(away, /No Pulotu cultures in this view/);
  // the panel names the place and offers its data map as a button, on every
  // screen, rather than pointing to a control a phone does not show
  assert.match(away, /This view is in New Zealand, which has its own data map\./);
  assert.match(away, /<button type="button" class="pulotu-empty-go">Open the New Zealand data map<span aria-hidden="true">→<\/span><\/button>/);
  assert.doesNotMatch(away, /at the bottom of the map/);
  assert.doesNotMatch(away, /pulotu-legend-count/);
  assert.doesNotMatch(ctx.pulotuEmptyViewHtml(null), /pulotu-legend-count|pulotu-empty-go/);
  checks += 1;
}
// each time point's note is one complete sentence
{
  const ctx = {};
  vm.runInNewContext(`${slice("const PULOTU_TIME_POINTS = [", "// the curated set")}; this.points = PULOTU_TIME_POINTS;`.replace("const PULOTU_TIME_POINTS", "var PULOTU_TIME_POINTS"), ctx);
  assert.equal(ctx.points.length, 3);
  for (const point of ctx.points) assert.match(point.note, /^[A-Z][^.]*\.$/, point.note);
  assert.doesNotMatch(runtime, /processes spanning the interval/);
  checks += 1;
}

// the desktop switch ends the right-anchored census row, which keeps left of
// the wordmark from 1151 px
{
  const css = fs.readFileSync(path.join(__dirname, "region-map.css"), "utf8");
  assert.match(css, /#census-switch \{\s*order: 2;/);
  assert.match(css, /@media \(min-width: 1151px\)[^{]*\{\s*#census-fold-row \{ max-width: calc\(100vw - var\(--safe-left\) - var\(--safe-right\) - var\(--wordmark-w, 440px\) - 24px\); \}/);
  checks += 1;
}

// 6. the data maps pill arms after a first press made while a tile loads:
// map.loaded() is false then, and the load event has passed
{
  const armed = [];
  const handlers = {};
  const map = { loaded: () => false, once: (type, fn) => { (handlers[type] = handlers[type] || []).push(fn); } };
  const ctx = { map, document: {}, window: { setTimeout: (fn) => fn() } };
  vm.runInNewContext(slice("let mapLoadFired = false;", "\n// country pages draw their home shade"), ctx);
  handlers.load.forEach((fn) => fn());
  handlers.load = [];
  ctx.afterLoadWhenIdle(() => armed.push("armed"));
  assert.deepEqual(armed, ["armed"]);
  checks += 1;
}

console.log(`map controls: ${checks} checks passed`);
