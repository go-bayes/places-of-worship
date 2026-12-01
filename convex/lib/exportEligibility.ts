type WideExportDraft = {
  action?: string;
  source_type?: string;
  target_year_statuses?: unknown;
};

// decide whether an accepted evidence draft can form a pow event-candidate row
export function isWideEvidenceExportEligible(draft: WideExportDraft): boolean {
  const statuses = draft.target_year_statuses as Record<string, unknown> | undefined;
  return Object.values(statuses ?? {}).some((status) => status !== "not_assessed");
}

// the fields of a review decision and an acceptance that decide a task's
// current export authority
export type AuthorityDecisionFields = {
  review_decision_id: string;
  task_id: string;
  evidence_draft_id?: string;
  decision_status: string;
  created_at: number;
};
export type AuthorityAcceptanceFields = {
  acceptance_id: string;
  task_id: string;
  review_decision_id: string;
  outcome: string;
  created_at: number;
};

// newest first; equal times fall back to the id, so the choice never
// depends on the order rows were read in
function newestFirst<T extends { created_at: number }>(rows: readonly T[], id: (row: T) => string): T[] {
  return [...rows].sort((a, b) => b.created_at - a.created_at || (id(a) < id(b) ? 1 : id(a) > id(b) ? -1 : 0));
}

// the decision carrying one task's current export authority: the one its
// latest accepted acceptance names, or the newest accepted decision when the
// task has no accepted acceptance (pre-layer). authorityId is the id the
// acceptance names; authority is null when that decision is not among the
// accepted decisions given (the freeze recheck refuses that case)
export function exportAuthorityDecision<D extends AuthorityDecisionFields>(
  decisions: readonly D[],
  acceptances: readonly AuthorityAcceptanceFields[],
): { authorityId: string | undefined; authority: D | null; acceptedAcceptances: AuthorityAcceptanceFields[] } {
  const accepted = decisions.filter((decision) => decision.decision_status === "accepted_for_export");
  const acceptedAcceptances = newestFirst(
    acceptances.filter((row) => row.outcome === "accepted"),
    (row) => row.acceptance_id,
  );
  const authorityId = acceptedAcceptances[0]?.review_decision_id;
  const authority = authorityId !== undefined
    ? accepted.find((decision) => decision.review_decision_id === authorityId) ?? null
    : newestFirst(accepted, (decision) => decision.review_decision_id)[0] ?? null;
  return { authorityId, authority, acceptedAcceptances };
}

// x01 (definition 0.1.7, line 53: no forks): the one draft per task whose
// rows the wide csv writes, the draft of the task's current export
// authority. earlier accepted drafts stay in the history files only
export function authorityDraftIdsByTask(
  decisions: readonly AuthorityDecisionFields[],
  acceptances: readonly AuthorityAcceptanceFields[],
): Map<string, string> {
  const taskIds = [...new Set(decisions.map((decision) => decision.task_id))].sort();
  const out = new Map<string, string>();
  for (const taskId of taskIds) {
    const { authority } = exportAuthorityDecision(
      decisions.filter((decision) => decision.task_id === taskId),
      acceptances.filter((row) => row.task_id === taskId),
    );
    if (authority?.evidence_draft_id !== undefined) out.set(taskId, authority.evidence_draft_id);
  }
  return out;
}
