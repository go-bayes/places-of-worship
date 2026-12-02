import type { Doc } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";

// the task events that record a submission of an evidence record: the
// ordinary and unresolved-note routes, and a spreadsheet or agent import
const SUBMISSION_EVENTS: ReadonlySet<string> = new Set(["submitted_for_review", "submitted_unresolved_note", "imported"]);
// the task events that move a record out of its editable state without a
// submission: a review decision naming it, or its withdrawal
const NON_SUBMISSION_MOVES: ReadonlySet<string> = new Set(["review_decided", "changes_requested", "draft_withdrawn"]);
// the task events read for one record's history; a task holds far fewer
const MAX_TASK_EVENTS_READ = 2_000;

// deep-time stage 1: whether a write that makes an evidence record active is
// its first submission. an editable draft has never been submitted. any
// other record has been submitted when it carries an evidence version or its
// history records a submission or import naming it. a versionless record
// whose history shows it left the editable state only by a review decision
// or a withdrawal, before stage 1 or after, was never submitted and meets
// every check. a record with no history of either kind predates the event
// log and keeps the reading the routes made before stage 1. the submission
// routes and a review decision read it
export async function isFirstSubmission(ctx: MutationCtx, draft: Doc<"evidence_drafts">): Promise<boolean> {
  if (draft.draft_status === "draft") return true;
  if (draft.evidence_version_hash !== undefined) return false;
  const version = await ctx.db
    .query("evidence_versions")
    .withIndex("by_draft_version", (q) => q.eq("evidence_draft_id", draft.evidence_draft_id))
    .first();
  if (version !== null) return false;
  const events = (await ctx.db
    .query("task_events")
    .withIndex("by_task_time", (q) => q.eq("task_id", draft.task_id))
    .take(MAX_TASK_EVENTS_READ))
    .filter((event) => event.evidence_draft_id === draft.evidence_draft_id);
  if (events.some((event) => SUBMISSION_EVENTS.has(event.event_type))) return false;
  return events.some((event) => NON_SUBMISSION_MOVES.has(event.event_type));
}
