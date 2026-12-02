import { v } from "convex/values";
import { internalMutation, mutation, query } from "./_generated/server";
import type { Doc } from "./_generated/dataModel";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import {
  locationAssertionInput,
  probableSameAsInput,
  projectRole,
  reviewDecisionStatus,
  taskBatchInput,
  taskEventType,
  taskInput,
  taskPriority,
  taskStatus,
  taskStatusValues,
  taskType,
} from "./model";
import { assertOwnsOrCanReview, canReview, chooseActorRole, requireUser } from "./lib/auth";
import { targetYearsOrEmpty } from "./lib/countryYears";
import { assertAssertionMatchesTaskPoint, assertCountryAllowsAssertionMode } from "./lib/locationAssertions";
import { issueBatchId, manualBatchId } from "./lib/rapidEntry";
import { assertProbableSameAsInputs, probableSameAsCheck } from "./lib/probableSameAs";
import { recordProbableSameAsReciprocals, resolveProbableSameAsRefs } from "./lib/probableSameAsRecords";
import {
  MEDIUM_TEXT_MAX,
  SHORT_TEXT_MAX,
  TASK_BRIEF_MAX,
  TASK_NAME_MAX,
  TASK_REASON_MAX,
  assertClientContextLimit,
  assertMaxString,
  assertTaskReasonLimit,
} from "./lib/limits";
import { DECIDED_REOPEN_REASON_MIN, isDecidedTaskStatus, sideRouteRefusal } from "./lib/intakeGate";
import { isRateLimitError } from "@convex-dev/rate-limiter";
import { intakeRateLimiter } from "./lib/rateLimits";
import { appendTaskEvent } from "./lib/taskEvents";
import { assertImportKeepsCountry } from "./lib/taskCountry";
import { evidenceDraftDoc, reviewDecisionDoc, taskDoc, taskEventDoc, userDoc } from "./lib/validators";

type IssueTaskType =
  | "possible_duplicate"
  | "verify_existing_site"
  | "submitted_in_error"
  | "geometry_check"
  | "osm_identity_link"
  | "other";

function taskIdSlug(name: string): string {
  // keep human-readable task ids stable without letting names dominate ids
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 48);
  return slug || "pow";
}

function manualTaskId(countryCode: string, name: string, now: number): string {
  return `${countryCode.toLowerCase()}-candidate-${now}-${taskIdSlug(name)}`;
}

function issueTaskBrief(issueType: IssueTaskType): string {
  switch (issueType) {
    case "possible_duplicate":
      return "Review this RA-reported possible duplicate and confirm whether the two points are one place of worship before any export.";
    case "verify_existing_site":
      return "Review this RA-reported existing-site concern and confirm the mapped place of worship state before any export.";
    case "submitted_in_error":
      return "Review this RA-reported challenge: the reporter believes this entry was submitted in error and should not stand as a place of worship record. Confirm or refute against sources before any export.";
    case "geometry_check":
      return "Review this RA-reported geometry concern and confirm that the point location represents the worship site before any export.";
    case "osm_identity_link":
      return "Review this RA-reported OSM identity link and confirm the matched OSM object before any export.";
    case "other":
      return "Review this RA-reported issue and decide the required triage action before any export.";
  }
}

async function getTaskOrThrow(ctx: QueryCtx | MutationCtx, taskId: string): Promise<Doc<"tasks">> {
  const task = await ctx.db
    .query("tasks")
    .withIndex("by_task_id", (q) => q.eq("task_id", taskId))
    .unique();
  if (task === null) {
    throw new Error(`Task not found: ${taskId}`);
  }
  return task;
}

// claim, release, skip and provisional close have no reason to record, so
// they refuse a decided task outright; reopenTask is the one route back
function assertSideRouteAllowed(taskStatus: string): void {
  const refusal = sideRouteRefusal(taskStatus);
  if (refusal !== null) {
    throw new Error(refusal);
  }
}

// shared with revisionSeed.ts, which seeds through the same task shape
export function assertTaskSeedTextLimits(taskRecord: {
  task_id: string;
  batch_id: string;
  country_code: string;
  matched_current_site_id?: string;
  candidate_site_id?: string;
  source_record_id?: string;
  matched_osm_id?: string;
  name: string;
  address?: string;
  locality?: string;
  task_brief: string;
  automated_checks?: Array<{
    check_id: string;
    severity?: string;
    message: string;
    suggested_action?: string;
  }>;
}): void {
  assertMaxString("task id", taskRecord.task_id, MEDIUM_TEXT_MAX);
  assertMaxString("batch id", taskRecord.batch_id, MEDIUM_TEXT_MAX);
  assertMaxString("country code", taskRecord.country_code, SHORT_TEXT_MAX);
  assertMaxString("matched current site id", taskRecord.matched_current_site_id, MEDIUM_TEXT_MAX);
  assertMaxString("candidate site id", taskRecord.candidate_site_id, MEDIUM_TEXT_MAX);
  assertMaxString("source record id", taskRecord.source_record_id, MEDIUM_TEXT_MAX);
  assertMaxString("matched OSM id", taskRecord.matched_osm_id, MEDIUM_TEXT_MAX);
  assertMaxString("task name", taskRecord.name, TASK_NAME_MAX);
  assertMaxString("task address", taskRecord.address, MEDIUM_TEXT_MAX);
  assertMaxString("task locality", taskRecord.locality, MEDIUM_TEXT_MAX);
  assertMaxString("task brief", taskRecord.task_brief, TASK_BRIEF_MAX);
  for (const check of taskRecord.automated_checks ?? []) {
    assertMaxString("automated check id", check.check_id, MEDIUM_TEXT_MAX);
    assertMaxString("automated check severity", check.severity, SHORT_TEXT_MAX);
    assertMaxString("automated check message", check.message, TASK_BRIEF_MAX);
    assertMaxString("automated check suggested action", check.suggested_action, MEDIUM_TEXT_MAX);
  }
}

type ListTasksArgs = {
  countryCode: string;
  batchId?: string;
  status?: Doc<"tasks">["status"];
  priority?: Doc<"tasks">["priority"];
  limit?: number;
};

// the listTasks read, shared with raLanding so the role-scoped promotion
// gates hold by one body of code and cannot drift between the two queries
async function listTasksFor(ctx: QueryCtx, user: Doc<"users">, args: ListTasksArgs): Promise<Doc<"tasks">[]> {
  // promotion gate (docs/development/revision-pipeline-all-countries.md,
  // phase R1): tasks in a draft batch stay invisible to RA queues until a
  // curator promotes the batch to active. Reviewers and above still see
  // draft batches so they can inspect a seed before promotion.
  const privileged = canReview(user.roles);
  const limit = Math.min(Math.max(args.limit ?? 250, 1), 1000);
  const batchId = args.batchId;
  if (batchId !== undefined && !privileged) {
    const scopedBatch = await ctx.db
      .query("task_batches")
      .withIndex("by_batch_id", (q) => q.eq("batch_id", batchId))
      .unique();
    if (scopedBatch !== null && scopedBatch.status === "draft") {
      return [];
    }
  }
  let tasks: Doc<"tasks">[];
  if (batchId !== undefined && args.status !== undefined) {
    const status = args.status;
    tasks = await ctx.db
      .query("tasks")
      .withIndex("by_batch_status", (q) => q.eq("batch_id", batchId).eq("status", status))
      .take(limit);
  } else if (batchId !== undefined) {
    tasks = await ctx.db
      .query("tasks")
      .withIndex("by_batch_status", (q) => q.eq("batch_id", batchId))
      .take(limit);
  } else if (args.status !== undefined) {
    const status = args.status;
    tasks = await ctx.db
      .query("tasks")
      .withIndex("by_country_status", (q) =>
        q.eq("country_code", args.countryCode).eq("status", status),
      )
      .take(limit);
  } else {
    // per-status indexed reads keep every status bucket represented; a
    // single prefix take would fill up on alphabetically-early statuses
    const collected: Doc<"tasks">[] = [];
    for (const status of taskStatusValues) {
      collected.push(
        ...(await ctx.db
          .query("tasks")
          .withIndex("by_country_status", (q) => q.eq("country_code", args.countryCode).eq("status", status))
          .take(limit)),
      );
    }
    tasks = collected
      .sort((left, right) => left._creationTime - right._creationTime)
      .slice(0, limit);
  }

  if (batchId !== undefined) {
    tasks = tasks.filter((task) => task.country_code === args.countryCode);
  }

  // country-wide reads for non-privileged users also exclude draft
  // batches; a country has at most a handful of them at a time
  if (!privileged) {
    const draftBatches = await ctx.db
      .query("task_batches")
      .withIndex("by_country_status", (q) =>
        q.eq("country_code", args.countryCode).eq("status", "draft"),
      )
      .collect();
    if (draftBatches.length > 0) {
      const draftBatchIds = new Set(draftBatches.map((batch) => batch.batch_id));
      tasks = tasks.filter((task) => !draftBatchIds.has(task.batch_id));
    }
  }

  if (args.priority !== undefined) {
    return tasks.filter((task) => task.priority === args.priority);
  }
  return tasks;
}

export const listTasks = query({
  args: {
    countryCode: v.string(),
    batchId: v.optional(v.string()),
    status: v.optional(taskStatus),
    priority: v.optional(taskPriority),
    limit: v.optional(v.number()),
  },
  returns: v.array(taskDoc),
  handler: async (ctx, args) => {
    const user = await requireUser(ctx, ["ra", "reviewer", "curator", "admin", "service"]);
    return await listTasksFor(ctx, user, args);
  },
});

async function latestDraftForTask(
  ctx: QueryCtx,
  taskId: string,
  user: Doc<"users">,
): Promise<Doc<"evidence_drafts"> | null> {
  // collect the task's drafts (indexed prefix bounds reads to one task) and
  // sort in js: the index orders by draft_status before creation time, so a
  // take() here would truncate by status, not recency
  const drafts = (await ctx.db
    .query("evidence_drafts")
    .withIndex("by_task_status", (q) => q.eq("task_id", taskId))
    .collect())
    .sort((left, right) => right._creationTime - left._creationTime);
  if (canReview(user.roles)) {
    return drafts[0] ?? null;
  }
  return drafts.find((draft) => draft.created_by === user._id) ?? null;
}

async function latestReviewDecision(ctx: QueryCtx, taskId: string): Promise<Doc<"review_decisions"> | null> {
  const decisions = await ctx.db
    .query("review_decisions")
    .withIndex("by_task", (q) => q.eq("task_id", taskId))
    .take(50);
  return decisions.sort((left, right) => right.created_at - left.created_at)[0] ?? null;
}

type ListMyTasksArgs = {
  statuses?: Doc<"tasks">["status"][];
  countryCode?: string;
  batchId?: string;
  limit?: number;
};

type MyTaskRow = {
  task: Doc<"tasks">;
  latestDraft: Doc<"evidence_drafts"> | null;
  latestReview: Doc<"review_decisions"> | null;
};

// the listMyTasks read, shared with raLanding
async function listMyTasksFor(ctx: QueryCtx, user: Doc<"users">, args: ListMyTasksArgs): Promise<MyTaskRow[]> {
  const limit = Math.min(Math.max(args.limit ?? 100, 1), 500);
  const statuses = args.statuses ?? [
    "in_progress",
    "draft_saved",
    "needs_review",
    "unresolved_note",
    "changes_requested",
    "skipped",
    "reviewed",
    "pi_accepted",
    "exported",
  ];
  const results: Doc<"tasks">[] = [];
  for (const status of statuses) {
    const tasks = await ctx.db
      .query("tasks")
      .withIndex("by_assignee_status", (q) => q.eq("assigned_to", user._id).eq("status", status))
      .take(limit);
    results.push(...tasks);
  }
  const filtered = results
    .filter((task) => args.countryCode === undefined || task.country_code === args.countryCode)
    .filter((task) => args.batchId === undefined || task.batch_id === args.batchId)
    .sort((left, right) => (right.last_event_at ?? right.updated_at) - (left.last_event_at ?? left.updated_at))
    .slice(0, limit);

  const rows = [];
  for (const task of filtered) {
    rows.push({
      task,
      latestDraft: await latestDraftForTask(ctx, task.task_id, user),
      latestReview: await latestReviewDecision(ctx, task.task_id),
    });
  }
  return rows;
}

export const listMyTasks = query({
  args: {
    statuses: v.optional(v.array(taskStatus)),
    countryCode: v.optional(v.string()),
    batchId: v.optional(v.string()),
    limit: v.optional(v.number()),
  },
  returns: v.array(v.object({
    task: taskDoc,
    latestDraft: v.union(evidenceDraftDoc, v.null()),
    latestReview: v.union(reviewDecisionDoc, v.null()),
  })),
  handler: async (ctx, args) => {
    const user = await requireUser(ctx, ["ra", "reviewer", "curator", "admin"]);
    return await listMyTasksFor(ctx, user, args);
  },
});

export const getTask = query({
  args: {
    taskId: v.string(),
  },
  returns: v.object({
    task: taskDoc,
    latestDraft: v.union(evidenceDraftDoc, v.null()),
  }),
  handler: async (ctx, args) => {
    const user = await requireUser(ctx, ["ra", "reviewer", "curator", "admin", "service"]);
    const task = await getTaskOrThrow(ctx, args.taskId);
    const latestDraft = await latestDraftForTask(ctx, args.taskId, user);
    return { task, latestDraft };
  },
});

// slim projections for the RA landing: the fields the portal reads from a
// landing row, nothing more. The full draft and review keep coming from
// listTaskEvidence and the review queue when a task is opened. The key
// allow-lists are asserted in tasks-landing.node-test.mjs so a later field
// cannot leak evidence text into the landing by default.
const slimDraft = v.object({
  evidence_draft_id: v.string(),
  draft_status: evidenceDraftDoc.fields.draft_status,
  action: v.optional(v.string()),
  source_title: v.optional(v.string()),
  created_at: v.number(),
  updated_at: v.number(),
});

const slimReview = v.object({
  decision_status: reviewDecisionDoc.fields.decision_status,
  decision_note: v.optional(v.string()),
  required_follow_up: v.optional(v.string()),
  created_at: v.number(),
});

const slimMyWorkRow = v.object({
  task: taskDoc,
  latestDraft: v.union(slimDraft, v.null()),
  latestReview: v.union(slimReview, v.null()),
});

function slimDraftOf(draft: Doc<"evidence_drafts"> | null) {
  if (draft === null) return null;
  return {
    evidence_draft_id: draft.evidence_draft_id,
    draft_status: draft.draft_status,
    ...(draft.action !== undefined ? { action: draft.action } : {}),
    ...(draft.source_title !== undefined ? { source_title: draft.source_title } : {}),
    created_at: draft.created_at,
    updated_at: draft.updated_at,
  };
}

function slimReviewOf(review: Doc<"review_decisions"> | null) {
  if (review === null) return null;
  return {
    decision_status: review.decision_status,
    ...(review.decision_note !== undefined ? { decision_note: review.decision_note } : {}),
    ...(review.required_follow_up !== undefined ? { required_follow_up: review.required_follow_up } : {}),
    created_at: review.created_at,
  };
}

function slimMyWorkOf(row: MyTaskRow) {
  return {
    task: row.task,
    latestDraft: slimDraftOf(row.latestDraft),
    latestReview: slimReviewOf(row.latestReview),
  };
}

// the signed-in RA landing in one round trip: users:me, listTasks for the
// batch (or the country), listTasks for the country's manual batch, and
// listMyTasks. Identity comes from the session only. Role and promotion
// gates are inherited by calling the shared helpers behind listTasks and
// listMyTasks. No identity returns a null user and empty lists, as users:me
// does, so the client keeps one path for a dropped token.
export const raLanding = query({
  args: {
    countryCode: v.string(),
    batchId: v.optional(v.string()),
    myStatuses: v.optional(v.array(taskStatus)),
    limit: v.optional(v.number()),
    // false skips the manual batch and my-work reads for pages that show
    // neither (the default is to include them)
    includeMine: v.optional(v.boolean()),
  },
  returns: v.object({
    user: v.union(userDoc, v.null()),
    tasks: v.array(taskDoc),
    manualTasks: v.array(taskDoc),
    myWork: v.array(slimMyWorkRow),
  }),
  handler: async (ctx, args) => {
    const identity = await ctx.auth.getUserIdentity();
    if (identity === null) {
      return { user: null, tasks: [], manualTasks: [], myWork: [] };
    }
    const user = await requireUser(ctx, ["ra", "reviewer", "curator", "admin"]);
    const tasks = await listTasksFor(ctx, user, {
      countryCode: args.countryCode,
      batchId: args.batchId,
      limit: args.limit,
    });
    if (args.includeMine === false) {
      return { user, tasks, manualTasks: [], myWork: [] };
    }
    const manualTasks = await listTasksFor(ctx, user, {
      countryCode: args.countryCode,
      batchId: manualBatchId(args.countryCode),
      limit: args.limit,
    });
    const myWork = (await listMyTasksFor(ctx, user, { statuses: args.myStatuses, limit: 200 })).map(slimMyWorkOf);
    return { user, tasks, manualTasks, myWork };
  },
});

// one landing row after a save, skip or withdraw, so the portal need not
// re-read three lists. Same gates as the lists: the task must be the
// caller's (or the caller may review), and a draft batch is invisible to a
// caller who cannot review (null, as listTasks omits it).
export const raTaskRow = query({
  args: {
    taskId: v.string(),
  },
  returns: v.union(slimMyWorkRow, v.null()),
  handler: async (ctx, args) => {
    const user = await requireUser(ctx, ["ra", "reviewer", "curator", "admin"]);
    const task = await getTaskOrThrow(ctx, args.taskId);
    // stricter than assertOwnsOrCanReview, which admits any caller when the
    // task is unassigned: a released task still carries the earlier
    // contributor's review note, which only a reviewer or the assignee may read.
    if (!canReview(user.roles) && task.assigned_to !== user._id) {
      return null;
    }
    if (!canReview(user.roles)) {
      const batch = await ctx.db
        .query("task_batches")
        .withIndex("by_batch_id", (q) => q.eq("batch_id", task.batch_id))
        .unique();
      if (batch !== null && batch.status === "draft") {
        return null;
      }
    }
    return slimMyWorkOf({
      task,
      latestDraft: await latestDraftForTask(ctx, task.task_id, user),
      latestReview: await latestReviewDecision(ctx, task.task_id),
    });
  },
});

export const getTaskEvents = query({
  args: {
    taskId: v.string(),
    limit: v.optional(v.number()),
  },
  returns: v.array(taskEventDoc),
  handler: async (ctx, args) => {
    const user = await requireUser(ctx, ["ra", "reviewer", "curator", "admin", "service"]);
    const task = await getTaskOrThrow(ctx, args.taskId);
    if (!canReview(user.roles)) {
      assertOwnsOrCanReview(user._id, user.roles, task.assigned_to);
    }
    const events = await ctx.db
      .query("task_events")
      .withIndex("by_task_time", (q) => q.eq("task_id", args.taskId))
      .order("desc")
      .take(Math.min(Math.max(args.limit ?? 100, 1), 500));
    return canReview(user.roles)
      ? events
      : events.filter((event) => event.actor_user_id === user._id);
  },
});

export const getTaskHistory = query({
  args: {
    taskId: v.string(),
    limit: v.optional(v.number()),
  },
  returns: v.object({
    events: v.array(v.object({
      event_type: taskEventType,
      occurred_at: v.number(),
      previous_status: v.optional(taskStatus),
      new_status: v.optional(taskStatus),
      evidence_draft_id: v.optional(v.string()),
      actor_role: projectRole,
      actor_user_id: v.optional(v.id("users")),
      reason: v.optional(v.string()),
      is_self: v.boolean(),
    })),
    draft_count: v.number(),
    latest_review: v.union(v.null(), v.object({
      decision_status: reviewDecisionStatus,
      created_at: v.number(),
    })),
  }),
  handler: async (ctx, args) => {
    const user = await requireUser(ctx, ["ra", "reviewer", "curator", "admin", "service"]);
    await getTaskOrThrow(ctx, args.taskId);

    const privileged = canReview(user.roles);
    const limit = Math.min(Math.max(args.limit ?? 100, 1), 200);
    const events = await ctx.db
      .query("task_events")
      .withIndex("by_task_time", (q) => q.eq("task_id", args.taskId))
      .order("desc")
      .take(limit);
    const drafts = await ctx.db
      .query("evidence_drafts")
      .withIndex("by_task_status", (q) => q.eq("task_id", args.taskId))
      .collect();
    const latestReview = await latestReviewDecision(ctx, args.taskId);

    return {
      // expose workflow state to all roles while limiting attribution and notes
      events: events.map((event) => {
        const isSelf = event.actor_user_id === user._id;
        const canSeePrivateFields = privileged || isSelf;
        return {
          event_type: event.event_type,
          occurred_at: event.occurred_at,
          ...(event.previous_status !== undefined ? { previous_status: event.previous_status } : {}),
          ...(event.new_status !== undefined ? { new_status: event.new_status } : {}),
          ...(event.evidence_draft_id !== undefined ? { evidence_draft_id: event.evidence_draft_id } : {}),
          actor_role: event.actor_role,
          ...(canSeePrivateFields ? { actor_user_id: event.actor_user_id } : {}),
          ...(canSeePrivateFields && event.reason !== undefined ? { reason: event.reason } : {}),
          is_self: isSelf,
        };
      }),
      draft_count: drafts.length,
      latest_review: latestReview === null
        ? null
        : {
            decision_status: latestReview.decision_status,
            created_at: latestReview.created_at,
          },
    };
  },
});

const upsertTasksArgs = {
  batch: taskBatchInput,
  tasks: v.array(taskInput),
};
const upsertTasksReturns = v.object({
  batch_id: v.string(),
  inserted: v.number(),
  updated: v.number(),
});

// shared seeding core: idempotent on batch_id and task_id; the caller has
// already resolved and authorised the acting user
async function upsertTaskBatch(
  ctx: MutationCtx,
  user: Doc<"users">,
  args: { batch: typeof taskBatchInput.type; tasks: (typeof taskInput.type)[] },
): Promise<{ batch_id: string; inserted: number; updated: number }> {
    const actorRole = chooseActorRole(user, ["service", "admin"]);
    const now = Date.now();
    assertMaxString("batch id", args.batch.batch_id, MEDIUM_TEXT_MAX);
    assertMaxString("batch country code", args.batch.country_code, SHORT_TEXT_MAX);
    assertMaxString("batch source manifest id", args.batch.source_manifest_id, MEDIUM_TEXT_MAX);
    assertMaxString("batch notes", args.batch.notes, TASK_BRIEF_MAX);

    const existingBatch = await ctx.db
      .query("task_batches")
      .withIndex("by_batch_id", (q) => q.eq("batch_id", args.batch.batch_id))
      .unique();
    if (existingBatch === null) {
      await ctx.db.insert("task_batches", {
        ...args.batch,
        status: args.batch.status ?? "active",
        created_by: user._id,
        created_at: now,
        updated_at: now,
      });
    } else {
      await ctx.db.patch(existingBatch._id, {
        country_code: args.batch.country_code,
        source_kind: args.batch.source_kind,
        source_manifest_id: args.batch.source_manifest_id,
        target_years: args.batch.target_years,
        status: args.batch.status ?? existingBatch.status,
        notes: args.batch.notes,
        updated_at: now,
      });
    }

    let inserted = 0;
    let updated = 0;
    for (const taskRecord of args.tasks) {
      assertTaskSeedTextLimits(taskRecord);
      const existing = await ctx.db
        .query("tasks")
        .withIndex("by_task_id", (q) => q.eq("task_id", taskRecord.task_id))
        .unique();
      if (existing !== null) assertImportKeepsCountry(existing, taskRecord.country_code);
      if (existing === null) {
        await ctx.db.insert("tasks", {
          ...taskRecord,
          status: taskRecord.status ?? "open",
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
          newStatus: taskRecord.status ?? "open",
          reason: `Imported from task batch ${args.batch.batch_id}.`,
        });
        inserted += 1;
      } else {
        await ctx.db.patch(existing._id, {
          ...taskRecord,
          country_code: existing.country_code,
          status: existing.status,
          assigned_to: existing.assigned_to,
          claimed_by: existing.claimed_by,
          claimed_at: existing.claimed_at,
          nearby_site_refs: taskRecord.nearby_site_refs ?? existing.nearby_site_refs,
          automated_checks: taskRecord.automated_checks ?? existing.automated_checks,
          source_context: taskRecord.source_context ?? existing.source_context,
          updated_at: now,
        });
        updated += 1;
      }
    }

    return { batch_id: args.batch.batch_id, inserted, updated };
}

export const upsertTasksFromStaticMap = mutation({
  args: upsertTasksArgs,
  returns: upsertTasksReturns,
  handler: async (ctx, args) => {
    const user = await requireUser(ctx, ["admin", "service"]);
    return upsertTaskBatch(ctx, user, args);
  },
});

// admin-key-only seeding path (dashboard function runner, `convex run`, or
// the Convex connector): acts as a named active service/admin user so task
// events carry an honest actor. internal functions cannot be called by any
// client, so the deployment admin key is the only gate.
export const adminUpsertTasksFromStaticMap = internalMutation({
  args: {
    actor_email: v.string(),
    ...upsertTasksArgs,
  },
  returns: upsertTasksReturns,
  handler: async (ctx, args) => {
    const email = args.actor_email.trim().toLowerCase();
    const user = await ctx.db
      .query("users")
      .withIndex("by_email", (q) => q.eq("email", email))
      .unique();
    if (user === null || user.status !== "active") {
      throw new Error("Acting user is not an active project user.");
    }
    if (!user.roles.includes("service") && !user.roles.includes("admin")) {
      throw new Error("Acting user must hold the service or admin role.");
    }
    return upsertTaskBatch(ctx, user, { batch: args.batch, tasks: args.tasks });
  },
});

export const claimTask = mutation({
  args: {
    taskId: v.string(),
  },
  returns: v.object({
    task_id: v.string(),
    status: taskStatus,
  }),
  handler: async (ctx, args) => {
    const user = await requireUser(ctx, ["ra", "reviewer", "curator", "admin"]);
    const task = await getTaskOrThrow(ctx, args.taskId);
    assertOwnsOrCanReview(user._id, user.roles, task.assigned_to);
    assertSideRouteAllowed(task.status);

    const now = Date.now();
    const newStatus = task.status === "open" || task.status === "reopened" ? "in_progress" : task.status;
    await ctx.db.patch(task._id, {
      assigned_to: user._id,
      claimed_by: user._id,
      claimed_at: now,
      status: newStatus,
      updated_at: now,
      last_event_at: now,
    });
    await appendTaskEvent(ctx, {
      taskId: args.taskId,
      eventType: "claimed",
      actorUserId: user._id,
      actorRole: chooseActorRole(user, ["ra", "reviewer", "curator", "admin"]),
      previousStatus: task.status,
      newStatus,
    });
    return { task_id: args.taskId, status: newStatus };
  },
});

export const releaseTask = mutation({
  args: {
    taskId: v.string(),
    reason: v.optional(v.string()),
  },
  returns: v.object({
    task_id: v.string(),
    status: v.literal("open"),
  }),
  handler: async (ctx, args) => {
    const user = await requireUser(ctx, ["ra", "reviewer", "curator", "admin"]);
    const task = await getTaskOrThrow(ctx, args.taskId);
    assertOwnsOrCanReview(user._id, user.roles, task.assigned_to);
    assertSideRouteAllowed(task.status);

    const now = Date.now();
    await ctx.db.patch(task._id, {
      assigned_to: undefined,
      claimed_by: undefined,
      claimed_at: undefined,
      status: "open",
      updated_at: now,
      last_event_at: now,
    });
    await appendTaskEvent(ctx, {
      taskId: args.taskId,
      eventType: "unclaimed",
      actorUserId: user._id,
      actorRole: chooseActorRole(user, ["ra", "reviewer", "curator", "admin"]),
      previousStatus: task.status,
      newStatus: "open",
      reason: args.reason,
    });
    return { task_id: args.taskId, status: "open" as const };
  },
});

export const skipTask = mutation({
  args: {
    taskId: v.string(),
    reason: v.optional(v.string()),
  },
  returns: v.object({
    task_id: v.string(),
    status: v.literal("skipped"),
  }),
  handler: async (ctx, args) => {
    const user = await requireUser(ctx, ["ra", "reviewer", "curator", "admin"]);
    const task = await getTaskOrThrow(ctx, args.taskId);
    assertOwnsOrCanReview(user._id, user.roles, task.assigned_to);
    assertSideRouteAllowed(task.status);

    const now = Date.now();
    await ctx.db.patch(task._id, {
      assigned_to: user._id,
      claimed_by: user._id,
      claimed_at: task.claimed_at ?? now,
      status: "skipped",
      updated_at: now,
      last_event_at: now,
    });
    await appendTaskEvent(ctx, {
      taskId: args.taskId,
      eventType: "skipped",
      actorUserId: user._id,
      actorRole: chooseActorRole(user, ["ra", "reviewer", "curator", "admin"]),
      previousStatus: task.status,
      newStatus: "skipped",
      reason: args.reason,
    });
    return { task_id: args.taskId, status: "skipped" as const };
  },
});

export const unskipTask = mutation({
  args: {
    taskId: v.string(),
    reason: v.optional(v.string()),
  },
  returns: v.object({
    task_id: v.string(),
    status: v.literal("in_progress"),
  }),
  handler: async (ctx, args) => {
    const user = await requireUser(ctx, ["ra", "reviewer", "curator", "admin"]);
    const task = await getTaskOrThrow(ctx, args.taskId);
    assertOwnsOrCanReview(user._id, user.roles, task.assigned_to);
    if (task.status !== "skipped") {
      throw new Error("Only skipped tasks can be unskipped.");
    }
    assertTaskReasonLimit("unskip reason", args.reason);

    const now = Date.now();
    await ctx.db.patch(task._id, {
      status: "in_progress",
      updated_at: now,
      last_event_at: now,
    });
    await appendTaskEvent(ctx, {
      taskId: args.taskId,
      eventType: "reopened",
      actorUserId: user._id,
      actorRole: chooseActorRole(user, ["ra", "reviewer", "curator", "admin"]),
      previousStatus: task.status,
      newStatus: "in_progress",
      reason: args.reason ?? "Unskipped by the assignee.",
    });
    return { task_id: args.taskId, status: "in_progress" as const };
  },
});

export const markProvisionallyClosed = mutation({
  args: {
    taskId: v.string(),
    evidenceDraftId: v.optional(v.string()),
    reason: v.optional(v.string()),
  },
  returns: v.object({
    task_id: v.string(),
    status: v.literal("provisionally_closed"),
  }),
  handler: async (ctx, args) => {
    const user = await requireUser(ctx, ["ra", "reviewer", "curator", "admin"]);
    const task = await getTaskOrThrow(ctx, args.taskId);
    assertOwnsOrCanReview(user._id, user.roles, task.assigned_to);
    assertSideRouteAllowed(task.status);

    const now = Date.now();
    await ctx.db.patch(task._id, {
      assigned_to: user._id,
      claimed_by: user._id,
      claimed_at: task.claimed_at ?? now,
      status: "provisionally_closed",
      updated_at: now,
      last_event_at: now,
    });
    await appendTaskEvent(ctx, {
      taskId: args.taskId,
      eventType: "provisionally_closed",
      actorUserId: user._id,
      actorRole: chooseActorRole(user, ["ra", "reviewer", "curator", "admin"]),
      previousStatus: task.status,
      newStatus: "provisionally_closed",
      reason: args.reason,
      evidenceDraftId: args.evidenceDraftId,
    });
    return { task_id: args.taskId, status: "provisionally_closed" as const };
  },
});

export const reopenTask = mutation({
  args: {
    taskId: v.string(),
    reason: v.string(),
  },
  returns: v.object({
    task_id: v.string(),
    status: v.literal("reopened"),
  }),
  handler: async (ctx, args) => {
    // RAs can reopen from the map's context-dot inspection flow, alongside
    // reviewers/curators/admins (portal feature, 2026-07-08)
    const user = await requireUser(ctx, ["ra", "reviewer", "curator", "admin"]);
    const task = await getTaskOrThrow(ctx, args.taskId);
    // ra-initiated reopens cover tasks under review, closed pending review,
    // and decided tasks (reviewed, pi_accepted, exported); reviewers,
    // curators and admins may reopen any task. a reopen from a decided
    // status needs a reason and is flagged on the task (JB ruling 2026-10-15)
    const raReopenable = new Set([
      "needs_review",
      "unresolved_note",
      "provisionally_closed",
      "reviewed",
      "pi_accepted",
      "exported",
    ]);
    if (!canReview(user.roles) && !raReopenable.has(task.status)) {
      throw new Error("This task is not in a state a research assistant can reopen.");
    }
    const previousStatus = task.status;
    const fromDecided = isDecidedTaskStatus(task.status) ? task.status : null;
    const decided = fromDecided !== null;
    const reason = decided ? args.reason.trim() : args.reason;
    if (decided && reason.length < DECIDED_REOPEN_REASON_MIN) {
      throw new Error(
        `Give a reason of at least ${DECIDED_REOPEN_REASON_MIN} characters to reopen a task that has been reviewed, accepted, or exported.`,
      );
    }
    assertTaskReasonLimit("reopen reason", reason);
    // an ra's reopens from a decided status are limited per user, 20 an
    // hour (reserved security review, 2026-10-15); review roles are not
    if (decided && !canReview(user.roles)) {
      try {
        await intakeRateLimiter.limit(ctx, "decidedReopenPerUser", { key: user._id, throws: true });
      } catch (error) {
        if (isRateLimitError(error)) {
          throw new Error("You have reopened 20 decided tasks in the last hour. Try again later, or ask a reviewer to reopen it.");
        }
        throw error;
      }
      // and 60 an hour across all users (JB, 2026-10-15), so several
      // accounts cannot together reopen decided work faster than a
      // reviewer can follow
      try {
        await intakeRateLimiter.limit(ctx, "decidedReopenGlobal", { throws: true });
      } catch (error) {
        if (isRateLimitError(error)) {
          throw new Error("Too many reopens of decided tasks across the project in the last hour. Try again later, or ask a reviewer to reopen it.");
        }
        throw error;
      }
    }
    const now = Date.now();
    await ctx.db.patch(task._id, {
      status: "reopened",
      // a flag already on the task means it has not been accepted afresh
      // since the first reopen, so the first reopen's record stands; the
      // event log holds every later reopen
      ...(fromDecided !== null && task.reopened_after_decision === undefined
        ? {
          reopened_after_decision: {
            from_status: fromDecided,
            reopened_at: now,
            reopened_by: user._id,
            reason,
          },
        }
        : {}),
      updated_at: now,
      last_event_at: now,
    });
    await appendTaskEvent(ctx, {
      taskId: args.taskId,
      eventType: "reopened",
      actorUserId: user._id,
      actorRole: chooseActorRole(user, ["ra", "reviewer", "curator", "admin"]),
      previousStatus,
      newStatus: "reopened",
      reason,
    });
    return { task_id: args.taskId, status: "reopened" as const };
  },
});

// how many rows of one table the revert check will read before it fails
// closed: a task with more history than this is not one to revert quietly
const REVERT_SCAN_BUDGET = 200;

type WriteStamp = { created_at?: number; updated_at?: number; recorded_at?: number };

function wroteAtOf(row: WriteStamp): number {
  return Math.max(row.created_at ?? 0, row.updated_at ?? 0, row.recorded_at ?? 0);
}

// rows that can be updated after they are created: read within the budget
// and compare each row's latest write time
const REVERT_UPDATABLE_TABLES = [
  ["evidence_drafts", "by_task_status"],
  ["evidence_attachments", "by_task_status"],
  ["historical_claims", "by_task_and_created_at"],
  ["site_occupancies", "by_task_and_created_at"],
  ["review_decisions", "by_task"],
] as const;

// append-only rows: the newest row by creation order says whether any was
// written since
const REVERT_APPEND_ONLY_TABLES = [
  ["evidence_versions", "by_task"],
  ["evidence_head_changes", "by_task"],
  ["task_acceptances", "by_task"],
  ["agent_reviews", "by_task"],
] as const;

const REVERT_WRITTEN_SINCE = "Something has been written to this task since it was reopened, so the reopen can no longer be reverted. Record a new decision through the review workflow instead.";
const REVERT_TOO_MUCH_HISTORY = "This task has too much recorded history to check that nothing was written since it was reopened, so the reopen cannot be reverted here. Record a new decision through the review workflow instead.";

// throws unless nothing has been written to the task at or after `since`;
// reads a bounded number of rows and fails closed past the budget
async function assertNothingWrittenSince(ctx: MutationCtx, taskId: string, since: number): Promise<void> {
  const db = ctx.db as any;
  for (const [table, index] of REVERT_UPDATABLE_TABLES) {
    const rows: WriteStamp[] = await db
      .query(table)
      .withIndex(index, (q: any) => q.eq("task_id", taskId))
      .take(REVERT_SCAN_BUDGET + 1);
    if (rows.some((row) => wroteAtOf(row) >= since)) throw new Error(REVERT_WRITTEN_SINCE);
    if (rows.length > REVERT_SCAN_BUDGET) throw new Error(REVERT_TOO_MUCH_HISTORY);
  }
  for (const [table, index] of REVERT_APPEND_ONLY_TABLES) {
    const [newest]: WriteStamp[] = await db
      .query(table)
      .withIndex(index, (q: any) => q.eq("task_id", taskId))
      .order("desc")
      .take(1);
    if (newest !== undefined && wroteAtOf(newest) >= since) throw new Error(REVERT_WRITTEN_SINCE);
  }
  // an unchanged resubmission writes a receipt and no event; receipts are
  // indexed by draft, so read the newest of each of the task's drafts
  const drafts: Array<{ evidence_draft_id: string }> = await db
    .query("evidence_drafts")
    .withIndex("by_task_status", (q: any) => q.eq("task_id", taskId))
    .take(REVERT_SCAN_BUDGET + 1);
  if (drafts.length > REVERT_SCAN_BUDGET) throw new Error(REVERT_TOO_MUCH_HISTORY);
  for (const draft of drafts) {
    const [newest]: WriteStamp[] = await db
      .query("evidence_submission_receipts")
      .withIndex("by_draft", (q: any) => q.eq("evidence_draft_id", draft.evidence_draft_id))
      .order("desc")
      .take(1);
    if (newest !== undefined && wroteAtOf(newest) >= since) throw new Error(REVERT_WRITTEN_SINCE);
  }
  // agent annotations indexed by task and time: any at or after `since`
  const judgment = await db
    .query("agent_judgments")
    .withIndex("by_task", (q: any) => q.eq("context.task_id", taskId).gte("created_at", since))
    .take(1);
  if (judgment.length > 0) throw new Error(REVERT_WRITTEN_SINCE);
  const firstPass = await db
    .query("agent_first_pass_receipts")
    .withIndex("by_task", (q: any) => q.eq("task_id", taskId).gte("created_at", since))
    .take(1);
  if (firstPass.length > 0) throw new Error(REVERT_WRITTEN_SINCE);
}

// a reviewer, curator, admin or the PI may undo a reopen made from a decided
// status, but only while nothing has been written to the task since: the
// task goes back to the status it held, exactly as before, and the flag
// clears (JB, 2026-10-15). acceptance rows, review decisions and export
// batch fields are not touched
export const revertReopen = mutation({
  args: {
    taskId: v.string(),
    reason: v.string(),
  },
  returns: v.object({
    task_id: v.string(),
    status: v.union(v.literal("reviewed"), v.literal("pi_accepted"), v.literal("exported")),
  }),
  handler: async (ctx, args) => {
    const user = await requireUser(ctx, ["reviewer", "curator", "admin", "pi"]);
    const task = await getTaskOrThrow(ctx, args.taskId);
    const flag = task.reopened_after_decision;
    if (task.status !== "reopened" || flag === undefined) {
      throw new Error("Only a task reopened from a decision, and still reopened, can have its reopen reverted.");
    }
    const reason = args.reason.trim();
    if (reason.length < DECIDED_REOPEN_REASON_MIN) {
      throw new Error(`Give a reason of at least ${DECIDED_REOPEN_REASON_MIN} characters to revert a reopen.`);
    }
    assertTaskReasonLimit("revert reason", reason);

    const since = flag.reopened_at;
    // reopenTask writes updated_at, last_event_at and the flag's time in one
    // stamp, so a task row touched since (a seeding update, say) differs
    if (task.updated_at !== since || task.last_event_at !== since) {
      throw new Error(REVERT_WRITTEN_SINCE);
    }
    // the only event at or after the first reopen is that reopen itself; a
    // claim, a note, a draft save or a second reopen is another
    const events = await ctx.db
      .query("task_events")
      .withIndex("by_task_time", (q) => q.eq("task_id", args.taskId).gte("occurred_at", since))
      .take(2);
    const onlyTheReopen = events.length === 1
      && events[0].event_type === "reopened"
      && events[0].actor_user_id === flag.reopened_by
      && events[0].previous_status === flag.from_status
      && events[0].new_status === "reopened";
    if (!onlyTheReopen) {
      throw new Error(REVERT_WRITTEN_SINCE);
    }
    await assertNothingWrittenSince(ctx, args.taskId, since);

    const now = Date.now();
    await ctx.db.patch(task._id, {
      status: flag.from_status,
      reopened_after_decision: undefined,
      updated_at: now,
      last_event_at: now,
    });
    await appendTaskEvent(ctx, {
      taskId: args.taskId,
      eventType: "reopen_reverted",
      actorUserId: user._id,
      actorRole: chooseActorRole(user, ["reviewer", "curator", "admin", "pi"]),
      previousStatus: "reopened",
      newStatus: flag.from_status,
      reason,
    });
    return { task_id: args.taskId, status: flag.from_status };
  },
});

export const addTaskNote = mutation({
  args: {
    taskId: v.string(),
    note: v.string(),
    clientContext: v.optional(v.any()),
  },
  returns: v.object({
    task_id: v.string(),
  }),
  handler: async (ctx, args) => {
    const user = await requireUser(ctx, ["ra", "reviewer", "curator", "admin"]);
    const task = await getTaskOrThrow(ctx, args.taskId);
    await appendTaskEvent(ctx, {
      taskId: args.taskId,
      eventType: "note_added",
      actorUserId: user._id,
      actorRole: chooseActorRole(user, ["ra", "reviewer", "curator", "admin"]),
      previousStatus: task.status,
      newStatus: task.status,
      reason: args.note,
      clientContext: args.clientContext,
    });
    await ctx.db.patch(task._id, { last_event_at: Date.now() });
    return { task_id: args.taskId };
  },
});

export const createIssueTaskArgs = v.object({
    countryCode: v.string(),
    name: v.string(),
    issueType: v.union(
      v.literal("possible_duplicate"),
      v.literal("verify_existing_site"),
      v.literal("submitted_in_error"),
      v.literal("geometry_check"),
      v.literal("osm_identity_link"),
      v.literal("other"),
    ),
    note: v.string(),
    latitude: v.number(),
    longitude: v.number(),
    siteId: v.optional(v.string()),
    osmId: v.optional(v.string()),
    relatedSiteId: v.optional(v.string()),
    sourceTitle: v.optional(v.string()),
    sourceUrl: v.optional(v.string()),
    targetYears: v.optional(v.array(v.number())),
    clientContext: v.optional(v.any()),
    // revise-with-evidence lane (jb 2026-09-02): the reporter's confirmed
    // location for the record (may differ from the record's own point),
    // the record's original point for the reviewer, and a claim so the
    // reporter can submit an observation on the task straight away
    locationAssertion: v.optional(locationAssertionInput),
    originalLatitude: v.optional(v.number()),
    originalLongitude: v.optional(v.number()),
    assignToReporter: v.optional(v.boolean()),
    // the task whose point is being revised, when the revision started
    // from a task rather than a context dot (jb 2026-09-07): the issue
    // task names it and the task gets a note pointing at the revision
    sourceTaskId: v.optional(v.string()),
  });
export const createIssueTaskResult = v.union(
    v.object({
      task_id: v.string(),
      status: v.union(v.literal("open"), v.literal("in_progress")),
      deduped: v.literal(true),
    }),
    v.object({
      task_id: v.string(),
      batch_id: v.string(),
      status: v.union(v.literal("open"), v.literal("in_progress")),
      deduped: v.literal(false),
    }),
  );

// shared transaction body; the legacy endpoint retains its input and result contracts
export async function createIssueTaskHandler(ctx: MutationCtx, args: typeof createIssueTaskArgs.type): Promise<typeof createIssueTaskResult.type> {
    const user = await requireUser(ctx, ["ra", "reviewer", "curator", "admin"]);
    assertMaxString("issue country code", args.countryCode, SHORT_TEXT_MAX);
    assertMaxString("issue task name", args.name, TASK_NAME_MAX);
    assertTaskReasonLimit("issue note", args.note);
    assertMaxString("issue matched current site id", args.siteId, MEDIUM_TEXT_MAX);
    assertMaxString("issue matched OSM id", args.osmId, MEDIUM_TEXT_MAX);
    assertMaxString("issue related site id", args.relatedSiteId, MEDIUM_TEXT_MAX);
    assertMaxString("issue source title", args.sourceTitle, MEDIUM_TEXT_MAX);
    assertMaxString("issue source URL", args.sourceUrl, MEDIUM_TEXT_MAX);
    assertMaxString("issue source task id", args.sourceTaskId, SHORT_TEXT_MAX);
    assertClientContextLimit(args.clientContext);
    const sourceTask = args.sourceTaskId === undefined
      ? null
      : await ctx.db
        .query("tasks")
        .withIndex("by_task_id", (q) => q.eq("task_id", args.sourceTaskId!))
        .unique();
    if (args.sourceTaskId !== undefined && sourceTask === null) {
      throw new Error("The record being revised is no longer available. Refresh the portal and try again.");
    }
    if (sourceTask !== null && sourceTask.country_code !== args.countryCode) {
      throw new Error("The record being revised is in a different country.");
    }

    const cc = args.countryCode.toLowerCase();
    const batchId = issueBatchId(args.countryCode);
    const actorRole = chooseActorRole(user, ["ra", "reviewer", "curator", "admin"]);
    const assign = args.assignToReporter === true;
    if (args.locationAssertion !== undefined) {
      assertCountryAllowsAssertionMode(args.countryCode, args.locationAssertion.mode);
      assertAssertionMatchesTaskPoint(args.locationAssertion, args.latitude, args.longitude);
    }

    let duplicateTask: Doc<"tasks"> | null = null;
    if (args.siteId !== undefined) {
      const candidates = await ctx.db
        .query("tasks")
        .withIndex("by_matched_site", (q) => q.eq("matched_current_site_id", args.siteId))
        .collect();
      for (const task of candidates) {
        if (task.batch_id === batchId && task.status === "open") {
          duplicateTask = task;
          break;
        }
      }
    } else if (args.osmId !== undefined) {
      const candidates = await ctx.db
        .query("tasks")
        .withIndex("by_osm", (q) => q.eq("matched_osm_id", args.osmId))
        .collect();
      for (const task of candidates) {
        if (task.batch_id === batchId && task.status === "open") {
          duplicateTask = task;
          break;
        }
      }
    }

    if (duplicateTask !== null) {
      const dupNow = Date.now();
      // an open, unclaimed issue for the same record becomes the reporter's
      // revision task, so the observation they are about to submit lands
      // on the existing thread rather than a second task
      const claimed = assign && duplicateTask.assigned_to === undefined;
      await appendTaskEvent(ctx, {
        taskId: duplicateTask.task_id,
        eventType: "note_added",
        actorUserId: user._id,
        actorRole,
        previousStatus: duplicateTask.status,
        newStatus: claimed ? "in_progress" : duplicateTask.status,
        reason: args.note,
        clientContext: args.clientContext,
      });
      await ctx.db.patch(duplicateTask._id, {
        last_event_at: dupNow,
        ...(claimed
          ? {
            status: "in_progress" as const,
            assigned_to: user._id,
            claimed_by: user._id,
            claimed_at: dupNow,
            updated_at: dupNow,
            ...(args.locationAssertion !== undefined
              ? {
                geometry: { type: "Point", coordinates: [args.longitude, args.latitude] },
                initial_location_assertion: args.locationAssertion,
              }
              : {}),
          }
          : {}),
      });
      return {
        task_id: duplicateTask.task_id,
        status: claimed ? ("in_progress" as const) : ("open" as const),
        deduped: true as const,
      };
    }

    const now = Date.now();
    const existingBatch = await ctx.db
      .query("task_batches")
      .withIndex("by_batch_id", (q) => q.eq("batch_id", batchId))
      .unique();
    if (existingBatch === null) {
      await ctx.db.insert("task_batches", {
        batch_id: batchId,
        country_code: args.countryCode,
        source_kind: "ra_nomination",
        target_years: args.targetYears ?? [],
        status: "active",
        created_by: user._id,
        created_at: now,
        updated_at: now,
        notes: "ad-hoc issue reports from ra map inspection",
      });
    }

    const taskId = `${cc}-issue-${now}-${taskIdSlug(args.name)}`;
    const taskRecord = {
      task_id: taskId,
      batch_id: batchId,
      country_code: args.countryCode,
      // the challenge keeps its own issue type in automated_checks below;
      // task_type stays within the closed export vocabulary
      task_type: args.issueType === "submitted_in_error" ? ("verify_existing_site" as const) : args.issueType,
      priority: "medium" as const,
      status: assign ? ("in_progress" as const) : ("open" as const),
      ...(assign ? { assigned_to: user._id, claimed_by: user._id, claimed_at: now } : {}),
      target_years: args.targetYears ?? [],
      matched_current_site_id: args.siteId,
      matched_osm_id: args.osmId,
      name: args.name,
      geometry: {
        type: "Point",
        coordinates: [args.longitude, args.latitude],
      },
      ...(args.locationAssertion !== undefined ? { initial_location_assertion: args.locationAssertion } : {}),
      nearby_site_refs: [],
      automated_checks: [
        {
          check_id: "ra_issue_report",
          severity: "info",
          message: args.note,
          suggested_action: args.issueType,
        },
      ],
      task_brief: issueTaskBrief(args.issueType),
      source_context: {
        issue_report: {
          reported_by: user._id,
          ...(assign ? { evidence_lane: "rapid_revision" } : {}),
          ...(args.originalLatitude !== undefined && args.originalLongitude !== undefined
            ? { original_point: [args.originalLongitude, args.originalLatitude] }
            : {}),
          ...(sourceTask !== null ? { source_task_id: sourceTask.task_id } : {}),
          ...(args.relatedSiteId !== undefined ? { related_site_id: args.relatedSiteId } : {}),
          ...(args.sourceTitle !== undefined ? { source_title: args.sourceTitle } : {}),
          ...(args.sourceUrl !== undefined ? { source_url: args.sourceUrl } : {}),
        },
      },
      created_at: now,
      updated_at: now,
      last_event_at: now,
    };
    assertTaskSeedTextLimits(taskRecord);

    await ctx.db.insert("tasks", taskRecord);
    await appendTaskEvent(ctx, {
      taskId,
      eventType: "opened",
      actorUserId: user._id,
      actorRole,
      newStatus: assign ? "in_progress" : "open",
      reason: args.note,
      clientContext: args.clientContext,
    });
    if (sourceTask !== null) {
      // the revised task's history names the revision, so its reviewer
      // finds the moved point; the task itself is untouched
      await appendTaskEvent(ctx, {
        taskId: sourceTask.task_id,
        eventType: "note_added",
        actorUserId: user._id,
        actorRole,
        previousStatus: sourceTask.status,
        newStatus: sourceTask.status,
        reason: `A revision of this record's location was filed as task ${taskId} (${args.issueType.replaceAll("_", " ")}). ${args.note}`.slice(0, TASK_REASON_MAX),
        clientContext: args.clientContext,
      });
      await ctx.db.patch(sourceTask._id, { last_event_at: now });
    }
    return {
      task_id: taskId,
      batch_id: batchId,
      status: assign ? ("in_progress" as const) : ("open" as const),
      deduped: false as const,
    };
  }

export const createIssueTask = mutation({
  args: createIssueTaskArgs.fields,
  returns: createIssueTaskResult,
  handler: createIssueTaskHandler,
});

export const createManualCandidateTaskArgs = v.object({
    countryCode: v.string(),
    name: v.string(),
    address: v.optional(v.string()),
    locality: v.optional(v.string()),
    latitude: v.number(),
    longitude: v.number(),
    priority: v.optional(taskPriority),
    taskType: v.optional(taskType),
    targetYears: v.optional(v.array(v.number())),
    taskBrief: v.optional(v.string()),
    sourceNote: v.optional(v.string()),
    locationAssertion: v.optional(locationAssertionInput),
    // nearby tasks the contributor judges to be probably this same place;
    // the entry stays separate and both tasks carry the link
    probableSameAs: v.optional(v.array(probableSameAsInput)),
    clientContext: v.optional(v.any()),
  });
export const createManualCandidateTaskResult = v.object({
    task_id: v.string(),
    candidate_site_id: v.string(),
    status: v.literal("in_progress"),
  });

// shared transaction body; the legacy endpoint retains its input and result contracts
export async function createManualCandidateTaskHandler(ctx: MutationCtx, args: typeof createManualCandidateTaskArgs.type): Promise<typeof createManualCandidateTaskResult.type> {
    const user = await requireUser(ctx, ["ra", "reviewer", "curator", "admin"]);
    assertMaxString("nomination country code", args.countryCode, SHORT_TEXT_MAX);
    assertProbableSameAsInputs(args.probableSameAs);
    assertMaxString("nomination name", args.name, TASK_NAME_MAX);
    assertMaxString("nomination address", args.address, MEDIUM_TEXT_MAX);
    assertMaxString("nomination locality", args.locality, MEDIUM_TEXT_MAX);
    assertMaxString("nomination task brief", args.taskBrief, TASK_BRIEF_MAX);
    assertMaxString("nomination source note", args.sourceNote, TASK_REASON_MAX);
    assertClientContextLimit(args.clientContext);
    const locationAssertion = args.locationAssertion ?? {
      contract_version: "location_assertion_v1" as const,
      mode: "building_identified" as const,
      basis: "map_placement" as const,
      latitude: args.latitude,
      longitude: args.longitude,
      confidence: "high" as const,
      contributor_confirmed: true as const,
    };
    // server-side mirror of the portal's per-country gate: a crafted call
    // must not record an approximate area where the country requires an
    // identified building
    assertCountryAllowsAssertionMode(args.countryCode, locationAssertion.mode);
    assertAssertionMatchesTaskPoint(locationAssertion, args.latitude, args.longitude);
    const now = Date.now();
    const taskId = manualTaskId(args.countryCode, args.name, now);
    const candidateSiteId = `candidate:${taskId}`;
    const taskBrief =
      args.taskBrief ??
      "Review this user-nominated place of worship candidate. Check whether it is already on the project map or in OSM before accepting it for export.";
    const linked = await resolveProbableSameAsRefs(ctx, args.probableSameAs, args.countryCode, now);

    await ctx.db.insert("tasks", {
      task_id: taskId,
      batch_id: manualBatchId(args.countryCode),
      country_code: args.countryCode,
      task_type: args.taskType ?? "missing_from_project_map",
      priority: args.priority ?? "high",
      status: "in_progress",
      assigned_to: user._id,
      claimed_by: user._id,
      claimed_at: now,
      target_years: args.targetYears ?? targetYearsOrEmpty(args.countryCode),
      candidate_site_id: candidateSiteId,
      name: args.name,
      address: args.address,
      locality: args.locality,
      geometry: {
        type: "Point",
        coordinates: [args.longitude, args.latitude],
      },
      initial_location_assertion: locationAssertion,
      nearby_site_refs: linked.refs,
      automated_checks: [
        {
          check_id: "user_nomination",
          severity: "info",
          message: args.sourceNote ?? "Candidate was nominated from the task map.",
          suggested_action: "review_identity",
        },
        ...(linked.refs.length > 0 ? [probableSameAsCheck(linked.refs)] : []),
      ],
      task_brief: taskBrief,
      ...(linked.refs.length > 0
        ? { source_context: { probable_same_as: linked.refs.map((ref) => ref.task_id) } }
        : {}),
      created_at: now,
      updated_at: now,
      last_event_at: now,
    });

    const actorRole = chooseActorRole(user, ["ra", "reviewer", "curator", "admin"]);
    await appendTaskEvent(ctx, {
      taskId,
      eventType: "opened",
      actorUserId: user._id,
      actorRole,
      newStatus: "in_progress",
      reason: args.sourceNote,
      // pin-drop placement provenance (zoom, proximity result) rides here
      clientContext: args.clientContext,
    });
    await recordProbableSameAsReciprocals(ctx, {
      newTask: { task_id: taskId, name: args.name },
      linkedTasks: linked.tasks,
      refs: linked.refs,
      actorUserId: user._id,
      actorRole,
      now,
      clientContext: args.clientContext,
    });
    return { task_id: taskId, candidate_site_id: candidateSiteId, status: "in_progress" as const };
  }

export const createManualCandidateTask = mutation({
  args: createManualCandidateTaskArgs.fields,
  returns: createManualCandidateTaskResult,
  handler: createManualCandidateTaskHandler,
});

// answers a reviewer's return-for-comment question (jb 2026-09-01): the
// reply is recorded as an audit event and the task returns to the review
// queue; the contributor may instead revise the draft, which keeps the
// question open until a decision clears it
export const respondToReviewerComment = mutation({
  args: {
    taskId: v.string(),
    response: v.string(),
  },
  returns: v.object({ task_id: v.string(), task_status: v.string() }),
  handler: async (ctx, args) => {
    const user = await requireUser(ctx, ["ra", "reviewer", "curator", "admin"]);
    const response = args.response.trim();
    if (response.length < 8) {
      throw new Error("Write a short answer to the reviewer's question.");
    }
    assertMaxString("comment response", response, TASK_REASON_MAX);
    const task = await getTaskOrThrow(ctx, args.taskId);
    if (task.pending_reviewer_comment === undefined) {
      throw new Error("No reviewer question is waiting on this task.");
    }
    if (!canReview(user.roles) && task.assigned_to !== user._id && task.claimed_by !== user._id) {
      throw new Error("Only the task's contributor or a review role can answer this question.");
    }
    const now = Date.now();
    const newStatus = task.status === "changes_requested" ? ("needs_review" as const) : task.status;
    await ctx.db.patch(task._id, {
      status: newStatus,
      pending_reviewer_comment: undefined,
      updated_at: now,
      last_event_at: now,
    });
    await appendTaskEvent(ctx, {
      taskId: args.taskId,
      eventType: "comment_provided",
      actorUserId: user._id,
      actorRole: chooseActorRole(user, ["ra", "reviewer", "curator", "admin"]),
      previousStatus: task.status,
      newStatus,
      reason: response,
    });
    return { task_id: args.taskId, task_status: newStatus };
  },
});
