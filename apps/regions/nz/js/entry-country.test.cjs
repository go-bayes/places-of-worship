// entry follows the pin (jb ruling 2026-09-23): the page is where the
// contributor lands; the entry's country is derived from the pin through
// the shared resolver, a moved entry carries a warning and never a block,
// and the contributor's own work follows the user. held by the actual
// portal class in a stub dom, with the real registry and resolver
const assert = require("node:assert/strict");
const loose = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const values = new Map();
const localStorage = {
  get length() { return values.size; },
  getItem(key) { return values.has(key) ? values.get(key) : null; },
  setItem(key, value) { values.set(key, String(value)); },
  removeItem(key) { values.delete(key); },
  key(index) { return [...values.keys()][index] ?? null; },
};
const classList = () => {
  const set = new Set();
  return {
    add(name) { set.add(name); }, remove(name) { set.delete(name); },
    toggle(name, force) { const on = force === undefined ? !set.has(name) : Boolean(force); if (on) set.add(name); else set.delete(name); return on; },
    contains(name) { return set.has(name); },
  };
};
const elements = new Map();
const element = (id, extra = {}) => {
  const item = { id, value: "", hidden: true, textContent: "", innerHTML: "", attrs: {}, classList: classList(), disabled: false,
    setAttribute(name, value) { this.attrs[name] = value; }, removeAttribute(name) { delete this.attrs[name]; },
    addEventListener() {}, querySelectorAll() { return []; }, ...extra };
  elements.set(id, item);
  return item;
};
const title = { textContent: "Sweden evidence" };
const document = {
  body: { classList: classList() },
  getElementById(id) { return elements.get(id) || null; },
  createElement() { return { textContent: "", classList: classList(), remove() {}, addEventListener() {} }; },
  querySelector(selector) { return selector === ".sidebar-header h1" ? title : null; },
  querySelectorAll() { return []; },
  addEventListener() {}, removeEventListener() {},
};
// the sweden page: any ?country= code opens the portal through the registry
const window = {
  __POW_TEST_NO_BOOTSTRAP__: true,
  location: { search: "?country=se&batch=manual-se", pathname: "/apps/regions/nz/verification.html" },
  localStorage, sessionStorage: localStorage,
  setTimeout, clearTimeout,
  matchMedia: () => ({ matches: false }),
  isSecureContext: true,
};
const navigator = { geolocation: null };
const context = vm.createContext({
  window, document, localStorage, sessionStorage: localStorage, navigator,
  URLSearchParams, Map, Set, Date, Number, String, Boolean, Object, Array, Math, JSON, RegExp, Intl, console, setTimeout, clearTimeout, Promise, Error,
});
for (const file of ["../../../shared/data/country-registry.js", "../../../shared/region-resolve.js", "date-floor.js", "status-vocabulary.js", "occupancy-contract.js", "function-chain-contract.js", "task-presentation.js", "verification-map.js"]) {
  vm.runInContext(fs.readFileSync(path.join(__dirname, file), "utf8"), context, { filename: file });
}

const fresh = () => {
  const app = Object.create(window.NzVerificationMap.prototype);
  app.backendUser = { _id: "user_1" };
  app.backend = { configured: true, signedIn: true };
  app.pinMode = false;
  app.quickPhoto = null;
  app.pinCountry = null;
  app.pinMarker = null;
  app.entryPageRegions = null;
  app.entryWorldRegions = null;
  app.pageTitleText = undefined;
  title.textContent = "Sweden evidence";
  return app;
};

// 1. before any outline arrives the registry's boxes place the point:
//    stockholm stays on the page's country, wellington moves to new
//    zealand, and open ocean keeps the page's country unresolved
{
  const app = fresh();
  const home = app.entryCountryFor(59.3293, 18.0686);
  assert.equal(home.code, "SE");
  assert.equal(home.moved, false);
  assert.equal(home.method, "box");
  const away = app.entryCountryFor(-41.2865, 174.7762);
  assert.equal(away.code, "NZ");
  assert.equal(away.name, "New Zealand");
  assert.equal(away.moved, true);
  loose.deepEqual(away.config.targetYears.map(Number), [2013, 2018, 2023], "the entry takes the pin country's census years");
  const sea = app.entryCountryFor(-45, 160);
  assert.equal(sea.code, "SE");
  assert.equal(sea.resolved, false);
  assert.equal(sea.moved, false);
}

// 2. an outline manifest wins over the boxes: a point inside a neighbour's
//    box but on this country's land resolves by outline
{
  const app = fresh();
  app.entryPageRegions = [
    { code: "se", name: "Sweden", boxes: [[10, 55, 25, 70]], rings: [[[10, 55], [25, 55], [25, 70], [10, 70], [10, 55]]] },
    { code: "no", name: "Norway", boxes: [[4, 57, 31, 71]], rings: [[[4, 57], [9.9, 57], [9.9, 71], [4, 71], [4, 57]]] },
  ];
  const inside = app.entryCountryFor(60, 15);
  assert.equal(inside.code, "SE");
  assert.equal(inside.method, "outline");
  const west = app.entryCountryFor(60, 7);
  assert.equal(west.code, "NO");
  assert.equal(west.moved, true);
}

// 3. the pin's note and the header follow the pin, and clear when the
//    entry closes; a home pin shows nothing
{
  const app = fresh();
  const note = element("pinCountryNote");
  app.notePinCountry({ lat: -41.2865, lng: 174.7762 });
  assert.equal(note.hidden, false);
  assert.equal(note.textContent, "This pin is in New Zealand; this page opened for Sweden. The entry is recorded as New Zealand.");
  assert.equal(title.textContent, "Sweden evidence · entry in New Zealand");
  assert.equal(app.entryCountry().code, "NZ");
  app.notePinCountry({ lat: 59.3293, lng: 18.0686 });
  assert.equal(note.hidden, true);
  assert.equal(title.textContent, "Sweden evidence");
  app.notePinCountry({ lat: -41.2865, lng: 174.7762 });
  // the real exitPinMode drops the pin's country and restores the header
  app.map = { off() {}, removeLayer() {}, getContainer: () => ({ classList: classList() }) };
  app.dropRapidPinFromDevice = () => {};
  app.clearFormDirty = () => {};
  app.setEntryOpen = () => {};
  app.paneSnap = () => {};
  app.renderAddReviseControl = () => {};
  app.pinUncertaintyCircle = null;
  app.exitPinMode();
  assert.equal(app.pinCountry, null);
  assert.equal(app.entryCountry().code, "SE");
  assert.equal(note.hidden, true);
  assert.equal(title.textContent, "Sweden evidence");
}

// 4. an outline arriving mid-entry re-reads the open pin
{
  const app = fresh();
  element("pinCountryNote");
  app.pinMarker = { getLatLng: () => ({ lat: 60, lng: 7 }) };
  app.notePinCountry(app.pinMarker.getLatLng());
  const byBox = app.pinCountry.method;
  assert.equal(byBox, "box");
  app.entryPageRegions = [
    { code: "no", name: "Norway", boxes: [[4, 57, 31, 71]], rings: [[[4, 57], [9.9, 57], [9.9, 71], [4, 71], [4, 57]]] },
  ];
  app.refreshEntryCountry();
  assert.equal(app.pinCountry.method, "outline");
  assert.equal(app.pinCountry.code, "NO");
}

// 5. own work follows the user: the assignment batch and any country's
//    nomination or issue batch, nothing else
{
  const app = fresh();
  assert.equal(app.ownWorkBatch("manual-se"), true);
  assert.equal(app.ownWorkBatch("manual-nz"), true);
  assert.equal(app.ownWorkBatch("ra-issues-vu"), true);
  assert.equal(app.ownWorkBatch("nz-temporal-ra-workpack-001"), false);
  assert.equal(app.ownWorkBatch(""), false);
}

// 6. the date floor follows the country the server validates against (jb
//    2026-11-24: "we must make dates robust"): the entry's country for a
//    new entry, an existing task's own country otherwise. the contracts read
//    the floor on every validation, so it cannot go stale
{
  const app = fresh();
  app.selectedTask = null;
  app.occupancyPinContext = null;
  app.tasks = [{ properties: { task_id: "t-ie", country_code: "IE" } }];
  app.backendTasksById = new Map();
  app.bindDateFloor();
  const valid = value => window.PowOccupancy.isValidPartialDate(value);
  // the sweden page has no ruled floor: the default
  assert.equal(window.POW_DATE_FLOOR_YEAR, 1600);
  assert.equal(valid("1344"), false);
  // a pin in czechia: the entry is recorded there, and so is its floor
  app.pinCountry = { code: "CZ" };
  assert.equal(window.POW_DATE_FLOOR_YEAR, 1000);
  assert.equal(valid("1344"), true);
  // a quick photo's fix counts when no pin is down
  app.pinCountry = null;
  app.quickPhoto = { country: { code: "MX" } };
  assert.equal(window.POW_DATE_FLOOR_YEAR, 1500);
  assert.equal(valid("1344"), false);
  assert.equal(valid("1520"), true);
  app.quickPhoto = null;
  // an open task is validated against its own country, whatever the page
  // or a leftover pin says
  app.selectedTask = { properties: { task_id: "t-nz", country_code: "NZ" } };
  app.pinCountry = { code: "CZ" };
  assert.equal(window.POW_DATE_FLOOR_YEAR, 1600);
  assert.equal(valid("1344"), false);
  // and a task in a country with a lower floor than the page's opens it
  app.selectedTask = { properties: { task_id: "t-uk", country_code: "UK" } };
  app.pinCountry = null;
  assert.equal(window.POW_DATE_FLOOR_YEAR, 1000);
  assert.equal(valid("1344"), true);
  app.selectedTask = { properties: { task_id: "t-nz", country_code: "NZ" } };
  app.pinCountry = { code: "CZ" };
  // a pane opened for another task outranks the selection: the pane names
  // its task, here one from the task list
  app.dateFloorTaskKey = "t-ie";
  assert.equal(app.dateFloorCountryCode(), "IE");
  assert.equal(valid("1344"), true);
  // the new entry's own periods take the entry's country even with a task
  // still selected
  app.dateFloorTaskKey = "rapid-pin-periods";
  assert.equal(app.dateFloorCountryCode(), "CZ");
  app.dateFloorTaskKey = null;
  // a period's pin placed for a task keeps that task's floor: pin mode
  // releases the selection, and the pin may sit across a border
  app.selectedTask = null;
  app.occupancyPinContext = { context: { taskId: "t-ie" }, index: 0 };
  app.pinCountry = { code: "NZ" };
  assert.equal(app.dateFloorCountryCode(), "IE");
  assert.equal(window.POW_DATE_FLOOR_YEAR, 1000);
  assert.equal(valid("1344"), true);
  app.occupancyPinContext = null;
  app.pinCountry = null;
  // the history or periods pane opened after a submission: nothing is
  // selected, the pin is gone, and the task list does not hold the new
  // task yet. the pane still takes the country the entry was recorded in
  app.noteTaskCountry("t-new", "cz");
  app.dateFloorTaskKey = "t-new";
  assert.equal(app.dateFloorCountryCode(), "CZ");
  assert.equal(window.POW_DATE_FLOOR_YEAR, 1000);
  assert.equal(valid("1344"), true);
  // once the task list holds the task, its recorded country governs
  app.tasks.push({ properties: { task_id: "t-new", country_code: "MX" } });
  assert.equal(app.dateFloorCountryCode(), "MX");
  // an unknown task falls back to the entry's country, and the page once
  // everything closes
  app.dateFloorTaskKey = "t-unknown";
  assert.equal(app.dateFloorCountryCode(), "SE");
  app.dateFloorTaskKey = null;
  assert.equal(window.POW_DATE_FLOOR_YEAR, 1600);
}

// 7. the wiring block 6 relies on, read from the source: the constructor
//    binds the live floor, every form names its task when it opens and
//    before it validates, the neutral screens clear the name, and the three
//    places that create a task with the entry's country record it
{
  const source = fs.readFileSync(path.join(__dirname, "verification-map.js"), "utf8");
  const method = name => {
    const start = source.search(new RegExp(`^    (?:async )?${name}\\([^)]*\\) \\{$`, "m"));
    assert.ok(start >= 0, `${name} not found`);
    const rest = source.slice(start + 1);
    const end = rest.search(/^    (?:async )?[A-Za-z_]+\([^)]*\) \{$/m);
    return rest.slice(0, end < 0 ? undefined : end);
  };
  assert.match(method("constructor"), /this\.dateFloorTaskKey = null;[\s\S]*this\.taskCountryById = new Map\(\);[\s\S]*this\.bindDateFloor\(\);/);
  for (const name of ["renderHistoricalClaimEntry", "renderOccupancyEntry", "submitHistoricalClaim", "submitOccupancies"]) {
    assert.match(method(name), /this\.dateFloorTaskKey = context\.taskId \|\| null;/, name);
  }
  assert.match(method("bindGuidedPeriods"), /this\.dateFloorTaskKey = taskId;/);
  assert.match(method("guidedPeriodsError"), /this\.dateFloorTaskKey = taskId \|\| null;/);
  assert.match(method("rapidPeriodsPlan"), /this\.dateFloorTaskKey = periodsKey;/);
  for (const name of ["renderDetail", "renderInitialDetail", "enterPinMode", "exitPinMode"]) {
    assert.match(method(name), /this\.dateFloorTaskKey = null;/, name);
  }
  assert.equal((source.match(/this\.noteTaskCountry\(result\.task_id, entryCountry\.code\)/g) || []).length, 3);
  // and the screens that clear it do clear it
  const app = fresh();
  app.dateFloorTaskKey = "t-ie";
  element("detailPanel");
  app.setEntryOpen = () => {};
  try { app.renderInitialDetail(); } catch (error) { /* the stub dom renders no further */ }
  assert.equal(app.dateFloorTaskKey, null);
}

console.log("entry-country: ok");
