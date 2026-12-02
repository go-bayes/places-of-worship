import type { Doc } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";

// the task events a submission route writes for an evidence record: the
// ordinary, guided, spreadsheet and occupancy-import submissions, and the
// unresolved-note route. an import that leaves an editable draft writes
// another event and does not count
const SUBMISSION_EVENTS = ["submitted_for_review", "submitted_unresolved_note"] as const;

// deep-time stage 1: whether making an evidence record active, or giving it
// its first evidence version, is its first submission. a record has been
// submitted when it carries an evidence version or a submission event names
// it; every submission route records one or the other, and only a
// submission route does. a record with neither (an editable draft, or a
// draft a review decision or a withdrawal moved on without a submission,
// before stage 1 or after) meets every check, whatever its status. a
// decision or a withdrawal never changes the reading. the submission routes,
// a review decision, a reviewer's save, a spreadsheet re-import and a
// restoration read it
export async function isFirstSubmission(ctx: MutationCtx, draft: Doc<"evidence_drafts">): Promise<boolean> {
  if (draft.evidence_version_hash !== undefined) return false;
  const versions = await ctx.db
    .query("evidence_versions")
    .withIndex("by_draft_version", (q) => q.eq("evidence_draft_id", draft.evidence_draft_id))
    .take(1);
  if (versions.length > 0) return false;
  for (const eventType of SUBMISSION_EVENTS) {
    const events = await ctx.db
      .query("task_events")
      .withIndex("by_draft_event", (q) => q.eq("evidence_draft_id", draft.evidence_draft_id).eq("event_type", eventType))
      .take(1);
    if (events.length > 0) return false;
  }
  return true;
}
