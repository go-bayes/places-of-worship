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
    URL, URLSearchParams, Map, Set, Date, Number, String, Boolean, Object, Array, Math, JSON, RegExp, Intl, console, setTimeout, clearTimeout,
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
    "Sign in to nominate the place at the pin (-41.28650, 174.77620); it opens here after sign-in, once nothing else is open",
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
  const loaded = constructPortal({ search });
  const { app } = loaded;
  loaded.element("detailPanel", { innerHTML: '<h2 data-detail-rest="intro">Add / Revise</h2>' });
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
  assert.ok(calls.includes("renderInitialDetail") && calls.includes("renderBackendPanel"), `${label}: a repaint did not run`);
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



// --- the nominate branch and the notice (brief 3.2, changes 4 and 5) ----------
// a portal with a signed-in contributor, the nominate notice mounted, and the
// pin methods recording their calls (calls) instead of needing leaflet
const branchPortal = ({ search = nominateSearch, storage = {}, real = [] } = {}) => {
  const loaded = constructPortal({ search, storage });
  const { app, elements, window: win } = loaded;
  const notice = makeNode("section");
  notice.hidden = true;
  elements.set("mapPinNotice", notice);
  // the work pane at rest, as renderInitialDetail paints it
  loaded.element("detailPanel", { innerHTML: '<h2 data-detail-rest="intro">Add / Revise</h2>' });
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

// --- the link waits while anything else is open or in flight ------------------
const savedStorage = () => ({ [draftKey]: draftSeed, [periodsKey]: periodsSeed });
const waitingReason = loaded => (noticeKind(loaded) === "waiting" ? loaded.notice.getAttribute("data-reason") : null);
const noticeText = loaded => findNodes(loaded.notice, node => node.tagName === "span").map(node => node.textContent).join("");

// each activity keeps the link waiting with its own reason. nothing is asked
// (confirm throws in this harness), discarded, cleared or moved, and the
// notice's button changes nothing while the activity stands
for (const [label, setup, reason, options = {}] of [
  ["an open entry", ({ app }) => { app.portalMode = "add"; app.pinMode = true; app.pinMarker = { latlng: { lat: -42, lng: 173 } }; }, "entry"],
  ["a revision", ({ app }) => { app.portalMode = "add"; app.pinMode = true; app.reviseContext = { latitude: -41.2, longitude: 174.7 }; }, "revision"],
  ["a quick photo open", ({ app }) => { app.quickPhoto = {}; }, "photo"],
  ["a quick photo still sending after its card closed", ({ app }) => { app.quickPhotoSendsInFlight = 1; }, "photo"],
  ["a submission in flight", ({ app }) => { app.entrySubmitsInFlight = 1; }, "submission"],
  ["an attachment upload", ({ app }) => { app.attachmentUploadInFlight = true; }, "attachments"],
  ["promised attachments on a mounted confirmation", ({ app, element }) => { app.pendingEvidenceAttachTaskId = "task_9"; element("confirmAttachmentsBlock", {}); }, "attachments"],
  ["a location request", ({ app }) => { app.locationRequestsInFlight = 1; }, "location"],
  ["unsaved changes in add", ({ app }) => { app.portalMode = "add"; app.formDirty = true; app.formDirtyTaskId = "task_7"; }, "unsaved"],
  ["unsaved changes in another activity", ({ app }) => { app.portalMode = "assigned"; app.formDirty = true; app.formDirtyTaskId = "task_7"; }, "unsaved"],
  ["an issue form or a finished entry's confirmation in the work pane", ({ app, element }) => { app.portalMode = "assigned"; element("detailPanel", { innerHTML: "<h2>Report an issue</h2>" }); }, "task"],
  ["a period form still loading", ({ app }) => { app.detailLoadsInFlight = 1; }, "submission"],
  ["an answer to a reviewer typed in the sidebar", ({ document }) => {
    document.querySelectorAll = selector => (selector.includes("comment-reply-input") ? [{ value: "Checked the parish record" }] : []);
  }, "unsaved"],
  ["a reason typed into a map popup's form", ({ document }) => {
    document.querySelectorAll = selector => (selector.includes(".leaflet-popup textarea") ? [{ value: "It reopened in 2024" }] : []);
  }, "unsaved"],
  ["a caption typed in the attachments block", ({ app, document }) => {
    document.querySelectorAll = selector => (selector.includes(".attachment-caption-input") ? [{ value: "Front of the hall" }] : []);
  }, "attachments"],
  ["a pane whose marked heading is not its own", ({ element }) => {
    element("detailPanel", { innerHTML: "<h2>Report an issue</h2><p>data-detail-rest</p>", querySelector: () => null });
  }, "task"],
  ["a task-list refresh", ({ app }) => { app.refreshesInFlight = 1; }, "submission"],
  ["the same-source switch changed on a blank card", ({ app }) => {
    const blank = app.occupancyBlankSegment({ referenceDate: "", referenceDateFromParent: true });
    app.guidedPeriodsByTaskId.set("rapid-pin-periods", { segments: [{ ...blank, id: "segment_1" }], sameSource: !app.guidedPeriodsDefaultSameSource("rapid-pin-periods") });
  }, "saved"],
  ["a source-only period card", () => {}, "saved", { storage: { [periodsKey]: JSON.stringify({ segments: [{ id: "segment_1", sourceTitle: "Parish history" }] }) } }],
  ["an assigned task open", ({ app }) => { app.portalMode = "assigned"; app.selectedTask = { properties: { task_id: "task_3" } }; }, "task"],
  ["a known-history or period form open", ({ document }) => { document.body.classList.contains = name => name === "entry-open"; }, "task"],
  ["a file chosen but not added", ({ app, document }) => {
    app.portalMode = "assigned";
    document.querySelectorAll = selector => (selector.includes("#detailPanel") ? [{ files: [{ name: "photo.jpg" }] }] : []);
  }, "attachments"],
  ["a save or load in progress", ({ app }) => { app.transportBusy = "saving"; }, "submission"],
  ["the quick-photo camera open", ({ app }) => { app.quickPhotoPicking = true; }, "photo"],
  ["a saved entry with a pin", () => {}, "saved", { storage: savedStorage() }],
  ["typed values kept without a pin", () => {}, "saved", { storage: { [draftKey]: JSON.stringify({ values: { directObservation: "Service on Sunday" } }) } }],
  ["period cards kept alone", () => {}, "saved", { storage: { [periodsKey]: JSON.stringify({ segments: [{ id: "segment_1", startDate: "1901" }] }) } }],
]) {
  const loaded = branchPortal(options);
  const { app } = loaded;
  setup(loaded);
  const snapshot = () => ({
    draft: loaded.storage.getItem(draftKey),
    periods: loaded.storage.getItem(periodsKey),
    pin: app.pinMarker,
    pinMode: app.pinMode,
    revise: app.reviseContext,
    photo: app.quickPhoto,
    mode: app.portalMode,
    dirty: app.formDirty,
  });
  const before = snapshot();
  app.applyNominateLink(app.pendingDeepLink);
  assert.deepStrictEqual(callNames(loaded), [], `${label}: the link acted`);
  assert.strictEqual(waitingReason(loaded), reason, `${label}: wrong reason`);
  assert.strictEqual(app.mapPinRequest.startedEntry, false, `${label}: the request was marked as started`);
  assert.ok(noticeText(loaded).startsWith("A nomination from the map is waiting at (-41.28650, 174.77620). "), `${label}: the notice did not name the point`);
  const pressed = findNodes(loaded.notice, node => node.tagName === "button")[0];
  pressed.click();
  assert.deepStrictEqual(callNames(loaded), [], `${label}: the button acted`);
  assert.ok(findNodes(loaded.notice, node => node.tagName === "button")[0] === pressed, `${label}: the re-check rebuilt the notice and dropped focus`);
  assert.strictEqual(waitingReason(loaded), reason, `${label}: the button changed the reason`);
  assert.deepStrictEqual(snapshot(), before, `${label}: something another activity holds changed`);
}

// the resting work pane is idle
{
  const loaded = branchPortal();
  loaded.element("detailPanel", { innerHTML: '<h2 data-detail-rest="intro">Add / Revise</h2>' });
  loaded.app.applyNominateLink(loaded.app.pendingDeepLink);
  assert.deepStrictEqual(callNames(loaded), ["setPortalMode", "setView", "enterPinMode", "placePin"], "the resting pane held the link back");
}

// a lone card whose only values are the ids the renderer assigns is blank
{
  const loaded = branchPortal();
  const { app } = loaded;
  const blank = app.occupancyBlankSegment({ referenceDate: "", referenceDateFromParent: true });
  loaded.storage.setItem(periodsKey, JSON.stringify({ segments: [{ ...blank, id: "segment_9", linkId: "link_9" }] }));
  assert.strictEqual(app.keptRapidPeriods(), false, "a generated link id counted as kept work");
}

// cards another tab saved count even when this tab holds a blank card
{
  const loaded = branchPortal();
  const { app } = loaded;
  const blank = app.occupancyBlankSegment({ referenceDate: "", referenceDateFromParent: true });
  app.guidedPeriodsByTaskId.set("rapid-pin-periods", { segments: [{ ...blank, id: "segment_1" }] });
  loaded.storage.setItem(periodsKey, JSON.stringify({ segments: [{ id: "segment_1", startDate: "1901" }, { id: "segment_2", startDate: "1950" }] }));
  assert.strictEqual(app.keptRapidPeriods(), true, "another tab's cards did not count");
  app.applyNominateLink(app.pendingDeepLink);
  assert.strictEqual(waitingReason(loaded), "saved");
}

// start-up does not centre the map while the link must wait
for (const [label, setup] of [
  ["saved work", ({ storage }) => { storage.setItem(draftKey, draftSeed); }],
  ["a quick photo still sending", ({ app }) => { app.quickPhotoSendsInFlight = 1; }],
]) {
  const loaded = branchPortal();
  setup(loaded);
  loaded.app.maybeOpenIssueDeepLink();
  assert.strictEqual(callNames(loaded).filter(name => name === "setView").length, 0, `${label}: start-up moved the map`);
}

// Done on a submission's confirmation: chosen files or a caption are asked
// about first; refused, the pane and the promised-files reminder stay
for (const [label, chosen] of [["a chosen file", { files: [{ name: "a.jpg" }] }], ["a caption alone", { value: "Front of the hall" }]]) {
  const loaded = branchPortal();
  const { app, document, window: win } = loaded;
  document.querySelectorAll = selector => (chosen.files && selector.includes('input[type="file"]')) || (chosen.value && selector.includes(".attachment-caption-input")) ? [chosen] : [];
  app.selectedTask = { properties: { task_id: "task_5" } };
  app.pendingEvidenceAttachTaskId = "task_5";
  let repaints = 0;
  app.renderInitialDetail = () => { repaints += 1; };
  const asked = [];
  win.confirm = message => { asked.push(message); return false; };
  assert.strictEqual(app.finishConfirmation(), false, `${label}: Done left`);
  assert.strictEqual(asked.length, 1, `${label}: Done did not ask about the chosen files`);
  assert.strictEqual(app.pendingEvidenceAttachTaskId, "task_5", `${label}: the reminder was lost`);
  assert.ok(app.selectedTask, `${label}: the pane was left`);
  assert.strictEqual(repaints, 0);
}
// with nothing chosen and nothing promised, Done returns the pane to rest
{
  const loaded = branchPortal();
  const { app } = loaded;
  app.selectedTask = { properties: { task_id: "task_5" } };
  let repaints = 0;
  app.renderInitialDetail = () => { repaints += 1; };
  assert.strictEqual(app.finishConfirmation(), true);
  assert.strictEqual(app.selectedTask, null);
  assert.strictEqual(repaints, 1);
}

// outside assignment mode the standard-portal link opens in a new tab
{
  const loaded = branchPortal({ search: "?nominate=1&lat=-41.2865&lng=174.7762" });
  loaded.app.applyNominateLink(loaded.app.pendingDeepLink);
  const anchor = findNodes(loaded.notice, node => node.tagName === "a")[0];
  assert.strictEqual(noticeKind(loaded), "standard_portal");
  assert.strictEqual(anchor.getAttribute("target"), "_blank", "the standard-portal link leaves this page");
  assert.strictEqual(anchor.getAttribute("rel"), "noopener");
}

// the same contributor signing in again keeps an occupied work pane, so a
// held link waits; a different contributor gets the resting card, as before
for (const [label, previous, expectRepaint] of [["same contributor", "user_1", 0], ["another contributor", "user_2", 1], ["first sign-in", null, 1]]) {
  const loaded = branchPortal();
  const { app } = loaded;
  loaded.element("detailPanel", { innerHTML: "<h2>Report an issue</h2>" });
  let repaints = 0;
  app.renderInitialDetail = () => { repaints += 1; };
  app.restorePortalMode = () => {};
  app.applyFilters = () => {};
  app.selectedTask = null;
  app.lastSignedInUserId = previous;
  app.onBackendSignedIn({ _id: "user_1" }, { refreshTasks: false });
  assert.strictEqual(repaints, expectRepaint, `${label}: unexpected repaint of an occupied pane`);
  if (!expectRepaint) {
    assert.deepStrictEqual(callNames(loaded).filter(name => name === "enterPinMode"), [], "the link opened over the occupied pane");
    assert.strictEqual(waitingReason(loaded), "task");
  }
}
// a deliberate sign-out forgets who was signed in
{
  const loaded = branchPortal();
  const { app } = loaded;
  app.lastSignedInUserId = "user_1";
  app.backend = { signOut() {}, configured: true };
  app.applyFilters = () => {};
  loaded.window.history = { state: null, replaceState() {} };
  app.signOutBackend();
  assert.strictEqual(app.lastSignedInUserId, null);
}
// the task refresh repaints the add card only while the pane is at rest
{
  const source = fs.readFileSync(path.join(__dirname, "verification-map.js"), "utf8");
  assert.ok(/!document\.body\?\.classList\?\.contains\("entry-open"\) && this\.detailPanelRestKind\(\) === "intro"\) \{\s*this\.renderInitialDetail\(\);/.test(source), "the refresh repaints a pane other than the intro card");
}

// the as-of date a blank card inherits from the observation date travels
// with the device record, so after a reload an untouched card reads blank and
// an edited date reads as work; a record without the date reads as work
for (const [label, asOf, stored, expected] of [
  ["an inherited date", "2026-11-30", "2026-11-30", false],
  ["an edited date", "2021-06-14", "2026-11-30", true],
  ["a record written without the date", "2026-11-30", undefined, true],
]) {
  const loaded = branchPortal();
  const { app } = loaded;
  const card = { ...app.occupancyBlankSegment({ referenceDate: "2026-11-30", referenceDateFromParent: true }), stillActiveAsof: asOf, id: "segment_1" };
  loaded.storage.setItem(periodsKey, JSON.stringify({ segments: [card], sameSource: false, ...(stored ? { referenceDate: stored } : {}) }));
  assert.strictEqual(app.keptRapidPeriods(), expected, `${label}: wrong reading`);
}
// persisting quick-entry cards writes the inherited date with them
{
  const loaded = branchPortal();
  const { app } = loaded;
  app.guidedPeriodsByTaskId.set("rapid-pin-periods", { segments: [{ id: "segment_1" }], referenceDate: "2026-11-30", sameSource: false });
  app.persistGuidedPeriods("rapid-pin-periods");
  assert.strictEqual(JSON.parse(loaded.storage.getItem(periodsKey)).referenceDate, "2026-11-30", "the inherited date was not stored");
}
// an undo of a skip, like a withdrawal, is counted and holds Done
{
  const source = fs.readFileSync(path.join(__dirname, "verification-map.js"), "utf8");
  const start = source.indexOf("async undoSkip(");
  const undo = source.slice(start, start + 2600);
  assert.ok(undo.includes('getElementById("confirmDoneButton")') && undo.includes("this.detailLoadsInFlight = (this.detailLoadsInFlight || 0) + 1;") && /finally \{\s*this\.detailLoadsInFlight = Math\.max/.test(undo), "the undo is not counted or does not hold Done");
}

// a withdrawal still running keeps the link waiting and Done on its pane
{
  const loaded = branchPortal();
  const { app } = loaded;
  app.detailLoadsInFlight = 1;
  assert.strictEqual(app.mapPinBusyReason(), "submission");
  app.selectedTask = { properties: { task_id: "task_5" } };
  assert.strictEqual(app.finishConfirmation(), false, "Done left during a withdrawal");
  assert.ok(app.selectedTask);
  const source = fs.readFileSync(path.join(__dirname, "verification-map.js"), "utf8");
  const withdraw = source.slice(source.indexOf("async withdrawFreshSubmission("), source.indexOf("confirmLeavePendingAttachments() {"));
  assert.ok(withdraw.includes('"confirmDoneButton"') && withdraw.includes("this.detailLoadsInFlight = (this.detailLoadsInFlight || 0) + 1;") && /finally \{\s*this\.detailLoadsInFlight = Math\.max/.test(withdraw), "the withdrawal is not counted or does not hold Done");
}

// a record holding only its timestamp is not kept work
{
  const loaded = branchPortal({ storage: { [draftKey]: JSON.stringify({ saved_at: 1 }) } });
  loaded.app.applyNominateLink(loaded.app.pendingDeepLink);
  assert.deepStrictEqual(callNames(loaded), ["setPortalMode", "setView", "enterPinMode", "placePin"], "an empty record held the link back");
}

// with work open and the token expired, the button keeps the link waiting
// and does not send the contributor to sign in over the work
{
  const loaded = branchPortal();
  const { app } = loaded;
  app.quickPhoto = {};
  app.applyNominateLink(app.pendingDeepLink);
  delete app.renderBackendPanel;
  const panel = mountSignInCard(loaded);
  app.backendUser = { _id: "user_1" };
  app.backend.authExpiresAt = Date.now() - 1000;
  findNodes(loaded.notice, node => node.tagName === "button")[0].click();
  assert.strictEqual(app.backendUser._id, "user_1", "the button ended the sign-in over open work");
  assert.ok(!panel.innerHTML.includes('id="googleSignInButton"'), "the sign-in card replaced the session over open work");
  assert.strictEqual(waitingReason(loaded), "photo");
}

// choosing the quick photo ends the capture flag, so only the open card
// keeps the link waiting from then on
{
  const loaded = branchPortal();
  const { app } = loaded;
  app.quickPhotoPicking = true;
  app.quickPhotoChosen(null);
  assert.strictEqual(app.quickPhotoPicking, false, "the capture flag outlived the camera");
}

// a token past its expiry is a stale sign-in: the button puts the request
// behind sign-in and opens nothing
{
  const loaded = branchPortal();
  const { app } = loaded;
  app.applyNominateLink = app.applyNominateLink.bind(app);
  app.quickPhoto = {};
  app.applyNominateLink(app.pendingDeepLink);
  app.quickPhoto = null;
  delete app.renderBackendPanel;
  const panel = mountSignInCard(loaded);
  app.backendUser = { _id: "user_1" };
  app.backend.authExpiresAt = Date.now() - 1000;
  findNodes(loaded.notice, node => node.tagName === "button")[0].click();
  assert.deepStrictEqual(callNames(loaded), [], "the link opened under an expired token");
  assert.strictEqual(app.backendUser, null);
  assert.ok(panel.innerHTML.includes('id="googleSignInButton"'), "the sign-in card did not return");
  assert.strictEqual(app.pendingDeepLink?.mode, "nominate");
}

// once the activity has ended, the button opens a fresh nomination at the pin
{
  const loaded = branchPortal();
  const { app } = loaded;
  app.quickPhoto = {};
  app.applyNominateLink(app.pendingDeepLink);
  assert.strictEqual(waitingReason(loaded), "photo");
  assert.ok(noticeText(loaded).includes("A quick photo is being taken, is open or is being sent"), "the notice did not say what is in the way");
  app.quickPhoto = null;
  findNodes(loaded.notice, node => node.tagName === "button")[0].click();
  assert.deepStrictEqual(callNames(loaded), ["setPortalMode", "setView", "enterPinMode", "placePin"]);
  assert.strictEqual(app.mapPinRequest.startedEntry, true);
  assert.strictEqual(noticeKind(loaded), null);
}

// the detailed lane does not read the quick-entry records, so they neither
// hold the link back nor change
{
  const loaded = branchPortal({ search: `${nominateSearch}&detailed=1`, storage: savedStorage() });
  loaded.app.applyNominateLink(loaded.app.pendingDeepLink);
  assert.deepStrictEqual(callNames(loaded), ["setPortalMode", "setView", "enterPinMode", "placePin"], "the detailed lane honoured the quick-entry record");
  assert.strictEqual(loaded.storage.getItem(draftKey), draftSeed);
  assert.strictEqual(loaded.storage.getItem(periodsKey), periodsSeed);
}

// another country's record does not hold the link back
{
  const loaded = branchPortal({ storage: { "powRapidDraft:AU:rapid-pin": draftSeed } });
  loaded.app.applyNominateLink(loaded.app.pendingDeepLink);
  assert.deepStrictEqual(callNames(loaded), ["setPortalMode", "setView", "enterPinMode", "placePin"], "another country's record held the link back");
}

// storage that throws reads as nothing saved, and nothing throws
{
  const loaded = branchPortal({ storage: savedStorage() });
  loaded.storage.getItem = () => { throw new Error("blocked"); };
  assert.doesNotThrow(() => loaded.app.applyNominateLink(loaded.app.pendingDeepLink));
  assert.deepStrictEqual(callNames(loaded), ["setPortalMode", "setView", "enterPinMode", "placePin"]);
}

// outside assignment mode the link is not applied; the notice names the standard portal
{
  const loaded = branchPortal({ search: "?full=1&country=nz&nominate=1&lat=-41.2865&lng=174.7762&email=ra%40example.org" });
  loaded.app.applyNominateLink(loaded.app.pendingDeepLink);
  assert.deepStrictEqual(loaded.calls, [], "a nominate link was applied outside assignment mode");
  assert.strictEqual(noticeKind(loaded), "standard_portal");
  assert.strictEqual(loaded.notice.textContent, "Nominations from the map open in the standard portal (opens in a new tab).");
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

// --- the detailed lane leaves quick-entry periods untouched (brief 3.2, change 5)
// the real enterPinMode, placePin, confirmPinLocation, exitPinMode and
// discardEntryAttempt run with reconciliation unstubbed over a populated
// quick-entry record and period cards whose placeKey differs from the entry's
const keyedPeriodsSeed = JSON.stringify({
  placeKey: "revise:-41.20000,174.70000",
  segments: [{ id: "segment_1", status: "currently_used_for_worship", startDate: "1901" }],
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

// in the quick-entry lane, cards kept from another place hold the link back
// untouched; entering pin mode by hand still reconciles them, as before
{
  const loaded = retiringPortal({ realPlacement: true, realReconcile: true, storage: { [periodsKey]: keyedPeriodsSeed } });
  const { app, storage } = loaded;
  app.applyNominateLink(app.pendingDeepLink);
  assert.strictEqual(waitingReason(loaded), "saved", "kept cards did not hold the link back");
  assert.strictEqual(storage.getItem(periodsKey), keyedPeriodsSeed, "the link changed the kept cards");
  app.enterPinMode();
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
    "Sign in to nominate the place at the pin (-41.28650, 174.77620); it opens here after sign-in, once nothing else is open",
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
  const loaded = branchPortal();
  const { app } = loaded;
  app.portalMode = "add";
  app.quickPhoto = {};
  app.applyNominateLink(app.pendingDeepLink);
  assert.strictEqual(noticeKind(loaded), "waiting");
  app.quickPhoto = null;
  app.backend = { signedIn: false, configured: true };
  const before = loaded.calls.length;
  findNodes(loaded.notice, node => node.tagName === "button")[0].click();
  assert.strictEqual(loaded.calls.length, before, "the button acted with the client signed out");
  assert.strictEqual(noticeKind(loaded), null);
  assert.strictEqual(app.pendingDeepLink?.mode, "nominate");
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
  const loaded = branchPortal();
  const { app } = loaded;
  app.portalMode = "add";
  app.quickPhoto = {};
  app.applyNominateLink(app.pendingDeepLink);
  assert.strictEqual(noticeKind(loaded), "waiting");
  app.quickPhoto = null;
  delete app.renderBackendPanel;
  const panel = mountSignInCard(loaded);
  app.backendUser = { _id: "user_1" };
  app.backend.signedIn = false;
  findNodes(loaded.notice, node => node.tagName === "button")[0].click();
  assert.strictEqual(app.backendUser, null, "the stale sign-in stood");
  assert.strictEqual(noticeKind(loaded), null);
  assert.ok(panel.innerHTML.includes('id="googleSignInButton"'), "the sign-in card did not return");
  assert.strictEqual(app.pendingDeepLink?.mode, "nominate");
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

// the blank card that entering placement writes is not kept work: enter and
// leave placement through the real methods, then the link is not held back
{
  const loaded = retiringPortal({ realPlacement: true, realReconcile: true });
  const { app } = loaded;
  app.portalMode = "add";
  app.enterPinMode();
  app.exitPinMode();
  assert.strictEqual(app.keptRapidPeriods(), false, "the blank card counted as kept work");
  assert.strictEqual(app.keptRapidDraft(), false, "leaving an empty placement left kept work");
  assert.strictEqual(app.mapPinBusyReason(), null);
}

// a stored blank card keeps its inherited date through opening and leaving
// the link's entry, so it still reads as blank afterwards
{
  const loaded = retiringPortal({ realPlacement: true, realReconcile: true });
  const { app } = loaded;
  const card = { ...app.occupancyBlankSegment({ referenceDate: "2026-11-30", referenceDateFromParent: true }), id: "segment_1" };
  loaded.storage.setItem(periodsKey, JSON.stringify({ segments: [card], sameSource: false, referenceDate: "2026-11-30" }));
  assert.strictEqual(app.keptRapidPeriods(), false);
  app.portalMode = "add";
  app.applyNominateLink(app.pendingDeepLink);
  assert.strictEqual(app.pinMode, true, "the link did not open over a blank stored card");
  app.exitPinMode();
  assert.strictEqual(app.keptRapidPeriods(), false, "opening and leaving turned the blank card into kept work");
}

// "nominate another" after finished work opens a waiting link at its point
{
  const loaded = branchPortal();
  const { app } = loaded;
  app.quickPhoto = {};
  app.applyNominateLink(app.pendingDeepLink);
  assert.strictEqual(waitingReason(loaded), "photo");
  app.quickPhoto = null;
  app.selectedTask = { properties: { task_id: "task_5" } };
  app.nominateAnother();
  assert.deepStrictEqual(callNames(loaded), ["setPortalMode", "setView", "enterPinMode", "placePin"], "nominate another did not open the waiting link");
  assert.strictEqual(app.mapPinRequest.startedEntry, true);
}
// ... and with no link waiting it opens a blank placement as before
{
  const loaded = branchPortal();
  const { app } = loaded;
  app.mapPinRequest = null;
  app.nominateAnother();
  assert.deepStrictEqual(callNames(loaded), ["enterPinMode"]);
}

// queued uploads and removals keep the link waiting and Done on its pane
for (const [label, setup] of [["a queued upload", app => { app.attachmentUploadsQueued = 1; }], ["a removal", app => { app.attachmentRemovalsInFlight = 1; }]]) {
  const loaded = branchPortal();
  const { app } = loaded;
  setup(app);
  assert.strictEqual(app.mapPinBusyReason(), "attachments", `${label}: not busy`);
  app.selectedTask = { properties: { task_id: "task_5" } };
  assert.strictEqual(app.finishConfirmation(), false, `${label}: Done left`);
}

// "nominate another" leaves chosen files mounted and opens a blank placement
{
  const loaded = branchPortal();
  const { app, document } = loaded;
  app.quickPhoto = {};
  app.applyNominateLink(app.pendingDeepLink);
  app.quickPhoto = null;
  document.querySelectorAll = selector => (selector.includes('input[type="file"]') ? [{ files: [{ name: "a.jpg" }] }] : []);
  let repaints = 0;
  app.renderInitialDetail = () => { repaints += 1; };
  app.nominateAnother();
  assert.strictEqual(repaints, 0, "nominate another replaced a pane with chosen files");
  assert.deepStrictEqual(callNames(loaded), ["enterPinMode"]);
  assert.strictEqual(app.mapPinRequest.startedEntry, false);
}
// ... and with the session ended it opens nothing
for (const [label, setup] of [["an expired token", app => { app.backend = { authExpiresAt: Date.now() - 1000 }; }], ["a signed-out client", app => { app.backend = { signedIn: false }; }]]) {
  const loaded = branchPortal();
  const { app } = loaded;
  app.quickPhoto = {};
  app.applyNominateLink(app.pendingDeepLink);
  app.quickPhoto = null;
  setup(app);
  app.renderBackendPanel = () => {};
  app.nominateAnother();
  assert.deepStrictEqual(callNames(loaded), [], `${label}: nominate another opened a placement`);
  assert.strictEqual(app.backendUser, null);
  assert.strictEqual(app.pendingDeepLink?.mode, "nominate");
}
// a mode change that opens an entry after the idle check leaves the link waiting
{
  const loaded = branchPortal();
  const { app } = loaded;
  app.portalMode = "assigned";
  app.setPortalMode = mode => { loaded.calls.push(["setPortalMode", mode]); app.portalMode = mode; app.pinMode = true; };
  app.applyNominateLink(app.pendingDeepLink);
  assert.deepStrictEqual(callNames(loaded), ["setPortalMode"], "the link moved the map or placed a pin over the resumed entry");
  assert.strictEqual(app.mapPinRequest.startedEntry, false);
  assert.strictEqual(waitingReason(loaded), "entry");
}
// outside assignment mode the sign-in card names the new-tab step
{
  const loaded = constructPortal({ search: "?nominate=1&lat=-41.2865&lng=174.7762" });
  assert.ok(loaded.app.nominateSignInNoteText(loaded.app.pendingDeepLink).endsWith("after sign-in, a link opens it in the standard portal in a new tab"));
}

// "nominate another" leaves the finished pane mounted while anything besides
// the pane is pending, and opens a blank placement beside it as before
for (const [label, setup] of [
  ["a second-opinion request in flight", app => { app.detailLoadsInFlight = 1; }],
  ["a claim or periods submission in flight", app => { app.entrySubmitsInFlight = 1; }],
]) {
  const loaded = branchPortal();
  const { app } = loaded;
  app.quickPhoto = {};
  app.applyNominateLink(app.pendingDeepLink);
  app.quickPhoto = null;
  setup(app);
  let repaints = 0;
  app.renderInitialDetail = () => { repaints += 1; };
  app.nominateAnother();
  assert.strictEqual(repaints, 0, `${label}: the finished pane was replaced`);
  assert.deepStrictEqual(callNames(loaded), ["enterPinMode"], `${label}: unexpected calls`);
  assert.strictEqual(app.mapPinRequest.startedEntry, false);
}
// with files chosen and the session ended, nothing opens
{
  const loaded = branchPortal();
  const { app, document } = loaded;
  app.quickPhoto = {};
  app.applyNominateLink(app.pendingDeepLink);
  app.quickPhoto = null;
  document.querySelectorAll = selector => (selector.includes(".attachment-caption-input") ? [{ value: "Front" }] : []);
  app.backend = { signedIn: false };
  app.renderBackendPanel = () => {};
  app.nominateAnother();
  assert.deepStrictEqual(callNames(loaded), [], "a placement opened with the session ended");
  assert.strictEqual(app.pendingDeepLink?.mode, "nominate");
}
// claim and periods submissions are counted while they run
{
  const source = fs.readFileSync(path.join(__dirname, "verification-map.js"), "utf8");
  for (const name of ["async submitHistoricalClaim(", "async submitOccupancies("]) {
    const start = source.indexOf(name);
    const body = source.slice(start, start + 4000);
    assert.ok(body.includes("this.entrySubmitsInFlight = (this.entrySubmitsInFlight || 0) + 1;") && /finally \{\s*this\.entrySubmitsInFlight = Math\.max/.test(body), `${name} is not counted`);
  }
}


// a receipt for recorded periods holds nothing unsaved and counts as rest;
// the confirmation's Add another place keeps a pane with unsaved periods;
// the periods and claim forms' Done opens a blank placement as before;
// the attachment list is counted while it loads
{
  const source = fs.readFileSync(path.join(__dirname, "verification-map.js"), "utf8");
  assert.ok(source.includes('<h2 data-detail-rest="receipt">Periods recorded</h2>'), "the periods receipt is not marked as rest");
  assert.ok(source.includes("guarded(() => (periodsError ? this.enterPinMode() : this.nominateAnother()))"), "Add another place replaces a pane with unsaved periods");
  const finish = source.slice(source.indexOf("finishOccupancyEntry(context) {"), source.indexOf("finishOccupancyEntry(context) {") + 800);
  assert.ok(finish.includes("this.enterPinMode();") && !finish.includes("nominateAnother"), "the periods form's Done opens the waiting link");
  const list = source.slice(source.indexOf("async refreshAttachmentList("), source.indexOf("async refreshAttachmentList(") + 900);
  assert.ok(/attachmentUploadsQueued = \(this\.attachmentUploadsQueued \|\| 0\) \+ 1;[\s\S]{0,400}finally \{\s*this\.attachmentUploadsQueued = Math\.max/.test(list), "the attachment list is not counted");
}

// recording periods closes the entry and leaves a receipt the link opens from
{
  const loaded = branchPortal();
  const { app, document } = loaded;
  let entryOpen = true;
  document.body.classList.toggle = (name, on) => { if (name === "entry-open") entryOpen = Boolean(on); };
  document.body.classList.contains = name => name === "entry-open" && entryOpen;
  app.paneSnap = () => {};
  app.focusDetailPanel = () => {};
  app.occupancyDoneLabel = () => "Done — nominate another PoW";
  app.quickPhoto = {};
  app.applyNominateLink(app.pendingDeepLink);
  app.quickPhoto = null;
  const panel = loaded.elements.get("detailPanel");
  app.renderOccupancyRecorded({ nomination: true }, { derived_years: [] }, 1);
  assert.strictEqual(entryOpen, false, "the receipt left the entry open");
  assert.ok(panel.innerHTML.includes('<h2 data-detail-rest="receipt">Periods recorded</h2>'));
  findNodes(loaded.notice, node => node.tagName === "button")[0].click();
  assert.deepStrictEqual(callNames(loaded), ["setPortalMode", "setView", "enterPinMode", "placePin"], "the link did not open from the receipt");
}
// a revise request over a nomination still held in the tab retires its address
{
  const loaded = branchPortal();
  const { app, window: win } = loaded;
  const urls = [];
  win.history = { state: null, replaceState: (state, title, url) => urls.push(url) };
  app.pendingDeepLink = null;
  app.mapPinRequest = { latitude: -41.2865, longitude: 174.7762, hasCoords: true, startedEntry: true };
  app.renderBackendPanel = () => {};
  app.requestSignInToRevise({ properties: { name: "St Mary" }, geometry: { coordinates: [174.7, -41.2] } });
  assert.strictEqual(urls.length, 1, "the earlier nomination stayed in the address");
  assert.strictEqual(app.mapPinRequest, null);
  assert.strictEqual(app.pendingDeepLink?.mode, "revise");
}

// the receipt with its task still selected is not open work
{
  const loaded = branchPortal();
  const { app } = loaded;
  loaded.element("detailPanel", { innerHTML: '<h2 data-detail-rest="receipt">Periods recorded</h2>' });
  app.selectedTask = { properties: { task_id: "task_5" } };
  assert.strictEqual(app.mapPinBusyReason(), null, "a task behind the receipt held the link back");
}
// the promised-files reminder holds only while its confirmation is mounted
{
  const loaded = branchPortal();
  const { app, element } = loaded;
  app.pendingEvidenceAttachTaskId = "task_5";
  assert.strictEqual(app.mapPinBusyReason(), null, "a stale reminder held the link back");
  element("confirmAttachmentsBlock", {});
  assert.strictEqual(app.mapPinBusyReason(), "attachments");
}
// an upload running keeps Done on its pane; an issue being filed is counted
{
  const loaded = branchPortal();
  const { app } = loaded;
  app.attachmentUploadInFlight = true;
  app.selectedTask = { properties: { task_id: "task_5" } };
  assert.strictEqual(app.finishConfirmation(), false, "Done left during an upload");
  const source = fs.readFileSync(path.join(__dirname, "verification-map.js"), "utf8");
  const start = source.indexOf("async submitIssueReport(");
  assert.ok(/this\.entrySubmitsInFlight = \(this\.entrySubmitsInFlight \|\| 0\) \+ 1;[\s\S]{0,2500}finally \{\s*this\.entrySubmitsInFlight = Math\.max/.test(source.slice(start, start + 3500)), "filing an issue is not counted");
}
// "nominate another": the session ending between its checks opens nothing
{
  const loaded = branchPortal();
  const { app } = loaded;
  app.quickPhoto = {};
  app.applyNominateLink(app.pendingDeepLink);
  app.quickPhoto = null;
  app.renderBackendPanel = () => {};
  const realOpen = app.openMapPinWhenIdle.bind(app);
  app.openMapPinWhenIdle = () => { app.backend = { signedIn: false }; realOpen(); };
  app.nominateAnother();
  assert.deepStrictEqual(callNames(loaded), [], "a blank placement opened after the session ended");
  assert.strictEqual(app.backendUser, null);
}

// two uploads: the link and Done wait until the last one settles, in either
// order, through the real upload method (asynchronous, so the rest of the
// file runs inside this function)
(async () => {
for (const order of [[0, 1], [1, 0]]) {
  const loaded = branchPortal();
  const { app, context } = loaded;
  const deferred = [];
  app.backend = {
    requestAttachmentUpload: () => new Promise((resolve, reject) => deferred.push({ resolve, reject })),
    confirmAttachmentUpload: async () => {},
  };
  app.refreshAttachmentList = () => {};
  app.syncFilePickCount = () => {};
  const block = { querySelector: () => null };
  const runs = [
    app.uploadFiles("task_a", block, [{ name: "a.jpg", type: "image/jpeg", size: 10 }], ""),
    app.uploadFiles("task_b", block, [{ name: "b.jpg", type: "image/jpeg", size: 10 }], ""),
  ];
  assert.strictEqual(app.mapPinBusyReason(), "attachments");
  deferred[order[0]].reject(new Error("first settled"));
  await runs[order[0]];
  assert.strictEqual(app.mapPinBusyReason(), "attachments", `order ${order}: the link stopped waiting after the first upload`);
  app.selectedTask = { properties: { task_id: "task_b" } };
  assert.strictEqual(app.finishConfirmation(), false, `order ${order}: Done left after the first upload`);
  app.selectedTask = null;
  deferred[order[1]].reject(new Error("second settled"));
  await runs[order[1]];
  assert.strictEqual(app.attachmentUploadInFlight, false);
  assert.strictEqual(app.mapPinBusyReason(), null, `order ${order}: the link still waits after both uploads`);
}

// a backend call still running keeps the link waiting
{
  const loaded = branchPortal();
  const { app } = loaded;
  app.backend = { requestsInFlight: 1 };
  assert.strictEqual(app.mapPinBusyReason(), "submission");
}

// "Back to the map" on a place opened in Add / Revise returns the pane to
// rest, asking first about unsaved changes
{
  const loaded = branchPortal();
  const { app, window: win } = loaded;
  app.selectedTask = { properties: { task_id: "task_5" } };
  app.formDirty = true;
  let repaints = 0;
  app.renderInitialDetail = () => { repaints += 1; };
  win.confirm = () => false;
  assert.strictEqual(app.leaveTaskView(), false);
  assert.ok(app.selectedTask);
  win.confirm = () => true;
  assert.strictEqual(app.leaveTaskView(), true);
  assert.strictEqual(app.selectedTask, null);
  assert.strictEqual(repaints, 1);
  assert.strictEqual(app.formDirty, false);
}
// the detailed-form link leaves the map-pin parameters behind
{
  const loaded = branchPortal();
  loaded.window.location.href = "https://example.org/apps/regions/nz/verification.html" + nominateSearch;
  const url = new URL(loaded.app.detailedEntryUrl());
  assert.strictEqual(url.searchParams.get("detailed"), "1");
  for (const name of ["nominate", "lat", "lng"]) assert.ok(!url.searchParams.has(name), `the detailed link carried ${name}`);
  assert.strictEqual(url.searchParams.get("batch"), "nz-test");
}

// "Back to the map" asks about issue fields typed without the dirty flag, and
// waits while anything for the place is still running
{
  const loaded = branchPortal();
  const { app, document, window: win } = loaded;
  app.selectedTask = { properties: { task_id: "task_5" } };
  document.querySelectorAll = selector => (selector.includes("#detailPanel textarea") ? [{ value: "Parish history", defaultValue: "" }] : []);
  const asked = [];
  win.confirm = message => { asked.push(message); return false; };
  assert.strictEqual(app.leaveTaskView(), false, "an issue source typed alone was left without asking");
  assert.strictEqual(asked.length, 1);
  document.querySelectorAll = () => [];
  app.entrySubmitsInFlight = 1;
  win.confirm = () => { throw new Error("asked during a filing"); };
  assert.strictEqual(app.leaveTaskView(), false, "the pane was left during a filing");
  app.entrySubmitsInFlight = 0;
  app.backend = { requestsInFlight: 1 };
  assert.strictEqual(app.leaveTaskView(), false, "the pane was left during a backend call");
}
// a coordinate-only revise link keeps its coordinates on the detailed link
{
  const loaded = branchPortal();
  loaded.window.location.href = "https://example.org/apps/regions/nz/verification.html?batch=nz-test&revise=1&lat=-41.2&lng=174.7";
  const url = new URL(loaded.app.detailedEntryUrl());
  assert.strictEqual(url.searchParams.get("lat"), "-41.2", "the revise link lost its latitude");
  assert.strictEqual(url.searchParams.get("lng"), "174.7");
  assert.strictEqual(url.searchParams.get("revise"), "1");
}

// "Back to the map" asks about a changed issue type and a tick box too, and
// says why it waits
{
  const loaded = branchPortal();
  const { app, document, window: win, element } = loaded;
  app.selectedTask = { properties: { task_id: "task_5" } };
  const select = { tagName: "SELECT", type: "select-one", options: [{ selected: false, defaultSelected: true }, { selected: true, defaultSelected: false }] };
  document.querySelectorAll = selector => (selector.includes("#detailPanel select") ? [select] : []);
  const asked = [];
  win.confirm = message => { asked.push(message); return false; };
  assert.strictEqual(app.leaveTaskView(), false, "a changed issue type was left without asking");
  assert.strictEqual(asked.length, 1);
  document.querySelectorAll = selector => (selector.includes("#detailPanel input") ? [{ type: "checkbox", checked: true, defaultChecked: false }] : []);
  assert.strictEqual(app.leaveTaskView(), false, "a ticked box was left without asking");
  assert.strictEqual(asked.length, 2);
  document.querySelectorAll = () => [];
  const status = element("taskBackStatus", {});
  app.backend = { requestsInFlight: 1 };
  assert.strictEqual(app.leaveTaskView(), false);
  assert.ok(status.textContent.startsWith("Wait for the current step"), "the wait was silent");
}
// a revise link that also carries nominate keeps its coordinates
{
  const loaded = branchPortal();
  loaded.window.location.href = "https://example.org/apps/regions/nz/verification.html?batch=nz-test&revise=1&nominate=1&lat=-41.2&lng=174.7";
  const url = new URL(loaded.app.detailedEntryUrl());
  assert.strictEqual(url.searchParams.get("lat"), "-41.2", "the revise link lost its coordinates");
}
// a stale promised-files reminder is not asked about on another pane
{
  const loaded = branchPortal();
  const { app, window: win } = loaded;
  app.pendingEvidenceAttachTaskId = "task_old";
  app.selectedTask = { properties: { task_id: "task_new" } };
  win.confirm = () => { throw new Error("asked about another place's files"); };
  assert.strictEqual(app.leaveTaskView(), true);
}

// a record written after the form was gone (every value empty) is not kept
// work; a saved name, or any value including a default, is
{
  const absent = {
    currentStatus: "", observationBasis: "", observedOn: "", sourceTitle: "", sourceReference: "", sourceId: "",
    sourceLocator: "", saveSourceToRegister: false, denominationRaw: "", denominationLabelBasis: "unknown", directObservation: "",
    uncertaintyNote: "", privacyFlag: "", flagForDiscussion: false, discussionNote: "", hasEvidenceFiles: false,
  };
  for (const [label, record, expected] of [
    ["a record written after the form was gone", { values: absent, extra: {} }, false],
    ["a saved place name", { values: absent, extra: { name: "St Mary" } }, true],
    ["a privacy choice", { values: { ...absent, privacyFlag: "restricted" } }, true],
    ["an observation date", { values: { ...absent, observedOn: "2026-10-14" } }, true],
  ]) {
    const loaded = branchPortal({ storage: { [draftKey]: JSON.stringify(record) } });
    assert.strictEqual(loaded.app.keptRapidDraft(), expected, `${label}: wrong reading`);
  }
}
// an untouched select with no option marked selected does not count as changed
{
  const loaded = branchPortal();
  const { app, document } = loaded;
  document.querySelectorAll = selector => (selector.includes("#detailPanel select")
    ? [{ tagName: "SELECT", type: "select-one", options: [{ selected: true, defaultSelected: false }, { selected: false, defaultSelected: false }] }]
    : []);
  assert.strictEqual(app.detailPaneTextTyped(), false, "the browser's implicit choice counted as a change");
}

// an expanded optional section on a blank card is not kept work
{
  const loaded = branchPortal();
  const { app } = loaded;
  const blank = app.occupancyBlankSegment({ referenceDate: "", referenceDateFromParent: true });
  loaded.storage.setItem(periodsKey, JSON.stringify({ segments: [{ ...blank, id: "segment_1", moreOpen: true }], sameSource: false }));
  assert.strictEqual(app.keptRapidPeriods(), false, "an opened section counted as kept work");
}
// ending a stale sign-in signs the client out too
{
  const loaded = branchPortal();
  const { app } = loaded;
  let signedOut = 0;
  app.backend = { signedIn: false, signOut: () => { signedOut += 1; } };
  app.renderBackendPanel = () => {};
  assert.strictEqual(app.endStaleSignIn(), true);
  assert.strictEqual(signedOut, 1, "the client kept the expired session");
  assert.strictEqual(app.backendUser, null);
}

// leaving a place does not delete drafts the portal keeps on this device
{
  const loaded = branchPortal();
  const { app, window: win } = loaded;
  app.selectedTask = { properties: { task_id: "task_5" } };
  app.formDirty = true;
  app.formDirtyTaskId = "task_5";
  const dropped = [];
  app.deleteFormSnapshot = taskId => dropped.push(["snapshot", taskId]);
  app.clearGuidedPeriods = taskId => dropped.push(["periods", taskId]);
  app.renderInitialDetail = () => {};
  win.confirm = () => true;
  assert.strictEqual(app.leaveTaskView(), true);
  assert.deepStrictEqual(dropped, [], "leaving a place deleted a device draft");
}

// a pending autosave from a form that has left the page does not overwrite
// the kept draft
{
  const loaded = branchPortal({ storage: { "powRapidDraft:NZ:task_5": JSON.stringify({ values: { directObservation: "Service on Sunday" } }) } });
  const { app, element, context } = loaded;
  const listeners = {};
  const form = element("taskRapidCurrentForm", {
    isConnected: true,
    addEventListener(type, fn) { (listeners[type] = listeners[type] || []).push(fn); },
    querySelectorAll: () => [],
  });
  let timer = null;
  loaded.window.setTimeout = fn => { timer = fn; return 1; };
  loaded.window.clearTimeout = () => {};
  app.markFormDirty = () => {};
  app.updateRapidSourceFields = () => {};
  app.updateRapidDiscussionFields = () => {};
  try {
    app.bindRapidObservationForm("task", { props: { task_id: "task_5" } });
  } catch (error) {
    // later bindings need more of the page; the autosave is bound first
  }
  assert.ok(listeners.input?.length, "the autosave was not bound");
  listeners.input[0]({ target: null });
  assert.ok(timer, "no autosave was scheduled");
  // attached, the same timer saves the form
  timer();
  assert.ok(JSON.parse(loaded.storage.getItem("powRapidDraft:NZ:task_5")).saved_at, "an attached form did not save");
  loaded.storage.setItem("powRapidDraft:NZ:task_5", JSON.stringify({ values: { directObservation: "Service on Sunday" } }));
  listeners.input[0]({ target: null });
  form.isConnected = false;
  timer();
  assert.strictEqual(loaded.storage.getItem("powRapidDraft:NZ:task_5"), JSON.stringify({ values: { directObservation: "Service on Sunday" } }), "a detached form overwrote the kept draft");
}

console.log("map-pin-nomination-dom tests passed");
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
