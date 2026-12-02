import type { Doc } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";

// deep-time stage 1: whether a write that makes an evidence record active is
// its first submission. an editable draft has never been submitted. a
// withdrawn row has been only when the ledger shows its latest withdrawal left
// an active status; a row withdrawn while still a draft meets every check. a
// withdrawal with no ledger entry predates the ledger and keeps the reading
// the routes made before stage 1. the submission routes and a review decision
// that promotes a record both read it
export async function isFirstSubmission(ctx: MutationCtx, draft: Doc<"evidence_drafts">): Promise<boolean> {
  if (draft.draft_status === "draft") return true;
  if (draft.draft_status !== "withdrawn") return false;
  const changes = await ctx.db
    .query("evidence_head_changes")
    .withIndex("by_draft_time", (q) => q.eq("evidence_draft_id", draft.evidence_draft_id))
    .order("desc")
    .take(200);
  const withdrawal = changes.find((row) => row.new_status === "withdrawn");
  if (withdrawal === undefined) return false;
  return withdrawal.previous_status !== "submitted" && withdrawal.previous_status !== "unresolved_note";
}
