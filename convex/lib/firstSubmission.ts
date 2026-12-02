import type { Doc } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";

// the evidence versions a submission route writes: the ordinary, guided,
// unresolved-note, spreadsheet, occupancy-import, rapid and agent routes.
// a reviewer's edit, a period set, a derivation decision, a supersession or
// a migration copy versions a record without submitting it, and does not count
export const SUBMISSION_VERSION_KINDS: ReadonlySet<string> = new Set([
  "submitted",
  "guided_submission",
  "unresolved_note",
  "spreadsheet_import",
  "occupancy_import",
  "rapid_current_observation",
  "agent_intake",
]);
// the task events a submission route writes for an evidence record. an
// import that leaves an editable draft writes another event and does not count
const SUBMISSION_EVENTS = ["submitted_for_review", "submitted_unresolved_note"] as const;
// the receipt prefixes of the submission routes (ordinary, guided, rapid);
// a period set's receipt does not count
const SUBMISSION_RECEIPT_PREFIXES = ["submit:", "guided:", "rapid:"] as const;
const MAX_RECEIPTS_READ = 200;

// deep-time stage 1: whether making an evidence record active, or giving it
// an evidence version, is its first submission. a record has been submitted
// when a submission route versioned it, receipted it or wrote a submission
// event naming it; every submission route records at least one of these, and
// only a submission route does. any other record (an editable draft, or a draft a review decision or
// a withdrawal moved on without a submission, before stage 1 or after) meets
// every check, whatever its status. no decision, withdrawal, edit or other
// version changes the reading. the submission routes, a review decision, a
// reviewer's save, a spreadsheet re-import, a restoration and a period set
// read it
export async function isFirstSubmission(ctx: MutationCtx, draft: Doc<"evidence_drafts">): Promise<boolean> {
  for (const kind of SUBMISSION_VERSION_KINDS) {
    const versions = await ctx.db
      .query("evidence_versions")
      .withIndex("by_draft_kind", (q) => q.eq("evidence_draft_id", draft.evidence_draft_id).eq("version_kind", kind as Doc<"evidence_versions">["version_kind"]))
      .take(1);
    if (versions.length > 0) return false;
  }
  const receipts = await ctx.db
    .query("evidence_submission_receipts")
    .withIndex("by_draft", (q) => q.eq("evidence_draft_id", draft.evidence_draft_id))
    .take(MAX_RECEIPTS_READ);
  if (receipts.some((receipt) => SUBMISSION_RECEIPT_PREFIXES.some((prefix) => receipt.submission_key.startsWith(prefix)))) return false;
  for (const eventType of SUBMISSION_EVENTS) {
    const events = await ctx.db
      .query("task_events")
      .withIndex("by_draft_event", (q) => q.eq("evidence_draft_id", draft.evidence_draft_id).eq("event_type", eventType))
      .take(1);
    if (events.length > 0) return false;
  }
  return true;
}
