import assert from "node:assert/strict";
import fs from "node:fs";
import { registerHooks } from "node:module";
import test from "node:test";
import { fileURLToPath } from "node:url";

registerHooks({ resolve(specifier, context, nextResolve) { if (specifier.startsWith(".") && !/\.(m?[jt]s|json)$/i.test(specifier)) { for (const ext of [".js", ".ts"]) { const candidate = new URL(`${specifier}${ext}`, context.parentURL); if (fs.existsSync(fileURLToPath(candidate))) return nextResolve(candidate.href, context); } } return nextResolve(specifier, context); } });
const { recordReviewDecision, batchRecordReviewDecisions, getReviewSnapshot, listIdentityPassagesForDraft } = await import("./reviews.ts");
const { canonicalJson, sha256 } = await import("./lib/sha256.ts");
const { RESUMPTION_REFUSAL, CONTINUING_WORSHIP_REFUSAL } = await import("./lib/identityFindings.ts");
const { DEFINITION_STAMP, RULINGS } = await import("./lib/rulingRegister.generated.ts");

// an in-memory database: every index range is a set of field equalities,
// so a lookup returns the rows whose fields equal the values it names
function world({ periods = [], links = [], chain, extraTasks = [] } = {}) {
  const reviewer = { _id: "reviewer_1", auth_subject: "reviewer-subject", status: "active", roles: ["reviewer"] };
  const task = { _id: "task_row", task_id: "task_1", status: "needs_review", country_code: "NZ", matched_current_site_id: "n100", extra_opinions_required: 0, geometry: { type: "Point", coordinates: [172, -43] } };
  const draft = { _id: "draft_row", evidence_draft_id: "draft_1", task_id: "task_1", draft_status: "submitted", created_by: "ra_1", pending_occupancy_cards: [], function_chain: chain };
  const rows = {
    users: [reviewer], tasks: [task, ...extraTasks], evidence_drafts: [draft], review_decisions: [], task_events: [], agent_reviews: [], historical_claims: [],
    site_occupancies: periods.map((row, index) => ({ _id: `occ_row_${index}`, task_id: "task_1", parent_evidence_draft_id: "draft_1", claim_status: "submitted", ...row })),
    occupancy_links: links.map((row) => ({ parent_draft_id: "draft_1", task_id: "task_1", ...row })),
    derived_target_year_states: [], derived_year_locations: [], derived_target_year_functions: [], derived_state_events: [], review_snapshots: [], place_links: [], evidence_head_changes: [],
  };
  const db = {
    query(table) {
      return {
        withIndex(_index, select) {
          const eqs = [];
          const range = { eq(field, value) { eqs.push([field, value]); return range; }, gte() { return range; } };
          if (select) select(range);
          const hits = () => (rows[table] ?? []).filter((row) => eqs.every(([field, value]) => row[field] === value));
          const result = { order() { return result; }, async unique() { return hits()[0] ?? null; }, async first() { return hits()[0] ?? null; }, async take(n) { return hits().slice(0, n); }, async collect() { return hits(); } };
          return result;
        },
      };
    },
    async insert(table, value) { (rows[table] ??= []).push(value); return `${table}_${rows[table].length}`; },
    async patch(id, value) { for (const table of Object.values(rows)) { const row = table.find((candidate) => candidate._id === id); if (row) Object.assign(row, value); } },
    async get() { return null; },
  };
  return { auth: { async getUserIdentity() { return { tokenIdentifier: "reviewer-subject" }; } }, db, rows, task, draft };
}

const met = { finding: "met" };
const allMet = { c1: met, c2: met, c3: met };
const period = (row) => ({ start_mode: "known", start_basis: "first_seen_only", end_mode: "still_active", still_active_asof: "2024", end_basis: "last_seen_only", ...row });

async function decide(ctx, decision, { snapshot = true } = {}) {
  const inspected = snapshot ? await getReviewSnapshot._handler(ctx, { taskId: "task_1", evidenceDraftId: "draft_1" }) : undefined;
  return recordReviewDecision._handler(ctx, {
    taskId: "task_1",
    snapshotHash: inspected?.snapshot_hash,
    decision: { evidence_draft_id: "draft_1", decision_note: "Checked the dossier and its sources.", review_contract_version: "review_v2", ...decision },
  });
}

// desacralised in 2001, reopened in 2004 by a group that bought it
const desacralised = [
  period({ occupancy_id: "a", segment_index: 0, start_date: "1900", start_basis: "founding_stated", end_mode: "known", end_date: "2001", end_basis: "closure_stated", end_reason: "desacralised" }),
  period({ occupancy_id: "b", segment_index: 1, start_date: "2004", start_basis: "reopening_stated" }),
];

test("a sale with a rejected reading is accepted, stamped and hashed as version 2", async () => {
  const ctx = world({ periods: desacralised });
  const passages = await listIdentityPassagesForDraft._handler(ctx, { taskId: "task_1", evidenceDraftId: "draft_1" });
  assert.equal(passages.length, 1);
  assert.equal(passages[0].label, "Worship resumed, 2004");
  const finding = { passage_key: passages[0].passage_key, passage_date: passages[0].passage_date, relation: "succeeds", manner_of_passage: "sale", rejected_reading: "The buyers' worship began a new place.", account_source: "Diocesan sale record", competing: false };
  const ruled = RULINGS.find((entry) => entry.status === "ruled").ruling_id;
  await assert.rejects(decide(ctx, { decision_status: "accepted_for_export", identity_decision: "same_site", criteria_assessment: allMet, identity_findings: [{ ...finding, rejected_reading: "" }] }), /reading you set aside/);
  await assert.rejects(decide(ctx, { decision_status: "accepted_for_export", identity_decision: "same_site", criteria_assessment: allMet }), /Record an identity finding for each passage/);
  await decide(ctx, { decision_status: "accepted_for_export", identity_decision: "same_site", criteria_assessment: allMet, identity_findings: [finding], rulings_cited: [ruled] });
  const stored = ctx.rows.review_decisions[0];
  assert.equal(stored.review_contract_version, "review_v2");
  assert.equal(stored.decision_hash_version, 2);
  assert.deepEqual(stored.definition_stamp, { ...DEFINITION_STAMP });
  assert.deepEqual(stored.rulings_cited, [ruled]);
  // the stored row reproduces its hash
  const { decision_hash, decision_hash_version, review_snapshot_hash, evidence_version_hash, linked_site_ids, review_contract_version, identity_findings, criteria_assessment, rejection_kind, rulings_cited, definition_stamp, ...fields } = stored;
  fields.reviewer_user_id = String(fields.reviewer_user_id);
  const expected = sha256(canonicalJson({
    schema_version: "review-decision.v2",
    decision: { ...fields, review_contract_version, identity_findings, place_links: [], criteria_assessment, rejection_kind, rulings_cited, definition_sha256: definition_stamp.definition_sha256 },
    review_snapshot_hash,
  }));
  assert.equal(decision_hash, expected);
  assert.equal(ctx.task.status, "reviewed");
});

test("v1 payloads keep working, and v2 fields without the envelope are refused", async () => {
  const ctx = world();
  await decide(ctx, { review_contract_version: undefined, decision_status: "accepted_for_export" });
  assert.equal(ctx.rows.review_decisions[0].decision_hash_version, 1);
  assert.equal(ctx.rows.review_decisions[0].review_contract_version, undefined);
  const again = world();
  await assert.rejects(decide(again, { review_contract_version: undefined, decision_status: "rejected", rejection_kind: "data_problem" }), /need review_contract_version "review_v2"/);
  const rejected = world();
  await decide(rejected, { review_contract_version: undefined, decision_status: "rejected" }, { snapshot: false });
  assert.equal(rejected.rows.review_decisions[0].decision_hash_version, undefined);
});

test("resumed worship found uncertain is refused at acceptance; rejected or returned with the remedy", async () => {
  const ctx = world({ periods: desacralised });
  const [passage] = await listIdentityPassagesForDraft._handler(ctx, { taskId: "task_1", evidenceDraftId: "draft_1" });
  const finding = { passage_key: passage.passage_key, passage_date: passage.passage_date, relation: "uncertain", evidence_to_settle: "Parish registers for 2001 to 2004.", rejected_reading: "The returning group continues the parish.", account_source: "Local history", competing: false };
  const links = [{ link_type: "possible_continuation", other_place_ref: "n200" }];
  ctx.rows.tasks.push({ _id: "other_row", task_id: "task_2", matched_current_site_id: "n200" });
  await assert.rejects(
    decide(ctx, { decision_status: "accepted_for_export", identity_decision: "uncertain", place_links: links, criteria_assessment: allMet, identity_findings: [finding] }),
    (error) => error.message === RESUMPTION_REFUSAL,
  );
  assert.equal(ctx.rows.review_decisions.length, 0);
  await decide(ctx, { decision_status: "needs_more_evidence", identity_decision: "uncertain", place_links: links, identity_findings: [finding], required_follow_up: "Add a new place here instead, then resubmit." });
  assert.equal(ctx.rows.review_decisions[0].identity_findings[0].relation, "uncertain");
  assert.equal(ctx.rows.place_links[0].link_type, "possible_continuation");
  assert.equal(ctx.task.status, "changes_requested");
});

test("on the new task, an uncertain decision with a possible continuation is accepted", async () => {
  const ctx = world({ periods: [period({ occupancy_id: "b", segment_index: 0, start_date: "2004", start_basis: "reopening_stated" })], extraTasks: [{ _id: "old_row", task_id: "task_old", matched_current_site_id: "n200" }] });
  await assert.rejects(decide(ctx, { decision_status: "accepted_for_export", identity_decision: "uncertain", criteria_assessment: allMet }), /"possible continuation" link/);
  await decide(ctx, { decision_status: "accepted_for_export", identity_decision: "uncertain", criteria_assessment: allMet, place_links: [{ link_type: "possible_continuation", other_place_ref: "task_old", note: "Registers would settle it." }] });
  const stored = ctx.rows.review_decisions[0];
  assert.deepEqual(stored.linked_site_ids, ["n200"]);
  assert.deepEqual(ctx.rows.place_links.map(({ from_ref, to_ref, link_type, note, review_decision_id }) => ({ from_ref, to_ref, link_type, note, review_decision_id })), [
    { from_ref: "n100", to_ref: "n200", link_type: "possible_continuation", note: "Registers would settle it.", review_decision_id: stored.review_decision_id },
  ]);
});

test("two competing findings on one passage are stored and covered by the hash", async () => {
  const link = (id) => ({ link_id: id });
  const periods = [
    period({ occupancy_id: "a", segment_index: 0, link_id: "link:aaaaaaaaaaaaaaaa", contract_version: "occupancy_v2", occurrence: "took_place", start_date: "1900", end_mode: "known", end_date: "1949-12", end_basis: "departure_stated" }),
    period({ occupancy_id: "b", segment_index: 1, link_id: "link:bbbbbbbbbbbbbbbb", contract_version: "occupancy_v2", occurrence: "took_place", start_date: "1949-12", start_basis: "arrival_stated" }),
  ];
  const ctx = world({ periods, links: [link("link:aaaaaaaaaaaaaaaa"), link("link:bbbbbbbbbbbbbbbb")] });
  const [passage] = await listIdentityPassagesForDraft._handler(ctx, { taskId: "task_1", evidenceDraftId: "draft_1" });
  assert.equal(passage.kind, "community_change");
  const base = { passage_key: passage.passage_key, passage_date: passage.passage_date, relation: "succeeds", rejected_reading: "The later community began a new place.", competing: true };
  const findings = [{ ...base, manner_of_passage: "seizure", account_source: "Second account" }, { ...base, manner_of_passage: "sale", account_source: "First account" }];
  await decide(ctx, { decision_status: "accepted_for_export", identity_decision: "same_site", criteria_assessment: allMet, identity_findings: findings });
  const stored = ctx.rows.review_decisions[0];
  assert.equal(stored.identity_findings.length, 2);
  // the same findings in the other order give the same hash
  const other = world({ periods, links: [link("link:aaaaaaaaaaaaaaaa"), link("link:bbbbbbbbbbbbbbbb")] });
  const now = Date.now;
  Date.now = () => stored.created_at;
  try {
    await decide(other, { decision_status: "accepted_for_export", identity_decision: "same_site", criteria_assessment: allMet, identity_findings: [...findings].reverse() });
  } finally { Date.now = now; }
  assert.equal(other.rows.review_decisions[0].decision_hash, stored.decision_hash);
  // calling the change of community a new place is refused
  const third = world({ periods, links: [link("link:aaaaaaaaaaaaaaaa"), link("link:bbbbbbbbbbbbbbbb")] });
  await assert.rejects(decide(third, { decision_status: "accepted_for_export", identity_decision: "new_candidate", criteria_assessment: allMet, identity_findings: findings }), (error) => error.message === CONTINUING_WORSHIP_REFUSAL);
});

test("a shared precinct and a moved_from link are recorded with same place", async () => {
  const ctx = world({ periods: [period({ occupancy_id: "c", segment_index: 0, start_date: "2013-08", start_basis: "arrival_stated" })], extraTasks: [{ _id: "sq", task_id: "task_square", matched_current_site_id: "w300" }, { _id: "sib", task_id: "task_sibling", candidate_site_id: "candidate:nz-sib" }] });
  const placeLinks = [
    { link_type: "moved_from", other_place_ref: "task_square", start: { mode: "known", date: "2013-08" } },
    { link_type: "shares_precinct", other_place_ref: "candidate:nz-sib", start: { mode: "known", date: "2013" } },
  ];
  // the moved_from link is a move the reviewer answers
  await assert.rejects(decide(ctx, { decision_status: "accepted_for_export", identity_decision: "same_site", criteria_assessment: allMet, place_links: placeLinks }), /"Moved, 2013-08"/);
  const finding = { passage_key: "move|moved_from|task_square", passage_date: { mode: "known", date: "2013-08" }, relation: "continues", rejected_reading: "The cathedral began a new place here.", account_source: "Cathedral history", competing: false, move_distance_m: 400, precinct_shown: false };
  await decide(ctx, { decision_status: "accepted_for_export", identity_decision: "same_site", criteria_assessment: allMet, place_links: placeLinks, identity_findings: [finding] });
  assert.deepEqual(ctx.rows.review_decisions[0].linked_site_ids, ["w300", "candidate:nz-sib"]);
  assert.deepEqual(ctx.rows.place_links.map((row) => [row.link_type, row.to_ref]), [["moved_from", "w300"], ["shares_precinct", "candidate:nz-sib"]]);
});

test("acceptance with a criterion not met is refused, and a rejection needs its kind", async () => {
  const ctx = world();
  const graduation = { c1: met, c2: { finding: "not_met", reason: "not_worship_addressee" }, c3: met };
  await assert.rejects(decide(ctx, { decision_status: "accepted_for_export", identity_decision: "new_candidate", criteria_assessment: graduation }), /cannot be accepted/);
  await assert.rejects(decide(ctx, { decision_status: "accepted_for_export", identity_decision: "new_candidate" }), /Assess criteria 1 to 3/);
  await assert.rejects(decide(ctx, { decision_status: "accepted_for_export", criteria_assessment: allMet }), /Choose the identity decision/);
  await assert.rejects(decide(ctx, { decision_status: "rejected" }, { snapshot: false }), /Choose why the record is rejected/);
  await decide(ctx, { decision_status: "rejected", rejection_kind: "criteria_not_met", criteria_assessment: graduation }, { snapshot: false });
  const stored = ctx.rows.review_decisions[0];
  assert.equal(stored.rejection_kind, "criteria_not_met");
  assert.equal(stored.decision_hash_version, 2);
  assert.equal(stored.review_snapshot_hash, undefined);
});

test("the anzac service is rejected as a civic observance, the system-test button as a system test", async () => {
  for (const kind of ["civic_observance", "system_test", "data_problem"]) {
    const ctx = world();
    await decide(ctx, { decision_status: "rejected", rejection_kind: kind }, { snapshot: false });
    assert.equal(ctx.rows.review_decisions[0].rejection_kind, kind);
  }
});

test("an unknown ruling id is refused before writing; a proposed one is kept", async () => {
  const ctx = world();
  await assert.rejects(decide(ctx, { decision_status: "deferred", rulings_cited: ["R-1999-01-01-01"] }, { snapshot: false }), /Unknown ruling/);
  assert.equal(ctx.rows.review_decisions.length, 0);
  const proposed = RULINGS.find((entry) => entry.status === "proposed").ruling_id;
  await decide(ctx, { decision_status: "deferred", rulings_cited: [proposed] }, { snapshot: false });
  assert.deepEqual(ctx.rows.review_decisions[0].rulings_cited, [proposed]);
});

test("on review_v2 the untyped list is kept for a duplicate only", async () => {
  const ctx = world({ extraTasks: [{ _id: "dup", task_id: "task_dup", matched_current_site_id: "n555" }] });
  await assert.rejects(decide(ctx, { decision_status: "duplicate_task", identity_decision: "merge", linked_site_ids: ["n555"] }, { snapshot: false }), /typed place links/);
  await decide(ctx, { decision_status: "duplicate_task", identity_decision: "duplicate", linked_site_ids: ["task_dup"] }, { snapshot: false });
  assert.deepEqual(ctx.rows.review_decisions[0].linked_site_ids, ["n555"]);
  assert.equal(ctx.rows.place_links.length, 0);
});

// the production path: the stored hash reproduces from the stored row with
// the version 2 envelope, binding the resolved places only for a duplicate
test("only a duplicate's hash binds the places its links resolve to; a typed-link decision keeps its version 2 bytes", async () => {
  const { decisionHashV2Envelope } = await import("./lib/reviewDecisionV2.ts");
  const V1_KEYS = ["review_decision_id", "task_id", "evidence_draft_id", "reviewer_user_id", "decision_status", "decision_note", "accepted_action", "identity_decision", "location_outcome", "target_year_affects", "required_follow_up", "agent_review_id", "agent_review_agreement", "created_at", "updated_at"];
  const rehash = (stored, placeLinks, linkedSiteIds) => {
    const v1Fields = Object.fromEntries(V1_KEYS.map((key) => [key, key === "reviewer_user_id" ? String(stored[key]) : stored[key]]));
    return sha256(canonicalJson(decisionHashV2Envelope({
      v1Fields, identityFindings: stored.identity_findings, placeLinks, criteriaAssessment: stored.criteria_assessment, rejectionKind: stored.rejection_kind,
      rulingsCited: stored.rulings_cited, definitionSha256: stored.definition_stamp.definition_sha256, reviewSnapshotHash: stored.review_snapshot_hash, linkedSiteIds,
    })));
  };
  const typed = world();
  await decide(typed, { decision_status: "rejected", rejection_kind: "component_of_other_place", place_links: [{ link_type: "component_of", other_place_ref: "w987654" }], confirm_unmatched_links: true }, { snapshot: false });
  const typedRow = typed.rows.review_decisions[0];
  const hashedLinks = typed.rows.place_links.map((row) => ({ link_type: row.link_type, to_ref: row.to_ref }));
  assert.deepEqual(typedRow.linked_site_ids, ["w987654"]);
  assert.equal(typedRow.decision_hash, rehash(typedRow, hashedLinks, undefined));
  assert.notEqual(typedRow.decision_hash, rehash(typedRow, hashedLinks, typedRow.linked_site_ids));
  const dup = world({ extraTasks: [{ _id: "dup", task_id: "task_dup", matched_current_site_id: "n555" }] });
  await decide(dup, { decision_status: "duplicate_task", identity_decision: "duplicate", linked_site_ids: ["task_dup"] }, { snapshot: false });
  const dupRow = dup.rows.review_decisions[0];
  assert.equal(dupRow.decision_hash, rehash(dupRow, [], ["n555"]));
  assert.notEqual(dupRow.decision_hash, rehash(dupRow, [], ["n556"]));
  // a duplicate that also records a typed link: its linked places, and the
  // places its hash binds, are the place it repeats only
  const both = world({ extraTasks: [{ _id: "dup", task_id: "task_dup", matched_current_site_id: "n555" }] });
  await decide(both, { decision_status: "duplicate_task", identity_decision: "duplicate", linked_site_ids: ["task_dup"], place_links: [{ link_type: "shares_precinct", other_place_ref: "w987654" }], confirm_unmatched_links: true }, { snapshot: false });
  const bothRow = both.rows.review_decisions[0];
  assert.deepEqual(bothRow.linked_site_ids, ["n555"]);
  const bothLinks = both.rows.place_links.map((row) => ({ link_type: row.link_type, to_ref: row.to_ref }));
  assert.deepEqual(bothLinks, [{ link_type: "shares_precinct", to_ref: "w987654" }]);
  assert.equal(bothRow.decision_hash, rehash(bothRow, bothLinks, ["n555"]));
});

test("a place link no task carries is held back once, then kept on confirmation", async () => {
  const ctx = world();
  const links = [{ link_type: "component_of", other_place_ref: "w987654" }];
  await assert.rejects(decide(ctx, { decision_status: "rejected", rejection_kind: "component_of_other_place", place_links: links }, { snapshot: false }), /Unmatched linked place/);
  await decide(ctx, { decision_status: "rejected", rejection_kind: "component_of_other_place", place_links: links, confirm_unmatched_links: true }, { snapshot: false });
  assert.equal(ctx.rows.place_links[0].to_ref, "w987654");
});

test("the batch route takes review_v2 items under the same rules, and v1 items as before", async () => {
  const ctx = world();
  const inspected = await getReviewSnapshot._handler(ctx, { taskId: "task_1", evidenceDraftId: "draft_1" });
  const item = (decision) => ({ task_id: "task_1", evidence_draft_id: "draft_1", snapshot_hash: inspected.snapshot_hash, decision: { evidence_draft_id: "draft_1", decision_status: "accepted_for_export", decision_note: "Checked the dossier and its sources.", ...decision } });
  await assert.rejects(batchRecordReviewDecisions._handler(ctx, { items: [item({ review_contract_version: "review_v2", identity_decision: "new_candidate" })] }), /Assess criteria 1 to 3/);
  assert.equal(ctx.rows.review_decisions.length, 0);
  await batchRecordReviewDecisions._handler(ctx, { items: [item({ review_contract_version: "review_v2", identity_decision: "new_candidate", criteria_assessment: allMet })] });
  assert.equal(ctx.rows.review_decisions[0].decision_hash_version, 2);
  const old = world();
  const oldSnapshot = await getReviewSnapshot._handler(old, { taskId: "task_1", evidenceDraftId: "draft_1" });
  await batchRecordReviewDecisions._handler(old, { items: [{ task_id: "task_1", evidence_draft_id: "draft_1", snapshot_hash: oldSnapshot.snapshot_hash, decision: { evidence_draft_id: "draft_1", decision_status: "accepted_for_export", decision_note: "Checked the dossier and its sources." } }] });
  assert.equal(old.rows.review_decisions[0].decision_hash_version, 1);
});
