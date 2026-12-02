// the "nominate from the map pin" route, held by the actual portal class in
// a stub dom. loadPortal builds a fresh vm context per call, so each case
// starts from its own url, storage and elements. first case: the detailed
// lane leaves a saved quick-entry draft alone (brief 3.2, change 5)
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const SCRIPTS = ["status-vocabulary.js", "definition-rules.js", "occupancy-contract.js", "function-chain-contract.js", "task-presentation.js", "verification-map.js"];

// a minimal element for code that builds nodes: textContent reads through the
// children, and setting it clears them, as in a browser
const makeNode = tag => {
  const node = {
    tagName: tag, children: [], attrs: {}, listeners: {}, _text: "", hidden: false,
    appendChild(child) { this.children.push(child); return child; },
    setAttribute(name, value) { this.attrs[name] = String(value); },
    getAttribute(name) { return Object.hasOwn(this.attrs, name) ? this.attrs[name] : null; },
    addEventListener(type, handler) { this.listeners[type] = handler; },
    click() { this.listeners.click?.({ preventDefault() {} }); },
  };
  Object.defineProperty(node, "textContent", {
    get() { return this._text + this.children.map(child => child.textContent).join(""); },
    set(value) { this._text = String(value); this.children = []; },
  });
  return node;
};
const findNodes = (root, test, found = []) => {
  if (test(root)) found.push(root);
  for (const child of root.children) findNodes(child, test, found);
  return found;
};

// search: the query string of the page, e.g. "?batch=nz-test&detailed=1"
// storage: optional { key: string } entries seeded into localStorage
const loadPortal = ({ search = "", storage = {} } = {}) => {
  const values = new Map(Object.entries(storage));
  const localStorage = {
    get length() { return values.size; },
    getItem(key) { return values.has(key) ? values.get(key) : null; },
    setItem(key, value) { values.set(key, String(value)); },
    removeItem(key) { values.delete(key); },
    key(index) { return [...values.keys()][index] ?? null; },
  };
  const elements = new Map();
  const element = (id, extra = {}) => {
    const item = { id, value: "", hidden: true, textContent: "", innerHTML: "", classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } }, ...extra };
    elements.set(id, item);
    return item;
  };
  const document = {
    body: { classList: { toggle() {}, contains() { return false; } } },
    getElementById(id) { return elements.get(id) || null; },
    querySelector() { return null; },
    createElement: tag => makeNode(tag),
  };
  const window = {
    __POW_TEST_NO_BOOTSTRAP__: true,
    location: { search, pathname: "/apps/regions/nz/verification.html", hash: "" },
    localStorage,
    sessionStorage: localStorage,
    PowRapidEntry: {
      secureSubmissionId: () => "22222222-2222-4222-8222-222222222222",
      localIsoDate: () => "2026-10-15",
    },
  };
  const context = vm.createContext({
    window, document, localStorage, sessionStorage: localStorage,
    L: { latLng: (lat, lng) => ({ lat, lng }) },
    URLSearchParams, Map, Set, Date, Number, String, Boolean, Object, Array, Math, JSON, RegExp, Intl, console, setTimeout, clearTimeout,
  });
  for (const file of SCRIPTS) {
    vm.runInContext(fs.readFileSync(path.join(__dirname, file), "utf8"), context, { filename: file });
  }
  const app = Object.create(window.NzVerificationMap.prototype);
  app.backendUser = { _id: "user_1" };
  app.backend = { user: app.backendUser };
  app.guidedPeriodsByTaskId = new Map();
  return { app, window, document, elements, element, storage: localStorage, context };
};

// --- the detailed lane leaves the quick-entry draft ---------------------------
const draftKey = "powRapidDraft:NZ:rapid-pin";
const periodsKey = "powGuidedPeriods:NZ:user_1:rapid-pin-periods";
const draftSeed = JSON.stringify({
  values: { pinNameInput: "Place A" },
  pin: { latitude: -41.2865, longitude: 174.7762, zoom: 17 },
});
const periodsSeed = JSON.stringify({ segments: [{ id: "segment_1", status: "currently_used_for_worship" }] });
const seededStorage = () => ({ [draftKey]: draftSeed, [periodsKey]: periodsSeed });

{
  const { app, storage } = loadPortal({ search: "?batch=nz-test&detailed=1", storage: seededStorage() });
  // a self-check of the seed alone: the key is the one written here, and the
  // quick-entry control below shows the portal clearing it
  assert.strictEqual(storage.getItem(periodsKey), periodsSeed, "the periods seed was not stored under its key");
  app.dropRapidPinFromDevice();
  assert.strictEqual(storage.getItem(draftKey), draftSeed, "detailed lane: leaving pin mode changed the quick-entry draft");
  app.discardEntryAttempt({ confirmFirst: false });
  assert.strictEqual(storage.getItem(draftKey), draftSeed, "detailed lane: discarding changed the quick-entry draft");
  assert.strictEqual(storage.getItem(periodsKey), periodsSeed, "detailed lane: discarding changed the quick-entry period cards");
}

// control: the quick-entry lane still drops the pin and keeps the typed values
{
  const { app, storage } = loadPortal({ search: "?batch=nz-test", storage: seededStorage() });
  app.dropRapidPinFromDevice();
  const record = JSON.parse(storage.getItem(draftKey));
  assert.strictEqual(record.pin, undefined, "quick-entry lane: the pin was kept");
  assert.deepStrictEqual(record.values, { pinNameInput: "Place A" }, "quick-entry lane: the typed values were lost");
  app.discardEntryAttempt({ confirmFirst: false });
  assert.strictEqual(storage.getItem(draftKey), null, "quick-entry lane: discard left the draft");
  assert.strictEqual(storage.getItem(periodsKey), null, "quick-entry lane: discard left the period cards");
}

// --- held links: constructor, sign-in card, one place to apply, replacement ----
// constructPortal runs the real constructor with init stubbed (init needs
// leaflet and the network), so the constructor's own parse is under test
const constructPortal = options => {
  const loaded = loadPortal(options);
  loaded.window.NzVerificationMap.prototype.init = function init() {};
  loaded.app = new loaded.window.NzVerificationMap();
  return loaded;
};

// a backendPanel whose innerHTML is recorded, with the note placeholder
// registered as an element when the markup holds one, so a test can read the
// text the card set through textContent
const mountSignInCard = loaded => {
  const { app, elements, element } = loaded;
  const panel = element("backendPanel");
  let html = "";
  Object.defineProperty(panel, "innerHTML", {
    get() { return html; },
    set(value) {
      html = String(value);
      elements.delete("pendingLinkNote");
      if (html.includes('id="pendingLinkNote"')) element("pendingLinkNote");
    },
  });
  app.backendUser = null;
  app.backend = { configured: true, renderSignInButton: async () => {} };
  app.syncPortalChrome = () => {};
  app.transportDotHtml = () => "";
  return panel;
};

const nominateSearch = "?batch=nz-test&nominate=1&lat=-41.2865&lng=174.7762&email=ra%40example.org";

{
  const { app } = constructPortal({ search: nominateSearch });
  assert.strictEqual(app.pendingDeepLink?.mode, "nominate", "the constructor did not hold the nominate link");
  assert.strictEqual(app.pendingDeepLink.latitude, -41.2865);
  assert.strictEqual(app.pendingDeepLink.longitude, 174.7762);
}

{
  const loaded = constructPortal({ search: nominateSearch });
  const panel = mountSignInCard(loaded);
  loaded.app.renderBackendPanel();
  assert.strictEqual(
    loaded.elements.get("pendingLinkNote").textContent,
    "Sign in to nominate the place at the pin (-41.28650, 174.77620); it opens here after sign-in",
    "the sign-in card did not name the pin",
  );
  assert.ok(!panel.innerHTML.includes("174.77620"), "the card text went through innerHTML");
}

{
  const loaded = constructPortal({ search: "?batch=nz-test&nominate=1&lat=abc&lng=174.7762" });
  assert.strictEqual(loaded.app.pendingDeepLink?.hasCoords, false);
  mountSignInCard(loaded);
  loaded.app.renderBackendPanel();
  assert.strictEqual(
    loaded.elements.get("pendingLinkNote").textContent,
    "Sign in to nominate a missing place of worship; the link held no usable location, so you will drop the pin yourself.",
    "the sign-in card did not give the no-location text",
  );
}

// a revise link is held as before and the card still names the place
{
  const loaded = constructPortal({ search: "?batch=nz-test&revise=1&name=St%20Mary&lat=-41.2&lng=174.7" });
  assert.strictEqual(loaded.app.pendingDeepLink?.mode, "revise");
  const panel = mountSignInCard(loaded);
  loaded.app.renderBackendPanel();
  assert.ok(panel.innerHTML.includes("Sign in to revise"), "the revise card changed");
  assert.ok(!loaded.elements.has("pendingLinkNote"), "the revise card gained a nominate note");
}

// a report-issue link is not held
{
  const { app } = constructPortal({ search: "?batch=nz-test&report_issue=1&lat=-41.2&lng=174.7" });
  assert.strictEqual(app.pendingDeepLink, null, "a report-issue link was held");
}

// a kept sign-in: maybeOpenIssueDeepLink centres the map and applies nothing;
// onBackendSignedIn applies the held link once, after its repaint
for (const [label, search, mode] of [
  ["nominate", nominateSearch, "nominate"],
  ["revise", "?batch=nz-test&revise=1&name=St%20Mary&lat=-41.2&lng=174.7", "revise"],
]) {
  const { app } = constructPortal({ search });
  const calls = [];
  const views = [];
  app.map = { setView: (...args) => views.push(args), getZoom: () => 10 };
  app.applyPendingDeepLink = () => calls.push("applyPendingDeepLink");
  app.openContextIssueForm = () => calls.push("openContextIssueForm");
  app.backendUser = { _id: "user_1" };
  app.maybeOpenIssueDeepLink();
  assert.deepStrictEqual(calls, [], `${label}: maybeOpenIssueDeepLink applied the link`);
  assert.strictEqual(views.length, 1, `${label}: maybeOpenIssueDeepLink did not centre the map`);
  assert.strictEqual(app.pendingDeepLink?.mode, mode, `${label}: maybeOpenIssueDeepLink cleared the held link`);

  app.restorePortalMode = () => calls.push("restorePortalMode");
  app.renderBackendPanel = () => calls.push("renderBackendPanel");
  app.applyFilters = () => calls.push("applyFilters");
  app.selectedTask = null;
  app.renderInitialDetail = () => calls.push("renderInitialDetail");
  app.resumeRapidPinFromDevice = () => calls.push("resumeRapidPinFromDevice");
  app.onBackendSignedIn({ _id: "user_1" }, { refreshTasks: false });
  assert.strictEqual(calls.filter(call => call === "applyPendingDeepLink").length, 1, `${label}: the link was not applied exactly once`);
  assert.ok(calls.indexOf("applyPendingDeepLink") > calls.indexOf("renderInitialDetail"), `${label}: the link was applied before the repaint`);
  assert.ok(calls.indexOf("applyPendingDeepLink") > calls.indexOf("renderBackendPanel"), `${label}: the link was applied before the panel repaint`);
}

// a nominate link reaching applyPendingDeepLink is cleared and opens no revise card
{
  const { app } = constructPortal({ search: nominateSearch });
  const calls = [];
  app.applyNominateLink = () => {};
  app.openContextIssueForm = () => calls.push("openContextIssueForm");
  app.selectTaskById = () => calls.push("selectTaskById");
  app.matchContextTask = () => calls.push("matchContextTask");
  app.backendUser = { _id: "user_1" };
  app.applyPendingDeepLink();
  assert.strictEqual(app.pendingDeepLink, null, "a nominate link stayed held");
  assert.deepStrictEqual(calls, [], "a nominate link opened a revise card");
}

// replacement: a revise request replaces a held nominate link and retires its parameters
{
  const loaded = constructPortal({ search: nominateSearch });
  const { app, window: win } = loaded;
  const urls = [];
  win.history = { state: null, replaceState: (state, title, url) => urls.push(url) };
  mountSignInCard(loaded);
  app.requestSignInToRevise({
    properties: { name: "St Mary", osm_type: "node", osm_id: 7 },
    geometry: { coordinates: [174.7, -41.2] },
  });
  assert.strictEqual(app.pendingDeepLink.mode, "revise", "the revise request did not replace the nominate link");
  assert.strictEqual(urls.length, 1, "replacing the link did not call replaceState once");
  const kept = new URL(urls[0], "https://example.org");
  assert.strictEqual(kept.pathname, "/apps/regions/nz/verification.html");
  for (const name of ["nominate", "lat", "lng"]) assert.ok(!kept.searchParams.has(name), `${name} stayed in the address`);
  assert.strictEqual(kept.searchParams.get("batch"), "nz-test");
  assert.strictEqual(kept.searchParams.get("email"), "ra@example.org");
  // a reload on the retired address holds no nominate link
  const reloaded = constructPortal({ search: kept.search });
  assert.strictEqual(reloaded.app.pendingDeepLink, null, "a reload restored the replaced nominate link");
}

// a revise request over no nominate link leaves the address alone
{
  const loaded = constructPortal({ search: "?batch=nz-test" });
  const urls = [];
  loaded.window.history = { state: null, replaceState: (state, title, url) => urls.push(url) };
  mountSignInCard(loaded);
  loaded.app.requestSignInToRevise({ properties: { name: "St Mary" }, geometry: { coordinates: [174.7, -41.2] } });
  assert.deepStrictEqual(urls, [], "a revise request with no nominate link touched the address");
}



// --- the nominate branch, precedence and the notice (brief 3.2, changes 4 and 5) ---
const { mapPinPrecedence } = loadPortal().window.NzVerificationMap;
assert.strictEqual(typeof mapPinPrecedence, "function", "mapPinPrecedence is not exposed");
const pin = { latitude: -41.2865, longitude: 174.7762, zoom: 17 };
assert.strictEqual(mapPinPrecedence({ rapidLane: true, savedPin: pin }), "saved_entry");
assert.strictEqual(mapPinPrecedence({ rapidLane: false, savedPin: pin }), "apply", "the detailed lane with a pin");
assert.strictEqual(mapPinPrecedence({ rapidLane: true, savedPin: null }), "apply", "no record");
assert.strictEqual(mapPinPrecedence({ rapidLane: true, savedPin: undefined }), "apply");
assert.strictEqual(mapPinPrecedence({ rapidLane: true, savedPin: { latitude: "x", longitude: 1 } }), "apply", "a non-finite pin");
assert.strictEqual(mapPinPrecedence({ rapidLane: true, savedPin: { latitude: -41.2 } }), "apply", "a pin without a longitude");

// a portal with a signed-in contributor, the nominate notice mounted, and the
// pin methods recording their calls (calls) instead of needing leaflet
const branchPortal = ({ search = nominateSearch, storage = {}, real = [] } = {}) => {
  const loaded = constructPortal({ search, storage });
  const { app, elements, window: win } = loaded;
  const notice = makeNode("section");
  notice.hidden = true;
  elements.set("mapPinNotice", notice);
  const calls = [];
  loaded.calls = calls;
  loaded.notice = notice;
  app.backendUser = { _id: "user_1" };
  app.map = { setView: (...args) => calls.push(["setView", ...args]), getZoom: () => 10, closePopup() {} };
  if (!real.includes("placePin")) {
    app.placePin = latlng => { calls.push(["placePin", latlng]); app.pinMarker = { latlng }; };
  }
  if (!real.includes("enterPinMode")) {
    app.enterPinMode = () => { calls.push(["enterPinMode"]); app.pinMode = true; };
  }
  if (!real.includes("exitPinMode")) {
    app.exitPinMode = () => { calls.push(["exitPinMode"]); app.pinMode = false; app.pinMarker = null; app.pinConfirmed = null; };
  }
  app.resumeRapidPinFromDevice = () => { calls.push(["resume"]); return true; };
  app.renderInitialDetail = () => {};
  app.renderBackendPanel = () => {};
  app.setPastSubmissionsOpen = () => {};
  app.contextDotSource = () => "none";
  app.pointsMode = "all";
  if (!real.includes("setPortalMode")) {
    app.setPortalMode = mode => { calls.push(["setPortalMode", mode]); app.portalMode = mode; };
  }
  win.confirm = () => { throw new Error("an unexpected confirm"); };
  return loaded;
};
const noticeKind = loaded => (loaded.notice.hidden ? null : loaded.notice.getAttribute("data-kind"));
const callNames = loaded => loaded.calls.map(call => call[0]);

// no saved entry: mode, then the view, then pin mode, then the pin; unconfirmed
{
  const loaded = branchPortal();
  const { app, calls } = loaded;
  app.applyNominateLink(app.pendingDeepLink);
  assert.deepStrictEqual(callNames(loaded), ["setPortalMode", "setView", "enterPinMode", "placePin"]);
  assert.deepStrictEqual(calls[0], ["setPortalMode", "add"]);
  assert.deepStrictEqual([...calls[1][1]], [-41.2865, 174.7762]);
  assert.strictEqual(calls[1][2], 15, "the view fell below the placement zoom");
  assert.deepStrictEqual({ ...calls[3][1] }, { lat: -41.2865, lng: 174.7762 });
  assert.strictEqual(app.pinConfirmed, null, "the link confirmed the pin");
  assert.deepStrictEqual({ ...app.mapPinRequest }, { latitude: -41.2865, longitude: 174.7762, hasCoords: true, startedEntry: true });
  assert.strictEqual(noticeKind(loaded), null, "the notice showed for a started entry");
}

// a map already closer than the placement zoom keeps its zoom
{
  const loaded = branchPortal();
  loaded.app.map.getZoom = () => 18;
  loaded.app.applyNominateLink(loaded.app.pendingDeepLink);
  assert.strictEqual(loaded.calls[1][2], 18);
}

// no usable coordinates: pin mode opens with no pin
{
  const loaded = branchPortal({ search: "?batch=nz-test&nominate=1&lat=abc&lng=174.7762" });
  loaded.app.applyNominateLink(loaded.app.pendingDeepLink);
  assert.deepStrictEqual(callNames(loaded), ["setPortalMode", "enterPinMode"]);
  assert.strictEqual(loaded.app.mapPinRequest.hasCoords, false);
  assert.strictEqual(loaded.app.mapPinRequest.startedEntry, true);
}

// the nominate branch of applyPendingDeepLink calls applyNominateLink
{
  const loaded = branchPortal();
  const seen = [];
  loaded.app.applyNominateLink = link => seen.push(link);
  const held = loaded.app.pendingDeepLink;
  loaded.app.applyPendingDeepLink();
  assert.deepStrictEqual(seen, [held]);
  assert.strictEqual(loaded.app.pendingDeepLink, null);
}

// precedence from the device record, read before the mode changes
const savedStorage = () => ({ [draftKey]: draftSeed, [periodsKey]: periodsSeed });
const otherCountryStorage = () => ({ "powRapidDraft:AU:rapid-pin": draftSeed });

{
  const loaded = branchPortal({ storage: otherCountryStorage() });
  loaded.app.applyNominateLink(loaded.app.pendingDeepLink);
  assert.deepStrictEqual(callNames(loaded), ["setPortalMode", "setView", "enterPinMode", "placePin"], "another country's record held the link back");
}
{
  const loaded = branchPortal({ storage: { [draftKey]: JSON.stringify({ values: { pinNameInput: "Place A" } }) } });
  loaded.app.applyNominateLink(loaded.app.pendingDeepLink);
  assert.deepStrictEqual(callNames(loaded), ["setPortalMode", "setView", "enterPinMode", "placePin"], "typed values alone held the link back");
}
{
  const loaded = branchPortal({ search: `${nominateSearch}&detailed=1`, storage: savedStorage() });
  loaded.app.applyNominateLink(loaded.app.pendingDeepLink);
  assert.deepStrictEqual(callNames(loaded), ["setPortalMode", "setView", "enterPinMode", "placePin"], "the detailed lane honoured the quick-entry record");
  assert.strictEqual(loaded.storage.getItem(draftKey), draftSeed);
  assert.strictEqual(loaded.storage.getItem(periodsKey), periodsSeed);
}

// storage that throws reads as no saved entry, and nothing throws
{
  const loaded = branchPortal({ storage: savedStorage() });
  loaded.storage.getItem = () => { throw new Error("blocked"); };
  assert.doesNotThrow(() => loaded.app.applyNominateLink(loaded.app.pendingDeepLink));
  assert.deepStrictEqual(callNames(loaded), ["setPortalMode", "setView", "enterPinMode", "placePin"]);
}

// a saved entry resumes and the link waits in the notice (portal mode not yet add)
const waitingText = "A nomination from the map is waiting at (-41.28650, 174.77620)";
{
  const loaded = branchPortal({ storage: savedStorage(), real: ["setPortalMode"] });
  const { app, calls } = loaded;
  app.applyNominateLink(app.pendingDeepLink);
  assert.strictEqual(app.portalMode, "add");
  assert.deepStrictEqual(callNames(loaded), ["resume"], "the saved entry did not resume once through setPortalMode");
  assert.ok(!calls.some(call => call[0] === "placePin"), "the link's point was placed over a saved entry");
  assert.strictEqual(noticeKind(loaded), "waiting");
  assert.ok(loaded.notice.textContent.startsWith(waitingText), `notice text was: ${loaded.notice.textContent}`);
  assert.strictEqual(app.mapPinRequest.startedEntry, false);
  const buttons = findNodes(loaded.notice, node => node.tagName === "button").map(node => node.textContent);
  assert.deepStrictEqual(buttons, ["Nominate at the map pin", "Dismiss"]);
  assert.strictEqual(loaded.storage.getItem(draftKey), draftSeed, "the saved entry changed");
}

// ... and with the mode already add, the resume runs through resumeRapidPinFromDevice
{
  const loaded = branchPortal({ storage: savedStorage() });
  loaded.app.portalMode = "add";
  loaded.app.applyNominateLink(loaded.app.pendingDeepLink);
  assert.deepStrictEqual(callNames(loaded), ["resume"]);
  assert.strictEqual(noticeKind(loaded), "waiting");
  assert.ok(loaded.notice.textContent.startsWith(waitingText));
}

// a saved entry and a link without usable coordinates
{
  const loaded = branchPortal({ search: "?batch=nz-test&nominate=1&lat=abc&lng=1", storage: savedStorage() });
  loaded.app.portalMode = "add";
  loaded.app.applyNominateLink(loaded.app.pendingDeepLink);
  assert.strictEqual(noticeKind(loaded), "waiting");
  assert.strictEqual(loaded.notice.textContent.split("Nominate at the map pin")[0], "A nomination from the map is waiting; the link held no usable location");
}

// unsaved changes kept at the mode prompt: no pin, and the unsaved notice
{
  const loaded = branchPortal({ real: ["setPortalMode"] });
  const { app, window: win } = loaded;
  app.portalMode = "assigned";
  app.formDirty = true;
  const asked = [];
  win.confirm = message => { asked.push(message); return false; };
  app.applyNominateLink(app.pendingDeepLink);
  assert.strictEqual(asked.length, 1, "the portal's own prompt did not appear once");
  assert.strictEqual(app.portalMode, "assigned");
  assert.ok(!callNames(loaded).includes("placePin") && !callNames(loaded).includes("enterPinMode"));
  assert.strictEqual(noticeKind(loaded), "unsaved");
  assert.ok(loaded.notice.textContent.startsWith(waitingText));
  // the button runs the branch again, and the prompt asks its usual question
  win.confirm = () => true;
  findNodes(loaded.notice, node => node.tagName === "button")[0].click();
  assert.strictEqual(app.portalMode, "add");
  assert.ok(callNames(loaded).includes("placePin"), "the retry placed no pin");
  assert.strictEqual(noticeKind(loaded), null);
  assert.strictEqual(app.mapPinRequest.startedEntry, true);
}

// a saved entry behind unsaved changes elsewhere: the mode stays, so the notice says so
{
  const loaded = branchPortal({ storage: savedStorage(), real: ["setPortalMode"] });
  loaded.app.portalMode = "assigned";
  loaded.app.formDirty = true;
  loaded.window.confirm = () => false;
  loaded.app.applyNominateLink(loaded.app.pendingDeepLink);
  assert.strictEqual(loaded.app.portalMode, "assigned");
  assert.deepStrictEqual(callNames(loaded), [], "the saved entry resumed under the refused prompt");
  assert.strictEqual(noticeKind(loaded), "unsaved");
}

// a saved entry behind a dirty form: the button re-checks precedence, so the
// confirmed discard clears the entry and the pin lands at the link's point
{
  const loaded = branchPortal({ storage: savedStorage(), real: ["setPortalMode"] });
  const { app, window: win } = loaded;
  app.portalMode = "assigned";
  app.formDirty = true;
  win.confirm = () => false;
  app.applyNominateLink(app.pendingDeepLink);
  assert.strictEqual(noticeKind(loaded), "unsaved");
  assert.strictEqual(app.portalMode, "assigned");
  win.confirm = () => true;
  findNodes(loaded.notice, node => node.tagName === "button")[0].click();
  assert.strictEqual(loaded.storage.getItem(draftKey), null, "the retry left the saved record");
  assert.strictEqual(loaded.storage.getItem(periodsKey), null, "the retry left the period cards");
  assert.strictEqual(app.portalMode, "add");
  const placed = loaded.calls.filter(call => call[0] === "placePin");
  assert.strictEqual(placed.length, 1, "the retry did not place the pin");
  assert.deepStrictEqual({ ...placed[0][1] }, { lat: -41.2865, lng: 174.7762 });
  assert.strictEqual(app.mapPinRequest.startedEntry, true);
  assert.strictEqual(noticeKind(loaded), null);
}

// ... and a refused discard on that retry leaves both stores and the mode alone
{
  const loaded = branchPortal({ storage: savedStorage(), real: ["setPortalMode"] });
  const { app, window: win } = loaded;
  app.portalMode = "assigned";
  app.formDirty = true;
  win.confirm = () => false;
  app.applyNominateLink(app.pendingDeepLink);
  findNodes(loaded.notice, node => node.tagName === "button")[0].click();
  assert.strictEqual(loaded.storage.getItem(draftKey), draftSeed);
  assert.strictEqual(loaded.storage.getItem(periodsKey), periodsSeed);
  assert.strictEqual(app.portalMode, "assigned");
  assert.strictEqual(noticeKind(loaded), "unsaved");
}

// the notice button with a saved entry: only a confirmed choice discards it
{
  const loaded = branchPortal({ storage: savedStorage() });
  const { app, window: win } = loaded;
  app.portalMode = "add";
  app.applyNominateLink(app.pendingDeepLink);
  app.pinConfirmed = { latitude: -41.2865, longitude: 174.7762 };
  const press = () => findNodes(loaded.notice, node => node.tagName === "button")[0].click();
  let asked = 0;
  win.confirm = () => { asked += 1; return false; };
  press();
  assert.strictEqual(asked, 1, "the discard did not ask first");
  assert.strictEqual(loaded.storage.getItem(draftKey), draftSeed, "a refused discard changed the record");
  assert.strictEqual(loaded.storage.getItem(periodsKey), periodsSeed, "a refused discard changed the period cards");
  assert.ok(!callNames(loaded).includes("placePin"), "a refused discard placed the pin");
  assert.strictEqual(noticeKind(loaded), "waiting");

  win.confirm = () => { asked += 1; return true; };
  press();
  assert.strictEqual(loaded.storage.getItem(draftKey), null, "the confirmed discard left the record");
  assert.strictEqual(loaded.storage.getItem(periodsKey), null, "the confirmed discard left the period cards");
  const placed = loaded.calls.filter(call => call[0] === "placePin");
  assert.strictEqual(placed.length, 1, "the branch did not run again");
  assert.deepStrictEqual({ ...placed[0][1] }, { lat: -41.2865, lng: 174.7762 });
  assert.strictEqual(noticeKind(loaded), null);
  assert.strictEqual(app.mapPinRequest.startedEntry, true);
}

// outside assignment mode the link is not applied; the notice names the standard portal
{
  const loaded = branchPortal({ search: "?full=1&country=nz&nominate=1&lat=-41.2865&lng=174.7762&email=ra%40example.org" });
  loaded.app.applyNominateLink(loaded.app.pendingDeepLink);
  assert.deepStrictEqual(loaded.calls, [], "a nominate link was applied outside assignment mode");
  assert.strictEqual(noticeKind(loaded), "standard_portal");
  assert.strictEqual(loaded.notice.textContent, "Nominations from the map open in the standard portal");
  const [anchor] = findNodes(loaded.notice, node => node.tagName === "a");
  const href = new URL(anchor.getAttribute("href"), "https://example.org");
  assert.strictEqual(href.pathname, "/apps/regions/nz/verification.html");
  assert.ok(!href.searchParams.has("full") && !href.searchParams.has("batch"));
  assert.strictEqual(href.searchParams.get("nominate"), "1");
  assert.strictEqual(href.searchParams.get("lat"), "-41.2865");
  assert.strictEqual(href.searchParams.get("lng"), "174.7762");
  assert.strictEqual(href.searchParams.get("country"), "nz");
}

// a second sign-in callback with no held link leaves the entry alone
{
  const loaded = branchPortal();
  const { app } = loaded;
  app.restorePortalMode = () => {};
  app.applyFilters = () => {};
  app.selectedTask = null;
  app.onBackendSignedIn({ _id: "user_1" }, { refreshTasks: false });
  const marker = app.pinMarker;
  const request = app.mapPinRequest;
  assert.ok(marker && request, "the first sign-in callback did not apply the link");
  const before = loaded.calls.length;
  app.onBackendSignedIn({ _id: "user_1" }, { refreshTasks: false });
  assert.strictEqual(app.pinMarker, marker);
  assert.strictEqual(app.mapPinRequest, request);
  assert.strictEqual(loaded.calls.slice(before).filter(call => call[0] === "placePin").length, 0);
}

// signing out hides the notice, forgets the request, retires the link's
// parameters and leaves the device record
{
  const loaded = branchPortal({ storage: savedStorage() });
  const { app } = loaded;
  const urls = [];
  loaded.window.history = { state: null, replaceState: (state, title, url) => urls.push(url) };
  app.portalMode = "add";
  app.applyNominateLink(app.pendingDeepLink);
  assert.strictEqual(noticeKind(loaded), "waiting");
  app.backend = { signOut() {}, configured: true };
  app.applyFilters = () => {};
  app.signOutBackend();
  assert.strictEqual(loaded.notice.hidden, true);
  assert.strictEqual(app.mapPinRequest, null);
  assert.strictEqual(urls.length, 1, "sign-out did not retire the waiting link");
  assert.ok(!new URL(urls[0], "https://example.org").searchParams.has("nominate"), "sign-out left nominate in the address");
  // existing sign-out policy for a shared computer: period cards leave with
  // the session. the rapid-pin record is untouched unless pin mode was open
  // (exitPinMode), which it was not here
  assert.strictEqual(loaded.storage.getItem(periodsKey), null, "sign-out kept the period cards");
  assert.strictEqual(loaded.storage.getItem(draftKey), draftSeed, "sign-out changed the saved entry");
}

// --- a link is applied once (brief 3.2, change 6) -----------------------------
// the real confirmPinLocation and exitPinMode run over a stub map. replaceState
// is spied: a retired link is one call that drops nominate, lat and lng and
// keeps every other parameter
// realPlacement runs the real enterPinMode, armed click handler, placePin and
// setPendingPin over a minimal leaflet stub instead of stubbing them
// realReconcile keeps the real reconcileRapidPeriodsPlace and rapidPinPlaceKey
// under realPlacement, so a test sees what entering writes to the period store
const retiringPortal = ({ realPlacement = false, realReconcile = false, ...options } = {}) => {
  const real = [...(options.real || []), "exitPinMode", ...(realPlacement ? ["enterPinMode", "placePin"] : [])];
  const loaded = branchPortal({ ...options, real });
  const { app, window: win } = loaded;
  const urls = [];
  win.history = { state: null, replaceState: (state, title, url) => urls.push(url) };
  loaded.urls = urls;
  loaded.document.body.classList.remove = () => {};
  const layer = { dragging: { disable() {} }, getLatLng: () => ({ lat: -41.2865, lng: 174.7762 }) };
  app.map = {
    setView: (...args) => loaded.calls.push(["setView", ...args]),
    getZoom: () => 18,
    getBounds: () => ({ contains: () => true }),
    closePopup() {},
    off() {},
    removeLayer() {},
    getContainer: () => ({ classList: { add() {}, remove() {} } }),
  };
  // a pin placed the way the armed click handler places it: placePin for the
  // first placement, setPendingPin for a later move
  loaded.clickMap = latlng => {
    if (app.pinMarker) app.setPendingPin(latlng.lat, latlng.lng, { zoom: 18 });
    else app.placePin(latlng);
  };
  if (!realPlacement) {
    app.placePin = latlng => { loaded.calls.push(["placePin", latlng]); app.pinMarker = layer; };
    app.setPendingPin = (lat, lng) => loaded.calls.push(["setPendingPin", lat, lng]);
  } else {
    const handlers = {};
    const point = (lat, lng) => ({ lat, lng, equals: other => other.lat === lat && other.lng === lng });
    loaded.context.L.latLng = (lat, lng) => (typeof lat === "object" ? point(lat.lat, lat.lng) : point(lat, lng));
    loaded.context.L.divIcon = options => options;
    loaded.context.L.marker = latlng => {
      let position = point(latlng.lat, latlng.lng);
      const marker = {
        dragging: { disable() {} },
        on() {},
        addTo() { return marker; },
        getLatLng: () => position,
        setLatLng: next => { position = next; loaded.calls.push(["setLatLng", next.lat, next.lng]); },
      };
      return marker;
    };
    Object.assign(app.map, {
      on: (name, handler) => { handlers[name] = handler; },
      panTo() {},
    });
    app.basemap = "streets";
    loaded.document.addEventListener = () => {};
    loaded.document.removeEventListener = () => {};
    loaded.document.body.classList.add = () => {};
    // collaborators outside the placement itself
    app.loadEntryCountryOutlines = () => {};
    if (!realReconcile) {
      app.reconcileRapidPeriodsPlace = () => {};
      app.rapidPinPlaceKey = () => "";
    }
    app.mountPinCards = () => {};
    app.liftBasemapForPin = () => {};
    app.tileDotAt = () => null;
    app.updatePinConfirmCard = () => {};
    // the armed click handler enterPinMode bound to the map
    loaded.clickMap = latlng => handlers.click({ latlng, containerPoint: { x: 0, y: 0 } });
  }
  app.pinLocationMode = () => "exact";
  app.pinLocationRadius = () => undefined;
  app.notePinCountry = () => {};
  app.keepRapidPinOnDevice = () => {};
  app.nearbyTaskRows = () => [];
  app.showPinForm = () => loaded.calls.push(["showPinForm"]);
  app.paneSnap = () => {};
  app.renderEntryCountryNote = () => {};
  app.renderAddReviseControl = () => {};
  app.setEntryOpen = () => {};
  return loaded;
};
const assertRetired = (loaded, label) => {
  assert.strictEqual(loaded.urls.length, 1, `${label}: the link was not retired by one replaceState call`);
  const kept = new URL(loaded.urls[0], "https://example.org");
  for (const name of ["nominate", "lat", "lng"]) assert.ok(!kept.searchParams.has(name), `${label}: ${name} stayed in the address`);
  assert.strictEqual(kept.searchParams.get("batch"), "nz-test", `${label}: batch was lost`);
  assert.strictEqual(kept.searchParams.get("email"), "ra@example.org", `${label}: email was lost`);
  assert.strictEqual(loaded.app.mapPinRequest, null, `${label}: the request was kept`);
  assert.strictEqual(noticeKind(loaded), null, `${label}: the notice stayed`);
};

// confirming the pin of a link-started entry
{
  const loaded = retiringPortal();
  const { app } = loaded;
  app.applyNominateLink(app.pendingDeepLink);
  assert.strictEqual(app.mapPinRequest.startedEntry, true);
  assert.deepStrictEqual(loaded.urls, [], "the link was retired before the pin was confirmed");
  app.confirmPinLocation();
  assert.ok(app.pinConfirmed, "the pin was not confirmed");
  assertRetired(loaded, "confirm");
  // a reload before confirmation holds the link again
  const reloaded = constructPortal({ search: nominateSearch });
  assert.strictEqual(reloaded.app.pendingDeepLink?.mode, "nominate", "a reload before confirmation lost the link");
}

// a link without usable coordinates opens pin mode with no pin. the RA places
// a pin by hand through the real armed click handler (placePin for the first
// click, setPendingPin for the second), then confirms it with the real
// confirmPinLocation; the link is retired once, at confirmation
{
  const loaded = retiringPortal({ realPlacement: true, search: "?batch=nz-test&nominate=1&lat=abc&lng=174.7762&email=ra%40example.org" });
  const { app } = loaded;
  app.applyNominateLink(app.pendingDeepLink);
  assert.strictEqual(app.mapPinRequest.hasCoords, false);
  assert.strictEqual(app.mapPinRequest.startedEntry, true);
  assert.strictEqual(app.pinMode, true, "the real enterPinMode did not open pin mode");
  assert.strictEqual(app.pinMarker, null, "a link without coordinates placed a pin");
  loaded.clickMap({ lat: -41.2865, lng: 174.7762 });
  assert.ok(app.pinMarker, "the first click did not place the pin");
  assert.deepStrictEqual({ lat: app.pinMarker.getLatLng().lat, lng: app.pinMarker.getLatLng().lng }, { lat: -41.2865, lng: 174.7762 });
  loaded.clickMap({ lat: -41.287, lng: 174.777 });
  assert.deepStrictEqual(loaded.calls.filter(call => call[0] === "setLatLng"), [["setLatLng", -41.287, 174.777]], "the second click did not move the pin through setPendingPin");
  assert.deepStrictEqual(loaded.urls, [], "placing and moving the pin retired the link");
  assert.ok(app.mapPinRequest, "placing the pin cleared the request");
  app.confirmPinLocation();
  assert.ok(app.pinConfirmed, "the pin was not confirmed");
  assert.strictEqual(app.pinConfirmed.latitude, -41.287, "the confirmed pin is not the moved one");
  assertRetired(loaded, "hand-placed pin");
}

// leaving pin mode in the entry the request started
{
  const loaded = retiringPortal();
  const { app } = loaded;
  app.applyNominateLink(app.pendingDeepLink);
  app.exitPinMode();
  assert.strictEqual(app.pinMode, false);
  assertRetired(loaded, "exitPinMode");
}

// dismissing the notice always retires the link
for (const [label, options, setup] of [
  ["dismiss, waiting", { storage: savedStorage() }, ({ app }) => { app.portalMode = "add"; }],
  ["dismiss, unsaved", { real: ["setPortalMode"] }, ({ app, window: win }) => { app.portalMode = "assigned"; app.formDirty = true; win.confirm = () => false; }],
]) {
  const loaded = retiringPortal(options);
  const { app } = loaded;
  setup(loaded);
  app.applyNominateLink(app.pendingDeepLink);
  assert.ok(["waiting", "unsaved"].includes(noticeKind(loaded)), `${label}: the notice did not show`);
  assert.strictEqual(app.mapPinRequest.startedEntry, false);
  assert.deepStrictEqual(loaded.urls, []);
  findNodes(loaded.notice, node => node.tagName === "button")[1].click();
  assertRetired(loaded, label);
}

// confirming or leaving a resumed older entry leaves the waiting request alone
{
  const loaded = retiringPortal({ storage: savedStorage() });
  const { app } = loaded;
  app.portalMode = "add";
  app.applyNominateLink(app.pendingDeepLink);
  assert.strictEqual(noticeKind(loaded), "waiting");
  const request = app.mapPinRequest;
  // the resumed entry has its own pin in pin mode
  app.pinMode = true;
  app.pinMarker = { dragging: { disable() {} }, getLatLng: () => ({ lat: -41.2865, lng: 174.7762 }) };
  app.confirmPinLocation();
  assert.ok(app.pinConfirmed, "the resumed pin was not confirmed");
  assert.deepStrictEqual(loaded.urls, [], "confirming a resumed entry retired the link");
  assert.strictEqual(app.mapPinRequest, request, "confirming a resumed entry cleared the request");
  assert.strictEqual(noticeKind(loaded), "waiting", "confirming a resumed entry hid the notice");
  app.exitPinMode();
  assert.deepStrictEqual(loaded.urls, [], "leaving a resumed entry retired the link");
  assert.strictEqual(app.mapPinRequest, request, "leaving a resumed entry cleared the request");
  assert.strictEqual(noticeKind(loaded), "waiting", "leaving a resumed entry hid the notice");
}

// a reload after retiring holds no link; a reload before it holds the link again
{
  const loaded = retiringPortal();
  loaded.app.applyNominateLink(loaded.app.pendingDeepLink);
  loaded.app.confirmPinLocation();
  const reloaded = constructPortal({ search: new URL(loaded.urls[0], "https://example.org").search });
  assert.strictEqual(reloaded.app.pendingDeepLink, null, "a reload restored the retired link");
}

// --- the notice button over an entry the request did not start ---------------
// the saved entry takes precedence and the link waits; the RA leaves that
// entry and opens another, placing an unconfirmed pin at (-42, 173). the
// button discards that entry (asking first when something would be lost)
// and only then opens the link's entry, with its pin at the link's point
const otherEntryPortal = () => {
  const loaded = retiringPortal({ realPlacement: true, storage: savedStorage() });
  const { app } = loaded;
  app.portalMode = "add";
  app.applyNominateLink(app.pendingDeepLink);
  assert.strictEqual(noticeKind(loaded), "waiting");
  // the saved entry is gone; the RA opens another and drops a pin by hand
  loaded.storage.removeItem(draftKey);
  app.enterPinMode();
  loaded.clickMap({ lat: -42, lng: 173 });
  assert.deepStrictEqual({ ...app.pinMarker.getLatLng() }.lat, -42);
  loaded.press = () => findNodes(loaded.notice, node => node.tagName === "button")[0].click();
  loaded.pinAt = () => ({ lat: app.pinMarker?.getLatLng().lat, lng: app.pinMarker?.getLatLng().lng });
  return loaded;
};

// an unconfirmed pin with nothing typed: nothing to lose, so no prompt
{
  const loaded = otherEntryPortal();
  const { app } = loaded;
  loaded.press();
  assert.strictEqual(app.pinMode, true, "the link's entry did not open");
  assert.deepStrictEqual(loaded.pinAt(), { lat: -41.2865, lng: 174.7762 }, "the pin is not at the link's point");
  assert.strictEqual(app.pinConfirmed, null, "the link's pin was confirmed");
  assert.strictEqual(app.mapPinRequest?.startedEntry, true, "the request did not start the entry");
  assert.strictEqual(noticeKind(loaded), null, "the notice stayed over the started entry");
  assert.deepStrictEqual(loaded.urls, [], "the link was retired before its pin was confirmed");
}

// the other entry holds typed text: a refused prompt leaves it and the notice
{
  const loaded = otherEntryPortal();
  const { app, window: win } = loaded;
  app.formDirty = true;
  const marker = app.pinMarker;
  let asked = 0;
  win.confirm = () => { asked += 1; return false; };
  loaded.press();
  assert.strictEqual(asked, 1, "the discard did not ask first");
  assert.strictEqual(app.pinMode, true, "a refused discard closed the other entry");
  assert.strictEqual(app.pinMarker, marker, "a refused discard replaced the other entry's pin");
  assert.deepStrictEqual(loaded.pinAt(), { lat: -42, lng: 173 }, "a refused discard moved the other entry's pin");
  assert.strictEqual(app.formDirty, true, "a refused discard cleared the typed text");
  assert.strictEqual(noticeKind(loaded), "waiting", "a refused discard hid the notice");
  assert.strictEqual(app.mapPinRequest?.startedEntry, false, "a refused discard marked the request started");
  // confirmed, the other entry goes and the link's entry opens at its point
  win.confirm = () => { asked += 1; return true; };
  loaded.press();
  assert.strictEqual(asked, 2);
  assert.deepStrictEqual(loaded.pinAt(), { lat: -41.2865, lng: 174.7762 }, "the confirmed discard did not place the link's pin");
  assert.strictEqual(app.pinConfirmed, null);
  assert.strictEqual(app.mapPinRequest?.startedEntry, true);
  assert.strictEqual(noticeKind(loaded), null);
}

// --- the detailed lane leaves quick-entry periods untouched (brief 3.2, change 5)
// the real enterPinMode, placePin, confirmPinLocation, exitPinMode and
// discardEntryAttempt run with reconciliation unstubbed over a populated
// quick-entry record and period cards whose placeKey differs from the entry's
const keyedPeriodsSeed = JSON.stringify({
  placeKey: "revise:-41.20000,174.70000",
  segments: [{ id: "segment_1", status: "currently_used_for_worship" }],
});
const keyedStorage = () => ({ [draftKey]: draftSeed, [periodsKey]: keyedPeriodsSeed });
{
  const loaded = retiringPortal({ realPlacement: true, realReconcile: true, search: `${nominateSearch}&detailed=1`, storage: keyedStorage() });
  const { app, storage } = loaded;
  const unchanged = label => {
    assert.strictEqual(storage.getItem(draftKey), draftSeed, `detailed lane: ${label} changed the quick-entry record`);
    assert.strictEqual(storage.getItem(periodsKey), keyedPeriodsSeed, `detailed lane: ${label} changed the quick-entry period cards`);
  };
  app.applyNominateLink(app.pendingDeepLink);
  assert.ok(app.pinMarker, "the detailed lane placed no pin");
  unchanged("entering and placing");
  app.confirmPinLocation();
  assert.ok(app.pinConfirmed, "the detailed lane did not confirm the pin");
  unchanged("confirming");
  app.exitPinMode();
  unchanged("cancelling");
  app.enterPinMode();
  loaded.clickMap({ lat: -41.2865, lng: 174.7762 });
  unchanged("entering again");
  app.discardEntryAttempt({ confirmFirst: false });
  unchanged("discarding");
}

// control: in the quick-entry lane entering still reconciles the cards' place
{
  const loaded = retiringPortal({ realPlacement: true, realReconcile: true, storage: { [periodsKey]: keyedPeriodsSeed } });
  const { app, storage } = loaded;
  app.applyNominateLink(app.pendingDeepLink);
  const held = JSON.parse(storage.getItem(periodsKey));
  assert.strictEqual(held.placeKey, "new-place", "quick-entry lane: entering did not reconcile the cards' place");
  assert.ok(!(held.segments || []).some(segment => segment.id === "segment_1"), "quick-entry lane: another place's cards were kept");
}


// --- expired sessions, sign-out, unsaved changes and the saved entry's view ---

// signing out before confirming the pin of a link-started entry retires the
// link: sign-out releases the request before exitPinMode, which would
// otherwise no longer see it and leave nominate, lat and lng in the address
{
  const loaded = retiringPortal();
  const { app } = loaded;
  app.applyNominateLink(app.pendingDeepLink);
  assert.strictEqual(app.mapPinRequest.startedEntry, true);
  app.backend = { signOut() {}, configured: true };
  app.applyFilters = () => {};
  app.signOutBackend();
  assert.strictEqual(app.pinMode, false, "sign-out left pin mode open");
  assertRetired(loaded, "sign-out before confirmation");
  const reloaded = constructPortal({ search: new URL(loaded.urls[0], "https://example.org").search });
  assert.strictEqual(reloaded.app.pendingDeepLink, null, "a reload after sign-out restored the link");
}

// an expired session with a request waiting: the sign-in card takes the
// request back as a held link, the notice hides, and nothing on it can act
// while signed out; the next sign-in applies the link again
{
  const loaded = branchPortal({ storage: savedStorage() });
  const { app } = loaded;
  app.portalMode = "add";
  app.applyNominateLink(app.pendingDeepLink);
  assert.strictEqual(noticeKind(loaded), "waiting");
  const waitingButton = findNodes(loaded.notice, node => node.tagName === "button")[0];
  // the expiry path: backendUser cleared, then the panel repainted
  delete app.renderBackendPanel;
  mountSignInCard(loaded);
  app.renderBackendPanel();
  assert.strictEqual(noticeKind(loaded), null, "the notice stayed after the session expired");
  assert.strictEqual(app.mapPinRequest, null, "the request stayed outside sign-in");
  assert.strictEqual(app.pendingDeepLink?.mode, "nominate", "the request was not held for sign-in");
  assert.strictEqual(
    loaded.elements.get("pendingLinkNote").textContent,
    "Sign in to nominate the place at the pin (-41.28650, 174.77620); it opens here after sign-in",
    "the sign-in card did not name the held point",
  );
  // a stale press on the old button (confirm throws if asked) does nothing
  const before = loaded.calls.length;
  waitingButton.click();
  assert.strictEqual(loaded.calls.length, before, "the stale button acted while signed out");
  assert.strictEqual(loaded.storage.getItem(draftKey), draftSeed, "the device record changed while signed out");
  // and a request present while signed out is held, never applied
  app.mapPinRequest = { latitude: -41.2865, longitude: 174.7762, hasCoords: true, startedEntry: false };
  app.pendingDeepLink = null;
  app.nominateAtMapPin();
  assert.strictEqual(loaded.calls.length, before, "nominateAtMapPin acted while signed out");
  assert.strictEqual(app.pendingDeepLink?.mode, "nominate");
  assert.strictEqual(loaded.storage.getItem(draftKey), draftSeed);
  // signing in again applies the held link: the saved entry still comes first
  app.backendUser = { _id: "user_1" };
  app.applyPendingDeepLink();
  assert.strictEqual(noticeKind(loaded), "waiting", "the held link did not wait again after sign-in");
}

// already in add with unsaved changes: the link asks before it replaces them
{
  const loaded = branchPortal({ real: ["setPortalMode"] });
  const { app, window: win } = loaded;
  app.portalMode = "add";
  app.formDirty = true;
  app.formDirtyTaskId = "task_7";
  const asked = [];
  win.confirm = message => { asked.push(message); return false; };
  app.applyNominateLink(app.pendingDeepLink);
  assert.deepStrictEqual(asked, ["You have unsaved entries. Discard them and nominate at the map pin?"]);
  assert.strictEqual(noticeKind(loaded), "unsaved", "refusing the prompt did not leave the link waiting");
  assert.deepStrictEqual(callNames(loaded), [], "refusing the prompt still opened the link's entry");
  assert.strictEqual(app.formDirty, true, "refusing the prompt cleared the unsaved changes");
  // the notice's button asks again; accepted, the link's entry opens
  win.confirm = message => { asked.push(message); return true; };
  findNodes(loaded.notice, node => node.tagName === "button")[0].click();
  assert.strictEqual(asked.length, 2, "the notice button did not ask about unsaved changes");
  assert.deepStrictEqual(callNames(loaded), ["setView", "enterPinMode", "placePin"]);
  assert.strictEqual(app.formDirty, false);
  assert.strictEqual(app.mapPinRequest.startedEntry, true);
  assert.strictEqual(noticeKind(loaded), null);
}

// a saved entry keeps the map on its own pin: whether the resume runs now or
// ran before (a kept sign-in) the map is set on the saved pin, not the link
for (const [label, resumedBefore] of [["resumed now", false], ["resumed before", true]]) {
  const loaded = branchPortal({ storage: savedStorage() });
  const { app } = loaded;
  const savedPoint = { lat: -45.8788, lng: 170.5028 };
  const savedMarker = { getLatLng: () => savedPoint };
  app.portalMode = "add";
  if (resumedBefore) {
    app.pinMode = true;
    app.pinMarker = savedMarker;
  }
  app.resumeRapidPinFromDevice = () => {
    loaded.calls.push(["resume"]);
    if (app.pinMode) return false;
    app.pinMode = true;
    app.pinMarker = savedMarker;
    return true;
  };
  app.applyNominateLink(app.pendingDeepLink);
  assert.deepStrictEqual(callNames(loaded), ["resume", "setView"], `${label}: unexpected calls`);
  assert.strictEqual(loaded.calls[1][1], savedPoint, `${label}: the map was not set on the saved pin`);
  assert.strictEqual(noticeKind(loaded), "waiting");
}

// --- open entries, refresh expiry, submissions in flight, held-link sign-out --

// another entry already open when the link is applied (a pin placed while a
// kept sign-in loaded): the link waits, and that entry and its pin stay
{
  const loaded = branchPortal();
  const { app } = loaded;
  app.portalMode = "add";
  app.pinMode = true;
  const otherPin = { latlng: { lat: -42, lng: 173 } };
  app.pinMarker = otherPin;
  app.applyNominateLink(app.pendingDeepLink);
  assert.deepStrictEqual(callNames(loaded), [], "the link acted over an open entry");
  assert.strictEqual(app.pinMarker, otherPin, "the open entry's pin changed");
  assert.strictEqual(app.mapPinRequest.startedEntry, false, "the request was marked as started over another entry");
  assert.strictEqual(noticeKind(loaded), "waiting");
}

// the client signed out on an expired token while the portal's cached user
// stands: the notice's button holds the request for sign-in and does nothing
{
  const loaded = branchPortal({ storage: savedStorage() });
  const { app } = loaded;
  app.portalMode = "add";
  app.applyNominateLink(app.pendingDeepLink);
  assert.strictEqual(noticeKind(loaded), "waiting");
  app.backend = { signedIn: false, configured: true };
  const before = loaded.calls.length;
  findNodes(loaded.notice, node => node.tagName === "button")[0].click();
  assert.strictEqual(loaded.calls.length, before, "the button acted with the client signed out");
  assert.strictEqual(noticeKind(loaded), null);
  assert.strictEqual(app.pendingDeepLink?.mode, "nominate");
  assert.strictEqual(loaded.storage.getItem(draftKey), draftSeed, "the device record changed");
}

// an expired session reported by a task refresh clears the cached user, so the
// sign-in card takes the waiting request back
{
  const loaded = branchPortal({ storage: savedStorage() });
  const { app } = loaded;
  app.portalMode = "add";
  app.applyNominateLink(app.pendingDeepLink);
  delete app.renderBackendPanel;
  const user = app.backendUser;
  mountSignInCard(loaded);
  app.backendUser = user;
  const error = new Error("Session expired. Sign in again.");
  error.authExpired = true;
  app.reportRefreshError(error);
  assert.strictEqual(app.backendUser, null, "the refresh path kept the cached user");
  assert.strictEqual(noticeKind(loaded), null, "the notice stayed after the refresh expired the session");
  assert.strictEqual(app.pendingDeepLink?.mode, "nominate");
}

// a submission in flight: the notice's button waits for it
{
  const loaded = branchPortal({ storage: savedStorage() });
  const { app } = loaded;
  app.portalMode = "add";
  app.applyNominateLink(app.pendingDeepLink);
  app.entrySubmitsInFlight = 1;
  const before = loaded.calls.length;
  findNodes(loaded.notice, node => node.tagName === "button")[0].click();
  assert.strictEqual(loaded.calls.length, before, "the button acted during a submission");
  assert.strictEqual(noticeKind(loaded), "waiting");
  assert.strictEqual(loaded.storage.getItem(draftKey), draftSeed);
}

// a sign-out while the link is still held for sign-in retires it
{
  const loaded = branchPortal();
  const { app } = loaded;
  const urls = [];
  loaded.window.history = { state: null, replaceState: (state, title, url) => urls.push(url) };
  assert.strictEqual(app.pendingDeepLink?.mode, "nominate");
  app.backend = { signOut() {}, configured: true };
  app.applyFilters = () => {};
  app.signOutBackend();
  assert.strictEqual(app.pendingDeepLink, null, "sign-out kept the held link");
  assert.strictEqual(urls.length, 1, "sign-out did not retire the held link");
  assert.ok(!new URL(urls[0], "https://example.org").searchParams.has("lat"), "sign-out left lat in the address");
}

// --- kept evidence, quick photo, a stale client sign-in and the start-up view --

// evidence kept on the device without a pin (back to map) is asked about
// before the notice's button discards another open entry
{
  const keptOnly = JSON.stringify({ values: { pinNameInput: "Place A" } });
  const loaded = branchPortal({ storage: { [draftKey]: keptOnly } });
  const { app, window: win } = loaded;
  app.portalMode = "add";
  app.pinMode = true;
  app.pinMarker = { latlng: { lat: -42, lng: 173 } };
  app.applyNominateLink(app.pendingDeepLink);
  assert.strictEqual(noticeKind(loaded), "waiting");
  const asked = [];
  win.confirm = message => { asked.push(message); return false; };
  const button = () => findNodes(loaded.notice, node => node.tagName === "button")[0];
  button().click();
  assert.strictEqual(asked.length, 1, "kept evidence was discarded without a prompt");
  assert.strictEqual(loaded.storage.getItem(draftKey), keptOnly, "refusing the prompt lost the kept evidence");
  assert.strictEqual(app.pinMode, true, "refusing the prompt closed the open entry");
  win.confirm = message => { asked.push(message); return true; };
  button().click();
  assert.strictEqual(asked.length, 2);
  assert.strictEqual(loaded.storage.getItem(draftKey), null, "accepting the prompt kept the evidence");
  assert.deepStrictEqual(callNames(loaded).slice(-3), ["setView", "enterPinMode", "placePin"], "the linked entry did not open");
  assert.strictEqual(app.mapPinRequest.startedEntry, true);
}

// an open quick photo (or one being sent) holds the card: the link waits and
// the notice's button does nothing until the photo is closed
{
  const loaded = branchPortal();
  const { app } = loaded;
  app.portalMode = "add";
  app.quickPhoto = { country: "NZ" };
  app.applyNominateLink(app.pendingDeepLink);
  assert.deepStrictEqual(callNames(loaded), [], "the link acted over a quick photo");
  assert.strictEqual(noticeKind(loaded), "waiting");
  findNodes(loaded.notice, node => node.tagName === "button")[0].click();
  assert.deepStrictEqual(callNames(loaded), [], "the button acted over a quick photo");
  app.quickPhoto = null;
  findNodes(loaded.notice, node => node.tagName === "button")[0].click();
  assert.deepStrictEqual(callNames(loaded), ["setPortalMode", "setView", "enterPinMode", "placePin"], "the link did not open once the photo closed");
}

// the client signed itself out while the portal's cached user stands: a held
// link is not applied, and the sign-in card returns with the link behind it
{
  const loaded = branchPortal();
  const { app } = loaded;
  delete app.renderBackendPanel;
  const panel = mountSignInCard(loaded);
  app.backendUser = { _id: "user_1" };
  app.backend.signedIn = false;
  app.applyPendingDeepLink();
  assert.deepStrictEqual(callNames(loaded), [], "a held link was applied with the client signed out");
  assert.strictEqual(app.backendUser, null, "the stale sign-in stood");
  assert.strictEqual(app.pendingDeepLink?.mode, "nominate", "the held link was dropped");
  assert.ok(panel.innerHTML.includes('id="googleSignInButton"'), "the sign-in card did not return");
  assert.ok(loaded.elements.get("pendingLinkNote")?.textContent.startsWith("Sign in to nominate the place at the pin"), "the sign-in card did not name the held point");
}
{
  const loaded = branchPortal({ storage: savedStorage() });
  const { app } = loaded;
  app.portalMode = "add";
  app.applyNominateLink(app.pendingDeepLink);
  assert.strictEqual(noticeKind(loaded), "waiting");
  delete app.renderBackendPanel;
  const panel = mountSignInCard(loaded);
  app.backendUser = { _id: "user_1" };
  app.backend.signedIn = false;
  findNodes(loaded.notice, node => node.tagName === "button")[0].click();
  assert.strictEqual(app.backendUser, null, "the stale sign-in stood");
  assert.strictEqual(noticeKind(loaded), null);
  assert.ok(panel.innerHTML.includes('id="googleSignInButton"'), "the sign-in card did not return");
  assert.strictEqual(app.pendingDeepLink?.mode, "nominate");
  assert.strictEqual(loaded.storage.getItem(draftKey), draftSeed);
}

// start-up centres the map on a nominate link only while the link is held and
// no entry or quick photo owns the view
for (const [label, setup, expected] of [
  ["held, nothing open", () => {}, 1],
  ["retired by sign-out", ({ app }) => { app.pendingDeepLink = null; }, 0],
  ["an entry open", ({ app }) => { app.pinMode = true; }, 0],
  ["a quick photo open", ({ app }) => { app.quickPhoto = {}; }, 0],
]) {
  const loaded = branchPortal();
  setup(loaded);
  loaded.app.maybeOpenIssueDeepLink();
  assert.strictEqual(callNames(loaded).filter(name => name === "setView").length, expected, `${label}: unexpected centring`);
}

console.log("map-pin-nomination-dom tests passed");
