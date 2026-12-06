// the change record (change-record.v1): one kind of record for an import,
// a contributor's edit and a reviewer's decision. it proposes new or revised
// claims about one place and moves through five states by appended events.
// the shape is schemas/change-record.v1.schema.json; this module holds the
// rules a shape cannot state. see docs/development/change-record.md.
import { objectHash } from "./canonicalJson";

export const CHANGE_RECORD_CONTRACT = "change-record.v1" as const;

export const CHANGE_STATES = ["open", "accepted", "released", "declined", "withdrawn"] as const;
export type ChangeState = (typeof CHANGE_STATES)[number];

export const CHECK_IDS = ["C1", "C2", "C3", "C4", "C5", "C6", "C7", "C8", "C9"] as const;
export type CheckId = (typeof CHECK_IDS)[number];
export const CHECK_RESULTS = ["pass", "fail", "flag", "not_checked"] as const;
export type CheckResult = (typeof CHECK_RESULTS)[number];
// checks nobody overrides: a hit sends the change to lane 3
export const RESTRICTED_CHECKS: readonly CheckId[] = ["C8", "C9"];

export const AUTHOR_KINDS = ["import", "ra", "reviewer"] as const;
// returned: the lead marked the change wrong in a batch's sample; it goes back to its lane as open
export const EVENT_ACTIONS = ["opened", "revised", "accepted", "declined", "withdrawn", "released", "returned"] as const;
export type EventAction = (typeof EVENT_ACTIONS)[number];
export const LANES = [1, 2, 3] as const;
export type Lane = (typeof LANES)[number];

// the state each action leaves, and the states it may follow
const MOVES: Record<EventAction, { from: readonly (ChangeState | null)[]; to: ChangeState }> = {
  opened: { from: [null], to: "open" },
  revised: { from: ["open"], to: "open" },
  accepted: { from: ["open"], to: "accepted" },
  declined: { from: ["open", "accepted"], to: "declined" },
  withdrawn: { from: ["open"], to: "withdrawn" },
  released: { from: ["accepted"], to: "released" },
  returned: { from: ["open", "accepted"], to: "open" },
};

export type ProposalEntry = { facet: string; value: unknown; reason?: string; evidence_links?: string[] };
export type CheckEntry = { check: CheckId; result: CheckResult; ran_by: { kind: "rule" | "model" | "person"; name: string; version?: string; instruction_hash?: string }; at: string };
export type Override = { check: CheckId; reason: string; by: string; at: string };
export type ChangeEvent = {
  seq: number;
  action: EventAction;
  at: string;
  actor: string;
  actor_role: string;
  // the hash of the proposal this event concerns (opened, revised, accepted, released)
  proposal_hash?: string;
  // the place's version at the moment of decision (accepted, released)
  place_version?: string;
  batch?: { batch_id: string; size: number; lane: Lane };
  note?: string;
};
export type ChangeRecord = {
  contract: typeof CHANGE_RECORD_CONTRACT;
  change_number: number;
  content_hash: string;
  place: { site_id: string | null; base_version: string | null };
  author: { kind: (typeof AUTHOR_KINDS)[number]; contributor_id?: string; model?: { name: string; version: string; instruction_hash: string } };
  proposal: ProposalEntry[];
  source_claim?: { verbatim: unknown; source_record: { record_ref: string; release: string; licence: string; attribution: string } };
  checklist: CheckEntry[];
  overrides: Override[];
  supersedes?: number;
  links?: { task_id?: string; evidence_version_hashes?: string[]; change_event_ids?: string[]; agent_judgment_ids?: string[]; export_batch_id?: string };
  events: ChangeEvent[];
};

export type Refusal =
  | "events_not_appended"
  | "illegal_move"
  | "edited_in_place"
  | "checklist_incomplete"
  | "failed_check_not_overridden"
  | "restricted_check_overridden"
  | "override_without_reason"
  | "stale_base"
  | "restricted_lane_in_batch"
  | "missing_reason";

export function proposalHash(proposal: readonly ProposalEntry[]): string {
  return objectHash(proposal);
}

// the state a record's events leave it in
export function stateOf(events: readonly ChangeEvent[]): ChangeState | null {
  return events.length ? MOVES[events[events.length - 1]!.action].to : null;
}

// the lane: 3 for any hit on a restricted check, 2 for a plausible
// duplicate or any override, otherwise 1
export function laneFor(checklist: readonly CheckEntry[], overrides: readonly Override[]): Lane {
  if (checklist.some((c) => RESTRICTED_CHECKS.includes(c.check) && c.result !== "pass")) return 3;
  if (overrides.length > 0 || checklist.some((c) => c.check === "C4" && c.result === "flag")) return 2;
  return 1;
}

// what blocks a decision: a failed check with no recorded override, or any
// restricted check that has not passed
function blockingChecks(record: ChangeRecord): CheckId[] {
  const overridden = new Set(record.overrides.map((o) => o.check));
  return record.checklist
    .filter((c) => (c.result === "fail" && !overridden.has(c.check)) || (RESTRICTED_CHECKS.includes(c.check) && c.result === "fail"))
    .map((c) => c.check);
}

// every rule the record breaks. currentPlaceVersion, when given, is the
// place's version now: a decision about to be appended is checked against it
export function changeRecordRefusals(record: ChangeRecord, context: { currentPlaceVersion?: string | null } = {}): Refusal[] {
  const refusals = new Set<Refusal>();
  const ids = record.checklist.map((c) => c.check);
  if (CHECK_IDS.some((id) => ids.filter((x) => x === id).length !== 1) || ids.length !== CHECK_IDS.length) refusals.add("checklist_incomplete");
  if (record.proposal.some((p) => !p.reason?.trim() && !(p.evidence_links?.length))) refusals.add("missing_reason");
  for (const o of record.overrides) {
    if (RESTRICTED_CHECKS.includes(o.check)) refusals.add("restricted_check_overridden");
    if (!o.reason.trim()) refusals.add("override_without_reason");
  }
  // events: numbered 1..n in order, times never going back, each a legal move
  let state: ChangeState | null = null;
  let latestProposal: string | undefined;
  let acceptedProposal: string | undefined;
  record.events.forEach((event, i) => {
    if (event.seq !== i + 1 || (i > 0 && event.at < record.events[i - 1]!.at)) refusals.add("events_not_appended");
    if (!MOVES[event.action].from.includes(state)) refusals.add("illegal_move");
    if (event.action === "opened" || event.action === "revised") latestProposal = event.proposal_hash;
    if (event.action === "accepted" || event.action === "released") {
      if (event.proposal_hash !== latestProposal) refusals.add("edited_in_place");
      if (event.action === "accepted") acceptedProposal = event.proposal_hash;
      if (event.action === "released" && event.proposal_hash !== acceptedProposal) refusals.add("edited_in_place");
      if (event.place_version !== record.place.base_version) refusals.add("stale_base");
      if (blockingChecks(record).length) refusals.add("failed_check_not_overridden");
    }
    if (event.action === "released" && event.batch && event.batch.size > 1 && laneFor(record.checklist, record.overrides) === 3) {
      refusals.add("restricted_lane_in_batch");
    }
    state = MOVES[event.action].to;
  });
  // the record's proposal is the one its latest version names: nothing is edited in place
  if (latestProposal !== undefined && proposalHash(record.proposal) !== latestProposal) refusals.add("edited_in_place");
  if (context.currentPlaceVersion !== undefined && (state === "open" || state === "accepted") && context.currentPlaceVersion !== record.place.base_version) {
    refusals.add("stale_base");
  }
  return [...refusals];
}
