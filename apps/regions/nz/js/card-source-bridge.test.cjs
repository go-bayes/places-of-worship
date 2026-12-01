// a bridge joins two records of one community that rest on different
// sources. the contributor form gives each card its own source when it
// differs from the periods' source, so the payload the form actually sends
// carries two sources and the gap between them is bridgeable; a reload
// brings each card's own source back
const assert = require("node:assert/strict");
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
const sourceDate = { value: "2026-09" };
const elements = new Map();
const element = (id, extra = {}) => {
  const item = { id, value: "", hidden: true, textContent: "", classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } }, ...extra };
  elements.set(id, item);
  return item;
};
const document = {
  getElementById(id) { return id === "sourceDateInput" ? sourceDate : elements.get(id) || null; },
};
const window = {
  __POW_TEST_NO_BOOTSTRAP__: true,
  location: { search: "", pathname: "/apps/regions/nz/verification.html" },
  localStorage,
  sessionStorage: localStorage,
  PowRapidEntry: { secureSubmissionId: () => "11111111-1111-4111-8111-111111111111", localIsoDate: () => "2026-09-09" },
};
const context = vm.createContext({
  window, document, localStorage, sessionStorage: localStorage,
  URLSearchParams, Map, Set, Date, Number, String, Boolean, Object, Array, Math, JSON, RegExp, Intl, console, setTimeout, clearTimeout,
});
for (const file of ["status-vocabulary.js", "occupancy-contract.js", "function-chain-contract.js", "task-presentation.js", "verification-map.js"]) {
  vm.runInContext(fs.readFileSync(path.join(__dirname, file), "utf8"), context, { filename: file });
}

const app = Object.create(window.NzVerificationMap.prototype);
app.backendUser = { _id: "user_1" };
app.backend = { user: app.backendUser };
app.guidedPeriodsByTaskId = new Map();
app.occupancyTaskPoint = () => ({ latitude: -43.29, longitude: 172.53 });
// the cards host and the chain block are present in the dom, so the form
// reads them back; nothing in the chain block was typed
element("guidedPeriodsCards", { querySelectorAll: () => [] });
element("guidedFunctionChain", { querySelector: () => null, querySelectorAll: () => [] });

const evidence = {
  action: "confirmed_active",
  assessmentConfidence: "0.9",
  sourceType: "denominational_directory",
  sourceTitle: "Parish history page",
  sourceUrl: "https://example.org/parish-history",
  sourceDate: "2026-09",
  note: "A founding and a later directory entry.",
  uncertaintyNote: "",
  privacyFlag: "clear",
};

const state = app.guidedPeriodsState("task_bridge");
state.provenance.confidence = "moderate";
Object.assign(state.segments[0], { startDate: "1900", startBasis: "building_dedication", endMode: "known", endDate: "1910", endBasis: "last_record", coverage: "throughout" });
state.segments.push({ ...state.segments[0], startDate: "1930", startBasis: "first_record", endMode: "still_active", stillActiveAsof: "2026-09", endDate: "", endBasis: "", coverage: "throughout" });

// one shared source: the two cards cite the same record, so no bridge
const shared = app.guidedPeriodsSubmission("task_bridge", evidence);
assert.equal(shared.segments.length, 2);
assert.equal(shared.segments[0].source_reference, shared.segments[1].source_reference);
assert.equal(window.PowOccupancy.bridgeableGaps(state.segments.map(segment => ({ ...segment, sourceTitle: evidence.sourceTitle, sourceReference: evidence.sourceUrl }))).length, 0);

// the later card names its own record: the payload carries both sources
state.segments[1].cardSourceTitle = "Church directory, 1930";
state.segments[1].cardSourceReference = "https://example.org/directory-1930";
const submitted = app.guidedPeriodsSubmission("task_bridge", evidence);
assert.equal(submitted.segments[0].source_reference, "https://example.org/parish-history");
assert.equal(submitted.segments[1].source_reference, "https://example.org/directory-1930");
assert.equal(submitted.segments[1].source_title, "Church directory, 1930");
assert.ok(!JSON.stringify(submitted).includes("cardSource"), "the form's own field names are not sent");

// the cards as the server reads them back from that payload
const rows = submitted.segments.map((segment, index) => ({ ...segment, claim_status: "submitted", created_by: "user_1", created_at: index, parent_evidence_draft_id: "draft_1", task_id: "task_bridge" }));
const fromRows = rows.map(row => window.PowOccupancy.segmentFromRow(row)).map((segment, index) => ({ ...segment, sourceTitle: rows[index].source_title, sourceReference: rows[index].source_reference }));
const gaps = window.PowOccupancy.bridgeableGaps(fromRows);
assert.equal(gaps.length, 1, "the gap between two differently sourced records is bridgeable");
assert.deepEqual([gaps[0].from_year, gaps[0].to_year], [1911, 1929]);

// a reload restores the later card's own source
(async () => {
  const reloaded = Object.create(window.NzVerificationMap.prototype);
  reloaded.backendUser = { _id: "user_1" };
  reloaded.backend = { listTaskOccupancies: async () => rows };
  reloaded.guidedPeriodsByTaskId = new Map();
  reloaded.latestDraftsByTaskId = new Map();
  reloaded.occupancyLinkRows = async () => [];
  reloaded.rerenderGuidedPeriods = () => {};
  await reloaded.loadGuidedPeriodsFromRows("task_bridge");
  const back = reloaded.guidedPeriodsState("task_bridge");
  assert.equal(back.segments.length, 2);
  assert.equal(back.segments[0].cardSourceReference, undefined);
  assert.equal(back.segments[1].cardSourceReference, "https://example.org/directory-1930");
  assert.equal(back.segments[1].cardSourceTitle, "Church directory, 1930");
  assert.ok(reloaded.occupancyCardHtml(back.segments[1], 1, 2, back.segments).includes('value="https://example.org/directory-1930"'));

  // the rapid route sends each card's own source too
  const rapid = Object.create(window.NzVerificationMap.prototype);
  rapid.guidedPeriodsByTaskId = new Map();
  rapid.occupancyTaskPoint = () => ({ latitude: -43.29, longitude: 172.53 });
  rapid.guidedPeriodsTouched = () => true;
  rapid.readGuidedPeriods = () => {};
  rapid.guidedChainTouched = () => false;
  rapid.persistGuidedPeriods = () => {};
  rapid.rapidValuesForPeriods = (values) => values;
  const guidedProvenance = app.guidedPeriodsProvenance("task_bridge", evidence);
  assert.ok(!guidedProvenance.problem);
  rapid.guidedPeriodsProvenance = () => guidedProvenance;
  const rapidState = rapid.guidedPeriodsState("rapid_bridge");
  rapidState.segments = state.segments.map((segment) => ({ ...segment }));
  Object.assign(rapidState.segments[0], { startBasis: "founding_stated", endBasis: "last_seen_only", endReason: "unknown" });
  Object.assign(rapidState.segments[1], { startBasis: "first_seen_only", endBasis: "unknown" });
  rapidState.provenance = { ...state.provenance };
  const plan = rapid.rapidPeriodsPlan("rapid_bridge", { observedOn: "2026-09" });
  assert.equal(plan.problem, undefined, plan.problem);
  // the plan holds the cards as the form keeps them; the payload goes later
  const twoSources = JSON.stringify(["https://example.org/parish-history", "https://example.org/directory-1930"]);
  assert.equal(JSON.stringify(plan.segments.map((segment) => segment.sourceReference)), twoSources);
  assert.equal(JSON.stringify(plan.segments.map((segment) => window.PowOccupancy.payload(segment).source_reference)), twoSources);

  // reopening a recorded place's periods from its site card restores each
  // card's own source, so saving again keeps the two sources apart
  const reopened = Object.create(window.NzVerificationMap.prototype);
  reopened.backendUser = { _id: "user_1" };
  reopened.backend = { listTaskOccupancies: async () => rows };
  reopened.latestDraftsByTaskId = new Map([["task_bridge", { evidence_draft_id: "draft_1" }]]);
  reopened.taskCanAddOccupancy = () => true;
  reopened.latestDraftForTask = () => ({ evidence_draft_id: "draft_1", source_date_or_capture_date: "2026-09" });
  reopened.occupancyLinkRows = async () => [];
  reopened.occupancyLocationSummary = () => "";
  reopened.renderOccupancyEntry = () => {};
  await reopened.openOccupancyFromRecord({ task_id: "task_bridge", name: "St Luke's" });
  assert.equal(reopened.occupancyDraft.segments[0].cardSourceReference, undefined);
  assert.equal(reopened.occupancyDraft.segments[1].cardSourceReference, "https://example.org/directory-1930");

  // a set whose cards carry different clearance, accounts and confidence
  // (recorded elsewhere, an import say) keeps each card's own values when it
  // is reloaded and saved again; restricting the set restricts every card
  const mixedRows = rows.map((row, index) => (index === 1
    ? { ...row, privacy_flag: "restricted", source_account: "A closed parish file.", confidence: "low" }
    : { ...row, privacy_flag: "clear" }));
  const mixed = Object.create(window.NzVerificationMap.prototype);
  mixed.backendUser = { _id: "user_1" };
  mixed.backend = { listTaskOccupancies: async () => mixedRows };
  mixed.guidedPeriodsByTaskId = new Map();
  mixed.latestDraftsByTaskId = new Map();
  mixed.occupancyLinkRows = async () => [];
  mixed.rerenderGuidedPeriods = () => {};
  mixed.persistGuidedPeriods = () => {};
  mixed.guidedPeriodsTouched = () => true;
  mixed.guidedChainTouched = () => false;
  await mixed.loadGuidedPeriodsFromRows("task_mixed");
  const resent = mixed.guidedPeriodsSubmission("task_mixed", evidence);
  assert.equal(JSON.stringify(resent.segments.map((segment) => [segment.privacy_flag, segment.source_account, segment.confidence])), JSON.stringify([
    ["clear", mixedRows[0].source_account, mixedRows[0].confidence],
    ["restricted", "A closed parish file.", "low"],
  ]));
  assert.ok(!JSON.stringify(resent).includes("cardProvenance"), "the form's own field names are not sent");
  mixed.guidedPeriodsState("task_mixed").provenance.privacyFlag = "restricted";
  assert.equal(JSON.stringify(mixed.guidedPeriodsSubmission("task_mixed", evidence).segments.map((segment) => segment.privacy_flag)), JSON.stringify(["restricted", "restricted"]));

  // a reloaded set whose cards carry different clearance keeps each card's
  // stored flag when the contributor saves it without touching the shared
  // clearance control, whichever card comes first; changing that control
  // applies the new choice as a floor to every card
  const reloadFlags = async (taskKey, flags) => {
    const flagRows = rows.map((row, index) => ({ ...row, privacy_flag: flags[index] }));
    const form = Object.create(window.NzVerificationMap.prototype);
    form.backendUser = { _id: "user_1" };
    form.backend = { listTaskOccupancies: async () => flagRows };
    form.guidedPeriodsByTaskId = new Map();
    form.latestDraftsByTaskId = new Map();
    form.occupancyLinkRows = async () => [];
    form.rerenderGuidedPeriods = () => {};
    form.persistGuidedPeriods = () => {};
    form.guidedPeriodsTouched = () => true;
    form.guidedChainTouched = () => false;
    await form.loadGuidedPeriodsFromRows(taskKey);
    return form;
  };
  const flagsSent = (form, taskKey) => JSON.stringify(form.guidedPeriodsSubmission(taskKey, evidence).segments.map((segment) => segment.privacy_flag));
  for (const flags of [["restricted", "clear"], ["clear", "restricted"], ["needs_review", "clear"], ["clear", "needs_review"]]) {
    const form = await reloadFlags("task_flags", flags);
    assert.equal(flagsSent(form, "task_flags"), JSON.stringify(flags), `an untouched shared clearance keeps ${flags.join(", ")}`);
    assert.ok(!JSON.stringify(form.guidedPeriodsSubmission("task_flags", evidence)).includes("loadedSharedPrivacyFlag"), "the form's own field names are not sent");
  }
  const lowered = await reloadFlags("task_lowered", ["restricted", "clear"]);
  lowered.guidedPeriodsState("task_lowered").provenance.privacyFlag = "needs_review";
  assert.equal(flagsSent(lowered, "task_lowered"), JSON.stringify(["needs_review", "needs_review"]));
  const cleared = await reloadFlags("task_cleared", ["restricted", "clear"]);
  cleared.guidedPeriodsState("task_cleared").provenance.privacyFlag = "clear";
  assert.equal(flagsSent(cleared, "task_cleared"), JSON.stringify(["clear", "clear"]));
  const raised = await reloadFlags("task_raised", ["clear", "needs_review"]);
  raised.guidedPeriodsState("task_raised").provenance.privacyFlag = "restricted";
  assert.equal(flagsSent(raised, "task_raised"), JSON.stringify(["restricted", "restricted"]));

  // the site-card route keeps each card's stored flag the same way
  const flagRows = rows.map((row, index) => ({ ...row, privacy_flag: ["restricted", "clear"][index] }));
  const siteCard = Object.create(window.NzVerificationMap.prototype);
  siteCard.backendUser = { _id: "user_1" };
  siteCard.backend = { listTaskOccupancies: async () => flagRows };
  siteCard.latestDraftsByTaskId = new Map([["task_bridge", { evidence_draft_id: "draft_1" }]]);
  siteCard.taskCanAddOccupancy = () => true;
  siteCard.latestDraftForTask = () => ({ evidence_draft_id: "draft_1", source_date_or_capture_date: "2026-09" });
  siteCard.occupancyLinkRows = async () => [];
  siteCard.occupancyLocationSummary = () => "";
  siteCard.renderOccupancyEntry = () => {};
  await siteCard.openOccupancyFromRecord({ task_id: "task_bridge", name: "St Luke's" });
  const draft = siteCard.occupancyDraft;
  const restored = draft.segments.map((segment) => ({ ...segment, ...draft.provenance, ...vm.runInContext("cardOwnProvenance", context)(segment, draft.provenance) }).privacyFlag);
  assert.equal(JSON.stringify(restored), JSON.stringify(["restricted", "clear"]));
  console.log("card source bridge: ok");
})().catch(error => { console.error(error); process.exit(1); });
