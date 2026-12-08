import { v, type Infer } from "convex/values";
import { action, internalAction, internalMutation, internalQuery, mutation, query } from "./_generated/server";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { exportFormat, exportBatchStatus } from "./model";
import { chooseActorRole, requireUser } from "./lib/auth";
import {
  BUNDLE_CODEC,
  codecId,
  gzipBundleFile,
  sha256Hex,
  storedObjectKey,
  utf8Bytes,
  verifyStoredFile,
  type CodecRecord,
} from "./lib/bundleCodec";
import {
  addReadCounts,
  exceededDimension,
  meteredCtx,
  newMeter,
  ReadBudgetExceeded,
  type Meter,
  type ReadCounts,
} from "./lib/readMeter";
import { appendTaskEvent } from "./lib/taskEvents";
import { ACCEPTANCE_NOTE_MIN, exportRefusalForTask } from "./lib/acceptance";
import { assertMaxString, TASK_REASON_MAX } from "./lib/limits";
import { objectHash, withoutUndefined } from "./lib/canonicalJson";
import { sha256 } from "./lib/sha256";
import { assertDecisionSnapshotConsistent } from "./reviews";
import { authorityDraftIdsByTask, exportAuthorityDecision, wideRowFromRecord, wideTargetYearStatuses } from "./lib/exportEligibility";
import {
  buildPlaceFiles,
  siteIdPublicByForm,
  taskIsPrivate,
  REJECTED_CANDIDATE_KINDS,
  rejectedCandidateRow,
  wideRowTaskIds,
  wideV2Columns,
  type RejectedCandidateRow,
  type TaskExportInput,
  type TaskPlace,
} from "./lib/placeExport";
import { placeBySiteId, placeForTask, placeNamedBySiteId, placesForRef, splitSourcePlace } from "./lib/placeRegistry";
import { mapRefOf, registryRefsOf } from "./lib/placeRefs";
import { assertOneRowPerPlace, assertPlaceYearGrid } from "./lib/portalContracts";
import { DEFINITION_STAMP } from "./lib/rulingRegister.generated.ts";
import { OCCUPANCY_DERIVATION_VERSION } from "./lib/occupancies";
import { targetYearsOrEmpty } from "./lib/countryYears";
import { locationOutcomeColumns } from "./lib/locationOutcome";
import { exportedWideEvidenceFields, readGeneratedWideRow, wideEvidenceFields, wideEvidenceRowValues } from "./lib/wideEvidenceFields";
import { exportBatchDoc, exportRunDoc, userDoc } from "./lib/validators";
import { openCaseExportRows, requestsFor, type CommunityRequest, type OpenCaseRecord } from "./lib/openCaseScreen";

// frozen exports (docs/development/frozen-exports.md, D20 step two): freezing
// captures the complete bundle contract `pow-export-bundle.v1` (every file's
// exact utf-8 bytes, hashed, plus a manifest whose own manifest_hash covers
// every other member) and stores it durably before the batch is marked
// frozen. retrieval of a frozen batch reads and verifies those stored bytes
// and never rebuilds from the current, mutable rows; a draft batch, and a
// batch frozen before this change (no stored bytes), are served as a live
// preview instead, clearly marked as such in `disposition`.

async function taskByTaskId(ctx: any, taskId: string): Promise<Doc<"tasks"> | null> {
  return await ctx.db
    .query("tasks")
    .withIndex("by_task_id", (q: any) => q.eq("task_id", taskId))
    .unique();
}

async function batchByExportBatchId(ctx: any, exportBatchId: string): Promise<Doc<"export_batches"> | null> {
  return await ctx.db
    .query("export_batches")
    .withIndex("by_export_batch_id", (q: any) => q.eq("export_batch_id", exportBatchId))
    .unique();
}

async function decisionsForTask(ctx: any, taskId: string): Promise<Doc<"review_decisions">[]> {
  return await ctx.db
    .query("review_decisions")
    .withIndex("by_task", (q: any) => q.eq("task_id", taskId))
    .collect();
}

function jsonl(rows: unknown[]): string {
  return rows.map((row) => JSON.stringify(row)).join("\n") + (rows.length > 0 ? "\n" : "");
}

function csvCell(value: unknown): string {
  const text = value === null || value === undefined ? "" : String(value);
  if (!/[",\n\r]/.test(text)) {
    return text;
  }
  return `"${text.replaceAll('"', '""')}"`;
}

function csvLine(values: unknown[]): string {
  return values.map(csvCell).join(",");
}

// utf-8 byte length, as the manifest and pow object verify contract require;
// never the ecmascript string length, which counts utf-16 code units
function utf8Length(text: string): number {
  return new TextEncoder().encode(text).length;
}

function sortedUnique(values: readonly string[]): string[] {
  return [...new Set(values)].sort();
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

// the target-year columns of an accepted draft's row reflect the draft's
// current statuses and bases (reviewer confirmation happens after the row
// was generated) and the confirmed or overridden derived location for the
// year (occupancy lane); unconfirmed derived rows never reach the csv
function overlayTargetYears(
  row: Record<string, unknown>,
  draft: Doc<"evidence_drafts">,
  targetYears: readonly number[],
  draftLocations: Doc<"derived_year_locations">[],
): Record<string, unknown> {
  // every accepted place: a year with no status on the draft is written not_assessed
  const statuses = wideTargetYearStatuses(draft.target_year_statuses as Record<string, unknown> | undefined, targetYears);
  const bases = (draft.target_year_basis ?? {}) as Record<string, string>;
  // pr-f: the confirmed or overridden denomination per year, never a proposal
  const denominations = (draft.target_year_denominations ?? {}) as Record<string, string>;
  const denominationBases = (draft.target_year_denomination_basis ?? {}) as Record<string, string>;
  // r-f1': the confirmed level of use beside a present year
  const useLevels = (draft.target_year_use_levels ?? {}) as Record<string, string>;
  const out = { ...row };
  for (const year of targetYears) {
    const key = String(year);
    const status = statuses[key];
    out[`target_year_${year}_status`] = status;
    if (status !== "not_assessed") {
      out[`target_year_${year}_basis`] = bases[key] ?? "source_observation";
    }
    if (useLevels[key] !== undefined) out[`target_year_${year}_use_level`] = useLevels[key];
    if (denominations[key] !== undefined) {
      out[`target_year_${year}_denomination`] = denominations[key];
      out[`target_year_${year}_denomination_basis`] = denominationBases[key] ?? "reviewer_confirmed_derivation";
    }
    const settled = draftLocations.find(
      (l) => l.target_year === year && (l.review_state === "reviewer_confirmed" || l.review_state === "reviewer_overridden"),
    );
    if (settled !== undefined) {
      out[`target_year_${year}_latitude`] = settled.override_latitude ?? settled.latitude;
      out[`target_year_${year}_longitude`] = settled.override_longitude ?? settled.longitude;
      const radius = settled.override_uncertainty_radius_m ?? settled.uncertainty_radius_m;
      out[`target_year_${year}_uncertainty_radius_m`] = radius ?? "";
      out[`target_year_${year}_location_basis`] = settled.location_basis;
    }
  }
  return out;
}

// the latest accepting decision for a draft: its location ruling is the
// one the export reports
function acceptingDecisionForDraft(
  reviewDecisions: Doc<"review_decisions">[],
  draftId: string,
): Doc<"review_decisions"> | undefined {
  return reviewDecisions
    .filter((decision) => decision.evidence_draft_id === draftId && decision.decision_status === "accepted_for_export")
    .sort((a, b) => b.created_at - a.created_at)[0];
}

function siteEvidenceWideCsv(
  countryCode: string,
  evidenceDrafts: Doc<"evidence_drafts">[],
  reviewDecisions: Doc<"review_decisions">[],
  derivedLocations: Doc<"derived_year_locations">[] = [],
  tasks: Doc<"tasks">[] = [],
  taskAcceptances: Doc<"task_acceptances">[] = [],
  // pow-export-bundle.v2: the tasks that form a row (one per site_id) and
  // the v2 columns of each
  v2?: { rowTaskIds: ReadonlySet<string>; columns: ReadonlyMap<string, Record<string, unknown>> },
): { csv: string; rowCount: number; fieldCount: number; fieldMismatchCount: number } {
  // no forks (definition 0.1.7): one row per task, from the draft its current export
  // authority names; a draft an earlier, superseded acceptance named stays
  // in evidence_drafts.jsonl and review_decisions.jsonl only
  const authorityDraftIds = authorityDraftIdsByTask(reviewDecisions, taskAcceptances);
  const tasksByTaskId = new Map(tasks.map((task) => [task.task_id, task]));
  // the header is the shared column list for the country's waves (pr-b0);
  // every row is placed by column name, so a draft saved under an earlier
  // or divergent field list loses nothing and shifts nothing
  const targetYears = targetYearsOrEmpty(countryCode);
  const fields = wideEvidenceFields(targetYears);
  // the columns written: the deprecated probability columns stay while
  // DECISION_DEFAULTS.keep_probability_column holds
  const headerFields = exportedWideEvidenceFields(targetYears);
  const rows: Record<string, unknown>[] = [];
  let fieldMismatchCount = 0;

  for (const draft of evidenceDrafts) {
    if (authorityDraftIds.get(draft.task_id) !== draft.evidence_draft_id) {
      continue;
    }
    if (v2 !== undefined && !v2.rowTaskIds.has(draft.task_id)) {
      continue;
    }
    // every accepted place: the authority draft always forms a row. a draft with no
    // generated row (a rapid nomination), or an unreadable one, is given
    // the columns its task and its own fields record
    let generated;
    try {
      generated = readGeneratedWideRow(draft.generated_wide_row);
    } catch {
      generated = undefined;
    }
    if (generated !== undefined) {
      const sameFields = generated.fields.length === fields.length
        && generated.fields.every((field, index) => field === fields[index]);
      if (!sameFields) {
        fieldMismatchCount += 1;
      }
    }
    const baseRow = generated?.row ?? wideRowFromRecord(tasksByTaskId.get(draft.task_id), draft);
    // the reviewer's ruling on a moved pin rides beside the row's own point
    const ruling = acceptingDecisionForDraft(reviewDecisions, draft.evidence_draft_id);
    rows.push({
      ...overlayTargetYears(
        baseRow,
        draft,
        targetYears,
        derivedLocations.filter((l) => l.parent_evidence_draft_id === draft.evidence_draft_id),
      ),
      ...locationOutcomeColumns(tasksByTaskId.get(draft.task_id), ruling?.location_outcome),
      ...(v2?.columns.get(draft.task_id) ?? {}),
    });
  }
  // the counting unit: never two wide rows for one place
  assertOneRowPerPlace(rows.filter((row) => typeof row.site_id === "string" && row.site_id !== "") as { site_id: string }[]);

  if (rows.length === 0) {
    return { csv: "", rowCount: 0, fieldCount: 0, fieldMismatchCount };
  }

  const lines = [csvLine(headerFields)];
  for (const row of rows) {
    lines.push(csvLine(wideEvidenceRowValues(row, headerFields)));
  }
  return {
    csv: `${lines.join("\n")}\n`,
    rowCount: rows.length,
    fieldCount: headerFields.length,
    fieldMismatchCount,
  };
}

// pow-export-bundle.v1 (docs/development/frozen-exports.md section 2): the
// filenames the bundle always carries (export_manifest.json plus the
// content files), their content types, and the flat key each is returned
// under from getExportBundle's `files` object.
// the contract every new bundle is written under (frozen-exports.md);
// pow-cli and the materialiser read v1 and v2
export const BUNDLE_CONTRACT = "pow-export-bundle.v2";

const FILE_CONTENT_TYPES: Record<string, string> = {
  "tasks.jsonl": "application/x-ndjson",
  "task_events.jsonl": "application/x-ndjson",
  "evidence_drafts.jsonl": "application/x-ndjson",
  "historical_claims.jsonl": "application/x-ndjson",
  "review_decisions.jsonl": "application/x-ndjson",
  "site_occupancies.jsonl": "application/x-ndjson",
  "derived_target_year_states.jsonl": "application/x-ndjson",
  "derived_year_locations.jsonl": "application/x-ndjson",
  "derived_target_year_functions.jsonl": "application/x-ndjson",
  "derived_state_events.jsonl": "application/x-ndjson",
  "site_evidence_wide.csv": "text/csv",
  "evidence_versions.jsonl": "application/x-ndjson",
  "evidence_head_changes.jsonl": "application/x-ndjson",
  "task_acceptances.jsonl": "application/x-ndjson",
  "review_snapshots.jsonl": "application/x-ndjson",
  // pow-export-bundle.v2 (definition 0.1.7)
  "place_year_states.jsonl": "application/x-ndjson",
  "community_use_links.jsonl": "application/x-ndjson",
  "place_links.jsonl": "application/x-ndjson",
  "place_registry.jsonl": "application/x-ndjson",
  // a full export's open cases (open_case_scope "full"; docs/development/open-cases.md)
  "open_cases.jsonl": "application/x-ndjson",
};

const V2_PLACE_FILENAMES: ReadonlySet<string> = new Set(["place_year_states.jsonl", "community_use_links.jsonl", "place_links.jsonl", "place_registry.jsonl"]);

// the open cases of a full export only (open_case_scope "full"); an analysis
// bundle neither declares nor serves the member
const OPEN_CASES_FILENAME = "open_cases.jsonl";
const FILE_KEYS: Record<string, string> = {
  "export_manifest.json": "export_manifest_json",
  "tasks.jsonl": "tasks_jsonl",
  "task_events.jsonl": "task_events_jsonl",
  "evidence_drafts.jsonl": "evidence_drafts_jsonl",
  "historical_claims.jsonl": "historical_claims_jsonl",
  "review_decisions.jsonl": "review_decisions_jsonl",
  "site_occupancies.jsonl": "site_occupancies_jsonl",
  "derived_target_year_states.jsonl": "derived_target_year_states_jsonl",
  "derived_year_locations.jsonl": "derived_year_locations_jsonl",
  "derived_target_year_functions.jsonl": "derived_target_year_functions_jsonl",
  "derived_state_events.jsonl": "derived_state_events_jsonl",
  "site_evidence_wide.csv": "site_evidence_wide_csv",
  "evidence_versions.jsonl": "evidence_versions_jsonl",
  "evidence_head_changes.jsonl": "evidence_head_changes_jsonl",
  "task_acceptances.jsonl": "task_acceptances_jsonl",
  "place_year_states.jsonl": "place_year_states_jsonl",
  "community_use_links.jsonl": "community_use_links_jsonl",
  "place_links.jsonl": "place_links_jsonl",
  "place_registry.jsonl": "place_registry_jsonl",
  "review_snapshots.jsonl": "review_snapshots_jsonl",
  "open_cases.jsonl": "open_cases_jsonl",
};

// batch budgets (lean-storage brief section 3.1, rulings 1 and 2, jb
// 2026-09-24; pr l1 replaces the interim 100-task automatic-selection cap
// and the capture-time byte refusal of pr #112). A batch must fit one
// prepareFreeze and one completeFreeze transaction, which Convex bounds at
// 16 MiB read, 32,000 documents scanned, 4,096 index ranges read, and a
// 16 MiB function result. The byte budget holds the plain bundle (every
// file prepareFreeze returns in its one result) at 37.5% of the result cap;
// the read budget holds the reads the freeze recheck and bundle build make,
// as measured at composition (convex/lib/readMeter.ts), at a fraction of
// each transaction cap. Both are starting values: the figures measured on a
// real backend are recorded in docs/development/frozen-exports.md.
const MIB = 1024 * 1024;
export const EXPORT_BATCH_BYTE_BUDGET = 6 * MIB;
export const EXPORT_BATCH_READ_BUDGET: ReadCounts = { bytes: 10 * MIB, documents: 16_000, index_ranges: 2_048 };
// a guard on the batch document itself (1 MiB cap): its id lists are held
// twice, on the batch and in pending_freeze.manifest, beside the manifest's
// version and snapshot hashes and the stored-object trail; the row budget
// keeps the estimate of all of it at a quarter of the cap
export const EXPORT_BATCH_MAX_TASKS = 500;
export const EXPORT_BATCH_ROW_BYTE_BUDGET = 256 * 1024;
// the batch row's fixed part: its scalar members, the manifest's file list,
// and a full stored-object trail (sixteen entries); an allowance
const BATCH_ROW_BASE_BYTES = 24 * 1024;
// how far a composed batch's bundle may grow between composition and
// capture before prepareFreeze refuses it by name (rows added to its tasks
// since, such as notes)
export const EXPORT_BATCH_CAPTURE_TOLERANCE = 1 * 1024 * 1024;
// the ceiling on everything one of this module's transactions reads through
// the meter (candidate pages, measurements, the freeze recheck and build),
// with headroom under Convex's 16 MiB, 32,000 documents, and 4,096 ranges
// for the unmetered rows around them; a read that would pass it stops within
// one document
export const TRANSACTION_READ_CEILING: ReadCounts = { bytes: 14 * MIB, documents: 28_000, index_ranges: 3_600 };
// the manifest's fixed members and its fifteen file entries, pretty-printed;
// an allowance, above the committed fixture's 3.3 KB manifest
const MANIFEST_BASE_BYTES = 8 * 1024;
// reads a batch makes beyond its tasks' own (the batch row, the members, the
// predecessor): an allowance
const BATCH_BASE_READS: ReadCounts = { bytes: 256 * 1024, documents: 16, index_ranges: 16 };
// what a task adds to a freeze beyond the reads measured for it: its run
// member row (read by prepareFreeze) and its task row (read again by
// completeFreeze to move it to exported); an allowance
const PER_TASK_FREEZE_READS: ReadCounts = { bytes: 2 * 1024, documents: 2, index_ranges: 1 };
// one composition step's own reads: a fraction of the transaction caps low
// enough that the step's last task, measured up to EXPORT_BATCH_READ_BUDGET
// before it is refused, still fits one transaction
export const COMPOSE_STEP_READ_BUDGET: ReadCounts = { bytes: 3 * MIB, documents: 6_000, index_ranges: 1_024 };
// one candidate page: bounded by count and by bytes, so individually large
// task rows cannot make the page itself the read that breaks the step
const COMPOSE_CANDIDATE_PAGE = 64;
const COMPOSE_CANDIDATE_PAGE_BYTES = 1 * MIB;
// drafts archived per step when a composition replaces an earlier run: at
// most 20 batch rows of up to the 256 KiB row budget, 5 MiB, per step
const ARCHIVE_STEP_DRAFTS = 20;
// a cutting step stops at the first batch boundary past this many members
// or past CUT_STEP_READ_BUDGET, and its member stream stops within one row
// of CUT_STEP_READ_CEILING
const CUT_STEP_MEMBERS = 1_000;
export const CUT_STEP_READ_BUDGET: ReadCounts = { bytes: 3 * MIB, documents: 6_000, index_ranges: 1_000 };
const CUT_STEP_READ_CEILING: ReadCounts = { bytes: 6 * MIB, documents: 12_000, index_ranges: 1_800 };
// a run's lease: longer than an action may run, so a live holder never
// loses it; renewed between the phases of each batch freeze
export const EXPORT_RUN_LEASE_MS = 15 * 60 * 1000;
// between one settled freeze and the scheduled invocation that claims the
// next batch, the run holds a short hand-off lease that only a chain
// invocation may take, so no second chain can start in the gap; if the
// scheduled invocation never runs, it lapses and a curator can resume
export const EXPORT_RUN_HANDOFF_MS = 2 * 60 * 1000;
const RUN_HANDOFF_HOLDER = "chain-handoff";
const EXPORT_RUN_REFUSALS_KEPT = 20;

type BuiltFile = { text: string; content_type: string; sha256: string; byte_length: number };

function flattenFiles(filesByFilename: Record<string, BuiltFile>): Record<string, string> {
  const flat: Record<string, string> = {};
  for (const [filename, key] of Object.entries(FILE_KEYS)) {
    if (filename === OPEN_CASES_FILENAME && filesByFilename[filename] === undefined) continue;
    flat[key] = filesByFilename[filename]?.text ?? "";
  }
  return flat;
}

// every row the bundle carries for a batch, gathered in the sorted,
// de-duplicated task/decision/acceptance id order the manifest itself uses;
// the per-task reads are the same indexed queries the pre-freeze bundle used,
// extended with the three new per-task tables and the snapshot rows the
// included decisions name
async function collectBundleRows(
  ctx: any,
  batch: Pick<Doc<"export_batches">, "included_task_ids" | "included_review_decision_ids" | "included_acceptance_ids">,
) {
  const taskIds = sortedUnique(batch.included_task_ids);
  const reviewDecisionIds = sortedUnique(batch.included_review_decision_ids);
  const acceptanceIds = sortedUnique(batch.included_acceptance_ids ?? []);

  const tasks: Doc<"tasks">[] = [];
  const taskEvents: Doc<"task_events">[] = [];
  const evidenceDrafts: Doc<"evidence_drafts">[] = [];
  const historicalClaims: Doc<"historical_claims">[] = [];
  const occupancies: Doc<"site_occupancies">[] = [];
  const derivedStates: Doc<"derived_target_year_states">[] = [];
  const derivedLocations: Doc<"derived_year_locations">[] = [];
  const derivedFunctions: Doc<"derived_target_year_functions">[] = [];
  const derivedEvents: Doc<"derived_state_events">[] = [];
  const evidenceVersions: Doc<"evidence_versions">[] = [];
  const evidenceHeadChanges: Doc<"evidence_head_changes">[] = [];
  const taskAcceptances: Doc<"task_acceptances">[] = [];

  for (const taskId of taskIds) {
    const task = await taskByTaskId(ctx, taskId);
    if (task !== null) {
      tasks.push(task);
    }
    taskEvents.push(
      ...(await ctx.db.query("task_events").withIndex("by_task_time", (q: any) => q.eq("task_id", taskId)).collect()),
    );
    evidenceDrafts.push(
      ...(await ctx.db.query("evidence_drafts").withIndex("by_task_status", (q: any) => q.eq("task_id", taskId)).collect()),
    );
    const taskHistoricalClaims = await ctx.db
      .query("historical_claims")
      .withIndex("by_task_and_created_at", (q: any) => q.eq("task_id", taskId))
      .take(501);
    if (taskHistoricalClaims.length > 500) {
      throw new Error(`Task ${taskId} has more than 500 historical claims; split or review it before export.`);
    }
    historicalClaims.push(...taskHistoricalClaims);
    occupancies.push(
      ...(await ctx.db.query("site_occupancies").withIndex("by_task_and_created_at", (q: any) => q.eq("task_id", taskId)).collect()),
    );
    derivedStates.push(
      ...(await ctx.db.query("derived_target_year_states").withIndex("by_task", (q: any) => q.eq("task_id", taskId)).collect()),
    );
    derivedLocations.push(
      ...(await ctx.db.query("derived_year_locations").withIndex("by_task", (q: any) => q.eq("task_id", taskId)).collect()),
    );
    derivedFunctions.push(
      ...(await ctx.db.query("derived_target_year_functions").withIndex("by_task", (q: any) => q.eq("task_id", taskId)).collect()),
    );
    derivedEvents.push(
      ...(await ctx.db.query("derived_state_events").withIndex("by_task_and_created_at", (q: any) => q.eq("task_id", taskId)).collect()),
    );
    evidenceVersions.push(
      ...(await ctx.db.query("evidence_versions").withIndex("by_task", (q: any) => q.eq("task_id", taskId)).collect()),
    );
    evidenceHeadChanges.push(
      ...(await ctx.db.query("evidence_head_changes").withIndex("by_task", (q: any) => q.eq("task_id", taskId)).collect()),
    );
    taskAcceptances.push(
      ...(await ctx.db.query("task_acceptances").withIndex("by_task", (q: any) => q.eq("task_id", taskId)).collect()),
    );
  }

  const reviewDecisions: Doc<"review_decisions">[] = [];
  for (const reviewDecisionId of reviewDecisionIds) {
    const decision = await ctx.db
      .query("review_decisions")
      .withIndex("by_review_decision_id", (q: any) => q.eq("review_decision_id", reviewDecisionId))
      .unique();
    if (decision !== null) {
      reviewDecisions.push(decision);
    }
  }

  const snapshotHashes = sortedUnique(
    reviewDecisions
      .map((decision) => decision.review_snapshot_hash)
      .filter((hash): hash is string => hash !== undefined),
  );
  const reviewSnapshots: Doc<"review_snapshots">[] = [];
  for (const hash of snapshotHashes) {
    const row = await ctx.db.query("review_snapshots").withIndex("by_hash", (q: any) => q.eq("snapshot_hash", hash)).unique();
    if (row !== null) {
      reviewSnapshots.push(row);
    }
  }

  // pow-export-bundle.v2: each task's place in the registry, and the typed
  // place links and community-use links of its authority decision and draft
  const taskPlaces = new Map<string, TaskPlace | null>();
  const placeLinks: Doc<"place_links">[] = [];
  const occupancyLinks: Doc<"occupancy_links">[] = [];
  const toSiteIds: Record<string, string | null> = {};
  const retiredSources = new Map<string, TaskPlace[]>();
  // each place read while following retirements, read once per bundle
  // however many tasks' lineages reach it. a retired source is listed only
  // for its retirement, so its refs are not read (a registry row lists only
  // refs a clear task of the bundle carries, which that task's own row
  // supplies). whether its own site_id may be published is settled by its
  // form where it can be (an openstreetmap object or a minted pow: id), and
  // only otherwise by reading whether a task registered under it was ever
  // cleared
  const lineagePlaces = new Map<string, TaskPlace | null>();
  const lineagePlace = async (siteId: string): Promise<TaskPlace | null> => {
    if (lineagePlaces.has(siteId)) return lineagePlaces.get(siteId) ?? null;
    const place = await placeBySiteId(ctx, siteId);
    const read: TaskPlace | null = place === null
      ? null
      : {
        place,
        refs: [],
        ...(place.status === "retired" && !siteIdPublicByForm(place.site_id) ? { id_cleared: await placeIdEverCleared(ctx, place) } : {}),
      };
    lineagePlaces.set(siteId, read);
    return read;
  };
  for (const task of tasks) {
    const place = await placeForTask(ctx, task.task_id);
    taskPlaces.set(
      task.task_id,
      place === null
        ? null
        : { place, refs: await ctx.db.query("place_refs").withIndex("by_site_id", (q: any) => q.eq("site_id", place.site_id)).collect() },
    );
    const { authority } = exportAuthorityDecision(
      reviewDecisions.filter((decision) => decision.task_id === task.task_id),
      taskAcceptances.filter((row) => row.task_id === task.task_id),
    );
    if (authority === null) continue;
    const links: Doc<"place_links">[] = await ctx.db
      .query("place_links")
      .withIndex("by_review_decision_id", (q: any) => q.eq("review_decision_id", authority.review_decision_id))
      .collect();
    placeLinks.push(...links);
    for (const link of links) {
      if (Object.hasOwn(toSiteIds, link.to_ref)) continue;
      // a registry site_id names its own place, even where another place
      // shares its osm point; any other ref names the one place holding it
      const bySiteId = await placeNamedBySiteId(ctx, link.to_ref);
      const named = bySiteId !== null ? [bySiteId] : await placesForRef(ctx, link.to_ref);
      toSiteIds[link.to_ref] = named.length === 1 ? named[0].site_id : null;
    }
    // the places this task's place replaced by a split (a typed split_from
    // link, or a v1 split's linked places), read so the bundle records the
    // source's retirement even when the source's own task is not in it
    const ownPlace = taskPlaces.get(task.task_id);
    if (ownPlace !== null && ownPlace !== undefined) {
      const sourceRefs = [
        ...links.filter((link) => link.link_type === "split_from").map((link) => link.to_ref),
        ...(authority.identity_decision === "split" ? authority.linked_site_ids ?? [] : []),
      ];
      const sources: TaskPlace[] = [];
      // each retired place is listed once, and the places it replaced are
      // followed back from it however it was found, so a chain of splits or
      // merges retires every earlier place. the walk runs to the end of the
      // lineage, however long: each step reads one place and its refs, a
      // place already listed is never read or queued again, and a lineage
      // too large for one transaction's reads fails the freeze rather than
      // listing part of it. a place the registry names as replaced but does
      // not hold is refused for the same reason
      const visited = new Set<string>();
      const queue: [string, string][] = [];
      let head = 0;
      const enqueue = (sourceId: string, successorId: string): void => {
        if (!visited.has(sourceId)) queue.push([sourceId, successorId]);
      };
      const addSource = (source: TaskPlace | null, successorId: string): void => {
        if (source === null || source.place.status !== "retired" || !source.place.replaced_by.includes(successorId)) return;
        if (visited.has(source.place.site_id)) return;
        visited.add(source.place.site_id);
        sources.push(source);
        for (const earlier of source.place.replaces ?? []) enqueue(earlier, source.place.site_id);
      };
      for (const ref of [...new Set(sourceRefs)].sort()) {
        const named = await splitSourcePlace(ctx, ref);
        addSource(named === null ? null : await lineagePlace(named.site_id), ownPlace.place.site_id);
      }
      // the registry's own record of what each place replaces, whatever
      // decision retired it (a split, a merge into this place, a successor
      // reaccepted as the same place), followed back through earlier
      // retirements
      for (const id of ownPlace.place.replaces ?? []) enqueue(id, ownPlace.place.site_id);
      while (head < queue.length) {
        const [sourceId, successorId] = queue[head];
        head += 1;
        if (visited.has(sourceId)) continue;
        const source = await lineagePlace(sourceId);
        if (source === null) {
          throw new Error(`The place ${successorId} replaces ${sourceId}, which is not in the place registry; the bundle cannot record that place's retirement.`);
        }
        addSource(source, successorId);
      }
      sources.sort((a, b) => (a.place.site_id < b.place.site_id ? -1 : 1));
      if (sources.length > 0) retiredSources.set(task.task_id, sources);
    }
    if (authority.evidence_draft_id !== undefined) {
      occupancyLinks.push(
        ...(await ctx.db.query("occupancy_links").withIndex("by_parent", (q: any) => q.eq("parent_draft_id", authority.evidence_draft_id)).collect()),
      );
    }
  }

  // places a public row of this bundle would name although no task of the
  // bundle carries them (a retired source, another successor, a link's
  // other end): each is named only when its own evidence is cleared
  const bundleSites = new Set([...taskPlaces.values()].filter((place): place is TaskPlace => place !== null).map((place) => place.place.site_id));
  const externalCandidates = new Set<string>();
  for (const place of taskPlaces.values()) for (const id of place?.place.replaced_by ?? []) externalCandidates.add(id);
  // a retired source is listed for its retirement alone (its own id is
  // settled above, without a clearance read), and a successor that is
  // itself a listed source needs none either: only a successor outside the
  // lineage (another place split from the same source, say) is read
  const lineageIds = new Set([...retiredSources.values()].flatMap((sources) => sources.map((source) => source.place.site_id)));
  for (const sources of retiredSources.values()) {
    for (const source of sources) {
      for (const id of source.place.replaced_by) if (!lineageIds.has(id)) externalCandidates.add(id);
    }
  }
  for (const siteId of Object.values(toSiteIds)) if (siteId !== null) externalCandidates.add(siteId);
  const externalClearSites = new Set<string>();
  for (const siteId of [...externalCandidates].sort()) {
    if (!bundleSites.has(siteId) && (await placeEvidenceCleared(ctx, siteId))) externalClearSites.add(siteId);
  }

  return {
    taskIds,
    reviewDecisionIds,
    acceptanceIds,
    tasks,
    taskEvents,
    evidenceDrafts,
    historicalClaims,
    reviewDecisions,
    occupancies,
    derivedStates,
    derivedLocations,
    derivedFunctions,
    derivedEvents,
    evidenceVersions,
    evidenceHeadChanges,
    taskAcceptances,
    reviewSnapshots,
    taskPlaces,
    placeLinks,
    occupancyLinks,
    toSiteIds,
    retiredSources,
    externalClearSites,
  };
}

// whether a place outside a bundle may be named in its public rows: every
// task registered under it is accepted or exported now, and its current
// export authority still holds (the evidence version it pinned is the
// draft's current one) with a draft, current periods and current claims
// that are all clear. a place with no such task, or with any task reopened
// or not cleared, is not named
async function placeEvidenceCleared(ctx: any, siteId: string): Promise<boolean> {
  const refs: Doc<"place_refs">[] = await ctx.db.query("place_refs").withIndex("by_site_id", (q: any) => q.eq("site_id", siteId)).collect();
  const taskIds = [...new Set(refs.filter((ref) => ref.ref_kind === "task").map((ref) => ref.ref))].sort();
  if (taskIds.length === 0) return false;
  for (const taskId of taskIds) {
    const task = await taskByTaskId(ctx, taskId);
    if (task === null || (task.status !== "pi_accepted" && task.status !== "exported")) return false;
    const decisions: Doc<"review_decisions">[] = await ctx.db.query("review_decisions").withIndex("by_task", (q: any) => q.eq("task_id", taskId)).collect();
    const acceptances: Doc<"task_acceptances">[] = await ctx.db.query("task_acceptances").withIndex("by_task", (q: any) => q.eq("task_id", taskId)).collect();
    const { authority } = exportAuthorityDecision(decisions, acceptances);
    if (authority === null || authority.evidence_draft_id === undefined) return false;
    const draftId = authority.evidence_draft_id;
    const drafts: Doc<"evidence_drafts">[] = await ctx.db.query("evidence_drafts").withIndex("by_task_status", (q: any) => q.eq("task_id", taskId)).collect();
    const draft = drafts.find((row) => row.evidence_draft_id === draftId);
    // the draft is still the accepted record: a draft since withdrawn,
    // superseded or sent back for review does not clear the place
    if (draft === undefined || draft.draft_status !== "accepted_for_export") return false;
    if (authority.evidence_version_hash !== undefined && draft.evidence_version_hash !== authority.evidence_version_hash) return false;
    const current = <T extends { parent_evidence_draft_id: string; claim_status?: string }>(rows: T[]) =>
      rows.filter((row) => row.parent_evidence_draft_id === draftId && (row.claim_status === undefined || row.claim_status === "submitted"));
    const occupancies: Doc<"site_occupancies">[] = await ctx.db.query("site_occupancies").withIndex("by_task_and_created_at", (q: any) => q.eq("task_id", taskId)).collect();
    const claims: Doc<"historical_claims">[] = await ctx.db.query("historical_claims").withIndex("by_task_and_created_at", (q: any) => q.eq("task_id", taskId)).collect();
    if (taskIsPrivate({ draft, occupancies: current(occupancies), claims: current(claims) })) return false;
  }
  return true;
}

// whether a retired place's own site_id may be published beside a
// successor, when its form does not settle it (a candidate id or a source
// record): some task registered under the place was accepted, at any time,
// with an authority draft whose draft, periods and claims were all clear.
// its id was then public, or could have been, so listing its retirement
// discloses nothing new. the id of a place no task ever cleared is never
// published. the minting task, whose map ref the id usually is, is read
// first (four or five index ranges); the place's other tasks only when it
// was never cleared
async function placeIdEverCleared(ctx: any, place: Pick<Doc<"places">, "site_id" | "minted_from_task_id">): Promise<boolean> {
  if (await taskEverCleared(ctx, place.minted_from_task_id)) return true;
  const refs: Doc<"place_refs">[] = await ctx.db.query("place_refs").withIndex("by_site_id", (q: any) => q.eq("site_id", place.site_id)).collect();
  const taskIds = [...new Set(refs.filter((ref) => ref.ref_kind === "task" && ref.ref !== place.minted_from_task_id).map((ref) => ref.ref))].sort();
  for (const taskId of taskIds) if (await taskEverCleared(ctx, taskId)) return true;
  return false;
}

// whether a task was ever accepted with an authority draft whose draft,
// current periods and current claims were all clear
async function taskEverCleared(ctx: any, taskId: string): Promise<boolean> {
  const acceptances: Doc<"task_acceptances">[] = await ctx.db.query("task_acceptances").withIndex("by_task", (q: any) => q.eq("task_id", taskId)).collect();
  const accepted = acceptances.filter((row) => row.outcome === "accepted");
  const draftIds = new Set(accepted.map((row) => row.evidence_draft_id).filter((id): id is string => id !== undefined));
  // an acceptance that does not record its draft, or a task accepted
  // before acceptances were recorded, is read through its decisions
  if (accepted.length === 0 || accepted.some((row) => row.evidence_draft_id === undefined)) {
    const decisions: Doc<"review_decisions">[] = await ctx.db.query("review_decisions").withIndex("by_task", (q: any) => q.eq("task_id", taskId)).collect();
    if (accepted.length === 0) {
      const legacy = exportAuthorityDecision(decisions, acceptances).authority?.evidence_draft_id;
      if (legacy !== undefined) draftIds.add(legacy);
    }
    for (const row of accepted) {
      if (row.evidence_draft_id !== undefined) continue;
      const draftId = decisions.find((decision) => decision.review_decision_id === row.review_decision_id && decision.decision_status === "accepted_for_export")?.evidence_draft_id;
      if (draftId !== undefined) draftIds.add(draftId);
    }
  }
  if (draftIds.size === 0) return false;
  const drafts: Doc<"evidence_drafts">[] = await ctx.db.query("evidence_drafts").withIndex("by_task_status", (q: any) => q.eq("task_id", taskId)).collect();
  const clearDrafts = [...draftIds].sort()
    .map((draftId) => drafts.find((row) => row.evidence_draft_id === draftId))
    .filter((draft): draft is Doc<"evidence_drafts"> => draft !== undefined && draft.privacy_flag === "clear");
  if (clearDrafts.length === 0) return false;
  const occupancies: Doc<"site_occupancies">[] = await ctx.db.query("site_occupancies").withIndex("by_task_and_created_at", (q: any) => q.eq("task_id", taskId)).collect();
  const claims: Doc<"historical_claims">[] = await ctx.db.query("historical_claims").withIndex("by_task_and_created_at", (q: any) => q.eq("task_id", taskId)).collect();
  return clearDrafts.some((draft) => {
    const current = <T extends { parent_evidence_draft_id: string; claim_status?: string }>(rows: T[]) =>
      rows.filter((row) => row.parent_evidence_draft_id === draft.evidence_draft_id && (row.claim_status === undefined || row.claim_status === "submitted"));
    return !taskIsPrivate({ draft, occupancies: current(occupancies), claims: current(claims) });
  });
}

// builds the manifest object and every file's exact text, for a batch, at a
// given `frozen_at` (undefined for a draft preview). `includeHash` controls
// whether a `manifest_hash` member is computed and present, per the bundle
// contract: only a frozen bundle carries one. deterministic for a fixed
// database state, since every read above is an indexed lookup over a sorted
// id list and nothing here reads `Date.now()`.
type BundleRows = Awaited<ReturnType<typeof collectBundleRows>>;

// every content file's exact text (all but export_manifest.json) and its
// record count, for the collected rows
// each task's export inputs, for the v2 columns and files: its authority
// decision and draft and the rows hanging off that draft
function taskExportInputs(rows: BundleRows): TaskExportInput[] {
  const inputs: TaskExportInput[] = [];
  for (const task of rows.tasks) {
    const { authority, acceptedAcceptances } = exportAuthorityDecision(
      rows.reviewDecisions.filter((decision) => decision.task_id === task.task_id),
      rows.taskAcceptances.filter((row) => row.task_id === task.task_id),
    );
    if (authority === null || authority.evidence_draft_id === undefined) continue;
    const draft = rows.evidenceDrafts.find((row) => row.evidence_draft_id === authority.evidence_draft_id);
    if (draft === undefined) continue;
    const ofDraft = <T extends { parent_evidence_draft_id: string }>(list: T[]) =>
      list.filter((row) => row.parent_evidence_draft_id === draft.evidence_draft_id);
    const current = <T extends { claim_status?: string }>(list: T[]) =>
      list.filter((row) => row.claim_status === undefined || row.claim_status === "submitted");
    inputs.push({
      task,
      map_ref: mapRefOf(task),
      place: rows.taskPlaces.get(task.task_id) ?? null,
      decision: authority,
      acceptance_created_at: acceptedAcceptances[0]?.review_decision_id === authority.review_decision_id
        ? acceptedAcceptances[0].created_at
        : null,
      draft,
      derived_states: ofDraft(rows.derivedStates),
      occupancies: current(ofDraft(rows.occupancies)),
      claims: current(ofDraft(rows.historicalClaims)),
      occupancy_links: rows.occupancyLinks.filter((row) => row.parent_draft_id === draft.evidence_draft_id),
      place_links: rows.placeLinks.filter((row) => row.task_id === task.task_id),
      to_site_ids: rows.toSiteIds,
      own_refs: registryRefsOf(task),
      retired_sources: rows.retiredSources.get(task.task_id) ?? [],
    });
  }
  return inputs;
}

function bundleFileTexts(countryCode: string, rows: BundleRows) {
  const targetYears = targetYearsOrEmpty(countryCode);
  const inputs = taskExportInputs(rows);
  const wide = siteEvidenceWideCsv(countryCode, rows.evidenceDrafts, rows.reviewDecisions, rows.derivedLocations, rows.tasks, rows.taskAcceptances, {
    rowTaskIds: wideRowTaskIds(inputs),
    columns: new Map(inputs.map((input) => [input.task.task_id, wideV2Columns(input, targetYears)])),
  });
  // the counting unit (frozen-exports.md): one row per active site_id and
  // target year, refused here rather than published if ever broken
  const placeFiles = buildPlaceFiles(inputs, targetYears, { externalClearSites: rows.externalClearSites });
  assertPlaceYearGrid(placeFiles.place_year_states, placeFiles.place_registry, targetYears);
  assertOneRowPerPlace(placeFiles.place_registry);

  const fileTexts: Record<string, string> = {
    "tasks.jsonl": jsonl(rows.tasks),
    "task_events.jsonl": jsonl(rows.taskEvents),
    "evidence_drafts.jsonl": jsonl(rows.evidenceDrafts),
    "historical_claims.jsonl": jsonl(rows.historicalClaims),
    "review_decisions.jsonl": jsonl(rows.reviewDecisions),
    "site_occupancies.jsonl": jsonl(rows.occupancies),
    "derived_target_year_states.jsonl": jsonl(rows.derivedStates),
    "derived_year_locations.jsonl": jsonl(rows.derivedLocations),
    "derived_target_year_functions.jsonl": jsonl(rows.derivedFunctions),
    "derived_state_events.jsonl": jsonl(rows.derivedEvents),
    "site_evidence_wide.csv": wide.csv,
    "evidence_versions.jsonl": jsonl(rows.evidenceVersions),
    "evidence_head_changes.jsonl": jsonl(rows.evidenceHeadChanges),
    "task_acceptances.jsonl": jsonl(rows.taskAcceptances),
    "review_snapshots.jsonl": jsonl(rows.reviewSnapshots),
    "place_year_states.jsonl": jsonl(placeFiles.place_year_states),
    "community_use_links.jsonl": jsonl(placeFiles.community_use_links),
    "place_links.jsonl": jsonl(placeFiles.place_links),
    "place_registry.jsonl": jsonl(placeFiles.place_registry),
  };
  const recordCounts: Record<string, number> = {
    "tasks.jsonl": rows.tasks.length,
    "task_events.jsonl": rows.taskEvents.length,
    "evidence_drafts.jsonl": rows.evidenceDrafts.length,
    "historical_claims.jsonl": rows.historicalClaims.length,
    "review_decisions.jsonl": rows.reviewDecisions.length,
    "site_occupancies.jsonl": rows.occupancies.length,
    "derived_target_year_states.jsonl": rows.derivedStates.length,
    "derived_year_locations.jsonl": rows.derivedLocations.length,
    "derived_target_year_functions.jsonl": rows.derivedFunctions.length,
    "derived_state_events.jsonl": rows.derivedEvents.length,
    "site_evidence_wide.csv": wide.rowCount,
    "evidence_versions.jsonl": rows.evidenceVersions.length,
    "evidence_head_changes.jsonl": rows.evidenceHeadChanges.length,
    "task_acceptances.jsonl": rows.taskAcceptances.length,
    "review_snapshots.jsonl": rows.reviewSnapshots.length,
    "place_year_states.jsonl": placeFiles.place_year_states.length,
    "community_use_links.jsonl": placeFiles.community_use_links.length,
    "place_links.jsonl": placeFiles.place_links.length,
    "place_registry.jsonl": placeFiles.place_registry.length,
  };
  return { wide, fileTexts, recordCounts, placeFiles };
}

declare const process: { env: Record<string, string | undefined> };
// the open cases of a full export: open, in the batch's country, their
// linked change (if any) still open, with the applied community requests
async function openCaseBundleRows(ctx: any, countryCode: string): Promise<Record<string, unknown>[]> {
  const cases: Doc<"open_cases">[] = await ctx.db.query("open_cases").withIndex("by_state", (q: any) => q.eq("state", "open")).take(5000);
  const requests: CommunityRequest[] = (await ctx.db.query("open_case_requests").withIndex("by_state", (q: any) => q.eq("state", "applied")).collect())
    .map((r: Doc<"open_case_requests">) => ({ kind: r.kind, case_serial: r.case_serial ?? null, source_ref: r.source_ref ?? null }));
  const live: OpenCaseRecord[] = [];
  for (const c of cases) {
    if (c.country_code !== countryCode) continue;
    if (c.change_serial !== undefined) {
      const change = await ctx.db.query("place_changes").withIndex("by_serial", (q: any) => q.eq("change_serial", c.change_serial)).unique();
      if (!change || (change.state !== "open" && change.state !== "accepted")) continue;
    }
    live.push(c as unknown as OpenCaseRecord);
  }
  return openCaseExportRows(live, requests, "full", { unknown_venue: process.env.OPEN_CASE_UNKNOWN_VENUE === "area_only" ? "area_only" : "hold" });
}

async function buildBundle(
  ctx: any,
  batch: Doc<"export_batches">,
  frozenAt: number | undefined,
  includeHash: boolean,
): Promise<{
  manifest: Record<string, unknown>;
  manifestHash: string | undefined;
  filesByFilename: Record<string, BuiltFile>;
}> {
  const rows = await collectBundleRows(ctx, batch);
  const { wide, fileTexts, recordCounts, placeFiles } = bundleFileTexts(batch.country_code, rows);
  // a full export carries the country's open cases, built from the stored
  // cases (never the public projection); an analysis export carries none
  const fullOpenCases = batch.open_case_scope === "full";
  if (fullOpenCases) {
    const openRows = await openCaseBundleRows(ctx, batch.country_code);
    fileTexts["open_cases.jsonl"] = jsonl(openRows);
    recordCounts["open_cases.jsonl"] = openRows.length;
  }
  // the counting unit: a frozen bundle never holds a row with no site_id.
  // a task accepted before the registry is registered by the backfill
  // first; a draft preview still shows it, listed in unregistered_task_ids
  if (includeHash && placeFiles.unregistered_task_ids.length > 0) {
    throw new Error(
      `Export batch ${batch.export_batch_id}: ${placeFiles.unregistered_task_ids.join(", ")} ${placeFiles.unregistered_task_ids.length === 1 ? "has" : "have"} no place in the registry, so ${placeFiles.unregistered_task_ids.length === 1 ? "its row" : "their rows"} would carry no site_id. Run places:backfillRegistry, then freeze again.`,
    );
  }

  const filesManifest = Object.keys(fileTexts)
    .sort()
    .map((filename) => ({
      filename,
      content_type: FILE_CONTENT_TYPES[filename],
      record_count: recordCounts[filename],
      field_count: filename === "site_evidence_wide.csv" ? wide.fieldCount : undefined,
      field_list_mismatch_count: filename === "site_evidence_wide.csv" ? wide.fieldMismatchCount : undefined,
      sha256: sha256(fileTexts[filename]),
      byte_length: utf8Length(fileTexts[filename]),
    }));

  const manifestFields: Record<string, unknown> = {
    bundle_contract: BUNDLE_CONTRACT,
    hash_contract: "pow-object.v1",
    // definition 0.1.7: the definition text and derivation version the
    // bundle was compiled under (rows keep their own), and the counting
    // unit with the tasks the place files leave out and why
    definition_stamp: { ...DEFINITION_STAMP },
    derivation_version: OCCUPANCY_DERIVATION_VERSION,
    place_count_unit: "site_id",
    unregistered_task_ids: placeFiles.unregistered_task_ids,
    private_task_ids: placeFiles.private_task_ids,
    retired_place_task_ids: placeFiles.retired_place_task_ids,
    places_with_several_tasks: placeFiles.places_with_several_tasks,
    export_batch_id: batch.export_batch_id,
    country_code: batch.country_code,
    schema_version: batch.schema_version,
    export_format: batch.export_format,
    created_at: batch.created_at,
    frozen_at: frozenAt,
    supersedes_export_batch_id: batch.supersedes_export_batch_id,
    ...(fullOpenCases ? { open_case_scope: "full" } : {}),
    included_task_ids: rows.taskIds,
    included_review_decision_ids: rows.reviewDecisionIds,
    included_acceptance_ids: rows.acceptanceIds,
    included_task_count: rows.tasks.length,
    included_evidence_count: rows.evidenceDrafts.length,
    included_historical_claim_count: rows.historicalClaims.length,
    included_review_decision_count: rows.reviewDecisions.length,
    evidence_version_hashes: sortedUnique(rows.evidenceVersions.map((row) => row.object_hash)),
    review_snapshot_hashes: sortedUnique(rows.reviewSnapshots.map((row) => row.snapshot_hash)),
    files: filesManifest,
  };

  // undefined optional members (frozen_at on a draft, supersedes_export_batch_id
  // when absent, the two wide-csv-only file fields on every other file) are
  // stripped before hashing and before writing, per the pow-object.v1 domain:
  // an omitted optional field and an absent field must hash identically
  const withoutHash = withoutUndefined(manifestFields);
  const manifestHash = includeHash ? objectHash(withoutHash) : undefined;
  const manifest = includeHash ? { ...withoutHash, manifest_hash: manifestHash } : withoutHash;
  const manifestText = JSON.stringify(manifest, null, 2) + "\n";

  const filesByFilename: Record<string, BuiltFile> = {};
  for (const entry of filesManifest) {
    filesByFilename[entry.filename] = {
      text: fileTexts[entry.filename],
      content_type: entry.content_type,
      sha256: entry.sha256,
      byte_length: entry.byte_length,
    };
  }
  filesByFilename["export_manifest.json"] = {
    text: manifestText,
    content_type: "application/json",
    sha256: sha256(manifestText),
    byte_length: utf8Length(manifestText),
  };

  return { manifest, manifestHash, filesByFilename };
}

// the export's per-task eligibility and authority check (D20 freeze-time
// recheck, docs/development/frozen-exports.md): the task exists and is
// pi_accepted and not training-excluded; the decision naming the task's
// current export authority (the one its latest accepted acceptance names,
// or the newest accepted decision when the task carries no acceptance row)
// is still accepted_for_export; its pinned evidence version, if any, still
// matches the draft's current hash; and a snapshot-linked authority decision
// still passes assertDecisionSnapshotConsistent. Shared by createExportBatch
// (composing a new batch) and prepareFreeze (rechecking an existing batch's
// membership immediately before it is frozen); returns every accepted
// decision id and every accepted acceptance id on the task, which is what a
// batch stores as retained history, not only the authoritative pair.
type TaskExportAuthority = {
  reviewDecisionIds: string[];
  acceptanceIds: string[];
  // the decision carrying the task's current export authority and the pins
  // it holds, captured by an export run at composition and rechecked by
  // prepareFreeze
  authorityReviewDecisionId: string | undefined;
  evidenceVersionHash: string | undefined;
  reviewSnapshotHash: string | undefined;
};

async function assertTaskExportAuthority(
  ctx: any,
  taskId: string,
): Promise<TaskExportAuthority> {
  const task = await taskByTaskId(ctx, taskId);
  if (task?.source_context?.training?.exclude_from_exports === true) {
    throw new Error(`Task ${taskId} is training-excluded and cannot enter an export batch.`);
  }
  const refusal = exportRefusalForTask(taskId, task?.status);
  if (refusal !== null) {
    throw new Error(refusal);
  }
  const decisions = await decisionsForTask(ctx, taskId);
  const accepted = decisions.filter((decision) => decision.decision_status === "accepted_for_export");
  const acceptances: Doc<"task_acceptances">[] = await ctx.db
    .query("task_acceptances")
    .withIndex("by_task", (q: any) => q.eq("task_id", taskId))
    .collect();
  // the decision that carries the task's current export authority is the
  // one its latest accepted acceptance names; earlier accepted decisions on
  // the task are retained history and are not checked here (they may since
  // have changed without bearing on what is exported now). a task with no
  // acceptance row (pre-layer) falls back to the newest accepted decision.
  // the bundle's wide csv applies the same rule (exportAuthorityDecision)
  const { authorityId, authority, acceptedAcceptances } = exportAuthorityDecision(accepted, acceptances);
  if (authorityId !== undefined && authority === null) {
    throw new Error(
      `Task ${taskId}: the accepted acceptance names decision ${authorityId}, which is not an accepted-for-export decision on this task.`,
    );
  }
  if (authority !== null) {
    // no silent transfer: an accepted decision that pinned a version is
    // checked against the draft's current version before it enters or
    // stays in a batch
    if (authority.evidence_version_hash !== undefined && authority.evidence_draft_id !== undefined) {
      const decisionDraft = await ctx.db
        .query("evidence_drafts")
        .withIndex("by_evidence_draft_id", (q: any) => q.eq("evidence_draft_id", authority.evidence_draft_id!))
        .unique();
      if (decisionDraft !== null && decisionDraft.evidence_version_hash !== authority.evidence_version_hash) {
        throw new Error(
          `Task ${taskId}: accepted decision ${authority.review_decision_id} refers to evidence version ${authority.evidence_version_hash} but ${authority.evidence_draft_id} is now at ${decisionDraft.evidence_version_hash}; re-review before export.`,
        );
      }
    }
    // pi ruling 2026-09-11: a snapshot-linked decision's recorded snapshot
    // must still match the current evidence and its confirmed locations
    if (authority.review_snapshot_hash !== undefined) {
      await assertDecisionSnapshotConsistent(ctx, authority);
    }
  }
  return {
    reviewDecisionIds: accepted.map((decision) => decision.review_decision_id),
    acceptanceIds: acceptedAcceptances.map((row) => row.acceptance_id),
    authorityReviewDecisionId: authority?.review_decision_id,
    evidenceVersionHash: authority?.evidence_version_hash,
    reviewSnapshotHash: authority?.review_snapshot_hash,
  };
}

// the utf-8 bytes one id adds to the pretty-printed manifest's id lists:
// four spaces, two quotes, a comma, and a newline around the id itself
function manifestIdBytes(ids: readonly string[]): number {
  return ids.reduce((total, id) => total + utf8Length(id) + 8, 0);
}

// the csv header line the batch's site_evidence_wide.csv carries once,
// whatever the number of rows
function wideCsvHeaderBytes(countryCode: string): number {
  return utf8Length(`${csvLine(exportedWideEvidenceFields(targetYearsOrEmpty(countryCode)))}\n`);
}

// the bytes one id adds to the batch row's lists: the id and its quotes and
// separator in the stored JSON
function rowIdBytes(ids: readonly string[]): number {
  return ids.reduce((total, id) => total + utf8Length(id) + 3, 0);
}

type TaskMeasurement =
  | { ok: true; authority: TaskExportAuthority; bundleBytes: number; rowBytes: number; reads: ReadCounts }
  // `deferred`: the transaction's own read ceiling, not the task, stopped
  // the measurement; the task is measured again in a fresh transaction
  | { ok: false; deferred: boolean; reason: string; reads: ReadCounts };

// measures what one task adds to a batch (lean-storage brief section 3.1):
// runs the freeze recheck (assertTaskExportAuthority) and the bundle reads
// (collectBundleRows) for the task alone through the read meter, and sizes
// the task's share of the bundle exactly as buildBundle writes it: its rows
// in every jsonl file, its csv rows without the header (counted once per
// batch), and its ids in the manifest; and its share of the batch row. The
// reads are charged document by document to the task's own meter (limit
// EXPORT_BATCH_READ_BUDGET) and to the calling transaction's meter, so an
// oversized history stops within one document of whichever limit it meets
// first. A task whose recheck refuses, or whose rows alone exceed the byte
// or read budget, is refused by name.
async function measureTaskForExport(
  ctx: any,
  taskId: string,
  countryCode: string,
  transaction: Meter,
): Promise<TaskMeasurement> {
  const task = newMeter("task", EXPORT_BATCH_READ_BUDGET);
  const metered = meteredCtx(ctx, task, transaction);
  try {
    const authority = await assertTaskExportAuthority(metered, taskId);
    const rows = await collectBundleRows(metered, {
      included_task_ids: [taskId],
      included_review_decision_ids: authority.reviewDecisionIds,
      included_acceptance_ids: authority.acceptanceIds,
    });
    const { wide, fileTexts } = bundleFileTexts(countryCode, rows);
    let bundleBytes = 0;
    for (const text of Object.values(fileTexts)) bundleBytes += utf8Length(text);
    if (wide.rowCount > 0) bundleBytes -= wideCsvHeaderBytes(countryCode);
    const hashes = [
      ...sortedUnique(rows.evidenceVersions.map((row) => row.object_hash)),
      ...sortedUnique(rows.reviewSnapshots.map((row) => row.snapshot_hash)),
    ];
    bundleBytes += manifestIdBytes([...rows.taskIds, ...rows.reviewDecisionIds, ...rows.acceptanceIds, ...hashes]);
    const rowBytes = 2 * rowIdBytes([...rows.taskIds, ...rows.reviewDecisionIds, ...rows.acceptanceIds]) + rowIdBytes(hashes);
    if (bundleBytes + MANIFEST_BASE_BYTES > EXPORT_BATCH_BYTE_BUDGET) {
      return {
        ok: false,
        deferred: false,
        reason: `Task ${taskId}: its bundle rows alone are ${bundleBytes} bytes, above the ${EXPORT_BATCH_BYTE_BUDGET}-byte batch budget; it cannot be exported in any batch until its rows are reduced.`,
        reads: task.counts,
      };
    }
    if (rowBytes + BATCH_ROW_BASE_BYTES > EXPORT_BATCH_ROW_BYTE_BUDGET) {
      return {
        ok: false,
        deferred: false,
        reason: `Task ${taskId}: its ids and hashes alone take ${rowBytes} bytes of the batch row, above the ${EXPORT_BATCH_ROW_BYTE_BUDGET}-byte row budget; it cannot be exported in any batch until its history is reduced.`,
        reads: task.counts,
      };
    }
    return { ok: true, authority, bundleBytes, rowBytes, reads: addReadCounts(task.counts, PER_TASK_FREEZE_READS) };
  } catch (error) {
    if (error instanceof ReadBudgetExceeded) {
      if (error.meter !== "task") {
        return { ok: false, deferred: true, reason: `Task ${taskId}: measurement deferred at the transaction read ceiling.`, reads: task.counts };
      }
      return {
        ok: false,
        deferred: false,
        reason: `Task ${taskId}: its rows alone exceed the batch read budget on ${error.dimension.replace("_", " ")} (more than ${EXPORT_BATCH_READ_BUDGET[error.dimension]}); it cannot be exported in any batch until its rows are reduced.`,
        reads: task.counts,
      };
    }
    return { ok: false, deferred: false, reason: errorMessage(error), reads: task.counts };
  }
}

function ceilingRefusal(taskId: string): string {
  return `Task ${taskId}: its rows cannot be read within one transaction's read ceiling; it cannot be exported in any batch until its rows are reduced.`;
}

// a batch estimate: plain bundle bytes, the batch row's bytes, and the
// reads its freeze makes
type BatchEstimate = { bytes: number; rowBytes: number; reads: ReadCounts };

function emptyBatchEstimate(countryCode: string): BatchEstimate {
  return {
    bytes: MANIFEST_BASE_BYTES + wideCsvHeaderBytes(countryCode),
    rowBytes: BATCH_ROW_BASE_BYTES,
    reads: { ...BATCH_BASE_READS },
  };
}

// whether a task fits the open batch; the reason names the budget it breaks
function batchWouldExceed(
  estimate: BatchEstimate,
  taskCount: number,
  add: { bytes: number; rowBytes: number; reads: ReadCounts },
): string | null {
  if (taskCount + 1 > EXPORT_BATCH_MAX_TASKS) return `more than ${EXPORT_BATCH_MAX_TASKS} tasks`;
  if (estimate.bytes + add.bytes > EXPORT_BATCH_BYTE_BUDGET) {
    return `${estimate.bytes + add.bytes} bundle bytes, above the ${EXPORT_BATCH_BYTE_BUDGET}-byte budget`;
  }
  if (estimate.rowBytes + add.rowBytes > EXPORT_BATCH_ROW_BYTE_BUDGET) {
    return `${estimate.rowBytes + add.rowBytes} batch row bytes, above the ${EXPORT_BATCH_ROW_BYTE_BUDGET}-byte row budget`;
  }
  const dimension = exceededDimension(addReadCounts(estimate.reads, add.reads), EXPORT_BATCH_READ_BUDGET);
  if (dimension !== null) {
    return `${estimate.reads[dimension] + add.reads[dimension]} ${dimension.replace("_", " ")} read, above the ${EXPORT_BATCH_READ_BUDGET[dimension]} budget`;
  }
  return null;
}

// definition 0.1.7: rejected candidates a curator may
// list and download as jsonl: rejections as not meeting the criteria, as a
// civic observance, or as a component of another place. a rejection counts
// only while it is the newest decision on its task. these rows stay out of
// the frozen bundle. one page of rejected decisions is read per call
const REJECTED_PAGE = 100;

const rejectedCandidateDoc = v.object({
  review_decision_id: v.string(),
  task_id: v.string(),
  country_code: v.string(),
  name: v.string(),
  map_ref: v.union(v.string(), v.null()),
  rejection_kind: v.string(),
  criteria_assessment: v.any(),
  decision_note: v.string(),
  decided_at: v.number(),
  latitude: v.union(v.number(), v.null()),
  longitude: v.union(v.number(), v.null()),
});

export const listRejectedCandidates = query({
  args: { countryCode: v.string(), cursor: v.union(v.string(), v.null()) },
  returns: v.object({
    page: v.array(rejectedCandidateDoc),
    is_done: v.boolean(),
    continue_cursor: v.string(),
  }),
  handler: async (ctx, args) => {
    await requireUser(ctx, ["curator", "admin"]);
    const result = await ctx.db
      .query("review_decisions")
      .withIndex("by_decision_status", (q) => q.eq("decision_status", "rejected"))
      .paginate({ numItems: REJECTED_PAGE, cursor: args.cursor });
    const page: RejectedCandidateRow[] = [];
    for (const decision of result.page) {
      if (decision.rejection_kind === undefined || !REJECTED_CANDIDATE_KINDS.includes(decision.rejection_kind)) continue;
      const task = await taskByTaskId(ctx, decision.task_id);
      if (task === null || task.country_code !== args.countryCode) continue;
      const decisions = await decisionsForTask(ctx, decision.task_id);
      const newest = [...decisions].sort((a, b) => b.created_at - a.created_at)[0];
      if (newest?.review_decision_id !== decision.review_decision_id) continue;
      const draft = decision.evidence_draft_id === undefined
        ? null
        : await ctx.db
          .query("evidence_drafts")
          .withIndex("by_evidence_draft_id", (q) => q.eq("evidence_draft_id", decision.evidence_draft_id!))
          .unique();
      page.push(rejectedCandidateRow(decision, task, mapRefOf(task), draft?.privacy_flag));
    }
    return { page, is_done: result.isDone, continue_cursor: result.continueCursor };
  },
});

export const listExportBatches = query({
  args: {
    countryCode: v.optional(v.string()),
    status: v.optional(exportBatchStatus),
    limit: v.optional(v.number()),
  },
  returns: v.array(exportBatchDoc),
  handler: async (ctx, args) => {
    await requireUser(ctx, ["curator", "admin"]);
    const limit = Math.min(Math.max(args.limit ?? 50, 1), 200);
    if (args.countryCode !== undefined && args.status !== undefined) {
      const countryCode = args.countryCode;
      const status = args.status;
      return await ctx.db
        .query("export_batches")
        .withIndex("by_country_status", (q) => q.eq("country_code", countryCode).eq("status", status))
        .take(limit);
    }
    return await ctx.db.query("export_batches").withIndex("by_created_time").order("desc").take(limit);
  },
});

// the replacement-membership rule for supersession (review of PR #112,
// 2026-09-12): a superseding batch must include every task its predecessor
// exported, and may add more. A batch that drops a predecessor task cannot
// supersede it, because the dropped task would lose its only processable
// frozen record; the curator withdraws the earlier batch instead. Until
// ruling 11 of the lean-storage brief lets a superseding batch carry an
// unchanged `exported` task forward, this means every predecessor task
// must have been reopened, re-reviewed, and re-accepted.
function assertReplacementCovers(earlier: Doc<"export_batches">, taskIds: string[], earlierId: string): void {
  if (taskIds.length === 0) {
    throw new Error(`A batch superseding ${earlierId} must include at least one task; an empty batch cannot replace it.`);
  }
  const replacement = new Set(taskIds);
  const missing = earlier.included_task_ids.filter((taskId) => !replacement.has(taskId));
  if (missing.length > 0) {
    throw new Error(
      `A batch superseding ${earlierId} must include every task it exported; missing ${missing.slice(0, 5).join(", ")}${missing.length > 5 ? ` and ${missing.length - 5} more` : ""}. Withdraw the earlier batch instead if those tasks are not being re-exported.`,
    );
  }
}

export const createExportBatch = mutation({
  args: {
    countryCode: v.string(),
    taskIds: v.optional(v.array(v.string())),
    exportFormat: v.optional(exportFormat),
    notes: v.optional(v.string()),
    // frozen exports, supersession (docs/development/frozen-exports.md
    // section 5): the earlier frozen batch this one is meant to replace.
    // The earlier batch changes status only when this one completes its
    // freeze.
    supersedesExportBatchId: v.optional(v.string()),
    // "full" adds the open cases (open_cases.jsonl); the default analysis export carries none
    openCaseScope: v.optional(v.union(v.literal("analysis"), v.literal("full"))),
  },
  returns: v.object({
    export_batch_id: v.string(),
    included_task_count: v.number(),
    included_review_decision_count: v.number(),
  }),
  handler: async (ctx, args) => {
    const user = await requireUser(ctx, ["curator", "admin"]);
    const now = Date.now();

    if (args.supersedesExportBatchId !== undefined) {
      const earlier = await batchByExportBatchId(ctx, args.supersedesExportBatchId);
      if (earlier === null) {
        throw new Error(`Export batch not found: ${args.supersedesExportBatchId}`);
      }
      if (earlier.status !== "frozen" || earlier.frozen_files === undefined) {
        throw new Error(
          `Export batch ${args.supersedesExportBatchId} must be a frozen batch with stored bytes to be superseded.`,
        );
      }
      if (earlier.country_code !== args.countryCode) {
        throw new Error(
          `Export batch ${args.supersedesExportBatchId} is a ${earlier.country_code} batch and cannot be superseded by a ${args.countryCode} batch.`,
        );
      }
    }

    // budgeted selection (lean-storage brief section 3.1, ruling 2): every
    // task is measured (its freeze recheck and bundle reads) as it is taken,
    // and the batch is refused as soon as the running estimate breaks the
    // byte, row, or read budget. Every read, the candidate rows included,
    // is charged to this transaction's meter, which stops within one
    // document of TRANSACTION_READ_CEILING. An explicit list over budget is
    // refused, never truncated; automatic selection over budget is refused
    // in favour of composeExportBatches, which cuts a country into budgeted
    // batches.
    const namedTaskIds = args.taskIds === undefined ? undefined : sortedUnique(args.taskIds);
    if (namedTaskIds !== undefined && namedTaskIds.length > EXPORT_BATCH_MAX_TASKS) {
      throw new Error(
        `A batch may name at most ${EXPORT_BATCH_MAX_TASKS} tasks; ${namedTaskIds.length} were named. Compose the country with exports:composeExportBatches, or name fewer tasks.`,
      );
    }
    const overBudget = (detail: string): Error =>
      new Error(
        namedTaskIds !== undefined
          ? `The named tasks exceed one export batch's budget (${detail}); name fewer tasks per batch, or compose the country with exports:composeExportBatches.`
          : `${args.countryCode}'s pi_accepted tasks exceed one export batch's budget (${detail}); compose the country into budgeted batches with exports:composeExportBatches.`,
      );
    const transaction = newMeter("transaction", TRANSACTION_READ_CEILING);
    const taskIds: string[] = [];
    const reviewDecisionIds: string[] = [];
    const acceptanceIds: string[] = [];
    const estimate = emptyBatchEstimate(args.countryCode);
    const take = async (task: Doc<"tasks"> | null, taskId: string): Promise<void> => {
      // training tasks never enter an export bundle, even when named
      // explicitly; a named task a pi has not accepted refuses the batch
      if (task?.source_context?.training?.exclude_from_exports === true) {
        return;
      }
      const refusal = exportRefusalForTask(taskId, task?.status);
      if (refusal !== null) {
        throw new Error(refusal);
      }
      // the shared authority check (also run again, per task, at freeze
      // time by prepareFreeze) computes the accepted decisions and accepted
      // acceptances a task contributes to the batch's retained history
      const measured = await measureTaskForExport(ctx, taskId, args.countryCode, transaction);
      if (!measured.ok) {
        // the first task alone reaching the ceiling is the task's own size
        if (measured.deferred && taskIds.length === 0) throw new Error(ceilingRefusal(taskId));
        if (measured.deferred) throw overBudget(`this transaction's read ceiling reached at task ${taskId}`);
        throw new Error(measured.reason);
      }
      const over = batchWouldExceed(estimate, taskIds.length, { bytes: measured.bundleBytes, rowBytes: measured.rowBytes, reads: measured.reads });
      if (over !== null) {
        throw overBudget(`${over} by task ${taskId}`);
      }
      taskIds.push(taskId);
      reviewDecisionIds.push(...measured.authority.reviewDecisionIds);
      acceptanceIds.push(...measured.authority.acceptanceIds);
      estimate.bytes += measured.bundleBytes;
      estimate.rowBytes += measured.rowBytes;
      estimate.reads = addReadCounts(estimate.reads, measured.reads);
    };

    const metered = meteredCtx(ctx, transaction);
    try {
      if (namedTaskIds !== undefined) {
        for (const taskId of namedTaskIds) {
          await take(await taskByTaskId(metered, taskId), taskId);
        }
      } else {
        // the pi acceptance layer (jb 2026-09-04): a batch takes only tasks
        // a principal investigator has accepted, never a reviewer's
        // acceptance alone. The index range is streamed one row at a time
        // (no page boundary, so rows sharing a creation time are never
        // skipped), stopping at the first task over budget
        const candidates = metered.db
          .query("tasks")
          .withIndex("by_country_status", (q: any) => q.eq("country_code", args.countryCode).eq("status", "pi_accepted"));
        for await (const task of candidates as AsyncIterable<Doc<"tasks">>) {
          await take(task, task.task_id);
        }
      }
    } catch (error) {
      if (error instanceof ReadBudgetExceeded) {
        throw overBudget(`this transaction's read ceiling reached on ${error.dimension.replace("_", " ")}`);
      }
      throw error;
    }

    if (args.supersedesExportBatchId !== undefined) {
      const earlier = await batchByExportBatchId(ctx, args.supersedesExportBatchId);
      if (earlier !== null) {
        assertReplacementCovers(earlier, taskIds, args.supersedesExportBatchId);
      }
    }

    const exportBatchId = `${args.countryCode.toLowerCase()}-convex-export-${now}`;
    await ctx.db.insert("export_batches", {
      export_batch_id: exportBatchId,
      country_code: args.countryCode,
      status: "draft",
      created_by: user._id,
      created_at: now,
      included_task_ids: taskIds,
      included_review_decision_ids: reviewDecisionIds,
      included_acceptance_ids: acceptanceIds,
      schema_version: "convex-task-layer.v0.1",
      export_format: args.exportFormat ?? "bundle",
      pow_validation_status: "not_run",
      notes: args.notes,
      supersedes_export_batch_id: args.supersedesExportBatchId,
      ...(args.openCaseScope === "full" ? { open_case_scope: "full" as const } : {}),
      estimated_bytes: estimate.bytes,
      estimated_documents: estimate.reads.documents,
      estimated_index_ranges: estimate.reads.index_ranges,
    });

    return {
      export_batch_id: exportBatchId,
      included_task_count: taskIds.length,
      included_review_decision_count: reviewDecisionIds.length,
    };
  },
});

// the acting curator for a freeze step. A caller with an identity (the
// freezeExportBatch and freezeCountryBatches actions) is checked as before;
// the scheduled freeze chain has no identity, so an internal call without
// one acts for the user id the run recorded, who must still be an active
// curator or admin (lean-storage brief section 3.1, service authority).
// Internal functions are reachable only from server code, never a client.
async function requireFreezeActor(ctx: any, userId: Id<"users"> | undefined): Promise<Doc<"users">> {
  const identity = await ctx.auth.getUserIdentity();
  if (identity !== null) {
    const caller = await requireUser(ctx, ["curator", "admin"]);
    // a caller with an identity acts only as itself
    if (userId !== undefined && userId !== caller._id) {
      throw new Error("A freeze step called with an identity may act only for that identity's own user.");
    }
    return caller;
  }
  if (userId === undefined) {
    throw new Error("Authentication required.");
  }
  const user: Doc<"users"> | null = await ctx.db.get(userId);
  if (user === null || user.status !== "active" || !(user.roles.includes("curator") || user.roles.includes("admin"))) {
    throw new Error("The curator this freeze acts for is no longer an active curator or admin; a current curator must resume it.");
  }
  return user;
}

type StoredObjectEntry = NonNullable<NonNullable<Doc<"export_batches">["pending_freeze"]>["stored_objects"]>[number];

// deletes the blobs of trail entries that no committed file references,
// skipping any already gone (an attempt's own failure path may have deleted
// them first). Runs inside a mutation, so the deletions commit or roll back
// with the batch patch that retires the trail.
async function discardTrailBlobs(
  ctx: any,
  entries: readonly StoredObjectEntry[] | undefined,
  keep: ReadonlySet<string>,
): Promise<number> {
  let discarded = 0;
  for (const entry of entries ?? []) {
    if (keep.has(entry.storage_id)) continue;
    const meta = await ctx.db.system.get(entry.storage_id);
    if (meta === null) continue;
    await ctx.storage.delete(entry.storage_id);
    discarded += 1;
  }
  return discarded;
}

// a run batch's captured membership (export_run_members, written at
// composition) must still describe the task's current export authority:
// the same authoritative decision and the same pinned evidence version and
// snapshot. Anything else means the approval that covered the run no longer
// covers this task, and the batch is refused rather than frozen.
async function assertRunMembershipCurrent(
  ctx: any,
  batch: Doc<"export_batches">,
  authorities: Map<string, TaskExportAuthority>,
): Promise<void> {
  const members: Doc<"export_run_members">[] = await ctx.db
    .query("export_run_members")
    .withIndex("by_export_batch", (q: any) => q.eq("export_batch_id", batch.export_batch_id))
    .collect();
  const memberTaskIds = sortedUnique(members.map((member) => member.task_id));
  const batchTaskIds = sortedUnique(batch.included_task_ids);
  if (memberTaskIds.length !== batchTaskIds.length || memberTaskIds.some((taskId, index) => taskId !== batchTaskIds[index])) {
    throw new Error(
      `Export batch ${batch.export_batch_id}: its tasks no longer match the membership run ${batch.export_run_id} captured; compose a new run.`,
    );
  }
  for (const member of members) {
    const current = authorities.get(member.task_id);
    if (
      current === undefined
      || current.authorityReviewDecisionId !== member.authority_review_decision_id
      || current.evidenceVersionHash !== member.evidence_version_hash
      || current.reviewSnapshotHash !== member.review_snapshot_hash
    ) {
      throw new Error(
        `Export batch ${batch.export_batch_id}: task ${member.task_id}'s export authority changed since run ${batch.export_run_id} captured it (captured decision ${member.authority_review_decision_id ?? "none"}, now ${current?.authorityReviewDecisionId ?? "none"}); compose a new run.`,
      );
    }
  }
}

// step 1 of freezing (docs/development/frozen-exports.md section 3):
// rechecks every included task's eligibility and export authority, checks
// the batch's stored membership still matches what that recheck returns
// (and, for a batch an export run composed, the authority pins the run
// captured), builds the complete bundle at this attempt's `frozen_at`, and
// records the attempt with its full manifest on the batch. Its only write is
// the final patch, so any refusal above it leaves the batch completely
// untouched. The byte budget is applied when the batch is composed or
// created (pr l1), not here.
export const prepareFreeze = internalMutation({
  // runLeaseHolder: the run-chain invocation's lease holder; required, and
  // checked against the run's lease, for a batch an export run composed
  args: { exportBatchId: v.string(), userId: v.id("users"), attemptId: v.string(), runLeaseHolder: v.optional(v.string()) },
  returns: v.object({
    manifest_hash: v.string(),
    frozen_at: v.number(),
    files: v.array(v.object({ filename: v.string(), content_type: v.string(), text: v.string() })),
  }),
  handler: async (ctx, args) => {
    await requireFreezeActor(ctx, args.userId);
    const batch = await batchByExportBatchId(ctx, args.exportBatchId);
    if (batch === null) {
      throw new Error(`Export batch not found: ${args.exportBatchId}`);
    }
    if (batch.status !== "draft") {
      throw new Error("Only draft export batches can be frozen.");
    }
    // a run's batch is frozen only by that run's chain, under its lease for
    // this batch (review of pr #149): a direct freeze would race the chain
    // and bypass the run's progress record
    if (batch.export_run_id !== undefined) {
      const run = await runByRunId(ctx, batch.export_run_id);
      if (
        args.runLeaseHolder === undefined
        || run === null
        || run.status !== "freezing"
        || run.lease?.holder !== args.runLeaseHolder
        || run.lease.export_batch_id !== batch.export_batch_id
      ) {
        throw new Error(
          `Export batch ${args.exportBatchId} belongs to export run ${batch.export_run_id}; freeze it through exports:freezeCountryBatches.`,
        );
      }
    }

    // every read below goes through the transaction meter, so a batch whose
    // rows grew past what one transaction can read is refused by name here
    // rather than aborted by Convex
    const transaction = newMeter("transaction", TRANSACTION_READ_CEILING);
    const readCtx = meteredCtx(ctx, transaction);
    const currentDecisionIds: string[] = [];
    const currentAcceptanceIds: string[] = [];
    const authorities = new Map<string, TaskExportAuthority>();
    let built: Awaited<ReturnType<typeof buildBundle>>;
    const frozenAt = Date.now();
    try {
      for (const taskId of batch.included_task_ids) {
        const authority = await assertTaskExportAuthority(readCtx, taskId);
        authorities.set(taskId, authority);
        currentDecisionIds.push(...authority.reviewDecisionIds);
        currentAcceptanceIds.push(...authority.acceptanceIds);
      }
      const storedDecisionIds = sortedUnique(batch.included_review_decision_ids);
      const storedAcceptanceIds = sortedUnique(batch.included_acceptance_ids ?? []);
      const nowDecisionIds = sortedUnique(currentDecisionIds);
      const nowAcceptanceIds = sortedUnique(currentAcceptanceIds);
      const sameMembership =
        storedDecisionIds.length === nowDecisionIds.length
        && storedDecisionIds.every((id, index) => id === nowDecisionIds[index])
        && storedAcceptanceIds.length === nowAcceptanceIds.length
        && storedAcceptanceIds.every((id, index) => id === nowAcceptanceIds[index]);
      if (!sameMembership) {
        throw new Error(
          `Export batch ${args.exportBatchId}: membership changed since it was created (its accepted review decisions or acceptances no longer match); create a new batch.`,
        );
      }
      if (batch.export_run_id !== undefined) {
        await assertRunMembershipCurrent(readCtx, batch, authorities);
      }

      built = await buildBundle(readCtx, batch, frozenAt, true);
    } catch (error) {
      if (error instanceof ReadBudgetExceeded) {
        throw new Error(
          `Export batch ${args.exportBatchId}: its recheck and bundle reads passed this transaction's read ceiling on ${error.dimension.replace("_", " ")} (its tasks' rows grew after it was created); compose or create smaller batches.`,
        );
      }
      throw error;
    }
    const bundleBytes = Object.values(built.filesByFilename).reduce((total, file) => total + file.byte_length, 0);
    if (bundleBytes > EXPORT_BATCH_BYTE_BUDGET + EXPORT_BATCH_CAPTURE_TOLERANCE) {
      throw new Error(
        `Export batch ${args.exportBatchId}: its bundle is ${bundleBytes} bytes, above the ${EXPORT_BATCH_BYTE_BUDGET}-byte budget plus the ${EXPORT_BATCH_CAPTURE_TOLERANCE}-byte capture tolerance (its tasks' rows grew after it was created); compose or create smaller batches.`,
      );
    }
    // an earlier attempt's stored-object trail is carried forward, so the
    // blobs of an attempt that died mid-freeze stay listed until this one
    // commits or fails and discards them
    const inheritedTrail = batch.pending_freeze?.stored_objects;
    await ctx.db.patch(batch._id, {
      pending_freeze: {
        attempt_id: args.attemptId,
        started_at: frozenAt,
        started_by: args.userId,
        manifest: built.manifest,
        stored_objects: inheritedTrail,
      },
    });

    const files = Object.entries(built.filesByFilename).map(([filename, file]) => ({
      filename,
      content_type: file.content_type,
      text: file.text,
    }));
    return { manifest_hash: built.manifestHash as string, frozen_at: frozenAt, files };
  },
});

const codecRecordValidator = v.object({
  name: v.literal("fflate"),
  version: v.string(),
  level: v.number(),
  header: v.object({ mtime: v.number(), filename: v.boolean() }),
});

// step 2's trail (lean-storage brief section 3.1, item 4): the action records
// every object it stores, as soon as it is stored and before it is read
// back, so an attempt that dies leaves the object listed on the batch.
// Returns false, recording nothing, when this attempt is no longer the
// batch's current one (the action then stops and discards its own blobs).
export const recordStoredObject = internalMutation({
  args: {
    exportBatchId: v.string(),
    attemptId: v.string(),
    userId: v.optional(v.id("users")),
    filename: v.string(),
    storageId: v.id("_storage"),
    sha256: v.string(),
    byteLength: v.number(),
    storedSha256: v.string(),
    storedByteLength: v.number(),
    codec: codecRecordValidator,
  },
  returns: v.boolean(),
  handler: async (ctx, args) => {
    await requireFreezeActor(ctx, args.userId);
    const batch = await batchByExportBatchId(ctx, args.exportBatchId);
    if (batch === null || batch.status !== "draft" || batch.pending_freeze?.attempt_id !== args.attemptId) {
      return false;
    }
    const entry: StoredObjectEntry = {
      attempt_id: args.attemptId,
      filename: args.filename,
      object_key: storedObjectKey(args.sha256, args.codec),
      storage_id: args.storageId,
      sha256: args.sha256,
      byte_length: args.byteLength,
      stored_sha256: args.storedSha256,
      stored_byte_length: args.storedByteLength,
      codec_id: codecId(args.codec),
      recorded_at: Date.now(),
    };
    await ctx.db.patch(batch._id, {
      pending_freeze: {
        ...batch.pending_freeze,
        stored_objects: [...(batch.pending_freeze.stored_objects ?? []), entry],
      },
    });
    return true;
  },
});

// step 3 of freezing: requires the batch still draft with this attempt
// current, rebuilds the bundle from the current rows at the same
// `frozen_at`, and refuses if any file (or the manifest as a whole) no
// longer matches what prepareFreeze captured, i.e. a row changed while the
// action was storing blobs. On success, commits the frozen batch, moves
// every included task to exported, and marks a superseded predecessor.
// the result completeFreeze returned when `attemptId` committed the batch,
// or null when that attempt did not (or has not yet) committed. Read by the
// idempotent path in completeFreeze and by freezeAttemptOutcome.
function committedFreezeResult(
  batch: Doc<"export_batches">,
  attemptId: string,
): { export_batch_id: string; status: "frozen"; manifest_hash: string; frozen_at: number; file_count: number } | null {
  if (
    batch.frozen_by_attempt_id !== attemptId
    || batch.frozen_files === undefined
    || batch.manifest_hash === undefined
    || batch.frozen_at === undefined
  ) {
    return null;
  }
  return {
    export_batch_id: batch.export_batch_id,
    status: "frozen" as const,
    manifest_hash: batch.manifest_hash,
    frozen_at: batch.frozen_at,
    file_count: batch.frozen_files.length,
  };
}

// whether a freeze attempt committed: the action asks this before deleting
// the blobs an attempt stored, because a failed completeFreeze call has an
// ambiguous outcome (a rejected transaction, or a committed one whose
// response was lost), and the bytes of a committed freeze must never be
// deleted. Withdrawal and supersession keep `frozen_by_attempt_id`, so a
// batch that commits and is then withdrawn still answers committed.
export const freezeAttemptOutcome = internalQuery({
  args: { exportBatchId: v.string(), attemptId: v.string(), userId: v.optional(v.id("users")) },
  returns: v.union(
    v.null(),
    v.object({
      export_batch_id: v.string(),
      status: v.literal("frozen"),
      manifest_hash: v.string(),
      frozen_at: v.number(),
      file_count: v.number(),
    }),
  ),
  handler: async (ctx, args) => {
    await requireFreezeActor(ctx, args.userId);
    const batch = await batchByExportBatchId(ctx, args.exportBatchId);
    if (batch === null) {
      return null;
    }
    return committedFreezeResult(batch, args.attemptId);
  },
});

export const completeFreeze = internalMutation({
  args: {
    exportBatchId: v.string(),
    attemptId: v.string(),
    userId: v.id("users"),
    storedFiles: v.array(
      v.object({
        filename: v.string(),
        storageId: v.id("_storage"),
        sha256: v.string(),
        byteLength: v.number(),
        contentType: v.string(),
        // the stored encoding (pr l1): absent means plain bytes were stored
        encoding: v.optional(v.literal("gzip")),
        storedSha256: v.optional(v.string()),
        storedByteLength: v.optional(v.number()),
        codec: v.optional(codecRecordValidator),
      }),
    ),
  },
  returns: v.object({
    export_batch_id: v.string(),
    status: v.literal("frozen"),
    manifest_hash: v.string(),
    frozen_at: v.number(),
    file_count: v.number(),
  }),
  handler: async (ctx, args) => {
    const user = await requireFreezeActor(ctx, args.userId);
    const batch = await batchByExportBatchId(ctx, args.exportBatchId);
    if (batch === null) {
      throw new Error(`Export batch not found: ${args.exportBatchId}`);
    }
    // idempotent completion: a retry of an attempt that already committed
    // (the action lost the response of its first call) returns the same
    // result rather than refusing, so the action can settle without deleting
    // the bytes that attempt stored
    const committed = committedFreezeResult(batch, args.attemptId);
    if (committed !== null) {
      return committed;
    }
    if (batch.status !== "draft" || batch.pending_freeze === undefined || batch.pending_freeze.attempt_id !== args.attemptId) {
      throw new Error(
        `Export batch ${args.exportBatchId}: this freeze attempt is no longer current (a later attempt, or a status change, superseded it).`,
      );
    }

    const pendingManifest = batch.pending_freeze.manifest as Record<string, unknown>;
    const frozenAt = batch.pending_freeze.started_at;
    const trail = batch.pending_freeze.stored_objects;

    // a fresh rebuild, compared file by file to the manifest captured at
    // prepare time: any difference means a row changed between capture and
    // completion, and the freeze must refuse rather than commit bytes the
    // current rows no longer match
    const rebuilt = await buildBundle(ctx, batch, frozenAt, true);
    const pendingFiles = (pendingManifest.files as Array<{ filename: string; sha256: string; byte_length: number }>) ?? [];
    for (const entry of pendingFiles) {
      const current = rebuilt.filesByFilename[entry.filename];
      if (current === undefined || current.sha256 !== entry.sha256 || current.byte_length !== entry.byte_length) {
        throw new Error(
          `Export batch ${args.exportBatchId}: ${entry.filename} changed between freeze capture and completion (captured sha256 ${entry.sha256}, now ${current?.sha256 ?? "missing"}).`,
        );
      }
    }
    if (rebuilt.manifestHash !== pendingManifest.manifest_hash) {
      throw new Error(`Export batch ${args.exportBatchId}: the export manifest changed between freeze capture and completion.`);
    }

    // the stored files must be exactly the bundle's files (review of pr
    // #149): one per file, each with the plain hash and length the capture
    // recorded (the rebuild above reproduced them, export_manifest.json
    // included), each gzip-encoded, and each a blob this attempt recorded
    // on its own trail with the same four values and codec
    const expectedNames = Object.keys(rebuilt.filesByFilename);
    const storedNames = new Set(args.storedFiles.map((file) => file.filename));
    if (args.storedFiles.length !== expectedNames.length || storedNames.size !== expectedNames.length) {
      throw new Error(
        `Export batch ${args.exportBatchId}: completion names ${args.storedFiles.length} stored files, but the bundle has ${expectedNames.length} distinct files.`,
      );
    }
    for (const file of args.storedFiles) {
      const expected = rebuilt.filesByFilename[file.filename];
      if (expected === undefined || expected.sha256 !== file.sha256 || expected.byte_length !== file.byteLength) {
        throw new Error(
          `Export batch ${args.exportBatchId}: stored file ${file.filename} does not match the captured bundle (sha256 ${file.sha256}, ${file.byteLength} bytes).`,
        );
      }
      if (file.encoding !== "gzip" || file.storedSha256 === undefined || file.storedByteLength === undefined || file.codec === undefined) {
        throw new Error(
          `Export batch ${args.exportBatchId}: stored file ${file.filename} lacks its gzip encoding, stored hash, stored length, or codec record.`,
        );
      }
      const recorded = (trail ?? []).find((entry) => entry.storage_id === file.storageId && entry.attempt_id === args.attemptId);
      if (
        recorded === undefined
        || recorded.filename !== file.filename
        || recorded.sha256 !== file.sha256
        || recorded.byte_length !== file.byteLength
        || recorded.stored_sha256 !== file.storedSha256
        || recorded.stored_byte_length !== file.storedByteLength
        || recorded.codec_id !== codecId(file.codec)
      ) {
        throw new Error(
          `Export batch ${args.exportBatchId}: stored file ${file.filename} (${file.storageId}) is not on this attempt's stored-object trail with the same values.`,
        );
      }
    }

    // the predecessor is rechecked in this transaction, before any write:
    // it must still be the frozen, stored, same-country batch this one
    // covers, and nothing else may have withdrawn or superseded it since
    // creation. A refusal here leaves this batch draft, exactly like any
    // other completion refusal.
    let earlier: Doc<"export_batches"> | null = null;
    if (batch.supersedes_export_batch_id !== undefined) {
      earlier = await batchByExportBatchId(ctx, batch.supersedes_export_batch_id);
      if (earlier === null) {
        throw new Error(`Export batch ${args.exportBatchId}: the batch it supersedes, ${batch.supersedes_export_batch_id}, no longer exists.`);
      }
      if (earlier.status !== "frozen" || earlier.frozen_files === undefined || earlier.superseded_by_export_batch_id !== undefined) {
        throw new Error(
          `Export batch ${args.exportBatchId}: the batch it supersedes, ${batch.supersedes_export_batch_id}, is now ${earlier.status}${earlier.superseded_by_export_batch_id !== undefined ? ` (by ${earlier.superseded_by_export_batch_id})` : ""} and can no longer be superseded; create a new batch without supersedesExportBatchId.`,
        );
      }
      if (earlier.country_code !== batch.country_code) {
        throw new Error(
          `Export batch ${args.exportBatchId}: the batch it supersedes, ${batch.supersedes_export_batch_id}, is a ${earlier.country_code} batch.`,
        );
      }
      assertReplacementCovers(earlier, batch.included_task_ids, batch.supersedes_export_batch_id);
    }

    const now = Date.now();
    const actorRole = chooseActorRole(user, ["curator", "admin"]);
    await ctx.db.patch(batch._id, {
      status: "frozen",
      frozen_at: frozenAt,
      freeze_completed_at: now,
      frozen_by_attempt_id: args.attemptId,
      bundle_contract: BUNDLE_CONTRACT,
      manifest_hash: pendingManifest.manifest_hash as string,
      frozen_files: args.storedFiles.map((file) => ({
        filename: file.filename,
        storage_id: file.storageId,
        sha256: file.sha256,
        byte_length: file.byteLength,
        content_type: file.contentType,
        encoding: file.encoding,
        stored_sha256: file.storedSha256,
        stored_byte_length: file.storedByteLength,
        codec: file.codec,
      })),
      pending_freeze: undefined,
    });
    // the committed files are the batch's bytes now; every other object on
    // the trail belongs to an attempt that died or was replaced
    await discardTrailBlobs(ctx, trail, new Set(args.storedFiles.map((file) => file.storageId as string)));

    for (const taskId of batch.included_task_ids) {
      const task = await taskByTaskId(ctx, taskId);
      if (task === null) {
        continue;
      }
      // the exported transition stays at freeze completion (ruling 12)
      await ctx.db.patch(task._id, {
        status: "exported",
        updated_at: now,
        last_event_at: now,
        last_export_batch_id: args.exportBatchId,
        last_exported_at: now,
      });
      await appendTaskEvent(ctx, {
        taskId,
        eventType: "exported",
        actorUserId: args.userId,
        actorRole,
        previousStatus: task.status,
        newStatus: "exported",
        exportBatchId: args.exportBatchId,
      });
    }

    if (earlier !== null) {
      await ctx.db.patch(earlier._id, {
        status: "superseded",
        superseded_by_export_batch_id: args.exportBatchId,
        superseded_at: now,
      });
    }

    // a run's progress is recorded in the transaction that freezes its
    // batch, so a lost settle cannot undercount it (review of pr #149)
    if (batch.export_run_id !== undefined) {
      const run = await runByRunId(ctx, batch.export_run_id);
      if (run !== null) {
        await ctx.db.patch(run._id, { frozen_batch_count: run.frozen_batch_count + 1 });
      }
    }

    return {
      export_batch_id: args.exportBatchId,
      status: "frozen" as const,
      manifest_hash: pendingManifest.manifest_hash as string,
      frozen_at: frozenAt,
      file_count: args.storedFiles.length,
    };
  },
});

// step 4 of freezing: records why an attempt failed and clears it, but only
// when the batch is still draft and no later attempt has since taken over
// `pending_freeze` (an older attempt's belated failure must not clobber a
// newer, still-current one). When prepareFreeze itself refused before
// writing anything, `pending_freeze` is simply absent, and this still
// records the failure. The attempt's own blobs were deleted by the action;
// any carried-forward trail of earlier attempts is discarded here.
export const recordFreezeFailure = internalMutation({
  args: { exportBatchId: v.string(), attemptId: v.string(), reason: v.string(), userId: v.optional(v.id("users")) },
  returns: v.null(),
  handler: async (ctx, args) => {
    await requireFreezeActor(ctx, args.userId);
    const batch = await batchByExportBatchId(ctx, args.exportBatchId);
    if (batch === null || batch.status !== "draft") {
      return null;
    }
    if (batch.pending_freeze !== undefined && batch.pending_freeze.attempt_id !== args.attemptId) {
      return null;
    }
    await discardTrailBlobs(ctx, batch.pending_freeze?.stored_objects, new Set());
    await ctx.db.patch(batch._id, {
      pending_freeze: undefined,
      last_freeze_failure: { attempt_id: args.attemptId, at: Date.now(), reason: args.reason },
    });
    return null;
  },
});

// freezes one batch: prepareFreeze, then every file gzip-compressed under the
// pinned codec, stored, recorded on the trail, read back, and verified on
// all four values (stored sha256 and length, then plain sha256 and length
// after decoding), then completeFreeze. Any definite failure deletes the
// blobs this attempt stored and records why, leaving the batch exactly as
// it was; a completion whose outcome is ambiguous keeps every blob. Shared
// by the freezeExportBatch action and the scheduled run chain.
type FreezeResult = { export_batch_id: string; status: "frozen"; manifest_hash: string; frozen_at: number; file_count: number };

type StoredFile = {
  filename: string;
  storageId: Id<"_storage">;
  sha256: string;
  byteLength: number;
  contentType: string;
  encoding: "gzip";
  storedSha256: string;
  storedByteLength: number;
  codec: CodecRecord;
};

async function deleteBlobsQuietly(ctx: any, storageIds: readonly Id<"_storage">[]): Promise<void> {
  for (const storageId of storageIds) {
    try {
      await ctx.storage.delete(storageId);
    } catch {
      // already gone: a completing or failing attempt may have discarded it
    }
  }
}

async function freezeBatchCore(
  ctx: any,
  exportBatchId: string,
  userId: Id<"users">,
  run?: { holder: string; renewLease: () => Promise<void> },
): Promise<FreezeResult> {
  const attemptId = crypto.randomUUID();
  const renewLease = run?.renewLease;

  let prepared: { manifest_hash: string; frozen_at: number; files: { filename: string; content_type: string; text: string }[] };
  try {
    prepared = await ctx.runMutation(internal.exports.prepareFreeze, {
      exportBatchId,
      userId,
      attemptId,
      runLeaseHolder: run?.holder,
    });
  } catch (error) {
    await ctx.runMutation(internal.exports.recordFreezeFailure, { exportBatchId, attemptId, userId, reason: errorMessage(error) });
    throw error;
  }

  const storedFiles: StoredFile[] = [];
  // every blob this attempt stores, whether or not it goes on to verify;
  // a file that fails its own read-back check was still stored and must
  // still be deleted on the way out
  const allStorageIds: Id<"_storage">[] = [];
  try {
    if (renewLease !== undefined) await renewLease();
    for (const file of prepared.files) {
      const plain = utf8Bytes(file.text);
      const expected = {
        sha256: sha256(file.text),
        byte_length: plain.length,
        stored_sha256: "",
        stored_byte_length: 0,
      };
      const gzipped = gzipBundleFile(plain);
      expected.stored_sha256 = await sha256Hex(gzipped);
      expected.stored_byte_length = gzipped.length;
      const storageId: Id<"_storage"> = await ctx.storage.store(new Blob([gzipped as Uint8Array<ArrayBuffer>], { type: "application/gzip" }));
      allStorageIds.push(storageId);
      const current: boolean = await ctx.runMutation(internal.exports.recordStoredObject, {
        exportBatchId,
        attemptId,
        userId,
        filename: file.filename,
        storageId,
        sha256: expected.sha256,
        byteLength: expected.byte_length,
        storedSha256: expected.stored_sha256,
        storedByteLength: expected.stored_byte_length,
        codec: BUNDLE_CODEC,
      });
      if (!current) {
        throw new Error(
          `Export batch ${exportBatchId}: this freeze attempt is no longer current (a later attempt, or a status change, superseded it).`,
        );
      }
      const blob = await ctx.storage.get(storageId);
      if (blob === null) {
        throw new Error(`Stored file ${file.filename} could not be read back from storage.`);
      }
      const bytes = new Uint8Array(await blob.arrayBuffer());
      try {
        await verifyStoredFile(`Stored file ${file.filename}`, bytes, expected);
      } catch (error) {
        throw new Error(`Stored file ${file.filename} did not verify on read-back: ${errorMessage(error)}`);
      }
      storedFiles.push({
        filename: file.filename,
        storageId,
        sha256: expected.sha256,
        byteLength: expected.byte_length,
        contentType: file.content_type,
        encoding: "gzip",
        storedSha256: expected.stored_sha256,
        storedByteLength: expected.stored_byte_length,
        codec: BUNDLE_CODEC,
      });
    }
    if (renewLease !== undefined) await renewLease();
  } catch (error) {
    await deleteBlobsQuietly(ctx, allStorageIds);
    await ctx.runMutation(internal.exports.recordFreezeFailure, { exportBatchId, attemptId, userId, reason: errorMessage(error) });
    throw error;
  }

  try {
    const completed: FreezeResult = await ctx.runMutation(internal.exports.completeFreeze, {
      exportBatchId,
      attemptId,
      userId,
      storedFiles,
    });
    return completed;
  } catch (error) {
    // a failed call is ambiguous: the transaction may have been rejected,
    // or it may have committed and only its response been lost. Only a
    // batch that answers "not committed by this attempt" has its blobs
    // deleted; a committed one returns its result, and an outcome that
    // cannot be established keeps every blob and says so.
    let outcome: FreezeResult | null;
    try {
      outcome = await ctx.runQuery(internal.exports.freezeAttemptOutcome, { exportBatchId, attemptId, userId });
    } catch (probeError) {
      throw new Error(
        `Export batch ${exportBatchId}: freeze completion failed (${errorMessage(error)}) and its outcome could not be established (${errorMessage(probeError)}); the ${storedFiles.length} stored blobs were kept (${storedFiles.map((stored) => stored.storageId).join(", ")}). Reconcile the batch before retrying.`,
      );
    }
    if (outcome !== null) {
      return outcome;
    }
    await deleteBlobsQuietly(ctx, storedFiles.map((stored) => stored.storageId));
    await ctx.runMutation(internal.exports.recordFreezeFailure, { exportBatchId, attemptId, userId, reason: errorMessage(error) });
    throw error;
  }
}

// freezeExportBatch: freezes one named draft batch now, as the calling
// curator (docs/development/frozen-exports.md section 3). A country's
// composed run is frozen through freezeCountryBatches instead.
export const freezeExportBatch = action({
  args: { exportBatchId: v.string() },
  returns: v.object({
    export_batch_id: v.string(),
    status: v.literal("frozen"),
    manifest_hash: v.string(),
    frozen_at: v.number(),
    file_count: v.number(),
  }),
  // an explicit return type, as on getExportBundle: the handler's own
  // return expressions reach `internal.exports`, which includes this action
  handler: async (ctx, args): Promise<FreezeResult> => {
    // an action has no ctx.db, so the role check runs through an internal
    // query that shares the caller's ctx.auth; every internal mutation this
    // action drives re-checks the role itself too (defence in depth)
    const user: Doc<"users"> = await ctx.runQuery(internal.exports.requireActingUser, {});
    // a batch an export run composed is frozen only by that run's chain
    // (review of pr #149); refused before any attempt is recorded on it
    const batch: Doc<"export_batches"> | null = await ctx.runQuery(internal.exports.getExportBatchRow, {
      exportBatchId: args.exportBatchId,
    });
    if (batch?.export_run_id !== undefined) {
      throw new Error(
        `Export batch ${args.exportBatchId} belongs to export run ${batch.export_run_id}; freeze it through exports:freezeCountryBatches.`,
      );
    }
    return await freezeBatchCore(ctx, args.exportBatchId, user._id);
  },
});

// the role check `freezeExportBatch` and `getExportBundle` run on the
// caller: an action has no ctx.db of its own, so this internal query does
// the check (sharing the action's ctx.auth) and hands back the user doc.
export const requireActingUser = internalQuery({
  args: {},
  returns: userDoc,
  handler: async (ctx) => {
    return await requireUser(ctx, ["curator", "admin"]);
  },
});

// the batch row itself, for the getExportBundle action (which has no direct
// db access): status, frozen_files, and the withdrawal/supersession fields
// disposition needs.
export const getExportBatchRow = internalQuery({
  args: { exportBatchId: v.string() },
  returns: v.union(v.null(), exportBatchDoc),
  handler: async (ctx, args) => {
    await requireUser(ctx, ["curator", "admin"]);
    return await batchByExportBatchId(ctx, args.exportBatchId);
  },
});

// the live preview for a draft batch, or for a batch frozen before this
// change (no stored bytes): rebuilt from the current rows, carrying the
// batch's own `frozen_at` (undefined for a draft) and never a manifest_hash.
export const buildDraftBundle = internalQuery({
  args: { exportBatchId: v.string() },
  returns: v.object({ manifest: v.any(), files: v.any() }),
  handler: async (ctx, args) => {
    await requireUser(ctx, ["curator", "admin"]);
    const batch = await batchByExportBatchId(ctx, args.exportBatchId);
    if (batch === null) {
      throw new Error(`Export batch not found: ${args.exportBatchId}`);
    }
    const built = await buildBundle(ctx, batch, batch.frozen_at, false);
    return { manifest: built.manifest, files: flattenFiles(built.filesByFilename) };
  },
});

const exportBundleFiles = v.object({
  export_manifest_json: v.string(),
  tasks_jsonl: v.string(),
  task_events_jsonl: v.string(),
  evidence_drafts_jsonl: v.string(),
  historical_claims_jsonl: v.string(),
  review_decisions_jsonl: v.string(),
  site_occupancies_jsonl: v.string(),
  derived_target_year_states_jsonl: v.string(),
  derived_year_locations_jsonl: v.string(),
  derived_target_year_functions_jsonl: v.string(),
  derived_state_events_jsonl: v.string(),
  site_evidence_wide_csv: v.string(),
  evidence_versions_jsonl: v.string(),
  evidence_head_changes_jsonl: v.string(),
  task_acceptances_jsonl: v.string(),
  review_snapshots_jsonl: v.string(),
  // pow-export-bundle.v2; absent for a batch stored under v1, whose
  // manifest does not declare them
  place_year_states_jsonl: v.optional(v.string()),
  community_use_links_jsonl: v.optional(v.string()),
  place_links_jsonl: v.optional(v.string()),
  place_registry_jsonl: v.optional(v.string()),
  // a full export's open cases
  open_cases_jsonl: v.optional(v.string()),
});

// getExportBundle: an action returning the manifest, the sixteen files as
// text, and a disposition describing how they were served. A batch with
// stored bytes (frozen, withdrawn, or superseded) is read from storage and
// verified byte-for-byte against `frozen_files` and its own manifest_hash,
// and never rebuilt from rows. A draft batch, or a batch frozen before this
// change (no stored bytes), is served as a live, unverified preview.
type ExportBundleDisposition = {
  status: Infer<typeof exportBatchStatus>;
  stored_bytes: boolean;
  verified: boolean;
  processing_allowed: boolean;
  withdrawn_at?: number;
  withdrawn_by?: Id<"users">;
  withdrawal_reason?: string;
  open_cases_withheld?: string;
  superseded_by_export_batch_id?: string;
  superseded_at?: number;
  legacy_unfrozen_bytes?: boolean;
};

type ExportBundleResult = {
  export_manifest: unknown;
  files: Infer<typeof exportBundleFiles>;
  disposition: ExportBundleDisposition;
};

// a frozen batch's stored members against its manifest's files[]: every
// declared file is stored with the declared sha256 and byte length, and
// nothing but the manifest itself is stored undeclared
export function assertStoredMembersMatchManifest(
  exportBatchId: string,
  manifest: Record<string, unknown>,
  stored: readonly { filename: string; sha256: string; byte_length: number }[],
): void {
  const declared = Array.isArray(manifest.files) ? (manifest.files as { filename?: unknown; sha256?: unknown; byte_length?: unknown }[]) : [];
  const byName = new Map(stored.map((entry) => [entry.filename, entry]));
  for (const file of declared) {
    const name = typeof file.filename === "string" ? file.filename : "";
    const entry = byName.get(name);
    if (entry === undefined) {
      throw new Error(`Export batch ${exportBatchId}: the manifest declares ${name || "a file with no name"}, which is not stored.`);
    }
    if (entry.sha256 !== file.sha256 || entry.byte_length !== file.byte_length) {
      throw new Error(`Export batch ${exportBatchId}: stored file ${name} does not match the hash and length its manifest declares.`);
    }
  }
  const names = new Set(declared.map((file) => file.filename));
  for (const entry of stored) {
    if (entry.filename !== "export_manifest.json" && !names.has(entry.filename)) {
      throw new Error(`Export batch ${exportBatchId}: stored file ${entry.filename} is not declared in its manifest.`);
    }
  }
}

// the members a stored bundle must hold under the contract it was frozen
// under: the manifest and every content file that contract names, each
// once. null for a contract this reader does not know
export function requiredBundleMembers(contract: unknown, openCaseScope?: unknown): string[] | null {
  // open_cases.jsonl is a member of a full export only (open_case_scope "full")
  const content = Object.keys(FILE_CONTENT_TYPES).filter((name) => name !== "open_cases.jsonl" || openCaseScope === "full");
  if (contract === "pow-export-bundle.v1") return ["export_manifest.json", ...content.filter((name) => !V2_PLACE_FILENAMES.has(name))].sort();
  if (contract === "pow-export-bundle.v2") return ["export_manifest.json", ...content].sort();
  return null;
}

// a frozen batch's manifest and stored members against the contract it
// pins: every member the contract requires is declared (the manifest
// itself aside) and stored exactly once, and nothing else is declared or
// stored, so a manifest and storage list that agree in leaving a member out
// are refused rather than certified
export function assertContractMembers(
  exportBatchId: string,
  contract: unknown,
  manifest: Record<string, unknown>,
  stored: readonly { filename: string }[],
): void {
  const required = requiredBundleMembers(contract, manifest.open_case_scope);
  if (required === null) {
    throw new Error(`Export batch ${exportBatchId}: bundle contract ${String(contract)} is not one this reader verifies.`);
  }
  const declared = (Array.isArray(manifest.files) ? (manifest.files as { filename?: unknown }[]) : []).map((file) => String(file.filename));
  const tally = (names: readonly string[]) => {
    const counts = new Map<string, number>();
    for (const name of names) counts.set(name, (counts.get(name) ?? 0) + 1);
    return counts;
  };
  const lists: [string, Map<string, number>, readonly string[]][] = [
    ["declared in its manifest", tally(declared), required.filter((name) => name !== "export_manifest.json")],
    ["stored", tally(stored.map((entry) => entry.filename)), required],
  ];
  for (const [where, counts, expected] of lists) {
    for (const name of expected) {
      const count = counts.get(name) ?? 0;
      if (count === 0) throw new Error(`Export batch ${exportBatchId}: ${String(contract)} requires ${name}, which is not ${where}.`);
      if (count > 1) throw new Error(`Export batch ${exportBatchId}: ${name} is ${where} ${count} times; ${String(contract)} holds it once.`);
    }
    for (const name of [...counts.keys()].sort()) {
      if (!expected.includes(name)) throw new Error(`Export batch ${exportBatchId}: ${name} is ${where}, but ${String(contract)} has no such member.`);
    }
  }
}

// the frozen open-case rows: each row's case serial and what it already reflects
type FrozenOpenCaseRow = { serial: number | null; masked: boolean; jittered: boolean };
export function parseOpenCaseRows(text: string): FrozenOpenCaseRow[] {
  const out: FrozenOpenCaseRow[] = [];
  for (const line of text.split("\n")) {
    if (!line.trim()) continue;
    let row: Record<string, unknown>;
    try { row = JSON.parse(line) as Record<string, unknown>; } catch { out.push({ serial: null, masked: false, jittered: false }); continue; }
    const m = /^oc-([1-9][0-9]*)$/.exec(String(row.case_id ?? ""));
    const requests = Array.isArray(row.community_requests) ? row.community_requests : [];
    out.push({ serial: m ? Number(m[1]) : null, masked: row.name === null, jittered: requests.includes("jitter") });
  }
  return out;
}
// how many frozen rows a request applied now covers and the row does not
// already reflect: a remove always; a mask on a named row; a jitter on a row
// not generalised. a row that cannot be read counts as covered (fails closed)
export function frozenOpenCasesCovered(rows: readonly FrozenOpenCaseRow[], coverage: readonly { case_serial: number; kinds: string[] }[]): number {
  const kindsBy = new Map(coverage.map((c) => [c.case_serial, new Set(c.kinds)]));
  let n = 0;
  for (const r of rows) {
    if (r.serial === null) { n += 1; continue; }
    const k = kindsBy.get(r.serial);
    if (!k) continue;
    if (k.has("remove") || (k.has("mask") && !r.masked) || (k.has("jitter") && !r.jittered)) n += 1;
  }
  return n;
}
// the community requests applied now to each named case (by its serial, or
// its source reference across a re-import)
export const openCaseRequestsNow = internalQuery({
  args: { serials: v.array(v.number()) },
  returns: v.array(v.object({ case_serial: v.number(), kinds: v.array(v.string()) })),
  handler: async (ctx, args) => {
    if (args.serials.length > 20000) throw new Error("Too many open cases to check at once.");
    const requests: CommunityRequest[] = (await ctx.db.query("open_case_requests").withIndex("by_state", (q) => q.eq("state", "applied")).collect()).map((r) => ({ kind: r.kind, case_serial: r.case_serial ?? null, source_ref: r.source_ref ?? null }));
    if (!requests.length) return [];
    const out: { case_serial: number; kinds: string[] }[] = [];
    for (const serial of new Set(args.serials)) {
      const c = await ctx.db.query("open_cases").withIndex("by_serial", (q) => q.eq("case_serial", serial)).unique();
      const kinds = requestsFor({ case_serial: serial, source_ref: c?.source_ref ?? null }, requests);
      if (kinds.size) out.push({ case_serial: serial, kinds: [...kinds].sort() });
    }
    return out;
  },
});

export const getExportBundle = action({
  args: { exportBatchId: v.string() },
  returns: v.object({
    export_manifest: v.any(),
    files: exportBundleFiles,
    disposition: v.object({
      status: exportBatchStatus,
      stored_bytes: v.boolean(),
      verified: v.boolean(),
      processing_allowed: v.boolean(),
      withdrawn_at: v.optional(v.number()),
      withdrawn_by: v.optional(v.id("users")),
      withdrawal_reason: v.optional(v.string()),
      // a frozen open_cases.jsonl that a community request applied since the
      // freeze covers is not served (open cases only; the rest is unchanged)
      open_cases_withheld: v.optional(v.string()),
      superseded_by_export_batch_id: v.optional(v.string()),
      superseded_at: v.optional(v.number()),
      legacy_unfrozen_bytes: v.optional(v.boolean()),
    }),
  }),
  // an explicit return-type annotation is required here: without one,
  // inferring the handler's return type walks through the same-module
  // internal.exports.* function references this handler calls, which in
  // turn requires the whole module's own type (the very thing being
  // inferred) and typescript refuses the cycle
  handler: async (ctx, args): Promise<ExportBundleResult> => {
    // an action has no ctx.db; getExportBatchRow re-checks the role itself
    await ctx.runQuery(internal.exports.requireActingUser, {});
    const batch: Doc<"export_batches"> | null = await ctx.runQuery(internal.exports.getExportBatchRow, {
      exportBatchId: args.exportBatchId,
    });
    if (batch === null) {
      throw new Error(`Export batch not found: ${args.exportBatchId}`);
    }

    if (batch.frozen_files !== undefined) {
      const filesByFilename: Record<string, string> = {};
      for (const entry of batch.frozen_files) {
        const blob = await ctx.storage.get(entry.storage_id);
        if (blob === null) {
          throw new Error(`Export batch ${args.exportBatchId}: stored file ${entry.filename} is missing from storage.`);
        }
        const bytes = new Uint8Array(await blob.arrayBuffer());
        if (entry.encoding === "gzip") {
          // pr l1: stored gzip bytes verify on all four values, stored
          // sha256 and length first, then plain sha256 and length after
          // decoding; the plain bytes are what the bundle contract hashes
          if (entry.stored_sha256 === undefined || entry.stored_byte_length === undefined || entry.codec === undefined) {
            throw new Error(
              `Export batch ${args.exportBatchId}: stored file ${entry.filename} is gzip-encoded but lacks its stored hash, stored length, or codec record.`,
            );
          }
          const plain = await verifyStoredFile(`Export batch ${args.exportBatchId}: stored file ${entry.filename}`, bytes, {
            sha256: entry.sha256,
            byte_length: entry.byte_length,
            stored_sha256: entry.stored_sha256,
            stored_byte_length: entry.stored_byte_length,
          });
          filesByFilename[entry.filename] = new TextDecoder().decode(plain);
          continue;
        }
        // a batch frozen before pr l1 stored plain bytes, verified as then
        const actualSha256 = await sha256Hex(bytes);
        if (actualSha256 !== entry.sha256 || bytes.length !== entry.byte_length) {
          throw new Error(
            `Export batch ${args.exportBatchId}: stored file ${entry.filename} failed verification (expected sha256 ${entry.sha256} and ${entry.byte_length} bytes, got ${actualSha256} and ${bytes.length} bytes).`,
          );
        }
        filesByFilename[entry.filename] = new TextDecoder().decode(bytes);
      }

      const manifestText = filesByFilename["export_manifest.json"];
      let manifestParsed: unknown;
      try {
        manifestParsed = manifestText === undefined ? undefined : JSON.parse(manifestText);
      } catch {
        manifestParsed = undefined;
      }
      if (typeof manifestParsed !== "object" || manifestParsed === null || Array.isArray(manifestParsed)) {
        throw new Error(`Export batch ${args.exportBatchId}: export_manifest.json does not parse to an object.`);
      }
      const manifestRecord = manifestParsed as Record<string, unknown>;
      const { manifest_hash: storedHash, ...withoutHash } = manifestRecord;
      const reproduced = objectHash(withoutUndefined(withoutHash));
      if (typeof storedHash !== "string" || reproduced !== storedHash) {
        throw new Error(
          `Export batch ${args.exportBatchId}: export_manifest.json manifest_hash does not reproduce (stored ${String(storedHash)}, recomputed ${reproduced}).`,
        );
      }

      // the manifest is the one this batch froze: its hash and contract are
      // the batch's own pins, so a replaced manifest is refused even when it
      // reproduces its own hash
      if (batch.manifest_hash !== undefined && storedHash !== batch.manifest_hash) {
        throw new Error(
          `Export batch ${args.exportBatchId}: export_manifest.json carries manifest_hash ${storedHash}, but the batch froze ${batch.manifest_hash}.`,
        );
      }
      if (batch.bundle_contract !== undefined && manifestRecord.bundle_contract !== batch.bundle_contract) {
        throw new Error(
          `Export batch ${args.exportBatchId}: export_manifest.json declares bundle contract ${String(manifestRecord.bundle_contract)}, but the batch froze ${batch.bundle_contract}.`,
        );
      }

      // the stored members are exactly the files the manifest declares,
      // each with its declared hash and length: a missing or undeclared
      // member is refused rather than certified
      assertStoredMembersMatchManifest(args.exportBatchId, manifestRecord, batch.frozen_files);

      // and they hold exactly the members the pinned contract requires,
      // each once, so a manifest and storage list that agree in leaving a
      // member out are refused too
      assertContractMembers(args.exportBatchId, batch.bundle_contract ?? manifestRecord.bundle_contract, manifestRecord, batch.frozen_files);

      // a community request applied since the freeze (remove, mask or
      // jitter) holds on a frozen bundle too: the open-case member is then
      // not served, and the bundle is not for processing until it is exported again
      let openCasesWithheld: string | undefined;
      if (filesByFilename[OPEN_CASES_FILENAME] !== undefined) {
        const rows = parseOpenCaseRows(filesByFilename[OPEN_CASES_FILENAME]);
        const coverage: { case_serial: number; kinds: string[] }[] = await ctx.runQuery(internal.exports.openCaseRequestsNow, { serials: rows.map((r) => r.serial).filter((s): s is number => s !== null) });
        const covered = frozenOpenCasesCovered(rows, coverage);
        if (covered > 0) openCasesWithheld = `A community request applied since this bundle froze covers ${covered} of its open cases; export again for a current open_cases.jsonl.`;
      }

      // a stored bundle is served as stored: a file its manifest does not
      // declare (the v2 place files of a v1 batch) is left out rather than
      // served empty, so materialising it adds no undeclared file
      const flat: Record<string, string> = {};
      for (const [filename, key] of Object.entries(FILE_KEYS)) {
        if ((V2_PLACE_FILENAMES.has(filename) || filename === OPEN_CASES_FILENAME) && filesByFilename[filename] === undefined) continue;
        if (filename === OPEN_CASES_FILENAME && openCasesWithheld !== undefined) continue;
        flat[key] = filesByFilename[filename] ?? "";
      }

      return {
        export_manifest: manifestRecord,
        files: flat as unknown as Infer<typeof exportBundleFiles>,
        disposition: {
          status: batch.status,
          stored_bytes: true,
          verified: true,
          processing_allowed: batch.status === "frozen" && openCasesWithheld === undefined,
          ...(openCasesWithheld !== undefined ? { open_cases_withheld: openCasesWithheld } : {}),
          withdrawn_at: batch.withdrawn_at,
          withdrawn_by: batch.withdrawn_by,
          withdrawal_reason: batch.withdrawal_reason,
          superseded_by_export_batch_id: batch.superseded_by_export_batch_id,
          superseded_at: batch.superseded_at,
        },
      };
    }

    const built: { manifest: Record<string, unknown>; files: Record<string, string> } = await ctx.runQuery(
      internal.exports.buildDraftBundle,
      { exportBatchId: args.exportBatchId },
    );

    // a draft, or a draft a later composition archived (pr l1): a live
    // preview that was never frozen, not a legacy freeze
    if (batch.status === "draft" || batch.status === "archived") {
      return {
        export_manifest: built.manifest,
        files: built.files as unknown as Infer<typeof exportBundleFiles>,
        disposition: { status: batch.status, stored_bytes: false, verified: false, processing_allowed: false },
      };
    }

    return {
      export_manifest: built.manifest,
      files: built.files as unknown as Infer<typeof exportBundleFiles>,
      disposition: {
        status: batch.status,
        stored_bytes: false,
        verified: false,
        processing_allowed: false,
        legacy_unfrozen_bytes: true,
      },
    };
  },
});

// withdrawExportBatch (docs/development/frozen-exports.md section 5): a
// frozen batch's stored bytes and manifest_hash stay; only its status,
// and every included task's timeline, record that it was withdrawn. Task
// statuses are not changed; an exported task returns to review only
// through tasks:reopenTask, as now.
export const withdrawExportBatch = mutation({
  args: { exportBatchId: v.string(), reason: v.string() },
  returns: v.object({ export_batch_id: v.string(), status: v.literal("withdrawn") }),
  handler: async (ctx, args) => {
    const user = await requireUser(ctx, ["curator", "admin"]);
    const batch = await batchByExportBatchId(ctx, args.exportBatchId);
    if (batch === null) {
      throw new Error(`Export batch not found: ${args.exportBatchId}`);
    }
    if (batch.status !== "frozen" || batch.frozen_files === undefined) {
      throw new Error("Only a frozen export batch with stored bytes can be withdrawn.");
    }
    assertMaxString("withdrawal reason", args.reason, TASK_REASON_MAX);
    const reason = args.reason.trim();
    if (reason.length < ACCEPTANCE_NOTE_MIN) {
      throw new Error(`Withdrawal needs a reason of at least ${ACCEPTANCE_NOTE_MIN} characters.`);
    }

    const now = Date.now();
    await ctx.db.patch(batch._id, {
      status: "withdrawn",
      withdrawn_at: now,
      withdrawn_by: user._id,
      withdrawal_reason: reason,
    });

    const actorRole = chooseActorRole(user, ["curator", "admin"]);
    for (const taskId of batch.included_task_ids) {
      const task = await taskByTaskId(ctx, taskId);
      if (task === null) {
        continue;
      }
      await appendTaskEvent(ctx, {
        taskId,
        eventType: "note_added",
        actorUserId: user._id,
        actorRole,
        reason: `Export batch ${args.exportBatchId} was withdrawn: ${reason}`,
        exportBatchId: args.exportBatchId,
      });
    }

    return { export_batch_id: args.exportBatchId, status: "withdrawn" as const };
  },
});

// ---------------------------------------------------------------------------
// export runs (lean-storage brief section 3.1, rulings 1 and 2, jb
// 2026-09-24; pr l1). composeExportBatches cuts a country's pi_accepted
// tasks into budgeted draft batches and captures the run's membership;
// freezeCountryBatches then freezes the run's batches one per invocation,
// each invocation scheduling the next, under the run's lease.
// ---------------------------------------------------------------------------

async function runByRunId(ctx: any, runId: string): Promise<Doc<"export_runs"> | null> {
  return await ctx.db
    .query("export_runs")
    .withIndex("by_run_id", (q: any) => q.eq("run_id", runId))
    .unique();
}

async function latestRunForCountry(ctx: any, countryCode: string): Promise<Doc<"export_runs"> | null> {
  return await ctx.db
    .query("export_runs")
    .withIndex("by_country_started", (q: any) => q.eq("country_code", countryCode))
    .order("desc")
    .first();
}

function leaseLive(run: Doc<"export_runs">, now: number): boolean {
  return run.lease !== undefined && run.lease.expires_at > now;
}

// the run's recorded curator must still hold the role; a scheduled step has
// no identity of its own (service authority, brief section 3.1)
async function runActorStillAuthorised(ctx: any, userId: Id<"users"> | undefined): Promise<boolean> {
  if (userId === undefined) return false;
  const user: Doc<"users"> | null = await ctx.db.get(userId);
  return user !== null && user.status === "active" && (user.roles.includes("curator") || user.roles.includes("admin"));
}

// composeExportBatches: starts an export run for a country. A run still
// composing or freezing under a live lease refuses a second one (the
// per-country run lock); an earlier run that is composed, stopped, or whose
// lease has lapsed is marked replaced at once, and the new run's first
// scheduled steps archive its unfrozen drafts in bounded chunks (their
// frozen batches keep their bytes). The composition itself then runs in
// scheduled steps, each bounded by its own read budget.
export const composeExportBatches = mutation({
  args: { countryCode: v.string() },
  returns: v.object({ run_id: v.string(), replaced_run_id: v.optional(v.string()) }),
  handler: async (ctx, args) => {
    const user = await requireUser(ctx, ["curator", "admin"]);
    const now = Date.now();
    const runId = `${args.countryCode.toLowerCase()}-export-run-${now}`;

    const previous = await latestRunForCountry(ctx, args.countryCode);
    if (previous !== null && (previous.status === "composing" || previous.status === "freezing") && leaseLive(previous, now)) {
      throw new Error(
        `Export run ${previous.run_id} for ${args.countryCode} is still ${previous.status} (its lease runs to ${new Date(previous.lease!.expires_at).toISOString()}); wait for it, or for its lease to lapse, before composing again.`,
      );
    }
    let replacedRunId: string | undefined;
    if (previous !== null && previous.status !== "completed" && previous.status !== "replaced") {
      await ctx.db.patch(previous._id, {
        status: "replaced",
        replaced_by_run_id: runId,
        replaced_at: now,
        lease: undefined,
      });
      replacedRunId = previous.run_id;
    }

    await ctx.db.insert("export_runs", {
      run_id: runId,
      country_code: args.countryCode,
      status: "composing",
      started_by: user._id,
      started_at: now,
      phase: replacedRunId !== undefined ? "archiving" : "estimating",
      replacing_run_id: replacedRunId,
      archived_batch_count: 0,
      candidate_queue: [],
      next_member_seq: 0,
      member_count: 0,
      refused_count: 0,
      refusals: [],
      batch_count: 0,
      frozen_batch_count: 0,
      estimated_bytes: 0,
      lease: { holder: "compose", expires_at: now + EXPORT_RUN_LEASE_MS },
    });
    await ctx.scheduler.runAfter(0, internal.exports.composeRunStep, { runId });
    return { run_id: runId, replaced_run_id: replacedRunId };
  },
});

// creates one composed draft batch from consecutive run members
async function insertComposedBatch(
  ctx: any,
  run: Doc<"export_runs">,
  members: Doc<"export_run_members">[],
  estimate: BatchEstimate,
  now: number,
): Promise<string> {
  const index = run.batch_count;
  const exportBatchId = `${run.run_id.replace("-export-run-", "-convex-export-")}-${String(index + 1).padStart(4, "0")}`;
  await ctx.db.insert("export_batches", {
    export_batch_id: exportBatchId,
    country_code: run.country_code,
    status: "draft",
    created_by: run.started_by,
    created_at: now,
    included_task_ids: members.map((member) => member.task_id),
    included_review_decision_ids: members.flatMap((member) => member.review_decision_ids),
    included_acceptance_ids: members.flatMap((member) => member.acceptance_ids),
    schema_version: "convex-task-layer.v0.1",
    export_format: "bundle",
    pow_validation_status: "not_run",
    notes: `Composed by export run ${run.run_id}, batch ${index + 1}.`,
    export_run_id: run.run_id,
    estimated_bytes: estimate.bytes,
    estimated_documents: estimate.reads.documents,
    estimated_index_ranges: estimate.reads.index_ranges,
  });
  for (const member of members) {
    await ctx.db.patch(member._id, { export_batch_id: exportBatchId });
  }
  run.batch_count += 1;
  return exportBatchId;
}

// one composition step, every read charged to one transaction meter.
// Archiving (after a replacement): archives up to ARCHIVE_STEP_DRAFTS of the
// replaced run's drafts, discarding any dead attempt's trail with them.
// Estimating: takes at most one candidate page per step (paginate, bounded
// by count and bytes, with the continuation cursor stored on the run, so
// rows sharing a creation time are never skipped), queues its task ids on
// the run, and measures queued tasks one at a time, recording each as a run
// member (captured membership, ruling 2) or a named refusal, until the
// step's reads reach COMPOSE_STEP_READ_BUDGET. Every row read is charged,
// training-excluded and re-read ones included. Cutting: walks the members
// in order and closes a batch whenever the next member would break the
// byte, row, or read budget, ending each step on a batch boundary. Every
// step renews the run's lease and schedules the next; the last marks the
// run composed.
export const composeRunStep = internalMutation({
  args: { runId: v.string() },
  returns: v.null(),
  handler: async (ctx, args) => {
    const run = await runByRunId(ctx, args.runId);
    if (run === null || run.status !== "composing") {
      return null;
    }
    const now = Date.now();
    if (!(await runActorStillAuthorised(ctx, run.started_by))) {
      await ctx.db.patch(run._id, {
        status: "stopped",
        lease: undefined,
        last_error: { at: now, reason: "The curator who started this run is no longer an active curator or admin; compose again." },
      });
      return null;
    }
    const renewed = { holder: "compose", expires_at: now + EXPORT_RUN_LEASE_MS };

    if (run.phase === "archiving") {
      const drafts: Doc<"export_batches">[] =
        run.replacing_run_id === undefined
          ? []
          : await ctx.db
            .query("export_batches")
            .withIndex("by_export_run_status", (q) => q.eq("export_run_id", run.replacing_run_id).eq("status", "draft"))
            .take(ARCHIVE_STEP_DRAFTS);
      for (const draft of drafts) {
        // a dead freeze attempt's stored objects go with the draft
        await discardTrailBlobs(ctx, draft.pending_freeze?.stored_objects, new Set());
        await ctx.db.patch(draft._id, {
          status: "archived",
          archived_at: now,
          archived_by: run.started_by,
          archived_reason: `Replaced by export run ${run.run_id}.`,
          pending_freeze: undefined,
        });
      }
      await ctx.db.patch(run._id, {
        archived_batch_count: (run.archived_batch_count ?? 0) + drafts.length,
        phase: drafts.length < ARCHIVE_STEP_DRAFTS ? "estimating" : "archiving",
        lease: renewed,
      });
      await ctx.scheduler.runAfter(0, internal.exports.composeRunStep, { runId: args.runId });
      return null;
    }

    if (run.phase === "estimating") {
      const transaction = newMeter("transaction", TRANSACTION_READ_CEILING);
      const metered = meteredCtx(ctx, transaction);
      let queue = [...(run.candidate_queue ?? [])];
      let cursor = run.candidate_cursor ?? null;
      let candidatesDone = run.candidates_done ?? false;
      let pageFetched = false;
      let measuredThisStep = 0;
      let seq = run.next_member_seq;
      let memberCount = run.member_count;
      let refusedCount = run.refused_count;
      let estimatedBytes = run.estimated_bytes;
      const refusals = [...run.refusals];
      try {
        for (;;) {
          if (queue.length === 0) {
            // Convex allows one paginated query per function, so a step
            // takes at most one page
            if (candidatesDone || pageFetched) break;
            const page = await metered.db
              .query("tasks")
              .withIndex("by_country_status", (q: any) => q.eq("country_code", run.country_code).eq("status", "pi_accepted"))
              .paginate({ numItems: COMPOSE_CANDIDATE_PAGE, cursor, maximumBytesRead: COMPOSE_CANDIDATE_PAGE_BYTES });
            pageFetched = true;
            queue = page.page.map((task: Doc<"tasks">) => task.task_id);
            cursor = page.continueCursor;
            candidatesDone = page.isDone;
            continue;
          }
          if (exceededDimension(transaction.counts, COMPOSE_STEP_READ_BUDGET) !== null) break;
          const taskId = queue[0];
          const task: Doc<"tasks"> | null = await taskByTaskId(metered, taskId);
          // a queued task that has since left pi_accepted (or the country),
          // or a training task, never enters the run
          if (
            task === null
            || task.status !== "pi_accepted"
            || task.country_code !== run.country_code
            || task.source_context?.training?.exclude_from_exports === true
          ) {
            queue.shift();
            continue;
          }
          let measured = await measureTaskForExport(ctx, taskId, run.country_code, transaction);
          if (!measured.ok && measured.deferred) {
            // deferred to a fresh step, unless this step has measured
            // nothing yet: then the task alone fills a transaction, and it
            // is refused by name rather than deferred for ever
            if (measuredThisStep > 0) break;
            measured = { ...measured, deferred: false, reason: ceilingRefusal(taskId) };
          }
          measuredThisStep += 1;
          if (measured.ok) {
            await ctx.db.insert("export_run_members", {
              run_id: run.run_id,
              seq,
              task_id: taskId,
              review_decision_ids: measured.authority.reviewDecisionIds,
              acceptance_ids: measured.authority.acceptanceIds,
              authority_review_decision_id: measured.authority.authorityReviewDecisionId,
              evidence_version_hash: measured.authority.evidenceVersionHash,
              review_snapshot_hash: measured.authority.reviewSnapshotHash,
              estimated_bytes: measured.bundleBytes,
              estimated_row_bytes: measured.rowBytes,
              estimated_read_bytes: measured.reads.bytes,
              estimated_documents: measured.reads.documents,
              estimated_index_ranges: measured.reads.index_ranges,
            });
            memberCount += 1;
            estimatedBytes += measured.bundleBytes;
          } else {
            await ctx.db.insert("export_run_members", {
              run_id: run.run_id,
              seq,
              task_id: taskId,
              review_decision_ids: [],
              acceptance_ids: [],
              estimated_bytes: 0,
              estimated_row_bytes: 0,
              estimated_read_bytes: measured.reads.bytes,
              estimated_documents: measured.reads.documents,
              estimated_index_ranges: measured.reads.index_ranges,
              refusal: measured.reason,
            });
            refusedCount += 1;
            if (refusals.length < EXPORT_RUN_REFUSALS_KEPT) {
              refusals.push({ task_id: taskId, reason: measured.reason });
            }
          }
          seq += 1;
          queue.shift();
        }
      } catch (error) {
        // the transaction ceiling stopped a page or task read: this step
        // ends where it is, and the next one starts afresh from the queue
        if (!(error instanceof ReadBudgetExceeded)) throw error;
      }
      const exhausted = queue.length === 0 && candidatesDone;
      await ctx.db.patch(run._id, {
        candidate_queue: queue,
        candidate_cursor: cursor,
        candidates_done: candidatesDone,
        next_member_seq: seq,
        member_count: memberCount,
        refused_count: refusedCount,
        refusals,
        estimated_bytes: estimatedBytes,
        phase: exhausted ? "cutting" : "estimating",
        lease: renewed,
      });
      await ctx.scheduler.runAfter(0, internal.exports.composeRunStep, { runId: args.runId });
      return null;
    }

    if (run.phase === "cutting") {
      // members stream through the read meter (review of pr #149, round 2):
      // a member row carries its task's decision and acceptance ids and can
      // be tens of kilobytes, so the step stops at the first batch boundary
      // past CUT_STEP_READ_BUDGET, and within one row of
      // CUT_STEP_READ_CEILING at the latest (half the transaction ceiling,
      // since closing a batch patches its members again)
      const afterSeq = run.cut_cursor_seq ?? -1;
      const transaction = newMeter("transaction", CUT_STEP_READ_CEILING);
      const metered = meteredCtx(ctx, transaction);
      const members = metered.db
        .query("export_run_members")
        .withIndex("by_run_seq", (q: any) => q.eq("run_id", run.run_id).gt("seq", afterSeq));
      const mutableRun = { ...run };
      let open: Doc<"export_run_members">[] = [];
      let estimate = emptyBatchEstimate(run.country_code);
      let lastClosedSeq = afterSeq;
      let lastWalkedSeq = afterSeq;
      let walked = 0;
      let stopped = false;
      let exhausted = false;
      try {
        for await (const member of members as AsyncIterable<Doc<"export_run_members">>) {
          if (member.refusal === undefined) {
            const add = {
              bytes: member.estimated_bytes,
              rowBytes: member.estimated_row_bytes,
              reads: {
                bytes: member.estimated_read_bytes,
                documents: member.estimated_documents,
                index_ranges: member.estimated_index_ranges,
              },
            };
            if (open.length > 0 && batchWouldExceed(estimate, open.length, add) !== null) {
              await insertComposedBatch(ctx, mutableRun, open, estimate, now);
              lastClosedSeq = open[open.length - 1].seq;
              open = [];
              estimate = emptyBatchEstimate(run.country_code);
              if (walked >= CUT_STEP_MEMBERS || exceededDimension(transaction.counts, CUT_STEP_READ_BUDGET) !== null) {
                stopped = true;
                break;
              }
            }
            open.push(member);
            estimate.bytes += add.bytes;
            estimate.rowBytes += add.rowBytes;
            estimate.reads = addReadCounts(estimate.reads, add.reads);
          }
          lastWalkedSeq = member.seq;
          walked += 1;
        }
        if (!stopped) exhausted = true;
      } catch (error) {
        if (!(error instanceof ReadBudgetExceeded)) throw error;
      }
      // not stopped on a boundary (the members ran out, or the ceiling
      // stopped the stream): the open batch closes, which fits by
      // construction, so the next step starts past everything walked here
      if (!stopped) {
        if (open.length > 0) {
          await insertComposedBatch(ctx, mutableRun, open, estimate, now);
        }
        lastClosedSeq = lastWalkedSeq;
      }
      const done = exhausted && !stopped;
      await ctx.db.patch(run._id, {
        cut_cursor_seq: lastClosedSeq,
        batch_count: mutableRun.batch_count,
        phase: done ? "done" : "cutting",
        status: done ? "composed" : "composing",
        composed_at: done ? now : undefined,
        lease: done ? undefined : renewed,
      });
      if (!done) {
        await ctx.scheduler.runAfter(0, internal.exports.composeRunStep, { runId: args.runId });
      }
      return null;
    }
    return null;
  },
});

// a run composing or freezing with no live lease has stalled: its step or
// chain invocation died, and a curator can compose again or resume it
function runStalled(run: Doc<"export_runs">, now: number): boolean {
  return (run.status === "composing" || run.status === "freezing") && !leaseLive(run, now);
}

// the country's latest run (or the named one), for the curator following a
// composition or a freeze chain, with whether it has stalled
export const getExportRun = query({
  args: { countryCode: v.optional(v.string()), runId: v.optional(v.string()) },
  returns: v.union(v.null(), v.object({ ...exportRunDoc.fields, stalled: v.boolean() })),
  handler: async (ctx, args) => {
    await requireUser(ctx, ["curator", "admin"]);
    let run: Doc<"export_runs"> | null;
    if (args.runId !== undefined) run = await runByRunId(ctx, args.runId);
    else if (args.countryCode !== undefined) run = await latestRunForCountry(ctx, args.countryCode);
    else throw new Error("Name a runId or a countryCode.");
    return run === null ? null : { ...run, stalled: runStalled(run, Date.now()) };
  },
});

// starts or resumes the freeze chain of a country's latest run, as the
// calling curator (whose authority the scheduled steps then carry). A run
// still composing, a chain running under a live lease (the hand-off lease
// between invocations included), or a run with nothing left to freeze is
// refused.
export const startRunFreeze = internalMutation({
  // holder: the starting invocation's lease holder, taken here in the same
  // transaction that sets the run freezing (review of pr #149, round 2), so
  // no composition can replace the run before the chain claims a batch
  args: { countryCode: v.string(), userId: v.id("users"), holder: v.string() },
  returns: v.object({ run_id: v.string() }),
  handler: async (ctx, args) => {
    const user = await requireFreezeActor(ctx, args.userId);
    const now = Date.now();
    const run = await latestRunForCountry(ctx, args.countryCode);
    if (run === null) {
      throw new Error(`No export run for ${args.countryCode}; compose one with exports:composeExportBatches.`);
    }
    if (run.phase !== "done") {
      throw new Error(
        run.status === "composing"
          ? `Export run ${run.run_id} is still composing${runStalled(run, now) ? " but has stalled; compose again" : "; freeze it once getExportRun reports it composed"}.`
          : `Export run ${run.run_id} stopped before its composition finished (${run.last_error?.reason ?? "no reason recorded"}); compose again.`,
      );
    }
    if (run.status === "completed" || run.status === "replaced") {
      throw new Error(`Export run ${run.run_id} is ${run.status}; compose a new run to export tasks accepted since.`);
    }
    if (run.status === "freezing" && leaseLive(run, now)) {
      throw new Error(`Export run ${run.run_id} is already freezing (lease held to ${new Date(run.lease!.expires_at).toISOString()}).`);
    }
    await ctx.db.patch(run._id, {
      status: "freezing",
      freeze_actor: user._id,
      freeze_started_at: run.freeze_started_at ?? now,
      last_error: undefined,
      lease: { holder: args.holder, expires_at: now + EXPORT_RUN_LEASE_MS },
    });
    return { run_id: run.run_id };
  },
});

// takes the run's lease for its next draft batch (composition order), or
// reports that the run is done (marking it completed), busy (another
// invocation holds a live lease), or inactive (not freezing, or its curator
// lost the role, which stops it). The hand-off lease a settled freeze
// leaves may be taken by any chain invocation.
export const claimRunBatch = internalMutation({
  args: { runId: v.string(), holder: v.string() },
  returns: v.union(
    v.object({ kind: v.literal("batch"), export_batch_id: v.string(), user_id: v.id("users") }),
    v.object({ kind: v.literal("done") }),
    v.object({ kind: v.literal("busy") }),
    v.object({ kind: v.literal("inactive") }),
  ),
  handler: async (ctx, args) => {
    const run = await runByRunId(ctx, args.runId);
    const now = Date.now();
    if (run === null || run.status !== "freezing" || run.freeze_actor === undefined) {
      return { kind: "inactive" as const };
    }
    if (leaseLive(run, now) && run.lease!.holder !== args.holder && run.lease!.holder !== RUN_HANDOFF_HOLDER) {
      return { kind: "busy" as const };
    }
    if (!(await runActorStillAuthorised(ctx, run.freeze_actor))) {
      await ctx.db.patch(run._id, {
        status: "stopped",
        lease: undefined,
        last_error: { at: now, reason: "The curator freezing this run is no longer an active curator or admin; a current curator must resume it." },
      });
      return { kind: "inactive" as const };
    }
    const next = await ctx.db
      .query("export_batches")
      .withIndex("by_export_run_status", (q) => q.eq("export_run_id", run.run_id).eq("status", "draft"))
      .first();
    if (next === null) {
      await ctx.db.patch(run._id, { status: "completed", completed_at: now, lease: undefined });
      return { kind: "done" as const };
    }
    await ctx.db.patch(run._id, {
      lease: { holder: args.holder, expires_at: now + EXPORT_RUN_LEASE_MS, export_batch_id: next.export_batch_id },
    });
    return { kind: "batch" as const, export_batch_id: next.export_batch_id, user_id: run.freeze_actor };
  },
});

// renews a held lease between the phases of one batch freeze; refuses when
// the lease was lost, so the freeze stops rather than run unguarded
export const renewRunLease = internalMutation({
  args: { runId: v.string(), holder: v.string() },
  returns: v.null(),
  handler: async (ctx, args) => {
    const run = await runByRunId(ctx, args.runId);
    if (run === null || run.status !== "freezing" || run.lease?.holder !== args.holder) {
      throw new Error(`Export run ${args.runId}: this invocation no longer holds the run's lease; the freeze stops.`);
    }
    await ctx.db.patch(run._id, { lease: { ...run.lease, expires_at: Date.now() + EXPORT_RUN_LEASE_MS } });
    return null;
  },
});

// settles one batch freeze of the chain: a frozen batch (whose progress
// completeFreeze already recorded) hands the lease to the next invocation,
// scheduled in the same transaction; a failed one stops the run with the
// reason (the batch stays draft with its last_freeze_failure, never
// skipped), for a curator re-run to resume
export const settleRunBatch = internalMutation({
  args: {
    runId: v.string(),
    holder: v.string(),
    exportBatchId: v.string(),
    outcome: v.union(v.literal("frozen"), v.literal("failed")),
    reason: v.optional(v.string()),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    const run = await runByRunId(ctx, args.runId);
    if (run === null || run.lease?.holder !== args.holder) {
      return null;
    }
    const now = Date.now();
    if (args.outcome === "frozen") {
      if (run.status === "freezing") {
        await ctx.db.patch(run._id, { lease: { holder: RUN_HANDOFF_HOLDER, expires_at: now + EXPORT_RUN_HANDOFF_MS } });
        await ctx.scheduler.runAfter(0, internal.exports.freezeRunStep, { runId: args.runId });
      } else {
        await ctx.db.patch(run._id, { lease: undefined });
      }
      return null;
    }
    await ctx.db.patch(run._id, {
      status: "stopped",
      lease: undefined,
      last_error: { at: now, reason: args.reason ?? "The batch freeze failed.", export_batch_id: args.exportBatchId },
    });
    return null;
  },
});

type RunStepResult = { run_id: string; status: "frozen" | "done" | "busy" | "inactive"; export_batch_id?: string };

// one invocation of the chain: claim the next batch, freeze it under the
// lease, settle (which schedules the next invocation)
async function freezeRunStepCore(ctx: any, runId: string, startedHolder?: string): Promise<RunStepResult> {
  const holder = startedHolder ?? crypto.randomUUID();
  const claim = await ctx.runMutation(internal.exports.claimRunBatch, { runId, holder });
  if (claim.kind !== "batch") {
    return { run_id: runId, status: claim.kind };
  }
  const renewLease = async () => {
    await ctx.runMutation(internal.exports.renewRunLease, { runId, holder });
  };
  try {
    await freezeBatchCore(ctx, claim.export_batch_id, claim.user_id, { holder, renewLease });
  } catch (error) {
    await ctx.runMutation(internal.exports.settleRunBatch, {
      runId,
      holder,
      exportBatchId: claim.export_batch_id,
      outcome: "failed",
      reason: errorMessage(error),
    });
    throw error;
  }
  await ctx.runMutation(internal.exports.settleRunBatch, { runId, holder, exportBatchId: claim.export_batch_id, outcome: "frozen" });
  return { run_id: runId, status: "frozen", export_batch_id: claim.export_batch_id };
}

const runStepResult = v.object({
  run_id: v.string(),
  status: v.union(v.literal("frozen"), v.literal("done"), v.literal("busy"), v.literal("inactive")),
  export_batch_id: v.optional(v.string()),
});

// freezeCountryBatches: starts or resumes the freeze chain of the country's
// latest composed run. This call freezes the first batch itself (so a
// refusal reaches the caller) and the chain continues by itself, one batch
// per scheduled invocation, until every batch of the run is frozen or one
// fails; getExportRun follows it.
export const freezeCountryBatches = action({
  args: { countryCode: v.string() },
  returns: runStepResult,
  handler: async (ctx, args): Promise<RunStepResult> => {
    const user: Doc<"users"> = await ctx.runQuery(internal.exports.requireActingUser, {});
    const holder = crypto.randomUUID();
    const started: { run_id: string } = await ctx.runMutation(internal.exports.startRunFreeze, {
      countryCode: args.countryCode,
      userId: user._id,
      holder,
    });
    return await freezeRunStepCore(ctx, started.run_id, holder);
  },
});

// the scheduled continuation of the chain; acts for the run's recorded
// curator (claimRunBatch rechecks that curator's role every invocation)
export const freezeRunStep = internalAction({
  args: { runId: v.string() },
  returns: runStepResult,
  handler: async (ctx, args): Promise<RunStepResult> => {
    return await freezeRunStepCore(ctx, args.runId);
  },
});
