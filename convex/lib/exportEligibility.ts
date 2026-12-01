// every accepted place (definition 0.1.7, lines 31 and 215): every accepted place is in the
// wide product. the draft of a task's current export authority always forms
// a row; a year no evidence assessed is written not_assessed, never dropped.
// a draft with no generated row (a rapid nomination) is given one from the
// task and the draft (wideRowFromRecord)

type WideRowTask = {
  task_id: string;
  country_code: string;
  name: string;
  address?: string;
  locality?: string;
  geometry?: unknown;
  matched_osm_id?: string;
  osm_object_type?: string;
  matched_current_site_id?: string;
  candidate_site_id?: string;
  source_record_id?: string;
};
type WideRowDraft = {
  evidence_draft_id: string;
  source_type?: string;
  provider?: string;
  source_title?: string;
  source_url_or_file?: string;
  source_notes?: string;
  address_raw?: string;
  locality_raw?: string;
  denomination_or_tradition_raw?: string;
  existence_status?: string;
  worship_use_status?: string;
  privacy_flag?: string;
  licence_flag?: string;
};

function pointOf(geometry: unknown): { latitude: number; longitude: number } | undefined {
  const point = geometry as { type?: unknown; coordinates?: unknown } | null | undefined;
  if (point?.type !== "Point" || !Array.isArray(point.coordinates)) return undefined;
  const [longitude, latitude] = point.coordinates;
  if (typeof latitude !== "number" || typeof longitude !== "number") return undefined;
  return { latitude, longitude };
}

// the leading and trailing columns of a wide row for a draft that carries no
// generated row: what the task and the draft record, nothing inferred. the
// target-year columns are filled by the exporter's overlay
export function wideRowFromRecord(task: WideRowTask | undefined, draft: WideRowDraft): Record<string, unknown> {
  const point = pointOf(task?.geometry);
  const row: Record<string, unknown> = {
    evidence_row_id: draft.evidence_draft_id,
    country_code: task?.country_code,
    source_type: draft.source_type,
    provider: draft.provider,
    source_title: draft.source_title,
    source_url_or_file: draft.source_url_or_file,
    source_record_id: task?.source_record_id,
    source_notes: draft.source_notes,
    name_raw: task?.name,
    denomination_or_tradition_raw: draft.denomination_or_tradition_raw,
    address_raw: draft.address_raw ?? task?.address,
    locality_raw: draft.locality_raw ?? task?.locality,
    latitude: point?.latitude,
    longitude: point?.longitude,
    matched_osm_id: task?.matched_osm_id,
    osm_object_type: task?.osm_object_type,
    matched_current_site_id: task?.matched_current_site_id,
    candidate_site_id: task?.candidate_site_id,
    existence_status: draft.existence_status,
    worship_use_status: draft.worship_use_status,
    privacy_flag: draft.privacy_flag,
    licence_flag: draft.licence_flag,
  };
  return Object.fromEntries(Object.entries(row).filter(([, value]) => value !== undefined));
}

// the status written for each target year: the draft's own status, or
// not_assessed when it has none for the year
export function wideTargetYearStatuses(
  statuses: Readonly<Record<string, unknown>> | undefined,
  targetYears: readonly number[],
): Record<string, string> {
  return Object.fromEntries(targetYears.map((year) => {
    const status = statuses?.[String(year)];
    return [String(year), typeof status === "string" && status !== "" ? status : "not_assessed"];
  }));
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

// no forks (definition 0.1.7, line 53): the one draft per task whose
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
