import { submitEvidenceDraftResult, submitEvidenceDraftWithOccupanciesResult } from "./lib/submissionReceiptModel";
export { submitEvidenceDraftResult, submitEvidenceDraftWithOccupanciesResult } from "./lib/submissionReceiptModel";
import { v } from "convex/values";
import { mutation, query } from "./_generated/server";
import type { MutationCtx } from "./_generated/server";
import type { Doc } from "./_generated/dataModel";
import { evidenceDraftInput, functionChainInput, occupancyLinkInput, occupancySegmentInput, taskBatchInput, taskInput } from "./model";
import { assertOwnsOrCanReview, canReview, chooseActorRole, requireUser } from "./lib/auth";
import {
  MEDIUM_TEXT_MAX,
  TASK_BRIEF_MAX,
  assertClientContextLimit,
  assertEvidenceDraftDates,
  assertEvidenceDraftLimits,
  assertEvidenceDraftSubmission,
  assertMaxString,
  assertNoYearZero,
  EVIDENCE_DATE_FIELD_NAMES,
  evidenceDateFields,
  type EvidenceDateFieldName,
  assertTaskReasonLimit,
} from "./lib/limits";
import { assertNotRapidContract, isRapidCurrentDraft } from "./lib/rapidEntry";
import { evidenceIntakeRefusal, isDecidedTaskStatus } from "./lib/intakeGate";
import { dateFloorYear, targetYearsOrEmpty } from "./lib/countryYears";
import { assertConfirmedDates, assertConfirmers, carriedConfirmations, confirmersForRoles, type ConfirmedDate } from "./lib/partialDates";
import { assignedTaskPeriodProblem } from "./lib/assignedTaskPeriods";
import { isFirstSubmission } from "./lib/firstSubmission";
import { assertImportKeepsCountry } from "./lib/taskCountry";
import { assertOccupancySet, functionChainContextFor, occupancyReferenceDate } from "./lib/occupancies";
import { assertChainAgreesWithPeriods, assertFunctionChain } from "./lib/functionChain";
import { intakeRateLimiter } from "./lib/rateLimits";
import { assertRapidSubmissionId } from "./lib/rapidEntry";
import { assertV1WritesAccepted, recordFunctionChain, recordOccupancySet, taskPoint } from "./occupancies";
import { assertWideEvidenceRowFields } from "./lib/wideEvidenceFields";
import { assertCitedSourcePurpose, resolveCitedSource } from "./lib/sources";
import { appendTaskEvent } from "./lib/taskEvents";
import { evidenceDraftDoc } from "./lib/validators";
import { recordEvidenceVersion, recordHeadChange, submissionReceipt } from "./evidenceVersions";
import { revisionIntent } from "./model";


// the waves a task's wide row must carry: the task's own, else the
// country default (pr-b0: the export header is the shared list for these)
function taskTargetYears(task: { target_years?: number[]; country_code: string }): number[] {
  return task.target_years && task.target_years.length > 0
    ? task.target_years
    : targetYearsOrEmpty(task.country_code);
}

async function getTaskOrThrow(ctx: any, taskId: string): Promise<Doc<"tasks">> {
  const task = await ctx.db
    .query("tasks")
    .withIndex("by_task_id", (q: any) => q.eq("task_id", taskId))
    .unique();
  if (task === null) {
    throw new Error(`Task not found: ${taskId}`);
  }
  return task;
}

async function getDraftOrThrow(ctx: any, draftId: string): Promise<Doc<"evidence_drafts">> {
  const draft = await ctx.db
    .query("evidence_drafts")
    .withIndex("by_evidence_draft_id", (q: any) => q.eq("evidence_draft_id", draftId))
    .unique();
  if (draft === null) {
    throw new Error(`Evidence draft not found: ${draftId}`);
  }
  return draft;
}

export const getEvidenceDraft = query({
  args: {
    evidenceDraftId: v.string(),
  },
  returns: evidenceDraftDoc,
  handler: async (ctx, args) => {
    const user = await requireUser(ctx, ["ra", "reviewer", "curator", "admin"]);
    const draft = await getDraftOrThrow(ctx, args.evidenceDraftId);
    if (
      draft.created_by !== user._id &&
      !canReview(user.roles)
    ) {
      throw new Error("Evidence draft belongs to another user.");
    }
    return draft;
  },
});

export const listTaskEvidence = query({
  args: {
    taskId: v.string(),
    limit: v.optional(v.number()),
  },
  returns: v.array(evidenceDraftDoc),
  handler: async (ctx, args) => {
    const user = await requireUser(ctx, ["ra", "reviewer", "curator", "admin"]);
    const task = await getTaskOrThrow(ctx, args.taskId);
    if (!canReview(user.roles)) {
      assertOwnsOrCanReview(user._id, user.roles, task.assigned_to);
    }
    // collect the task's drafts (indexed prefix bounds reads to one task) and
    // sort in js: the index orders by draft_status before creation time, so a
    // take() here would truncate by status, not recency
    const limit = Math.min(Math.max(args.limit ?? 50, 1), 200);
    const drafts = (await ctx.db
      .query("evidence_drafts")
      .withIndex("by_task_status", (q) => q.eq("task_id", args.taskId))
      .collect())
      .sort((left, right) => right._creationTime - left._creationTime)
      .slice(0, limit);
    return canReview(user.roles)
      ? drafts
      : drafts.filter((draft) => draft.created_by === user._id);
  },
});

function canReviewEvidence(user: Doc<"users">): boolean {
  return canReview(user.roles);
}

// the audited "delete": the author (or a review role) marks a draft
// withdrawn. the row stays on record, and the task leaves the review
// queue only when no other active submission remains on it
export const withdrawEvidenceDraft = mutation({
  args: {
    evidenceDraftId: v.string(),
    reason: v.optional(v.string()),
  },
  returns: v.object({
    evidence_draft_id: v.string(),
    task_id: v.string(),
    task_status: v.string(),
  }),
  handler: async (ctx, args) => {
    const user = await requireUser(ctx, ["ra", "reviewer", "curator", "admin"]);
    assertTaskReasonLimit("withdraw reason", args.reason);
    const draft = await ctx.db
      .query("evidence_drafts")
      .withIndex("by_evidence_draft_id", (q) => q.eq("evidence_draft_id", args.evidenceDraftId))
      .unique();
    if (draft === null) {
      throw new Error("Evidence draft not found.");
    }
    if (draft.created_by !== user._id && !canReviewEvidence(user)) {
      throw new Error("Evidence draft belongs to another user.");
    }
    const task = await getTaskOrThrow(ctx, draft.task_id);
    if (draft.draft_status === "withdrawn") {
      return { evidence_draft_id: draft.evidence_draft_id, task_id: draft.task_id, task_status: task.status };
    }
    if (draft.draft_status === "superseded") {
      throw new Error("A superseded draft is already inactive; withdraw the current version instead.");
    }
    if (draft.draft_status === "accepted_for_export" || draft.draft_status === "rejected") {
      throw new Error("A decided draft stays on record. Ask a reviewer to reopen the task instead.");
    }
    const now = Date.now();
    const previousDraftStatus = draft.draft_status;
    await ctx.db.patch(draft._id, { draft_status: "withdrawn", updated_at: now });
    const withdrawReason = args.reason?.trim() || "Draft withdrawn by its author.";
    await recordHeadChange(ctx, {
      taskId: draft.task_id,
      evidenceDraftId: draft.evidence_draft_id,
      changeKind: "withdrawn",
      previousStatus: previousDraftStatus,
      newStatus: "withdrawn",
      objectHash: draft.evidence_version_hash,
      actor: user,
      reason: withdrawReason,
      now,
    });
    const remainingActive = (
      await Promise.all(
        (["submitted", "unresolved_note"] as const).map((activeStatus) =>
          ctx.db
            .query("evidence_drafts")
            .withIndex("by_task_status", (q) => q.eq("task_id", draft.task_id).eq("draft_status", activeStatus))
            .collect(),
        ),
      )
    ).flat().filter((doc) => doc._id !== draft._id);
    let newTaskStatus = task.status;
    if (
      remainingActive.length === 0
      && ["needs_review", "unresolved_note", "draft_saved", "changes_requested"].includes(task.status)
    ) {
      newTaskStatus = "in_progress";
    }
    await ctx.db.patch(task._id, {
      ...(newTaskStatus === task.status ? {} : { status: newTaskStatus }),
      updated_at: now,
      last_event_at: now,
    });
    await appendTaskEvent(ctx, {
      taskId: draft.task_id,
      eventType: "draft_withdrawn",
      actorUserId: user._id,
      actorRole: chooseActorRole(user, ["ra", "reviewer", "curator", "admin"]),
      previousStatus: task.status,
      newStatus: newTaskStatus,
      evidenceDraftId: draft.evidence_draft_id,
      reason: withdrawReason,
    });
    return { evidence_draft_id: draft.evidence_draft_id, task_id: draft.task_id, task_status: newTaskStatus };
  },
});

// brings a retired (superseded or withdrawn) draft back to active review. no
// content changes and no new version is recorded: restoration moves the row
// between draft_status values only, on the ledger exactly as a supersession
// or a withdrawal does. a decided record (accepted_for_export or rejected)
// is reconsidered through the review workflow instead: reopen the task and
// record a new decision, never restore over a decision that stands
export const restoreEvidenceDraft = mutation({
  args: {
    evidenceDraftId: v.string(),
    reason: v.string(),
  },
  returns: v.object({
    evidence_draft_id: v.string(),
    task_id: v.string(),
    task_status: v.literal("needs_review"),
    draft_status: v.union(v.literal("submitted"), v.literal("unresolved_note")),
    evidence_version_hash: v.optional(v.string()),
  }),
  handler: async (ctx, args) => {
    const user = await requireUser(ctx, ["ra", "reviewer", "curator", "admin"]);
    const reason = args.reason.trim();
    if (reason.length < 8) {
      throw new Error("Restoring evidence needs a reason of at least 8 characters.");
    }
    assertTaskReasonLimit("restore reason", reason);
    const draft = await getDraftOrThrow(ctx, args.evidenceDraftId);
    if (draft.created_by !== user._id && !canReviewEvidence(user)) {
      throw new Error("Evidence draft belongs to another user.");
    }
    if (draft.draft_status === "accepted_for_export" || draft.draft_status === "rejected") {
      throw new Error(
        "A decided record is reconsidered through the review workflow: reopen the task and record a new decision.",
      );
    }
    if (draft.draft_status !== "superseded" && draft.draft_status !== "withdrawn") {
      throw new Error("Only a superseded or withdrawn record can be restored.");
    }
    const task = await getTaskOrThrow(ctx, draft.task_id);
    if (isDecidedTaskStatus(task.status)) {
      throw new Error("Reopen the task before restoring evidence on it.");
    }

    // the status to restore to: the status this row held immediately before
    // the retirement that put it in its current draft_status, read from the
    // ledger; a row with no such entry (or one whose previous status was
    // never submitted or unresolved_note) restores to submitted
    const retiredStatus = draft.draft_status;
    const headChanges = await ctx.db
      .query("evidence_head_changes")
      .withIndex("by_draft_time", (q) => q.eq("evidence_draft_id", draft.evidence_draft_id))
      .order("desc")
      .take(200);
    const latestRetirement = headChanges.find((row) => row.new_status === retiredStatus);
    const wasActive =
      latestRetirement?.previous_status === "submitted" || latestRetirement?.previous_status === "unresolved_note";
    // a row withdrawn while still an editable draft was never submitted:
    // restoring it to submitted would bypass submission validation and the
    // version contract. a superseded row was active by definition
    if (retiredStatus === "withdrawn" && !wasActive) {
      throw new Error("This draft was withdrawn before it was submitted; edit and submit it instead of restoring it.");
    }
    const restoredStatus: "submitted" | "unresolved_note" =
      wasActive && latestRetirement?.previous_status === "unresolved_note" ? "unresolved_note" : "submitted";
    // deep-time stage 1: a record made active without ever being submitted
    // meets the date checks stage 1 adds before it returns to review
    if (await isFirstSubmission(ctx, draft)) {
      assertEvidenceDraftDates(draft, dateFloorYear(task.country_code));
      await assertCitedSourcePurpose(ctx, null, draft);
    }

    const now = Date.now();
    // the author's other active drafts on the task are superseded exactly as
    // an ordinary submission does, whatever their version contract
    for (const status of ["submitted", "unresolved_note"] as const) {
      const others = await ctx.db
        .query("evidence_drafts")
        .withIndex("by_task_creator_status", (q) =>
          q.eq("task_id", draft.task_id).eq("created_by", draft.created_by).eq("draft_status", status),
        )
        .take(21);
      if (others.length > 20) {
        throw new Error("This contributor has more than 20 active drafts for the task. Ask JB to repair the duplicate active set before continuing.");
      }
      for (const other of others) {
        if (other._id === draft._id) continue;
        await ctx.db.patch(other._id, { draft_status: "superseded", updated_at: now });
        await recordHeadChange(ctx, {
          taskId: other.task_id,
          evidenceDraftId: other.evidence_draft_id,
          changeKind: "superseded",
          previousStatus: status,
          newStatus: "superseded",
          objectHash: other.evidence_version_hash,
          actor: user,
          reason: `Superseded by the restoration of ${args.evidenceDraftId}.`,
          now,
        });
      }
    }

    await ctx.db.patch(draft._id, { draft_status: restoredStatus, updated_at: now });
    await recordHeadChange(ctx, {
      taskId: draft.task_id,
      evidenceDraftId: draft.evidence_draft_id,
      changeKind: "restored",
      previousStatus: retiredStatus,
      newStatus: restoredStatus,
      objectHash: draft.evidence_version_hash,
      actor: user,
      reason,
      now,
    });

    const previousTaskStatus = task.status;
    await ctx.db.patch(task._id, {
      status: "needs_review",
      assigned_to: task.assigned_to ?? draft.created_by,
      claimed_by: task.claimed_by ?? draft.created_by,
      claimed_at: task.claimed_at ?? now,
      updated_at: now,
      last_event_at: now,
    });
    await appendTaskEvent(ctx, {
      taskId: draft.task_id,
      eventType: "draft_restored",
      actorUserId: user._id,
      actorRole: chooseActorRole(user, ["ra", "reviewer", "curator", "admin"]),
      previousStatus: previousTaskStatus,
      newStatus: "needs_review",
      evidenceDraftId: draft.evidence_draft_id,
      evidenceVersionHash: draft.evidence_version_hash,
      reason,
    });

    return {
      evidence_draft_id: draft.evidence_draft_id,
      task_id: draft.task_id,
      task_status: "needs_review" as const,
      draft_status: restoredStatus,
      evidence_version_hash: draft.evidence_version_hash,
    };
  },
});

// marks the author's other active (submitted/unresolved_note) drafts on the
// task as superseded so only one active submission exists per author; indexed
// per-status reads cover every draft, however many the task holds
async function supersedeOtherActiveDrafts(
  ctx: MutationCtx,
  draft: Doc<"evidence_drafts">,
  user: Doc<"users">,
  now: number,
): Promise<void> {
  for (const status of ["submitted", "unresolved_note"] as const) {
    const others = await ctx.db
      .query("evidence_drafts")
      .withIndex("by_task_creator_status", (q) =>
        q.eq("task_id", draft.task_id).eq("created_by", draft.created_by).eq("draft_status", status),
      )
      .take(21);
    if (others.length > 20) {
      throw new Error("This contributor has more than 20 active drafts for the task. Ask JB to repair the duplicate active set before continuing.");
    }
    for (const otherDraft of others) {
      if (otherDraft._id !== draft._id) {
        // a generic submission must never displace an active rapid
        // observation; only rapidEntry's correction path may supersede it
        if (isRapidCurrentDraft(otherDraft)) {
          throw new Error(
            "This task holds a rapid current observation awaiting review. Correct that observation through the rapid entry path instead of submitting separate evidence.",
          );
        }
        await ctx.db.patch(otherDraft._id, {
          draft_status: "superseded",
          updated_at: now,
        });
        await recordHeadChange(ctx, {
          taskId: otherDraft.task_id,
          evidenceDraftId: otherDraft.evidence_draft_id,
          changeKind: "superseded",
          previousStatus: status,
          newStatus: "superseded",
          objectHash: otherDraft.evidence_version_hash,
          actor: user,
          reason: `Superseded by the author's later submission ${draft.evidence_draft_id}.`,
          now,
        });
      }
    }
  }
}

async function markDraftSubmitted(
  ctx: MutationCtx,
  draft: Doc<"evidence_drafts">,
  task: Doc<"tasks">,
  user: Doc<"users">,
  now: number,
  note: string | undefined,
  clientContext?: unknown,
  evidenceVersionHash?: string,
) {
  await ctx.db.patch(draft._id, { draft_status: "submitted", updated_at: now });
  await supersedeOtherActiveDrafts(ctx, draft, user, now);
  await ctx.db.patch(task._id, {
    status: "needs_review",
    updated_at: now,
    last_event_at: now,
  });
  return await appendTaskEvent(ctx, {
    taskId: draft.task_id,
    eventType: "submitted_for_review",
    actorUserId: user._id,
    actorRole: chooseActorRole(user, ["ra", "reviewer", "curator", "admin"]),
    previousStatus: task.status,
    newStatus: "needs_review",
    evidenceDraftId: draft.evidence_draft_id,
    reason: note,
    clientContext,
    evidenceVersionHash,
  });
}

const closedTaskStatuses = new Set(["reviewed", "pi_accepted", "exported"]);
// rows a re-import must never rewrite: decided rows are what a decision
// refers to, and a superseded or withdrawn row was retired by its author or
// by a later submission; re-importing over any of them would resurrect it
// as active content (docs/development/evidence-versions.md, lifecycle)
const finalDraftStatuses = new Set(["accepted_for_export", "rejected", "superseded", "withdrawn"]);

async function upsertSpreadsheetBatch(
  ctx: any,
  batch: any,
  user: Doc<"users">,
  now: number,
): Promise<"inserted" | "updated"> {
  assertMaxString("batch id", batch.batch_id, MEDIUM_TEXT_MAX);
  assertMaxString("batch notes", batch.notes, TASK_BRIEF_MAX);
  const existing = await ctx.db
    .query("task_batches")
    .withIndex("by_batch_id", (q: any) => q.eq("batch_id", batch.batch_id))
    .unique();
  if (existing === null) {
    await ctx.db.insert("task_batches", {
      ...batch,
      status: batch.status ?? "active",
      created_by: user._id,
      created_at: now,
      updated_at: now,
    });
    return "inserted";
  }
  await ctx.db.patch(existing._id, {
    country_code: batch.country_code,
    source_kind: batch.source_kind,
    source_manifest_id: batch.source_manifest_id,
    target_years: batch.target_years,
    status: batch.status ?? existing.status,
    notes: batch.notes,
    updated_at: now,
  });
  return "updated";
}

async function upsertSpreadsheetTask(ctx: any, taskRecord: any, user: Doc<"users">, now: number) {
  assertMaxString("task id", taskRecord.task_id, MEDIUM_TEXT_MAX);
  assertMaxString("task name", taskRecord.name, MEDIUM_TEXT_MAX);
  assertMaxString("task brief", taskRecord.task_brief, TASK_BRIEF_MAX);
  const actorRole = chooseActorRole(user, ["service", "admin"]);
  const existing = await ctx.db
    .query("tasks")
    .withIndex("by_task_id", (q: any) => q.eq("task_id", taskRecord.task_id))
    .unique();
  if (existing !== null) assertImportKeepsCountry(existing, taskRecord.country_code);
  if (existing === null) {
    const status = taskRecord.status ?? "needs_review";
    await ctx.db.insert("tasks", {
      ...taskRecord,
      status,
      nearby_site_refs: taskRecord.nearby_site_refs ?? [],
      automated_checks: taskRecord.automated_checks ?? [],
      created_at: now,
      updated_at: now,
      last_event_at: now,
    });
    await appendTaskEvent(ctx, {
      taskId: taskRecord.task_id,
      eventType: "imported",
      actorUserId: user._id,
      actorRole,
      newStatus: status,
      reason: `Imported from spreadsheet batch ${taskRecord.batch_id}.`,
    });
    return "inserted";
  }

  // an import never decides a task: a closed existing task keeps its status,
  // and an imported decided status (reviewed, pi_accepted, exported) is not
  // applied to an existing task, so a reopened task cannot reach export
  // without a new acceptance (jb ruling 2026-10-15)
  const status = closedTaskStatuses.has(existing.status)
    || (taskRecord.status !== undefined && isDecidedTaskStatus(taskRecord.status))
    ? existing.status
    : taskRecord.status ?? "needs_review";
  await ctx.db.patch(existing._id, {
    ...taskRecord,
    status,
    assigned_to: existing.assigned_to,
    claimed_by: existing.claimed_by,
    claimed_at: existing.claimed_at,
    nearby_site_refs: taskRecord.nearby_site_refs ?? existing.nearby_site_refs,
    automated_checks: taskRecord.automated_checks ?? existing.automated_checks,
    source_context: taskRecord.source_context ?? existing.source_context,
    updated_at: now,
    last_event_at: now,
  });
  await appendTaskEvent(ctx, {
    taskId: taskRecord.task_id,
    eventType: "imported",
    actorUserId: user._id,
    actorRole,
    previousStatus: existing.status,
    newStatus: status,
    reason: `Updated from spreadsheet batch ${taskRecord.batch_id}.`,
  });
  return "updated";
}

// the members a write sends, without the ones it leaves unset; a patch
// keeps a stored member the write omits
function definedMembers<T extends object>(value: T): Partial<T> {
  return Object.fromEntries(Object.entries(value).filter(([, member]) => member !== undefined)) as Partial<T>;
}

// the record a write leaves: the stored row with the written object over it,
// a member written as undefined removed, as a Convex patch removes it
function patched<T extends object>(existing: T | null, written: object): T {
  const record = { ...(existing ?? {}), ...written } as Record<string, unknown>;
  for (const [key, value] of Object.entries(written)) if (value === undefined) delete record[key];
  return record as T;
}

// deep-time stage 1: what each date field of a record means for the checks
// stage 1 adds: the value as stored, its purpose (an observation, a
// documentary source's date, the lifecycle date) and the confirmer of that
// value, if the record lists one. an empty field reads as empty
type DatedRecord = Parameters<typeof evidenceDateFields>[0] & { confirmed_dates?: ConfirmedDate[] };
function dateFieldReadings(record: DatedRecord): Record<EvidenceDateFieldName, string> {
  const fields = evidenceDateFields(record);
  const reading = (name: EvidenceDateFieldName) => {
    const field = fields.find((date) => (name === "lifecycle_date") === (date.key === "lifecycle_date"));
    if (field === undefined) return "";
    const confirmer = (record.confirmed_dates ?? []).find((entry) => entry.date === field.value)?.confirmed_by ?? "";
    return JSON.stringify([field.key, record[name] ?? "", field.value, confirmer]);
  };
  return { source_date_or_capture_date: reading("source_date_or_capture_date"), lifecycle_date: reading("lifecycle_date") };
}

// deep-time stage 1: the date fields a write passes through the checks stage
// 1 adds. a first submission (no stored record, a stored draft, or a row
// withdrawn before it was ever submitted) passes every field. a write to an
// already-submitted record passes each field whose value, purpose or
// applicable confirmation differs between the stored row and the record the
// exact written object leaves; a field that keeps all three is not re-checked
function datesToCheck(
  existing: (DatedRecord & { draft_status: string }) | null,
  written: object,
  firstSubmission: boolean,
): EvidenceDateFieldName[] {
  if (existing === null || firstSubmission) return [...EVIDENCE_DATE_FIELD_NAMES];
  const before = dateFieldReadings(existing);
  const after = dateFieldReadings(patched(existing, written));
  return EVIDENCE_DATE_FIELD_NAMES.filter((field) => before[field] !== after[field]);
}

// deep-time stage 1 (ruling 7): the confirmed dates a record holds after a
// write. a list the write sends replaces the stored one (its writer's roles
// were checked); otherwise a stored entry survives only while every field
// that holds its date kept that date for the same purpose, so a changed date
// loses its confirmation, a restored date needs a new one, and the same text
// set in another field needs a fresh confirmation
function effectiveConfirmations(
  existing: Parameters<typeof evidenceDateFields>[0] & { confirmed_dates?: ConfirmedDate[] } | null,
  incoming: Parameters<typeof evidenceDateFields>[0] & { confirmed_dates?: ConfirmedDate[] },
): ConfirmedDate[] | undefined {
  if (incoming.confirmed_dates !== undefined) return incoming.confirmed_dates;
  if (existing === null) return undefined;
  return carriedConfirmations(
    existing.confirmed_dates,
    evidenceDateFields(existing),
    evidenceDateFields({ ...existing, ...definedMembers(incoming) }),
  );
}

// a save may not write the year 0000 into a date field it changes
function assertNoNewYearZero(
  existing: { source_date_or_capture_date?: string; lifecycle_date?: string } | null,
  incoming: { source_date_or_capture_date?: string; lifecycle_date?: string },
): void {
  for (const [field, label] of [["source_date_or_capture_date", "The source or capture date"], ["lifecycle_date", "The lifecycle date"]] as const) {
    if (incoming[field] !== undefined && incoming[field] !== existing?.[field]) assertNoYearZero(label, incoming[field]);
  }
}

async function importSubmittedSpreadsheetDraft(
  ctx: any,
  item: any,
  user: Doc<"users">,
  now: number,
): Promise<"inserted" | "updated" | "skipped_final"> {
  assertMaxString("submitter email", item.submitter_email, MEDIUM_TEXT_MAX);
  assertMaxString("submitter name", item.submitter_name, MEDIUM_TEXT_MAX);
  assertTaskReasonLimit("submission note", item.submit_note);
  assertNotRapidContract(item.draft, "spreadsheet import");
  assertEvidenceDraftLimits(item.draft);
  assertConfirmers(item.draft.confirmed_dates, confirmersForRoles(user.roles));
  const task = await getTaskOrThrow(ctx, item.task_id);

  const draftId = item.evidence_draft_id ?? `${item.task_id}:spreadsheet:${now}`;
  const existing = await ctx.db
    .query("evidence_drafts")
    .withIndex("by_evidence_draft_id", (q: any) => q.eq("evidence_draft_id", draftId))
    .unique();
  // the 0.1.7 column contract applies to every incoming row, a decided one too
  assertWideEvidenceRowFields(item.draft.generated_wide_row, taskTargetYears(task));

  // the exact object this import writes, defaults included; the patch keeps a
  // stored member the row omits, and a stored confirmation only while its
  // date and purpose are unchanged
  const confirmed = effectiveConfirmations(existing, item.draft);
  const draftRecord = {
    evidence_draft_id: draftId,
    task_id: item.task_id,
    draft_status: "submitted",
    created_by: existing?.created_by ?? user._id,
    created_at: existing?.created_at ?? now,
    updated_at: now,
    privacy_flag: item.draft.privacy_flag ?? "clear",
    licence_flag: item.draft.licence_flag ?? "needs_review",
    ...item.draft,
    confirmed_dates: confirmed,
  };
  // deep-time stage 1: the date checks made before stage 1 apply to the
  // incoming row on every import, as before, a decided row included; the
  // checks stage 1 adds apply to the record the patch leaves, to every date
  // field on a first submission and otherwise to the fields the patch changes
  const floorYear = dateFloorYear(task.country_code);
  if (existing !== null && finalDraftStatuses.has(existing.draft_status)) {
    assertEvidenceDraftSubmission(item.draft, false, floorYear, { record: patched(existing, draftRecord), changed: [] });
    return "skipped_final";
  }
  // an existing record the import would write stays bound to its own task,
  // as on the direct and atomic save routes: the import neither moves it nor
  // checks it against another task's floor. a decided row is skipped above,
  // as before
  if (existing !== null && existing.task_id !== item.task_id) {
    throw new Error("This evidence record belongs to another task; import it under its own task.");
  }
  const importFirst = existing === null || await isFirstSubmission(ctx, existing);
  await assertCitedSourcePurpose(ctx, importFirst ? null : existing, patched(existing, draftRecord));
  assertEvidenceDraftSubmission(item.draft, false, floorYear, {
    record: patched(existing, draftRecord),
    changed: datesToCheck(existing, draftRecord, importFirst),
  });
  const actorRole = chooseActorRole(user, ["service", "admin"]);
  // the task-level intake gate (pi ruling 2026-09-11) covers the import
  // route too: a decided draft is skipped above, but a new draft id must
  // not land fresh evidence on a reviewed, pi-accepted, or exported task
  // (review finding 2026-09-12). the refusal fails the whole batch, as
  // every other gated route fails its call; reopen the task and rerun
  const gateRefusal = evidenceIntakeRefusal(task.status);
  if (gateRefusal !== null) {
    throw new Error(`Task ${item.task_id}: ${gateRefusal}`);
  }
  assertNotRapidContract(existing, "spreadsheet import");

  let draftRowId: Doc<"evidence_drafts">["_id"];
  if (existing === null) {
    draftRowId = await ctx.db.insert("evidence_drafts", draftRecord);
  } else {
    await ctx.db.patch(existing._id, draftRecord);
    draftRowId = existing._id;
  }
  // a re-import with changed content becomes a child version of the
  // earlier import; unchanged content returns the existing version
  const version = await recordEvidenceVersion(ctx, { draftRowId, actor: user, kind: "spreadsheet_import", now });

  const nextTaskStatus = closedTaskStatuses.has(task.status) ? task.status : "needs_review";
  await ctx.db.patch(task._id, {
    status: nextTaskStatus,
    updated_at: now,
    last_event_at: now,
  });
  await appendTaskEvent(ctx, {
    taskId: item.task_id,
    eventType: "submitted_for_review",
    actorUserId: user._id,
    actorRole,
    previousStatus: task.status,
    newStatus: nextTaskStatus,
    evidenceDraftId: draftId,
    reason: item.submit_note ?? "Imported from a spreadsheet submission.",
    evidenceVersionHash: version.object_hash,
    clientContext: {
      source: "spreadsheet_submission_import",
      submitter_email: item.submitter_email,
      submitter_name: item.submitter_name,
    },
  });

  return existing === null ? "inserted" : "updated";
}

export const saveEvidenceDraftArgs = v.object({
    taskId: v.string(),
    evidenceDraftId: v.optional(v.string()),
    draft: evidenceDraftInput,
    clientContext: v.optional(v.any()),
  });
export const saveEvidenceDraftResult = v.object({
    evidence_draft_id: v.string(),
    task_id: v.string(),
    task_status: v.union(v.literal("needs_review"), v.literal("reviewed"), v.literal("draft_saved")),
  });

// shared transaction body; the legacy endpoint retains its input and result contracts
export async function saveEvidenceDraftHandler(ctx: MutationCtx, args: typeof saveEvidenceDraftArgs.type): Promise<typeof saveEvidenceDraftResult.type> {
    const user = await requireUser(ctx, ["ra", "reviewer", "curator", "admin"]);
    const task = await getTaskOrThrow(ctx, args.taskId);
    assertOwnsOrCanReview(user._id, user.roles, task.assigned_to);
    const gateRefusal = evidenceIntakeRefusal(task.status);
    if (gateRefusal !== null) {
      throw new Error(gateRefusal);
    }
    assertNotRapidContract(args.draft, "the general draft route");
    assertEvidenceDraftLimits(args.draft);
    assertConfirmers(args.draft.confirmed_dates, confirmersForRoles(user.roles));
    assertWideEvidenceRowFields(args.draft.generated_wide_row, taskTargetYears(task));
    assertClientContextLimit(args.clientContext);
    // a cited register source must exist and be active before it is stored
    await resolveCitedSource(ctx, args.draft.source_id, args.draft.source_locator);

    const now = Date.now();
    const draftId = args.evidenceDraftId ?? `${args.taskId}:${user._id}:draft`;
    const existing = await ctx.db
      .query("evidence_drafts")
      .withIndex("by_evidence_draft_id", (q) => q.eq("evidence_draft_id", draftId))
      .unique();

    // the record's contract and owner are checked first, as before stage 1,
    // so nothing below reads another contributor's stored dates
    if (existing !== null) {
      assertNotRapidContract(existing, "the general draft route");
      if (existing.created_by !== user._id && !canReviewEvidence(user)) {
        throw new Error("Evidence draft belongs to another user.");
      }
    }
    // an edit is bound to the task its record belongs to: that task's country
    // sets the floor, its status the gate, and its history takes the event
    if (existing !== null && existing.task_id !== args.taskId) {
      throw new Error("This evidence record belongs to another task; save it under its own task.");
    }
    // deep-time stage 1: a date field this save changes may not name the year
    // 0000. the confirmed dates the record holds after the save follow
    // effectiveConfirmations, and the list must match the record as saved
    assertNoNewYearZero(existing, args.draft);
    const confirmed = effectiveConfirmations(existing, args.draft);
    if (existing === null) {
      const inserted = {
        evidence_draft_id: draftId,
        task_id: args.taskId,
        draft_status: "draft" as const,
        created_by: user._id,
        created_at: now,
        updated_at: now,
        privacy_flag: args.draft.privacy_flag ?? "clear",
        licence_flag: args.draft.licence_flag ?? "needs_review",
        ...args.draft,
        confirmed_dates: confirmed,
        observation_contract_version: args.draft.observation_contract_version ?? "guided_observation_v1",
      };
      assertConfirmedDates(confirmed, evidenceDateFields(inserted).map((field) => field.value));
      await assertCitedSourcePurpose(ctx, null, inserted);
      await ctx.db.insert("evidence_drafts", inserted);
    } else {
      if (
        existing.created_by === user._id
        && !canReviewEvidence(user)
        && ["submitted", "unresolved_note", "accepted_for_export", "rejected"].includes(existing.draft_status)
      ) {
        throw new Error("Submitted evidence cannot be edited directly. Start a revision instead.");
      }
      // a decided or superseded record stays on record for everyone: its
      // content is what a decision or a later version refers to
      if (["accepted_for_export", "rejected", "superseded", "withdrawn"].includes(existing.draft_status)) {
        throw new Error("A decided, superseded, or withdrawn record stays on record. Start a revision instead.");
      }
      const staysSubmitted = existing.draft_status === "submitted" || existing.draft_status === "unresolved_note";
      // the exact object this save writes
      const written = {
        ...args.draft,
        confirmed_dates: confirmed,
        observation_contract_version: args.draft.observation_contract_version ?? existing.observation_contract_version,
        privacy_flag: args.draft.privacy_flag ?? existing.privacy_flag,
        licence_flag: args.draft.licence_flag ?? existing.licence_flag,
        draft_status: staysSubmitted ? existing.draft_status : ("draft" as const),
        updated_at: now,
      };
      // the list must match the record as saved. a reviewer's edit of a
      // submitted record meets the checks stage 1 adds on each date field it
      // sets or changes; a field it leaves as stored is not re-checked, and no
      // other date check applied to this route before stage 1
      const record = patched(existing, written);
      await assertCitedSourcePurpose(ctx, existing, record);
      if (staysSubmitted) {
        assertEvidenceDraftDates(record, dateFloorYear(task.country_code), datesToCheck(existing, written, await isFirstSubmission(ctx, existing)));
      } else {
        assertConfirmedDates(confirmed, evidenceDateFields(record).map((field) => field.value));
      }
      await ctx.db.patch(existing._id, written);
      // only a review role reaches a submitted row here; the edit stays
      // possible but is recorded as an attributed child version of the
      // contributor's submission rather than a silent patch
      if (staysSubmitted) {
        const version = await recordEvidenceVersion(ctx, { draftRowId: existing._id, actor: user, kind: "reviewer_edit", now });
        if (version.created) {
          await appendTaskEvent(ctx, {
            taskId: args.taskId,
            eventType: "note_added",
            actorUserId: user._id,
            actorRole: chooseActorRole(user, ["reviewer", "curator", "admin"]),
            previousStatus: task.status,
            newStatus: task.status,
            evidenceDraftId: draftId,
            evidenceVersionHash: version.object_hash,
            reason: "Submitted evidence edited by a reviewer; recorded as a new evidence version.",
          });
        }
      }
    }

    const newTaskStatus = task.status === "needs_review" || task.status === "reviewed" ? task.status : ("draft_saved" as const);
    await ctx.db.patch(task._id, {
      assigned_to: task.assigned_to ?? user._id,
      claimed_by: task.claimed_by ?? user._id,
      claimed_at: task.claimed_at ?? now,
      status: newTaskStatus,
      updated_at: now,
      last_event_at: now,
    });
    await appendTaskEvent(ctx, {
      taskId: args.taskId,
      eventType: "draft_saved",
      actorUserId: user._id,
      actorRole: chooseActorRole(user, ["ra", "reviewer", "curator", "admin"]),
      previousStatus: task.status,
      newStatus: newTaskStatus,
      evidenceDraftId: draftId,
      clientContext: args.clientContext,
    });
    return { evidence_draft_id: draftId, task_id: args.taskId, task_status: newTaskStatus };
  }

export const saveEvidenceDraft = mutation({
  args: saveEvidenceDraftArgs.fields,
  returns: saveEvidenceDraftResult,
  handler: saveEvidenceDraftHandler,
});

export const importSubmittedEvidenceDrafts = mutation({
  args: {
    batch: taskBatchInput,
    tasks: v.array(taskInput),
    drafts: v.array(v.object({
      task_id: v.string(),
      evidence_draft_id: v.optional(v.string()),
      draft: evidenceDraftInput,
      submit_note: v.optional(v.string()),
      submitter_email: v.optional(v.string()),
      submitter_name: v.optional(v.string()),
    })),
  },
  returns: v.object({
    batch_id: v.string(),
    batch: v.union(v.literal("inserted"), v.literal("updated")),
    tasks: v.object({ inserted: v.number(), updated: v.number() }),
    drafts: v.object({ inserted: v.number(), updated: v.number(), skipped_final: v.number() }),
  }),
  handler: async (ctx, args) => {
    const user = await requireUser(ctx, ["admin", "service"]);
    const now = Date.now();
    const batchResult = await upsertSpreadsheetBatch(ctx, args.batch, user, now);
    const taskCounts = { inserted: 0, updated: 0 };
    const draftCounts = { inserted: 0, updated: 0, skipped_final: 0 };

    for (const taskRecord of args.tasks) {
      const result = await upsertSpreadsheetTask(ctx, taskRecord, user, now);
      taskCounts[result as "inserted" | "updated"] += 1;
    }

    for (const item of args.drafts) {
      const result = await importSubmittedSpreadsheetDraft(ctx, item, user, now);
      draftCounts[result as "inserted" | "updated" | "skipped_final"] += 1;
    }

    return {
      batch_id: args.batch.batch_id,
      batch: batchResult,
      tasks: taskCounts,
      drafts: draftCounts,
    };
  },
});

// per-status transition rules for starting a revision. a revision start
// moves the task only when the reviewer has already handed it back
// (changes_requested); while a submission or unresolved note awaits review
// the task keeps its queue status and the revision rides alongside until
// submitted. reviews:feedbackLoopMetrics keys on the changes_requested ->
// in_progress draft_saved event, so that pair must stay stable
const revisionTransitions = {
  changes_requested: "in_progress",
  needs_review: "needs_review",
  unresolved_note: "unresolved_note",
} as const;

export const reviseEvidenceDraftArgs = v.object({
    taskId: v.string(),
    // evidence-version.v1: a correction joins the submission's version
    // family; a new dated observation starts a family that follows it
    intent: v.optional(revisionIntent),
  });
export const reviseEvidenceDraftResult = v.object({
    task_id: v.string(),
    previous_evidence_draft_id: v.string(),
    evidence_draft_id: v.string(),
    task_status: v.union(
      v.literal("in_progress"),
      v.literal("needs_review"),
      v.literal("unresolved_note"),
    ),
  });

// shared transaction body; the legacy endpoint retains its input and result contracts
export async function reviseEvidenceDraftHandler(ctx: MutationCtx, args: typeof reviseEvidenceDraftArgs.type): Promise<typeof reviseEvidenceDraftResult.type> {
    const user = await requireUser(ctx, ["ra", "reviewer", "curator", "admin"]);
    const task = await getTaskOrThrow(ctx, args.taskId);
    const nextStatus = revisionTransitions[task.status as keyof typeof revisionTransitions];
    if (nextStatus === undefined) {
      throw new Error(
        "A revision can only start when the task status is changes_requested, needs_review, or unresolved_note.",
      );
    }
    // the task is the natural key from the RA UI; resolve the active
    // submission server-side so a stale client cannot clone the wrong
    // draft. unresolved-note tasks hold their evidence under the
    // unresolved_note draft status rather than submitted
    const latestByStatus = (status: "submitted" | "unresolved_note" | "draft") =>
      ctx.db
        .query("evidence_drafts")
        .withIndex("by_task_status", (q) => q.eq("task_id", args.taskId).eq("draft_status", status))
        .order("desc")
        .first();
    const candidates = [await latestByStatus("submitted"), await latestByStatus("unresolved_note")]
      .filter((draft): draft is Doc<"evidence_drafts"> => draft !== null)
      .sort((left, right) => right._creationTime - left._creationTime);
    const sourceDraft = candidates[0] ?? null;
    if (sourceDraft === null) {
      throw new Error("No submitted evidence draft or unresolved note found for this task.");
    }
    if (sourceDraft.created_by !== user._id && !canReview(user.roles)) {
      throw new Error("Evidence draft belongs to another user.");
    }
    // a rapid observation is never cloned into a generic draft: the
    // original stays on record and its author corrects it by submitting a
    // new current observation through rapidEntry:submitCurrentObservation
    if (isRapidCurrentDraft(sourceDraft)) {
      throw new Error(
        "This task holds a rapid current observation. Submit a corrected observation instead of revising; the original stays on record.",
      );
    }

    const now = Date.now();
    // reuse the author's newest editable draft instead of minting a second
    // clone: a repeat click or an unfinished earlier revision should
    // continue, not fork
    const latestEditable = await latestByStatus("draft");
    const existingRevision =
      latestEditable !== null && latestEditable.created_by === sourceDraft.created_by
        ? latestEditable
        : null;
    // a reused clone keeps the lineage it was opened with; asking for a
    // different intent is refused rather than silently ignored
    if (
      existingRevision !== null
      && args.intent !== undefined
      && existingRevision.revision_intent !== undefined
      && existingRevision.revision_intent !== args.intent
    ) {
      throw new Error(
        `An open revision of this evidence was started as a ${existingRevision.revision_intent === "correction" ? "correction" : "new observation"}; withdraw it before starting a ${args.intent === "correction" ? "correction" : "new observation"}.`,
      );
    }
    if (existingRevision !== null && task.status === nextStatus) {
      // no status transition pending and an editable draft already exists;
      // return it without a duplicate task event
      return {
        task_id: args.taskId,
        previous_evidence_draft_id: sourceDraft.evidence_draft_id,
        evidence_draft_id: existingRevision.evidence_draft_id,
        task_status: nextStatus,
      };
    }

    let revisionDraftId: string;
    if (existingRevision !== null) {
      revisionDraftId = existingRevision.evidence_draft_id;
    } else {
      revisionDraftId = `${sourceDraft.task_id}:${sourceDraft.created_by}:revision:${now}`;
      // import dedup keys stay on the original: the clone's content will be
      // edited, so a carried-over content hash would lie about what it holds
      const {
        _id: _sourceRowId,
        _creationTime: _sourceCreationTime,
        evidence_draft_id: _sourceDraftId,
        draft_status: _sourceDraftStatus,
        created_at: _sourceCreatedAt,
        updated_at: _sourceUpdatedAt,
        source_claim_key: _sourceSourceClaimKey,
        claim_hash: _sourceClaimHash,
        import_batch_id: _sourceImportBatchId,
        guided_submission_key: _sourceGuidedSubmissionKey,
        // the clone is a new record in the version graph: it links to the
        // source by locator and receives its own version when submitted
        evidence_version_hash: _sourceVersionHash,
        evidence_family_id: _sourceFamilyId,
        revision_of_evidence_draft_id: _sourceRevisionOf,
        revision_of_version_hash: _sourceRevisionOfVersion,
        revision_intent: _sourceRevisionIntent,
        ...draftContent
      } = sourceDraft;

      await ctx.db.insert("evidence_drafts", {
        ...draftContent,
        evidence_draft_id: revisionDraftId,
        draft_status: "draft",
        created_at: now,
        updated_at: now,
        revision_of_evidence_draft_id: sourceDraft.evidence_draft_id,
        // the version the contributor is correcting is pinned now; the
        // source may take later versions before this clone is submitted
        revision_of_version_hash: sourceDraft.evidence_version_hash,
        revision_intent: args.intent ?? "correction",
      });
    }
    if (existingRevision !== null && existingRevision.revision_of_evidence_draft_id === undefined) {
      await ctx.db.patch(existingRevision._id, {
        revision_of_evidence_draft_id: sourceDraft.evidence_draft_id,
        revision_of_version_hash: sourceDraft.evidence_version_hash,
        revision_intent: args.intent ?? "correction",
      });
    }
    await ctx.db.patch(task._id, {
      status: nextStatus,
      assigned_to: task.assigned_to ?? sourceDraft.created_by,
      claimed_by: task.claimed_by ?? sourceDraft.created_by,
      claimed_at: task.claimed_at ?? now,
      updated_at: now,
      last_event_at: now,
    });
    await appendTaskEvent(ctx, {
      taskId: sourceDraft.task_id,
      eventType: "draft_saved",
      actorUserId: user._id,
      actorRole: chooseActorRole(user, ["ra", "reviewer", "curator", "admin"]),
      previousStatus: task.status,
      newStatus: nextStatus,
      evidenceDraftId: revisionDraftId,
      reason: `Started revision from ${sourceDraft.draft_status === "unresolved_note" ? "unresolved note" : "submitted draft"} ${sourceDraft.evidence_draft_id}.`,
      clientContext: {
        revision_of_evidence_draft_id: sourceDraft.evidence_draft_id,
      },
    });

    return {
      task_id: sourceDraft.task_id,
      previous_evidence_draft_id: sourceDraft.evidence_draft_id,
      evidence_draft_id: revisionDraftId,
      task_status: nextStatus,
    };
  }

export const reviseEvidenceDraft = mutation({
  args: reviseEvidenceDraftArgs.fields,
  returns: reviseEvidenceDraftResult,
  handler: reviseEvidenceDraftHandler,
});

export const submitEvidenceDraftArgs = v.object({
    evidenceDraftId: v.string(),
    note: v.optional(v.string()),
    // optional idempotency token; without it a retry of unchanged content
    // still returns the existing version because the version is content-
    // addressed (evidence-version.v1)
    clientSubmissionId: v.optional(v.string()),
  });


// shared transaction body; the legacy endpoint retains its input and result contracts
export async function submitEvidenceDraftHandler(ctx: MutationCtx, args: typeof submitEvidenceDraftArgs.type): Promise<typeof submitEvidenceDraftResult.type> {
    const user = await requireUser(ctx, ["ra", "reviewer", "curator", "admin"]);
    assertTaskReasonLimit("submission note", args.note);
    if (args.clientSubmissionId !== undefined) assertRapidSubmissionId(args.clientSubmissionId);
    const draft = await getDraftOrThrow(ctx, args.evidenceDraftId);
    if (draft.created_by !== user._id && !canReview(user.roles)) {
      throw new Error("Evidence draft belongs to another user.");
    }
    assertNotRapidContract(draft, "the general submission route");
    const task = await getTaskOrThrow(ctx, draft.task_id);
    // the submission contract as before stage 1, on every call; the checks
    // stage 1 adds apply on the draft's first submission, since this route
    // writes no date of its own
    const first = await isFirstSubmission(ctx, draft);
    await assertCitedSourcePurpose(ctx, first ? null : draft, draft);
    assertEvidenceDraftSubmission(draft, false, dateFloorYear(task.country_code), {
      changed: datesToCheck(draft, {}, first),
    });
    // a receipt-backed retry answers from its receipt before the gate and
    // before any status write (review finding 2026-09-12: the draft and task
    // may have moved on since the receipted submission, and a retry that
    // fell through to markDraftSubmitted undid a review or a pi acceptance).
    // a token already bound to another caller or draft is refused as reuse
    if (args.clientSubmissionId !== undefined) {
      const receipt = await submissionReceipt(ctx, `submit:${user._id}:${args.clientSubmissionId}`);
      if (receipt !== null) {
        if (receipt.created_by !== user._id || receipt.evidence_draft_id !== draft.evidence_draft_id) {
          throw new Error("The submission identifier is already in use.");
        }
        return { task_id: draft.task_id, evidence_draft_id: args.evidenceDraftId, task_status: "needs_review" as const, evidence_version_hash: receipt.object_hash, deduped: true };
      }
    }
    const gateRefusal = evidenceIntakeRefusal(task.status);
    if (gateRefusal !== null) {
      throw new Error(gateRefusal);
    }
    assertWideEvidenceRowFields(draft.generated_wide_row, taskTargetYears(task));
    if (
      task.country_code === "NZ"
      && task.assigned_to !== undefined
      && draft.observation_contract_version === "guided_observation_v1"
    ) {
      throw new Error("Assigned guided tasks must submit evidence and periods together. Reload the portal and try again.");
    }
    const now = Date.now();
    // the version captures the row's content, which the status change
    // below does not touch; an unchanged resubmission returns the existing
    // version and leaves the task and its events alone
    const version = await recordEvidenceVersion(ctx, {
      draftRowId: draft._id,
      actor: user,
      kind: "submitted",
      now,
      idempotencyKey: args.clientSubmissionId === undefined ? undefined : `submit:${user._id}:${args.clientSubmissionId}`,
    });
    // a first submission whose content matches an existing version (one a
    // review or a migration wrote) is still recorded as a submission
    if (!version.created && draft.draft_status === "submitted" && !first) {
      return { task_id: draft.task_id, evidence_draft_id: args.evidenceDraftId, task_status: "needs_review" as const, evidence_version_hash: version.object_hash, deduped: true };
    }
    await markDraftSubmitted(ctx, draft, task, user, now, args.note, undefined, version.object_hash);
    return { task_id: draft.task_id, evidence_draft_id: args.evidenceDraftId, task_status: "needs_review" as const, evidence_version_hash: version.object_hash, deduped: false };
  }

export const submitEvidenceDraft = mutation({
  args: submitEvidenceDraftArgs.fields,
  returns: submitEvidenceDraftResult,
  handler: submitEvidenceDraftHandler,
});

const guidedSubmissionClientContext = v.object({
  source: v.optional(v.string()),
  country_code: v.optional(v.string()),
  batch_id: v.optional(v.string()),
  selected_target_year: v.optional(v.number()),
  page_path: v.optional(v.string()),
  portal_version: v.optional(v.string()),
});

// Final assigned-task submission is one Convex transaction: the evidence
// transition, period replacement, derived proposals, and events either all
// commit or all roll back. Saved draft cards therefore remain recoverable
// after any failed final submission.
export const submitEvidenceDraftWithOccupanciesArgs = v.object({
    evidenceDraftId: v.string(),
    note: v.optional(v.string()),
    clientSubmissionId: v.string(),
    segments: v.array(occupancySegmentInput),
    // pr-f: the function chain recorded under the period cards
    chain: v.optional(functionChainInput),
    // definition 0.1.7: the community-use links of occupancy_v2 periods
    links: v.optional(v.array(occupancyLinkInput)),
    clientContext: v.optional(guidedSubmissionClientContext),
  });


// shared transaction body; the legacy endpoint retains its input and result contracts
export async function submitEvidenceDraftWithOccupanciesHandler(ctx: MutationCtx, args: typeof submitEvidenceDraftWithOccupanciesArgs.type): Promise<typeof submitEvidenceDraftWithOccupanciesResult.type> {
    const user = await requireUser(ctx, ["ra", "reviewer", "curator", "admin"]);
    assertTaskReasonLimit("submission note", args.note);
    assertRapidSubmissionId(args.clientSubmissionId);
    assertMaxString("evidence draft id", args.evidenceDraftId, MEDIUM_TEXT_MAX);
    assertClientContextLimit(args.clientContext);
    const draft = await getDraftOrThrow(ctx, args.evidenceDraftId);
    if (draft.created_by !== user._id) {
      throw new Error("Only the contributor who saved this evidence can submit its periods.");
    }
    assertNotRapidContract(draft, "the guided evidence-and-periods route");
    const task = await getTaskOrThrow(ctx, draft.task_id);
    // as on the legacy route: the contract on every call, the checks stage 1
    // adds on the draft's first submission
    const firstSubmission = await isFirstSubmission(ctx, draft);
    await assertCitedSourcePurpose(ctx, firstSubmission ? null : draft, draft);
    assertEvidenceDraftSubmission(draft, false, dateFloorYear(task.country_code), {
      changed: datesToCheck(draft, {}, firstSubmission),
    });
    assertWideEvidenceRowFields(draft.generated_wide_row, taskTargetYears(task));
    const submissionKey = `${user._id}:${args.clientSubmissionId}`;

    if (draft.guided_submission_key !== undefined) {
      if (draft.guided_submission_key !== submissionKey) {
        throw new Error("This evidence has already been submitted. Refresh the task list before trying again.");
      }
      const existing = await ctx.db
        .query("site_occupancies")
        .withIndex("by_submission_key", (q) => q.eq("submission_key", submissionKey))
        .take(21);
      if (existing.length > 20) {
        throw new Error("This submission has more than 20 active periods. Ask JB to repair the duplicate set before continuing.");
      }
      const submittedForDraft = existing.filter(
        (row) => row.parent_evidence_draft_id === draft.evidence_draft_id,
      );
      // the version this submission's receipt names, not whatever the row
      // carries now (a reviewer may have written a later version since). a
      // guided submission recorded before the contract has no receipt and
      // no version, and none is invented for it
      const receipt = await submissionReceipt(ctx, `guided:${submissionKey}`);
      return {
        task_id: draft.task_id,
        evidence_draft_id: draft.evidence_draft_id,
        task_status: "needs_review" as const,
        occupancy_ids: submittedForDraft.map((row) => row.occupancy_id),
        derived_years: [],
        conflict_years: [],
        period_count: submittedForDraft.length,
        deduped: true,
        ...(receipt !== null ? { evidence_version_hash: receipt.object_hash } : {}),
      };
    }
    const gateRefusal = evidenceIntakeRefusal(task.status);
    if (gateRefusal !== null) {
      throw new Error(gateRefusal);
    }
    if (draft.draft_status !== "draft") {
      throw new Error("Submit periods against the current editable draft, not an earlier submitted version.");
    }
    // a lost reply can leave the browser retrying the same submission id
    // against a fresh draft after a reload; the rows already exist under
    // the key, so refuse rather than record a second set with the same ids
    const priorRows = await ctx.db
      .query("site_occupancies")
      .withIndex("by_submission_key", (q) => q.eq("submission_key", submissionKey))
      .take(1);
    if (priorRows.length > 0) {
      if (priorRows[0].created_by !== user._id) {
        throw new Error("The submission identifier is already in use.");
      }
      throw new Error(
        "These periods were already recorded against an earlier evidence version. Refresh the task list before trying again.",
      );
    }
    const requirement = assignedTaskPeriodProblem(task, draft, args.segments.length);
    if (requirement) throw new Error(requirement);

    const now = Date.now();
    const referenceDate = occupancyReferenceDate(draft.source_date_or_capture_date, now);
    if (args.segments.length > 0) {
      assertOccupancySet(args.segments, referenceDate, taskPoint(task), dateFloorYear(task.country_code), args.links);
      // the v1 cut-over (DECISION_DEFAULTS.refuse_v1_writes_from) holds on every contributor route
      assertV1WritesAccepted(args.segments, now);
      await intakeRateLimiter.limit(ctx, "occupancyPerUser", { key: user._id, throws: true });
      await intakeRateLimiter.limit(ctx, "occupancyGlobal", { throws: true });
    }
    // the chain is validated before any write so a bad chain leaves the
    // draft and its cards editable, exactly as a bad period does
    if (args.chain !== undefined) {
      if (args.segments.length === 0) {
        throw new Error("The function chain rests on the periods' source; record at least one period with it.");
      }
      assertFunctionChain(args.chain, referenceDate, dateFloorYear(task.country_code), functionChainContextFor(args.segments, args.links));
      assertChainAgreesWithPeriods(args.chain, args.segments);
    }
    const actorRole = chooseActorRole(user, ["ra", "reviewer", "curator", "admin"]);
    const submittedEventId = await markDraftSubmitted(ctx, draft, task, user, now, args.note, args.clientContext);
    await ctx.db.patch(draft._id, { guided_submission_key: submissionKey, updated_at: now });
    const { occupancyIds, derived } = await recordOccupancySet(ctx, {
      task,
      parent: draft,
      user,
      actorRole,
      submissionKey,
      submissionToken: args.clientSubmissionId,
      segments: args.segments,
      links: args.links,
      now,
      clientContext: args.clientContext,
      eventTaskStatus: "needs_review",
    });
    let functionYears: number[] = [];
    if (args.chain !== undefined) {
      const latestDraft = (await ctx.db.get(draft._id)) ?? draft;
      const recorded = await recordFunctionChain(ctx, {
        task,
        parent: latestDraft,
        user,
        actorRole,
        submissionKey,
        submissionToken: args.clientSubmissionId,
        chain: args.chain,
        segments: args.segments,
        links: args.links,
        referenceDate,
        now,
      });
      functionYears = recorded.derivedYears;
    }
    // the version is taken last so it captures the row with its periods and
    // chain as committed; the submission event then names it
    const version = await recordEvidenceVersion(ctx, {
      draftRowId: draft._id,
      actor: user,
      kind: "guided_submission",
      now,
      idempotencyKey: `guided:${submissionKey}`,
    });
    await ctx.db.patch(submittedEventId, { evidence_version_hash: version.object_hash });
    return {
      task_id: draft.task_id,
      evidence_draft_id: draft.evidence_draft_id,
      task_status: "needs_review" as const,
      occupancy_ids: occupancyIds,
      derived_years: derived.years,
      conflict_years: derived.conflicts,
      derived_function_years: functionYears,
      period_count: args.segments.length,
      deduped: false,
      evidence_version_hash: version.object_hash,
    };
  }

export const submitEvidenceDraftWithOccupancies = mutation({
  args: submitEvidenceDraftWithOccupanciesArgs.fields,
  returns: submitEvidenceDraftWithOccupanciesResult,
  handler: submitEvidenceDraftWithOccupanciesHandler,
});

export const submitUnresolvedNote = mutation({
  args: {
    evidenceDraftId: v.string(),
    note: v.optional(v.string()),
  },
  returns: v.object({
    task_id: v.string(),
    evidence_draft_id: v.string(),
    task_status: v.literal("unresolved_note"),
    evidence_version_hash: v.string(),
  }),
  handler: async (ctx, args) => {
    const user = await requireUser(ctx, ["ra", "reviewer", "curator", "admin"]);
    assertTaskReasonLimit("unresolved note", args.note);
    const draft = await getDraftOrThrow(ctx, args.evidenceDraftId);
    if (
      draft.created_by !== user._id
      && !canReview(user.roles)
    ) {
      throw new Error("Evidence draft belongs to another user.");
    }
    assertNotRapidContract(draft, "the unresolved-note route");
    const task = await getTaskOrThrow(ctx, draft.task_id);
    // the contract on every call; the checks stage 1 adds on the draft's
    // first submission
    const firstSubmission = await isFirstSubmission(ctx, draft);
    await assertCitedSourcePurpose(ctx, firstSubmission ? null : draft, draft);
    assertEvidenceDraftSubmission(draft, true, dateFloorYear(task.country_code), {
      changed: datesToCheck(draft, {}, firstSubmission),
    });
    const gateRefusal = evidenceIntakeRefusal(task.status);
    if (gateRefusal !== null) {
      throw new Error(gateRefusal);
    }
    const now = Date.now();

    const version = await recordEvidenceVersion(ctx, { draftRowId: draft._id, actor: user, kind: "unresolved_note", now });
    await ctx.db.patch(draft._id, {
      draft_status: "unresolved_note",
      updated_at: now,
    });
    await supersedeOtherActiveDrafts(ctx, draft, user, now);
    await ctx.db.patch(task._id, {
      status: "unresolved_note",
      updated_at: now,
      last_event_at: now,
    });
    await appendTaskEvent(ctx, {
      taskId: draft.task_id,
      eventType: "submitted_unresolved_note",
      actorUserId: user._id,
      actorRole: chooseActorRole(user, ["ra", "reviewer", "curator", "admin"]),
      previousStatus: task.status,
      newStatus: "unresolved_note",
      evidenceDraftId: args.evidenceDraftId,
      reason: args.note,
      evidenceVersionHash: version.object_hash,
    });
    return { task_id: draft.task_id, evidence_draft_id: args.evidenceDraftId, task_status: "unresolved_note" as const, evidence_version_hash: version.object_hash };
  },
});
