import { judgmentsForTaskPlace, judgmentSnapshotBindings } from "./lib/judgmentReads";
import { v } from "convex/values";
import { mutation, query } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import { reviewDecisionInput, taskStatus } from "./model";
import { canReview, chooseActorRole, requireUser } from "./lib/auth";
import {
  LONG_TEXT_MAX,
  MEDIUM_TEXT_MAX,
  TASK_REASON_MAX,
  VALIDATION_SUMMARY_MAX,
  assertEvidenceDraftDates,
  assertMaxJson,
  assertMaxString,
} from "./lib/limits";
import { canonicalJson, sha256 } from "./lib/sha256";
import { appendTaskEvent } from "./lib/taskEvents";
import { isFirstSubmission } from "./lib/firstSubmission";
import { assertCitedSourcePurpose } from "./lib/sources";
import { dateFloorYear } from "./lib/countryYears";
import { assertLocationOutcome } from "./lib/locationOutcome";
import { assertIdentityLinks, assertPlaceLinks, distinctPlaceLinkRefs, resolveIdentityLinks } from "./lib/identityLinks";
import { assertIdentityFindings, listIdentityPassages, passageLabel, type PassageSegmentRow } from "./lib/identityFindings";
import {
  assertAcceptanceCriteria,
  assertCriteriaAssessment,
  assertGroupingSettled,
  assertV1AcceptanceAllowed,
  assertRejection,
  assertRulingsCited,
  currentDefinitionStamp,
  decisionHashV2Envelope,
  type HashedPlaceLink,
} from "./lib/reviewDecisionV2";
import { planPlace } from "./lib/placeRegistry";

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

async function getDraft(ctx: any, draftId: string | undefined): Promise<Doc<"evidence_drafts"> | null> {
  if (draftId === undefined) {
    return null;
  }
  return await ctx.db
    .query("evidence_drafts")
    .withIndex("by_evidence_draft_id", (q: any) => q.eq("evidence_draft_id", draftId))
    .unique();
}

function taskStatusForDecision(
  decisionStatus: "accepted_for_export" | "rejected" | "needs_more_evidence" | "duplicate_task" | "deferred",
): "changes_requested" | "reviewed" {
  if (decisionStatus === "needs_more_evidence") {
    return "changes_requested";
  }
  return "reviewed";
}

function draftStatusForDecision(
  decisionStatus: "accepted_for_export" | "rejected" | "needs_more_evidence" | "duplicate_task" | "deferred",
) {
  if (decisionStatus === "accepted_for_export") {
    return "accepted_for_export";
  }
  if (decisionStatus === "rejected" || decisionStatus === "duplicate_task") {
    return "rejected";
  }
  return "submitted";
}

// indexed per-status lookups: the old .filter() scanned the whole
// evidence_drafts table per task, which blew the 16MB per-execution
// read limit once the queue held ~40 tasks with large drafts
async function latestDraftForReview(ctx: any, taskId: string): Promise<Doc<"evidence_drafts"> | null> {
  const byStatus = (status: string) =>
    ctx.db
      .query("evidence_drafts")
      .withIndex("by_task_status", (q: any) => q.eq("task_id", taskId).eq("draft_status", status))
      .order("desc")
      .first();
  return (await byStatus("submitted"))
    ?? (await byStatus("unresolved_note"))
    ?? (await byStatus("accepted_for_export"))
    // fallback: newest draft in the task's index range (ordered by
    // status then creation — fine for tasks with no reviewable draft)
    ?? (await ctx.db
      .query("evidence_drafts")
      .withIndex("by_task_status", (q: any) => q.eq("task_id", taskId))
      .order("desc")
      .first())
    ?? null;
}

// return the newest advisory review for the draft currently under review.
async function latestAgentReview(ctx: any, draftId: string | undefined): Promise<Doc<"agent_reviews"> | null> {
  if (draftId === undefined) return null;
  const artifacts = await ctx.db
    .query("agent_reviews")
    .withIndex("by_draft", (q: any) => q.eq("evidence_draft_id", draftId))
    .order("desc")
    .take(1);
  return artifacts[0] ?? null;
}

async function latestReviewDecision(ctx: any, taskId: string): Promise<Doc<"review_decisions"> | null> {
  const decisions = await ctx.db
    .query("review_decisions")
    .withIndex("by_task", (q: any) => q.eq("task_id", taskId))
    .take(50);
  return decisions.sort(
    (left: Doc<"review_decisions">, right: Doc<"review_decisions">) =>
      right.created_at - left.created_at,
  )[0] ?? null;
}

export const listReviewQueue = query({
  args: {
    countryCode: v.optional(v.string()),
    status: v.optional(taskStatus),
    limit: v.optional(v.number()),
  },
  returns: v.array(
    v.object({
      task: v.any(),
      latestDraft: v.any(),
      latestReview: v.any(),
      latestAgentReview: v.any(),
      contributor_label: v.optional(v.string()),
      reviewer_label: v.optional(v.string()),
      review_claimant_label: v.optional(v.string()),
      review_claimed_by_me: v.optional(v.boolean()),
      submitted_by_me: v.optional(v.boolean()),
    }),
  ),
  handler: async (ctx, args) => {
    const user = await requireUser(ctx, ["reviewer", "curator", "admin"]);
    const status = args.status ?? "needs_review";
    const limit = Math.min(Math.max(args.limit ?? 100, 1), 500);
    let tasks: Doc<"tasks">[];
    if (args.countryCode !== undefined) {
      const countryCode = args.countryCode;
      tasks = await ctx.db
        .query("tasks")
        .withIndex("by_country_status", (q) => q.eq("country_code", countryCode).eq("status", status))
        .take(limit);
    } else {
      tasks = await ctx.db
        .query("tasks")
        .withIndex("by_status_priority", (q) => q.eq("status", status))
        .take(limit);
    }

    // person labels let the portal arrange the queue by contributor or by
    // the reviewer who made the last decision; ids stay server-side
    const labelCache = new Map<string, string | undefined>();
    const labelFor = async (userId: Doc<"users">["_id"] | undefined): Promise<string | undefined> => {
      if (userId === undefined) return undefined;
      const key = String(userId);
      if (!labelCache.has(key)) {
        const person = await ctx.db.get(userId);
        labelCache.set(key, person?.display_name || person?.initials || person?.email);
      }
      return labelCache.get(key);
    };

    const rows = [];
    for (const task of tasks) {
      const latestDraft = await latestDraftForReview(ctx, task.task_id);
      const latestReview = await latestReviewDecision(ctx, task.task_id);
      const agentReview = await latestAgentReview(ctx, latestDraft?.evidence_draft_id);
      rows.push({
        task,
        latestDraft,
        latestReview,
        latestAgentReview: agentReview,
        contributor_label: await labelFor(latestDraft?.created_by),
        reviewer_label: await labelFor(latestReview?.reviewer_user_id),
        review_claimant_label: await labelFor(task.review_claimed_by),
        review_claimed_by_me: task.review_claimed_by === user._id,
        // the author-exclusion rule: the portal greys the decision form
        // for the reviewer's own submissions
        submitted_by_me: latestDraft?.created_by === user._id,
      });
    }
    return rows;
  },
});

export const feedbackLoopMetrics = query({
  args: {
    limit: v.optional(v.number()),
  },
  returns: v.array(
    v.object({
      task_id: v.string(),
      changes_requested_event_id: v.string(),
      revision_event_id: v.string(),
      changes_requested_at: v.number(),
      revision_started_at: v.number(),
      revision_elapsed_ms: v.number(),
      revision_evidence_draft_id: v.optional(v.string()),
    }),
  ),
  handler: async (ctx, args) => {
    await requireUser(ctx, ["reviewer", "curator", "admin"]);
    const limit = Math.min(Math.max(args.limit ?? 100, 1), 500);
    const changesRequestedEvents = await ctx.db
      .query("task_events")
      .withIndex("by_event_type_time", (q) => q.eq("event_type", "changes_requested"))
      .order("desc")
      .take(limit);

    const completedTaskIds = new Set<string>();
    const rows = [];
    for (const changesRequestedEvent of changesRequestedEvents) {
      if (completedTaskIds.has(changesRequestedEvent.task_id)) {
        continue;
      }
      const taskEvents = await ctx.db
        .query("task_events")
        .withIndex("by_task_time", (q) =>
          q.eq("task_id", changesRequestedEvent.task_id).gte("occurred_at", changesRequestedEvent.occurred_at),
        )
        .order("asc")
        .take(200);

      let revisionEvent: Doc<"task_events"> | null = null;
      for (const taskEvent of taskEvents) {
        if (taskEvent.occurred_at <= changesRequestedEvent.occurred_at) {
          continue;
        }
        // any actor role counts: reviseEvidenceDraft lets a reviewer or
        // curator start the revision on the ra's behalf
        if (
          taskEvent.event_type === "draft_saved"
          && taskEvent.previous_status === "changes_requested"
          && taskEvent.new_status === "in_progress"
        ) {
          revisionEvent = taskEvent;
          break;
        }
      }

      if (revisionEvent === null) {
        continue;
      }
      rows.push({
        task_id: changesRequestedEvent.task_id,
        changes_requested_event_id: changesRequestedEvent.event_id,
        revision_event_id: revisionEvent.event_id,
        changes_requested_at: changesRequestedEvent.occurred_at,
        revision_started_at: revisionEvent.occurred_at,
        revision_elapsed_ms: revisionEvent.occurred_at - changesRequestedEvent.occurred_at,
        revision_evidence_draft_id: revisionEvent.evidence_draft_id,
      });
      completedTaskIds.add(changesRequestedEvent.task_id);
      if (rows.length >= limit) {
        break;
      }
    }
    return rows;
  },
});

// apply shared human decision rules to an individual or batch item.
export async function applyReviewDecision(ctx: MutationCtx, args: { taskId: string; decision: any; snapshotHash?: string }, user: Doc<"users">) {
    const task = await getTaskOrThrow(ctx, args.taskId);
    if (!REVIEW_OPEN_STATUSES.has(task.status)) throw new Error("Task is not open for review; reopen or return it through the workflow first.");
    const draft = await getDraft(ctx, args.decision.evidence_draft_id);
    if (args.decision.evidence_draft_id !== undefined && draft === null) {
      throw new Error(`Evidence draft not found: ${args.decision.evidence_draft_id}`);
    }
    if (draft !== null && draft.task_id !== args.taskId) {
      throw new Error("Evidence draft belongs to a different task.");
    }
    if (args.decision.decision_status === "accepted_for_export" && draft === null) {
      throw new Error("Accepted-for-export decisions require an evidence draft.");
    }
    // deep-time stage 1: a decision that makes a record never yet submitted
    // active (submitted or accepted) meets the date checks stage 1 adds, as
    // its first submission would. a rejection makes nothing active, and the
    // record stays unsubmitted (lib/firstSubmission.ts), so any later
    // submission meets every check
    if (
      draft !== null
      && draftStatusForDecision(args.decision.decision_status) !== "rejected"
      && await isFirstSubmission(ctx, draft)
    ) {
      assertEvidenceDraftDates(draft, dateFloorYear(task.country_code));
      await assertCitedSourcePurpose(ctx, null, draft);
    }
    if (args.decision.decision_status === "accepted_for_export" && draft?.agent_intake_only === true) {
      throw new Error("Internal agent intake drafts require ordinary human evidence submission before acceptance for export.");
    }
    // jb ruling 2026-09-01: the submission's author may not judge it; only
    // the author is excluded, any other qualified reviewer may decide
    const judgedDraft = draft ?? await latestDraftForReview(ctx, args.taskId);
    if ((judgedDraft?.pending_occupancy_cards?.length ?? 0) > 0) {
      throw new Error("This evidence still has pending period cards and is not ready for review. Ask the contributor to resubmit it through the current portal.");
    }
    if (judgedDraft !== null && judgedDraft.created_by === user._id) {
      throw new Error("You submitted this evidence; another team member must record the review decision.");
    }
    // second/third-opinion gate (jb 2026-09-01): acceptance for export waits
    // until the requested number of other reviewers have recorded decisions
    if (args.decision.decision_status === "accepted_for_export" && (task.extra_opinions_required ?? 0) > 0) {
      const prior = await ctx.db
        .query("review_decisions")
        .withIndex("by_task", (q: any) => q.eq("task_id", args.taskId))
        .collect();
      const otherReviewers = new Set(
        prior
          .filter((row: Doc<"review_decisions">) => row.reviewer_user_id !== user._id)
          .map((row: Doc<"review_decisions">) => String(row.reviewer_user_id)),
      );
      const needed = task.extra_opinions_required ?? 0;
      if (otherReviewers.size < needed) {
        throw new Error(
          `This task asked for ${needed} additional opinion${needed === 1 ? "" : "s"} before acceptance; `
          + `${otherReviewers.size} other reviewer${otherReviewers.size === 1 ? " has" : "s have"} recorded a decision so far. `
          + "Record a non-acceptance decision to add your opinion, or wait for the others.",
        );
      }
    }
    // provenance of the AI recommendation the reviewer saw: the artifact
    // must exist and belong to this task; agreement without an artifact
    // reference is meaningless and rejected
    if (args.decision.agent_review_agreement !== undefined && args.decision.agent_review_id === undefined) {
      throw new Error("Recording agreement with an AI recommendation requires its agent_review_id.");
    }
    if (args.decision.agent_review_id !== undefined) {
      const artifact = await ctx.db
        .query("agent_reviews")
        .withIndex("by_agent_review_id", (q: any) => q.eq("agent_review_id", args.decision.agent_review_id!))
        .unique();
      if (artifact === null) {
        throw new Error(`Agent review not found: ${args.decision.agent_review_id}`);
      }
      if (artifact.task_id !== args.taskId) {
        throw new Error("Agent review belongs to a different task.");
      }
      if (judgedDraft !== null && artifact.evidence_draft_id !== judgedDraft.evidence_draft_id) {
        throw new Error("Agent review belongs to a different evidence draft.");
      }
    }
    if ((args.decision.decision_note ?? "").trim().length < 8) {
      throw new Error("Review decisions require a short decision note.");
    }
    // a moved pin needs a ruling before acceptance; the ruling is refused
    // where the task has no original point to rule between
    assertLocationOutcome(task, args.decision);
    // relocation is refused and a linked basis names its other place; a
    // link a task carries is stored as the site id behind it, and one no
    // task carries must be a well-formed place identifier (jb, option b and
    // its revision of 2026-11-03), which is refused once with a warning
    // until the decision is recorded again with confirm_unmatched_links
    // review_v2 (definition 0.1.7) replaces the untyped links with typed
    // place links and adds findings, criteria, a rejection kind and cited
    // rulings; without the envelope the v1 rules apply unchanged, so an open
    // tab on the old portal keeps working
    assertNoV2FieldsOnV1(args.decision);
    // an unsettled grouping waits for the reviewer, under either contract
    // the submitted periods are read first and only their links are
    // checked, so links a resubmission left behind never crowd out a current
    // one
    if (args.decision.decision_status === "accepted_for_export" && judgedDraft !== null) {
      const draftId = judgedDraft.evidence_draft_id;
      const segments = await ctx.db
        .query("site_occupancies")
        .withIndex("by_parent_status_and_segment", (q) => q.eq("parent_evidence_draft_id", draftId).eq("claim_status", "submitted"))
        .take(41);
      const links = await currentLinkRows(ctx, draftId, segments);
      assertGroupingSettled(links, new Set(links.map((link) => link.link_id)));
    }
    const v2 = args.decision.review_contract_version === "review_v2"
      ? await checkReviewV2(ctx, task, judgedDraft, args.decision)
      : undefined;
    const checkedLinks = v2 === undefined ? assertIdentityLinks(task, args.decision) : undefined;
    const linkedSiteIds = v2 !== undefined
      ? v2.linkedSiteIds
      : checkedLinks === undefined
        ? undefined
        : await resolveIdentityLinks(ctx.db, task, checkedLinks, args.decision.confirm_unmatched_links === true);
    // the place registry reads the decision at acceptance; a decision it
    // would refuse there (a same-place decision on a point another task
    // took as a new place, a duplicate of an unregistered place, a link to
    // the place itself) is refused now, while the reviewer can still change it
    if (args.decision.decision_status === "accepted_for_export") {
      await planPlace(
        ctx,
        task,
        { review_decision_id: "", identity_decision: args.decision.identity_decision, linked_site_ids: linkedSiteIds },
        (v2?.placeLinks ?? []).map((link) => ({ link_type: link.link_type, to_ref: link.to_ref })),
      );
    }
    assertMaxString("review decision note", args.decision.decision_note, TASK_REASON_MAX);
    assertMaxString("accepted action", args.decision.accepted_action, MEDIUM_TEXT_MAX);
    assertMaxString("required follow-up", args.decision.required_follow_up, LONG_TEXT_MAX);
    assertMaxJson("target-year affects", args.decision.target_year_affects, VALIDATION_SUMMARY_MAX);

    const now = Date.now();
    assertV1AcceptanceAllowed(v2 !== undefined, args.decision.decision_status, now);
    const reviewDecisionId = `${args.taskId}:review:${now}:${user._id}`;
    const newTaskStatus = taskStatusForDecision(args.decision.decision_status);
    const reviewDecisionRecord = {
      review_decision_id: reviewDecisionId,
      task_id: args.taskId,
      evidence_draft_id: args.decision.evidence_draft_id,
      reviewer_user_id: user._id,
      decision_status: args.decision.decision_status,
      decision_note: args.decision.decision_note,
      accepted_action: args.decision.accepted_action,
      identity_decision: args.decision.identity_decision,
      // outside the decision hash below, like evidence_version_hash: the
      // version 0 and 1 contracts name their fields, so hashing the links
      // waits for a version 2 envelope
      linked_site_ids: linkedSiteIds,
      location_outcome: args.decision.location_outcome,
      target_year_affects: args.decision.target_year_affects ?? [],
      required_follow_up: args.decision.required_follow_up,
      agent_review_id: args.decision.agent_review_id,
      agent_review_agreement: args.decision.agent_review_agreement,
      review_snapshot_hash: args.snapshotHash,
      decision_hash_version: v2 !== undefined ? 2 as const : args.snapshotHash === undefined ? undefined : 1 as const,
      // review_v2: stored beside the version 1 fields and covered by the
      // version 2 hash below; the place links are rows of place_links
      ...(v2 === undefined ? {} : {
        review_contract_version: "review_v2" as const,
        identity_findings: args.decision.identity_findings,
        criteria_assessment: args.decision.criteria_assessment,
        rejection_kind: args.decision.rejection_kind,
        rulings_cited: v2.rulingsCited,
        definition_stamp: v2.definitionStamp,
      }),
      // the exact version this decision refers to, outside the decision
      // hash below (versions 0 and 1 stay unchanged): pins acceptance to
      // this content so a later retirement, restoration, or content write
      // never silently transfers the decision to another version
      evidence_version_hash: draft?.evidence_version_hash,
      created_at: now,
      updated_at: now,
    };
    // hash covers review_decision_id, task_id, evidence_draft_id,
    // reviewer_user_id, decision_status, decision_note, accepted_action,
    // identity_decision, location_outcome (absent keys are dropped, so
    // rows before 2026-09-07 still reproduce), target_year_affects,
    // required_follow_up, agent_review_id, agent_review_agreement,
    // created_at, and updated_at; recomputing the hash from the stored
    // row must reproduce it. Snapshot-linked decisions use the named v1
    // envelope below; decisions without a snapshot retain version 0.
    const hashInput = {
      review_decision_id: reviewDecisionRecord.review_decision_id,
      task_id: reviewDecisionRecord.task_id,
      evidence_draft_id: reviewDecisionRecord.evidence_draft_id,
      reviewer_user_id: String(reviewDecisionRecord.reviewer_user_id),
      decision_status: reviewDecisionRecord.decision_status,
      decision_note: reviewDecisionRecord.decision_note,
      accepted_action: reviewDecisionRecord.accepted_action,
      identity_decision: reviewDecisionRecord.identity_decision,
      location_outcome: reviewDecisionRecord.location_outcome,
      target_year_affects: reviewDecisionRecord.target_year_affects,
      required_follow_up: reviewDecisionRecord.required_follow_up,
      agent_review_id: reviewDecisionRecord.agent_review_id,
      agent_review_agreement: reviewDecisionRecord.agent_review_agreement,
      created_at: reviewDecisionRecord.created_at,
      updated_at: reviewDecisionRecord.updated_at,
    };
    const decisionHash = sha256(canonicalJson(v2 !== undefined
      ? decisionHashV2Envelope({
        v1Fields: hashInput,
        identityFindings: args.decision.identity_findings,
        placeLinks: v2.placeLinks,
        criteriaAssessment: args.decision.criteria_assessment,
        rejectionKind: args.decision.rejection_kind,
        rulingsCited: v2.rulingsCited,
        definitionSha256: v2.definitionStamp.definition_sha256,
        reviewSnapshotHash: args.snapshotHash,
        // only a duplicate's target is bound: it names the place the
        // evidence joins, which neither the v1 fields nor the typed links
        // carry. other decisions keep the version 2 bytes they had
        linkedSiteIds: args.decision.identity_decision === "duplicate" ? v2.linkedSiteIds : undefined,
      })
      : args.snapshotHash === undefined ? hashInput : {
        schema_version: "review-decision.v1",
        decision: hashInput,
        review_snapshot_hash: args.snapshotHash,
      }));

    await ctx.db.insert("review_decisions", {
      ...reviewDecisionRecord,
      decision_hash: decisionHash,
    });
    // the typed links of a v2 decision, one row each, read from this task's
    // place to the other place; written for every v2 decision that carries
    // them, so the stored rows reproduce the decision hash, and export
    // reads those of accepted decisions
    if (v2 !== undefined) {
      const fromRef = taskPlaceRef(task);
      for (const [index, link] of v2.placeLinks.entries()) {
        await ctx.db.insert("place_links", {
          place_link_id: `${reviewDecisionId}:link:${index}`,
          review_decision_id: reviewDecisionId,
          task_id: args.taskId,
          from_ref: fromRef,
          to_ref: link.to_ref,
          link_type: link.link_type,
          ...(link.start === undefined ? {} : { start: link.start }),
          ...(link.end === undefined ? {} : { end: link.end }),
          ...(link.note === undefined ? {} : { note: link.note }),
          created_at: now,
        });
      }
    }

    await ctx.db.patch(task._id, {
      status: newTaskStatus,
      // a recorded decision settles the claim and any open question
      ...(task.review_claimed_by !== undefined ? { review_claimed_by: undefined, review_claimed_at: undefined } : {}),
      ...(task.pending_reviewer_comment !== undefined ? { pending_reviewer_comment: undefined } : {}),
      updated_at: now,
      last_event_at: now,
    });
    if (draft !== null) {
      await ctx.db.patch(draft._id, {
        draft_status: draftStatusForDecision(args.decision.decision_status),
        updated_at: now,
      });
    }

    await appendTaskEvent(ctx, {
      taskId: args.taskId,
      eventType: args.decision.decision_status === "needs_more_evidence" ? "changes_requested" : "review_decided",
      actorUserId: user._id,
      actorRole: chooseActorRole(user, ["reviewer", "curator", "admin"]),
      previousStatus: task.status,
      newStatus: newTaskStatus,
      reason: args.decision.decision_note,
      evidenceDraftId: args.decision.evidence_draft_id,
      evidenceVersionHash: draft?.evidence_version_hash,
      reviewDecisionId,
      clientContext: args.snapshotHash === undefined ? undefined : { review_snapshot_hash: args.snapshotHash },
    });

    return {
      task_id: args.taskId,
      review_decision_id: reviewDecisionId,
      task_status: newTaskStatus,
    };
}

// the review_v2 fields; a v1 decision carrying any of them is refused, so a
// client never believes a finding or a criterion was recorded when it was not
const V2_ONLY_FIELDS = ["identity_findings", "place_links", "criteria_assessment", "rejection_kind", "rulings_cited"] as const;

function assertNoV2FieldsOnV1(decision: Record<string, unknown>): void {
  if (decision.review_contract_version === "review_v2") return;
  const given = V2_ONLY_FIELDS.filter((field) => decision[field] !== undefined);
  if (given.length > 0) {
    throw new Error(`${given.join(", ")} need review_contract_version "review_v2". Reload the review portal and record the decision again.`);
  }
}

// the reference a task's place goes by until the place registry maps it:
// its map site, then its candidate id, then the task id
function taskPlaceRef(task: Doc<"tasks">): string {
  return task.matched_current_site_id?.trim() || task.candidate_site_id?.trim() || task.task_id;
}

// the link rows of the links the given periods name, one indexed read per
// distinct link id (a period set has at most 20 periods), so a draft's
// older, unused links never hide a current one
async function currentLinkRows(
  ctx: MutationCtx | QueryCtx,
  draftId: string,
  segments: readonly { link_id?: string }[],
): Promise<Doc<"occupancy_links">[]> {
  const ids = [...new Set(segments.map((segment) => segment.link_id).filter((id): id is string => typeof id === "string" && id !== ""))].sort();
  const rows: Doc<"occupancy_links">[] = [];
  for (const linkId of ids) {
    const row = await ctx.db
      .query("occupancy_links")
      .withIndex("by_parent_link", (q) => q.eq("parent_draft_id", draftId).eq("link_id", linkId))
      .first();
    if (row !== null) rows.push(row);
  }
  return rows;
}

// the submitted periods, community-use links and function chain of the
// draft under review: what the identity passages are read from
async function passageInputs(ctx: MutationCtx | QueryCtx, draft: Doc<"evidence_drafts"> | null) {
  if (draft === null) return { segments: [] as PassageSegmentRow[], links: [] as Doc<"occupancy_links">[], chain: undefined };
  const draftId = draft.evidence_draft_id;
  const segments = await ctx.db
    .query("site_occupancies")
    .withIndex("by_parent_status_and_segment", (q) => q.eq("parent_evidence_draft_id", draftId).eq("claim_status", "submitted"))
    .take(21);
  if (segments.length > 20) {
    throw new Error("This evidence record has more than 20 active periods. Ask JB to repair the duplicate active set before deciding.");
  }
  const links = await currentLinkRows(ctx, draftId, segments);
  return { segments: segments as PassageSegmentRow[], links, chain: draft.function_chain };
}

type ReviewV2Checked = {
  linkedSiteIds: string[] | undefined;
  placeLinks: HashedPlaceLink[];
  rulingsCited: string[] | undefined;
  definitionStamp: ReturnType<typeof currentDefinitionStamp>;
};

// the review_v2 rules of definition 0.1.7:
// acceptance needs an identity decision, a criteria assessment with no
// criterion not met, and a finding for every passage the record shows; a
// rejection names its kind; typed place links fit the identity basis and
// resolve like the v1 links; cited rulings are in the register. returns
// what is stored and hashed
async function checkReviewV2(
  ctx: MutationCtx,
  task: Doc<"tasks">,
  draft: Doc<"evidence_drafts"> | null,
  decision: typeof reviewDecisionInput.type,
): Promise<ReviewV2Checked> {
  const accepting = decision.decision_status === "accepted_for_export";
  const basis = decision.identity_decision;
  const placeLinks = decision.place_links ?? [];
  if (accepting && basis === undefined) {
    throw new Error("Choose the identity decision before accepting (new place, no predecessor, is a valid answer).");
  }
  // a duplicate names the record it repeats as before; every other basis
  // names its places as typed links
  if ((decision.linked_site_ids?.length ?? 0) > 0 && basis !== "duplicate") {
    throw new Error("Name linked places as typed place links (for example predecessor, or linked by location); the untyped list is kept only for a duplicate.");
  }
  assertPlaceLinks(basis, placeLinks);
  if (decision.criteria_assessment !== undefined) assertCriteriaAssessment(decision.criteria_assessment);
  if (accepting) assertAcceptanceCriteria(decision.criteria_assessment);
  assertRejection({
    decisionStatus: decision.decision_status,
    rejectionKind: decision.rejection_kind,
    criteria: decision.criteria_assessment,
    placeLinks,
  });
  const rulingsCited = assertRulingsCited(decision.rulings_cited);
  const inputs = await passageInputs(ctx, draft);
  const passages = listIdentityPassages(inputs.segments, inputs.links, inputs.chain, placeLinks);
  assertIdentityFindings({
    passages,
    findings: decision.identity_findings,
    accepting,
    identityDecision: basis,
    placeLinks,
    segments: inputs.segments,
  });
  const confirm = decision.confirm_unmatched_links === true;
  const refs = distinctPlaceLinkRefs(placeLinks);
  const duplicateLinks = basis === "duplicate" ? assertIdentityLinks(task, decision) ?? [] : [];
  // one resolution for every reference, so the unmatched warning names them
  // all at once and two references to one place are refused together
  const allRefs = [...new Set([...refs, ...duplicateLinks])];
  const resolved = allRefs.length === 0 ? [] : await resolveIdentityLinks(ctx.db, task, allRefs, confirm);
  const toRef = new Map(allRefs.map((ref, index) => [ref, resolved[index]]));
  const hashedLinks: HashedPlaceLink[] = placeLinks.map((link) => {
    const note = link.note?.trim();
    return {
      link_type: link.link_type,
      to_ref: toRef.get(link.other_place_ref.trim()) as string,
      ...(link.start === undefined ? {} : { start: link.start }),
      ...(link.end === undefined ? {} : { end: link.end }),
      ...(note ? { note } : {}),
    };
  });
  // a duplicate's linked places are the place it repeats and nothing else:
  // a typed link beside it (sharing a precinct, say) is a place link, not
  // a second identity target. any other basis keeps every resolved place
  const linked = basis === "duplicate"
    ? duplicateLinks.map((ref) => toRef.get(ref) as string)
    : resolved;
  return {
    linkedSiteIds: linked.length === 0 ? undefined : [...new Set(linked)],
    placeLinks: hashedLinks,
    rulingsCited,
    definitionStamp: currentDefinitionStamp(),
  };
}

// the identity passages of a draft (definition 0.1.7): the resumptions,
// moves and changes of community a review_v2 acceptance answers with one
// finding each. the review form builds one fieldset per passage from this
export const listIdentityPassagesForDraft = query({
  args: { taskId: v.string(), evidenceDraftId: v.string() },
  returns: v.array(v.object({
    passage_key: v.string(),
    kind: v.union(v.literal("resumption"), v.literal("move"), v.literal("community_change")),
    label: v.string(),
    passage_date: v.any(),
    link_ids: v.array(v.string()),
    occupancy_ids: v.array(v.string()),
  })),
  handler: async (ctx, args) => {
    await requireUser(ctx, ["reviewer", "curator", "admin"]);
    const draft = await getDraft(ctx, args.evidenceDraftId);
    if (draft === null || draft.task_id !== args.taskId) throw new Error("Evidence draft not found for task.");
    const inputs = await passageInputs(ctx, draft);
    return listIdentityPassages(inputs.segments, inputs.links, inputs.chain).map((passage) => ({ ...passage, label: passageLabel(passage) }));
  },
});

export const recordReviewDecision = mutation({
  args: { taskId: v.string(), decision: reviewDecisionInput, snapshotHash: v.optional(v.string()), includeJudgments: v.optional(v.boolean()) },
  returns: v.object({ task_id: v.string(), review_decision_id: v.string(), task_status: taskStatus }),
  handler: async (ctx, args) => {
    const user = await requireUser(ctx, ["reviewer", "curator", "admin"]);
    // pi ruling 2026-09-11: acceptance for export must rest on the snapshot
    // the reviewer inspected; a decision without one is refused outright,
    // before any read of the task or draft
    if (args.decision.decision_status === "accepted_for_export" && args.snapshotHash === undefined) {
      throw new Error(
        "Acceptance for export requires the review snapshot you inspected. Reload the task and decide from its current snapshot.",
      );
    }
    if (args.snapshotHash !== undefined) {
      if (args.decision.evidence_draft_id === undefined) {
        throw new Error("A snapshot-linked decision requires its evidence draft.");
      }
      const { snapshotJson } = await verifySnapshot(ctx, args.taskId, args.decision.evidence_draft_id, args.snapshotHash, args.includeJudgments);
      await recordSnapshot(ctx, args.snapshotHash, snapshotJson, user._id);
    }
    return applyReviewDecision(ctx, { taskId: args.taskId, decision: args.decision, snapshotHash: args.snapshotHash }, user);
  },
});

async function reviewSnapshot(ctx: MutationCtx | QueryCtx, taskId: string, evidenceDraftId: string, includeJudgments?: boolean) {
  const task = await getTaskOrThrow(ctx, taskId);
  const draft = await getDraft(ctx, evidenceDraftId);
  if (draft === null || draft.task_id !== taskId) throw new Error("Evidence draft not found for task.");
  const decisions = await ctx.db.query("review_decisions").withIndex("by_task", (q: any) => q.eq("task_id", taskId)).collect();
  const taskEvents = await ctx.db.query("task_events").withIndex("by_task_time", (q: any) => q.eq("task_id", taskId)).collect();
  const agentReviews = await ctx.db.query("agent_reviews").withIndex("by_task", (q: any) => q.eq("task_id", taskId)).collect();
  const historicalClaims = await ctx.db.query("historical_claims").withIndex("by_task_and_created_at", (q: any) => q.eq("task_id", taskId)).collect();
  const occupancies = await ctx.db.query("site_occupancies").withIndex("by_task_and_created_at", (q: any) => q.eq("task_id", taskId)).collect();
  const targetYearStates = await ctx.db.query("derived_target_year_states").withIndex("by_task", (q: any) => q.eq("task_id", taskId)).collect();
  const yearLocations = await ctx.db.query("derived_year_locations").withIndex("by_task", (q: any) => q.eq("task_id", taskId)).collect();
  const targetYearFunctions = await ctx.db.query("derived_target_year_functions").withIndex("by_task", (q: any) => q.eq("task_id", taskId)).collect();
  const derivedEvents = await ctx.db.query("derived_state_events").withIndex("by_task_and_created_at", (q: any) => q.eq("task_id", taskId)).collect();
  // definition 0.1.7: the reviewed draft's community-use links (their
  // grouping basis and note) and reviewer bridges (the note and the gap a
  // bridge covers, even one that covers no target year). each key is added
  // only when the draft has rows, so a snapshot of a draft with none keeps
  // its historical hash input
  // the links the draft's current periods name, each read by its id, and
  // every bridge of the draft, so no history hides what was reviewed
  const currentPeriods = occupancies.filter((row: Doc<"site_occupancies">) => row.parent_evidence_draft_id === evidenceDraftId && row.claim_status === "submitted");
  const occupancyLinks = await currentLinkRows(ctx, evidenceDraftId, currentPeriods);
  const occupancyBridges = await ctx.db.query("occupancy_bridges").withIndex("by_parent", (q: any) => q.eq("parent_draft_id", evidenceDraftId)).collect();
  const base = {
    task, draft, review_decisions: decisions, task_events: taskEvents, agent_reviews: agentReviews, historical_claims: historicalClaims, site_occupancies: occupancies, derived_target_year_states: targetYearStates, derived_year_locations: yearLocations, derived_target_year_functions: targetYearFunctions, derived_state_events: derivedEvents,
    ...(occupancyLinks.length > 0 ? { occupancy_links: occupancyLinks } : {}),
    ...(occupancyBridges.length > 0 ? { occupancy_bridges: occupancyBridges } : {}),
  };
  // absence retains the exact historical hash input. opted-in snapshots
  // bind content addresses and displayed dispositions, keeping full rows
  // outside snapshot_json. one read supplies the binding and the display.
  const displayedJudgments = includeJudgments ? await judgmentsForTaskPlace(ctx, task) : undefined;
  const snapshot = { ...base, ...(displayedJudgments ? { recorded_judgments: judgmentSnapshotBindings(displayedJudgments) } : {}) };
  return { task, draft, snapshot, displayedJudgments, hash: sha256(canonicalJson(snapshot)), baseHash: sha256(canonicalJson(base)) };
}

export const getReviewSnapshot = query({
  args: { taskId: v.string(), evidenceDraftId: v.string(), includeJudgments: v.optional(v.boolean()) },
  returns: v.any(),
  handler: async (ctx, args) => {
    await requireUser(ctx, ["reviewer", "curator", "admin"]);
    const row = await reviewSnapshot(ctx, args.taskId, args.evidenceDraftId, args.includeJudgments);
    return { task_id: args.taskId, evidence_draft_id: args.evidenceDraftId, snapshot_hash: row.hash, ...(args.includeJudgments ? { base_snapshot_hash: row.baseHash, displayed_judgments: row.displayedJudgments } : {}), summary: { task_status: row.task.status, draft_status: row.draft.draft_status, review_decisions: row.snapshot.review_decisions.length, task_events: row.snapshot.task_events.length, agent_reviews: row.snapshot.agent_reviews.length, historical_claims: row.snapshot.historical_claims.length, site_occupancies: row.snapshot.site_occupancies.length, derived_states: row.snapshot.derived_target_year_states.length, derived_locations: row.snapshot.derived_year_locations.length, derived_functions: row.snapshot.derived_target_year_functions.length }, snapshot: row.snapshot };
  },
});

export const getRecordedReviewSnapshot = query({
  args: { snapshotHash: v.string() },
  returns: v.any(),
  handler: async (ctx, args) => {
    await requireUser(ctx, ["reviewer", "curator", "admin"]);
    const row = await ctx.db.query("review_snapshots").withIndex("by_hash", (q) => q.eq("snapshot_hash", args.snapshotHash)).unique();
    if (row === null) throw new Error("Recorded review snapshot not found.");
    return row;
  },
});

// shared snapshot-hash verification: the hash must be well-formed, must
// reproduce the review snapshot the caller inspected, and the snapshot must
// fit inside the single-item bound. Used by both recordReviewDecision and
// batchRecordReviewDecisions so the two routes cannot drift apart.
async function verifySnapshot(
  ctx: MutationCtx | QueryCtx,
  taskId: string,
  evidenceDraftId: string,
  snapshotHash: string,
  includeJudgments?: boolean,
): Promise<{ row: Awaited<ReturnType<typeof reviewSnapshot>>; snapshotJson: string }> {
  if (!/^[0-9a-f]{64}$/.test(snapshotHash)) {
    throw new Error("Invalid review snapshot hash.");
  }
  const row = await reviewSnapshot(ctx, taskId, evidenceDraftId, includeJudgments);
  if (row.hash !== snapshotHash) {
    throw new Error(
      "Review snapshot is stale: the task, evidence or recorded judgments changed since you loaded it. Reload and review the changes before deciding.",
    );
  }
  const snapshotJson = canonicalJson(row.snapshot);
  const snapshotBytes = new TextEncoder().encode(snapshotJson).length;
  if (snapshotBytes > 128 * 1024) {
    throw new Error(`Review snapshot for ${taskId} exceeds 128 KiB.`);
  }
  return { row, snapshotJson };
}

// records the review_snapshots row for a verified hash, if it is not
// already stored; shared by the same two routes.
async function recordSnapshot(
  ctx: MutationCtx,
  snapshotHash: string,
  snapshotJson: string,
  reviewerId: Id<"users">,
): Promise<void> {
  const recorded = await ctx.db.query("review_snapshots").withIndex("by_hash", (q) => q.eq("snapshot_hash", snapshotHash)).unique();
  if (recorded === null) {
    await ctx.db.insert("review_snapshots", { snapshot_hash: snapshotHash, snapshot_json: snapshotJson, created_at: Date.now(), reviewer_user_id: reviewerId });
  }
}

export const batchRecordReviewDecisions = mutation({
  args: {
    items: v.array(v.object({ task_id: v.string(), evidence_draft_id: v.string(), snapshot_hash: v.string(), include_judgments: v.optional(v.boolean()), decision: reviewDecisionInput })),
  },
  returns: v.object({ count: v.number() }),
  handler: async (ctx, args) => {
    const user = await requireUser(ctx, ["reviewer", "curator", "admin"]);
    if (args.items.length === 0 || args.items.length > 20) throw new Error("A review batch must contain 1 to 20 items.");
    const seen = new Set<string>();
    const checked: Array<{ item: typeof args.items[number]; row: Awaited<ReturnType<typeof reviewSnapshot>>; snapshotJson: string }> = [];
    let aggregateBytes = 0;
    for (const item of args.items) {
      if (seen.has(item.task_id)) throw new Error("Batch contains a duplicate task.");
      seen.add(item.task_id);
      if (item.decision.decision_status !== "accepted_for_export") throw new Error("This batch endpoint is for accepted-for-export decisions only.");
      if (item.decision.evidence_draft_id !== item.evidence_draft_id) throw new Error("Decision draft does not match snapshot draft.");
      const { row, snapshotJson } = await verifySnapshot(ctx, item.task_id, item.evidence_draft_id, item.snapshot_hash, item.include_judgments);
      if (!REVIEW_OPEN_STATUSES.has(row.task.status)) throw new Error(`Task ${item.task_id} is not open for review.`);
      if (row.draft.draft_status !== "submitted" && row.draft.draft_status !== "unresolved_note") throw new Error(`Draft ${item.evidence_draft_id} is not submitted.`);
      if (row.draft.agent_intake_only === true) throw new Error("Internal agent intake drafts require ordinary human evidence submission before acceptance for export.");
      const snapshotBytes = new TextEncoder().encode(snapshotJson).length;
      aggregateBytes += snapshotBytes;
      if (aggregateBytes > 512 * 1024) throw new Error("Review batch snapshots exceed 512 KiB.");
      checked.push({ item, row, snapshotJson });
    }
    // Convex mutations are transactional: if any shared decision validation or
    // write fails, all earlier decisions in this batch roll back.
    for (const entry of checked) {
      await recordSnapshot(ctx, entry.item.snapshot_hash, entry.snapshotJson, user._id);
      await applyReviewDecision(ctx, { taskId: entry.item.task_id, decision: entry.item.decision, snapshotHash: entry.item.snapshot_hash }, user);
    }
    return { count: checked.length };
  },
});

// statuses a reviewer can act on; mirrors the portal's decision-form gate
const REVIEW_OPEN_STATUSES = new Set([
  "needs_review",
  "unresolved_note",
  "changes_requested",
  "provisionally_closed",
]);

// review-side claim pool (jb 2026-09-01): mirrors the ra claim semantics.
// any qualified reviewer except the draft's author may claim a task, so
// two reviewers do not unknowingly work the same submission
export const claimReviewTask = mutation({
  args: { taskId: v.string() },
  returns: v.object({ task_id: v.string(), review_claimed: v.boolean() }),
  handler: async (ctx, args) => {
    const user = await requireUser(ctx, ["reviewer", "curator", "admin"]);
    const task = await getTaskOrThrow(ctx, args.taskId);
    if (!REVIEW_OPEN_STATUSES.has(task.status)) {
      throw new Error("This task is not open for review.");
    }
    if (task.review_claimed_by !== undefined && task.review_claimed_by !== user._id) {
      throw new Error("Another reviewer has already claimed this task.");
    }
    const latestDraft = await latestDraftForReview(ctx, args.taskId);
    if (latestDraft !== null && latestDraft.created_by === user._id) {
      throw new Error("You submitted this evidence; another team member must review it.");
    }
    if (task.review_claimed_by === user._id) {
      return { task_id: args.taskId, review_claimed: true };
    }
    const now = Date.now();
    await ctx.db.patch(task._id, {
      review_claimed_by: user._id,
      review_claimed_at: now,
      updated_at: now,
      last_event_at: now,
    });
    await appendTaskEvent(ctx, {
      taskId: args.taskId,
      eventType: "review_claimed",
      actorUserId: user._id,
      actorRole: chooseActorRole(user, ["reviewer", "curator", "admin"]),
      previousStatus: task.status,
      newStatus: task.status,
      reason: "Task claimed for review.",
    });
    return { task_id: args.taskId, review_claimed: true };
  },
});

export const releaseReviewTask = mutation({
  args: { taskId: v.string() },
  returns: v.object({ task_id: v.string(), review_claimed: v.boolean() }),
  handler: async (ctx, args) => {
    const user = await requireUser(ctx, ["reviewer", "curator", "admin"]);
    const task = await getTaskOrThrow(ctx, args.taskId);
    if (task.review_claimed_by === undefined) {
      return { task_id: args.taskId, review_claimed: false };
    }
    const isClaimant = task.review_claimed_by === user._id;
    const isCuratorOrAdmin = user.roles.includes("curator") || user.roles.includes("admin");
    if (!isClaimant && !isCuratorOrAdmin) {
      throw new Error("Only the claimant, a curator, or an admin may release this review claim.");
    }
    const now = Date.now();
    await ctx.db.patch(task._id, {
      review_claimed_by: undefined,
      review_claimed_at: undefined,
      updated_at: now,
      last_event_at: now,
    });
    await appendTaskEvent(ctx, {
      taskId: args.taskId,
      eventType: "review_released",
      actorUserId: user._id,
      actorRole: chooseActorRole(user, ["reviewer", "curator", "admin"]),
      previousStatus: task.status,
      newStatus: task.status,
      reason: isClaimant ? "Review claim released." : "Review claim released by a curator or admin.",
    });
    return { task_id: args.taskId, review_claimed: false };
  },
});

// second/third-opinion request (jb 2026-09-01): callable at submission by
// the people involved with the task and at review by any review role; each
// call asks for one more independent reviewer before acceptance, capped at
// a third opinion
export const requestAdditionalOpinion = mutation({
  args: {
    taskId: v.string(),
    note: v.string(),
  },
  returns: v.object({ task_id: v.string(), extra_opinions_required: v.number() }),
  handler: async (ctx, args) => {
    const user = await requireUser(ctx, ["ra", "reviewer", "curator", "admin"]);
    const note = args.note.trim();
    if (note.length < 8) {
      throw new Error("Briefly say why another opinion is needed.");
    }
    assertMaxString("opinion request note", note, TASK_REASON_MAX);
    const task = await getTaskOrThrow(ctx, args.taskId);
    if (!canReview(user.roles)) {
      const latestDraft = await latestDraftForReview(ctx, args.taskId);
      const involved = task.assigned_to === user._id
        || task.claimed_by === user._id
        || latestDraft?.created_by === user._id;
      if (!involved) {
        throw new Error("Only the task's contributor or a review role can request another opinion here.");
      }
    }
    const current = task.extra_opinions_required ?? 0;
    if (current >= 2) {
      throw new Error("A third opinion is already requested; that is the cap.");
    }
    const now = Date.now();
    await ctx.db.patch(task._id, {
      extra_opinions_required: current + 1,
      updated_at: now,
      last_event_at: now,
    });
    await appendTaskEvent(ctx, {
      taskId: args.taskId,
      eventType: "opinion_requested",
      actorUserId: user._id,
      actorRole: chooseActorRole(user, ["ra", "reviewer", "curator", "admin"]),
      previousStatus: task.status,
      newStatus: task.status,
      reason: note,
    });
    return { task_id: args.taskId, extra_opinions_required: current + 1 };
  },
});

// return-for-comment (jb 2026-09-01): instead of deciding, the reviewer
// sends the contributor a question — for example to answer an AI
// recommendation to reject — and holds the decision until the reply.
// the task shows in the ra's changes-requested panel with a reply box;
// answering returns it to the review queue
export const requestContributorComment = mutation({
  args: {
    taskId: v.string(),
    comment: v.string(),
  },
  returns: v.object({ task_id: v.string(), task_status: v.string() }),
  handler: async (ctx, args) => {
    const user = await requireUser(ctx, ["reviewer", "curator", "admin"]);
    const comment = args.comment.trim();
    if (comment.length < 8) {
      throw new Error("Write the question or comment the contributor should answer.");
    }
    assertMaxString("reviewer comment", comment, TASK_REASON_MAX);
    const task = await getTaskOrThrow(ctx, args.taskId);
    if (!REVIEW_OPEN_STATUSES.has(task.status)) {
      throw new Error("This task is not open for review.");
    }
    const now = Date.now();
    await ctx.db.patch(task._id, {
      status: "changes_requested",
      pending_reviewer_comment: comment,
      updated_at: now,
      last_event_at: now,
    });
    await appendTaskEvent(ctx, {
      taskId: args.taskId,
      eventType: "comment_requested",
      actorUserId: user._id,
      actorRole: chooseActorRole(user, ["reviewer", "curator", "admin"]),
      previousStatus: task.status,
      newStatus: "changes_requested",
      reason: comment,
    });
    return { task_id: args.taskId, task_status: "changes_requested" };
  },
});

// the derived-location review states a confirmed decision's snapshot must
// still match; a superseded row is retired and so is never part of "what
// the reviewer confirmed"
const CONFIRMED_LOCATION_STATES = new Set(["reviewer_confirmed", "reviewer_overridden"]);

// a stable key for one confirmed or overridden derived-year location row,
// covering exactly the fields the ruling names: a change to any of them
// means the reviewer confirmed a location that no longer holds
function confirmedLocationKey(row: {
  derived_location_id: string;
  review_state: string;
  latitude: number;
  longitude: number;
  override_latitude?: number;
  override_longitude?: number;
  uncertainty_radius_m?: number;
  override_uncertainty_radius_m?: number;
}): string {
  return JSON.stringify({
    derived_location_id: row.derived_location_id,
    review_state: row.review_state,
    latitude: row.latitude,
    longitude: row.longitude,
    override_latitude: row.override_latitude ?? null,
    override_longitude: row.override_longitude ?? null,
    uncertainty_radius_m: row.uncertainty_radius_m ?? null,
    override_uncertainty_radius_m: row.override_uncertainty_radius_m ?? null,
  });
}

// verifies that a snapshot-linked review decision's recorded snapshot still
// says what it said when the reviewer decided: the snapshot reproduces its
// own hash, it pins the same evidence version the decision pins, and the
// confirmed or overridden derived locations it recorded are unchanged.
// acceptance and export call this before ratifying or including a decision;
// a decision recorded before snapshot-linked review (version 0) is refused
// outright by the caller deciding to call this at all (pi ruling
// 2026-09-11: a legacy decision needs a fresh review, never a retroactive
// snapshot attachment)
export async function assertDecisionSnapshotConsistent(
  ctx: MutationCtx | QueryCtx,
  decision: Doc<"review_decisions">,
): Promise<void> {
  if (decision.review_snapshot_hash === undefined) {
    throw new Error(
      `Decision ${decision.review_decision_id} is not snapshot-linked. Record a fresh snapshot-linked review decision before accepting.`,
    );
  }
  const hash = decision.review_snapshot_hash;
  const snapshot = await ctx.db.query("review_snapshots").withIndex("by_hash", (q) => q.eq("snapshot_hash", hash)).unique();
  if (snapshot === null) {
    throw new Error(`The review snapshot ${hash} for decision ${decision.review_decision_id} is not recorded.`);
  }
  const parsed = JSON.parse(snapshot.snapshot_json) as { draft?: { evidence_draft_id?: string; evidence_version_hash?: string } };
  const recomputedHash = sha256(canonicalJson(parsed));
  if (recomputedHash !== hash) {
    throw new Error(`Recorded review snapshot ${hash} does not reproduce its hash.`);
  }
  const snapshotDraft = parsed.draft;
  if (
    snapshotDraft?.evidence_draft_id !== decision.evidence_draft_id
    || (snapshotDraft?.evidence_version_hash ?? undefined) !== (decision.evidence_version_hash ?? undefined)
  ) {
    throw new Error(
      `Decision ${decision.review_decision_id} pins evidence version ${decision.evidence_version_hash ?? "none"} but its snapshot recorded ${snapshotDraft?.evidence_version_hash ?? "none"}.`,
    );
  }
  if (decision.evidence_draft_id === undefined) {
    return;
  }
  const draftId = decision.evidence_draft_id;
  const snapshotLocations = (
    (parsed as { derived_year_locations?: Array<Record<string, unknown>> }).derived_year_locations ?? []
  ) as Array<{
    derived_location_id: string;
    parent_evidence_draft_id: string;
    review_state: string;
    latitude: number;
    longitude: number;
    override_latitude?: number;
    override_longitude?: number;
    uncertainty_radius_m?: number;
    override_uncertainty_radius_m?: number;
  }>;
  const snapshotConfirmed = new Set(
    snapshotLocations
      .filter((row) => row.parent_evidence_draft_id === draftId && CONFIRMED_LOCATION_STATES.has(row.review_state))
      .map(confirmedLocationKey),
  );
  const currentLocations = await ctx.db
    .query("derived_year_locations")
    .withIndex("by_parent_evidence_draft_id", (q) => q.eq("parent_evidence_draft_id", draftId))
    .collect();
  const currentConfirmed = new Set(
    currentLocations
      .filter((row) => CONFIRMED_LOCATION_STATES.has(row.review_state))
      .map(confirmedLocationKey),
  );
  const unchanged = snapshotConfirmed.size === currentConfirmed.size
    && [...snapshotConfirmed].every((key) => currentConfirmed.has(key));
  if (!unchanged) {
    throw new Error(
      `Confirmed locations for ${draftId} changed since decision ${decision.review_decision_id} was recorded; re-review before accepting.`,
    );
  }
}
