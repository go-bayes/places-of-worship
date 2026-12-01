// Builds or checks a frozen pow-export-bundle.v2 for a legacy accepted task:
// one accepted review decision and no PI acceptance row, as a task accepted
// before the acceptance layer carries. The registry is emptied, as before
// it existed, the registry backfill is run, and the task is frozen through
// the real createExportBatch, freezeExportBatch and getExportBundle
// handlers, so the files are exactly what a backfill-and-freeze serves.
// The exporter then takes the task's newest accepted decision as its export
// authority; `pow export verify` must apply the same fallback, and the
// crate's tests verify this directory.
//
//   node crates/pow-cli/tests/fixtures/legacy_authority_bundle.mjs --write
//   node crates/pow-cli/tests/fixtures/legacy_authority_bundle.mjs --check
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { world, draftContent, fakeStorage, actionCtx } from "../../../../convex/testing/exportWorld.node-test.mjs";

const { submitEvidenceDraft } = await import("../../../../convex/evidence.ts");
const { submitOccupancies } = await import("../../../../convex/occupancies.ts");
const { recordReviewDecision, getReviewSnapshot } = await import("../../../../convex/reviews.ts");
const { backfillRegistry } = await import("../../../../convex/places.ts");
const { createExportBatch, freezeExportBatch, getExportBundle } = await import("../../../../convex/exports.ts");

const here = path.dirname(fileURLToPath(import.meta.url));
const fixtureDir = path.join(here, "pow-export-bundle.v2-legacy-authority");

// an invented occupancy segment; no real place or person
const occupancySegment = {
  contract_version: "occupancy_v1",
  segment_index: 0,
  start_mode: "known",
  start_date: "1985",
  start_basis: "founding_stated",
  end_mode: "known",
  end_date: "2020-12",
  end_basis: "closure_stated",
  end_reason: "closed",
  location_relation: "same_as_task_point",
  confidence: "high",
  confidence_basis: "The dated directory entry was read directly.",
  source_basis: "named_public_source",
  source_title: "Diocesan directory 2016",
  source_reference: "https://example.org/directory/2016",
  source_account: "The directory records worship use through 2020.",
  privacy_flag: "clear",
};

async function buildBundleFiles() {
  const w = world();
  const ra = await w.addUser("ra-subject", ["ra"]);
  const reviewer = await w.addUser("reviewer-subject", ["reviewer"]);
  const admin = await w.addUser("admin-subject", ["admin"]);

  await w.addTask({
    task_id: "legacy",
    country_code: "VU",
    status: "in_progress",
    target_years: [1989, 1999, 2009, 2020],
    // an invented map ref, so the backfill keeps it as the site_id
    matched_current_site_id: "osm:node/9000000002",
    osm_object_type: "node",
    matched_osm_id: "9000000002",
  });
  await w.addDraft({
    evidence_draft_id: "legacy:draft_a",
    task_id: "legacy",
    created_by: ra._id,
    ...draftContent({ source_date_or_capture_date: "2021-06" }),
  });
  await submitEvidenceDraft._handler(w.as(ra), { evidenceDraftId: "legacy:draft_a" });
  await submitOccupancies._handler(w.as(ra), {
    clientSubmissionId: "11111111-1111-4111-8111-000000000002",
    taskId: "legacy",
    parentEvidenceDraftId: "legacy:draft_a",
    segments: [occupancySegment],
  });
  const snapshot = await getReviewSnapshot._handler(w.as(reviewer), {
    taskId: "legacy",
    evidenceDraftId: "legacy:draft_a",
  });
  await recordReviewDecision._handler(w.as(reviewer), {
    taskId: "legacy",
    decision: {
      evidence_draft_id: "legacy:draft_a",
      decision_status: "accepted_for_export",
      decision_note: "Checked the directory entry for the legacy fixture bundle.",
    },
    snapshotHash: snapshot.snapshot_hash,
  });

  // accepted before the acceptance layer and the registry: the task is
  // pi_accepted with no acceptance row, and no place is registered
  const task = w.row("tasks", "task_id", "legacy");
  await w.db.patch(task._id, { status: "pi_accepted" });
  if (w.rows.task_acceptances.length !== 0) throw new Error("the legacy task must carry no acceptance row");
  w.rows.places.length = 0;
  w.rows.place_refs.length = 0;
  await backfillRegistry._handler(w.ctx, { dryRun: false, cursor: null });

  const batch = await createExportBatch._handler(w.as(admin), { countryCode: "VU", taskIds: ["legacy"] });
  const storage = fakeStorage();
  const frozen = await freezeExportBatch._handler(actionCtx(w, storage), { exportBatchId: batch.export_batch_id });
  const bundle = await getExportBundle._handler(actionCtx(w, storage), { exportBatchId: batch.export_batch_id });
  if (frozen.status !== "frozen" || bundle.disposition.stored_bytes !== true || bundle.disposition.verified !== true) {
    throw new Error("the legacy batch did not freeze and verify as expected; refusing to write a bundle");
  }
  return bundle.files;
}

// getExportBundle's flat keys and the filenames they are served under: a
// key ending _jsonl, _json or _csv names the file with that extension
function filenameOf(key) {
  const match = /^(.*)_(jsonl|json|csv)$/.exec(key);
  if (match === null) throw new Error(`unexpected bundle file key ${key}`);
  return `${match[1]}.${match[2]}`;
}

const files = await buildBundleFiles();
const rendered = new Map(Object.entries(files).map(([key, text]) => {
  if (typeof text !== "string") throw new Error(`getExportBundle did not return a files.${key} string.`);
  return [filenameOf(key), text];
}));

if (process.argv.includes("--write")) {
  fs.mkdirSync(fixtureDir, { recursive: true });
  for (const existing of fs.readdirSync(fixtureDir)) {
    if (!rendered.has(existing)) fs.rmSync(path.join(fixtureDir, existing));
  }
  for (const [filename, text] of rendered) fs.writeFileSync(path.join(fixtureDir, filename), text);
  console.log(`wrote ${rendered.size} files to ${path.relative(process.cwd(), fixtureDir)}`);
} else {
  const problems = [];
  for (const [filename, text] of rendered) {
    const filePath = path.join(fixtureDir, filename);
    if (!fs.existsSync(filePath)) problems.push(`${filename} is missing`);
    else if (fs.readFileSync(filePath, "utf8") !== text) problems.push(`${filename} is stale`);
  }
  const extra = fs.existsSync(fixtureDir) ? fs.readdirSync(fixtureDir).filter((name) => !rendered.has(name)) : [];
  for (const name of extra) problems.push(`${name} is present but no longer part of the bundle`);
  if (problems.length > 0) {
    console.error(`legacy fixture bundle is stale; run with --write (${problems.join(", ")})`);
    process.exit(1);
  }
  console.log("legacy fixture bundle is current");
}
