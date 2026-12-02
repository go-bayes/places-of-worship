// definition 0.1.7 end to end, on the shared in-memory harness: periods
// recorded by the ra form's route, a reviewer's bridge, a review_v2
// decision, pi acceptance into the place registry and a frozen v2 bundle.
// each step belongs to a different part of the change, so this file checks
// that they meet: the bridged year reaches place_year_states with its basis
// and gap, the definition stamp is on the decision, the confirmation and
// the manifest, and a minted registry id can be linked by a reviewer
import assert from "node:assert/strict";
import test from "node:test";
import { world, fakeStorage, actionCtx } from "./testing/exportWorld.node-test.mjs";

const { submitEvidenceDraftWithOccupancies } = await import("./evidence.ts");
const { recordBridge, listOccupancyLinks, assertV1WritesAccepted } = await import("./occupancies.ts");
const { recordReviewDecision, getReviewSnapshot, getRecordedReviewSnapshot, listIdentityPassagesForDraft } = await import("./reviews.ts");
const { recordAcceptance } = await import("./acceptances.ts");
const { createExportBatch, freezeExportBatch, getExportBundle, listRejectedCandidates } = await import("./exports.ts");
const { DEFINITION_STAMP } = await import("./lib/rulingRegister.generated.ts");
const { MINTED_SITE_ID_PATTERN, countPlacesByYear } = await import("./lib/portalContracts.ts");

const LINK = "link:mmmmmmmmmmmmmmmm";
const submissionId = (n) => `22222222-2222-4222-8222-${String(n).padStart(12, "0")}`;
const met = { finding: "met" };
const allMet = { c1: met, c2: met, c3: met };

// one dated record of worship, as the form sends it
const attestation = (index, date, source) => ({
  contract_version: "occupancy_v2",
  segment_index: index,
  link_id: LINK,
  card_kind: "attestation",
  occurrence: "took_place",
  established_basis: ["named_as_functioning"],
  start_mode: "known",
  start_date: date,
  start_basis: "first_seen_only",
  end_mode: "known",
  end_date: date,
  end_basis: "last_seen_only",
  end_reason: "unknown",
  location_relation: "same_as_task_point",
  confidence: "moderate",
  confidence_basis: "The record names the church as functioning in that year.",
  source_basis: "named_public_source",
  source_title: source,
  source_reference: `https://example.org/${index}`,
  source_account: "An invented record that names this church as functioning.",
  privacy_flag: "clear",
});

async function scene() {
  const w = world();
  w.ra = await w.addUser("ra-subject", ["ra"]);
  w.reviewer = await w.addUser("reviewer-subject", ["reviewer"]);
  w.pi = await w.addUser("pi-subject", ["pi"]);
  w.admin = await w.addUser("admin-subject", ["admin"]);
  return w;
}

async function frozen(w, taskIds) {
  const batch = await createExportBatch._handler(w.as(w.admin), { countryCode: "NZ", taskIds });
  const storage = fakeStorage();
  await freezeExportBatch._handler(actionCtx(w, storage), { exportBatchId: batch.export_batch_id });
  const bundle = await getExportBundle._handler(actionCtx(w, storage), { exportBatchId: batch.export_batch_id });
  const lines = (text) => text.split("\n").filter(Boolean).map((line) => JSON.parse(line));
  const csv = bundle.files.site_evidence_wide_csv.split("\n").filter(Boolean).map((line) => line.split(","));
  return {
    manifest: bundle.export_manifest,
    placeYears: lines(bundle.files.place_year_states_jsonl),
    registry: lines(bundle.files.place_registry_jsonl),
    useLinks: lines(bundle.files.community_use_links_jsonl),
    placeLinks: lines(bundle.files.place_links_jsonl),
    wide: csv.slice(1).map((row) => Object.fromEntries(csv[0].map((name, i) => [name, row[i]]))),
  };
}

test("two records of one community: recorded as v2, bridged by a reviewer, accepted and exported with the gap", async () => {
  const w = await scene();
  await w.addTask({ task_id: "task_1", matched_current_site_id: "n7001", osm_object_type: "node", matched_osm_id: "7001" });
  const draftId = "task_1:draft";
  await w.addDraft({ evidence_draft_id: draftId, task_id: "task_1", created_by: w.ra._id, source_date_or_capture_date: "2016-07" });

  // the ra form's guided route: two cards, one community, different sources
  await submitEvidenceDraftWithOccupancies._handler(w.as(w.ra), {
    evidenceDraftId: draftId,
    clientSubmissionId: submissionId(1),
    segments: [attestation(0, "1888", "Founding record"), attestation(1, "2016", "Diocesan directory")],
    links: [{ link_id: LINK, community_label: "St Mark's congregation" }],
  });
  const year = (y) => w.rows.derived_target_year_states.find((row) => row.parent_evidence_draft_id === draftId && row.target_year === y && row.review_state !== "superseded");
  assert.deepEqual([year(2013).derived_status, year(2013).rule_id], ["unknown", "between_attestations"]);
  assert.deepEqual(year(2013).bridgeable, { link_id: LINK, from_year: 1889, to_year: 2015, gap_years: 127 });
  assert.equal(year(2018).derived_status, "unknown");
  assert.equal(year(2013).communities_in_use, 0);
  const links = await listOccupancyLinks._handler(w.as(w.ra), { parentDraftId: draftId });
  assert.deepEqual(links.map((link) => [link.link_id, link.community_label]), [[LINK, "St Mark's congregation"]]);
  // links earlier revisions left behind, ahead of it in the index, never
  // crowd the current link out of the form's reload
  const stale = Array.from({ length: 120 }, (_, i) => ({ parent_draft_id: draftId, task_id: "task_1", link_id: `link:stale${String(i).padStart(11, "0")}`, community_label: "Earlier" }));
  w.rows.occupancy_links.unshift(...stale);
  const reloaded = await listOccupancyLinks._handler(w.as(w.ra), { parentDraftId: draftId });
  assert.deepEqual(reloaded.map((link) => link.link_id), [LINK]);
  w.rows.occupancy_links.splice(0, stale.length);

  // the reviewer bridges the gap: the year is in use, bridged and confirmed
  await recordBridge._handler(w.as(w.reviewer), { parentDraftId: draftId, linkId: LINK, fromYear: 1889, toYear: 2015, note: "The parish ran without a break; the diocese lists it in each decade." });
  assert.deepEqual([year(2013).derived_status, year(2013).review_state], ["present", "reviewer_confirmed"]);
  assert.deepEqual(year(2013).confirmed_definition_stamp, { ...DEFINITION_STAMP });
  assert.equal(year(2013).communities_in_use, 1);
  assert.deepEqual(w.row("evidence_drafts", "evidence_draft_id", draftId).target_year_gap_years, { 2013: 127 });

  // review_v2: the gap is a passage; the reviewer finds the parish continues
  const passages = await listIdentityPassagesForDraft._handler(w.as(w.reviewer), { taskId: "task_1", evidenceDraftId: draftId });
  assert.equal(passages.length, 1);
  const snapshot = await getReviewSnapshot._handler(w.as(w.reviewer), { taskId: "task_1", evidenceDraftId: draftId });
  // the snapshot the reviewer decides from holds the link's attributes and
  // the bridge with its note
  assert.deepEqual(snapshot.snapshot.occupancy_links.map((row) => [row.link_id, row.community_label]), [[LINK, "St Mark's congregation"]]);
  assert.deepEqual(snapshot.snapshot.occupancy_bridges.map((row) => [row.link_id, row.from_year, row.to_year, row.note]), [[LINK, 1889, 2015, "The parish ran without a break; the diocese lists it in each decade."]]);
  await recordReviewDecision._handler(w.as(w.reviewer), {
    taskId: "task_1",
    snapshotHash: snapshot.snapshot_hash,
    decision: {
      evidence_draft_id: draftId,
      review_contract_version: "review_v2",
      decision_status: "accepted_for_export",
      decision_note: "Both records checked against the diocesan series.",
      identity_decision: "same_site",
      criteria_assessment: allMet,
      identity_findings: [{ passage_key: passages[0].passage_key, passage_date: passages[0].passage_date, relation: "continues", rejected_reading: "A new congregation founded the church again in 2016.", account_source: "Diocesan directory", competing: false }],
    },
  });
  const decision = w.row("review_decisions", "task_id", "task_1");
  assert.equal(decision.decision_hash_version, 2);
  const recorded = await getRecordedReviewSnapshot._handler(w.as(w.reviewer), { snapshotHash: decision.review_snapshot_hash });
  assert.ok(recorded.snapshot_json.includes("The parish ran without a break"));
  assert.ok(recorded.snapshot_json.includes("St Mark's congregation"));
  assert.deepEqual(decision.definition_stamp, { ...DEFINITION_STAMP });

  // pi acceptance registers the place under its map ref
  const accepted = await recordAcceptance._handler(w.as(w.pi), { taskId: "task_1", outcome: "accepted", note: "Ratifying the reviewer's decision." });
  assert.equal(accepted.site_id, "n7001");

  const files = await frozen(w, ["task_1"]);
  const row2013 = files.placeYears.find((row) => row.target_year === 2013);
  assert.equal(row2013.site_id, "n7001");
  assert.equal(row2013.status, "present");
  assert.equal(row2013.basis, "bridged");
  assert.equal(row2013.gap_years, 127);
  assert.equal(row2013.derivation_version, "occupancy_derivation_v5");
  assert.deepEqual(row2013.definition_stamp, { ...DEFINITION_STAMP });
  assert.equal(files.placeYears.length, 3);
  assert.deepEqual([...countPlacesByYear(files.placeYears, "present").entries()], [[2013, 1]]);
  assert.equal(files.wide[0].site_id, "n7001");
  assert.equal(files.wide[0].target_year_2013_gap_years, "127");
  assert.deepEqual(files.useLinks.map((row) => [row.site_id, row.link_id]), [["n7001", LINK]]);
  assert.deepEqual(files.manifest.definition_stamp, { ...DEFINITION_STAMP });
  assert.equal(files.manifest.derivation_version, "occupancy_derivation_v5");
});

// two communities' gaps overlap in 2013: a nine-year gap on one link and a
// five-year gap on the other. the reviewer bridges the five-year gap only;
// the year carries that bridge's length, whichever link sorts first
for (const [nine, five] of [["link:aaaaaaaaaaaaaaaa", "link:zzzzzzzzzzzzzzzz"], ["link:zzzzzzzzzzzzzzzz", "link:aaaaaaaaaaaaaaaa"]]) {
  test(`overlapping gaps on two links: the bridged link's gap is applied and exported (${nine < five ? "nine-year link first" : "five-year link first"})`, async () => {
    const w = await scene();
    await w.addTask({ task_id: "task_1", matched_current_site_id: "n7101", osm_object_type: "node", matched_osm_id: "7101" });
    const draftId = "task_1:draft";
    await w.addDraft({ evidence_draft_id: draftId, task_id: "task_1", created_by: w.ra._id, source_date_or_capture_date: "2016-07" });
    const on = (segment, linkId) => ({ ...segment, link_id: linkId });
    await submitEvidenceDraftWithOccupancies._handler(w.as(w.ra), {
      evidenceDraftId: draftId,
      clientSubmissionId: submissionId(3),
      segments: [
        on(attestation(0, "2004", "Parish register"), nine),
        on(attestation(1, "2008", "Hall booking sheet"), five),
        on(attestation(2, "2014", "Diocesan directory"), nine),
        on(attestation(3, "2014", "Council grant record"), five),
      ],
      links: [
        { link_id: nine, community_label: "Morning congregation", grouping_basis: "same_body", organising_body_label: "The parish" },
        { link_id: five, community_label: "Evening congregation", grouping_basis: "same_body", organising_body_label: "The parish" },
      ],
    });
    const year = (y) => w.rows.derived_target_year_states.find((row) => row.parent_evidence_draft_id === draftId && row.target_year === y && row.review_state !== "superseded");
    const gaps = year(2013).bridgeable_gaps.map((gap) => [gap.link_id, gap.gap_years]).sort();
    assert.deepEqual(gaps, [[nine, 9], [five, 5]].sort());
    await recordBridge._handler(w.as(w.reviewer), { parentDraftId: draftId, linkId: five, fromYear: 2009, toYear: 2013, note: "The evening congregation met weekly through these years." });
    assert.deepEqual([year(2013).derived_status, year(2013).rule_id, year(2013).review_state], ["present", "bridged", "reviewer_confirmed"]);
    assert.deepEqual(year(2013).bridgeable, { link_id: five, from_year: 2009, to_year: 2013, gap_years: 5 });
    assert.deepEqual(w.row("evidence_drafts", "evidence_draft_id", draftId).target_year_gap_years, { 2013: 5 });
  });
}

test("refuse_v1_writes_from: new occupancy_v1 periods are refused only from the cut-over date", () => {
  const v1 = [{ contract_version: "occupancy_v1" }];
  const v2 = [{ contract_version: "occupancy_v2" }];
  const on = Date.UTC(2027, 1, 1, 9);
  assert.doesNotThrow(() => assertV1WritesAccepted(v1, on));
  assert.doesNotThrow(() => assertV1WritesAccepted(v1, Date.UTC(2027, 0, 31, 9), "2027-02-01"));
  assert.throws(() => assertV1WritesAccepted(v1, on, "2027-02-01"), /old format/);
  assert.doesNotThrow(() => assertV1WritesAccepted(v2, on, "2027-02-01"));
});

// the cut-over is a frozen default, so each contributor route is checked to
// apply it: the standalone periods route, the guided submission, and the
// rapid and draft receipts. the bulk import and the seeds keep writing v1
test("refuse_v1_writes_from: every contributor route that records periods applies the v1 cut-over", async () => {
  const fs = await import("node:fs");
  const source = (name) => fs.readFileSync(new URL(name, import.meta.url), "utf8");
  const calls = (text) => (text.match(/assertV1WritesAccepted\(/g) ?? []).length;
  assert.equal(calls(source("./occupancies.ts")) >= 2, true, "standalone route");
  assert.equal(calls(source("./evidence.ts")), 1, "guided submission");
  assert.equal(calls(source("./submissionReceipts.ts")), 2, "rapid and draft receipts");
  assert.equal(calls(source("./batchImport.ts")), 0, "bulk import keeps v1");
});

test("a review snapshot of a draft with no community links or bridges keeps its earlier shape", async () => {
  const { sha256, canonicalJson } = await import("./lib/sha256.ts");
  const w = await scene();
  await w.addTask({ task_id: "task_1", matched_current_site_id: "n7201", osm_object_type: "node", matched_osm_id: "7201" });
  await w.addDraft({ evidence_draft_id: "task_1:draft", task_id: "task_1", created_by: w.ra._id });
  const snapshot = await getReviewSnapshot._handler(w.as(w.reviewer), { taskId: "task_1", evidenceDraftId: "task_1:draft" });
  assert.equal(Object.hasOwn(snapshot.snapshot, "occupancy_links"), false);
  assert.equal(Object.hasOwn(snapshot.snapshot, "occupancy_bridges"), false);
  assert.equal(snapshot.snapshot_hash, sha256(canonicalJson(snapshot.snapshot)));
});

test("two places at one map point: the second is minted, and a reviewer links it by its registry id", async () => {
  const w = await scene();
  const at = (taskId) => ({ task_id: taskId, status: "needs_review", matched_current_site_id: "n7100", osm_object_type: "node", matched_osm_id: "7100" });
  for (const taskId of ["task_a", "task_b", "task_c"]) {
    await w.addTask(at(taskId));
    await w.addDraft({ evidence_draft_id: `${taskId}:draft`, task_id: taskId, created_by: w.ra._id, draft_status: "submitted", target_year_statuses: { 2013: "present", 2018: "present", 2023: "present" } });
  }
  const decide = async (taskId, decision) => {
    const evidenceDraftId = `${taskId}:draft`;
    const snapshot = await getReviewSnapshot._handler(w.as(w.reviewer), { taskId, evidenceDraftId });
    await recordReviewDecision._handler(w.as(w.reviewer), {
      taskId,
      snapshotHash: snapshot.snapshot_hash,
      decision: { evidence_draft_id: evidenceDraftId, review_contract_version: "review_v2", decision_status: "accepted_for_export", decision_note: "Checked the hospital's chapel records.", criteria_assessment: allMet, ...decision },
    });
    return await recordAcceptance._handler(w.as(w.pi), { taskId, outcome: "accepted", note: "Ratifying the reviewer's decision." });
  };
  const first = await decide("task_a", { identity_decision: "same_site" });
  const second = await decide("task_b", { identity_decision: "new_candidate" });
  assert.equal(first.site_id, "n7100");
  assert.match(second.site_id, MINTED_SITE_ID_PATTERN);
  // the map ref names two places, so a link must name one by its registry id
  const third = await decide("task_c", { identity_decision: "merge", place_links: [{ link_type: "merged_into", other_place_ref: second.site_id }] });
  const files = await frozen(w, ["task_a", "task_b", "task_c"]);
  const retired = files.registry.find((row) => row.status === "retired");
  assert.equal(retired?.site_id, third.site_id);
  assert.deepEqual(retired?.replaced_by, [second.site_id]);
  assert.deepEqual(files.placeLinks.map((row) => [row.link_type, row.to_site_id ?? row.to_ref]), [["merged_into", second.site_id]]);
  // two active places at one point, each counted once
  assert.equal(new Set(files.placeYears.map((row) => row.site_id)).size, 2);
  assert.deepEqual([...countPlacesByYear(files.placeYears, "present").entries()], [[2013, 2], [2018, 2], [2023, 2]]);
});

test("a rejection by kind on review_v2 is listed for curators", async () => {
  const w = await scene();
  w.curator = await w.addUser("curator-subject", ["curator"]);
  await w.addTask({ task_id: "task_r", status: "needs_review", candidate_site_id: "candidate:task_r" });
  await w.addDraft({ evidence_draft_id: "task_r:draft", task_id: "task_r", created_by: w.ra._id, draft_status: "submitted" });
  await recordReviewDecision._handler(w.as(w.reviewer), {
    taskId: "task_r",
    decision: { evidence_draft_id: "task_r:draft", review_contract_version: "review_v2", decision_status: "rejected", rejection_kind: "civic_observance", decision_note: "An Anzac service at the cenotaph, not a place of worship." },
  });
  const { page } = await listRejectedCandidates._handler(w.as(w.curator), { countryCode: "NZ", cursor: null });
  assert.deepEqual(page.map((row) => [row.task_id, row.rejection_kind]), [["task_r", "civic_observance"]]);
});
