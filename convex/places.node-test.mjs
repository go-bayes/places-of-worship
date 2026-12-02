import assert from "node:assert/strict";
import test from "node:test";
import { world, draftContent } from "./testing/exportWorld.node-test.mjs";

// the place registry (definition 0.1.7): site_id is minted at pi acceptance, an existing map ref is kept as
// the site_id, two places can share one osm point, a merge or split retires
// a place and names its replacements, and nothing is deleted or reused

const { submitEvidenceDraft } = await import("./evidence.ts");
const { recordReviewDecision, getReviewSnapshot } = await import("./reviews.ts");
const { recordAcceptance } = await import("./acceptances.ts");
const { reopenTask } = await import("./tasks.ts");
const { backfillRegistry } = await import("./places.ts");
const { mintSiteId, applyPlacePlan, planPlace } = await import("./lib/placeRegistry.ts");
const { mapRefOf, registryRefsOf, refSpellings } = await import("./lib/placeRefs.ts");
const { MINTED_SITE_ID_PATTERN } = await import("./lib/portalContracts.ts");

async function people() {
  const w = world();
  w.ra = await w.addUser("ra-subject", ["ra"]);
  w.reviewer = await w.addUser("reviewer-subject", ["reviewer"]);
  w.pi = await w.addUser("pi-subject", ["pi"]);
  return w;
}

// an osm-matched task, in the form the nz map gives it
function osmTask(taskId, osmId, extra = {}) {
  return {
    task_id: taskId,
    status: "in_progress",
    matched_current_site_id: `n${osmId}`,
    osm_object_type: "node",
    matched_osm_id: String(osmId),
    ...extra,
  };
}

let draftCounter = 0;
async function accept(w, taskId, decision = {}, { draftId } = {}) {
  const evidenceDraftId = draftId ?? `${taskId}:draft_${++draftCounter}`;
  if (w.row("evidence_drafts", "evidence_draft_id", evidenceDraftId) === null) {
    await w.addDraft({ evidence_draft_id: evidenceDraftId, task_id: taskId, created_by: w.ra._id });
  }
  await submitEvidenceDraft._handler(w.as(w.ra), { evidenceDraftId });
  const snapshot = await getReviewSnapshot._handler(w.as(w.reviewer), { taskId, evidenceDraftId });
  await recordReviewDecision._handler(w.as(w.reviewer), {
    taskId,
    decision: {
      evidence_draft_id: evidenceDraftId,
      decision_status: "accepted_for_export",
      decision_note: "Checked the directory entry in full.",
      ...decision,
    },
    snapshotHash: snapshot.snapshot_hash,
  });
  return await recordAcceptance._handler(w.as(w.pi), { taskId, outcome: "accepted", note: "Ratifying the reviewer's decision." });
}

const place = (w, siteId) => w.row("places", "site_id", siteId);
const refsOf = (w, siteId) => w.rows.place_refs.filter((row) => row.site_id === siteId).map((row) => `${row.ref_kind}:${row.ref}`).sort();

test("place registry: an accepted task with a map ref keeps that ref as its site_id, with its refs and the acceptance stamped", async () => {
  const w = await people();
  await w.addTask(osmTask("task_1", 101));
  const result = await accept(w, "task_1", { identity_decision: "same_site" });
  assert.equal(result.site_id, "n101");
  const row = place(w, "n101");
  assert.equal(row.status, "active");
  assert.deepEqual(row.replaced_by, []);
  assert.equal(row.minted_from_task_id, "task_1");
  assert.equal(row.minted_acceptance_id, result.acceptance_id);
  assert.deepEqual(refsOf(w, "n101"), ["osm:n101", "osm:osm:node/101", "task:task_1"]);
  const acceptance = w.row("task_acceptances", "acceptance_id", result.acceptance_id);
  assert.equal(acceptance.site_registry_id, "n101");
});

test("place registry: a task with no map ref is minted a pow: id at acceptance; a return mints nothing", async () => {
  const w = await people();
  await w.addTask({ task_id: "task_1", status: "in_progress" });
  const result = await accept(w, "task_1");
  assert.match(result.site_id, MINTED_SITE_ID_PATTERN);
  assert.equal(w.rows.places.length, 1);

  await w.addTask({ task_id: "task_2", status: "in_progress" });
  const draftId = "task_2:draft_x";
  await w.addDraft({ evidence_draft_id: draftId, task_id: "task_2", created_by: w.ra._id });
  await submitEvidenceDraft._handler(w.as(w.ra), { evidenceDraftId: draftId });
  const snapshot = await getReviewSnapshot._handler(w.as(w.reviewer), { taskId: "task_2", evidenceDraftId: draftId });
  await recordReviewDecision._handler(w.as(w.reviewer), {
    taskId: "task_2",
    decision: { evidence_draft_id: draftId, decision_status: "accepted_for_export", decision_note: "Checked the directory entry in full." },
    snapshotHash: snapshot.snapshot_hash,
  });
  const returned = await recordAcceptance._handler(w.as(w.pi), { taskId: "task_2", outcome: "returned", note: "Please check the date again." });
  assert.equal(returned.site_id, undefined);
  assert.equal(w.rows.places.length, 1);
});

test("place registry: two places at one osm point coexist; a same-site task joins the place whose site_id is the point, and a duplicate naming a site_id or a task joins that place", async () => {
  const w = await people();
  await w.addTask(osmTask("task_1", 500));
  await w.addTask(osmTask("task_2", 500));
  await w.addTask(osmTask("task_3", 500));
  await w.addTask(osmTask("task_4", 777));
  await w.addTask(osmTask("task_5", 778));
  await w.addTask(osmTask("task_6", 900));
  const first = await accept(w, "task_1", { identity_decision: "same_site" });
  assert.equal(first.site_id, "n500");
  // a second chapel at the same hospital point is a new place
  const second = await accept(w, "task_2", { identity_decision: "new_candidate" });
  assert.match(second.site_id, MINTED_SITE_ID_PATTERN);
  assert.equal(place(w, second.site_id).status, "active");
  assert.deepEqual(
    w.rows.place_refs.filter((row) => row.ref === "n500").map((row) => row.site_id).sort(),
    [second.site_id, "n500"].sort(),
  );
  // n500 is the first chapel's site_id: a same-site task on the point joins
  // it, and the minted chapel, which only sits at the point, is left out
  const third = await accept(w, "task_3", { identity_decision: "same_site" });
  assert.equal(third.site_id, "n500");
  // a duplicate that names the site_id n500 joins that place, although
  // the osm point is shared
  const fourth = await accept(w, "task_4", { identity_decision: "duplicate", linked_site_ids: ["n500"] });
  assert.equal(fourth.site_id, "n500");
  // a duplicate that names the first place's task resolves to it
  await accept(w, "task_6", { identity_decision: "same_site" });
  const dup = await accept(w, "task_5", { identity_decision: "duplicate", linked_site_ids: ["task_6"] });
  assert.equal(dup.site_id, "n900");
  assert.ok(refsOf(w, "n900").includes("task:task_5"));
  assert.equal(w.rows.places.length, 3);
});

test("place registry: reopening and re-accepting keeps the task's site_id", async () => {
  const w = await people();
  await w.addTask(osmTask("task_1", 202));
  const first = await accept(w, "task_1", { identity_decision: "same_site" });
  await reopenTask._handler(w.as(w.reviewer), { taskId: "task_1", reason: "Reopening to add a corrected record." });
  const again = await accept(w, "task_1", { identity_decision: "same_site" });
  assert.equal(again.site_id, first.site_id);
  assert.equal(w.rows.places.length, 1);
  assert.equal(w.rows.place_refs.filter((row) => row.ref === "task_1").length, 1);
});

test("place registry: an accepted merge retires the task's place, naming the place it was merged into; nothing is deleted", async () => {
  const w = await people();
  await w.addTask(osmTask("task_1", 700));
  await w.addTask(osmTask("task_2", 800));
  await accept(w, "task_1", { identity_decision: "same_site" });
  const merged = await accept(w, "task_2", { identity_decision: "merge", linked_site_ids: ["n700"] });
  assert.equal(merged.site_id, "n800");
  const retired = place(w, "n800");
  assert.equal(retired.status, "retired");
  assert.deepEqual(retired.replaced_by, ["n700"]);
  assert.equal(retired.retired_by_acceptance_id, merged.acceptance_id);
  assert.equal(place(w, "n700").status, "active");
  assert.equal(w.rows.places.length, 2);
});

test("place registry: a merge into a place the registry does not hold is refused", async () => {
  const w = await people();
  await w.addTask(osmTask("task_2", 800));
  await assert.rejects(
    accept(w, "task_2", { identity_decision: "merge", linked_site_ids: ["n999"], confirm_unmatched_links: true }),
    /not in the place registry yet/,
  );
  assert.equal(w.rows.places.length, 0);
});

test("place registry: a typed split_from link retires the source, which then points to the new place", async () => {
  const w = await people();
  await w.addTask(osmTask("task_1", 300));
  await w.addTask({ task_id: "task_2", status: "in_progress", candidate_site_id: "candidate:task_2" });
  await accept(w, "task_1", { identity_decision: "same_site" });
  const t2 = w.row("tasks", "task_id", "task_2");
  const plan = await planPlace(w.ctx, t2, { review_decision_id: "d2", identity_decision: "split" }, [{ link_type: "split_from", to_ref: "n300" }]);
  assert.deepEqual(plan.retire_into_self, ["n300"]);
  assert.equal(plan.outcome, "grandfathered");
  assert.equal(plan.site_id, "candidate:task_2");
  const resolved = await applyPlacePlan(w.ctx, t2, plan, "acceptance-x", 1);
  assert.equal(resolved.site_id, "candidate:task_2");
  assert.equal(place(w, "n300").status, "retired");
  assert.deepEqual(place(w, "n300").replaced_by, ["candidate:task_2"]);
  assert.equal(place(w, "candidate:task_2").status, "active");
});

// a place split into two successors: each successor is added to the
// source, which stays retired; neither successor retires the other
for (const order of [["task_2", "task_3"], ["task_3", "task_2"]]) {
  test(`place registry: two splits from one place leave both successors active (${order.join(" then ")})`, async () => {
    const w = await people();
    await w.addTask(osmTask("task_1", 300));
    await w.addTask({ task_id: "task_2", status: "in_progress", candidate_site_id: "candidate:task_2" });
    await w.addTask({ task_id: "task_3", status: "in_progress", candidate_site_id: "candidate:task_3" });
    await accept(w, "task_1", { identity_decision: "same_site" });
    for (const taskId of order) {
      const task = w.row("tasks", "task_id", taskId);
      const plan = await planPlace(w.ctx, task, { review_decision_id: `d_${taskId}`, identity_decision: "split" }, [{ link_type: "split_from", to_ref: "n300" }]);
      assert.deepEqual(plan.retire_into_self, ["n300"]);
      await applyPlacePlan(w.ctx, task, plan, `acceptance_${taskId}`, 1);
    }
    assert.equal(place(w, "n300").status, "retired");
    assert.deepEqual(place(w, "n300").replaced_by, ["candidate:task_2", "candidate:task_3"]);
    assert.equal(place(w, "n300").retired_by_acceptance_id, `acceptance_${order[0]}`);
    assert.equal(place(w, "candidate:task_2").status, "active");
    assert.equal(place(w, "candidate:task_3").status, "active");
    assert.deepEqual(place(w, "candidate:task_2").replaced_by, []);
    assert.deepEqual(place(w, "candidate:task_3").replaced_by, []);
    // two active places, so two places are counted
    assert.equal(w.rows.places.filter((row) => row.status === "active").length, 2);
  });
}

test("place registry: a duplicate that also records a shared precinct reuses the place it repeats", async () => {
  const w = await people();
  await w.addTask(osmTask("task_1", 351));
  await w.addTask(osmTask("task_2", 352));
  await w.addTask(osmTask("task_3", 353));
  await accept(w, "task_1", { identity_decision: "same_site" });
  await accept(w, "task_2", { identity_decision: "same_site" });
  const task = w.row("tasks", "task_id", "task_3");
  const plan = await planPlace(w.ctx, task, { review_decision_id: "d3", identity_decision: "duplicate", linked_site_ids: ["n351"] }, [{ link_type: "shares_precinct", to_ref: "n352" }]);
  assert.deepEqual([plan.outcome, plan.site_id], ["reused", "n351"]);
});

test("grandfather_map_refs_as_site_id: a new place takes its map ref as its site_id by default; with the default off it gets a minted id", async () => {
  const w = await people();
  await w.addTask(osmTask("task_1", 910));
  const task = w.row("tasks", "task_id", "task_1");
  const kept = await planPlace(w.ctx, task, { review_decision_id: "d1", identity_decision: "same_site" }, []);
  assert.deepEqual([kept.outcome, kept.site_id], ["grandfathered", "n910"]);
  const minted = await planPlace(w.ctx, task, { review_decision_id: "d1", identity_decision: "same_site" }, [], "auto", false);
  assert.deepEqual([minted.outcome, minted.site_id], ["minted", null]);
  const resolved = await applyPlacePlan(w.ctx, task, minted, "acceptance-1", 1);
  assert.match(resolved.site_id, MINTED_SITE_ID_PATTERN);
  // the map ref is still one of the place's refs
  assert.ok(refsOf(w, resolved.site_id).some((ref) => ref.endsWith(":n910")));
});

test("place registry: an id is never reused: a site_id already held is refused, and minting skips a held id", async () => {
  const w = await people();
  await w.addTask(osmTask("task_1", 404));
  await accept(w, "task_1", { identity_decision: "same_site" });
  const t1 = w.row("tasks", "task_id", "task_1");
  await assert.rejects(
    applyPlacePlan(w.ctx, { ...t1, task_id: "task_9" }, { outcome: "grandfathered", site_id: "n404", refs: [], retire_self_into: [], retire_into_self: [] }, "a", 1),
    /already in the place registry/,
  );
  const id = mintSiteId((bytes) => bytes.fill(1));
  assert.equal(id, "pow:" + "b".repeat(26));
  assert.match(mintSiteId(), MINTED_SITE_ID_PATTERN);
});

test("place registry: refs: the map ref, both osm spellings and every task id", () => {
  assert.equal(mapRefOf({ task_id: "t", matched_current_site_id: " n5 " }), "n5");
  assert.equal(mapRefOf({ task_id: "t", candidate_site_id: "candidate:t" }), "candidate:t");
  assert.equal(mapRefOf({ task_id: "t", osm_object_type: "way", matched_osm_id: "9" }), "osm:way/9");
  assert.equal(mapRefOf({ task_id: "t", source_record_id: "rec-1" }), null);
  assert.deepEqual(refSpellings("w12"), ["w12", "osm:way/12"]);
  assert.deepEqual(refSpellings("osm:relation/3"), ["osm:relation/3", "r3"]);
  assert.deepEqual(
    registryRefsOf({ task_id: "t", matched_current_site_id: "osm:node/5", osm_object_type: "node", matched_osm_id: "5", source_record_id: "rec-1" }),
    [{ ref: "t", ref_kind: "task" }, { ref: "osm:node/5", ref_kind: "osm" }, { ref: "rec-1", ref_kind: "source_record" }],
  );
});

// accepted before the registry existed: an accepted decision and acceptance,
// written straight to the tables, and no place
async function legacyAccepted(w, task, decision = {}) {
  await w.addTask({ ...task, status: "pi_accepted" });
  const decisionId = `${task.task_id}:review:legacy`;
  await w.db.insert("review_decisions", {
    review_decision_id: decisionId,
    task_id: task.task_id,
    evidence_draft_id: `${task.task_id}:draft`,
    reviewer_user_id: w.reviewer._id,
    decision_status: "accepted_for_export",
    decision_note: "Checked before the registry.",
    created_at: 10,
    updated_at: 10,
    ...decision,
  });
  await w.db.insert("task_acceptances", {
    acceptance_id: `${task.task_id}:acceptance:legacy`,
    task_id: task.task_id,
    review_decision_id: decisionId,
    pi_user_id: w.pi._id,
    outcome: "accepted",
    note: "Ratified before the registry.",
    self_decided: false,
    created_at: 11,
  });
}

test("backfillRegistry: a dry run writes nothing and reports collisions; a write run registers the rest; a reviewed collision is written; a rerun finds every task registered", async () => {
  const w = await people();
  await legacyAccepted(w, osmTask("task_a", 11));
  await legacyAccepted(w, { task_id: "task_b" });
  await legacyAccepted(w, osmTask("task_c", 22));
  await legacyAccepted(w, osmTask("task_d", 22));

  const dry = await backfillRegistry._handler(w.ctx, { dryRun: true, cursor: null });
  assert.equal(dry.is_done, true);
  // task_d shares task_c's point on the same page: it waits for a rerun, in
  // the dry run and the write run alike
  assert.deepEqual(dry.counts, { already_registered: 0, reused: 0, minted: 1, grandfathered: 1, collision: 1, refused: 0, deferred: 1 });
  const byTask = Object.fromEntries(dry.tasks.map((row) => [row.task_id, row]));
  assert.equal(byTask.task_a.site_id, "n11");
  assert.deepEqual(byTask.task_c.other_task_ids, ["task_d"]);
  assert.equal(byTask.task_d.outcome, "deferred");
  assert.equal(w.rows.places.length, 0);
  assert.equal(w.rows.place_refs.length, 0);

  const wet = await backfillRegistry._handler(w.ctx, { dryRun: false, cursor: null, pageSize: 2 });
  assert.equal(wet.is_done, false);
  const rest = await backfillRegistry._handler(w.ctx, { dryRun: false, cursor: wet.continue_cursor, pageSize: 2 });
  assert.equal(rest.is_done, true);
  assert.equal(w.rows.places.length, 2);
  assert.equal(w.row("task_acceptances", "task_id", "task_a").site_registry_id, "n11");
  assert.match(w.row("task_acceptances", "task_id", "task_b").site_registry_id, MINTED_SITE_ID_PATTERN);
  assert.equal(w.row("task_acceptances", "task_id", "task_c").site_registry_id, undefined);

  // after review: task_c and task_d are two places at one point
  const reviewed = await backfillRegistry._handler(w.ctx, {
    dryRun: false,
    cursor: null,
    collisionResolutions: [{ task_id: "task_c", resolve: "own_place" }, { task_id: "task_d", resolve: "own_place" }],
  });
  assert.equal(reviewed.counts.already_registered, 2);
  assert.equal(reviewed.counts.grandfathered, 1);
  assert.equal(reviewed.counts.deferred, 1);
  const rerun = await backfillRegistry._handler(w.ctx, {
    dryRun: false,
    cursor: null,
    collisionResolutions: [{ task_id: "task_d", resolve: "own_place" }],
  });
  assert.equal(rerun.counts.minted, 1);
  assert.equal(place(w, "n22").minted_from_task_id, "task_c");
  assert.equal(w.rows.places.length, 4);

  const again = await backfillRegistry._handler(w.ctx, { dryRun: true, cursor: null });
  assert.equal(again.counts.already_registered, 4);
});

test("backfillRegistry: a reviewed collision may join the place its map ref already names", async () => {
  const w = await people();
  await legacyAccepted(w, osmTask("task_c", 22), { identity_decision: "same_site" });
  await legacyAccepted(w, osmTask("task_d", 22), { identity_decision: "new_candidate" });
  const first = await backfillRegistry._handler(w.ctx, { dryRun: false, cursor: null });
  // the two tasks share a map ref: the first waits as a collision, and the
  // second, on the same page, is deferred
  assert.equal(first.counts.collision, 1);
  assert.equal(first.counts.deferred, 1);
  await backfillRegistry._handler(w.ctx, { dryRun: false, cursor: null, collisionResolutions: [{ task_id: "task_c", resolve: "own_place" }] });
  const joined = await backfillRegistry._handler(w.ctx, { dryRun: false, cursor: null, collisionResolutions: [{ task_id: "task_d", resolve: "join_map_ref_place" }] });
  assert.equal(joined.counts.reused, 1);
  assert.equal(w.rows.places.length, 1);
  assert.ok(refsOf(w, "n22").includes("task:task_d"));
});

// forward resolution (a same-site or duplicate decision naming a retired
// place) follows replacements to the end, and an incomplete lookup is
// refused rather than read as naming no place, so it never mints
test("place registry: after more than sixteen successive splits, a same-site task on the original map ref joins the surviving place and mints nothing", async () => {
  const w = await people();
  await w.addTask(osmTask("task_0", 900));
  await accept(w, "task_0", { identity_decision: "same_site" });
  let previous = "n900";
  for (let index = 1; index <= 20; index += 1) {
    await w.addTask({ task_id: `task_${index}`, status: "in_progress", candidate_site_id: `candidate:task_${index}` });
    await accept(w, `task_${index}`, { identity_decision: "split", linked_site_ids: [previous] });
    previous = `candidate:task_${index}`;
  }
  const before = w.rows.places.length;
  await w.addTask(osmTask("task_late", 900));
  const result = await accept(w, "task_late", { identity_decision: "same_site" });
  assert.equal(result.site_id, "candidate:task_20");
  assert.equal(w.rows.places.length, before);
  assert.deepEqual(w.rows.places.filter((row) => row.status === "active").map((row) => row.site_id), ["candidate:task_20"]);
  // a duplicate naming the original place also resolves to the survivor
  await w.addTask({ task_id: "task_dup", status: "in_progress", candidate_site_id: "candidate:task_dup" });
  assert.equal((await accept(w, "task_dup", { identity_decision: "duplicate", linked_site_ids: ["n900"] })).site_id, "candidate:task_20");
  assert.equal(w.rows.places.length, before);
});

test("place registry: a lineage with a missing replacement, a retired place naming none, or a cycle refuses the acceptance and mints nothing", async () => {
  const cases = [
    ["missing", [["n910", ["pow:missingmissingmissingmiss"]]], /is not in the place registry/],
    ["empty", [["n910", []]], /names no place that replaces it/],
    ["cycle", [["n910", ["pow:loopaloopaloopaloopaloopa"]], ["pow:loopaloopaloopaloopaloopa", ["n910"]]], /form a cycle/],
  ];
  for (const [label, rows, message] of cases) {
    const w = await people();
    for (const [siteId, replacedBy] of rows) {
      await w.db.insert("places", { site_id: siteId, status: "retired", replaced_by: replacedBy, minted_from_task_id: "task_gone", minted_acceptance_id: "acceptance_gone", created_at: 1 });
    }
    await w.db.insert("place_refs", { site_id: "n910", ref: "n910", ref_kind: "osm", created_at: 1 });
    const before = w.rows.places.length;
    await w.addTask(osmTask("task_late", 910));
    await assert.rejects(accept(w, "task_late", { identity_decision: "same_site" }), message, label);
    assert.equal(w.rows.places.length, before, label);
  }
});

test("place registry: a ref naming a place the registry does not hold is refused rather than read as naming none", async () => {
  const w = await people();
  await w.db.insert("place_refs", { site_id: "pow:ghostghostghostghostghostg", ref: "n920", ref_kind: "osm", created_at: 1 });
  await w.addTask(osmTask("task_late", 920));
  await assert.rejects(accept(w, "task_late", { identity_decision: "same_site" }), /which is not in the place registry/);
  assert.equal(w.rows.places.length, 0);
});
