// deep-time stage 1 on the evidence write and review routes, against the
// in-memory handler harness, and the shared date checks: edits of submitted
// records, task binding, first submissions, decided rows, date members,
// years before 1000, timestamps and task country on import
import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";

import { world } from "./testing/exportWorld.node-test.mjs";

const evidence = await import("./evidence.ts");
const { assertFunctionChain } = await import("./lib/functionChain.ts");
const { assertPlaceLinks } = await import("./lib/identityLinks.ts");
const { assertIdentityFindingShape } = await import("./lib/identityFindings.ts");
const { sourceDateDay, validateAgentReviewBundle } = await import("./lib/agentIntake.ts");
const reviews = await import("./reviews.ts");
const { deriveFunctions } = await import("./lib/functionChain.ts");
const { legalStandingForYear } = await import("./lib/historicalClaims.ts");
const { assertIdentityFindings } = await import("./lib/identityFindings.ts");
const tasksModule = await import("./tasks.ts");

const VU = { country_code: "VU", target_years: [1989, 1999, 2009, 2020], geometry: { type: "Point", coordinates: [168.32, -17.74] } };

// a guided record from a directory, with a lifecycle date; no real place
function guided(overrides = {}) {
  return {
    observation_contract_version: "guided_observation_v1",
    source_type: "denominational_directory",
    source_title: "Mission yearbook",
    source_url_or_file: "https://example.org/yearbook",
    action: "confirm_current_record",
    evidence_note: "The yearbook records the founding of the station.",
    lifecycle_event: "first_seen",
    lifecycle_date: "1700",
    lifecycle_date_precision: "year",
    privacy_flag: "clear",
    licence_flag: "needs_review",
    ...overrides,
  };
}

async function setup() {
  const w = world();
  const ra = await w.addUser("ra-subject", ["ra"]);
  const curator = await w.addUser("curator-subject", ["curator"]);
  const service = await w.addUser("service-subject", ["service"]);
  const reviewer = await w.addUser("reviewer-subject", ["reviewer"]);
  await w.addTask({ task_id: "task-vu-1", ...VU, assigned_to: ra._id });
  await w.addTask({ task_id: "task-vu-2", ...VU, assigned_to: ra._id });
  return { w, ra, curator, service, reviewer };
}

const save = (w, user, draftId, draft, taskId = "task-vu-1") => evidence.saveEvidenceDraftHandler(w.as(user), { taskId, evidenceDraftId: draftId, draft });
const submit = (w, user, draftId) => evidence.submitEvidenceDraftHandler(w.as(user), { evidenceDraftId: draftId });
const withdraw = (w, user, draftId) => evidence.withdrawEvidenceDraft._handler(w.as(user), { evidenceDraftId: draftId });

function spreadsheet(w, user, drafts) {
  return evidence.importSubmittedEvidenceDrafts._handler(w.as(user), {
    batch: { batch_id: "sheet-1", country_code: "VU", source_kind: "spreadsheet_submission", target_years: VU.target_years },
    tasks: [],
    drafts,
  });
}

test("edit recheck: changing only the source type re-reads an unchanged date as a capture date", async () => {
  const { w, ra, reviewer } = await setup();
  await save(w, ra, "d1", guided({ source_date_or_capture_date: "0920", confirmed_dates: [{ date: "0920", confirmed_by: "contributor" }] }));
  await submit(w, ra, "d1");
  const versions = w.rows.evidence_versions.length;
  await assert.rejects(
    save(w, reviewer, "d1", guided({ source_type: "field_observation", source_date_or_capture_date: "0920" })),
    /from 1000 to 2100 for an observation or capture date/,
  );
  assert.equal(w.row("evidence_drafts", "evidence_draft_id", "d1").source_type, "denominational_directory");
  assert.equal(w.rows.evidence_versions.length, versions);
});

test("edit recheck: replacing the confirmation list re-checks the date that loses its entry", async () => {
  const { w, ra, reviewer } = await setup();
  const both = [{ date: "0731", confirmed_by: "contributor" }, { date: "1590", confirmed_by: "contributor" }];
  await save(w, ra, "d1", guided({ source_date_or_capture_date: "0731", lifecycle_date: "1590", confirmed_dates: both }));
  await submit(w, ra, "d1");
  await assert.rejects(
    save(w, reviewer, "d1", guided({ source_date_or_capture_date: "0731", lifecycle_date: "1590", confirmed_dates: [{ date: "0731", confirmed_by: "contributor" }] })),
    /lifecycle date 1590 is earlier than 1600/,
  );
  assert.deepEqual(w.row("evidence_drafts", "evidence_draft_id", "d1").confirmed_dates, both);
});

test("edit recheck: an edit that keeps every date, purpose and confirmation is not re-checked", async () => {
  const { w, ra, reviewer } = await setup();
  const both = [{ date: "0731", confirmed_by: "contributor" }, { date: "1590", confirmed_by: "contributor" }];
  await save(w, ra, "d1", guided({ source_date_or_capture_date: "0731", lifecycle_date: "1590", confirmed_dates: both }));
  await submit(w, ra, "d1");
  await save(w, reviewer, "d1", guided({ source_type: "official_register", source_date_or_capture_date: "0731", lifecycle_date: "1590", evidence_note: "The yearbook records the station's founding." }));
  assert.deepEqual(w.row("evidence_drafts", "evidence_draft_id", "d1").confirmed_dates, both);
});

test("task binding: a spreadsheet re-import cannot move evidence to another task", async () => {
  const { w, service } = await setup();
  await spreadsheet(w, service, [{ task_id: "task-vu-1", evidence_draft_id: "s1", draft: guided() }]);
  await assert.rejects(
    spreadsheet(w, service, [{ task_id: "task-vu-2", evidence_draft_id: "s1", draft: { lifecycle_date: "1650" } }]),
    /belongs to another task/,
  );
  const row = w.row("evidence_drafts", "evidence_draft_id", "s1");
  assert.equal(row.task_id, "task-vu-1");
  assert.equal(row.lifecycle_date, "1700");
});

test("withdrawal: a draft withdrawn before it was submitted meets every check when submitted", async () => {
  const { w, ra } = await setup();
  await save(w, ra, "d1", guided({ lifecycle_date: "1590" }));
  await assert.rejects(submit(w, ra, "d1"), /lifecycle date 1590 is earlier than 1600/);
  await withdraw(w, ra, "d1");
  await assert.rejects(submit(w, ra, "d1"), /lifecycle date 1590 is earlier than 1600/);
  assert.equal(w.row("evidence_drafts", "evidence_draft_id", "d1").draft_status, "withdrawn");
});

test("withdrawal: a submitted record withdrawn and submitted again is not re-checked", async () => {
  const { w, ra } = await setup();
  await save(w, ra, "d1", guided());
  await submit(w, ra, "d1");
  await withdraw(w, ra, "d1");
  await submit(w, ra, "d1");
  assert.equal(w.row("evidence_drafts", "evidence_draft_id", "d1").draft_status, "submitted");
});

test("partial re-import: the check before stage 1 reads the purpose and confirmation the patch keeps", async () => {
  const { w, service } = await setup();
  await spreadsheet(w, service, [{ task_id: "task-vu-1", evidence_draft_id: "s1", draft: guided({ source_date_or_capture_date: "0731", confirmed_dates: [{ date: "0731", confirmed_by: "curator" }] }) }]);
  const partial = guided({ source_date_or_capture_date: "0731" });
  delete partial.source_type;
  const result = await spreadsheet(w, service, [{ task_id: "task-vu-1", evidence_draft_id: "s1", draft: partial }]);
  assert.equal(result.drafts.updated, 1);
  const row = w.row("evidence_drafts", "evidence_draft_id", "s1");
  assert.equal(row.source_type, "denominational_directory");
  assert.deepEqual(row.confirmed_dates, [{ date: "0731", confirmed_by: "curator" }]);
});

test("final rows: a decided spreadsheet row still meets the column contract", async () => {
  const { w, service } = await setup();
  await w.addDraft({ evidence_draft_id: "s3", task_id: "task-vu-1", draft_status: "accepted_for_export", created_by: service._id });
  await assert.rejects(spreadsheet(w, service, [{ task_id: "task-vu-1", evidence_draft_id: "s3", draft: guided({ generated_wide_row: { fields: ["bogus"], row: {} } }) }]));
});

test("year zero: a save refuses a signed year 0000 too", async () => {
  const { w, ra } = await setup();
  await assert.rejects(save(w, ra, "d1", guided({ lifecycle_date: "-0000" })), /0000/);
  await assert.rejects(save(w, ra, "d2", guided({ source_date_or_capture_date: "-0000-01-01" })), /0000/);
});

test("date members: a chain, a place link and a finding refuse a member of another mode", () => {
  const chain = (date) => ({ contract_version: "function_chain_v1", start: { label: "Anglican", date }, changes: [] });
  assert.doesNotThrow(() => assertFunctionChain(chain({ mode: "known", date: "1900" }), "2020", 1600));
  assert.throws(() => assertFunctionChain(chain({ mode: "known", date: "1900", not_later_than: "0000" }), "2020", 1600), /does not belong to a date given as known/);
  assert.throws(() => assertFunctionChain(chain({ mode: "by", not_later_than: "1900", date: "1890" }), "2020", 1600), /does not belong to a date given as by/);
  const link = (start) => [{ link_type: "shares_precinct", other_place_ref: "n77", start }];
  assert.doesNotThrow(() => assertPlaceLinks(undefined, link({ mode: "known", date: "1920" })));
  assert.throws(() => assertPlaceLinks(undefined, link({ mode: "known", date: "1920", not_earlier_than: "0000" })), /does not belong/);
  assert.throws(() => assertPlaceLinks(undefined, link({ mode: "between", not_earlier_than: "1925", not_later_than: "1920" })), /earliest date must not be after its latest date/);
  const finding = (passage_date) => ({ passage_key: "move:1", passage_date, relation: "continues", rejected_reading: "The later worship began a new place.", account_source: "Parish history", competing: false });
  assert.doesNotThrow(() => assertIdentityFindingShape(finding({ mode: "known", date: "1960" })));
  assert.throws(() => assertIdentityFindingShape(finding({ mode: "known", date: "1960", not_earlier_than: "0000" })), /does not belong/);
});

test("agent intake: a source date is read whole before its day is taken", () => {
  assert.equal(sourceDateDay("0731"), "0731");
  assert.equal(sourceDateDay("1999-05-01T10:30:00Z"), "1999-05-01");
  assert.equal(sourceDateDay("1999-05-01T10:30+12:00"), "1999-05-01");
  assert.throws(() => sourceDateDay("0731Tgarbage"), /ISO 8601 timestamp/);
  assert.equal(sourceDateDay("1999-05-01T10:30,5Z"), "1999-05-01");
  for (const mixed of ["1999-05-01T12:3412Z", "1999-05-01T12:3456Z", "1999-05-01T1234:56Z", "1999-05-01T24:00:01Z"]) assert.throws(() => sourceDateDay(mixed), /ISO 8601 timestamp/);
  assert.equal(sourceDateDay("1999-05-01T24:00:00Z"), "1999-05-01");
  const fixture = JSON.parse(fs.readFileSync(new URL("../scripts/agent_research/fixtures/internal-review-bundle.json", import.meta.url), "utf8"));
  const bundle = structuredClone(fixture);
  Object.assign(bundle.dossier.claims[0], { date_start: null, date_end: null, date_precision: "unknown", confirmed_dates: [{ date: "0731", confirmed_by: "agent" }] });
  bundle.dossier.claims[0].source.source_date = "0731Tgarbage";
  assert.throws(() => validateAgentReviewBundle(bundle, JSON.stringify(bundle)), /source_date/);
});


test("review promotion: a decision cannot make a never-submitted draft active past the stage 1 checks", async () => {
  const { w, ra, reviewer } = await setup();
  await save(w, ra, "d1", guided());
  await submit(w, ra, "d1");
  await save(w, ra, "d2", guided({ lifecycle_date: "1590" }));
  const decide = (draftId) => reviews.recordReviewDecision._handler(w.as(reviewer), { taskId: "task-vu-1", decision: { evidence_draft_id: draftId, decision_status: "needs_more_evidence", decision_note: "Please check the date." } });
  await assert.rejects(decide("d2"), /lifecycle date 1590 is earlier than 1600/);
  assert.equal(w.row("evidence_drafts", "evidence_draft_id", "d2").draft_status, "draft");
  await decide("d1");
  assert.equal(w.row("evidence_drafts", "evidence_draft_id", "d1").draft_status, "submitted");
});

test("findings: a finding may carry its passage's own date before 1000, and no other", () => {
  const passage = { passage_key: "resumption|0920|link:a", kind: "resumption", passage_date: { mode: "known", date: "0920" }, link_ids: ["link:a"], occupancy_ids: ["s1"] };
  const finding = (passage_date) => ({ passage_key: passage.passage_key, passage_date, relation: "continues", rejected_reading: "The later worship began a new place.", account_source: "Parish history", competing: false });
  const check = (findings) => assertIdentityFindings({ passages: [passage], findings, accepting: true, identityDecision: undefined, placeLinks: [], segments: [] });
  assert.doesNotThrow(() => check([finding({ mode: "known", date: "0920" })]));
  assert.throws(() => check([finding({ mode: "known", date: "0921" })]), /must be a date as YYYY/);
  assert.throws(() => check([finding({ mode: "known", date: "0920", not_later_than: "0930" })]), /does not belong/);
});

test("final rows: a partial replay of a withdrawn spreadsheet row is skipped, read as the record it would leave", async () => {
  const { w, service, curator } = await setup();
  await spreadsheet(w, service, [{ task_id: "task-vu-1", evidence_draft_id: "s1", draft: guided({ source_date_or_capture_date: "0731", confirmed_dates: [{ date: "0731", confirmed_by: "curator" }] }) }]);
  await withdraw(w, curator, "s1");
  const partial = guided({ source_date_or_capture_date: "0731" });
  delete partial.source_type;
  const result = await spreadsheet(w, service, [{ task_id: "task-vu-1", evidence_draft_id: "s1", draft: partial }]);
  assert.equal(result.drafts.skipped_final, 1);
});

test("capture timestamps: an unversioned import reads the day of any well-formed timestamp", async () => {
  const { w, service } = await setup();
  const values = ["2020-01-01T12:34:56Z", "2020-01-01T12:34:56+00:00", "2020-01-01T12:34:56.123456Z", "2020-01-01T12:34:56,5Z", "2020-01-01T12:34:56.1234567890Z", "2020-01-01T12:34:56+1200", "2020-01-01T12:34:56+12", "2020-01-01T12:34", "2020-01-01T12:30,5Z", "2020-01-01T123456Z", "2020-01-01T24:00:00Z", "2020-01-01T24:00.0Z", "2020-01-01T2400,0Z"];
  for (const [index, value] of values.entries()) {
    const row = guided({ source_type: "field_observation", source_date_or_capture_date: value });
    delete row.observation_contract_version;
    await spreadsheet(w, service, [{ task_id: "task-vu-1", evidence_draft_id: `t${index}`, draft: row }]);
    assert.equal(w.row("evidence_drafts", "evidence_draft_id", `t${index}`).source_date_or_capture_date, value);
  }
  const garbage = guided({ source_type: "field_observation", source_date_or_capture_date: "2020-01-01Tnoon" });
  delete garbage.observation_contract_version;
  await assert.rejects(spreadsheet(w, service, [{ task_id: "task-vu-1", evidence_draft_id: "t9", draft: garbage }]), /observation or capture date/);
});

test("target years before 1000: the function and legal-standing derivations pad the year", () => {
  const chain = {
    contract_version: "function_chain_v1",
    start: { label: "Community A", date: { mode: "known", date: "0900" } },
    changes: [{ change: "denomination_changed", date: { mode: "known", date: "0920" }, label: "Community B" }],
  };
  assert.deepEqual(deriveFunctions(chain, [890, 910, 925]).map((row) => [row.target_year, row.label]), [[910, "Community A"], [925, "Community B"]]);
  const claim = { claim_kind: "legal_standing", value_code: "tolerated", earliest_supported_date: "0900", latest_supported_date: "0950", continues_through_observation: false };
  assert.equal(legalStandingForYear([claim], 925), "tolerated");
  assert.equal(legalStandingForYear([claim], 960), "not_stated");
});


test("review rejection: a never-submitted draft may be rejected, and stays unsubmitted", async () => {
  const { w, ra, reviewer } = await setup();
  await save(w, ra, "d1", guided());
  await submit(w, ra, "d1");
  await save(w, ra, "d2", guided({ lifecycle_date: "1590" }));
  await reviews.recordReviewDecision._handler(w.as(reviewer), { taskId: "task-vu-1", decision: { evidence_draft_id: "d2", decision_status: "rejected", decision_note: "The date is wrong." } });
  assert.equal(w.row("evidence_drafts", "evidence_draft_id", "d2").draft_status, "rejected");
  // a later submission of it is still its first
  await assert.rejects(submit(w, ra, "d2"), /lifecycle date 1590 is earlier than 1600/);
});

test("findings: a finding may carry its passage's stored date or an undated move's fallback, a legacy member included", () => {
  const first = { passage_key: "resumption|0910|link:a", kind: "resumption", passage_date: { mode: "known", date: "0910" }, link_ids: ["link:a"], occupancy_ids: ["s0"] };
  const moved = { passage_key: "move|moved_from|n77", kind: "move", passage_date: { mode: "known", date: "0905" }, link_ids: [], occupancy_ids: [] };
  const legacy = { passage_key: "community_change|chain|1920|Community B", kind: "community_change", passage_date: { mode: "known", date: "1920", not_later_than: "0000" }, link_ids: [], occupancy_ids: [] };
  const finding = (passage, passage_date) => ({ passage_key: passage.passage_key, passage_date, relation: "continues", rejected_reading: "The later worship began a new place.", account_source: "Parish history", competing: false });
  const check = (findings) => assertIdentityFindings({ passages: [first, moved, legacy], findings, accepting: false, identityDecision: undefined, placeLinks: [{ link_type: "moved_from", other_place_ref: "n77" }], segments: [] });
  assert.doesNotThrow(() => check([finding(moved, { mode: "known", date: "0910" })]));
  assert.doesNotThrow(() => check([finding(legacy, legacy.passage_date)]));
  assert.throws(() => check([finding(moved, { mode: "known", date: "0911" })]), /must be a date as YYYY/);
  assert.throws(() => check([finding(legacy, { mode: "known", date: "1920", not_later_than: "1930" })]), /does not belong/);
  // the exception reads the stored object exactly: padding or an added empty member is another date
  assert.throws(() => check([finding(first, { mode: "known", date: " 0910 " })]), /must be a date as YYYY/);
  assert.throws(() => check([finding(first, { mode: "known", date: "0910", not_later_than: "" })]), /does not belong/);
});

const vuTask = (task_id, country_code = "VU") => ({ task_id, batch_id: "sheet-1", country_code, task_type: "verify_existing_site", priority: "medium", status: "needs_review", target_years: VU.target_years, name: "Test place of worship", task_brief: "Check it.", geometry: VU.geometry });

test("a spreadsheet import cannot move an existing task to another country", async () => {
  const { w, service } = await setup();
  const imported = (tasks) => evidence.importSubmittedEvidenceDrafts._handler(w.as(service), {
    batch: { batch_id: "sheet-1", country_code: "VU", source_kind: "spreadsheet_submission", target_years: VU.target_years },
    tasks,
    drafts: [],
  });
  await assert.rejects(imported([vuTask("task-vu-1", "UK")]), /belongs to VU; an import cannot move it to UK/);
  assert.equal(w.row("tasks", "task_id", "task-vu-1").country_code, "VU");
  assert.deepEqual((await imported([vuTask("task-vu-1")])).tasks, { inserted: 0, updated: 1 });
  assert.deepEqual((await imported([vuTask("task-uk-new", "UK")])).tasks, { inserted: 1, updated: 0 });
});

test("a static-map task upsert cannot move an existing task to another country", async () => {
  const { w, service } = await setup();
  const upsert = (tasks) => tasksModule.upsertTasksFromStaticMap._handler(w.as(service), {
    batch: { batch_id: "static-1", country_code: "VU", source_kind: "static_map", target_years: VU.target_years },
    tasks,
  });
  await assert.rejects(upsert([vuTask("task-vu-1", "CZ")]), /belongs to VU; an import cannot move it to CZ/);
  // the same country in another letter case is the same country, stored as the import writes it
  w.row("tasks", "task_id", "task-vu-1").country_code = "vu";
  assert.equal((await upsert([vuTask("task-vu-1", "VU")])).updated, 1);
  assert.equal(w.row("tasks", "task_id", "task-vu-1").country_code, "VU");
  assert.equal(w.row("tasks", "task_id", "task-vu-1").country_code, "VU");
  assert.equal((await upsert([vuTask("task-vu-1")])).updated, 1);
  assert.equal((await upsert([vuTask("task-cz-new", "CZ")])).inserted, 1);
});

test("a draft rejected before it was ever submitted, under the earlier rules, meets every check when submitted", async () => {
  const { w, ra } = await setup();
  await save(w, ra, "d1", guided({ lifecycle_date: "1590" }));
  // the state an earlier review decision left: rejected, with no version, and
  // a decision but no submission in its history
  w.row("evidence_drafts", "evidence_draft_id", "d1").draft_status = "rejected";
  w.rows.task_events.push({ _id: "task_events_legacy", event_id: "legacy", task_id: "task-vu-1", event_type: "review_decided", evidence_draft_id: "d1", occurred_at: 1, actor_role: "reviewer" });
  await assert.rejects(submit(w, ra, "d1"), /lifecycle date 1590 is earlier than 1600/);
});

test("a record with neither a version nor a submission event meets every check, whatever its status", async () => {
  const { w, ra, reviewer, service } = await setup();
  await save(w, ra, "d1", guided({ lifecycle_date: "1590" }));
  const row = w.row("evidence_drafts", "evidence_draft_id", "d1");
  // the state an earlier needs-more-evidence decision left: active, never submitted
  row.draft_status = "submitted";
  await assert.rejects(submit(w, ra, "d1"), /lifecycle date 1590 is earlier than 1600/);
  await assert.rejects(save(w, reviewer, "d1", guided({ lifecycle_date: "1590", evidence_note: "A note only." })), /lifecycle date 1590 is earlier than 1600/);
  await assert.rejects(spreadsheet(w, service, [{ task_id: "task-vu-1", evidence_draft_id: "d1", draft: { evidence_note: "A note only." } }]), /lifecycle date 1590 is earlier than 1600/);
  assert.equal(w.rows.evidence_versions.length, 0);
});

test("an imported nomination left as a draft is not a submission", async () => {
  const { w, ra } = await setup();
  await save(w, ra, "d1", guided({ lifecycle_date: "1590" }));
  w.rows.task_events.push({ _id: "task_events_imp", event_id: "imp", task_id: "task-vu-1", event_type: "imported", new_status: "draft_saved", evidence_draft_id: "d1", occurred_at: 1, actor_role: "service" });
  await withdraw(w, ra, "d1");
  await assert.rejects(submit(w, ra, "d1"), /lifecycle date 1590 is earlier than 1600/);
});

test("a submitted record without a version, rejected and submitted again, keeps its replay", async () => {
  const { w, ra } = await setup();
  await save(w, ra, "d1", guided());
  await submit(w, ra, "d1");
  const row = w.row("evidence_drafts", "evidence_draft_id", "d1");
  // a record submitted before evidence versions: its history holds the
  // submission event alone
  w.rows.evidence_versions.splice(0, w.rows.evidence_versions.length);
  assert.ok(w.rows.task_events.some((event) => event.evidence_draft_id === "d1" && event.event_type === "submitted_for_review"));
  delete row.evidence_version_hash;
  row.draft_status = "rejected";
  row.lifecycle_date = "1590";
  await submit(w, ra, "d1");
  assert.equal(row.draft_status, "submitted");
});

test("a record made active without a submission meets the stage 1 checks before it is restored", async () => {
  const { w, ra, curator } = await setup();
  await save(w, ra, "d1", guided({ lifecycle_date: "1590" }));
  const row = w.row("evidence_drafts", "evidence_draft_id", "d1");
  // an earlier decision made it active without a submission; it is then withdrawn
  row.draft_status = "submitted";
  await withdraw(w, ra, "d1");
  await assert.rejects(evidence.restoreEvidenceDraft._handler(w.as(curator), { evidenceDraftId: "d1", reason: "Restoring the record for review." }), /lifecycle date 1590 is earlier than 1600/);
  assert.equal(row.draft_status, "withdrawn");
});

test("a version written by a review, a period set or a migration is not a submission", async () => {
  const { w, ra } = await setup();
  await save(w, ra, "d1", guided({ lifecycle_date: "1590" }));
  const row = w.row("evidence_drafts", "evidence_draft_id", "d1");
  row.draft_status = "submitted";
  for (const kind of ["reviewer_edit", "occupancy_set_recorded", "migration_copy"]) {
    w.rows.evidence_versions.push({ _id: `evidence_versions_${kind}`, evidence_draft_id: "d1", version_kind: kind, version_index: w.rows.evidence_versions.length });
  }
  row.evidence_version_hash = "sha256:" + "0".repeat(64);
  await assert.rejects(submit(w, ra, "d1"), /lifecycle date 1590 is earlier than 1600/);
});

test("only an undated moved_from link's finding may take the portal's fallback date", () => {
  const first = { passage_key: "community_change|chain|0920|Community B", kind: "community_change", passage_date: { mode: "known", date: "0920" }, link_ids: [], occupancy_ids: [] };
  const moved = { passage_key: "move|moved_from|n77", kind: "move", passage_date: { mode: "known", date: "1960" }, link_ids: [], occupancy_ids: [] };
  const finding = (passage, passage_date) => ({ passage_key: passage.passage_key, passage_date, relation: "continues", rejected_reading: "The later worship began a new place.", account_source: "Parish history", competing: false });
  const check = (placeLinks) => assertIdentityFindings({ passages: [first, moved], findings: [finding(moved, { mode: "known", date: "0920" })], accepting: false, identityDecision: undefined, placeLinks, segments: [] });
  assert.throws(() => check([{ link_type: "moved_from", other_place_ref: "n77", start: { mode: "known", date: "1960" } }]), /must be a date as YYYY/);
  assert.doesNotThrow(() => check([{ link_type: "moved_from", other_place_ref: "n77" }]));
});

test("a first submission whose content matches a version a review wrote is recorded as a submission", async () => {
  const { w, ra, reviewer } = await setup();
  await save(w, ra, "d1", guided());
  const row = w.row("evidence_drafts", "evidence_draft_id", "d1");
  // an earlier decision made it active without a submission; a reviewer's note-only save then versioned it
  row.draft_status = "submitted";
  await save(w, reviewer, "d1", guided({ evidence_note: "The yearbook records the station's founding." }));
  const result = await evidence.submitEvidenceDraftHandler(w.as(ra), { evidenceDraftId: "d1" });
  assert.equal(result.deduped, false);
  assert.ok(w.rows.task_events.some((event) => event.evidence_draft_id === "d1" && event.event_type === "submitted_for_review"));
});

test("a review or derivation version of a never-submitted record meets the stage 1 checks", async () => {
  const { w, ra, reviewer } = await setup();
  await save(w, ra, "d1", guided({ lifecycle_date: "1590" }));
  const row = w.row("evidence_drafts", "evidence_draft_id", "d1");
  row.draft_status = "submitted";
  const { recordEvidenceVersion } = await import("./evidenceVersions.ts");
  await assert.rejects(recordEvidenceVersion(w.as(reviewer), { draftRowId: row._id, actor: reviewer, kind: "reviewer_derivation_decision", now: Date.now() }), /lifecycle date 1590 is earlier than 1600/);
  assert.equal(w.rows.evidence_versions.length, 0);
});

test("a stored parent date the earlier check accepts stays a claim's reference date", async () => {
  const { historicalClaimReferenceDate } = await import("./lib/historicalClaims.ts");
  assert.equal(historicalClaimReferenceDate("2101-01-01", "2026-12-02").referenceDateBasis, "parent_evidence_date");
  assert.equal(historicalClaimReferenceDate("0731", "2026-12-02").referenceDateBasis, "claim_recorded_date");
  assert.equal(historicalClaimReferenceDate("0731", "2026-12-02", [{ date: "0731", confirmed_by: "curator" }]).referenceDateBasis, "parent_evidence_date");
  // a stored full date the earlier check accepted stays the reference
  assert.equal(historicalClaimReferenceDate("0731-05-01", "2026-12-02").referenceDateBasis, "parent_evidence_date");
  assert.equal(historicalClaimReferenceDate("0731-05", "2026-12-02").referenceDateBasis, "claim_recorded_date");
});

test("a period request on another contributor's record is refused for ownership before any date is read", async () => {
  const { w, ra, curator } = await setup();
  await save(w, ra, "d1", guided({ lifecycle_date: "1590" }));
  w.row("evidence_drafts", "evidence_draft_id", "d1").draft_status = "submitted";
  w.row("tasks", "task_id", "task-vu-1").status = "needs_review";
  const occupancies = await import("./occupancies.ts");
  await assert.rejects(
    occupancies.submitOccupanciesHandler(w.as(curator), { clientSubmissionId: "33333333-3333-4333-8333-333333333333", taskId: "task-vu-1", parentEvidenceDraftId: "d1", segments: [] }),
    (error) => /Only the investigator who submitted/.test(error.message) && !/1590/.test(error.message),
  );
});

test("a submission receipt alone records a submission", async () => {
  const { w, ra } = await setup();
  await save(w, ra, "d1", guided({ lifecycle_date: "1590" }));
  const row = w.row("evidence_drafts", "evidence_draft_id", "d1");
  row.draft_status = "submitted";
  w.rows.evidence_submission_receipts.push({ _id: "receipts_1", submission_key: `submit:${ra._id}:token`, route: "submit", task_id: "task-vu-1", evidence_draft_id: "d1", object_hash: "x", content_hash: "y", version_created: false, created_by: ra._id, recorded_at: 1 });
  await submit(w, ra, "d1");
  assert.equal(row.draft_status, "submitted");
});

test("a save naming another contributor's record is refused for ownership before any date is compared", async () => {
  const { w, ra } = await setup();
  const other = await w.addUser("ra-other", ["ra"]);
  await w.addTask({ task_id: "task-open-1", ...VU });
  await w.addTask({ task_id: "task-open-2", ...VU });
  await save(w, ra, "d1", guided({ lifecycle_date: "1700" }), "task-open-1");
  for (const draft of [guided({ lifecycle_date: "0000" }), guided()]) {
    await assert.rejects(save(w, other, "d1", draft, "task-open-2"), /belongs to another user/);
  }
});

test("a capture source type stored with spaces or capitals keeps its date an observation date", async () => {
  const { w, ra } = await setup();
  for (const [index, source_type] of ["street_imagery ", "STREET_IMAGERY", "Street_Imagery"].entries()) {
    await save(w, ra, `d${index}`, guided({ source_type, source_date_or_capture_date: "0920", confirmed_dates: [{ date: "0920", confirmed_by: "contributor" }] }));
    await assert.rejects(submit(w, ra, `d${index}`), /from 1000 to 2100 for an observation or capture date/);
  }
});

test("a country code re-imported with spaces keeps the country's floor", async () => {
  const { w, ra, service } = await setup();
  await w.addTask({ task_id: "task-cz-open", country_code: "CZ", target_years: [2021] });
  await tasksModule.upsertTasksFromStaticMap._handler(w.as(service), {
    batch: { batch_id: "static-cz", country_code: "CZ", source_kind: "static_map", target_years: [2021] },
    tasks: [{ ...vuTask("task-cz-open", " CZ "), target_years: [2021] }],
  });
  await save(w, ra, "c1", guided({ lifecycle_date: "1200" }), "task-cz-open");
  await submit(w, ra, "c1");
});

test("a documentary date before 1000 cannot rest on a cited imagery source", async () => {
  const { w, ra } = await setup();
  w.rows.sources.push({ _id: "sources_1", source_id: "src-imagery", source_type: "street_imagery", status: "active", title: "Street imagery" });
  await assert.rejects(save(w, ra, "d1", guided({ source_id: "src-imagery", source_date_or_capture_date: "0920", confirmed_dates: [{ date: "0920", confirmed_by: "contributor" }] })), /cited source is imagery or a field observation/);
  // a draft saved before the check (an earlier save route) meets it on submission, review or restoration
  await save(w, ra, "d2", guided({ source_date_or_capture_date: "0920", confirmed_dates: [{ date: "0920", confirmed_by: "contributor" }] }));
  const row = w.row("evidence_drafts", "evidence_draft_id", "d2");
  row.source_id = "src-imagery";
  await assert.rejects(submit(w, ra, "d2"), /cited source is imagery or a field observation/);
  row.draft_status = "submitted";
  await withdraw(w, ra, "d2");
  await assert.rejects(evidence.restoreEvidenceDraft._handler(w.as(ra), { evidenceDraftId: "d2", reason: "Restoring the record for review." }), /cited source is imagery or a field observation/);
  assert.equal(w.rows.evidence_versions.length, 0);
});

test("a confirmation added to a source date that cites imagery meets the cited-source check", async () => {
  const { w, ra, curator } = await setup();
  w.rows.sources.push({ _id: "sources_2", source_id: "src-street", source_type: "street_imagery", status: "active", title: "Street imagery" });
  await save(w, ra, "d1", guided({ source_date_or_capture_date: "0920-05-01" }));
  await submit(w, ra, "d1").catch(() => {});
  const row = w.row("evidence_drafts", "evidence_draft_id", "d1");
  // a record submitted under the earlier rules, citing imagery
  row.source_id = "src-street";
  row.draft_status = "submitted";
  w.rows.task_events.push({ _id: "task_events_d1s", event_id: "d1s", task_id: "task-vu-1", event_type: "submitted_for_review", evidence_draft_id: "d1", occurred_at: 1, actor_role: "ra" });
  await assert.rejects(save(w, curator, "d1", guided({ source_date_or_capture_date: "0920-05-01", confirmed_dates: [{ date: "0920-05-01", confirmed_by: "curator" }] })), /cited source is imagery or a field observation/);
  // a note-only edit still saves
  await save(w, curator, "d1", guided({ source_date_or_capture_date: "0920-05-01", evidence_note: "A note only." }));
  // a source date stored as a timestamp is read by its day
  delete row.observation_contract_version;
  row.source_date_or_capture_date = "0920-05-01T12:00:00Z";
  const legacy = guided({ source_date_or_capture_date: "0920-05-01T12:00:00Z", evidence_note: "A note only.", confirmed_dates: [{ date: "0920-05-01", confirmed_by: "curator" }] });
  delete legacy.observation_contract_version;
  await assert.rejects(save(w, curator, "d1", legacy), /cited source is imagery or a field observation/);
});

test("a decided spreadsheet row under another task is skipped, and the batch goes on", async () => {
  const { w, service } = await setup();
  await w.addDraft({ evidence_draft_id: "s9", task_id: "task-vu-1", draft_status: "accepted_for_export", created_by: service._id });
  const result = await spreadsheet(w, service, [{ task_id: "task-vu-2", evidence_draft_id: "s9", draft: guided() }, { task_id: "task-vu-2", evidence_draft_id: "s10", draft: guided() }]);
  assert.equal(result.drafts.skipped_final, 1);
  assert.equal(result.drafts.inserted, 1);
});
