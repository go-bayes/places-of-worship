// review_v2 (definition 0.1.7): the parts of a review decision that are not
// identity. a criteria assessment (each of the definition's three criteria
// met, not met or uncertain, with a reason when not met), the kind of a
// rejection, the ruling register ids a decision cites, and the version 2
// decision hash that covers them with the identity findings and place links.
import { CRITERION_REASONS } from "../model.ts";
import { canonicalJson } from "./sha256.ts";
import { MEDIUM_TEXT_MAX } from "./limits.ts";
import { DEFINITION_STAMP, RULINGS } from "./rulingRegister.generated.ts";
import type { DefinitionStamp, RulingEntry } from "./rulingRegister.generated.ts";
import { sortedFindings } from "./identityFindings.ts";
import { DECISION_DEFAULTS, v1WritesRefused } from "./definitionRules.ts";
import type { CriteriaAssessment, IdentityFinding, PlaceLinkInput, PlaceLinkType, RejectionKind } from "./portalContracts.ts";

export const MAX_RULINGS_CITED = 20;

// a community whose grouping the contributor could not settle: one place or
// two is a reviewer's decision, which acceptance waits for (definition
// 0.1.7: in one precinct, spaces used by communities under separate bodies
// are separate places)
export const UNCERTAIN_GROUPING_REFUSAL = "The contributor could not say whether one body organises this community's worship with the others here, so this may be two places. Before accepting, confirm with the contributor that one body (or one shared room) holds them together, or request changes so that the community is entered as its own place and linked as sharing a precinct.";

// refuses acceptance while a link that an active period names has grouping
// basis uncertain
// decision D14's cut-over for review decisions: from the date in
// DECISION_DEFAULTS.refuse_v1_writes_from a review_v1 acceptance is
// refused (a rejection or a request for more evidence still records)
export function assertV1AcceptanceAllowed(
  isV2: boolean,
  decisionStatus: string,
  now: number,
  from: string | null = DECISION_DEFAULTS.refuse_v1_writes_from,
): void {
  if (!isV2 && decisionStatus === "accepted_for_export" && v1WritesRefused(now, from)) {
    throw new Error("This portal version records review decisions in the old format, which no longer accepts a place for export. Reload the portal and decide again.");
  }
}

export function assertGroupingSettled(
  links: readonly { link_id: string; grouping_basis?: string }[],
  activeLinkIds: ReadonlySet<string>,
): void {
  if (links.some((link) => activeLinkIds.has(link.link_id) && link.grouping_basis === "uncertain")) {
    throw new Error(UNCERTAIN_GROUPING_REFUSAL);
  }
}
export const MIN_REASON_NOTE = 8;

export type CriterionKey = "c1" | "c2" | "c3";
export const CRITERION_KEYS: readonly CriterionKey[] = Object.freeze(["c1", "c2", "c3"] as CriterionKey[]);

// the reasons each criterion takes when it is not met (CRITERION_REASONS in
// convex/model.ts); other needs a note
export const CRITERION_REASON_OPTIONS: Readonly<Record<CriterionKey, readonly string[]>> = CRITERION_REASONS;

export const CRITERION_REASON_TEXT: Readonly<Record<string, string>> = Object.freeze({
  not_locatable: "cannot be located",
  held_once_only: "held once only",
  not_worship_addressee: "not addressed to beings beyond ordinary human agency",
  burial_and_commemoration_only: "burial and commemoration only",
  single_household: "one household only",
  no_named_community: "no named community",
  worship_for_one_person: "worship for one person",
  other: "other",
});

export const REJECTION_KIND_TEXT: Readonly<Record<RejectionKind, string>> = Object.freeze({
  criteria_not_met: "Does not meet the project's criteria",
  civic_observance: "Civic observance",
  component_of_other_place: "Part of another place of worship",
  data_problem: "Data problem (wrong site, unsupported claim)",
  system_test: "System test",
});

// shown with every criteria rejection, in the review pane, the ra
// view and the export
export const CRITERIA_REJECTION_CAVEAT = "This records that the evidence does not meet the project's criteria. It does not judge whether the site is sacred, or a place of worship to its community.";

// the coding-rule line under the identity decision (definition, ruling
// 2026-12-01)
export const IDENTITY_CODING_RULE_NOTE = "This is a coding rule; it does not rule on any community's claim to the place.";

function trimmed(value: string | undefined): string {
  return (value ?? "").trim();
}

// checks the shape of a criteria assessment: a reason belongs to its
// criterion and accompanies only a finding of not met; not met needs a
// reason; other needs a note
export function assertCriteriaAssessment(assessment: CriteriaAssessment): void {
  for (const key of CRITERION_KEYS) {
    const entry = assessment[key];
    const label = `Criterion ${key.slice(1)}`;
    if (entry.reason !== undefined && !CRITERION_REASON_OPTIONS[key].includes(entry.reason)) {
      throw new Error(`${label}: "${CRITERION_REASON_TEXT[entry.reason] ?? entry.reason}" is not a reason for this criterion.`);
    }
    if (entry.finding === "not_met" && entry.reason === undefined) {
      throw new Error(`${label} is not met: choose the reason.`);
    }
    if (entry.finding !== "not_met" && entry.reason !== undefined) {
      throw new Error(`${label}: a reason applies only when the criterion is not met.`);
    }
    if (entry.reason === "other" && trimmed(entry.reason_note).length < MIN_REASON_NOTE) {
      throw new Error(`${label}: describe the other reason (at least ${MIN_REASON_NOTE} characters).`);
    }
    if ((entry.reason_note ?? "").length > MEDIUM_TEXT_MAX) {
      throw new Error(`${label}: the note must be ${MEDIUM_TEXT_MAX} characters or fewer.`);
    }
  }
}

export function criteriaNotMet(assessment: CriteriaAssessment | undefined): CriterionKey[] {
  if (assessment === undefined) return [];
  return CRITERION_KEYS.filter((key) => assessment[key].finding === "not_met");
}

// acceptance needs every criterion met or uncertain; uncertain criteria are
// exported, so a study can filter on them
export function assertAcceptanceCriteria(assessment: CriteriaAssessment | undefined): void {
  if (assessment === undefined) {
    throw new Error("Assess criteria 1 to 3 (met, not met or uncertain) before accepting.");
  }
  const failed = criteriaNotMet(assessment);
  if (failed.length > 0) {
    throw new Error(`A place that does not meet criterion ${failed.map((key) => key.slice(1)).join(" and ")} cannot be accepted. Reject it as not meeting the project's criteria, or revise the assessment.`);
  }
}

// a rejection names its kind; a criteria rejection rests on a criterion not
// met; a place that is part of another names that place with a
// component_of link. a kind on any other decision is refused
export function assertRejection(args: {
  decisionStatus: string;
  rejectionKind: RejectionKind | undefined;
  criteria: CriteriaAssessment | undefined;
  placeLinks: readonly PlaceLinkInput[];
}): void {
  if (args.decisionStatus !== "rejected") {
    if (args.rejectionKind !== undefined) throw new Error("A rejection kind applies only to a rejected decision.");
    return;
  }
  if (args.rejectionKind === undefined) {
    throw new Error("Choose why the record is rejected: does not meet the project's criteria, civic observance, part of another place of worship, data problem, or system test.");
  }
  if (args.rejectionKind === "criteria_not_met" && criteriaNotMet(args.criteria).length === 0) {
    throw new Error("A rejection on the criteria needs at least one criterion marked not met, with its reason.");
  }
  if (args.rejectionKind === "component_of_other_place" && !args.placeLinks.some((link) => link.link_type === "component_of")) {
    throw new Error("Name the place this one is part of, with a \"part of\" link.");
  }
}

// the pill for a criteria rejection, such as "Does not meet the project's
// criteria (criterion 2: held once only)"
export function rejectionPillText(kind: RejectionKind | undefined, criteria: CriteriaAssessment | undefined): string {
  if (kind === undefined) return "Rejected";
  if (kind !== "criteria_not_met") return REJECTION_KIND_TEXT[kind];
  const parts = criteriaNotMet(criteria).map((key) => {
    const reason = (criteria as CriteriaAssessment)[key].reason;
    return `criterion ${key.slice(1)}${reason ? `: ${CRITERION_REASON_TEXT[reason] ?? reason}` : ""}`;
  });
  return parts.length === 0 ? REJECTION_KIND_TEXT.criteria_not_met : `${REJECTION_KIND_TEXT.criteria_not_met} (${parts.join("; ")})`;
}

// cited rulings must be in the register; proposed ids are kept, and the
// portal shows them as proposed. returns the ids sorted, as stored and
// hashed
export function assertRulingsCited(ids: readonly string[] | undefined, register: readonly RulingEntry[] = RULINGS): string[] | undefined {
  if (ids === undefined || ids.length === 0) return undefined;
  if (ids.length > MAX_RULINGS_CITED) throw new Error(`A decision cites at most ${MAX_RULINGS_CITED} rulings.`);
  const known = new Set(register.map((entry) => entry.ruling_id));
  const cleaned = ids.map((id) => id.trim());
  const unknown = cleaned.filter((id) => !known.has(id));
  if (unknown.length > 0) throw new Error(`Unknown ruling ${unknown.map((id) => `"${id}"`).join(", ")}: cite an id from the ruling register.`);
  if (new Set(cleaned).size !== cleaned.length) throw new Error("Cite each ruling once.");
  return [...cleaned].sort();
}

export function proposedRulingsCited(ids: readonly string[] | undefined, register: readonly RulingEntry[] = RULINGS): string[] {
  const proposed = new Set(register.filter((entry) => entry.status === "proposed").map((entry) => entry.ruling_id));
  return (ids ?? []).filter((id) => proposed.has(id));
}

export function currentDefinitionStamp(): DefinitionStamp {
  return {
    definition_version: DEFINITION_STAMP.definition_version,
    definition_revision: DEFINITION_STAMP.definition_revision,
    definition_sha256: DEFINITION_STAMP.definition_sha256,
  };
}

// the place link as it is stored and hashed: the resolved reference of the
// other place, and the optional dates and note
export type HashedPlaceLink = {
  link_type: PlaceLinkType;
  to_ref: string;
  start?: PlaceLinkInput["start"];
  end?: PlaceLinkInput["end"];
  note?: string;
};

export function sortedPlaceLinks(links: readonly HashedPlaceLink[]): HashedPlaceLink[] {
  return [...links]
    .map((link) => ({ link, key: canonicalJson(link) }))
    .sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0))
    .map((entry) => entry.link);
}

// the version 2 decision hash (docs/development/content-addressed-review.md):
// the version 1 fields, plus the findings (sorted by passage_key, then
// account_source), the place links (sorted by their canonical json), the
// criteria assessment, the rejection kind, the cited rulings (sorted), the
// contract version and the definition's sha256. absent keys are dropped by
// canonicalJson, so a v2 decision without a snapshot hashes the same
// envelope without review_snapshot_hash
export const REVIEW_DECISION_V2_SCHEMA = "review-decision.v2";

export function decisionHashV2Envelope(args: {
  v1Fields: Record<string, unknown>;
  identityFindings: readonly IdentityFinding[] | undefined;
  placeLinks: readonly HashedPlaceLink[];
  criteriaAssessment: CriteriaAssessment | undefined;
  rejectionKind: RejectionKind | undefined;
  rulingsCited: readonly string[] | undefined;
  definitionSha256: string;
  reviewSnapshotHash: string | undefined;
  // the place ids the decision's links resolve to (stored as
  // linked_site_ids), a duplicate's target among them; bound so a different
  // target gives a different hash
  linkedSiteIds?: readonly string[] | undefined;
}): Record<string, unknown> {
  return {
    schema_version: REVIEW_DECISION_V2_SCHEMA,
    decision: {
      ...args.v1Fields,
      review_contract_version: "review_v2",
      identity_findings: args.identityFindings === undefined ? undefined : sortedFindings(args.identityFindings),
      place_links: sortedPlaceLinks(args.placeLinks),
      linked_site_ids: args.linkedSiteIds === undefined || args.linkedSiteIds.length === 0 ? undefined : [...new Set(args.linkedSiteIds)].sort(),
      criteria_assessment: args.criteriaAssessment,
      rejection_kind: args.rejectionKind,
      rulings_cited: args.rulingsCited === undefined ? undefined : [...args.rulingsCited].sort(),
      definition_sha256: args.definitionSha256,
    },
    review_snapshot_hash: args.reviewSnapshotHash,
  };
}
