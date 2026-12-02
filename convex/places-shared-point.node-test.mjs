
import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
const { world, fakeStorage, actionCtx } = await import("./testing/exportWorld.node-test.mjs");
const { submitEvidenceDraftWithOccupancies } = await import("./evidence.ts");
const { confirmAllDerived } = await import("./occupancies.ts");
const { recordReviewDecision, getReviewSnapshot, listIdentityPassagesForDraft } = await import("./reviews.ts");
const { recordAcceptance } = await import("./acceptances.ts");
const { createExportBatch, freezeExportBatch, getExportBundle, listRejectedCandidates } = await import("./exports.ts");
const { countPlacesByYear, assertPlaceYearGrid, assertOneRowPerPlace } = await import("./lib/portalContracts.ts");
globalThis.window = { crypto: globalThis.crypto };
new Function(fs.readFileSync(new URL("../apps/regions/nz/js/occupancy-contract.js", import.meta.url), "utf8"))();
new Function(fs.readFileSync(new URL("../apps/regions/nz/js/definition-rules.js", import.meta.url), "utf8"))();
const mirror = globalThis.window.PowOccupancy;

const L = (c) => "link:" + c.repeat(16);
const PROV = { confidence: "moderate", confidenceBasis: "Read directly.", sourceBasis: "named_public_source", sourceTitle: "Parish history", sourceReference: "https://example.org/history", sourceAccount: "The history dates the worship here.", privacyFlag: "clear" };
const card = (link, over) => ({ contractVersion: "occupancy_v2", linkId: link, cardKind: "period", occurrence: "took_place", establishedBasis: ["named_as_functioning"], coverage: "throughout", useFrequency: "regular", ...PROV, ...over });
const from = (date, basis) => ({ startMode: "known", startDate: date, startBasis: basis });
const to = (date, basis, reason = "unknown") => ({ endMode: "known", endDate: date, endBasis: basis, endReason: reason });
const still = (asof = "2024") => ({ endMode: "still_active", stillActiveAsof: asof });
const met = { finding: "met" };
const allMet = { c1: met, c2: met, c3: met };
let sub = 0;
const submissionId = () => "33333333-3333-4333-8333-" + String(++sub).padStart(12, "0");

async function scene() {
  const w = world();
  w.ra = await w.addUser("ra-subject", ["ra"]);
  w.reviewer = await w.addUser("reviewer-subject", ["reviewer"]);
  w.pi = await w.addUser("pi-subject", ["pi"]);
  w.admin = await w.addUser("admin-subject", ["admin"]);
  w.curator = await w.addUser("curator-subject", ["curator"]);
  return w;
}
const osm = (taskId, id) => ({ task_id: taskId, matched_current_site_id: "n" + id, osm_object_type: "node", matched_osm_id: String(id) });

async function record(w, taskId, cards, links, taskExtra = {}) {
  await w.addTask({ ...taskExtra, task_id: taskId });
  const draftId = taskId + ":draft";
  await w.addDraft({ evidence_draft_id: draftId, task_id: taskId, created_by: w.ra._id, source_date_or_capture_date: "2024-07" });
  const segments = cards.map((c, i) => mirror.payload({ ...c, segmentIndex: i }));
  await submitEvidenceDraftWithOccupancies._handler(w.as(w.ra), { evidenceDraftId: draftId, clientSubmissionId: submissionId(), segments, links: links.map((l) => mirror.linkPayload(l)) });
  await confirmAllDerived._handler(w.as(w.reviewer), { taskId, parentEvidenceDraftId: draftId });
  return draftId;
}
async function passages(w, taskId) {
  return listIdentityPassagesForDraft._handler(w.as(w.reviewer), { taskId, evidenceDraftId: taskId + ":draft" });
}
async function decide(w, taskId, decision) {
  const evidenceDraftId = taskId + ":draft";
  const snapshot = await getReviewSnapshot._handler(w.as(w.reviewer), { taskId, evidenceDraftId });
  await recordReviewDecision._handler(w.as(w.reviewer), {
    taskId, snapshotHash: snapshot.snapshot_hash,
    decision: { evidence_draft_id: evidenceDraftId, review_contract_version: "review_v2", decision_status: "accepted_for_export", decision_note: "Checked the record and its sources.", criteria_assessment: allMet, ...decision },
  });
  return recordAcceptance._handler(w.as(w.pi), { taskId, outcome: "accepted", note: "Ratifying the reviewer's decision." });
}
async function frozen(w, taskIds) {
  const batch = await createExportBatch._handler(w.as(w.admin), { countryCode: "NZ", taskIds });
  const storage = fakeStorage();
  await freezeExportBatch._handler(actionCtx(w, storage), { exportBatchId: batch.export_batch_id });
  const bundle = await getExportBundle._handler(actionCtx(w, storage), { exportBatchId: batch.export_batch_id });
  const lines = (text) => text.split("\n").filter(Boolean).map((line) => JSON.parse(line));
  const csv = bundle.files.site_evidence_wide_csv.split("\n").filter(Boolean).map((line) => line.split(","));
  return { placeYears: lines(bundle.files.place_year_states_jsonl), registry: lines(bundle.files.place_registry_jsonl), useLinks: lines(bundle.files.community_use_links_jsonl), placeLinks: lines(bundle.files.place_links_jsonl), wide: csv.slice(1).map((row) => Object.fromEntries(csv[0].map((name, i) => [name, row[i]]))) };
}
const counts = (rows, status = "present") => Object.fromEntries(countPlacesByYear(rows, status));
function checkGrid(files) {
  assertPlaceYearGrid(files.placeYears, files.registry, [2013, 2018, 2023]);
  assertOneRowPerPlace(files.registry);
  assertOneRowPerPlace(files.wide);
}


// two places at one osm point (definition 0.1.7, worked examples): whichever
// task is accepted first, each place keeps its own site_id, links between
// them resolve to registry places, and counting distinct site_id values
// gives two places
const { submitEvidenceDraft } = await import("./evidence.ts");
const { backfillRegistry } = await import("./places.ts");
const { assignLinkCommunity } = await import("./occupancies.ts");
const { rederiveUnconfirmed } = await import("./derivationMigration.ts");
const { UNCERTAIN_GROUPING_REFUSAL } = await import("./lib/reviewDecisionV2.ts");

const chapel = (link) => [card(link, { ...from("2000", "first_seen_only"), ...still() })];
const pointCount = (files) => new Set(files.placeYears.map((row) => row.map_ref)).size;

for (const order of ["chapel first", "prayer room first"]) {
  test(`shared point (${order}): a chapel and a prayer room under different bodies keep two site_ids, linked by sharing a precinct, and count as two`, async () => {
    const w = await scene();
    const A = L("a"), B = L("b");
    await record(w, "task_chapel", chapel(A), [{ link_id: A, community_label: "Catholic chaplaincy" }], osm("task_chapel", 4100));
    await record(w, "task_prayer", chapel(B), [{ link_id: B, community_label: "Muslim association" }], osm("task_prayer", 4100));
    const chapelDecision = { identity_decision: "same_site" };
    const prayerDecision = { identity_decision: "new_candidate", place_links: [{ link_type: "shares_precinct", other_place_ref: "task_chapel", start: { mode: "known", date: "2000" } }] };
    const results = order === "chapel first"
      ? [await decide(w, "task_chapel", chapelDecision), await decide(w, "task_prayer", prayerDecision)]
      : [await decide(w, "task_prayer", prayerDecision), await decide(w, "task_chapel", chapelDecision)];
    assert.notEqual(results[0].site_id, results[1].site_id);
    const files = await frozen(w, ["task_chapel", "task_prayer"]);
    checkGrid(files);
    assert.deepEqual(counts(files.placeYears), { 2013: 2, 2018: 2, 2023: 2 });
    assert.equal(pointCount(files), 1, "one osm object");
    // the link names the chapel's registry place in the export
    const chapelSite = w.row("place_refs", "ref", "task_chapel").site_id;
    assert.deepEqual(files.placeLinks.map((row) => [row.link_type, row.to_site_id]), [["shares_precinct", chapelSite]]);
  });
}

test("shared point: a prayer room accepted as a new place before the chapel's task exists takes the point's ref; a same-place decision on the point is then refused, and a new place with a link is accepted", async () => {
  const w = await scene();
  const A = L("a"), B = L("b");
  await record(w, "task_prayer", chapel(B), [{ link_id: B, community_label: "Muslim association" }], osm("task_prayer", 4150));
  const prayer = await decide(w, "task_prayer", { identity_decision: "new_candidate" });
  assert.equal(prayer.site_id, "n4150");
  await record(w, "task_chapel", chapel(A), [{ link_id: A, community_label: "Catholic chaplaincy" }], osm("task_chapel", 4150));
  await assert.rejects(decide(w, "task_chapel", { identity_decision: "same_site" }), /another task \(task_prayer\) recorded as a new place at this point/);
  const chapelResult = await decide(w, "task_chapel", { identity_decision: "new_candidate", place_links: [{ link_type: "shares_precinct", other_place_ref: "n4150" }] });
  assert.notEqual(chapelResult.site_id, "n4150");
  const files = await frozen(w, ["task_chapel", "task_prayer"]);
  checkGrid(files);
  assert.deepEqual(counts(files.placeYears), { 2013: 2, 2018: 2, 2023: 2 });
  assert.equal(files.placeLinks[0].to_site_id, "n4150");
});

test("shared point: a third place names the minted prayer room by its task, and the export names its pow: site_id", async () => {
  const w = await scene();
  const A = L("a"), B = L("b"), C = L("c");
  await record(w, "task_chapel", chapel(A), [{ link_id: A, community_label: "Catholic chaplaincy" }], osm("task_chapel", 4100));
  await record(w, "task_prayer", chapel(B), [{ link_id: B, community_label: "Muslim association" }], osm("task_prayer", 4100));
  await record(w, "task_hall", chapel(C), [{ link_id: C, community_label: "Hall congregation" }], osm("task_hall", 4900));
  await decide(w, "task_chapel", { identity_decision: "same_site" });
  const prayer = await decide(w, "task_prayer", { identity_decision: "new_candidate" });
  await decide(w, "task_hall", { identity_decision: "same_site", place_links: [{ link_type: "shares_precinct", other_place_ref: "task_prayer" }] });
  const files = await frozen(w, ["task_chapel", "task_prayer", "task_hall"]);
  assert.equal(files.placeLinks.length, 1);
  assert.equal(files.placeLinks[0].to_site_id, prayer.site_id);
  assert.match(prayer.site_id, /^pow:/);
});

for (const order of ["church first", "retreat first"]) {
  test(`shared point (${order}): a church closed and reopened by another body as a retreat keeps two site_ids`, async () => {
    const w = await scene();
    const C = L("c"), B = L("b");
    await record(w, "task_church", [card(C, { ...from("1900", "founding_stated"), ...to("2010", "closure_stated", "use_changed") })], [{ link_id: C, community_label: "Anglican parish" }], osm("task_church", 4400));
    await record(w, "task_retreat", [card(B, { ...from("2015", "founding_stated"), ...still() })], [{ link_id: B, community_label: "Buddhist retreat" }], osm("task_retreat", 4400));
    const church = { identity_decision: "same_site" };
    const retreat = { identity_decision: "end_and_new_foundation", place_links: [{ link_type: "by_location", other_place_ref: "task_church" }, { link_type: "reuses_building", other_place_ref: "task_church" }] };
    const results = order === "church first"
      ? [await decide(w, "task_church", church), await decide(w, "task_retreat", retreat)]
      : [await decide(w, "task_retreat", { identity_decision: "new_candidate" }), await decide(w, "task_church", church)];
    assert.notEqual(results[0].site_id, results[1].site_id);
    const files = await frozen(w, ["task_church", "task_retreat"]);
    checkGrid(files);
    assert.deepEqual(counts(files.placeYears), { 2018: 1, 2023: 1 });
    assert.deepEqual(counts(files.placeYears, "absent"), { 2013: 2, 2018: 1, 2023: 1 });
  });
}

test("grouping not settled: acceptance waits while a community's one-body question is answered not sure", async () => {
  const w = await scene();
  const A = L("a"), B = L("b");
  await record(w, "task_rooms", [card(A, { ...from("1990", "first_seen_only"), ...still() }), card(B, { ...from("2005", "arrival_stated"), ...still() })],
    [{ link_id: A, community_label: "Ground-floor chapel" }, { link_id: B, community_label: "Upstairs hall", grouping_basis: "uncertain" }], osm("task_rooms", 4700));
  const p = await passages(w, "task_rooms");
  const findings = p.map((passage) => ({ passage_key: passage.passage_key, passage_date: passage.passage_date, relation: "continues", rejected_reading: "The hall began a new place upstairs.", account_source: "Building records", competing: false }));
  await assert.rejects(decide(w, "task_rooms", { identity_decision: "same_site", identity_findings: findings }), (error) => error.message === UNCERTAIN_GROUPING_REFUSAL);
  assert.equal(w.rows.places.length, 0);
});

test("grouping not settled: a current uncertain link is found after many older links a resubmission left on the draft", async () => {
  const w = await scene();
  const A = L("a"), B = L("b");
  const draftId = await record(w, "task_rooms", [card(A, { ...from("1990", "first_seen_only"), ...still() }), card(B, { ...from("2005", "arrival_stated"), ...still() })],
    [{ link_id: A, community_label: "Ground-floor chapel" }, { link_id: B, community_label: "Upstairs hall", grouping_basis: "uncertain" }], osm("task_rooms", 4710));
  // 41 settled links from earlier submissions that no current period names,
  // held ahead of the current links in the draft's index
  for (let i = 0; i < 41; i += 1) {
    await w.db.insert("occupancy_links", { parent_draft_id: draftId, task_id: "task_rooms", link_id: "link:old" + String(i).padStart(12, "0"), community_label: "Earlier community", grouping_basis: "same_body", created_at: 1, updated_at: 1 });
  }
  const rows = w.rows.occupancy_links;
  const current = rows.filter((row) => row.parent_draft_id === draftId && (row.link_id === A || row.link_id === B));
  for (const row of current) rows.splice(rows.indexOf(row), 1);
  rows.push(...current);
  const p = await passages(w, "task_rooms");
  const findings = p.map((passage) => ({ passage_key: passage.passage_key, passage_date: passage.passage_date, relation: "continues", rejected_reading: "The hall began a new place upstairs.", account_source: "Building records", competing: false }));
  await assert.rejects(decide(w, "task_rooms", { identity_decision: "same_site", identity_findings: findings }), (error) => error.message === UNCERTAIN_GROUPING_REFUSAL);
  assert.equal(w.rows.places.length, 0);
});

// the registry's data-safety rules, on legacy rows and live acceptances
async function people() {
  const w = world();
  w.ra = await w.addUser("ra-subject", ["ra"]);
  w.reviewer = await w.addUser("reviewer-subject", ["reviewer"]);
  w.pi = await w.addUser("pi-subject", ["pi"]);
  return w;
}
const osmTask = (taskId, osmId, extra = {}) => ({ task_id: taskId, status: "in_progress", matched_current_site_id: "n" + osmId, osm_object_type: "node", matched_osm_id: String(osmId), ...extra });
let drafts = 0;
async function acceptV1(w, taskId, decision = {}) {
  const evidenceDraftId = taskId + ":draft_" + (++drafts);
  await w.addDraft({ evidence_draft_id: evidenceDraftId, task_id: taskId, created_by: w.ra._id });
  await submitEvidenceDraft._handler(w.as(w.ra), { evidenceDraftId });
  const snapshot = await getReviewSnapshot._handler(w.as(w.reviewer), { taskId, evidenceDraftId });
  await recordReviewDecision._handler(w.as(w.reviewer), { taskId, decision: { evidence_draft_id: evidenceDraftId, decision_status: "accepted_for_export", decision_note: "Checked the directory entry in full.", ...decision }, snapshotHash: snapshot.snapshot_hash });
  return await recordAcceptance._handler(w.as(w.pi), { taskId, outcome: "accepted", note: "Ratifying the reviewer's decision." });
}
async function legacyAccepted(w, task, decision = {}) {
  await w.addTask({ ...task, status: "pi_accepted" });
  const decisionId = task.task_id + ":review:legacy";
  await w.db.insert("review_decisions", { review_decision_id: decisionId, task_id: task.task_id, evidence_draft_id: task.task_id + ":draft", reviewer_user_id: w.reviewer._id, decision_status: "accepted_for_export", decision_note: "Checked before the registry.", created_at: 10, updated_at: 10, ...decision });
  await w.db.insert("task_acceptances", { acceptance_id: task.task_id + ":acceptance:legacy", task_id: task.task_id, review_decision_id: decisionId, pi_user_id: w.pi._id, outcome: "accepted", note: "Ratified before the registry.", self_decided: false, created_at: 11 });
}
const outcomes = (run) => run.tasks.map((row) => [row.task_id, row.outcome, row.site_id]);

test("a duplicate whose place is not registered yet is refused live, and registers after its target", async () => {
  const w = await people();
  await legacyAccepted(w, osmTask("task_a", 11), { identity_decision: "same_site" });
  await w.addTask(osmTask("task_b", 12));
  await assert.rejects(acceptV1(w, "task_b", { identity_decision: "duplicate", linked_site_ids: ["n11"] }), /not in the place registry yet/);
  assert.equal(w.rows.places.length, 0);
  await backfillRegistry._handler(w.ctx, { dryRun: false, cursor: null });
  const dup = await acceptV1(w, "task_b", { identity_decision: "duplicate", linked_site_ids: ["n11"] });
  assert.equal(dup.site_id, "n11");
  assert.deepEqual(w.rows.places.map((row) => row.site_id), ["n11"]);
});

for (const order of ["duplicate first", "target first"]) {
  test(`backfill (${order}): a duplicate never gets a place of its own, and the dry run reports what the write run writes`, async () => {
    const w = await people();
    const target = () => legacyAccepted(w, osmTask("task_a", 11), { identity_decision: "same_site" });
    const duplicate = () => legacyAccepted(w, osmTask("task_b", 12), { identity_decision: "duplicate", linked_site_ids: ["task_a"] });
    if (order === "duplicate first") { await duplicate(); await target(); } else { await target(); await duplicate(); }
    const dry = await backfillRegistry._handler(w.ctx, { dryRun: true, cursor: null });
    const wet = await backfillRegistry._handler(w.ctx, { dryRun: false, cursor: null });
    assert.deepEqual(outcomes(dry), outcomes(wet));
    assert.ok(wet.tasks.some((row) => row.task_id === "task_b" && (row.outcome === "refused" || row.outcome === "deferred")));
    await backfillRegistry._handler(w.ctx, { dryRun: false, cursor: null });
    assert.deepEqual(w.rows.places.map((row) => row.site_id), ["n11"]);
    assert.equal(w.rows.place_refs.find((row) => row.ref === "task_b").site_id, "n11");
  });
}

test("backfill: two accepted tasks on one osm object, by osm id alone or under two spellings, are reported, never written unreviewed", async () => {
  const w = await people();
  await legacyAccepted(w, { task_id: "task_c", osm_object_type: "node", matched_osm_id: "22" });
  await legacyAccepted(w, { task_id: "task_d", osm_object_type: "node", matched_osm_id: "22" });
  await legacyAccepted(w, { task_id: "task_e", matched_current_site_id: "n33" });
  await legacyAccepted(w, { task_id: "task_f", matched_current_site_id: "osm:node/33" });
  const dry = await backfillRegistry._handler(w.ctx, { dryRun: true, cursor: null });
  const wet = await backfillRegistry._handler(w.ctx, { dryRun: false, cursor: null });
  assert.deepEqual(outcomes(dry), outcomes(wet));
  assert.deepEqual(wet.tasks.map((row) => [row.task_id, row.outcome]), [["task_c", "collision"], ["task_d", "deferred"], ["task_e", "collision"], ["task_f", "deferred"]]);
  assert.equal(w.rows.places.length, 0);
});

test("a v1 split retires the place it split from, which then points to the new place", async () => {
  const w = await people();
  await w.addTask(osmTask("task_1", 300));
  await w.addTask(osmTask("task_2", 301));
  await acceptV1(w, "task_1", { identity_decision: "same_site" });
  const split = await acceptV1(w, "task_2", { identity_decision: "split", linked_site_ids: ["n300"] });
  assert.equal(split.site_id, "n301");
  assert.deepEqual(w.rows.places.map((row) => [row.site_id, row.status, row.replaced_by]), [["n300", "retired", ["n301"]], ["n301", "active", []]]);
});

test("a grandfathered site_id names its own place in a link, although another place shares its osm point", async () => {
  const w = await people();
  await w.addTask(osmTask("task_1", 500));
  await w.addTask(osmTask("task_2", 500));
  await w.addTask(osmTask("task_3", 600));
  await acceptV1(w, "task_1", { identity_decision: "same_site" });
  const second = await acceptV1(w, "task_2", { identity_decision: "new_candidate" });
  assert.match(second.site_id, /^pow:/);
  const dup = await acceptV1(w, "task_3", { identity_decision: "duplicate", linked_site_ids: ["n500"] });
  assert.equal(dup.site_id, "n500");
});

test("matching a community is refused on a decided record", async () => {
  const w = await people();
  await w.addTask(osmTask("task_x", 91));
  await acceptV1(w, "task_x", { identity_decision: "same_site" });
  const draft = w.rows.evidence_drafts.find((row) => row.task_id === "task_x");
  assert.equal(draft.draft_status, "accepted_for_export");
  await w.db.insert("occupancy_links", { parent_draft_id: draft.evidence_draft_id, task_id: "task_x", link_id: "link:x1", community_label: "A", created_at: 1, updated_at: 1 });
  await w.db.insert("communities", { community_id: "community:aaaaaaaaaaaaaaaa", community_type: "congregation", name: "Some", aliases: [], created_by: w.reviewer._id, created_from_task_id: "task_x", created_at: 1 });
  for (const who of ["ra", "reviewer"]) {
    await assert.rejects(
      assignLinkCommunity._handler(w.as(w[who]), { parentDraftId: draft.evidence_draft_id, linkId: "link:x1", communityId: "community:aaaaaaaaaaaaaaaa" }),
      /decided, superseded, or withdrawn/,
    );
  }
  assert.equal(w.rows.occupancy_links[0].community_id, undefined);
});
