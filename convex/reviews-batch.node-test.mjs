import assert from "node:assert/strict";
import fs from "node:fs";
import { registerHooks } from "node:module";
import test from "node:test";
import { fileURLToPath } from "node:url";

registerHooks({ resolve(specifier, context, nextResolve) { if (specifier.startsWith(".") && !/\.(m?[jt]s|json)$/i.test(specifier)) { for (const ext of [".js", ".ts"]) { const candidate = new URL(`${specifier}${ext}`, context.parentURL); if (fs.existsSync(fileURLToPath(candidate))) return nextResolve(candidate.href, context); } } return nextResolve(specifier, context); } });
const { recordReviewDecision, batchRecordReviewDecisions, getReviewSnapshot, getRecordedReviewSnapshot } = await import("./reviews.ts");

function context({ intake = false, agentReview = null } = {}) {
  const user = { _id: "reviewer_1", auth_subject: "reviewer-subject", status: "active", roles: ["reviewer"] };
  const task = { _id: "task_row", task_id: "task_1", status: "needs_review", review_claimed_by: undefined, pending_reviewer_comment: undefined, extra_opinions_required: 0, geometry: { type: "Point", coordinates: [172, -43] } };
  const draft = { _id: "draft_row", evidence_draft_id: "draft_1", task_id: "task_1", draft_status: "submitted", created_by: "ra_1", pending_occupancy_cards: [], agent_intake_only: intake };
  const rows = { users: [user], tasks: [task], evidence_drafts: [draft], review_decisions: [], task_events: [], agent_reviews: agentReview === null ? [] : [agentReview], historical_claims: [], site_occupancies: [], derived_target_year_states: [], derived_year_locations: [], derived_target_year_functions: [], derived_state_events: [], review_snapshots: [], evidence_head_changes: [] };
  const q = { eq() { return q; }, gte() { return q; } };
  const db = {
    query(table) { return { withIndex(_index, select) {
      // the tasks table answers by the fields its index ranges name, so the
      // linked-place resolver sees only the tasks that carry an identifier
      if (table === "tasks") { const eqs = []; const range = { eq(field, value) { eqs.push([field, value]); return range; } }; if (select) select(range); const hits = rows.tasks.filter((row) => eqs.every(([field, value]) => row[field] === value)); return { async unique() { return hits[0] ?? null; }, async take(n) { return hits.slice(0, n); }, async collect() { return hits; }, async first() { return hits[0] ?? null; } }; }
      if (select) select(q); return { async unique() { if (table === "users") return rows.users[0]; if (table === "tasks") return rows.tasks[0]; if (table === "evidence_drafts") return rows.evidence_drafts[0]; if (table === "agent_reviews") return rows.agent_reviews[0] ?? null; if (table === "review_snapshots") return rows.review_snapshots[0] ?? null; return null; }, async collect() { return rows[table] ?? []; }, async take(n) { return (rows[table] ?? []).slice(0, n); }, async first() { return (rows[table] ?? [])[0] ?? null; } }; } }; },
    async insert(table, value) { rows[table].push(value); return `${table}_${rows[table].length}`; },
    async patch(_id, value) { for (const table of Object.values(rows)) { const row = table.find((candidate) => candidate._id === _id); if (row) Object.assign(row, value); } },
  };
  return { auth: { async getUserIdentity() { return { tokenIdentifier: "reviewer-subject" }; } }, db, rows, task, draft };
}

const item = (hash, status = "accepted_for_export") => ({ task_id: "task_1", evidence_draft_id: "draft_1", snapshot_hash: hash, decision: { evidence_draft_id: "draft_1", decision_status: status, decision_note: "Checked the complete dossier and sources." } });

test("batch acceptance refuses a stale snapshot before writing", async () => {
  const ctx = context();
  await assert.rejects(batchRecordReviewDecisions._handler(ctx, { items: [item("0".repeat(64))] }), /stale/);
  assert.equal(ctx.rows.review_decisions.length, 0);
  assert.equal(ctx.task.status, "needs_review");
});

test("batch acceptance succeeds with the current snapshot and records an audit hash", async () => {
  const ctx = context();
  const inspected = await getReviewSnapshot._handler(ctx, { taskId: "task_1", evidenceDraftId: "draft_1" });
  const result = await batchRecordReviewDecisions._handler(ctx, { items: [item(inspected.snapshot_hash)] });
  assert.equal(result.count, 1);
  assert.equal(ctx.task.status, "reviewed");
  assert.equal(ctx.rows.review_decisions.length, 1);
  assert.equal(ctx.rows.review_decisions[0].review_snapshot_hash, inspected.snapshot_hash);
  assert.equal(ctx.rows.review_snapshots.length, 1);
  const recorded = await getRecordedReviewSnapshot._handler(ctx, { snapshotHash: inspected.snapshot_hash });
  ctx.task.status = "changed_after_review";
  assert.match(recorded.snapshot_json, /needs_review/);
});

test("a decision records a definition 0.1.6 identity basis with its link, outside the hash", async () => {
  const ctx = context();
  // the predecessor, a known place in another country, named by its osm reference
  ctx.rows.tasks.push({ _id: "task_row_vu", task_id: "vu-revise-1", country_code: "VU", matched_current_site_id: "osm:node/555", matched_osm_id: "555", osm_object_type: "node" });
  const inspected = await getReviewSnapshot._handler(ctx, { taskId: "task_1", evidenceDraftId: "draft_1" });
  const successor = item(inspected.snapshot_hash);
  successor.decision.identity_decision = "successor_at_new_site";
  successor.decision.linked_site_ids = [" vu-revise-1 "];
  await batchRecordReviewDecisions._handler(ctx, { items: [successor] });
  const stored = ctx.rows.review_decisions[0];
  assert.equal(stored.identity_decision, "successor_at_new_site");
  // stored as the place's canonical site identifier, not the task id entered
  assert.deepEqual(stored.linked_site_ids, ["osm:node/555"]);
  // the version 1 envelope names its fields, so the links stay outside it
  const { canonicalJson, sha256 } = await import("./lib/sha256.ts");
  const { decision_hash, review_snapshot_hash, decision_hash_version, evidence_version_hash, linked_site_ids, ...fields } = stored;
  fields.reviewer_user_id = String(fields.reviewer_user_id);
  const expected = sha256(canonicalJson({ schema_version: "review-decision.v1", decision: fields, review_snapshot_hash }));
  assert.equal(decision_hash, expected);
});

test("a new decision refuses relocation and an unlinked successor before writing", async () => {
  const ctx = context();
  const inspected = await getReviewSnapshot._handler(ctx, { taskId: "task_1", evidenceDraftId: "draft_1" });
  const relocation = item(inspected.snapshot_hash);
  relocation.decision.identity_decision = "relocation";
  await assert.rejects(batchRecordReviewDecisions._handler(ctx, { items: [relocation] }), /no longer an identity basis/);
  const unlinked = item(inspected.snapshot_hash);
  unlinked.decision.identity_decision = "successor_at_new_site";
  await assert.rejects(batchRecordReviewDecisions._handler(ctx, { items: [unlinked] }), /linked place's identifier/);
  assert.equal(ctx.rows.review_decisions.length, 0);
  assert.equal(ctx.task.status, "needs_review");
});

test("a new decision refuses a link that fits no place form and no task carries, before writing", async () => {
  const ctx = context();
  const inspected = await getReviewSnapshot._handler(ctx, { taskId: "task_1", evidenceDraftId: "draft_1" });
  const successor = item(inspected.snapshot_hash);
  successor.decision.identity_decision = "successor_at_new_site";
  successor.decision.linked_site_ids = ["nz-osm-node-1"];
  await assert.rejects(batchRecordReviewDecisions._handler(ctx, { items: [successor] }), /Linked place "nz-osm-node-1" is not a place identifier/);
  assert.equal(ctx.rows.review_decisions.length, 0);
  assert.equal(ctx.task.status, "needs_review");
});

test("a link no task carries is held back until the decision is recorded again with confirmation", async () => {
  for (const batch of [true, false]) {
    const ctx = context();
    const inspected = await getReviewSnapshot._handler(ctx, { taskId: "task_1", evidenceDraftId: "draft_1" });
    const successor = item(inspected.snapshot_hash);
    successor.decision.identity_decision = "successor_at_new_site";
    successor.decision.linked_site_ids = ["n12354"];
    const record = (decision) => batch
      ? batchRecordReviewDecisions._handler(ctx, { items: [{ ...successor, decision }] })
      : recordReviewDecision._handler(ctx, { taskId: "task_1", decision, snapshotHash: inspected.snapshot_hash });
    // a mistyped but well-formed number: refused with the warning, nothing written
    await assert.rejects(record(successor.decision), /^Error: Unmatched linked place: "n12354" matches no place the review system knows\. Check the identifier, or record the decision again to keep it\.$/);
    await assert.rejects(record({ ...successor.decision, confirm_unmatched_links: false }), /Unmatched linked place/);
    assert.equal(ctx.rows.review_decisions.length, 0);
    assert.equal(ctx.task.status, "needs_review");
    // recorded again with the flag: kept as entered, the flag neither stored nor hashed
    await record({ ...successor.decision, confirm_unmatched_links: true });
    const stored = ctx.rows.review_decisions[0];
    assert.deepEqual(stored.linked_site_ids, ["n12354"]);
    assert.equal("confirm_unmatched_links" in stored, false);
    const { decision_hash, review_snapshot_hash, decision_hash_version, evidence_version_hash, linked_site_ids, ...fields } = stored;
    fields.reviewer_user_id = String(fields.reviewer_user_id);
    assert.equal(decision_hash, sha256(canonicalJson({ schema_version: "review-decision.v1", decision: fields, review_snapshot_hash })));
    assert.equal(ctx.task.status, "reviewed");
  }
});

test("a link a task carries needs no confirmation, and a malformed one is refused even with it", async () => {
  const ctx = context();
  ctx.rows.tasks.push({ _id: "task_row_nz", task_id: "nz-verify-n12345", country_code: "NZ", matched_current_site_id: "n12345", matched_osm_id: "12345", osm_object_type: "node" });
  const inspected = await getReviewSnapshot._handler(ctx, { taskId: "task_1", evidenceDraftId: "draft_1" });
  const malformed = item(inspected.snapshot_hash);
  malformed.decision.identity_decision = "successor_at_new_site";
  malformed.decision.linked_site_ids = ["n12345x"];
  malformed.decision.confirm_unmatched_links = true;
  await assert.rejects(batchRecordReviewDecisions._handler(ctx, { items: [malformed] }), /Linked place "n12345x" is not a place identifier/);
  assert.equal(ctx.rows.review_decisions.length, 0);
  const known = item(inspected.snapshot_hash);
  known.decision.identity_decision = "successor_at_new_site";
  known.decision.linked_site_ids = ["n12345"];
  await batchRecordReviewDecisions._handler(ctx, { items: [known] });
  assert.deepEqual(ctx.rows.review_decisions[0].linked_site_ids, ["n12345"]);
});

test("batch acceptance refuses intake-only drafts before writing", async () => {
  const ctx = context({ intake: true });
  const inspected = await getReviewSnapshot._handler(ctx, { taskId: "task_1", evidenceDraftId: "draft_1" });
  await assert.rejects(batchRecordReviewDecisions._handler(ctx, { items: [item(inspected.snapshot_hash)] }), /ordinary human evidence/);
  assert.equal(ctx.rows.review_decisions.length, 0);
});

test("a changed related period invalidates the inspected snapshot", async () => {
  const ctx = context();
  const inspected = await getReviewSnapshot._handler(ctx, { taskId: "task_1", evidenceDraftId: "draft_1" });
  ctx.rows.site_occupancies.push({ _id: "period_1", task_id: "task_1", segment_index: 0, start_date: "1900" });
  await assert.rejects(batchRecordReviewDecisions._handler(ctx, { items: [item(inspected.snapshot_hash)] }), /stale/);
  assert.equal(ctx.rows.review_decisions.length, 0);
});

test("ordinary author, note, and additional-opinion gates remain active", async () => {
  const authorCtx = context(); authorCtx.draft.created_by = authorCtx.user?._id ?? "reviewer_1";
  const authorSnapshot = await getReviewSnapshot._handler(authorCtx, { taskId: "task_1", evidenceDraftId: "draft_1" });
  await assert.rejects(batchRecordReviewDecisions._handler(authorCtx, { items: [item(authorSnapshot.snapshot_hash)] }), /submitted this evidence/);
  const noteCtx = context(); const noteSnapshot = await getReviewSnapshot._handler(noteCtx, { taskId: "task_1", evidenceDraftId: "draft_1" });
  const short = item(noteSnapshot.snapshot_hash); short.decision.decision_note = "short";
  await assert.rejects(batchRecordReviewDecisions._handler(noteCtx, { items: [short] }), /short decision note/);
  const opinionCtx = context(); opinionCtx.task.extra_opinions_required = 1;
  const opinionSnapshot = await getReviewSnapshot._handler(opinionCtx, { taskId: "task_1", evidenceDraftId: "draft_1" });
  await assert.rejects(batchRecordReviewDecisions._handler(opinionCtx, { items: [item(opinionSnapshot.snapshot_hash)] }), /additional opinion/);
});

test("an AI artifact from another draft cannot be attached to acceptance", async () => {
  const ctx = context({ agentReview: { agent_review_id: "agent_wrong", task_id: "task_1", evidence_draft_id: "draft_other" } });
  const inspected = await getReviewSnapshot._handler(ctx, { taskId: "task_1", evidenceDraftId: "draft_1" });
  const withWrongArtifact = item(inspected.snapshot_hash); withWrongArtifact.decision.agent_review_id = "agent_wrong"; withWrongArtifact.decision.agent_review_agreement = "followed";
  await assert.rejects(batchRecordReviewDecisions._handler(ctx, { items: [withWrongArtifact] }), /different evidence draft/);
  assert.equal(ctx.rows.review_decisions.length, 0);
});

test("batch size is bounded before any reads or writes", async () => {
  const ctx = context();
  await assert.rejects(batchRecordReviewDecisions._handler(ctx, { items: Array.from({ length: 21 }, (_, i) => item(`${i}`.padStart(64, "0"))) }), /1 to 20/);
  assert.equal(ctx.rows.review_decisions.length, 0);
});


test("individual decisions cannot bypass closed-task lifecycle gates", async () => {
  for (const status of ["reviewed", "pi_accepted", "exported"]) {
    const ctx = context(); ctx.task.status = status;
    // a decision that needs no snapshot (rejected) isolates the closed-task
    // gate from the separate accepted_for_export snapshot requirement
    await assert.rejects(recordReviewDecision._handler(ctx, {taskId: "task_1", decision: item("0".repeat(64), "rejected").decision}), /not open for review/);
    assert.equal(ctx.rows.review_decisions.length, 0);
    assert.equal(ctx.task.status, status);
  }
});

const { canonicalJson, sha256 } = await import("./lib/sha256.ts");

test("batch and individual decisions accept provisionally closed tasks with reproducible versioned hashes", async () => {
  for (const batch of [false, true]) {
    const ctx = context(); ctx.task.status = "provisionally_closed";
    const snapshot = await getReviewSnapshot._handler(ctx, {taskId: "task_1", evidenceDraftId: "draft_1"});
    if (batch) await batchRecordReviewDecisions._handler(ctx, {items: [item(snapshot.snapshot_hash)]});
    else await recordReviewDecision._handler(ctx, {taskId: "task_1", decision: item(snapshot.snapshot_hash).decision, snapshotHash: snapshot.snapshot_hash});
    const row = ctx.rows.review_decisions[0];
    const {decision_hash, decision_hash_version, review_snapshot_hash, ...decision} = row;
    const input = {schema_version: "review-decision.v1", decision, review_snapshot_hash};
    // every accepted_for_export decision is snapshot-linked now, individual
    // or batch, so both take the v1 decision-hash envelope
    assert.equal(decision_hash_version, 1);
    assert.equal(decision_hash, sha256(canonicalJson(input)));
    assert.equal(ctx.task.status, "reviewed");
  }
});
