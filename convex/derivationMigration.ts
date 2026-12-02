// derivation migration (written for v4, and read against the current
// derivation, v5 since the roll-up order was ruled): a read-only,
// paginated impact report, and the re-derivation of parents nobody has
// decided yet. the deploy itself is additive: neither function rewrites a
// confirmed year's status, its basis or the observed vocabulary on a draft.
// both are internal, run by a curator from the dashboard or the cli, with
// a dry run first.
import { paginationOptsValidator } from "convex/server";
import { v } from "convex/values";
import type { Doc } from "./_generated/dataModel";
import type { QueryCtx } from "./_generated/server";
import { internalMutation, internalQuery } from "./_generated/server";
import { segmentBounds, type OccupancySegment } from "./lib/occupancies";
import { meteredCtx, newMeter } from "./lib/readMeter";
import { mapRefOf } from "./lib/placeRefs";
import { tasksSharingMapRef } from "./lib/placeRegistry";
import {
  derivationInputs,
  deriveForParent,
  markPendingRederivation,
  rederive,
  taskTargetYears,
  wouldChange,
} from "./occupancies";

export const IMPACT_REPORT_COLUMNS = [
  "kind", "task_id", "parent_evidence_draft_id", "target_year",
  "old_status", "old_rule", "new_status", "new_rule", "detail",
] as const;
type ReportRow = Record<(typeof IMPACT_REPORT_COLUMNS)[number], string>;

function csvCell(value: string): string {
  return /[",\n\r]/.test(value) ? `"${value.replaceAll('"', '""')}"` : value;
}

export function impactCsv(rows: readonly ReportRow[], header: boolean): string {
  const lines = rows.map((row) => IMPACT_REPORT_COLUMNS.map((column) => csvCell(row[column])).join(","));
  return [...(header ? [IMPACT_REPORT_COLUMNS.join(",")] : []), ...lines].map((line) => `${line}
`).join("");
}

const blankRow = (kind: string, taskId: string): ReportRow => ({
  kind, task_id: taskId, parent_evidence_draft_id: "", target_year: "",
  old_status: "", old_rule: "", new_status: "", new_rule: "", detail: "",
});

// the decided task statuses: a parent on one of these is never re-derived.
// reviewed is decided: a reviewer accepted and the pi ratifies the derived
// rows the reviewer saw
const DECIDED_TASK_STATUSES = new Set(["reviewed", "pi_accepted", "exported"]);
// the draft statuses a full re-derivation may touch: records still open.
// an accepted, superseded, withdrawn or rejected draft is marked only
const OPEN_DRAFT_STATUSES = new Set(["draft", "submitted", "unresolved_note"]);
// the impact report's page ceiling, so a page stays inside one transaction
const IMPACT_PAGE_MAX = 100;
const CONFIRMED_STATES = new Set(["reviewer_confirmed", "reviewer_overridden"]);
// a single v1 record longer than this, open to the present, may hide a
// silent bridge across years no source covers
const SILENT_BRIDGE_YEARS = 10;

async function taskOf(ctx: QueryCtx, taskId: string): Promise<Doc<"tasks"> | null> {
  return await ctx.db.query("tasks").withIndex("by_task_id", (q) => q.eq("task_id", taskId)).unique();
}

// the derivation section for one evidence record
export function derivationFindings(
  task: Doc<"tasks">,
  parent: Doc<"evidence_drafts">,
  inputs: Awaited<ReturnType<typeof derivationInputs>>,
  stored: readonly Doc<"derived_target_year_states">[],
): ReportRow[] {
  const out: ReportRow[] = [];
  const base = (kind: string): ReportRow => ({ ...blankRow(kind, task.task_id), parent_evidence_draft_id: parent.evidence_draft_id });
  const { presences } = deriveForParent(inputs, taskTargetYears(task));
  const byYear = new Map(presences.map((p) => [p.target_year, p]));
  for (const row of [...stored].sort((a, b) => a.target_year - b.target_year)) {
    if (row.review_state === "superseded" || !CONFIRMED_STATES.has(row.review_state)) continue;
    const next = byYear.get(row.target_year);
    if (next === undefined || !wouldChange(row, next)) continue;
    out.push({
      ...base("confirmed_year_changes"),
      target_year: String(row.target_year),
      old_status: row.override_status ?? row.derived_status,
      old_rule: row.rule_id,
      new_status: next.derived_status,
      new_rule: next.rule_id,
      detail: row.review_state,
    });
  }
  const v1 = inputs.segments.filter((s) => (s.contract_version ?? "occupancy_v1") === "occupancy_v1");
  for (const segment of v1) {
    if (segment.use_frequency === "uncertain") {
      out.push({ ...base("legacy_uncertain_frequency"), detail: `period ${segment.segment_index + 1} (${segment.occupancy_id})` });
    }
  }
  if (inputs.segments.length === 1 && v1.length === 1) {
    const only: OccupancySegment = v1[0];
    const b = segmentBounds(only);
    const start = b.startLower ?? b.startUpper;
    if ((only.start_basis === "first_seen_only" || only.start_basis === "founding_stated")
      && only.end_mode === "still_active" && start !== undefined && b.asof !== undefined
      && Number(b.asof.slice(0, 4)) - Number(start.slice(0, 4)) > SILENT_BRIDGE_YEARS) {
      out.push({ ...base("possible_silent_bridge"), detail: `${only.start_basis} ${start.slice(0, 4)} to still active as of ${b.asof.slice(0, 10)}` });
    }
  }
  return out;
}

// the pre-0.1.7 export rule, kept here only as the report's "before": an
// accepted draft formed a wide row when it assessed at least one year
function legacyWideRowEligible(draft: Doc<"evidence_drafts">): boolean {
  const statuses = draft.target_year_statuses as Record<string, unknown> | undefined;
  return Object.values(statuses ?? {}).some((status) => status !== "not_assessed");
}

// the task section: wide-row count changes under the 0.1.7 export rules, and
// registry collisions (two accepted tasks with one map ref)
async function taskFindings(ctx: QueryCtx, task: Doc<"tasks">): Promise<ReportRow[]> {
  if (!DECIDED_TASK_STATUSES.has(task.status)) return [];
  const out: ReportRow[] = [];
  const accepted = await ctx.db
    .query("evidence_drafts")
    .withIndex("by_task_status", (q) => q.eq("task_id", task.task_id).eq("draft_status", "accepted_for_export"))
    .take(51);
  // before: every accepted draft with a status wrote a row and a draft
  // with none wrote nothing; after: the authority draft writes one row
  const before = accepted.filter((draft) => legacyWideRowEligible(draft)).length;
  const after = accepted.length > 0 ? 1 : 0;
  if (before !== after) {
    out.push({ ...blankRow("wide_row_count_changes", task.task_id), old_status: String(before), new_status: String(after), detail: `${accepted.length} accepted draft${accepted.length === 1 ? "" : "s"}; estimate from draft statuses, the export recheck decides` });
  }
  const ref = mapRefOf(task);
  if (ref !== null) {
    // the backfill's own test: every spelling of the map site id, the
    // candidate id and the osm object
    const others = await tasksSharingMapRef(ctx, task);
    // each pair once, from its lower task id
    for (const other of others) {
      if (other < task.task_id) continue;
      out.push({ ...blankRow("registry_collision", task.task_id), detail: `map ref ${ref} is also accepted on ${other}` });
    }
  }
  return out;
}

export const v4ImpactReport = internalQuery({
  args: {
    section: v.union(v.literal("derivation"), v.literal("tasks")),
    paginationOpts: paginationOptsValidator,
  },
  returns: v.object({
    csv: v.string(),
    rows: v.number(),
    continueCursor: v.string(),
    isDone: v.boolean(),
    reads: v.object({ bytes: v.number(), documents: v.number(), index_ranges: v.number() }),
  }),
  handler: async (ctx, args) => {
    const meter = newMeter("impact_report");
    const read = meteredCtx(ctx, meter) as QueryCtx;
    const paginationOpts = { ...args.paginationOpts, numItems: Math.min(Math.max(Math.trunc(args.paginationOpts.numItems), 1), IMPACT_PAGE_MAX) };
    const rows: ReportRow[] = [];
    let continueCursor: string;
    let isDone: boolean;
    if (args.section === "derivation") {
      const page = await read.db.query("evidence_drafts").paginate(paginationOpts);
      for (const parent of page.page) {
        const inputs = await derivationInputs(read, parent.evidence_draft_id);
        if (inputs.segments.length === 0) continue;
        const task = await taskOf(read, parent.task_id);
        if (task === null) continue;
        const stored = await read.db
          .query("derived_target_year_states")
          .withIndex("by_parent_evidence_draft_id", (q) => q.eq("parent_evidence_draft_id", parent.evidence_draft_id))
          .collect();
        rows.push(...derivationFindings(task, parent, inputs, stored));
      }
      ({ continueCursor, isDone } = page);
    } else {
      const page = await read.db.query("tasks").paginate(paginationOpts);
      for (const task of page.page) rows.push(...(await taskFindings(read, task)));
      ({ continueCursor, isDone } = page);
    }
    return { csv: impactCsv(rows, args.paginationOpts.cursor === null), rows: rows.length, continueCursor, isDone, reads: { ...meter.counts } };
  },
});

// re-derives under the current derivation only the parents nobody has decided: every stored row
// still derived_unconfirmed, on an open draft (draft, submitted or
// unresolved note) of a task not reviewed, accepted or exported.
// every other parent gets pending_rederivation only. a dry run reports what
// it would do and writes nothing
export const rederiveUnconfirmed = internalMutation({
  args: {
    dryRun: v.boolean(),
    cursor: v.union(v.string(), v.null()),
    numItems: v.optional(v.number()),
    // the curator the derived-state events name; required unless dryRun
    actorUserId: v.optional(v.id("users")),
  },
  returns: v.object({
    rederived: v.array(v.string()),
    pending: v.array(v.object({ parent_evidence_draft_id: v.string(), years: v.array(v.number()) })),
    continueCursor: v.string(),
    isDone: v.boolean(),
  }),
  handler: async (ctx, args) => {
    if (!args.dryRun && args.actorUserId === undefined) {
      throw new Error("Name the curator running the migration (actorUserId), or run it as a dry run.");
    }
    const numItems = Math.min(Math.max(Math.trunc(args.numItems ?? 20), 1), 50);
    const page = await ctx.db.query("evidence_drafts").paginate({ cursor: args.cursor, numItems });
    const rederived: string[] = [];
    const pending: { parent_evidence_draft_id: string; years: number[] }[] = [];
    const now = Date.now();
    for (const parent of page.page) {
      const inputs = await derivationInputs(ctx, parent.evidence_draft_id);
      if (inputs.segments.length === 0) continue;
      const task = await taskOf(ctx, parent.task_id);
      if (task === null) continue;
      const stored = (await ctx.db
        .query("derived_target_year_states")
        .withIndex("by_parent_evidence_draft_id", (q) => q.eq("parent_evidence_draft_id", parent.evidence_draft_id))
        .collect()).filter((row) => row.review_state !== "superseded");
      const undecided = stored.every((row) => row.review_state === "derived_unconfirmed")
        && !DECIDED_TASK_STATUSES.has(task.status)
        && OPEN_DRAFT_STATUSES.has(parent.draft_status);
      if (undecided) {
        if (!args.dryRun) await rederive(ctx, task, parent, args.actorUserId!, "migration", now);
        rederived.push(parent.evidence_draft_id);
        continue;
      }
      let years: number[];
      if (args.dryRun) {
        const { presences } = deriveForParent(inputs, taskTargetYears(task));
        const byYear = new Map(presences.map((p) => [p.target_year, p]));
        years = stored
          .filter((row) => byYear.has(row.target_year) && wouldChange(row, byYear.get(row.target_year)!))
          .map((row) => row.target_year)
          .sort((a, b) => a - b);
      } else {
        years = await markPendingRederivation(ctx, task, parent, now, { allRows: true });
      }
      if (years.length > 0) pending.push({ parent_evidence_draft_id: parent.evidence_draft_id, years });
    }
    return { rederived, pending, continueCursor: page.continueCursor, isDone: page.isDone };
  },
});
