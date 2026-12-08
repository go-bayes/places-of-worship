import assert from "node:assert/strict";
import test from "node:test";
import { world, draftContent, fakeStorage, actionCtx, utf8Length } from "./testing/exportWorld.node-test.mjs";

// The in-memory harness (world(), draftContent(), fakeStorage(), actionCtx(),
// the extensionless-import resolve hook, the fixed clock, and the rate
// limiter stub) lives in ./testing/exportWorld.node-test.mjs, shared with
// scripts/export_bundle_fixture.mjs so the committed fixture bundle
// (schemas/fixtures/pow-export-bundle.v1/) is built by the exact same
// harness these tests exercise. It is not folded into
// evidenceVersions.node-test.mjs's own world(): that file is not imported
// from here (importing a *.node-test.mjs file re-registers every one of its
// top-level `test()` calls a second time under node:test), and it is left
// unchanged.

const { submitEvidenceDraft } = await import("./evidence.ts");
const { recordReviewDecision, getReviewSnapshot } = await import("./reviews.ts");
const { recordAcceptance } = await import("./acceptances.ts");
const {
  createExportBatch,
  freezeExportBatch,
  getExportBundle,
  withdrawExportBatch,
  prepareFreeze,
  completeFreeze,
  recordStoredObject,
  composeExportBatches,
  freezeCountryBatches,
  getExportRun,
  EXPORT_BATCH_BYTE_BUDGET,
  EXPORT_BATCH_READ_BUDGET,
} = await import("./exports.ts");
const { BUNDLE_CODEC, gzipBundleFile, gunzipBundleFile, utf8Bytes, sha256Hex } = await import("./lib/bundleCodec.ts");
const { reopenTask } = await import("./tasks.ts");
const { objectHash } = await import("./lib/canonicalJson.ts");
const { sha256 } = await import("./lib/sha256.ts");
const { verifyEvidenceVersionEnvelope } = await import("./lib/evidenceVersions.ts");
const { appendTaskEvent } = await import("./lib/taskEvents.ts");

// the ordinary starting point: an RA with an editable guided draft on an
// unassigned task, plus the other actors the review-side tests need
async function scene({ country = "NZ", taskStatus = "in_progress", draft = {}, task = {} } = {}) {
  const w = world();
  const ra = await w.addUser("ra-subject", ["ra"]);
  const otherRa = await w.addUser("other-ra-subject", ["ra"]);
  const reviewer = await w.addUser("reviewer-subject", ["reviewer"]);
  const admin = await w.addUser("admin-subject", ["admin"]);
  const taskRow = await w.addTask({ task_id: "task_1", country_code: country, status: taskStatus, ...task });
  const draftRow = await w.addDraft({ evidence_draft_id: "task_1:draft_a", task_id: "task_1", created_by: ra._id, ...draft });
  return { ...w, ra, otherRa, reviewer, admin, task: taskRow, draft: draftRow };
}

// carries a task from a fresh guided draft through submission, a
// snapshot-linked accepted-for-export decision, and PI acceptance, so it is
// pi_accepted and ready to enter an export batch
async function reviewAndAccept(w, { taskId = "task_1", evidenceDraftId = "task_1:draft_a", pi } = {}) {
  await submitEvidenceDraft._handler(w.as(w.ra), { evidenceDraftId });
  const snapshot = await getReviewSnapshot._handler(w.as(w.reviewer), { taskId, evidenceDraftId });
  const decision = await recordReviewDecision._handler(w.as(w.reviewer), {
    taskId,
    decision: { evidence_draft_id: evidenceDraftId, decision_status: "accepted_for_export", decision_note: "Checked the directory entry in full." },
    snapshotHash: snapshot.snapshot_hash,
  });
  const acceptance = await recordAcceptance._handler(w.as(pi), {
    taskId,
    outcome: "accepted",
    note: "Ratifying the reviewer's decision.",
  });
  return { decision, acceptance };
}

// a scene already carrying one pi_accepted task and one draft export batch
// naming it, ready to be frozen
async function freezableScene(country = "VU") {
  const w = await scene({ country });
  const pi = await w.addUser("pi-subject", ["pi"]);
  const admin2 = await w.addUser("admin-subject-2", ["admin"]);
  await reviewAndAccept(w, { pi });
  const batch = await createExportBatch._handler(w.as(admin2), { countryCode: country, taskIds: ["task_1"] });
  return { ...w, pi, admin2, batch };
}

// stores every prepared file as the freeze action does (gzip under the
// pinned codec, recorded on the attempt's trail) and returns the storedFiles
// completeFreeze takes
async function storeAttempt(w, storage, prepared, attemptId, user = w.admin2) {
  w.useStorage(storage);
  const storedFiles = [];
  for (const file of prepared.files) {
    const plain = utf8Bytes(file.text);
    const gz = gzipBundleFile(plain);
    const storageId = await storage.store(new Blob([gz]));
    const entry = {
      filename: file.filename,
      storageId,
      sha256: sha256(file.text),
      byteLength: plain.length,
      storedSha256: await sha256Hex(gz),
      storedByteLength: gz.length,
      codec: BUNDLE_CODEC,
    };
    await recordStoredObject._handler(w.as(user), { exportBatchId: prepared.exportBatchId, attemptId, userId: user._id, ...entry });
    storedFiles.push({ ...entry, contentType: file.content_type, encoding: "gzip" });
  }
  return storedFiles;
}

// scenario 1 (brief section 9): successful freeze
test("freezeExportBatch stores and verifies the complete bundle; getExportBundle then serves those bytes untouched by a later row change", async () => {
  const w = await freezableScene();
  const storage = fakeStorage();

  const result = await freezeExportBatch._handler(actionCtx(w, storage), { exportBatchId: w.batch.export_batch_id });
  assert.equal(result.status, "frozen");
  assert.match(result.manifest_hash, /^sha256:[0-9a-f]{64}$/);
  assert.equal(result.file_count, 20);

  const batchRow = w.row("export_batches", "export_batch_id", w.batch.export_batch_id);
  assert.equal(batchRow.status, "frozen");
  assert.equal(batchRow.manifest_hash, result.manifest_hash);
  assert.equal(batchRow.frozen_at, result.frozen_at);
  assert.ok(batchRow.freeze_completed_at >= batchRow.frozen_at);
  assert.equal(batchRow.bundle_contract, "pow-export-bundle.v2");
  assert.equal(batchRow.pending_freeze, undefined);
  assert.ok(Array.isArray(batchRow.frozen_files));
  assert.equal(batchRow.frozen_files.length, 20);
  assert.equal(storage._blobCount(), 20);

  const task = w.row("tasks", "task_id", "task_1");
  assert.equal(task.status, "exported");
  assert.equal(w.events("exported").length, 1);

  const bundle = await getExportBundle._handler(actionCtx(w, storage), { exportBatchId: w.batch.export_batch_id });
  assert.equal(bundle.disposition.status, "frozen");
  assert.equal(bundle.disposition.stored_bytes, true);
  assert.equal(bundle.disposition.verified, true);
  assert.equal(bundle.disposition.processing_allowed, true);
  assert.equal(bundle.export_manifest.manifest_hash, result.manifest_hash);
  assert.equal(bundle.export_manifest.bundle_contract, "pow-export-bundle.v2");
  assert.equal(bundle.export_manifest.hash_contract, "pow-object.v1");

  // files sorted by filename
  const filenames = bundle.export_manifest.files.map((entry) => entry.filename);
  assert.deepEqual(filenames, [...filenames].sort());
  assert.equal(filenames.length, 19);

  // manifest_hash reproduces from the manifest with that member omitted
  const { manifest_hash: storedHash, ...withoutHash } = bundle.export_manifest;
  assert.equal(objectHash(withoutHash), storedHash);

  // every evidence_versions.jsonl envelope verifies
  const versionLines = bundle.files.evidence_versions_jsonl.trim().length > 0
    ? bundle.files.evidence_versions_jsonl.trim().split("\n")
    : [];
  assert.equal(versionLines.length, 1);
  for (const line of versionLines) {
    const row = JSON.parse(line);
    const envelope = JSON.parse(row.envelope_json);
    const verification = verifyEvidenceVersionEnvelope(envelope);
    assert.deepEqual(verification.errors, []);
    assert.equal(verification.valid, true);
  }

  // a direct patch to a draft row afterwards changes nothing in what
  // getExportBundle returns: the frozen batch is never rebuilt from rows
  await w.db.patch(w.draft._id, { evidence_note: "Changed after the freeze completed." });
  const bundleAfterEdit = await getExportBundle._handler(actionCtx(w, storage), { exportBatchId: w.batch.export_batch_id });
  assert.deepEqual(bundleAfterEdit.export_manifest, bundle.export_manifest);
  assert.deepEqual(bundleAfterEdit.files, bundle.files);
});

// scenario 2: freeze-time recheck
test("freezeExportBatch refuses when an included task's export authority no longer holds; the batch stays draft with last_freeze_failure and nothing else changes", async () => {
  const w = await freezableScene();
  const storage = fakeStorage();

  // reopen the task after the batch was created: task_1 is no longer pi_accepted
  await reopenTask._handler(w.as(w.reviewer), { taskId: "task_1", reason: "Reopening before the freeze attempt." });

  // freezeExportBatch itself requires curator or admin; select that actor
  // again before calling it (the last w.as() call above was the reviewer)
  w.as(w.admin2);
  await assert.rejects(
    freezeExportBatch._handler(actionCtx(w, storage), { exportBatchId: w.batch.export_batch_id }),
    /only tasks a principal investigator has accepted/,
  );

  const batchRow = w.row("export_batches", "export_batch_id", w.batch.export_batch_id);
  assert.equal(batchRow.status, "draft");
  assert.ok(batchRow.last_freeze_failure);
  assert.equal(batchRow.pending_freeze, undefined);
  assert.equal(batchRow.frozen_files, undefined);
  assert.equal(storage._blobCount(), 0);

  const task = w.row("tasks", "task_id", "task_1");
  assert.equal(task.status, "reopened");
});

// scenario 3: a row changes between prepareFreeze's capture and completeFreeze
test("a row that changes while blobs are being stored is caught at completion: blobs are deleted and the batch stays draft", async () => {
  const w = await freezableScene();
  const storage = fakeStorage();
  storage._runOnFirstStore(async () => {
    await appendTaskEvent(w.ctx, {
      taskId: "task_1",
      eventType: "note_added",
      actorUserId: w.admin2._id,
      actorRole: "admin",
      reason: "Concurrent write recorded while blobs were being stored.",
    });
  });

  await assert.rejects(
    freezeExportBatch._handler(actionCtx(w, storage), { exportBatchId: w.batch.export_batch_id }),
    /changed between freeze capture and completion/,
  );

  const batchRow = w.row("export_batches", "export_batch_id", w.batch.export_batch_id);
  assert.equal(batchRow.status, "draft");
  assert.ok(batchRow.last_freeze_failure);
  assert.equal(storage._blobCount(), 0);
});

// scenario 4: overlapping freeze attempts
test("completing a superseded freeze attempt is refused on the attempt id; the later attempt still completes", async () => {
  const w = await freezableScene();

  const attemptA = "attempt-a";
  const attemptB = "attempt-b";
  const storage = fakeStorage();
  const preparedA = await prepareFreeze._handler(w.as(w.admin2), {
    exportBatchId: w.batch.export_batch_id,
    userId: w.admin2._id,
    attemptId: attemptA,
  });
  // attempt A stores its first object before B replaces it
  const storedA = await storeAttempt(w, storage, { ...preparedA, exportBatchId: w.batch.export_batch_id }, attemptA);
  const preparedB = await prepareFreeze._handler(w.as(w.admin2), {
    exportBatchId: w.batch.export_batch_id,
    userId: w.admin2._id,
    attemptId: attemptB,
  });
  assert.notEqual(preparedA.manifest_hash, undefined);
  assert.notEqual(preparedB.manifest_hash, undefined);
  // a stale attempt can no longer record objects
  const storedStale = await storeAttempt(w, storage, { ...preparedA, exportBatchId: w.batch.export_batch_id }, attemptA);
  assert.equal(
    w.row("export_batches", "export_batch_id", w.batch.export_batch_id).pending_freeze.stored_objects.filter((entry) => storedStale.some((file) => file.storageId === entry.storage_id)).length,
    0,
  );

  await assert.rejects(
    completeFreeze._handler(w.as(w.admin2), {
      exportBatchId: w.batch.export_batch_id,
      attemptId: attemptA,
      userId: w.admin2._id,
      storedFiles: storedA,
    }),
    /no longer current/,
  );
  assert.equal(w.row("export_batches", "export_batch_id", w.batch.export_batch_id).status, "draft");

  const storedB = await storeAttempt(w, storage, { ...preparedB, exportBatchId: w.batch.export_batch_id }, attemptB);
  const completed = await completeFreeze._handler(w.as(w.admin2), {
    exportBatchId: w.batch.export_batch_id,
    attemptId: attemptB,
    userId: w.admin2._id,
    storedFiles: storedB,
  });
  assert.equal(completed.status, "frozen");
  // attempt A's recorded objects were carried on the trail and discarded
  // when B committed
  assert.ok(storedA.every((file) => !storage._has(file.storageId)));
  assert.equal(completed.manifest_hash, preparedB.manifest_hash);
});

// scenario 5: stored-byte corruption on read-back during the freeze
test("stored-byte corruption on read-back aborts the freeze: blobs deleted, batch stays draft", async () => {
  const w = await freezableScene();
  const storage = fakeStorage();
  storage._corruptNextGet();

  await assert.rejects(
    freezeExportBatch._handler(actionCtx(w, storage), { exportBatchId: w.batch.export_batch_id }),
    /did not verify on read-back/,
  );

  const batchRow = w.row("export_batches", "export_batch_id", w.batch.export_batch_id);
  assert.equal(batchRow.status, "draft");
  assert.ok(batchRow.last_freeze_failure);
  assert.equal(storage._blobCount(), 0);
});

// scenario 6: post-freeze corruption of a stored file
test("post-freeze corruption of a stored file is caught at retrieval, naming the file, and never rebuilt from rows", async () => {
  const w = await freezableScene();
  const storage = fakeStorage();
  await freezeExportBatch._handler(actionCtx(w, storage), { exportBatchId: w.batch.export_batch_id });

  const batchRow = w.row("export_batches", "export_batch_id", w.batch.export_batch_id);
  // a non-empty file: flipping a byte in a zero-length file changes nothing
  const target = batchRow.frozen_files.find((entry) => entry.byte_length > 0);
  assert.ok(target, "expected at least one non-empty stored file");
  storage._corrupt(target.storage_id);

  await assert.rejects(
    getExportBundle._handler(actionCtx(w, storage), { exportBatchId: w.batch.export_batch_id }),
    new RegExp(target.filename.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")),
  );
});

// scenario 7: a batch frozen before this change (no stored bytes)
test("a batch frozen before this change, with no frozen_files, is served as a live, unverified preview", async () => {
  const w = await freezableScene();
  const batchRow = w.row("export_batches", "export_batch_id", w.batch.export_batch_id);
  const legacyFrozenAt = Date.now();
  await w.db.patch(batchRow._id, { status: "frozen", frozen_at: legacyFrozenAt });

  const storage = fakeStorage();
  const bundle = await getExportBundle._handler(actionCtx(w, storage), { exportBatchId: w.batch.export_batch_id });
  assert.equal(bundle.disposition.status, "frozen");
  assert.equal(bundle.disposition.stored_bytes, false);
  assert.equal(bundle.disposition.verified, false);
  assert.equal(bundle.disposition.processing_allowed, false);
  assert.equal(bundle.disposition.legacy_unfrozen_bytes, true);
  assert.equal(bundle.export_manifest.manifest_hash, undefined);
  assert.equal(bundle.export_manifest.frozen_at, legacyFrozenAt);
  assert.ok(bundle.files.tasks_jsonl.includes("task_1"));
});

// scenario 8: withdrawal
test("withdrawExportBatch marks a frozen batch withdrawn and keeps its bytes served; a draft batch, an already-withdrawn batch, or a short reason is refused", async () => {
  const w = await freezableScene();
  const storage = fakeStorage();
  await freezeExportBatch._handler(actionCtx(w, storage), { exportBatchId: w.batch.export_batch_id });

  await assert.rejects(
    withdrawExportBatch._handler(w.as(w.admin2), { exportBatchId: w.batch.export_batch_id, reason: "short" }),
    /at least 8 characters/,
  );

  const result = await withdrawExportBatch._handler(w.as(w.admin2), {
    exportBatchId: w.batch.export_batch_id,
    reason: "Withdrawn: superseded by a corrected batch.",
  });
  assert.equal(result.status, "withdrawn");

  const batchRow = w.row("export_batches", "export_batch_id", w.batch.export_batch_id);
  assert.equal(batchRow.status, "withdrawn");
  assert.ok(batchRow.frozen_files);
  assert.equal(batchRow.frozen_files.length, 20);
  assert.equal(batchRow.withdrawn_by, w.admin2._id);
  assert.match(batchRow.withdrawal_reason, /superseded by a corrected batch/);

  const noted = w.events("note_added").filter((event) => event.export_batch_id === w.batch.export_batch_id);
  assert.equal(noted.length, 1);

  const bundle = await getExportBundle._handler(actionCtx(w, storage), { exportBatchId: w.batch.export_batch_id });
  assert.equal(bundle.disposition.status, "withdrawn");
  assert.equal(bundle.disposition.stored_bytes, true);
  assert.equal(bundle.disposition.verified, true);
  assert.equal(bundle.disposition.processing_allowed, false);

  await assert.rejects(
    withdrawExportBatch._handler(w.as(w.admin2), { exportBatchId: w.batch.export_batch_id, reason: "Trying to withdraw a second time." }),
    /Only a frozen export batch/,
  );

  const w2 = await freezableScene();
  await assert.rejects(
    withdrawExportBatch._handler(w2.as(w2.admin2), { exportBatchId: w2.batch.export_batch_id, reason: "Draft batches cannot be withdrawn." }),
    /Only a frozen export batch/,
  );
});

// scenario 9: supersession
test("freezing a batch created with supersedesExportBatchId marks the earlier batch superseded and keeps its bytes served; naming a draft or withdrawn batch is refused at creation", async () => {
  const w = await freezableScene();
  const storage = fakeStorage();
  const first = await freezeExportBatch._handler(actionCtx(w, storage), { exportBatchId: w.batch.export_batch_id });

  // naming a draft batch is refused at creation
  const draftBatch = await createExportBatch._handler(w.as(w.admin2), { countryCode: "VU", taskIds: [] });
  await assert.rejects(
    createExportBatch._handler(w.as(w.admin2), {
      countryCode: "VU",
      taskIds: [],
      supersedesExportBatchId: draftBatch.export_batch_id,
    }),
    /must be a frozen batch with stored bytes/,
  );

  // reopen, re-review, and re-accept a corrected record so the task is
  // pi_accepted again
  await reopenTask._handler(w.as(w.reviewer), { taskId: "task_1", reason: "Reopening to add a corrected record." });
  await w.addDraft({
    evidence_draft_id: "task_1:draft_b",
    task_id: "task_1",
    created_by: w.ra._id,
    ...draftContent({ evidence_note: "A corrected directory reading." }),
  });
  await submitEvidenceDraft._handler(w.as(w.ra), { evidenceDraftId: "task_1:draft_b" });
  const snapshot2 = await getReviewSnapshot._handler(w.as(w.reviewer), { taskId: "task_1", evidenceDraftId: "task_1:draft_b" });
  await recordReviewDecision._handler(w.as(w.reviewer), {
    taskId: "task_1",
    decision: { evidence_draft_id: "task_1:draft_b", decision_status: "accepted_for_export", decision_note: "Checked the corrected record." },
    snapshotHash: snapshot2.snapshot_hash,
  });
  await recordAcceptance._handler(w.as(w.pi), { taskId: "task_1", outcome: "accepted", note: "Ratifying the corrected record." });
  assert.equal(w.task.status, "pi_accepted");

  const second = await createExportBatch._handler(w.as(w.admin2), {
    countryCode: "VU",
    taskIds: ["task_1"],
    supersedesExportBatchId: w.batch.export_batch_id,
  });
  const secondResult = await freezeExportBatch._handler(actionCtx(w, storage), { exportBatchId: second.export_batch_id });
  assert.equal(secondResult.status, "frozen");

  const firstRow = w.row("export_batches", "export_batch_id", w.batch.export_batch_id);
  assert.equal(firstRow.status, "superseded");
  assert.equal(firstRow.superseded_by_export_batch_id, second.export_batch_id);
  assert.ok(firstRow.superseded_at);
  assert.ok(firstRow.frozen_files);

  // the first batch's bytes are still served
  const firstBundle = await getExportBundle._handler(actionCtx(w, storage), { exportBatchId: w.batch.export_batch_id });
  assert.equal(firstBundle.disposition.status, "superseded");
  assert.equal(firstBundle.disposition.stored_bytes, true);
  assert.equal(firstBundle.disposition.verified, true);
  assert.equal(firstBundle.disposition.processing_allowed, false);
  assert.equal(firstBundle.disposition.superseded_by_export_batch_id, second.export_batch_id);
  assert.equal(firstBundle.export_manifest.manifest_hash, first.manifest_hash);

  // naming an already-withdrawn batch is refused at creation
  await withdrawExportBatch._handler(w.as(w.admin2), {
    exportBatchId: second.export_batch_id,
    reason: "Testing withdrawal refusal for supersession.",
  });
  await assert.rejects(
    createExportBatch._handler(w.as(w.admin2), {
      countryCode: "VU",
      taskIds: [],
      supersedesExportBatchId: second.export_batch_id,
    }),
    /must be a frozen batch with stored bytes/,
  );
});

// scenario 10: membership drift
test("membership drift: a batch whose stored decision ids no longer match the helper's current result is refused at freeze", async () => {
  const w = await freezableScene();
  // a second accepted decision recorded directly on task_1 after the batch
  // was created, without recreating the batch
  await w.db.insert("review_decisions", {
    review_decision_id: "task_1:review:extra",
    task_id: "task_1",
    evidence_draft_id: "task_1:draft_a",
    reviewer_user_id: w.reviewer._id,
    decision_status: "accepted_for_export",
    decision_note: "A second decision recorded after the batch was created.",
    created_at: Date.now(),
    updated_at: Date.now(),
  });

  const storage = fakeStorage();
  await assert.rejects(
    freezeExportBatch._handler(actionCtx(w, storage), { exportBatchId: w.batch.export_batch_id }),
    /membership changed since it was created/,
  );

  const batchRow = w.row("export_batches", "export_batch_id", w.batch.export_batch_id);
  assert.equal(batchRow.status, "draft");
  assert.ok(batchRow.last_freeze_failure);
  assert.equal(storage._blobCount(), 0);
});

// a second pi_accepted task in an existing scene, for membership rules
async function acceptSecondTask(w) {
  await w.addTask({ task_id: "task_2", country_code: "VU", status: "in_progress" });
  await w.addDraft({ evidence_draft_id: "task_2:draft_a", task_id: "task_2", created_by: w.ra._id });
  await reviewAndAccept(w, { taskId: "task_2", evidenceDraftId: "task_2:draft_a", pi: w.pi });
}

// reopens, re-reviews, and re-accepts a task with a corrected record, so it
// is pi_accepted again and can enter a superseding batch
async function reacceptTask(w, taskId, draftId) {
  await reopenTask._handler(w.as(w.reviewer), { taskId, reason: "Reopening to add a corrected record." });
  await w.addDraft({
    evidence_draft_id: draftId,
    task_id: taskId,
    created_by: w.ra._id,
    ...draftContent({ evidence_note: "A corrected directory reading." }),
  });
  await submitEvidenceDraft._handler(w.as(w.ra), { evidenceDraftId: draftId });
  const snapshot = await getReviewSnapshot._handler(w.as(w.reviewer), { taskId, evidenceDraftId: draftId });
  await recordReviewDecision._handler(w.as(w.reviewer), {
    taskId,
    decision: { evidence_draft_id: draftId, decision_status: "accepted_for_export", decision_note: "Checked the corrected record." },
    snapshotHash: snapshot.snapshot_hash,
  });
  await recordAcceptance._handler(w.as(w.pi), { taskId, outcome: "accepted", note: "Ratifying the corrected record." });
}

// review of PR #112 (2026-09-12), finding 2: a completion whose response is
// lost after the transaction committed must not have its blobs deleted
test("a lost response after completeFreeze committed keeps every blob, leaves the batch frozen, and the action returns the committed result", async () => {
  const w = await freezableScene();
  const storage = fakeStorage();
  const ctx = actionCtx(w, storage);
  const dispatch = ctx.runMutation.bind(ctx);
  let completions = 0;
  ctx.runMutation = async (ref, args) => {
    const result = await dispatch(ref, args);
    if (args.storedFiles !== undefined) {
      completions += 1;
      throw new Error("socket hang up");
    }
    return result;
  };

  const result = await freezeExportBatch._handler(ctx, { exportBatchId: w.batch.export_batch_id });
  assert.equal(completions, 1);
  assert.equal(result.status, "frozen");
  assert.equal(result.file_count, 20);

  const batchRow = w.row("export_batches", "export_batch_id", w.batch.export_batch_id);
  assert.equal(batchRow.status, "frozen");
  assert.equal(batchRow.last_freeze_failure, undefined);
  assert.equal(batchRow.frozen_files.length, 20);
  assert.equal(storage._blobCount(), 20);
  assert.equal(result.manifest_hash, batchRow.manifest_hash);

  // the stored bytes still serve and verify
  const bundle = await getExportBundle._handler(actionCtx(w, storage), { exportBatchId: w.batch.export_batch_id });
  assert.equal(bundle.disposition.verified, true);
  assert.equal(bundle.disposition.processing_allowed, true);
});

test("when the outcome of a failed completion cannot be established, every blob is kept and the error says so", async () => {
  const w = await freezableScene();
  const storage = fakeStorage();
  const ctx = actionCtx(w, storage);
  const dispatchMutation = ctx.runMutation.bind(ctx);
  const dispatchQuery = ctx.runQuery.bind(ctx);
  ctx.runMutation = async (ref, args) => {
    const result = await dispatchMutation(ref, args);
    if (args.storedFiles !== undefined) throw new Error("socket hang up");
    return result;
  };
  ctx.runQuery = async (ref, args) => {
    if (args.attemptId !== undefined) throw new Error("backend unreachable");
    return dispatchQuery(ref, args);
  };

  await assert.rejects(
    freezeExportBatch._handler(ctx, { exportBatchId: w.batch.export_batch_id }),
    /outcome could not be established .*20 stored blobs were kept/,
  );
  assert.equal(storage._blobCount(), 20);
  assert.equal(w.row("export_batches", "export_batch_id", w.batch.export_batch_id).status, "frozen");
});

test("a rejected completion (not a lost response) still deletes the blobs; a retry of a committed attempt is idempotent", async () => {
  const w = await freezableScene();
  const prepared = await prepareFreeze._handler(w.as(w.admin2), {
    exportBatchId: w.batch.export_batch_id,
    userId: w.admin2._id,
    attemptId: "attempt-x",
  });
  const storedFiles = await storeAttempt(w, fakeStorage(), { ...prepared, exportBatchId: w.batch.export_batch_id }, "attempt-x");
  const first = await completeFreeze._handler(w.as(w.admin2), {
    exportBatchId: w.batch.export_batch_id,
    attemptId: "attempt-x",
    userId: w.admin2._id,
    storedFiles,
  });
  const again = await completeFreeze._handler(w.as(w.admin2), {
    exportBatchId: w.batch.export_batch_id,
    attemptId: "attempt-x",
    userId: w.admin2._id,
    storedFiles,
  });
  assert.deepEqual(again, first);
  assert.equal(w.events("exported").length, 1);
  // a different attempt against the now-frozen batch is still refused
  await assert.rejects(
    completeFreeze._handler(w.as(w.admin2), {
      exportBatchId: w.batch.export_batch_id,
      attemptId: "attempt-y",
      userId: w.admin2._id,
      storedFiles,
    }),
    /no longer current/,
  );
});

// review of PR #112 (2026-09-12), finding 3: supersession must check the
// predecessor's country and the replacement's membership
test("supersession refuses another country's batch and an empty or partial replacement at creation", async () => {
  const w = await freezableScene();
  const storage = fakeStorage();
  await freezeExportBatch._handler(actionCtx(w, storage), { exportBatchId: w.batch.export_batch_id });

  await assert.rejects(
    createExportBatch._handler(w.as(w.admin2), {
      countryCode: "NZ",
      taskIds: [],
      supersedesExportBatchId: w.batch.export_batch_id,
    }),
    /is a VU batch and cannot be superseded by a NZ batch/,
  );
  await assert.rejects(
    createExportBatch._handler(w.as(w.admin2), {
      countryCode: "VU",
      taskIds: [],
      supersedesExportBatchId: w.batch.export_batch_id,
    }),
    /must include at least one task/,
  );

  // a replacement naming only a different task does not cover task_1
  await acceptSecondTask(w);
  await assert.rejects(
    createExportBatch._handler(w.as(w.admin2), {
      countryCode: "VU",
      taskIds: ["task_2"],
      supersedesExportBatchId: w.batch.export_batch_id,
    }),
    /must include every task it exported; missing task_1/,
  );
  assert.equal(w.row("export_batches", "export_batch_id", w.batch.export_batch_id).status, "frozen");

  // covering the predecessor and adding a task is accepted
  await reacceptTask(w, "task_1", "task_1:draft_b");
  const second = await createExportBatch._handler(w.as(w.admin2), {
    countryCode: "VU",
    taskIds: ["task_1", "task_2"],
    supersedesExportBatchId: w.batch.export_batch_id,
  });
  assert.equal(second.included_task_count, 2);
});

test("a predecessor withdrawn or superseded after the replacement was created refuses the replacement's completion", async () => {
  const w = await freezableScene();
  const storage = fakeStorage();
  await freezeExportBatch._handler(actionCtx(w, storage), { exportBatchId: w.batch.export_batch_id });
  await reacceptTask(w, "task_1", "task_1:draft_b");
  const second = await createExportBatch._handler(w.as(w.admin2), {
    countryCode: "VU",
    taskIds: ["task_1"],
    supersedesExportBatchId: w.batch.export_batch_id,
  });
  await withdrawExportBatch._handler(w.as(w.admin2), {
    exportBatchId: w.batch.export_batch_id,
    reason: "Withdrawn while a replacement was still draft.",
  });

  const blobsBefore = storage._blobCount();
  await assert.rejects(
    freezeExportBatch._handler(actionCtx(w, storage), { exportBatchId: second.export_batch_id }),
    /is now withdrawn and can no longer be superseded/,
  );
  const secondRow = w.row("export_batches", "export_batch_id", second.export_batch_id);
  assert.equal(secondRow.status, "draft");
  assert.match(secondRow.last_freeze_failure.reason, /can no longer be superseded/);
  assert.equal(storage._blobCount(), blobsBefore);
  const firstRow = w.row("export_batches", "export_batch_id", w.batch.export_batch_id);
  assert.equal(firstRow.status, "withdrawn");
  assert.equal(firstRow.superseded_by_export_batch_id, undefined);
  assert.equal(w.task.status, "pi_accepted");
});


// ---------------------------------------------------------------------------
// pr l1, lean freeze (lean-storage brief section 3.1; rulings 1, 2, 3, 12)
// ---------------------------------------------------------------------------

// the plain bytes of a served bundle: every file, manifest included
function servedBundleBytes(bundle) {
  return Object.values(bundle.files).reduce((total, text) => total + utf8Length(text), 0);
}

test("a frozen batch stores every file gzip-compressed and records all four values and the codec on frozen_files; the task records its batch", async () => {
  const w = await freezableScene();
  const storage = fakeStorage();
  await freezeExportBatch._handler(actionCtx(w, storage), { exportBatchId: w.batch.export_batch_id });

  const batchRow = w.row("export_batches", "export_batch_id", w.batch.export_batch_id);
  const bundle = await getExportBundle._handler(actionCtx(w, storage), { exportBatchId: w.batch.export_batch_id });
  const manifestEntries = new Map(bundle.export_manifest.files.map((entry) => [entry.filename, entry]));
  let storedTotal = 0;
  let plainTotal = 0;
  for (const entry of batchRow.frozen_files) {
    assert.equal(entry.encoding, "gzip");
    assert.deepEqual(entry.codec, BUNDLE_CODEC);
    const stored = storage._bytes(entry.storage_id);
    assert.deepEqual([...stored.subarray(0, 4)], [0x1f, 0x8b, 0x08, 0x00]);
    assert.equal(entry.stored_byte_length, stored.length);
    assert.equal(entry.stored_sha256, await sha256Hex(stored));
    // sha256 and byte_length keep describing the plain bytes, as the
    // manifest does
    if (entry.filename !== "export_manifest.json") {
      assert.equal(entry.sha256, manifestEntries.get(entry.filename).sha256);
      assert.equal(entry.byte_length, manifestEntries.get(entry.filename).byte_length);
    }
    storedTotal += entry.stored_byte_length;
    plainTotal += entry.byte_length;
  }
  assert.ok(storedTotal < plainTotal, `stored ${storedTotal} bytes should be below plain ${plainTotal}`);
  assert.equal(batchRow.pending_freeze, undefined);

  const task = w.row("tasks", "task_id", "task_1");
  assert.equal(task.status, "exported");
  assert.equal(task.last_export_batch_id, w.batch.export_batch_id);
  assert.equal(task.last_exported_at, batchRow.freeze_completed_at);
});

test("retrieval refuses stored bytes that decode to different content, or do not decode, even when the stored values were rewritten to match", async () => {
  const w = await freezableScene();
  const storage = fakeStorage();
  await freezeExportBatch._handler(actionCtx(w, storage), { exportBatchId: w.batch.export_batch_id });
  const batchRow = w.row("export_batches", "export_batch_id", w.batch.export_batch_id);
  const target = batchRow.frozen_files.find((entry) => entry.filename === "tasks.jsonl");

  // consistent substitution: other content, gzip-compressed, with the
  // stored hash and length on the row rewritten to match it
  const substitute = gzipBundleFile(utf8Bytes('{"task_id":"task_substituted"}\n'));
  storage._put(target.storage_id, substitute);
  target.stored_sha256 = await sha256Hex(substitute);
  target.stored_byte_length = substitute.length;
  await assert.rejects(
    getExportBundle._handler(actionCtx(w, storage), { exportBatchId: w.batch.export_batch_id }),
    /stored file tasks\.jsonl: decoded bytes failed verification/,
  );

  // bytes that are not gzip, with matching stored values
  const notGzip = utf8Bytes("not a gzip stream");
  storage._put(target.storage_id, notGzip);
  target.stored_sha256 = await sha256Hex(notGzip);
  target.stored_byte_length = notGzip.length;
  await assert.rejects(
    getExportBundle._handler(actionCtx(w, storage), { exportBatchId: w.batch.export_batch_id }),
    /stored file tasks\.jsonl: stored bytes do not decode as gzip/,
  );

  // an encoded entry missing its codec record
  delete target.codec;
  await assert.rejects(
    getExportBundle._handler(actionCtx(w, storage), { exportBatchId: w.batch.export_batch_id }),
    /stored file tasks\.jsonl is gzip-encoded but lacks/,
  );
});

test("a batch frozen before pr l1 (plain stored bytes, no encoding) is still served and verified as then", async () => {
  const w = await freezableScene();
  const storage = fakeStorage();
  await freezeExportBatch._handler(actionCtx(w, storage), { exportBatchId: w.batch.export_batch_id });
  const before = await getExportBundle._handler(actionCtx(w, storage), { exportBatchId: w.batch.export_batch_id });

  // rewrite the stored objects to the pre-l1 form: plain bytes, and
  // frozen_files entries carrying only the plain sha256 and length
  const batchRow = w.row("export_batches", "export_batch_id", w.batch.export_batch_id);
  for (const entry of batchRow.frozen_files) {
    const plain = utf8Bytes(new TextDecoder().decode(require_gunzip(storage._bytes(entry.storage_id))));
    storage._put(entry.storage_id, plain);
    delete entry.encoding;
    delete entry.stored_sha256;
    delete entry.stored_byte_length;
    delete entry.codec;
  }
  const after = await getExportBundle._handler(actionCtx(w, storage), { exportBatchId: w.batch.export_batch_id });
  assert.equal(after.disposition.verified, true);
  assert.deepEqual(after.files, before.files);

  // and a flipped plain byte is still refused, naming the file
  const target = batchRow.frozen_files.find((entry) => entry.byte_length > 0);
  storage._corrupt(target.storage_id);
  await assert.rejects(
    getExportBundle._handler(actionCtx(w, storage), { exportBatchId: w.batch.export_batch_id }),
    new RegExp(`stored file ${target.filename.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")} failed verification`),
  );
});

import { gunzipSync as require_gunzip } from "node:zlib";

test("an attempt that died after storing objects leaves a trail on pending_freeze; the next attempt carries it and discards those blobs when it commits", async () => {
  const w = await freezableScene();
  const storage = fakeStorage();
  const ctx = actionCtx(w, storage);

  // attempt A: prepared, one object stored and recorded, then the action died
  await prepareFreeze._handler(w.as(w.admin2), { exportBatchId: w.batch.export_batch_id, userId: w.admin2._id, attemptId: "attempt-dead" });
  const plain = utf8Bytes("an object the dead attempt stored\n");
  const gz = gzipBundleFile(plain);
  const deadId = await storage.store(new Blob([gz]));
  const recorded = await recordStoredObject._handler(w.as(w.admin2), {
    exportBatchId: w.batch.export_batch_id,
    attemptId: "attempt-dead",
    userId: w.admin2._id,
    filename: "tasks.jsonl",
    storageId: deadId,
    sha256: await sha256Hex(plain),
    byteLength: plain.length,
    storedSha256: await sha256Hex(gz),
    storedByteLength: gz.length,
    codec: BUNDLE_CODEC,
  });
  assert.equal(recorded, true);
  const trail = w.row("export_batches", "export_batch_id", w.batch.export_batch_id).pending_freeze.stored_objects;
  assert.equal(trail.length, 1);
  assert.equal(trail[0].attempt_id, "attempt-dead");
  assert.match(trail[0].object_key, /^objects\/sha256\/[0-9a-f]{64}\/fflate-[0-9.]+-l6\.gz$/);
  assert.equal(trail[0].codec_id, `fflate-${BUNDLE_CODEC.version}-l6`);

  // a stale attempt may not add to the trail
  assert.equal(
    await recordStoredObject._handler(w.as(w.admin2), {
      exportBatchId: w.batch.export_batch_id,
      attemptId: "attempt-other",
      userId: w.admin2._id,
      filename: "tasks.jsonl",
      storageId: deadId,
      sha256: await sha256Hex(plain),
      byteLength: plain.length,
      storedSha256: await sha256Hex(gz),
      storedByteLength: gz.length,
      codec: BUNDLE_CODEC,
    }),
    false,
  );

  const result = await freezeExportBatch._handler(ctx, { exportBatchId: w.batch.export_batch_id });
  assert.equal(result.status, "frozen");
  assert.equal(storage._has(deadId), false, "the dead attempt's blob is discarded once a later attempt commits");
  assert.equal(storage._blobCount(), 20);
  assert.equal(w.row("export_batches", "export_batch_id", w.batch.export_batch_id).pending_freeze, undefined);
});

test("a failed attempt deletes its own blobs and discards an inherited trail; the batch keeps no pending_freeze", async () => {
  const w = await freezableScene();
  const storage = fakeStorage();
  await prepareFreeze._handler(w.as(w.admin2), { exportBatchId: w.batch.export_batch_id, userId: w.admin2._id, attemptId: "attempt-dead" });
  const gz = gzipBundleFile(utf8Bytes("x\n"));
  const deadId = await storage.store(new Blob([gz]));
  await recordStoredObject._handler(w.as(w.admin2), {
    exportBatchId: w.batch.export_batch_id,
    attemptId: "attempt-dead",
    userId: w.admin2._id,
    filename: "tasks.jsonl",
    storageId: deadId,
    sha256: await sha256Hex(utf8Bytes("x\n")),
    byteLength: 2,
    storedSha256: await sha256Hex(gz),
    storedByteLength: gz.length,
    codec: BUNDLE_CODEC,
  });

  storage._corruptNextGet();
  await assert.rejects(
    freezeExportBatch._handler(actionCtx(w, storage), { exportBatchId: w.batch.export_batch_id }),
    /did not verify on read-back: Stored file .*: stored bytes failed verification/,
  );
  assert.equal(storage._blobCount(), 0);
  const batchRow = w.row("export_batches", "export_batch_id", w.batch.export_batch_id);
  assert.equal(batchRow.status, "draft");
  assert.equal(batchRow.pending_freeze, undefined);
  assert.ok(batchRow.last_freeze_failure);
});

// budget and composition fixtures: tasks whose rows carry a padded brief, so
// a handful of them fill a batch
async function paddedAcceptedTasks(w, count, { briefBytes = 40_000, prefix = "bulk" } = {}) {
  const ids = [];
  for (let index = 0; index < count; index += 1) {
    const taskId = `${prefix}_${String(index).padStart(3, "0")}`;
    await w.addTask({ task_id: taskId, country_code: "VU", status: "in_progress", task_brief: "b".repeat(briefBytes) });
    await w.addDraft({ evidence_draft_id: `${taskId}:draft_a`, task_id: taskId, created_by: w.ra._id });
    await reviewAndAccept(w, { taskId, evidenceDraftId: `${taskId}:draft_a`, pi: w.pi });
    ids.push(taskId);
  }
  return ids;
}

async function budgetScene() {
  const w = await scene({ country: "VU" });
  const pi = await w.addUser("pi-subject", ["pi"]);
  const admin2 = await w.addUser("admin-subject-2", ["admin"]);
  return Object.assign(w, { pi, admin2 });
}

test("createExportBatch refuses an explicit list or an automatic selection over one batch's budget, naming the task that breaks it and the composer", async () => {
  const w = await budgetScene();
  const ids = await paddedAcceptedTasks(w, 60, { briefBytes: 60_000 });

  await assert.rejects(
    createExportBatch._handler(w.as(w.admin2), { countryCode: "VU", taskIds: ids }),
    /named tasks exceed one export batch's budget \(\d+ (bundle bytes, above the 6291456-byte budget|bytes read, above the 10485760 budget) by task bulk_\d+\); name fewer tasks per batch, or compose the country with exports:composeExportBatches/,
  );
  await assert.rejects(
    createExportBatch._handler(w.as(w.admin2), { countryCode: "VU" }),
    /VU's pi_accepted tasks exceed one export batch's budget .*composeExportBatches/,
  );
  assert.equal(w.rows.export_batches.length, 0);

  // a list within budget is created, carrying its estimate
  const created = await createExportBatch._handler(w.as(w.admin2), { countryCode: "VU", taskIds: ids.slice(0, 5) });
  const batchRow = w.row("export_batches", "export_batch_id", created.export_batch_id);
  assert.ok(batchRow.estimated_bytes > 5 * 60_000 && batchRow.estimated_bytes <= EXPORT_BATCH_BYTE_BUDGET);
  assert.ok(batchRow.estimated_index_ranges > 0 && batchRow.estimated_documents > 0);

  // and the estimate bounds what the freeze actually builds
  const storage = fakeStorage();
  await freezeExportBatch._handler(actionCtx(w, storage), { exportBatchId: created.export_batch_id });
  const bundle = await getExportBundle._handler(actionCtx(w, storage), { exportBatchId: created.export_batch_id });
  const actual = servedBundleBytes(bundle);
  assert.ok(actual <= batchRow.estimated_bytes, `built ${actual} bytes, estimated ${batchRow.estimated_bytes}`);
  assert.ok(batchRow.estimated_bytes - actual < 16 * 1024, `estimate ${batchRow.estimated_bytes} should be within 16 KiB of ${actual}`);
});

// an oversized history made of valid-sized rows: note events at the task
// reason limit (2,048 characters), more of them than one batch may read
async function addNoteHistory(w, taskId, count) {
  for (let index = 0; index < count; index += 1) {
    await appendTaskEvent(w.ctx, {
      taskId,
      eventType: "note_added",
      actorUserId: w.admin2._id,
      actorRole: "admin",
      reason: `${index} `.padEnd(2_048, "n"),
    });
  }
}

test("a task whose valid-sized history alone exceeds the read budget is refused by name, and the read stops within one row of the budget", async () => {
  const w = await budgetScene();
  const [big] = await paddedAcceptedTasks(w, 1, { briefBytes: 100, prefix: "history" });
  await addNoteHistory(w, big, 5_000);
  await assert.rejects(
    createExportBatch._handler(w.as(w.admin2), { countryCode: "VU", taskIds: [big] }),
    /Task history_000: its rows alone exceed the batch read budget on bytes \(more than 10485760\)/,
  );
  await assert.rejects(
    createExportBatch._handler(w.as(w.admin2), { countryCode: "VU", taskIds: Array.from({ length: 501 }, (_, i) => `t${i}`) }),
    /at most 500 tasks/,
  );

  // the composer records the refusal and composes the rest; no step reads
  // past its transaction ceiling
  await paddedAcceptedTasks(w, 3, { briefBytes: 1_000, prefix: "small" });
  const storage = fakeStorage();
  w.useStorage(storage);
  await composeExportBatches._handler(w.as(w.admin2), { countryCode: "VU" });
  await w.drainScheduled(storage);
  const run = await getExportRun._handler(w.as(w.admin2), { countryCode: "VU" });
  assert.equal(run.status, "composed");
  assert.equal(run.stalled, false);
  assert.equal(run.refused_count, 1);
  assert.equal(run.member_count, 3);
  assert.match(run.refusals[0].reason, /Task history_000: its rows alone exceed the batch read budget/);
});

test("the read meter stops a streamed read within one document of its limit and closes the query", async () => {
  const { meteredCtx, newMeter, ReadBudgetExceeded } = await import("./lib/readMeter.ts");
  const w = await budgetScene();
  await addNoteHistory(w, "task_1", 100);
  let closed = false;
  const realQuery = w.ctx.db.query.bind(w.ctx.db);
  const ctx = {
    ...w.ctx,
    db: {
      ...w.ctx.db,
      query(table) {
        const chain = realQuery(table);
        const iterate = chain[Symbol.asyncIterator].bind(chain);
        chain[Symbol.asyncIterator] = () => {
          const iterator = iterate();
          return { next: () => iterator.next(), return: async (value) => { closed = true; return iterator.return(value); } };
        };
        return chain;
      },
    },
  };
  const meter = newMeter("task", { bytes: 20 * 1024, documents: 1_000, index_ranges: 10 });
  const metered = meteredCtx(ctx, meter);
  await assert.rejects(
    metered.db.query("task_events").withIndex("by_task_time", (q) => q.eq("task_id", "task_1")).collect(),
    (error) => error instanceof ReadBudgetExceeded && error.meter === "task" && error.dimension === "bytes",
  );
  // each note row is a little over 2 KB: the read stopped at the row that
  // crossed 20 KiB, not after all 100
  assert.ok(meter.counts.documents <= 10, `read ${meter.counts.documents} rows`);
  assert.equal(closed, true);
});

// the composer and the scheduled freeze chain, on a 200-task country
test("composeExportBatches cuts a 200-task country into budgeted batches that cover every task once; the scheduled chain freezes them all", async () => {
  const w = await budgetScene();
  const ids = await paddedAcceptedTasks(w, 200);
  // a training-excluded accepted task never enters a run
  await w.addTask({
    task_id: "training_1",
    country_code: "VU",
    status: "pi_accepted",
    source_context: { training: { exclude_from_exports: true } },
  });

  const storage = fakeStorage();
  w.useStorage(storage);
  const composed = await composeExportBatches._handler(w.as(w.admin2), { countryCode: "VU" });
  const composeSteps = await w.drainScheduled(storage);
  assert.ok(composeSteps > 3, `expected several bounded composition steps, got ${composeSteps}`);

  const run = await getExportRun._handler(w.as(w.admin2), { countryCode: "VU" });
  assert.equal(run.run_id, composed.run_id);
  assert.equal(run.status, "composed");
  assert.equal(run.phase, "done");
  assert.equal(run.member_count, 200);
  assert.equal(run.refused_count, 0);
  assert.equal(run.lease, undefined);

  const batches = w.rows.export_batches.filter((row) => row.export_run_id === run.run_id);
  assert.equal(batches.length, run.batch_count);
  assert.ok(batches.length >= 3, `expected the 200 tasks in several batches, got ${batches.length}`);
  const covered = batches.flatMap((batch) => batch.included_task_ids);
  assert.deepEqual([...covered].sort(), [...ids].sort());
  assert.equal(new Set(covered).size, covered.length, "no task is in two batches");
  for (const batch of batches) {
    assert.equal(batch.status, "draft");
    assert.ok(batch.estimated_bytes <= EXPORT_BATCH_BYTE_BUDGET);
    assert.ok(batch.estimated_documents <= EXPORT_BATCH_READ_BUDGET.documents);
    assert.ok(batch.estimated_index_ranges <= EXPORT_BATCH_READ_BUDGET.index_ranges);
  }
  // membership is captured per task, with the authority pins
  const members = w.rows.export_run_members.filter((row) => row.run_id === run.run_id);
  assert.equal(members.length, 200);
  for (const member of members) {
    assert.ok(member.export_batch_id);
    assert.match(member.evidence_version_hash, /^sha256:/);
    assert.match(member.review_snapshot_hash ?? "", /^[0-9a-f]{64}$|^sha256:/);
  }

  // a task accepted after composition waits for the next run
  await paddedAcceptedTasks(w, 1, { prefix: "late" });

  w.as(w.admin2);
  const first = await freezeCountryBatches._handler(actionCtx(w, storage), { countryCode: "VU" });
  assert.equal(first.status, "frozen");
  const chainSteps = await w.drainScheduled(storage);
  assert.equal(chainSteps, batches.length, "one scheduled invocation per remaining batch, plus the one that finds none left");

  const finished = await getExportRun._handler(w.as(w.admin2), { runId: run.run_id });
  assert.equal(finished.status, "completed");
  assert.equal(finished.frozen_batch_count, batches.length);
  assert.equal(finished.lease, undefined);
  for (const taskId of ids) {
    const task = w.row("tasks", "task_id", taskId);
    assert.equal(task.status, "exported");
    const batch = batches.find((row) => row.included_task_ids.includes(taskId));
    assert.equal(task.last_export_batch_id, batch.export_batch_id);
  }
  assert.equal(w.row("tasks", "task_id", "late_000").status, "pi_accepted");
  assert.equal(w.row("tasks", "task_id", "training_1").status, "pi_accepted");

  // every frozen batch serves verified bytes within the budget and its estimate
  for (const batch of batches) {
    const bundle = await getExportBundle._handler(actionCtx(w, storage), { exportBatchId: batch.export_batch_id });
    assert.equal(bundle.disposition.verified, true);
    const row = w.row("export_batches", "export_batch_id", batch.export_batch_id);
    const actual = servedBundleBytes(bundle);
    assert.ok(actual <= row.estimated_bytes && row.estimated_bytes <= EXPORT_BATCH_BYTE_BUDGET, `${actual} <= ${row.estimated_bytes}`);
    // the exported events name the run's curator
    const exported = w.events("exported").filter((event) => event.export_batch_id === batch.export_batch_id);
    assert.equal(exported.length, batch.included_task_ids.length);
    assert.ok(exported.every((event) => event.actor_user_id === w.admin2._id));
  }
});

test("the run lock refuses a second composition or a second chain while a lease is live; a later composition replaces a stopped run and archives its drafts", async () => {
  const w = await budgetScene();
  await paddedAcceptedTasks(w, 40, { briefBytes: 120_000 });
  const storage = fakeStorage();
  w.useStorage(storage);

  await composeExportBatches._handler(w.as(w.admin2), { countryCode: "VU" });
  await assert.rejects(composeExportBatches._handler(w.as(w.admin2), { countryCode: "VU" }), /is still composing/);
  await assert.rejects(
    freezeCountryBatches._handler(actionCtx(w, storage), { countryCode: "VU" }),
    /is still composing/,
  );
  await w.drainScheduled(storage);
  const run = await getExportRun._handler(w.as(w.admin2), { countryCode: "VU" });
  assert.equal(run.status, "composed");
  assert.ok(run.batch_count >= 2);

  // freeze the first batch, then drift one task of a later batch: reopen,
  // re-review, and re-accept it on a new draft, so its batch no longer
  // matches what the run captured
  w.as(w.admin2);
  await freezeCountryBatches._handler(actionCtx(w, storage), { countryCode: "VU" });
  const later = w.rows.export_batches.filter((row) => row.export_run_id === run.run_id && row.status === "draft");
  const driftTask = later[0].included_task_ids[0];
  await reacceptTask(w, driftTask, `${driftTask}:draft_b`);
  w.as(w.admin2);
  const errors = [];
  await w.drainScheduled(storage, { onError: (error) => errors.push(error.message) });
  assert.equal(errors.length, 1);
  assert.match(errors[0], /membership changed since it was created/);

  const stopped = await getExportRun._handler(w.as(w.admin2), { countryCode: "VU" });
  assert.equal(stopped.status, "stopped");
  assert.equal(stopped.last_error.export_batch_id, later[0].export_batch_id);
  assert.equal(stopped.frozen_batch_count, 1);
  const failedBatch = w.row("export_batches", "export_batch_id", later[0].export_batch_id);
  assert.equal(failedBatch.status, "draft");
  assert.match(failedBatch.last_freeze_failure.reason, /membership changed/);

  // a curator re-run resumes and stops again on the same batch (never skips it)
  w.as(w.admin2);
  await assert.rejects(freezeCountryBatches._handler(actionCtx(w, storage), { countryCode: "VU" }), /membership changed/);

  // a new composition replaces the stopped run and archives its drafts
  const again = await composeExportBatches._handler(w.as(w.admin2), { countryCode: "VU" });
  assert.equal(again.replaced_run_id, run.run_id);
  // the replaced run is marked at once; its drafts are archived by the new
  // run's scheduled steps
  assert.equal(w.row("export_runs", "run_id", run.run_id).status, "replaced");
  await w.drainScheduled(storage);
  assert.equal(w.row("export_runs", "run_id", again.run_id).archived_batch_count, run.batch_count - 1);
  const archived = w.row("export_batches", "export_batch_id", later[0].export_batch_id);
  assert.equal(archived.status, "archived");
  assert.match(archived.archived_reason, new RegExp(again.run_id));
  const archivedBundle = await getExportBundle._handler(actionCtx(w, storage), { exportBatchId: archived.export_batch_id });
  assert.equal(archivedBundle.disposition.status, "archived");
  assert.equal(archivedBundle.disposition.legacy_unfrozen_bytes, undefined);
  await assert.rejects(freezeExportBatch._handler(actionCtx(w, storage), { exportBatchId: archived.export_batch_id }), /belongs to export run .*freezeCountryBatches/);

  await w.drainScheduled(storage);
  const second = await getExportRun._handler(w.as(w.admin2), { countryCode: "VU" });
  assert.equal(second.status, "composed");
  // the tasks already exported by the first batch are not pi_accepted any
  // more; everything else, the re-accepted task included, is in the new run
  const exportedCount = w.rows.tasks.filter((task) => task.status === "exported").length;
  assert.equal(second.member_count, 40 - exportedCount);
  w.as(w.admin2);
  await freezeCountryBatches._handler(actionCtx(w, storage), { countryCode: "VU" });
  await w.drainScheduled(storage);
  assert.equal((await getExportRun._handler(w.as(w.admin2), { countryCode: "VU" })).status, "completed");
  assert.equal(w.rows.tasks.filter((task) => task.task_id.startsWith("bulk_") && task.status !== "exported").length, 0);
});

test("a run batch whose captured authority pin no longer matches is refused at freeze; a curator who lost the role stops the chain", async () => {
  const w = await budgetScene();
  await paddedAcceptedTasks(w, 30, { briefBytes: 120_000 });
  const storage = fakeStorage();
  w.useStorage(storage);
  await composeExportBatches._handler(w.as(w.admin2), { countryCode: "VU" });
  await w.drainScheduled(storage);
  const run = await getExportRun._handler(w.as(w.admin2), { countryCode: "VU" });

  const member = w.rows.export_run_members.find((row) => row.run_id === run.run_id && row.seq === 0);
  member.evidence_version_hash = "sha256:" + "0".repeat(64);
  w.as(w.admin2);
  await assert.rejects(
    freezeCountryBatches._handler(actionCtx(w, storage), { countryCode: "VU" }),
    new RegExp(`task ${member.task_id}'s export authority changed since run ${run.run_id} captured it`),
  );

  // repair the pin, resume, then demote the run's curator before the next step
  member.evidence_version_hash = w.row("evidence_drafts", "task_id", member.task_id).evidence_version_hash;
  w.as(w.admin2);
  await freezeCountryBatches._handler(actionCtx(w, storage), { countryCode: "VU" });
  await w.db.patch(w.admin2._id, { roles: ["reviewer"] });
  await w.drainScheduled(storage);
  const stopped = await getExportRun._handler(w.as(w.admin), { countryCode: "VU" });
  assert.equal(stopped.status, "stopped");
  assert.match(stopped.last_error.reason, /no longer an active curator or admin/);
  assert.equal(stopped.frozen_batch_count, 1);

  // another curator resumes, and the chain finishes under that curator
  w.as(w.admin);
  await freezeCountryBatches._handler(actionCtx(w, storage), { countryCode: "VU" });
  await w.drainScheduled(storage);
  const done = await getExportRun._handler(w.as(w.admin), { countryCode: "VU" });
  assert.equal(done.status, "completed");
  assert.equal(done.freeze_actor, w.admin._id);
});

// ---------------------------------------------------------------------------
// review of pr #149 (gpt-6-astra, the convex reviewer, greptile), 2026-09-24
// ---------------------------------------------------------------------------

async function composeAndDrain(w, storage, countryCode = "VU") {
  w.useStorage(storage);
  const composed = await composeExportBatches._handler(w.as(w.admin2), { countryCode });
  const steps = await w.drainScheduled(storage);
  const run = await getExportRun._handler(w.as(w.admin2), { runId: composed.run_id });
  return { run, steps, composed };
}

test("A2: training-excluded and large candidate rows are charged to each step's budget, so composition proceeds in bounded steps", async () => {
  const w = await budgetScene();
  for (let index = 0; index < 300; index += 1) {
    await w.addTask({
      task_id: `excluded_${String(index).padStart(3, "0")}`,
      country_code: "VU",
      status: "pi_accepted",
      task_brief: "e".repeat(40_000),
      source_context: { training: { exclude_from_exports: true } },
    });
  }
  await paddedAcceptedTasks(w, 2, { prefix: "kept" });
  const { run, steps } = await composeAndDrain(w, fakeStorage());
  // 300 rows of 40 KB are 12 MB: several pages of at most 1 MiB, several
  // steps of at most 3 MiB, where one unmetered invocation used to read them all
  assert.ok(steps >= 5, `expected several bounded steps, got ${steps}`);
  assert.equal(run.status, "composed");
  assert.equal(run.member_count, 2);
  assert.equal(run.refused_count, 0);
});

test("A3: tasks sharing one creation time are never skipped, by automatic selection or by the composer", async () => {
  const tie = async (count) => {
    const w = await budgetScene();
    const ids = await paddedAcceptedTasks(w, count, { briefBytes: 100, prefix: "tied" });
    const tied = w.rows.tasks.filter((task) => ids.includes(task.task_id));
    for (const task of tied) task._creationTime = tied[0]._creationTime;
    return { w, ids };
  };
  // 60 tied tasks: more than the old 32-task page, within one batch
  const small = await tie(60);
  const batch = await createExportBatch._handler(small.w.as(small.w.admin2), { countryCode: "VU" });
  assert.equal(batch.included_task_count, 60);

  // 150 tied tasks: more than one 64-task candidate page
  const { w, ids } = await tie(150);
  const { run } = await composeAndDrain(w, fakeStorage());
  assert.equal(run.member_count, 150);
  const members = w.rows.export_run_members.filter((row) => row.run_id === run.run_id).map((row) => row.task_id);
  assert.deepEqual([...members].sort(), [...ids].sort());
});

test("A4: replacing a run with many drafts marks it replaced at once and archives the drafts in bounded steps under the new run's lock", async () => {
  const w = await budgetScene();
  const storage = fakeStorage();
  await paddedAcceptedTasks(w, 1, { prefix: "one" });
  const { run } = await composeAndDrain(w, storage);
  // 45 further drafts belonging to the first run
  for (let index = 0; index < 45; index += 1) {
    await w.db.insert("export_batches", {
      export_batch_id: `vu-extra-draft-${index}`,
      country_code: "VU",
      status: "draft",
      created_by: w.admin2._id,
      created_at: Date.now(),
      included_task_ids: [],
      included_review_decision_ids: [],
      schema_version: "convex-task-layer.v0.1",
      export_format: "bundle",
      export_run_id: run.run_id,
    });
  }
  const composed = await composeExportBatches._handler(w.as(w.admin2), { countryCode: "VU" });
  assert.equal(w.row("export_runs", "run_id", run.run_id).status, "replaced");
  // the country stays locked while the new run archives
  await assert.rejects(composeExportBatches._handler(w.as(w.admin2), { countryCode: "VU" }), /is still composing/);
  // one bounded archiving step at a time
  const first = w.scheduled.shift();
  const { composeRunStep } = await import("./exports.ts");
  await composeRunStep._handler(w.anonymous(), first.args);
  assert.equal(w.rows.export_batches.filter((row) => row.export_run_id === run.run_id && row.status === "archived").length, 20);
  await w.drainScheduled(storage);
  const replacement = w.row("export_runs", "run_id", composed.run_id);
  assert.equal(replacement.archived_batch_count, 46);
  assert.equal(replacement.status, "composed");
  assert.equal(w.rows.export_batches.filter((row) => row.export_run_id === run.run_id && row.status === "draft").length, 0);
});

test("A5: a batch committed but never settled is counted, because completion records the run's progress; the resumed run completes with the right count", async () => {
  const w = await budgetScene();
  await paddedAcceptedTasks(w, 30, { briefBytes: 120_000 });
  const storage = fakeStorage();
  const { run } = await composeAndDrain(w, storage);
  assert.ok(run.batch_count >= 2);

  w.as(w.admin2);
  const ctx = actionCtx(w, storage);
  const dispatch = ctx.runMutation.bind(ctx);
  ctx.runMutation = async (ref, args) => {
    if (args.outcome === "frozen") throw new Error("settle lost");
    return dispatch(ref, args);
  };
  await assert.rejects(freezeCountryBatches._handler(ctx, { countryCode: "VU" }), /settle lost/);
  const afterCommit = w.row("export_runs", "run_id", run.run_id);
  assert.equal(afterCommit.frozen_batch_count, 1);
  assert.equal((await getExportRun._handler(w.as(w.admin2), { runId: run.run_id })).stalled, false);

  // the orphaned lease lapses; a curator resumes
  afterCommit.lease.expires_at = Date.now() - 1;
  assert.equal((await getExportRun._handler(w.as(w.admin2), { runId: run.run_id })).stalled, true);
  w.as(w.admin2);
  await freezeCountryBatches._handler(actionCtx(w, storage), { countryCode: "VU" });
  await w.drainScheduled(storage);
  const done = w.row("export_runs", "run_id", run.run_id);
  assert.equal(done.status, "completed");
  assert.equal(done.frozen_batch_count, run.batch_count);
});

test("#3: between one batch and the next the run holds a hand-off lease, so no second chain or composition can start in the gap", async () => {
  const w = await budgetScene();
  await paddedAcceptedTasks(w, 30, { briefBytes: 120_000 });
  const storage = fakeStorage();
  await composeAndDrain(w, storage);
  w.as(w.admin2);
  await freezeCountryBatches._handler(actionCtx(w, storage), { countryCode: "VU" });
  const run = await getExportRun._handler(w.as(w.admin2), { countryCode: "VU" });
  assert.equal(run.lease.holder, "chain-handoff");
  assert.equal(run.stalled, false);
  w.as(w.admin2);
  await assert.rejects(freezeCountryBatches._handler(actionCtx(w, storage), { countryCode: "VU" }), /already freezing/);
  await assert.rejects(composeExportBatches._handler(w.as(w.admin2), { countryCode: "VU" }), /is still freezing/);
  await w.drainScheduled(storage);
  assert.equal((await getExportRun._handler(w.as(w.admin2), { countryCode: "VU" })).status, "completed");
});

test("#4, #5: a freeze step with an identity acts only for that user, and a run's batch is frozen only through its chain", async () => {
  const w = await budgetScene();
  await paddedAcceptedTasks(w, 2);
  const storage = fakeStorage();
  const { run } = await composeAndDrain(w, storage);
  const runBatch = w.rows.export_batches.find((row) => row.export_run_id === run.run_id);

  await assert.rejects(
    prepareFreeze._handler(w.as(w.admin2), { exportBatchId: runBatch.export_batch_id, userId: w.admin._id, attemptId: "a" }),
    /may act only for that identity's own user/,
  );
  await assert.rejects(
    prepareFreeze._handler(w.as(w.admin2), { exportBatchId: runBatch.export_batch_id, userId: w.admin2._id, attemptId: "a" }),
    /belongs to export run .*freezeCountryBatches/,
  );
  await assert.rejects(
    prepareFreeze._handler(w.as(w.admin2), { exportBatchId: runBatch.export_batch_id, userId: w.admin2._id, attemptId: "a", runLeaseHolder: "forged" }),
    /belongs to export run/,
  );
  w.as(w.admin2);
  await assert.rejects(
    freezeExportBatch._handler(actionCtx(w, storage), { exportBatchId: runBatch.export_batch_id }),
    /belongs to export run .*freezeCountryBatches/,
  );
  assert.equal(w.row("export_batches", "export_batch_id", runBatch.export_batch_id).last_freeze_failure, undefined);
});

test("#7: the batch row budget bounds the id lists a batch stores", async () => {
  const w = await budgetScene();
  const longIds = [];
  for (let index = 0; index < 40; index += 1) {
    const taskId = `long_${index}_${"x".repeat(4_000)}`;
    await w.addTask({ task_id: taskId, country_code: "VU", status: "pi_accepted" });
    longIds.push(taskId);
  }
  await assert.rejects(
    createExportBatch._handler(w.as(w.admin2), { countryCode: "VU", taskIds: longIds }),
    /batch row bytes, above the 262144-byte row budget/,
  );
});

test("#8: completion refuses stored files that are not exactly this attempt's recorded bundle files", async () => {
  const w = await freezableScene();
  const storage = fakeStorage();
  const prepared = await prepareFreeze._handler(w.as(w.admin2), { exportBatchId: w.batch.export_batch_id, userId: w.admin2._id, attemptId: "attempt-c" });
  const stored = await storeAttempt(w, storage, { ...prepared, exportBatchId: w.batch.export_batch_id }, "attempt-c");
  const complete = (storedFiles) =>
    completeFreeze._handler(w.as(w.admin2), { exportBatchId: w.batch.export_batch_id, attemptId: "attempt-c", userId: w.admin2._id, storedFiles });

  await assert.rejects(complete(stored.slice(1)), /names 19 stored files, but the bundle has 20/);
  await assert.rejects(complete([stored[0], ...stored.slice(0, 19)]), /distinct files/);
  const swapped = stored.map((file, index) => (index === 0 ? { ...file, storageId: stored[1].storageId } : file));
  await assert.rejects(complete(swapped), /is not on this attempt's stored-object trail/);
  const wrongHash = stored.map((file, index) => (index === 0 ? { ...file, sha256: "0".repeat(64) } : file));
  await assert.rejects(complete(wrongHash), /does not match the captured bundle/);
  const plain = stored.map((file, index) => (index === 0 ? { ...file, encoding: undefined } : file));
  await assert.rejects(complete(plain), /lacks its gzip encoding/);
  assert.equal((await complete(stored)).status, "frozen");
});

test("#11: a batch whose bundle grew past the budget plus the capture tolerance is refused at capture by name", async () => {
  const w = await freezableScene();
  const storage = fakeStorage();
  await appendTaskEvent(w.ctx, { taskId: "task_1", eventType: "note_added", actorUserId: w.admin2._id, actorRole: "admin", reason: "A note enlarged below." });
  const note = w.events("note_added").at(-1);
  await w.ctx.db.patch(note._id, { reason: "x".repeat(8 * 1024 * 1024) });
  w.as(w.admin2);
  await assert.rejects(
    freezeExportBatch._handler(actionCtx(w, storage), { exportBatchId: w.batch.export_batch_id }),
    new RegExp(`Export batch ${w.batch.export_batch_id}: its bundle is \\d+ bytes, above the 6291456-byte budget plus the 1048576-byte capture tolerance`),
  );
  assert.equal(storage._blobCount(), 0);
  assert.equal(w.row("export_batches", "export_batch_id", w.batch.export_batch_id).status, "draft");
});

test("#12: a task named twice enters the batch once", async () => {
  const w = await freezableScene();
  await acceptSecondTask(w);
  const batch = await createExportBatch._handler(w.as(w.admin2), { countryCode: "VU", taskIds: ["task_2", "task_1", "task_2"] });
  assert.equal(batch.included_task_count, 2);
  assert.deepEqual(w.row("export_batches", "export_batch_id", batch.export_batch_id).included_task_ids, ["task_1", "task_2"]);
});

// review of pr #149, round 2 (gpt-6-astra, 2026-09-24)

test("round 2, 1: the cutting phase streams member rows through the meter and stops at a batch boundary, so large member rows never make one step read tens of MiB", async () => {
  const { composeRunStep, CUT_STEP_READ_BUDGET } = await import("./exports.ts");
  const w = await budgetScene();
  const now = Date.now();
  const runId = "vu-export-run-cutting";
  await w.db.insert("export_runs", {
    run_id: runId,
    country_code: "VU",
    status: "composing",
    started_by: w.admin2._id,
    started_at: now,
    phase: "cutting",
    next_member_seq: 600,
    member_count: 600,
    refused_count: 0,
    refusals: [],
    batch_count: 0,
    frozen_batch_count: 0,
    estimated_bytes: 0,
    lease: { holder: "compose", expires_at: now + 60_000 },
  });
  // composer-shaped members about 29 KB each (a task with many accepted
  // decisions and acceptances): 600 of them are 17 MB
  const ids = (prefix, count) => Array.from({ length: count }, (_, index) => `${prefix}:${String(index).padStart(3, "0")}:${"d".repeat(80)}`);
  for (let seq = 0; seq < 600; seq += 1) {
    await w.db.insert("export_run_members", {
      run_id: runId,
      seq,
      task_id: `member_${seq}`,
      review_decision_ids: ids(`member_${seq}:review`, 160),
      acceptance_ids: ids(`member_${seq}:acceptance`, 160),
      estimated_bytes: 20_000,
      estimated_row_bytes: 58_000,
      estimated_read_bytes: 40_000,
      estimated_documents: 20,
      estimated_index_ranges: 20,
    });
  }
  const memberBytes = Buffer.byteLength(JSON.stringify(w.rows.export_run_members[0]));
  assert.ok(memberBytes > 25_000 && memberBytes < 35_000, `member rows are ${memberBytes} bytes`);

  // count the member bytes each step streams
  let streamed = 0;
  const query = w.db.query.bind(w.db);
  w.db.query = (table) => {
    const chain = query(table);
    if (table !== "export_run_members") return chain;
    const iterate = chain[Symbol.asyncIterator].bind(chain);
    chain[Symbol.asyncIterator] = () => {
      const iterator = iterate();
      return {
        async next() {
          const step = await iterator.next();
          if (!step.done) streamed += Buffer.byteLength(JSON.stringify(step.value));
          return step;
        },
        return: (value) => iterator.return(value),
      };
    };
    // materialising reads are counted too, so an unmetered take() fails here
    for (const method of ["take", "collect"]) {
      const read = chain[method].bind(chain);
      chain[method] = async (...args) => {
        const rows = await read(...args);
        for (const row of rows) streamed += Buffer.byteLength(JSON.stringify(row));
        return rows;
      };
    }
    const withIndex = chain.withIndex.bind(chain);
    chain.withIndex = (...args) => { withIndex(...args); return chain; };
    return chain;
  };
  let steps = 0;
  let largest = 0;
  await composeRunStep._handler(w.anonymous(), { runId });
  for (;;) {
    steps += 1;
    largest = Math.max(largest, streamed);
    streamed = 0;
    const next = w.scheduled.shift();
    if (next === undefined) break;
    await composeRunStep._handler(w.anonymous(), next.args);
  }
  w.db.query = query;
  // each step stops at the first batch boundary past 3 MiB, one batch (at
  // most four such members) past it at worst
  assert.ok(largest <= CUT_STEP_READ_BUDGET.bytes + 5 * memberBytes, `a step streamed ${largest} bytes`);
  assert.ok(steps >= 5, `expected several cutting steps, got ${steps}`);

  const run = w.row("export_runs", "run_id", runId);
  assert.equal(run.status, "composed");
  const batches = w.rows.export_batches.filter((row) => row.export_run_id === runId);
  const covered = batches.flatMap((row) => row.included_task_ids);
  assert.equal(covered.length, 600);
  assert.equal(new Set(covered).size, 600);
  assert.ok(batches.every((row) => row.included_task_ids.length <= 4), "the row budget caps these batches at four members");
});

test("round 2, 2: starting or resuming a chain takes the run's lease in the same transaction, so no composition can replace the run before the first claim", async () => {
  const { startRunFreeze, claimRunBatch } = await import("./exports.ts");
  const w = await budgetScene();
  await paddedAcceptedTasks(w, 2);
  const storage = fakeStorage();
  const { run } = await composeAndDrain(w, storage);

  await startRunFreeze._handler(w.as(w.admin2), { countryCode: "VU", userId: w.admin2._id, holder: "starting-holder" });
  const started = w.row("export_runs", "run_id", run.run_id);
  assert.equal(started.status, "freezing");
  assert.equal(started.lease.holder, "starting-holder");
  assert.ok(started.lease.expires_at > Date.now());

  // the interval before the action's first claim: a composition is refused
  await assert.rejects(composeExportBatches._handler(w.as(w.admin2), { countryCode: "VU" }), /is still freezing/);
  await assert.rejects(
    startRunFreeze._handler(w.as(w.admin2), { countryCode: "VU", userId: w.admin2._id, holder: "other" }),
    /already freezing/,
  );
  // another invocation cannot claim, the starting one can
  assert.equal((await claimRunBatch._handler(w.anonymous(), { runId: run.run_id, holder: "other" })).kind, "busy");
  assert.equal((await claimRunBatch._handler(w.anonymous(), { runId: run.run_id, holder: "starting-holder" })).kind, "batch");
});


// no forks (definition 0.1.7, line 53): a task accepted, reopened and
// accepted again on a corrected draft writes one wide row, from the draft
// the latest acceptance names; the earlier draft stays in the history files
test("no forks: reopen and re-accept writes one wide row, from the draft the current acceptance names", async () => {
  const { wideEvidenceFields } = await import("./lib/wideEvidenceFields.ts");
  const { targetYearsOrEmpty } = await import("./lib/countryYears.ts");
  const years = targetYearsOrEmpty("NZ");
  const fields = wideEvidenceFields(years);
  const generated = (note) => ({
    generated_wide_row: { fields, row: { evidence_row_id: note } },
    target_year_statuses: { [String(years[years.length - 1])]: "present" },
  });
  const w = await scene({ draft: generated("first") });
  const pi = await w.addUser("pi-subject", ["pi"]);
  await reviewAndAccept(w, { pi });
  await reopenTask._handler(w.as(w.reviewer), { taskId: "task_1", reason: "Reopening to add a corrected record." });
  await w.addDraft({
    evidence_draft_id: "task_1:draft_b",
    task_id: "task_1",
    created_by: w.ra._id,
    ...draftContent({ evidence_note: "A corrected directory reading." }),
    ...generated("second"),
  });
  await reviewAndAccept(w, { pi, evidenceDraftId: "task_1:draft_b" });

  const batch = await createExportBatch._handler(w.as(w.admin), { countryCode: "NZ", taskIds: ["task_1"] });
  assert.equal(batch.included_review_decision_count, 2);
  const storage = fakeStorage();
  await freezeExportBatch._handler(actionCtx(w, storage), { exportBatchId: batch.export_batch_id });
  const bundle = await getExportBundle._handler(actionCtx(w, storage), { exportBatchId: batch.export_batch_id });
  const lines = bundle.files.site_evidence_wide_csv.split("\n").filter(Boolean);
  assert.equal(lines.length, 2, "one header and one row");
  const header = lines[0].split(",");
  const row = lines[1].split(",");
  assert.equal(row[header.indexOf("evidence_row_id")], "second");
  const wideFile = bundle.export_manifest.files.find((file) => file.filename === "site_evidence_wide.csv");
  assert.equal(wideFile.record_count, 1);
  // both accepted drafts and both decisions stay in the history files
  const draftIds = bundle.files.evidence_drafts_jsonl.split("\n").filter(Boolean).map((line) => JSON.parse(line).evidence_draft_id);
  assert.deepEqual(draftIds.sort(), ["task_1:draft_a", "task_1:draft_b"]);
  assert.equal(bundle.files.review_decisions_jsonl.split("\n").filter(Boolean).length, 2);
});


// every accepted place (definition 0.1.7): a place accepted from a rapid nomination with no
// period cards is in the wide product, every year not_assessed, rather than
// left out of the study counts
test("every accepted place: a rapid nomination with no periods exports a wide row with not_assessed years", async () => {
  const w = await scene({
    draft: {
      source_type: "field_observation",
      target_year_statuses: { "2013": "not_assessed", "2018": "not_assessed", "2023": "not_assessed" },
    },
    task: { matched_osm_id: "4242", osm_object_type: "node", matched_current_site_id: "n4242" },
  });
  const pi = await w.addUser("pi-subject", ["pi"]);
  await reviewAndAccept(w, { pi });
  const batch = await createExportBatch._handler(w.as(w.admin), { countryCode: "NZ", taskIds: ["task_1"] });
  const storage = fakeStorage();
  await freezeExportBatch._handler(actionCtx(w, storage), { exportBatchId: batch.export_batch_id });
  const bundle = await getExportBundle._handler(actionCtx(w, storage), { exportBatchId: batch.export_batch_id });
  const lines = bundle.files.site_evidence_wide_csv.split("\n").filter(Boolean);
  assert.equal(lines.length, 2, "one header and one row");
  const header = lines[0].split(",");
  const row = lines[1].split(",");
  const cell = (name) => row[header.indexOf(name)];
  assert.equal(cell("evidence_row_id"), "task_1:draft_a");
  assert.equal(cell("matched_current_site_id"), "n4242");
  assert.equal(cell("name_raw"), "Test place of worship");
  for (const year of [2013, 2018, 2023]) {
    assert.equal(cell(`target_year_${year}_status`), "not_assessed");
    assert.equal(cell(`target_year_${year}_basis`), "");
  }
});


// the counting unit (definition 0.1.7; docs/development/frozen-exports.md,
// "Counting unit"): counts are recovered from place identifiers. every file
// that feeds counts has one row per site_id per year, and counting distinct
// site_id values reproduces the number of places, which differs from the
// number of osm objects, tasks and communities
async function acceptTask(w, taskId, { decision = {}, draft = {} } = {}) {
  const evidenceDraftId = `${taskId}:draft`;
  await w.addDraft({ evidence_draft_id: evidenceDraftId, task_id: taskId, created_by: w.ra._id, ...draft });
  await submitEvidenceDraft._handler(w.as(w.ra), { evidenceDraftId });
  const snapshot = await getReviewSnapshot._handler(w.as(w.reviewer), { taskId, evidenceDraftId });
  await recordReviewDecision._handler(w.as(w.reviewer), {
    taskId,
    decision: { evidence_draft_id: evidenceDraftId, decision_status: "accepted_for_export", decision_note: "Checked the directory entry in full.", ...decision },
    snapshotHash: snapshot.snapshot_hash,
  });
  return await recordAcceptance._handler(w.as(w.pi), { taskId, outcome: "accepted", note: "Ratifying the reviewer's decision." });
}

const osmAt = (taskId, osmId) => ({
  task_id: taskId, status: "in_progress", matched_current_site_id: `n${osmId}`, osm_object_type: "node", matched_osm_id: String(osmId),
});

async function frozenFiles(w, taskIds) {
  const batch = await createExportBatch._handler(w.as(w.admin), { countryCode: "NZ", taskIds });
  const storage = fakeStorage();
  await freezeExportBatch._handler(actionCtx(w, storage), { exportBatchId: batch.export_batch_id });
  const bundle = await getExportBundle._handler(actionCtx(w, storage), { exportBatchId: batch.export_batch_id });
  const lines = (text) => text.split("\n").filter(Boolean).map((line) => JSON.parse(line));
  const csv = bundle.files.site_evidence_wide_csv.split("\n").filter(Boolean).map((line) => line.split(","));
  const header = csv[0] ?? [];
  return {
    manifest: bundle.export_manifest,
    placeYears: lines(bundle.files.place_year_states_jsonl),
    registry: lines(bundle.files.place_registry_jsonl),
    useLinks: lines(bundle.files.community_use_links_jsonl),
    placeLinks: lines(bundle.files.place_links_jsonl),
    wide: csv.slice(1).map((row) => Object.fromEntries(header.map((name, index) => [name, row[index]]))),
  };
}

const PRESENT_2018_2023 = { target_year_statuses: { "2013": "not_assessed", "2018": "present", "2023": "present" } };

test("counting unit: distinct site_id values reproduce the place counts, unlike osm objects, tasks or communities", async () => {
  const { countPlacesByYear, assertPlaceYearGrid } = await import("./lib/portalContracts.ts");
  const w = await scene();
  w.pi = await w.addUser("pi-subject", ["pi"]);
  // place A and place B: two chapels at one hospital point (osm n1)
  await w.addTask(osmAt("task_a", 1));
  await w.addTask(osmAt("task_b", 1));
  // place C (osm n2), and a second record of it at osm n3 that a reviewer
  // judged a duplicate
  await w.addTask(osmAt("task_c", 2));
  await w.addTask(osmAt("task_e", 3));
  // place D: a candidate with no osm object, in use in 2023 only
  await w.addTask({ task_id: "task_d", status: "in_progress", candidate_site_id: "candidate:task_d" });

  await acceptTask(w, "task_a", { decision: { identity_decision: "same_site" }, draft: PRESENT_2018_2023 });
  await acceptTask(w, "task_b", { decision: { identity_decision: "new_candidate" }, draft: PRESENT_2018_2023 });
  await acceptTask(w, "task_c", { decision: { identity_decision: "same_site" }, draft: PRESENT_2018_2023 });
  await acceptTask(w, "task_e", { decision: { identity_decision: "duplicate", linked_site_ids: ["task_c"] }, draft: PRESENT_2018_2023 });
  await acceptTask(w, "task_d", { draft: { target_year_statuses: { "2023": "present" } } });

  // five community-use links: two at A, one at B, two at C. they belong
  // to three registered communities: one worships at A and at B, another
  // at A and at C, and a third at C only
  const communityOf = {
    "link:a1": "community:aaaaaaaaaaaaaaaa", "link:b1": "community:aaaaaaaaaaaaaaaa",
    "link:a2": "community:bbbbbbbbbbbbbbbb", "link:c2": "community:bbbbbbbbbbbbbbbb",
    "link:c1": "community:cccccccccccccccc",
  };
  for (const [draftId, linkIds] of [["task_a:draft", ["link:a1", "link:a2"]], ["task_b:draft", ["link:b1"]], ["task_c:draft", ["link:c1", "link:c2"]]]) {
    for (const linkId of linkIds) {
      await w.db.insert("occupancy_links", {
        parent_draft_id: draftId, task_id: draftId.split(":")[0], link_id: linkId, community_label: `Community ${linkId}`,
        community_id: communityOf[linkId], created_at: 1, updated_at: 1,
      });
      // a current period names each link; a link no period names is not
      // exported
      await w.db.insert("site_occupancies", {
        occupancy_id: `${draftId}:${linkId}`, task_id: draftId.split(":")[0], parent_evidence_draft_id: draftId, link_id: linkId,
        claim_status: "submitted", privacy_flag: "clear", segment_index: 0, created_at: 1,
      });
    }
  }

  const taskIds = ["task_a", "task_b", "task_c", "task_d", "task_e"];
  const files = await frozenFiles(w, taskIds);
  const siteOf = Object.fromEntries(w.rows.place_refs.filter((row) => row.ref_kind === "task").map((row) => [row.ref, row.site_id]));
  assert.equal(siteOf.task_e, siteOf.task_c);
  assert.notEqual(siteOf.task_a, siteOf.task_b);

  // one row per site_id per year: a full grid of four places by three years
  assertPlaceYearGrid(files.placeYears, files.registry, [2013, 2018, 2023]);
  assert.equal(files.placeYears.length, 4 * 3);
  assert.equal(files.registry.length, 4);
  assert.equal(new Set(files.wide.map((row) => row.site_id)).size, files.wide.length);
  assert.equal(files.wide.length, 4);

  const placeCounts = countPlacesByYear(files.placeYears, "present");
  assert.deepEqual([...placeCounts.entries()], [[2018, 3], [2023, 4]]);

  // the other units give other numbers
  const tasksPresent2023 = taskIds.filter((taskId) => w.row("evidence_drafts", "task_id", taskId).target_year_statuses["2023"] === "present").length;
  const osmObjects = new Set(taskIds.map((taskId) => w.row("tasks", "task_id", taskId).matched_osm_id).filter(Boolean)).size;
  const useLinks = new Set(files.useLinks.map((row) => row.link_id)).size;
  const communities = new Set(files.useLinks.map((row) => row.community_id)).size;
  assert.ok(files.useLinks.every((row) => typeof row.community_id === "string"));
  assert.equal(tasksPresent2023, 5);
  assert.equal(osmObjects, 3);
  assert.equal(useLinks, 5);
  assert.equal(communities, 3);
  // each unit is counted on its own and none reproduces the place count
  for (const other of [tasksPresent2023, osmObjects, useLinks, communities]) assert.notEqual(placeCounts.get(2023), other);
  // a community at two places is one community and two places
  const placesOf = (communityId) => new Set(files.useLinks.filter((row) => row.community_id === communityId).map((row) => row.site_id)).size;
  assert.equal(placesOf("community:aaaaaaaaaaaaaaaa"), 2);
  assert.equal(placesOf("community:bbbbbbbbbbbbbbbb"), 2);
  // community rows name their place; they are never a count of places
  assert.deepEqual([...new Set(files.useLinks.map((row) => row.site_id))].length, 3);

  // the duplicate's evidence stays in the history files; its place's row is
  // the original record's
  assert.ok(files.manifest.places_with_several_tasks.some((entry) => entry.site_id === siteOf.task_c && entry.row_task_id === "task_c"));
  assert.equal(files.manifest.place_count_unit, "site_id");
  assert.equal(files.manifest.bundle_contract, "pow-export-bundle.v2");
  assert.equal(files.manifest.definition_stamp.definition_version, "0.1.7");
});

test("privacy: a task whose evidence is not clear enters none of the v2 place files; its wide row stays for pow-cli to refuse", async () => {
  const w = await scene();
  w.pi = await w.addUser("pi-subject", ["pi"]);
  await w.addTask(osmAt("task_p", 41));
  await w.addTask(osmAt("task_q", 42));
  await acceptTask(w, "task_p", { decision: { identity_decision: "same_site" }, draft: { ...PRESENT_2018_2023, privacy_flag: "restricted" } });
  await acceptTask(w, "task_q", { decision: { identity_decision: "same_site" }, draft: PRESENT_2018_2023 });
  await w.db.insert("occupancy_links", { parent_draft_id: "task_p:draft", task_id: "task_p", link_id: "link:p1", community_label: "A house church", created_at: 1, updated_at: 1 });
  await w.db.insert("place_links", {
    place_link_id: "pl_1", review_decision_id: w.row("review_decisions", "task_id", "task_p").review_decision_id, task_id: "task_p",
    from_ref: "n41", to_ref: "n42", link_type: "by_location", created_at: 1,
  });
  const files = await frozenFiles(w, ["task_p", "task_q"]);
  const mentions = (rows) => rows.filter((row) => JSON.stringify(row).includes("n41") || row.task_id === "task_p");
  assert.deepEqual(mentions(files.placeYears), []);
  assert.deepEqual(mentions(files.registry), []);
  assert.deepEqual(mentions(files.useLinks), []);
  assert.deepEqual(mentions(files.placeLinks), []);
  assert.deepEqual(files.manifest.private_task_ids, ["task_p"]);
  assert.equal(files.registry.length, 1);
  assert.equal(files.wide.find((row) => row.site_id === "n41").privacy_flag, "restricted");
});

test("a stored v2 batch missing a member its manifest declares is refused, not certified", async () => {
  const w = await freezableScene();
  const storage = fakeStorage();
  w.as(w.admin2);
  await freezeExportBatch._handler(actionCtx(w, storage), { exportBatchId: w.batch.export_batch_id });
  const row = w.row("export_batches", "export_batch_id", w.batch.export_batch_id);
  row.frozen_files = row.frozen_files.filter((entry) => entry.filename !== "place_registry.jsonl");
  await assert.rejects(getExportBundle._handler(actionCtx(w, storage), { exportBatchId: w.batch.export_batch_id }), /declares place_registry\.jsonl, which is not stored/);
});

test("a stored batch whose files do not include the v2 place files is served without them, not with empty files", async () => {
  const w = await freezableScene();
  const storage = fakeStorage();
  w.as(w.admin2);
  await freezeExportBatch._handler(actionCtx(w, storage), { exportBatchId: w.batch.export_batch_id });
  const row = w.row("export_batches", "export_batch_id", w.batch.export_batch_id);
  const v2Files = new Set(["place_year_states.jsonl", "community_use_links.jsonl", "place_links.jsonl", "place_registry.jsonl"]);
  // as a batch stored under pow-export-bundle.v1 holds them: no v2 files,
  // and a manifest that declares none
  row.frozen_files = row.frozen_files.filter((entry) => !v2Files.has(entry.filename));
  // with the v2 manifest still in place, the missing members are refused
  await assert.rejects(getExportBundle._handler(actionCtx(w, storage), { exportBatchId: w.batch.export_batch_id }), /which is not stored/);
  const manifestEntry = row.frozen_files.find((entry) => entry.filename === "export_manifest.json");
  const storedBytes = new Uint8Array(await (await storage.get(manifestEntry.storage_id)).arrayBuffer());
  const plain = manifestEntry.encoding === "gzip" ? gunzipBundleFile(storedBytes) : storedBytes;
  const { manifest_hash: _hash, ...v2Manifest } = JSON.parse(new TextDecoder().decode(plain));
  const v1Manifest = { ...v2Manifest, bundle_contract: "pow-export-bundle.v1", files: v2Manifest.files.filter((file) => !v2Files.has(file.filename)) };
  const bytes = utf8Bytes(JSON.stringify({ ...v1Manifest, manifest_hash: objectHash(v1Manifest) }));
  const storageId = await storage.store(new Blob([bytes]));
  const manifestSha = await sha256Hex(bytes);
  row.frozen_files = row.frozen_files.map((entry) => (entry.filename !== "export_manifest.json" ? entry : {
    filename: entry.filename, content_type: entry.content_type, storage_id: storageId, sha256: manifestSha, byte_length: bytes.length,
  }));
  // a manifest that reproduces its own hash but is not the one the batch
  // froze is refused: the batch's pinned hash and contract are checked
  await assert.rejects(getExportBundle._handler(actionCtx(w, storage), { exportBatchId: w.batch.export_batch_id }), /but the batch froze sha256:/);
  row.manifest_hash = objectHash(v1Manifest);
  await assert.rejects(getExportBundle._handler(actionCtx(w, storage), { exportBatchId: w.batch.export_batch_id }), /declares bundle contract pow-export-bundle\.v1, but the batch froze pow-export-bundle\.v2/);
  // a batch frozen under v1 pins the v1 manifest and contract
  row.bundle_contract = "pow-export-bundle.v1";
  const bundle = await getExportBundle._handler(actionCtx(w, storage), { exportBatchId: w.batch.export_batch_id });
  for (const key of ["place_year_states_jsonl", "community_use_links_jsonl", "place_links_jsonl", "place_registry_jsonl"]) {
    assert.equal(Object.hasOwn(bundle.files, key), false, key);
  }
  assert.equal(typeof bundle.files.tasks_jsonl, "string");
});

test("privacy: a clear place names no private minting task, and a link to a place left out for privacy is left out", async () => {
  const w = await scene();
  w.pi = await w.addUser("pi-subject", ["pi"]);
  await w.addTask(osmAt("task_private", 43));
  await w.addTask(osmAt("task_clear", 43));
  await w.addTask(osmAt("task_restricted", 44));
  await w.addTask(osmAt("task_linker", 45));
  // the private task mints n43; a clear task of the same place stands for it
  await acceptTask(w, "task_private", { decision: { identity_decision: "same_site" }, draft: { ...PRESENT_2018_2023, privacy_flag: "restricted" } });
  await acceptTask(w, "task_clear", { decision: { identity_decision: "same_site" }, draft: PRESENT_2018_2023 });
  await acceptTask(w, "task_restricted", { decision: { identity_decision: "same_site" }, draft: { ...PRESENT_2018_2023, privacy_flag: "restricted" } });
  await acceptTask(w, "task_linker", { decision: { identity_decision: "same_site" }, draft: PRESENT_2018_2023 });
  const decisionOf = (taskId) => w.row("review_decisions", "task_id", taskId).review_decision_id;
  for (const [id, toRef] of [["pl_place", "n44"], ["pl_task", "task_restricted"], ["pl_open", "n43"]]) {
    await w.db.insert("place_links", { place_link_id: id, review_decision_id: decisionOf("task_linker"), task_id: "task_linker", from_ref: "n45", to_ref: toRef, link_type: "by_location", created_at: 1 });
  }
  const files = await frozenFiles(w, ["task_private", "task_clear", "task_restricted", "task_linker"]);
  const n43 = files.registry.find((row) => row.site_id === "n43");
  assert.equal(n43.minted_from_task_id, null);
  assert.ok(!JSON.stringify(n43).includes("task_private"));
  assert.equal(files.registry.find((row) => row.site_id === "n45").minted_from_task_id, "task_linker");
  assert.deepEqual(files.registry.map((row) => row.site_id), ["n43", "n45"]);
  // only the link to the clear place stays
  assert.deepEqual(files.placeLinks.map((row) => [row.place_link_id, row.to_site_id]), [["pl_open", "n43"]]);
  const text = JSON.stringify([files.registry, files.placeLinks, files.placeYears, files.useLinks]);
  assert.ok(!text.includes("task_restricted") && !text.includes("n44") && !text.includes("task_private"));
});

test("privacy: a clear draft with a restricted period or claim has a wide row that is not clear, and no place rows", async () => {
  const w = await scene();
  w.pi = await w.addUser("pi-subject", ["pi"]);
  await w.addTask(osmAt("task_period", 46));
  await w.addTask(osmAt("task_claim", 47));
  await acceptTask(w, "task_period", { decision: { identity_decision: "same_site" }, draft: PRESENT_2018_2023 });
  await acceptTask(w, "task_claim", { decision: { identity_decision: "same_site" }, draft: PRESENT_2018_2023 });
  await w.db.insert("site_occupancies", {
    occupancy_id: "task_period:draft:0", task_id: "task_period", parent_evidence_draft_id: "task_period:draft",
    claim_status: "submitted", privacy_flag: "restricted", segment_index: 0, created_at: 1,
  });
  await w.db.insert("historical_claims", {
    historical_claim_id: "claim_private", task_id: "task_claim", parent_evidence_draft_id: "task_claim:draft", claim_status: "submitted",
    contract_version: "historical_claim_v1", created_by: w.ra._id, created_at: 1, updated_at: 1, claim_kind: "other",
    claim_timing: "state", claim_text: "A note from a closed file.", reference_date: "2015", reference_date_basis: "stated",
    confidence: "moderate", confidence_basis: "A file entry.", privacy_flag: "restricted",
  });
  const files = await frozenFiles(w, ["task_period", "task_claim"]);
  assert.deepEqual(files.wide.map((row) => [row.site_id, row.privacy_flag]).sort(), [["n46", "restricted"], ["n47", "restricted"]]);
  assert.deepEqual(files.placeYears, []);
  assert.deepEqual(files.registry, []);
  assert.deepEqual(files.manifest.private_task_ids, ["task_claim", "task_period"]);
});

test("pooling: a split frozen in a later bundle without its source still retires the source, so pooled counts hold one place per site_id", async () => {
  const { poolPlaceYearStates } = await import("./lib/placeExport.ts");
  const { countPlacesByYear } = await import("./lib/portalContracts.ts");
  const w = await scene();
  w.pi = await w.addUser("pi-subject", ["pi"]);
  await w.addTask(osmAt("task_source", 300));
  await w.addTask({ task_id: "task_succ", status: "in_progress", candidate_site_id: "candidate:task_succ" });
  await acceptTask(w, "task_source", { decision: { identity_decision: "same_site" }, draft: PRESENT_2018_2023 });
  const early = await frozenFiles(w, ["task_source"]);
  assert.deepEqual(early.registry.map((row) => [row.site_id, row.status]), [["n300", "active"]]);
  await acceptTask(w, "task_succ", { decision: { identity_decision: "split", linked_site_ids: ["n300"] }, draft: PRESENT_2018_2023 });
  const late = await frozenFiles(w, ["task_succ"]);
  assert.deepEqual(late.registry.map((row) => [row.site_id, row.status, row.replaced_by, row.refs]), [
    ["candidate:task_succ", "active", [], [{ ref: "candidate:task_succ", ref_kind: "candidate" }, { ref: "task_succ", ref_kind: "task" }]],
    ["n300", "retired", ["candidate:task_succ"], []],
  ]);
  assert.equal(late.registry.find((row) => row.site_id === "n300").minted_from_task_id, null);
  const pooled = poolPlaceYearStates([
    { frozen_at: early.manifest.frozen_at, place_year_states: early.placeYears, place_registry: early.registry },
    { frozen_at: late.manifest.frozen_at, place_year_states: late.placeYears, place_registry: late.registry },
  ]);
  assert.deepEqual([...new Set(pooled.map((row) => row.site_id))], ["candidate:task_succ"]);
  assert.deepEqual([...countPlacesByYear(pooled, "present").entries()], [[2018, 1], [2023, 1]]);
});

test("pooling: a later bundle holding only a successor's second task, or only a merge's surviving place, still retires the source", async () => {
  const { poolPlaceYearStates } = await import("./lib/placeExport.ts");
  const w = await scene();
  w.pi = await w.addUser("pi-subject", ["pi"]);
  // a split, then a second task for the successor accepted as the same place
  await w.addTask(osmAt("task_src", 340));
  await acceptTask(w, "task_src", { decision: { identity_decision: "same_site" }, draft: PRESENT_2018_2023 });
  const early = await frozenFiles(w, ["task_src"]);
  await w.addTask({ task_id: "task_s1", status: "in_progress", candidate_site_id: "candidate:task_s1" });
  await acceptTask(w, "task_s1", { decision: { identity_decision: "split", linked_site_ids: ["n340"] }, draft: PRESENT_2018_2023 });
  await w.addTask({ task_id: "task_s2", status: "in_progress", candidate_site_id: "candidate:task_s2" });
  await acceptTask(w, "task_s2", { decision: { identity_decision: "duplicate", linked_site_ids: ["task_s1"] }, draft: PRESENT_2018_2023 });
  const late = await frozenFiles(w, ["task_s2"]);
  assert.deepEqual(late.registry.map((row) => [row.site_id, row.status]), [["candidate:task_s1", "active"], ["n340", "retired"]]);
  const pooled = poolPlaceYearStates([
    { frozen_at: early.manifest.frozen_at, place_year_states: early.placeYears, place_registry: early.registry },
    { frozen_at: late.manifest.frozen_at, place_year_states: late.placeYears, place_registry: late.registry },
  ]);
  assert.deepEqual([...new Set(pooled.map((row) => row.site_id))], ["candidate:task_s1"]);
  // a merge: n350 is merged into n351, and a bundle holds only n351's task
  await w.addTask(osmAt("task_m1", 350));
  await w.addTask(osmAt("task_m2", 351));
  await acceptTask(w, "task_m1", { decision: { identity_decision: "same_site" }, draft: PRESENT_2018_2023 });
  await acceptTask(w, "task_m2", { decision: { identity_decision: "same_site" }, draft: PRESENT_2018_2023 });
  const before = await frozenFiles(w, ["task_m1"]);
  // n350's task is reopened and accepted again as merged into n351
  await reopenTask._handler(w.as(w.reviewer), { taskId: "task_m1", reason: "Reopening to record the merge." });
  await w.addDraft({ evidence_draft_id: "task_m1:draft_b", task_id: "task_m1", created_by: w.ra._id, ...PRESENT_2018_2023 });
  await submitEvidenceDraft._handler(w.as(w.ra), { evidenceDraftId: "task_m1:draft_b" });
  const snapshot = await getReviewSnapshot._handler(w.as(w.reviewer), { taskId: "task_m1", evidenceDraftId: "task_m1:draft_b" });
  await recordReviewDecision._handler(w.as(w.reviewer), {
    taskId: "task_m1",
    decision: { evidence_draft_id: "task_m1:draft_b", decision_status: "accepted_for_export", decision_note: "The two records are one place.", identity_decision: "merge", linked_site_ids: ["n351"] },
    snapshotHash: snapshot.snapshot_hash,
  });
  await recordAcceptance._handler(w.as(w.pi), { taskId: "task_m1", outcome: "accepted", note: "Ratifying the merge." });
  const survivor = await frozenFiles(w, ["task_m2"]);
  assert.deepEqual(survivor.registry.map((row) => [row.site_id, row.status, row.replaced_by]), [["n350", "retired", ["n351"]], ["n351", "active", []]]);
  const merged = poolPlaceYearStates([
    { frozen_at: before.manifest.frozen_at, place_year_states: before.placeYears, place_registry: before.registry },
    { frozen_at: survivor.manifest.frozen_at, place_year_states: survivor.placeYears, place_registry: survivor.registry },
  ]);
  assert.deepEqual([...new Set(merged.map((row) => row.site_id))], ["n351"]);
});

test("pooling: a chain of splits frozen only at its last successor retires every earlier place", async () => {
  const { poolPlaceYearStates } = await import("./lib/placeExport.ts");
  const w = await scene();
  w.pi = await w.addUser("pi-subject", ["pi"]);
  await w.addTask(osmAt("task_n501", 501));
  await acceptTask(w, "task_n501", { decision: { identity_decision: "same_site" }, draft: PRESENT_2018_2023 });
  const first = await frozenFiles(w, ["task_n501"]);
  await w.addTask({ task_id: "task_n502", status: "in_progress", candidate_site_id: "candidate:task_n502" });
  await acceptTask(w, "task_n502", { decision: { identity_decision: "split", linked_site_ids: ["n501"] }, draft: PRESENT_2018_2023 });
  await w.addTask({ task_id: "task_n503", status: "in_progress", candidate_site_id: "candidate:task_n503" });
  await acceptTask(w, "task_n503", { decision: { identity_decision: "split", linked_site_ids: ["candidate:task_n502"] }, draft: PRESENT_2018_2023 });
  const last = await frozenFiles(w, ["task_n503"]);
  assert.deepEqual(last.registry.map((row) => [row.site_id, row.status, row.replaced_by]), [
    ["candidate:task_n502", "retired", ["candidate:task_n503"]],
    ["candidate:task_n503", "active", []],
    ["n501", "retired", ["candidate:task_n502"]],
  ]);
  const pooled = poolPlaceYearStates([
    { frozen_at: first.manifest.frozen_at, place_year_states: first.placeYears, place_registry: first.registry },
    { frozen_at: last.manifest.frozen_at, place_year_states: last.placeYears, place_registry: last.registry },
  ]);
  assert.deepEqual([...new Set(pooled.map((row) => row.site_id))], ["candidate:task_n503"]);
});

test("pooling: two bundles frozen at one moment that list one place are refused in any order", async () => {
  const { poolPlaceYearStates } = await import("./lib/placeExport.ts");
  const bundle = (frozenAt) => ({ frozen_at: frozenAt, place_year_states: [], place_registry: [{ site_id: "n1", status: "active" }] });
  for (const times of [[1, 1, 2], [2, 1, 1], [1, 2, 1]]) {
    assert.throws(() => poolPlaceYearStates(times.map(bundle)), /Two bundles frozen at 1 both list site_id n1/, String(times));
  }
  // one bundle read twice is one bundle
  const once = bundle(1);
  assert.deepEqual(poolPlaceYearStates([once, bundle(2)]), []);
});

test("privacy: a place outside the bundle whose task was reopened, or whose evidence changed since acceptance, is not named", async () => {
  const w = await scene();
  w.pi = await w.addUser("pi-subject", ["pi"]);
  await w.addTask(osmAt("task_from", 370));
  await w.addTask(osmAt("task_to", 371));
  await acceptTask(w, "task_from", { decision: { identity_decision: "same_site" }, draft: PRESENT_2018_2023 });
  await acceptTask(w, "task_to", { decision: { identity_decision: "same_site" }, draft: PRESENT_2018_2023 });
  const decision = w.row("review_decisions", "task_id", "task_from").review_decision_id;
  await w.db.insert("place_links", { place_link_id: "pl_to", review_decision_id: decision, task_id: "task_from", from_ref: "n370", to_ref: "n371", link_type: "by_location", created_at: 1 });
  // each freeze moves task_from to exported; it is put back so the next
  // freeze can hold it again
  const freezeFrom = async () => {
    const files = await frozenFiles(w, ["task_from"]);
    w.row("tasks", "task_id", "task_from").status = "pi_accepted";
    return files;
  };
  const named = await freezeFrom();
  assert.deepEqual(named.placeLinks.map((row) => [row.place_link_id, row.to_site_id]), [["pl_to", "n371"]]);
  // the other end's evidence moved on after its acceptance
  const draft = w.row("evidence_drafts", "evidence_draft_id", "task_to:draft");
  const pinned = draft.evidence_version_hash;
  draft.evidence_version_hash = "sha256:changed";
  assert.ok(!JSON.stringify((await freezeFrom()).placeLinks).includes("n371"));
  draft.evidence_version_hash = pinned;
  assert.ok(JSON.stringify((await freezeFrom()).placeLinks).includes("n371"));
  // the other end is reopened: its earlier acceptance no longer clears it
  await reopenTask._handler(w.as(w.reviewer), { taskId: "task_to", reason: "Reopening to check the clearance." });
  const reopened = await freezeFrom();
  assert.ok(!JSON.stringify(reopened).includes("n371"));
});

test("privacy: the wide row's flag is the authority draft's, never an earlier generated row's", async () => {
  const { wideEvidenceFields } = await import("./lib/wideEvidenceFields.ts");
  const { targetYearsOrEmpty } = await import("./lib/countryYears.ts");
  const fields = wideEvidenceFields(targetYearsOrEmpty("NZ"));
  const w = await scene();
  w.pi = await w.addUser("pi-subject", ["pi"]);
  await w.addTask(osmAt("task_generated", 380));
  await acceptTask(w, "task_generated", {
    decision: { identity_decision: "same_site" },
    draft: { ...PRESENT_2018_2023, privacy_flag: "restricted", generated_wide_row: { fields, row: { evidence_row_id: "rapid", privacy_flag: "clear" } } },
  });
  const files = await frozenFiles(w, ["task_generated"]);
  assert.deepEqual(files.wide.map((row) => [row.site_id, row.privacy_flag]), [["n380", "restricted"]]);
  assert.deepEqual(files.placeYears, []);
});

test("privacy: a clear place frozen without its link's other end names that end only when its evidence is cleared", async () => {
  const w = await scene();
  w.pi = await w.addUser("pi-subject", ["pi"]);
  await w.addTask(osmAt("task_origin", 360));
  await w.addTask(osmAt("task_hidden", 361));
  await w.addTask(osmAt("task_open", 362));
  await acceptTask(w, "task_origin", { decision: { identity_decision: "same_site" }, draft: PRESENT_2018_2023 });
  await acceptTask(w, "task_hidden", { decision: { identity_decision: "same_site" }, draft: { ...PRESENT_2018_2023, privacy_flag: "restricted" } });
  await acceptTask(w, "task_open", { decision: { identity_decision: "same_site" }, draft: PRESENT_2018_2023 });
  const decision = w.row("review_decisions", "task_id", "task_origin").review_decision_id;
  for (const [id, toRef] of [["pl_hidden", "n361"], ["pl_hidden_task", "task_hidden"], ["pl_open", "n362"], ["pl_map", "w999"], ["pl_candidate", "candidate:elsewhere"]]) {
    await w.db.insert("place_links", { place_link_id: id, review_decision_id: decision, task_id: "task_origin", from_ref: "n360", to_ref: toRef, link_type: "by_location", created_at: 1 });
  }
  const files = await frozenFiles(w, ["task_origin"]);
  assert.deepEqual(files.placeLinks.map((row) => [row.place_link_id, row.to_site_id]), [["pl_map", null], ["pl_open", "n362"]]);
  assert.ok(!JSON.stringify(files).includes("n361"));
  assert.ok(!JSON.stringify(files).includes("task_hidden"));
});

test("a merged place is retired: it is in the registry with its replacement, never in place_year_states or the wide csv", async () => {
  const w = await scene();
  w.pi = await w.addUser("pi-subject", ["pi"]);
  await w.addTask(osmAt("task_m", 51));
  await w.addTask(osmAt("task_n", 52));
  await acceptTask(w, "task_m", { decision: { identity_decision: "same_site" }, draft: PRESENT_2018_2023 });
  await acceptTask(w, "task_n", { decision: { identity_decision: "merge", linked_site_ids: ["n51"] }, draft: PRESENT_2018_2023 });
  const files = await frozenFiles(w, ["task_m", "task_n"]);
  const retired = files.registry.find((row) => row.site_id === "n52");
  assert.equal(retired.status, "retired");
  assert.deepEqual(retired.replaced_by, ["n51"]);
  assert.ok(files.placeYears.every((row) => row.site_id === "n51"));
  assert.deepEqual(files.wide.map((row) => row.site_id), ["n51"]);
  assert.deepEqual(files.manifest.retired_place_task_ids, ["task_n"]);
});

test("a task accepted before the registry is refused at freeze, so no frozen row lacks a site_id; after the backfill it freezes with its place", async () => {
  const { backfillRegistry } = await import("./places.ts");
  const w = await scene({ task: { matched_current_site_id: "n61", osm_object_type: "node", matched_osm_id: "61" } });
  const pi = await w.addUser("pi-subject", ["pi"]);
  await reviewAndAccept(w, { pi });
  // as before the registry existed
  w.rows.places.length = 0;
  w.rows.place_refs.length = 0;
  const batch = await createExportBatch._handler(w.as(w.admin), { countryCode: "NZ", taskIds: ["task_1"] });
  const storage = fakeStorage();
  await assert.rejects(
    freezeExportBatch._handler(actionCtx(w, storage), { exportBatchId: batch.export_batch_id }),
    /task_1 has no place in the registry.*Run places:backfillRegistry/,
  );
  assert.equal(w.row("export_batches", "export_batch_id", batch.export_batch_id).status, "draft");
  assert.equal(storage._blobCount(), 0);

  await backfillRegistry._handler(w.ctx, { dryRun: false, cursor: null });
  const files = await frozenFiles(w, ["task_1"]);
  assert.equal(files.wide.length, 1);
  assert.equal(files.wide[0].site_id, "n61");
  assert.ok(files.wide.every((row) => row.site_id !== ""));
  assert.deepEqual([...new Set(files.placeYears.map((row) => row.site_id))], ["n61"]);
  assert.deepEqual(files.manifest.unregistered_task_ids, []);
});

test("the v2 wide columns: site_id, map_ref, categorical confidence, legal standing not_stated by default, and the definition stamp of a v2 decision", async () => {
  const w = await scene();
  w.pi = await w.addUser("pi-subject", ["pi"]);
  await w.addTask(osmAt("task_w", 71));
  await acceptTask(w, "task_w", {
    decision: { identity_decision: "same_site" },
    draft: { ...PRESENT_2018_2023, target_year_confidence: { "2018": "medium", "2023": "high" }, target_year_gap_years: { "2018": 12 } },
  });
  await w.db.insert("historical_claims", {
    historical_claim_id: "claim_1", task_id: "task_w", parent_evidence_draft_id: "task_w:draft", claim_status: "submitted",
    contract_version: "historical_claim_v1", created_by: w.ra._id, created_at: 1, updated_at: 1, claim_kind: "legal_standing",
    claim_timing: "state", claim_text: "Registered as tolerated from 2015.", reference_date: "2024-03-01", reference_date_basis: "stated",
    earliest_supported_date: "2015", continues_through_observation: true, confidence: "moderate", confidence_basis: "A register entry.",
    source_basis: "named_public_source", source_title: "A register", source_account: "The register lists the place as tolerated.",
    privacy_flag: "clear", intake_submission_key: "k1", value_code: "tolerated",
  });
  const files = await frozenFiles(w, ["task_w"]);
  const row = files.wide[0];
  assert.equal(row.site_id, "n71");
  assert.equal(row.map_ref, "n71");
  assert.equal(row.target_year_2018_confidence_level, "moderate");
  assert.equal(row.target_year_2023_confidence_level, "high");
  assert.equal(row.target_year_2018_gap_years, "12");
  assert.equal(row.target_year_2013_legal_standing, "not_stated");
  assert.equal(row.target_year_2023_legal_standing, "tolerated");
  assert.equal(row.definition_sha256, "");
  assert.equal(files.placeYears.find((r) => r.target_year === 2018).gap_years, 12);
});


// rejected candidates (definition 0.1.7): rejected
// candidates of the three kinds are listed for a curator, newest decision
// only, by country; a data problem is not a candidate, and a private
// record's point is withheld
test("rejected candidates: listRejectedCandidates lists criteria, civic and component rejections for a curator, newest decision only, without private points", async () => {
  const { listRejectedCandidates } = await import("./exports.ts");
  const w = await scene();
  const curator = await w.addUser("curator-subject", ["curator"]);
  const decide = async (taskId, extra, at, draft = {}) => {
    const draftId = `${taskId}:draft`;
    if (w.row("evidence_drafts", "evidence_draft_id", draftId) === null) {
      await w.addDraft({ evidence_draft_id: draftId, task_id: taskId, created_by: w.ra._id, ...draft });
    }
    await w.db.insert("review_decisions", {
      review_decision_id: `${taskId}:review:${at}`, task_id: taskId, evidence_draft_id: draftId, reviewer_user_id: w.reviewer._id,
      decision_status: "rejected", decision_note: "Not a place of worship under the criteria.", created_at: at, updated_at: at, ...extra,
    });
  };
  await w.addTask({ task_id: "anzac", status: "provisionally_closed", matched_current_site_id: "n10", osm_object_type: "node", matched_osm_id: "10" });
  await w.addTask({ task_id: "hall", status: "provisionally_closed", candidate_site_id: "candidate:hall" });
  await w.addTask({ task_id: "home", status: "provisionally_closed", candidate_site_id: "candidate:home" });
  await w.addTask({ task_id: "typo", status: "provisionally_closed" });
  await w.addTask({ task_id: "later", status: "reviewed" });
  await w.addTask({ task_id: "vu", status: "provisionally_closed", country_code: "VU" });
  await decide("anzac", { rejection_kind: "civic_observance" }, 10);
  await decide("hall", { rejection_kind: "criteria_not_met", criteria_assessment: { c1: { finding: "met" }, c2: { finding: "not_met", reason: "not_worship_addressee" }, c3: { finding: "met" } } }, 11);
  await decide("home", { rejection_kind: "criteria_not_met", criteria_assessment: { c1: { finding: "met" }, c2: { finding: "met" }, c3: { finding: "not_met", reason: "single_household" } } }, 12, { privacy_flag: "restricted" });
  await decide("typo", { rejection_kind: "data_problem" }, 13);
  await decide("later", { rejection_kind: "criteria_not_met" }, 14);
  await w.db.insert("review_decisions", {
    review_decision_id: "later:review:99", task_id: "later", evidence_draft_id: "later:draft", reviewer_user_id: w.reviewer._id,
    decision_status: "accepted_for_export", decision_note: "Further evidence found.", created_at: 99, updated_at: 99,
  });
  await decide("vu", { rejection_kind: "civic_observance" }, 15);

  await assert.rejects(listRejectedCandidates._handler(w.as(w.ra), { countryCode: "NZ", cursor: null }));
  const result = await listRejectedCandidates._handler(w.as(curator), { countryCode: "NZ", cursor: null });
  assert.equal(result.is_done, true);
  assert.deepEqual(result.page.map((row) => [row.task_id, row.rejection_kind]), [
    ["anzac", "civic_observance"], ["hall", "criteria_not_met"], ["home", "criteria_not_met"],
  ]);
  const anzac = result.page[0];
  assert.equal(anzac.map_ref, "n10");
  assert.equal(typeof anzac.latitude, "number");
  assert.equal(result.page[1].criteria_assessment.c2.reason, "not_worship_addressee");
  const home = result.page[2];
  assert.equal(home.latitude, null);
  assert.equal(home.longitude, null);
});

test("pooling: a split frozen after its source's task was reopened still retires the source, by its site_id, status and successor alone", async () => {
  const { poolPlaceYearStates } = await import("./lib/placeExport.ts");
  const w = await scene();
  w.pi = await w.addUser("pi-subject", ["pi"]);
  await w.addTask(osmAt("task_n601", 601));
  await acceptTask(w, "task_n601", { decision: { identity_decision: "same_site" }, draft: PRESENT_2018_2023 });
  const first = await frozenFiles(w, ["task_n601"]);
  await w.addTask({ task_id: "task_succ", status: "in_progress", candidate_site_id: "candidate:task_succ" });
  await acceptTask(w, "task_succ", { decision: { identity_decision: "split", linked_site_ids: ["n601"] }, draft: PRESENT_2018_2023 });
  // the source's task is reopened, so its evidence is no longer cleared;
  // its place stays retired
  await reopenTask._handler(w.as(w.reviewer), { taskId: "task_n601", reason: "Reopening to check the source record." });
  const later = await frozenFiles(w, ["task_succ"]);
  const source = later.registry.find((row) => row.site_id === "n601");
  // the retirement is carried without any of the source's refs or tasks
  assert.deepEqual(source, { site_id: "n601", status: "retired", replaced_by: ["candidate:task_succ"], refs: [], minted_from_task_id: null, created_at: source?.created_at });
  assert.ok(!JSON.stringify(later.registry).includes("task_n601"));
  assert.ok(!JSON.stringify(later.placeLinks).includes("task_n601"));
  for (const order of [[first, later], [later, first]]) {
    const pooled = poolPlaceYearStates(order.map((files) => ({ frozen_at: files.manifest.frozen_at, place_year_states: files.placeYears, place_registry: files.registry })));
    assert.deepEqual([...new Set(pooled.map((row) => row.site_id))], ["candidate:task_succ"]);
  }
});

test("pooling: a lineage of more than 256 retired places is followed to its end, and a place reached twice is listed once", async () => {
  const w = await scene();
  w.pi = await w.addUser("pi-subject", ["pi"]);
  await w.addTask(osmAt("task_tip", 700));
  await acceptTask(w, "task_tip", { decision: { identity_decision: "same_site" }, draft: PRESENT_2018_2023 });
  // chain[i] was replaced by chain[i + 1], and the last by n700. each is a
  // minted pow: id ("pow:" and 26 base32 characters), whose form makes it
  // public, so its retirement is listed with no clearance read
  const base32 = "abcdefghijklmnopqrstuvwxyz234567";
  const minted = (index) => `pow:chain${base32[(index >> 5) & 31]}${base32[index & 31]}`.padEnd(30, "q");
  const chain = Array.from({ length: 300 }, (_, index) => minted(index));
  for (const [index, siteId] of chain.entries()) {
    await w.db.insert("places", {
      site_id: siteId, status: "retired", replaced_by: [chain[index + 1] ?? "n700"], minted_from_task_id: `task_gone_${index}`,
      minted_acceptance_id: `acceptance_gone_${index}`, replaces: index === 0 ? [] : [chain[index - 1]], created_at: 1,
    });
  }
  // the tip also names an earlier place directly, so one place is reached twice
  w.row("places", "site_id", "n700").replaces = [chain.at(-1), chain[10]];
  const files = await frozenFiles(w, ["task_tip"]);
  assert.equal(files.registry.length, chain.length + 1);
  assert.deepEqual(files.registry.filter((row) => row.status === "retired").map((row) => row.site_id), [...chain].sort());
  assert.deepEqual(files.registry.find((row) => row.site_id === chain[10]).replaced_by, [chain[11]]);
});

const poolOf = async (list) => {
  const { poolPlaceYearStates } = await import("./lib/placeExport.ts");
  return poolPlaceYearStates(list.map((files) => ({ frozen_at: files.manifest.frozen_at, place_year_states: files.placeYears, place_registry: files.registry })));
};
const countedSites = (rows) => [...new Set(rows.map((row) => row.site_id))];

test("pooling: a lineage of 257 splits accepted in the ordinary way freezes in one batch holding only its last successor, and retires every earlier place", async () => {
  const w = await scene();
  w.pi = await w.addUser("pi-subject", ["pi"]);
  await w.addTask(osmAt("chain0", 960));
  await acceptTask(w, "chain0", { decision: { identity_decision: "same_site" }, draft: PRESENT_2018_2023 });
  const root = await frozenFiles(w, ["chain0"]);
  let previous = "n960";
  let middle = null;
  for (let index = 1; index <= 257; index += 1) {
    const taskId = `chain${index}`;
    await w.addTask({ task_id: taskId, status: "in_progress", candidate_site_id: `candidate:${taskId}` });
    await acceptTask(w, taskId, { decision: { identity_decision: "split", linked_site_ids: [previous] }, draft: PRESENT_2018_2023 });
    previous = `candidate:${taskId}`;
    if (index === 100) middle = await frozenFiles(w, [taskId]);
  }
  const tip = await frozenFiles(w, ["chain257"]);
  const batch = w.rows.export_batches.at(-1);
  assert.ok(batch.estimated_index_ranges <= EXPORT_BATCH_READ_BUDGET.index_ranges, String(batch.estimated_index_ranges));
  assert.equal(tip.registry.length, 258);
  assert.deepEqual(tip.registry.filter((row) => row.status === "active").map((row) => row.site_id), ["candidate:chain257"]);
  assert.equal(tip.registry.find((row) => row.site_id === "n960").replaced_by[0], "candidate:chain1");
  assert.deepEqual(tip.registry.find((row) => row.site_id === "candidate:chain100").replaced_by, ["candidate:chain101"]);
  for (const order of [[root, middle, tip], [tip, middle, root], [middle, tip, root]]) {
    assert.deepEqual(countedSites(await poolOf(order)), ["candidate:chain257"]);
  }
});

test("pooling: a restricted split successor frozen alone still retires its public source, and its own identity stays withheld", async () => {
  const w = await scene();
  w.pi = await w.addUser("pi-subject", ["pi"]);
  await w.addTask(osmAt("task_src", 801));
  await acceptTask(w, "task_src", { decision: { identity_decision: "same_site" }, draft: PRESENT_2018_2023 });
  const first = await frozenFiles(w, ["task_src"]);
  assert.deepEqual(countedSites(first.placeYears), ["n801"]);
  await w.addTask({ task_id: "task_hidden_succ", status: "in_progress", candidate_site_id: "candidate:task_hidden_succ" });
  await acceptTask(w, "task_hidden_succ", { decision: { identity_decision: "split", linked_site_ids: ["n801"] }, draft: { ...PRESENT_2018_2023, privacy_flag: "restricted" } });
  const later = await frozenFiles(w, ["task_hidden_succ"]);
  // the source's retirement is carried; replaced_by is empty because its
  // only successor is withheld
  assert.deepEqual(later.registry.map((row) => [row.site_id, row.status, row.replaced_by, row.refs, row.minted_from_task_id]), [["n801", "retired", [], [], null]]);
  assert.deepEqual(later.placeYears, []);
  assert.ok(!JSON.stringify([later.registry, later.placeLinks, later.placeYears, later.useLinks]).includes("task_hidden_succ"));
  for (const order of [[first, later], [later, first]]) assert.deepEqual(countedSites(await poolOf(order)), []);
});

test("pooling: a candidate source once cleared is still retired beside a restricted successor after its own task is reopened", async () => {
  const w = await scene();
  w.pi = await w.addUser("pi-subject", ["pi"]);
  await w.addTask({ task_id: "task_cs", status: "in_progress", candidate_site_id: "candidate:task_cs" });
  await acceptTask(w, "task_cs", { decision: { identity_decision: "new_candidate" }, draft: PRESENT_2018_2023 });
  const first = await frozenFiles(w, ["task_cs"]);
  assert.deepEqual(countedSites(first.placeYears), ["candidate:task_cs"]);
  await w.addTask({ task_id: "task_rs", status: "in_progress", candidate_site_id: "candidate:task_rs" });
  await acceptTask(w, "task_rs", { decision: { identity_decision: "split", linked_site_ids: ["candidate:task_cs"] }, draft: { ...PRESENT_2018_2023, privacy_flag: "restricted" } });
  await reopenTask._handler(w.as(w.reviewer), { taskId: "task_cs", reason: "Reopening to check the source record." });
  const later = await frozenFiles(w, ["task_rs"]);
  assert.deepEqual(later.registry.map((row) => [row.site_id, row.status, row.replaced_by, row.refs, row.minted_from_task_id]), [["candidate:task_cs", "retired", [], [], null]]);
  assert.ok(!JSON.stringify([later.registry, later.placeLinks, later.placeYears]).includes("task_rs"));
  for (const order of [[first, later], [later, first]]) assert.deepEqual(countedSites(await poolOf(order)), []);
});

test("privacy: the candidate id of a source no task ever cleared is never published beside its clear successor", async () => {
  const w = await scene();
  w.pi = await w.addUser("pi-subject", ["pi"]);
  // a public root, split into a restricted candidate, split in turn into a
  // clear candidate
  await w.addTask(osmAt("task_root", 802));
  await acceptTask(w, "task_root", { decision: { identity_decision: "same_site" }, draft: PRESENT_2018_2023 });
  const rootFiles = await frozenFiles(w, ["task_root"]);
  await w.addTask({ task_id: "hidden_source", status: "in_progress", candidate_site_id: "candidate:hidden_source" });
  await acceptTask(w, "hidden_source", { decision: { identity_decision: "split", linked_site_ids: ["n802"] }, draft: { ...PRESENT_2018_2023, privacy_flag: "restricted" } });
  const hiddenFiles = await frozenFiles(w, ["hidden_source"]);
  assert.deepEqual(hiddenFiles.registry.map((row) => [row.site_id, row.status, row.replaced_by]), [["n802", "retired", []]]);
  await w.addTask({ task_id: "task_open", status: "in_progress", candidate_site_id: "candidate:task_open" });
  await acceptTask(w, "task_open", { decision: { identity_decision: "split", linked_site_ids: ["candidate:hidden_source"] }, draft: PRESENT_2018_2023 });
  const openFiles = await frozenFiles(w, ["task_open"]);
  // the restricted middle is withheld, so the root's successor is too
  assert.deepEqual(openFiles.registry.map((row) => [row.site_id, row.status, row.replaced_by]), [
    ["candidate:task_open", "active", []],
    ["n802", "retired", []],
  ]);
  for (const files of [hiddenFiles, openFiles]) {
    assert.ok(!JSON.stringify([files.registry, files.placeLinks, files.placeYears, files.useLinks]).includes("hidden_source"));
  }
  for (const order of [[rootFiles, hiddenFiles, openFiles], [openFiles, hiddenFiles, rootFiles]]) {
    assert.deepEqual(countedSites(await poolOf(order)), ["candidate:task_open"]);
  }
});


test("privacy: a link naming a restricted task outside the bundle exports the cleared place it resolves to, never that task's refs", async () => {
  const w = await scene();
  w.pi = await w.addUser("pi-subject", ["pi"]);
  await w.addTask(osmAt("task_origin", 400));
  await w.addTask(osmAt("task_sib", 401));
  await w.addTask({ task_id: "task_hidden", status: "in_progress", candidate_site_id: "candidate:task_hidden" });
  await acceptTask(w, "task_origin", { decision: { identity_decision: "same_site" }, draft: PRESENT_2018_2023 });
  await acceptTask(w, "task_sib", { decision: { identity_decision: "same_site" }, draft: PRESENT_2018_2023 });
  await acceptTask(w, "task_hidden", { decision: { identity_decision: "duplicate", linked_site_ids: ["n401"] }, draft: { ...PRESENT_2018_2023, privacy_flag: "restricted" } });
  const siteOf = Object.fromEntries(w.rows.place_refs.filter((row) => row.ref_kind === "task").map((row) => [row.ref, row.site_id]));
  assert.equal(siteOf.task_hidden, "n401");
  const decision = w.row("review_decisions", "task_id", "task_origin").review_decision_id;
  for (const [id, toRef] of [["pl_task", "task_hidden"], ["pl_candidate", "candidate:task_hidden"], ["pl_site", "n401"], ["pl_sib", "task_sib"]]) {
    await w.db.insert("place_links", { place_link_id: id, review_decision_id: decision, task_id: "task_origin", from_ref: "n400", to_ref: toRef, link_type: "by_location", created_at: 1 });
  }
  const files = await frozenFiles(w, ["task_origin", "task_sib"]);
  assert.deepEqual(files.placeLinks.map((row) => [row.place_link_id, row.to_ref, row.to_site_id]), [
    ["pl_candidate", "n401", "n401"],
    ["pl_sib", "task_sib", "n401"],
    ["pl_site", "n401", "n401"],
    ["pl_task", "n401", "n401"],
  ]);
  assert.ok(!JSON.stringify(files).includes("task_hidden"));
});

test("privacy: a place outside the bundle whose authority draft is withdrawn is not named, though its evidence pin still holds", async () => {
  const w = await scene();
  w.pi = await w.addUser("pi-subject", ["pi"]);
  await w.addTask(osmAt("task_from", 470));
  await w.addTask(osmAt("task_to", 471));
  await acceptTask(w, "task_from", { decision: { identity_decision: "same_site" }, draft: PRESENT_2018_2023 });
  await acceptTask(w, "task_to", { decision: { identity_decision: "same_site" }, draft: PRESENT_2018_2023 });
  const decision = w.row("review_decisions", "task_id", "task_from").review_decision_id;
  await w.db.insert("place_links", { place_link_id: "pl_to", review_decision_id: decision, task_id: "task_from", from_ref: "n470", to_ref: "n471", link_type: "by_location", created_at: 1 });
  const freezeFrom = async () => {
    const files = await frozenFiles(w, ["task_from"]);
    w.row("tasks", "task_id", "task_from").status = "pi_accepted";
    return files;
  };
  assert.deepEqual((await freezeFrom()).placeLinks.map((row) => row.to_site_id), ["n471"]);
  const draft = w.row("evidence_drafts", "evidence_draft_id", "task_to:draft");
  assert.equal(draft.draft_status, "accepted_for_export");
  for (const status of ["withdrawn", "superseded", "submitted", "rejected"]) {
    draft.draft_status = status;
    assert.ok(!JSON.stringify(await freezeFrom()).includes("n471"), status);
  }
  draft.draft_status = "accepted_for_export";
  assert.deepEqual((await freezeFrom()).placeLinks.map((row) => row.to_site_id), ["n471"]);
});

test("retrieval refuses a stored v2 batch missing a member its contract requires, even when its manifest and pins agree", async () => {
  const w = await freezableScene();
  const storage = fakeStorage();
  w.as(w.admin2);
  await freezeExportBatch._handler(actionCtx(w, storage), { exportBatchId: w.batch.export_batch_id });
  const row = w.row("export_batches", "export_batch_id", w.batch.export_batch_id);
  const original = row.frozen_files.map((entry) => ({ ...entry }));
  const manifestEntry = row.frozen_files.find((entry) => entry.filename === "export_manifest.json");
  const plain = gunzipBundleFile(new Uint8Array(await (await storage.get(manifestEntry.storage_id)).arrayBuffer()));
  const { manifest_hash: _hash, ...manifest } = JSON.parse(new TextDecoder().decode(plain));
  // a manifest rewritten without place_registry.jsonl, stored and pinned as
  // the batch's own, beside a storage list that also lacks it
  const store = async (body) => {
    const bytes = utf8Bytes(JSON.stringify({ ...body, manifest_hash: objectHash(body) }));
    const storageId = await storage.store(new Blob([bytes]));
    row.manifest_hash = objectHash(body);
    return { filename: "export_manifest.json", content_type: manifestEntry.content_type, storage_id: storageId, sha256: await sha256Hex(bytes), byte_length: bytes.length };
  };
  const without = { ...manifest, files: manifest.files.filter((file) => file.filename !== "place_registry.jsonl") };
  const replaced = await store(without);
  row.frozen_files = original.filter((entry) => entry.filename !== "place_registry.jsonl").map((entry) => (entry.filename === "export_manifest.json" ? replaced : entry));
  await assert.rejects(getExportBundle._handler(actionCtx(w, storage), { exportBatchId: w.batch.export_batch_id }), /pow-export-bundle\.v2 requires place_registry\.jsonl/);
  // a member stored twice is refused too
  const doubled = await store(manifest);
  row.frozen_files = [...original.map((entry) => (entry.filename === "export_manifest.json" ? doubled : entry)), original.find((entry) => entry.filename === "tasks.jsonl")];
  await assert.rejects(getExportBundle._handler(actionCtx(w, storage), { exportBatchId: w.batch.export_batch_id }), /tasks\.jsonl is stored 2 times; pow-export-bundle\.v2 holds it once/);
  // the complete batch is served and verified
  row.frozen_files = original.map((entry) => (entry.filename === "export_manifest.json" ? doubled : entry));
  const served = await getExportBundle._handler(actionCtx(w, storage), { exportBatchId: w.batch.export_batch_id });
  assert.equal(served.disposition.verified, true);
});

// a full export (open_case_scope "full") carries open_cases.jsonl, built from
// the stored cases with their withholding fields and applied requests; an
// analysis export neither declares nor serves it
test("a full export freezes open_cases.jsonl from the stored cases; an analysis export carries no open cases", async () => {
  const OPEN_CASE_SCREEN_VERSION = (await import("./lib/openCaseContract.ts")).OPEN_CASE_SCREEN_VERSION;
  const seedCases = async (w) => {
    for (const t of ["open_cases", "open_case_requests", "place_changes"]) w.rows[t] ??= [];
    const base = { origin: "lead", area_label: "Synthetic Bay", tradition: "christian", country_code: "NZ", location: { lat: -41.2345678, lon: 174.7654321 }, location_precision: "area", radius_m: 4000, venue_type: "worship_building", source_withholds: false, sensitivity_queue: "none", worship_prohibited: false, reasons: ["not_yet_checked"], credit: { kind: "source", key: "synthetic" }, screen: { version: OPEN_CASE_SCREEN_VERSION, outcome: "public", codes: [], at: 0 }, state: "open", created_at: Date.UTC(2026, 11, 8) };
    await w.db.insert("open_cases", { ...base, case_serial: 1, name: "Synthetic Chapel Alder", source_ref: "synthetic:1" });
    await w.db.insert("open_cases", { ...base, case_serial: 2, name: "Synthetic Chapel Birch", source_ref: "synthetic:2" });
    await w.db.insert("open_cases", { ...base, case_serial: 3, name: "Synthetic Chapel Cedar", source_ref: "synthetic:3", source_withholds: true });
    await w.db.insert("open_cases", { ...base, case_serial: 4, name: "Synthetic Chapel Daphne", source_ref: "synthetic:4", state: "held" });
    await w.db.insert("open_case_requests", { kind: "mask", case_serial: 2, state: "applied", created_at: 0 });
  };
  const full = await scene({ country: "NZ" });
  await seedCases(full);
  const pi = await full.addUser("pi-subject", ["pi"]);
  const admin2 = await full.addUser("admin-subject-2", ["admin"]);
  await reviewAndAccept(full, { pi });
  const batch = await createExportBatch._handler(full.as(admin2), { countryCode: "NZ", taskIds: ["task_1"], openCaseScope: "full" });
  const storage = fakeStorage();
  const frozen = await freezeExportBatch._handler(actionCtx(full, storage), { exportBatchId: batch.export_batch_id });
  assert.equal(frozen.status, "frozen");
  const bundle = await getExportBundle._handler(actionCtx(full, storage), { exportBatchId: batch.export_batch_id });
  assert.equal(bundle.disposition.verified, true);
  assert.equal(bundle.export_manifest.open_case_scope, "full");
  assert.ok(bundle.export_manifest.files.some((f) => f.filename === "open_cases.jsonl"));
  const rows = bundle.files.open_cases_jsonl.trim().split("\n").map((l) => JSON.parse(l));
  assert.deepEqual(rows.map((r) => r.case_id), ["oc-1", "oc-2"], "a withheld or held case is exported");
  assert.equal(rows[0].state, "open_case");
  assert.equal(rows[0].source_withholds, false);
  assert.equal(rows[1].name, null, "the masked case is named");
  assert.deepEqual(rows[1].community_requests, ["mask"]);
  assert.deepEqual(rows[0].credit, { kind: "source", key: "synthetic", label: "a synthetic test source" });
  assert.equal(bundle.disposition.open_cases_withheld, undefined);
  // a mask applied before the freeze is reflected, so the bundle is served whole;
  // a request applied after it is not: a frozen download no longer serves the
  // open cases, and the bundle is not for processing until exported again
  await full.db.insert("open_case_requests", { kind: "remove", case_serial: 1, state: "applied", created_at: 1 });
  const after = await getExportBundle._handler(actionCtx(full, storage), { exportBatchId: batch.export_batch_id });
  assert.equal("open_cases_jsonl" in after.files, false, "a removed case is not served from the frozen bundle");
  assert.equal(after.disposition.processing_allowed, false);
  assert.match(after.disposition.open_cases_withheld, /covers 1 of its open cases/);
  // a mask applied after the freeze on a case frozen with its name: withheld too
  const { frozenOpenCasesCovered, parseOpenCaseRows } = await import("./exports.ts");
  const frozenRows = parseOpenCaseRows(bundle.files.open_cases_jsonl);
  assert.equal(frozenOpenCasesCovered(frozenRows, [{ case_serial: 1, kinds: ["mask"] }]), 1);
  assert.equal(frozenOpenCasesCovered(frozenRows, [{ case_serial: 2, kinds: ["mask"] }]), 0, "a mask the row already reflects");
  assert.equal(frozenOpenCasesCovered(frozenRows, [{ case_serial: 2, kinds: ["jitter", "mask"] }]), 1);
  assert.equal(frozenOpenCasesCovered(parseOpenCaseRows("not json\n"), []), 1, "an unreadable row fails closed");

  const analysis = await scene({ country: "NZ" });
  await seedCases(analysis);
  const pi2 = await analysis.addUser("pi-subject", ["pi"]);
  const admin3 = await analysis.addUser("admin-subject-2", ["admin"]);
  await reviewAndAccept(analysis, { pi: pi2 });
  const plain = await createExportBatch._handler(analysis.as(admin3), { countryCode: "NZ", taskIds: ["task_1"] });
  const storage2 = fakeStorage();
  await freezeExportBatch._handler(actionCtx(analysis, storage2), { exportBatchId: plain.export_batch_id });
  const served = await getExportBundle._handler(actionCtx(analysis, storage2), { exportBatchId: plain.export_batch_id });
  assert.equal(served.export_manifest.open_case_scope, undefined);
  assert.equal(served.export_manifest.files.some((f) => f.filename === "open_cases.jsonl"), false);
  assert.equal("open_cases_jsonl" in served.files, false);
});
