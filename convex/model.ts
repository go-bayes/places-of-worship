import { v } from "convex/values";

export const projectRole = v.union(
  v.literal("ra"),
  v.literal("reviewer"),
  v.literal("curator"),
  v.literal("admin"),
  v.literal("service"),
  // principal investigator (jb, jw): the only role that accepts a reviewed
  // case into the backend (jb ruling 2026-09-04)
  v.literal("pi"),
);

export const userStatus = v.union(
  v.literal("active"),
  v.literal("disabled"),
  v.literal("pending"),
);

// keep in step with the taskStatus validator below; used for per-status
// indexed loops
export const taskStatusValues = [
  "open",
  "in_progress",
  "draft_saved",
  "skipped",
  "provisionally_closed",
  "needs_review",
  "unresolved_note",
  "changes_requested",
  "reviewed",
  "pi_accepted",
  "exported",
  "reopened",
] as const;

export const taskStatus = v.union(
  v.literal("open"),
  v.literal("in_progress"),
  v.literal("draft_saved"),
  v.literal("skipped"),
  v.literal("provisionally_closed"),
  v.literal("needs_review"),
  v.literal("unresolved_note"),
  v.literal("changes_requested"),
  // a reviewer accepted; awaiting a principal investigator
  v.literal("reviewed"),
  // a principal investigator accepted: the only status the export takes
  v.literal("pi_accepted"),
  v.literal("exported"),
  v.literal("reopened"),
);

export const taskPriority = v.union(
  v.literal("high"),
  v.literal("medium"),
  v.literal("low"),
);

export const taskType = v.union(
  v.literal("verify_existing_site"),
  v.literal("missing_from_project_map"),
  v.literal("possible_duplicate"),
  v.literal("target_year_status"),
  v.literal("lifecycle_date_needed"),
  v.literal("denomination_or_shared_use"),
  v.literal("geometry_check"),
  v.literal("osm_identity_link"),
  v.literal("other"),
);

export const taskBatchSourceKind = v.union(
  v.literal("static_map_import"),
  v.literal("osm_refresh"),
  v.literal("spreadsheet_submission"),
  v.literal("ra_nomination"),
  v.literal("manual_curator"),
  v.literal("system_check"),
);

export const taskBatchStatus = v.union(
  v.literal("draft"),
  v.literal("active"),
  v.literal("frozen"),
  v.literal("exported"),
  v.literal("archived"),
);

export const taskEventType = v.union(
  v.literal("imported"),
  v.literal("opened"),
  v.literal("claimed"),
  v.literal("unclaimed"),
  v.literal("draft_saved"),
  v.literal("row_copied"),
  v.literal("skipped"),
  v.literal("submitted_for_review"),
  v.literal("submitted_unresolved_note"),
  v.literal("provisionally_closed"),
  v.literal("review_started"),
  v.literal("review_decided"),
  v.literal("changes_requested"),
  v.literal("reopened"),
  v.literal("exported"),
  v.literal("note_added"),
  v.literal("draft_withdrawn"),
  v.literal("review_claimed"),
  v.literal("review_released"),
  v.literal("opinion_requested"),
  v.literal("comment_requested"),
  v.literal("comment_provided"),
  v.literal("pi_accepted"),
  v.literal("pi_returned"),
  // a retired (superseded or withdrawn) draft returned to active review
  v.literal("draft_restored"),
  // a reopen from a decided status undone before anything was written to
  // the task: it returns to the status it held (jb 2026-10-15)
  v.literal("reopen_reverted"),
);

// evidence-version.v1: how an immutable evidence version came to exist.
// submission kinds record the contributor's act; the reviewer kinds record
// a review-side write onto submitted content, attributed to the reviewer
// and linked to the contributor's version as its parent
export const evidenceVersionKindValues = [
  "submitted",
  "unresolved_note",
  "guided_submission",
  "rapid_current_observation",
  "spreadsheet_import",
  "occupancy_import",
  "agent_intake",
  "occupancy_set_recorded",
  "superseded_by_later_set",
  "reviewer_edit",
  "reviewer_derivation_decision",
  "migration_copy",
] as const;
export const evidenceVersionKind = v.union(
  ...evidenceVersionKindValues.map((kind) => v.literal(kind)),
);

// evidence_head_changes: the append-only ledger of changes to a draft row's
// current version or activity status. a version_recorded row tracks the
// same moment as an evidence_versions insert; superseded, withdrawn, and
// restored rows track draft_status transitions that carry no new version
export const evidenceHeadChangeKind = v.union(
  v.literal("version_recorded"),
  v.literal("superseded"),
  v.literal("withdrawn"),
  v.literal("restored"),
);

// what a revision clone means for the evidence graph: a correction of the
// earlier claim (child version in the same family) or a new dated
// observation that follows it (a new family that references the earlier one)
export const revisionIntent = v.union(
  v.literal("correction"),
  v.literal("new_observation"),
);

// the pi acceptance layer's two outcomes (r-p5: returned goes back to
// the reviewers as needs_review)
export const acceptanceOutcome = v.union(
  v.literal("accepted"),
  v.literal("returned"),
);

export const evidenceDraftStatus = v.union(
  v.literal("draft"),
  v.literal("submitted"),
  v.literal("unresolved_note"),
  v.literal("superseded"),
  v.literal("withdrawn"),
  v.literal("accepted_for_export"),
  v.literal("rejected"),
);

export const privacyFlag = v.union(
  v.literal("clear"),
  v.literal("needs_review"),
  v.literal("restricted"),
);

export const licenceFlag = v.union(
  v.literal("clear"),
  v.literal("needs_review"),
  v.literal("restricted"),
);

// definition 0.1.7: present and absent stay the stored values and read as
// "in use" and "not in use" (schemas/README.md). unknown means no source
// covers the year; uncertain means the evidence leaves open whether
// qualifying worship took place
export const targetYearStatus = v.union(
  v.literal("present"),
  v.literal("absent"),
  v.literal("uncertain"),
  v.literal("not_assessed"),
  v.literal("unknown"),
);

export const reviewDecisionStatus = v.union(
  v.literal("accepted_for_export"),
  v.literal("rejected"),
  v.literal("needs_more_evidence"),
  v.literal("duplicate_task"),
  v.literal("deferred"),
);

// distinguishes real-world gain/loss of a place of worship from correction
// of the map record; drives the annual census change accounting
export const changeClass = v.union(
  v.literal("genuine_change"),
  v.literal("map_correction"),
  v.literal("uncertain"),
);

export const denominationLabelBasis = v.union(
  v.literal("named_documentary_source"),
  v.literal("displayed_sign_or_notice"),
  v.literal("current_self_description"),
  v.literal("local_investigator_account"),
  v.literal("unknown"),
);

// describe the claim's relation to the project record separately from who supplied the label
export const denominationRelation = v.union(
  v.literal("label_only"),
  v.literal("record_correction"),
  v.literal("historical_change"),
  v.literal("shared_or_concurrent_use"),
  v.literal("uncertain"),
);

export const currentObservationStatus = v.union(
  v.literal("currently_used_for_worship"),
  v.literal("place_exists_worship_uncertain"),
  v.literal("place_exists_not_used_for_worship"),
  v.literal("place_no_longer_exists"),
  v.literal("could_not_determine"),
);

export const currentObservationBasis = v.union(
  v.literal("direct_field_observation"),
  v.literal("local_investigator_account"),
  v.literal("named_public_source"),
  v.literal("other"),
);

export const locationAssertionContractVersion = v.literal("location_assertion_v1");

export const locationAssertionMode = v.union(
  v.literal("building_identified"),
  v.literal("approximate_area"),
);

export const locationAssertionBasis = v.union(
  v.literal("map_placement"),
  v.literal("address_or_locality"),
  v.literal("named_source_description"),
  v.literal("local_investigator_account"),
  v.literal("other"),
);

export const locationAssertionConfidence = v.union(
  v.literal("high"),
  v.literal("moderate"),
  v.literal("low"),
  v.literal("uncertain"),
);

export const locationAssertionInput = v.object({
  contract_version: locationAssertionContractVersion,
  mode: locationAssertionMode,
  basis: locationAssertionBasis,
  latitude: v.number(),
  longitude: v.number(),
  uncertainty_radius_m: v.optional(v.number()),
  source_wording: v.optional(v.string()),
  confidence: locationAssertionConfidence,
  contributor_confirmed: v.literal(true),
});

export const historicalClaimContractVersion = v.literal("historical_claim_v1");

export const historicalClaimStatus = v.union(
  v.literal("submitted"),
  v.literal("superseded"),
  v.literal("withdrawn"),
);

export const historicalClaimKind = v.union(
  v.literal("structure"),
  v.literal("worship_function"),
  v.literal("denomination_or_affiliation"),
  v.literal("leadership"),
  v.literal("shared_use"),
  v.literal("other"),
  // definition 0.1.7: dated attributes that never feed the yearly
  // derivation. value_code is checked per kind in
  // convex/lib/historicalClaims.ts; classification_legal also names its
  // issuing authority
  v.literal("legal_standing"),
  v.literal("site_state"),
  v.literal("other_use"),
  v.literal("classification_local"),
  v.literal("classification_legal"),
  v.literal("polity"),
);

export const historicalClaimTiming = v.union(
  v.literal("event"),
  v.literal("state"),
);

export const historicalClaimConfidence = v.union(
  v.literal("high"),
  v.literal("moderate"),
  v.literal("low"),
  v.literal("uncertain"),
);

export const historicalClaimSourceBasis = v.union(
  v.literal("inscription_or_document_observed"),
  v.literal("local_investigator_account"),
  v.literal("named_public_source"),
  v.literal("other"),
  // definition 0.1.7: a community's own account of its history, recorded as
  // its own description
  v.literal("community_own_account"),
);

export const historicalClaimReferenceDateBasis = v.union(
  v.literal("parent_evidence_date"),
  v.literal("claim_recorded_date"),
);

// occupancy_v1 (docs/development/occupancy-build-brief-2026-09-02.md):
// a period with uncertainty at one location with uncertainty.
// occupancy_v2 (definition 0.1.7) adds the three claims of a period (did
// worship take place, was it established, how often), the card kind,
// coverage, the source kind and the community-use link the period belongs
// to. a v1 segment is read exactly as before; a v2 segment carries the v2
// fields, which convex/lib/occupancies.ts checks
export const occupancyContractVersion = v.union(v.literal("occupancy_v1"), v.literal("occupancy_v2"));
export const occupancyStartMode = v.union(
  v.literal("known"), v.literal("between"), v.literal("by"), v.literal("unknown"),
);
export const occupancyEndMode = v.union(
  v.literal("still_active"), v.literal("known"), v.literal("between"), v.literal("after"), v.literal("unknown"),
);
// arrival_stated and departure_stated (definition 0.1.7): this community
// arrived or left; neither says anything about other worship at the place
export const occupancyStartBasis = v.union(
  v.literal("founding_stated"), v.literal("reopening_stated"), v.literal("organisation_founded"),
  v.literal("building_dedication"), v.literal("first_seen_only"), v.literal("unknown"),
  v.literal("arrival_stated"),
);
export const occupancyEndBasis = v.union(
  v.literal("closure_stated"), v.literal("last_seen_only"), v.literal("unknown"),
  v.literal("departure_stated"),
);
// pr-f (ruling r-f2): a desacralisation is a datable ecclesiastical act,
// distinct from a change of use
// definition 0.1.6: relocated is a move to a distinct property (a new place,
// linked by successor_site_id); moved_within_site keeps the same place
export const occupancyEndReason = v.union(
  v.literal("closed"), v.literal("relocated"), v.literal("demolished"), v.literal("use_changed"),
  v.literal("desacralised"), v.literal("unknown"), v.literal("moved_within_site"),
);
// pr-f: how often the place was used for worship during a period; the
// census derivation counts regular, monthly, and several_times_a_year as
// in use and the rest as uncertain (ruling r-f1)
// definition 0.1.7 adds on_occasion_of_need and not_stated. uncertain stays
// readable on stored rows and v1 writes, and is refused on v2 segments
export const occupancyUseFrequency = v.union(
  v.literal("regular"), v.literal("monthly"), v.literal("several_times_a_year"),
  v.literal("annual"), v.literal("occasional"), v.literal("uncertain"),
  v.literal("on_occasion_of_need"), v.literal("not_stated"),
);
export const occupancyDatePrecision = v.union(
  v.literal("day"), v.literal("month"), v.literal("year"), v.literal("bounded"), v.literal("unknown"),
);
export const occupancyLocationRelation = v.union(
  v.literal("same_as_task_point"), v.literal("distinct"),
);
// stage 1 of the deep-time dates (ruling 7, option c): a date below the
// country's floor, or a documentary source's date below 1000, is accepted
// when the record lists it as written with who confirmed it. a record
// without a confirmed date carries no list (convex/lib/partialDates.ts)
export const dateConfirmer = v.union(v.literal("contributor"), v.literal("curator"), v.literal("agent"));
export const confirmedDates = v.array(v.object({
  date: v.string(),
  confirmed_by: dateConfirmer,
}));
// occupancy_v2 period fields (definition 0.1.7, measurement over time).
// a period card covers a span; an attestation is one dated record
export const occupancyCardKind = v.union(v.literal("period"), v.literal("attestation"));
// did the source show worship taking place there
export const occupancyOccurrence = v.union(
  v.literal("took_place"), v.literal("did_not_take_place"), v.literal("not_stated"),
);
// what shows the worship was established practice; an empty list means
// the source shows worship took place without showing it established
export const establishedBasis = v.union(
  v.literal("named_as_functioning"), v.literal("officiant_named"),
  v.literal("endowment_recorded"), v.literal("repeated_worship_recorded"),
);
// whether worship covers every year of a multi-year period, or falls
// somewhere within it (the decade rule)
export const occupancyCoverage = v.union(v.literal("throughout"), v.literal("somewhere_within"));
// the kind of source behind a period: an osm record alone keeps confidence
// low; street imagery alone shows the building, not worship
export const occupancySourceKind = v.union(
  v.literal("osm_record"), v.literal("street_imagery"), v.literal("other"),
);
// a community-use link id, minted by the client: "link:" and 16 base32
// characters
export const LINK_ID_PATTERN = /^link:[a-z2-7]{16}$/;
export const occupancySegmentInput = v.object({
  contract_version: occupancyContractVersion,
  segment_index: v.number(),
  start_mode: occupancyStartMode,
  start_date: v.optional(v.string()),
  start_not_earlier_than: v.optional(v.string()),
  start_not_later_than: v.optional(v.string()),
  start_basis: occupancyStartBasis,
  end_mode: occupancyEndMode,
  end_date: v.optional(v.string()),
  end_not_earlier_than: v.optional(v.string()),
  end_not_later_than: v.optional(v.string()),
  end_basis: occupancyEndBasis,
  end_reason: v.optional(occupancyEndReason),
  still_active_asof: v.optional(v.string()),
  successor_site_id: v.optional(v.string()),
  use_frequency: v.optional(occupancyUseFrequency),
  location_relation: occupancyLocationRelation,
  location: v.optional(locationAssertionInput),
  confidence: historicalClaimConfidence,
  confidence_basis: v.string(),
  source_basis: historicalClaimSourceBasis,
  source_title: v.string(),
  source_reference: v.optional(v.string()),
  source_account: v.string(),
  uncertainty_note: v.optional(v.string()),
  privacy_flag: privacyFlag,
  // occupancy_v2 fields; absent on v1 segments. coverage is required on v2
  // when a period spans more than one calendar year
  link_id: v.optional(v.string()),
  card_kind: v.optional(occupancyCardKind),
  occurrence: v.optional(occupancyOccurrence),
  established_basis: v.optional(v.array(establishedBasis)),
  coverage: v.optional(occupancyCoverage),
  source_kind: v.optional(occupancySourceKind),
  second_source_reference: v.optional(v.string()),
  confirmed_dates: v.optional(confirmedDates),
});

// community-use links (definition 0.1.7): each community's worship at a
// place is a link, and its periods carry its link_id. every attribute is
// optional text or an enum; naming or matching a community never resets a
// confirmation, so none of these enters the derivation's inputs hash
export const communityRole = v.union(
  v.literal("conducts"), v.literal("takes_part"), v.literal("on_whose_behalf"),
);
export const participationMode = v.union(
  v.literal("assemble"), v.literal("separately"), v.literal("both"), v.literal("not_stated"),
);
// why worship by people who come separately is still worship by or for a
// community; required when the mode is separately
export const asyncBasis = v.union(
  v.literal("consecrated"), v.literal("staffed"),
  v.literal("custodian_or_religious_body"), v.literal("named_shrine_or_pilgrimage"),
);
// why two links belong to one place: one body organises the worship, or
// they share one room. convex/lib/occupancies.ts requires it once a record
// has two or more links
export const groupingBasis = v.union(
  v.literal("same_body"), v.literal("same_room"), v.literal("uncertain"),
);
export const MAX_LINK_LABEL = 200;
export const occupancyLinkInput = v.object({
  link_id: v.string(),
  community_label: v.optional(v.string()),
  community_role: v.optional(communityRole),
  participation_mode: v.optional(participationMode),
  async_basis: v.optional(asyncBasis),
  space_label: v.optional(v.string()),
  organising_body_label: v.optional(v.string()),
  worship_form_label: v.optional(v.string()),
  tradition_label: v.optional(v.string()),
  grouping_basis: v.optional(groupingBasis),
  grouping_note: v.optional(v.string()),
});
// how a link's status for a year reads (definition 0.1.7, line 33): a link
// that is not in use does not make the place not in use
export const linkYearStatus = v.union(
  v.literal("in_use"), v.literal("not_in_use"), v.literal("uncertain"), v.literal("unknown"),
);

// pr-f function_chain_v1 (docs/development/function-chain-brief-2026-09-02.md,
// rulings r-f1 to r-f4): what the place was and how that changed. one
// label at the start, then ordered changes; a state ends when the next
// begins, so the ra never types an end date for a state
export const functionChainContractVersion = v.literal("function_chain_v1");
export const functionChainChange = v.union(
  v.literal("denomination_changed"), v.literal("shared_use_began"), v.literal("shared_use_ended"),
  v.literal("building_rebuilt"), v.literal("use_became_intermittent"), v.literal("desacralised"),
  v.literal("worship_resumed"), v.literal("other"),
);
export const functionChainDateInput = v.object({
  mode: v.union(v.literal("known"), v.literal("between"), v.literal("by")),
  date: v.optional(v.string()),
  not_earlier_than: v.optional(v.string()),
  not_later_than: v.optional(v.string()),
});
export const functionChainChangeInput = v.object({
  change: functionChainChange,
  date: functionChainDateInput,
  label: v.optional(v.string()),
  note: v.optional(v.string()),
  use_frequency: v.optional(occupancyUseFrequency),
});
export const functionChainInput = v.object({
  contract_version: functionChainContractVersion,
  start: v.object({
    label: v.string(),
    label_basis: v.optional(denominationLabelBasis),
    date: functionChainDateInput,
  }),
  changes: v.array(functionChainChangeInput),
  confirmed_dates: v.optional(confirmedDates),
});
// the chain as typed in the form, saved with the draft beside the cards
const pendingFunctionChainDate = {
  dateMode: v.string(),
  date: v.string(),
  notEarlierThan: v.string(),
  notLaterThan: v.string(),
  around: v.boolean(),
};
export const pendingFunctionChain = v.object({
  start: v.object({ label: v.string(), labelBasis: v.string(), ...pendingFunctionChainDate }),
  changes: v.array(v.object({
    change: v.string(),
    label: v.string(),
    note: v.string(),
    frequency: v.string(),
    ...pendingFunctionChainDate,
  })),
});

// The guided form persists its editable card shape before it is compiled to
// occupancy_v1 rows. Keep this validator explicit: drafts are an authenticated
// write boundary, not a place for arbitrary client JSON.
const pendingOccupancyProvenance = v.object({
  confidence: v.string(),
  confidenceBasis: v.string(),
  sourceBasis: v.string(),
  sourceTitle: v.string(),
  sourceReference: v.string(),
  sourceAccount: v.string(),
  uncertaintyNote: v.string(),
  privacyFlag: v.string(),
});

export const pendingOccupancyCards = v.array(v.object({
  startMode: occupancyStartMode,
  startDate: v.string(),
  startNotEarlierThan: v.string(),
  startNotLaterThan: v.string(),
  startAround: v.boolean(),
  startBasis: v.union(v.literal(""), occupancyStartBasis),
  endMode: occupancyEndMode,
  endDate: v.string(),
  endNotEarlierThan: v.string(),
  endNotLaterThan: v.string(),
  endAround: v.boolean(),
  endBasis: v.union(v.literal(""), occupancyEndBasis),
  endReason: v.union(v.literal(""), occupancyEndReason),
  stillActiveAsof: v.string(),
  successorSiteId: v.optional(v.string()),
  useFrequency: v.optional(v.union(v.literal(""), occupancyUseFrequency)),
  sameAsPin: v.boolean(),
  location: v.union(v.null(), locationAssertionInput),
  locationSummary: v.string(),
  _gapAnswer: v.optional(v.union(v.literal(""), v.literal("yes"), v.literal("no"), v.literal("unsure"))),
  _gapNote: v.optional(v.string()),
  _sameSource: v.optional(v.boolean()),
  _provenance: v.optional(pendingOccupancyProvenance),
  // pr-f: the function chain typed under the cards travels on the first card
  _chain: v.optional(pendingFunctionChain),
  // occupancy_v2 twins of the segment and link fields; "" is an unanswered
  // select, as on the fields above
  linkId: v.optional(v.string()),
  cardKind: v.optional(v.union(v.literal(""), occupancyCardKind)),
  occurrence: v.optional(v.union(v.literal(""), occupancyOccurrence)),
  establishedBasis: v.optional(v.array(establishedBasis)),
  coverage: v.optional(v.union(v.literal(""), occupancyCoverage)),
  sourceKind: v.optional(v.union(v.literal(""), occupancySourceKind)),
  secondSourceReference: v.optional(v.string()),
  communityLabel: v.optional(v.string()),
  communityRole: v.optional(v.union(v.literal(""), communityRole)),
  participationMode: v.optional(v.union(v.literal(""), participationMode)),
  asyncBasis: v.optional(v.union(v.literal(""), asyncBasis)),
  spaceLabel: v.optional(v.string()),
  organisingBodyLabel: v.optional(v.string()),
  worshipFormLabel: v.optional(v.string()),
  traditionLabel: v.optional(v.string()),
  groupingBasis: v.optional(v.union(v.literal(""), groupingBasis)),
  groupingNote: v.optional(v.string()),
}));
export const derivedPresenceStatus = v.union(
  v.literal("present"), v.literal("absent"), v.literal("uncertain"),
  // derivation v4: no source covers the year
  v.literal("unknown"),
);
// r-f1' (jb 2026-09-03): the level of use behind a present census year.
// definition 0.1.7 adds worship on occasion of need and a frequency the
// source does not state
export const derivedUseLevel = v.union(
  v.literal("regular"), v.literal("intermittent"),
  v.literal("on_occasion_of_need"), v.literal("not_stated"),
);
export const targetYearUseLevelSet = v.record(v.string(), derivedUseLevel);
// pr-f: the denomination in force for a census year, or an uncertain year
// inside a change window naming both candidates
export const derivedFunctionStatus = v.union(
  v.literal("stated"), v.literal("uncertain"),
);
export const derivationKind = v.union(v.literal("presence"), v.literal("function"));
export const derivedFunctionRule = v.union(
  v.literal("inside_state"), v.literal("within_change_window"), v.literal("within_start_window"),
);
export const derivedReviewState = v.union(
  v.literal("derived_unconfirmed"), v.literal("reviewer_confirmed"), v.literal("reviewer_overridden"),
  v.literal("reviewer_rejected"), v.literal("superseded"),
);
export const derivedLocationStatus = v.union(
  v.literal("located"), v.literal("located_uncertain"), v.literal("imputed"),
);
export const derivedStateAction = v.union(
  v.literal("derived"), v.literal("invalidated"), v.literal("confirmed"), v.literal("overridden"), v.literal("rejected"),
);
// how a target-year status on a draft came to be (ruled basis vocabulary)
// bridged (definition 0.1.7): a reviewer judged that worship continued
// across years no source covers, between two records of one community;
// target_year_gap_years on the draft gives the length of that gap
export const targetYearBasis = v.union(
  v.literal("source_observation"), v.literal("reviewer_confirmed_derivation"), v.literal("reviewer_override"),
  v.literal("bridged"),
);
export const targetYearBasisSet = v.record(v.string(), targetYearBasis);

export const observationContractVersion = v.union(
  v.literal("guided_observation_v1"),
  v.literal("rapid_current_v1"),
);

// the reviewer's identity basis (operational definition 0.1.6): conversion
// keeps the place with a dated change of community; a successor at a new
// site and an end and new foundation are new places linked to the earlier
// one. relocation is the pre-0.1.6 value, when one identifier followed a
// community to a new site; it stays in the validator so stored rows remain
// valid, and applyReviewDecision refuses it on new decisions
export const identityDecision = v.union(
  v.literal("same_site"),
  v.literal("conversion"),
  v.literal("successor_at_new_site"),
  v.literal("end_and_new_foundation"),
  v.literal("new_candidate"),
  v.literal("duplicate"),
  v.literal("split"),
  v.literal("merge"),
  v.literal("relocation"),
  v.literal("uncertain"),
);

// the definition text a decision, confirmation or export was made under
// (convex/lib/rulingRegister.generated.ts holds the current stamp)
export const definitionStamp = v.object({
  definition_version: v.string(),
  definition_revision: v.string(),
  definition_sha256: v.string(),
});
export const MAX_RULINGS_CITED = 20;

// review_v2 (definition 0.1.7): an optional envelope on a review decision.
// without it the v1 rules apply unchanged, so an open tab on the old
// portal keeps working; refusing v1 is a later cut-over
export const reviewContractVersion = v.literal("review_v2");

// identity findings: one per passage that convex/lib/identityFindings.ts
// detects (a resumption, a move, a change of community). competing
// accounts of one passage are several findings with the same passage_key,
// each marked competing
export const identityRelation = v.union(
  v.literal("continues"), v.literal("succeeds"), v.literal("neither"), v.literal("uncertain"),
);
export const mannerOfPassage = v.union(
  v.literal("gift"), v.literal("sale"), v.literal("lease"), v.literal("bequest"),
  v.literal("merger"), v.literal("conquest"), v.literal("seizure"), v.literal("exclusion"),
  v.literal("legal_award"), v.literal("other"), v.literal("unknown"),
);
export const neitherReason = v.union(
  v.literal("ground_or_building_holder_only"),
  v.literal("inactive_site_taken_without_consent"),
  v.literal("new_foundation_on_ground"),
);
export const MIN_REJECTED_READING = 8;
export const identityFinding = v.object({
  passage_key: v.string(),
  passage_date: functionChainDateInput,
  relation: identityRelation,
  manner_of_passage: v.optional(mannerOfPassage),
  neither_reason: v.optional(neitherReason),
  // the reading the reviewer set aside, at least MIN_REJECTED_READING
  // characters
  rejected_reading: v.string(),
  account_source: v.string(),
  competing: v.boolean(),
  evidence_to_settle: v.optional(v.string()),
  move_distance_m: v.optional(v.number()),
  precinct_shown: v.optional(v.boolean()),
});

// typed, dated links between places. every link reads from this place to
// the other place (schemas/README.md); shares_precinct is symmetric
export const placeLinkType = v.union(
  v.literal("moved_from"),
  v.literal("by_location"),
  v.literal("possible_continuation"),
  v.literal("reuses_building"),
  v.literal("shares_precinct"),
  v.literal("component_of"),
  v.literal("predecessor"),
  v.literal("merged_into"),
  v.literal("split_from"),
);
export const placeLinkInput = v.object({
  link_type: placeLinkType,
  other_place_ref: v.string(),
  start: v.optional(functionChainDateInput),
  end: v.optional(functionChainDateInput),
  note: v.optional(v.string()),
});

// the three criteria of the definition, each met, not met or uncertain. any
// not_met refuses acceptance; uncertain criteria are exported so a study
// can filter on them
export const criterionFinding = v.union(v.literal("met"), v.literal("not_met"), v.literal("uncertain"));
export const criterionReason = v.union(
  // criterion 1
  v.literal("not_locatable"),
  // criterion 2
  v.literal("held_once_only"), v.literal("not_worship_addressee"), v.literal("burial_and_commemoration_only"),
  // criterion 3
  v.literal("single_household"), v.literal("no_named_community"), v.literal("worship_for_one_person"),
  // any criterion; needs reason_note
  v.literal("other"),
);
export const CRITERION_REASONS = Object.freeze({
  c1: Object.freeze(["not_locatable", "other"] as const),
  c2: Object.freeze(["held_once_only", "not_worship_addressee", "burial_and_commemoration_only", "other"] as const),
  c3: Object.freeze(["single_household", "no_named_community", "worship_for_one_person", "other"] as const),
});
export const criterionAssessment = v.object({
  finding: criterionFinding,
  reason: v.optional(criterionReason),
  reason_note: v.optional(v.string()),
});
export const criteriaAssessment = v.object({
  c1: criterionAssessment,
  c2: criterionAssessment,
  c3: criterionAssessment,
});
export const rejectionKind = v.union(
  v.literal("criteria_not_met"),
  v.literal("civic_observance"),
  v.literal("component_of_other_place"),
  v.literal("data_problem"),
  v.literal("system_test"),
);

// value codes of the dated-attribute claim kinds, checked in
// convex/lib/historicalClaims.ts. legal standing reads not_stated when no
// claim exists (definition line 26); other_use takes a free label of at
// most MAX_OTHER_USE_LABEL characters; classification_legal needs its
// issuing authority
export const LEGAL_STANDING_CODES = Object.freeze(["established", "tolerated", "unregistered", "prohibited", "concealed"] as const);
export const LEGAL_STANDING_NOT_STATED = "not_stated";
export const SITE_STATE_CODES = Object.freeze(["standing", "derelict", "ruined", "destroyed", "abandoned", "restored"] as const);
export const MAX_OTHER_USE_LABEL = 120;

// the minimal communities registry (definition 0.1.7): id, type and names
export const communityType = v.union(
  v.literal("congregation"),
  v.literal("resident_religious_community"),
  v.literal("kin_group"),
  v.literal("served_population"),
);

// the place registry (definition 0.1.7, line 107): site_id is the
// place-of-worship identifier. osm ids, candidate ids, task ids and source
// record ids are refs that resolve to it; two places may share one ref
export const placeStatus = v.union(v.literal("active"), v.literal("retired"));
export const placeRefKind = v.union(
  v.literal("task"), v.literal("osm"), v.literal("candidate"), v.literal("source_record"),
);

// a reviewer's bridge across years no source covers, between two records
// of one community (definition 0.1.7). it applies only while its years
// equal a bridgeable gap the derivation reports; otherwise it is stale
export const occupancyBridgeStatus = v.union(v.literal("active"), v.literal("stale"));
export const MIN_BRIDGE_NOTE = 8;

// per-link statuses on a derived year row
export const derivedLinkStatus = v.object({
  link_id: v.string(),
  link_status: linkYearStatus,
  use_level: v.optional(derivedUseLevel),
  rule_id: v.string(),
  basis: v.optional(targetYearBasis),
});
export const derivedBridgeable = v.object({
  link_id: v.string(),
  from_year: v.number(),
  to_year: v.number(),
  gap_years: v.number(),
});
// a version-only change to the derivation keeps a confirmed row's status
// and records here what the new derivation would give
export const pendingRederivation = v.object({
  derivation_version: v.string(),
  derived_status: derivedPresenceStatus,
  use_level: v.optional(derivedUseLevel),
  rule_id: v.string(),
  computed_at: v.number(),
});

// argument shapes of occupancies:recordBridge and
// occupancies:assignLinkCommunity
export const recordBridgeArgs = {
  parentDraftId: v.string(),
  linkId: v.string(),
  fromYear: v.number(),
  toYear: v.number(),
  note: v.string(),
};
export const assignLinkCommunityArgs = {
  parentDraftId: v.string(),
  linkId: v.string(),
  communityId: v.string(),
};

export const exportBatchStatus = v.union(
  v.literal("draft"),
  v.literal("frozen"),
  v.literal("exported"),
  v.literal("validated"),
  v.literal("failed"),
  v.literal("archived"),
  // frozen exports (docs/development/frozen-exports.md): a frozen batch
  // withdrawn after the fact, or superseded by a later frozen batch. bytes
  // and manifest_hash stay; only the status (and, for supersession, the
  // back-reference) changes.
  v.literal("withdrawn"),
  v.literal("superseded"),
);

// an export run's lifecycle (lean-storage brief section 3.1, pr l1):
// composing (estimating then cutting batches), composed (every batch cut,
// none freezing), freezing (the scheduled chain holds or may take the
// lease), stopped (a composition step or a batch freeze failed; a curator
// re-run resumes), completed (every batch of the run frozen), replaced (a
// later composition for the country replaced it; its remaining drafts are
// archived)
export const exportRunStatus = v.union(
  v.literal("composing"),
  v.literal("composed"),
  v.literal("freezing"),
  v.literal("stopped"),
  v.literal("completed"),
  v.literal("replaced"),
);

export const exportFormat = v.union(
  v.literal("site_evidence_wide_csv"),
  v.literal("change_events_jsonl"),
  v.literal("review_decisions_jsonl"),
  v.literal("bundle"),
);

export const sourceType = v.union(
  v.literal("official_register"),
  v.literal("denominational_directory"),
  v.literal("charity_register"),
  v.literal("charities_register"),
  v.literal("incorporated_societies"),
  v.literal("historic_map"),
  v.literal("aerial_or_street_imagery"),
  v.literal("street_imagery"),
  v.literal("aerial_imagery"),
  v.literal("field_observation"),
  v.literal("osm"),
  v.literal("osm_history"),
  v.literal("osm_date_tags"),
  v.literal("archived_website"),
  v.literal("local_council"),
  v.literal("heritage_list"),
  v.literal("linz_building_outlines"),
  v.literal("linz_property"),
  v.literal("news_or_web"),
  v.literal("other"),
);

export const targetYearStatusSet = v.record(v.string(), targetYearStatus);

// per-year confidence in the recorded status; only assessed years carry one
export const targetYearConfidence = v.union(
  v.literal("high"),
  v.literal("medium"),
  v.literal("low"),
);

export const targetYearConfidenceSet = v.record(v.string(), targetYearConfidence);

export const targetYearEvidenceSet = v.record(v.string(), v.string());

export const targetYearAffect = v.object({
  target_year: v.number(),
  previous_target_year_status: v.optional(targetYearStatus),
  target_year_status: targetYearStatus,
  basis: v.optional(v.string()),
});

export const automatedCheck = v.object({
  check_id: v.string(),
  severity: v.optional(v.string()),
  message: v.string(),
  suggested_action: v.optional(v.string()),
});

export const nearbySiteRef = v.object({
  site_id: v.optional(v.string()),
  task_id: v.optional(v.string()),
  name: v.optional(v.string()),
  distance_m: v.optional(v.number()),
  // a contributor's judgement that the two records are probably one place
  // (guy, 2026-09-07): both tasks carry the ref, each pointing at the
  // other, and stay separate until a reviewer merges or rejects the link
  relation: v.optional(v.literal("probable_same_place")),
  linked_at: v.optional(v.number()),
});

// what the contributor sends when linking a new entry to a nearby task
export const probableSameAsInput = v.object({
  task_id: v.string(),
  name: v.optional(v.string()),
  distance_m: v.optional(v.number()),
});

export const taskBatchInput = v.object({
  batch_id: v.string(),
  country_code: v.string(),
  source_kind: taskBatchSourceKind,
  source_manifest_id: v.optional(v.string()),
  target_years: v.array(v.number()),
  status: v.optional(taskBatchStatus),
  notes: v.optional(v.string()),
});

export const taskInput = v.object({
  task_id: v.string(),
  batch_id: v.string(),
  country_code: v.string(),
  task_type: taskType,
  priority: taskPriority,
  status: v.optional(taskStatus),
  selected_target_year: v.optional(v.number()),
  target_years: v.array(v.number()),
  matched_current_site_id: v.optional(v.string()),
  candidate_site_id: v.optional(v.string()),
  source_record_id: v.optional(v.string()),
  matched_osm_id: v.optional(v.string()),
  osm_object_type: v.optional(v.union(v.literal("node"), v.literal("way"), v.literal("relation"))),
  name: v.string(),
  address: v.optional(v.string()),
  locality: v.optional(v.string()),
  geometry: v.any(),
  nearby_site_refs: v.optional(v.array(nearbySiteRef)),
  automated_checks: v.optional(v.array(automatedCheck)),
  task_brief: v.string(),
  source_context: v.optional(v.any()),
});

export const evidenceDraftInput = v.object({
  observation_contract_version: v.optional(observationContractVersion),
  source_type: v.optional(sourceType),
  provider: v.optional(v.string()),
  source_title: v.optional(v.string()),
  source_url_or_file: v.optional(v.string()),
  source_date_or_capture_date: v.optional(v.string()),
  source_id: v.optional(v.string()),
  source_locator: v.optional(v.string()),
  address_raw: v.optional(v.string()),
  locality_raw: v.optional(v.string()),
  address_change_note: v.optional(v.string()),
  source_notes: v.optional(v.string()),
  action: v.optional(v.string()),
  change_class: v.optional(changeClass),
  target_year_statuses: v.optional(targetYearStatusSet),
  target_year_confidence: v.optional(targetYearConfidenceSet),
  target_year_evidence: v.optional(targetYearEvidenceSet),
  existence_status: v.optional(v.string()),
  worship_use_status: v.optional(v.string()),
  assessment_confidence: v.optional(v.string()),
  match_confidence: v.optional(v.string()),
  geocoding_confidence: v.optional(v.string()),
  lifecycle_event: v.optional(v.string()),
  lifecycle_date: v.optional(v.string()),
  lifecycle_date_precision: v.optional(v.string()),
  lifecycle_note: v.optional(v.string()),
  related_ids_or_note: v.optional(v.string()),
  denomination_or_tradition_raw: v.optional(v.string()),
  denomination_label_basis: v.optional(denominationLabelBasis),
  denomination_relation: v.optional(denominationRelation),
  evidence_note: v.optional(v.string()),
  interpretation_note: v.optional(v.string()),
  uncertainty_note: v.optional(v.string()),
  current_observation_status: v.optional(currentObservationStatus),
  current_observation_basis: v.optional(currentObservationBasis),
  generated_wide_row: v.optional(v.any()),
  privacy_flag: v.optional(privacyFlag),
  licence_flag: v.optional(licenceFlag),
  validation_summary: v.optional(v.any()),
  // pr-e: why the ra set census-year statuses by hand instead of periods
  target_year_entry_reason: v.optional(v.string()),
  // pr-e: period cards typed in the guided form and saved with the draft;
  // cleared by recordOccupancySet once the periods are rows
  pending_occupancy_cards: v.optional(pendingOccupancyCards),
  confirmed_dates: v.optional(confirmedDates),
});

export const rapidCurrentObservationInput = v.object({
  current_status: currentObservationStatus,
  observation_basis: currentObservationBasis,
  observed_on: v.string(),
  source_title: v.optional(v.string()),
  source_reference: v.optional(v.string()),
  source_id: v.optional(v.string()),
  source_locator: v.optional(v.string()),
  denomination_or_tradition_raw: v.optional(v.string()),
  denomination_label_basis: v.optional(denominationLabelBasis),
  direct_observation: v.optional(v.string()),
  uncertainty_note: v.optional(v.string()),
  privacy_flag: privacyFlag,
});

export const historicalClaimInput = v.object({
  claim_kind: historicalClaimKind,
  // definition 0.1.7: a coded value for the dated-attribute kinds, and the
  // authority that issued a legal classification
  value_code: v.optional(v.string()),
  issuing_authority: v.optional(v.string()),
  claim_timing: historicalClaimTiming,
  claim_text: v.string(),
  earliest_supported_date: v.optional(v.string()),
  latest_supported_date: v.optional(v.string()),
  continues_through_observation: v.boolean(),
  confidence: historicalClaimConfidence,
  confidence_basis: v.string(),
  source_basis: historicalClaimSourceBasis,
  source_title: v.string(),
  source_reference: v.optional(v.string()),
  source_account: v.string(),
  uncertainty_note: v.optional(v.string()),
  privacy_flag: privacyFlag,
  confirmed_dates: v.optional(confirmedDates),
});

// batch-review lane (docs/portal-claude-batch-review.md): AI review
// artifacts are advisory annotations on the queue; they never change a
// task, draft, or decision. Humans decide; Claude recommends.
export const agentReviewRecommendation = v.union(
  v.literal("accept"),
  v.literal("revise"),
  v.literal("reject"),
  v.literal("defer_cultural"),
);

// per-source verification record: what was checked, how, and what the
// check found. An unchecked source is recorded as unchecked, never
// silently passed (JB attribution directive, 2026-07-07).
export const agentSourceCheck = v.object({
  source_title: v.optional(v.string()),
  url_or_file: v.optional(v.string()),
  check: v.union(
    v.literal("existence"),
    v.literal("date_support"),
    v.literal("location_plausibility"),
  ),
  method: v.union(
    v.literal("http_fetch"),
    v.literal("model_assessment"),
    v.literal("not_checked"),
  ),
  outcome: v.union(
    v.literal("supported"),
    v.literal("not_supported"),
    v.literal("unclear"),
    v.literal("unreachable"),
    v.literal("requires_human_access"),
  ),
  note: v.optional(v.string()),
});

export const agentReviewAgreement = v.union(
  v.literal("followed"),
  v.literal("disagreed"),
  v.literal("not_considered"),
);

export const agentReviewBatchStatus = v.union(
  v.literal("running"),
  v.literal("completed"),
  v.literal("failed"),
);

// the reviewer's ruling on a moved pin (jb 2026-09-07): which of the
// record's original point and the contributor's point stands
export const locationOutcome = v.union(
  v.literal("accept_moved_point"),
  v.literal("keep_original_point"),
  v.literal("uncertain"),
);

export const reviewDecisionInput = v.object({
  evidence_draft_id: v.optional(v.string()),
  decision_status: reviewDecisionStatus,
  decision_note: v.optional(v.string()),
  accepted_action: v.optional(v.string()),
  identity_decision: v.optional(identityDecision),
  linked_site_ids: v.optional(v.array(v.string())),
  // true keeps linked places that no task carries after the warning that
  // names them (jb, 2026-11-03); read by the resolver, never stored or hashed
  confirm_unmatched_links: v.optional(v.boolean()),
  location_outcome: v.optional(locationOutcome),
  target_year_affects: v.optional(v.array(targetYearAffect)),
  required_follow_up: v.optional(v.string()),
  agent_review_id: v.optional(v.string()),
  agent_review_agreement: v.optional(agentReviewAgreement),
  // review_v2 (definition 0.1.7); every field below is optional, and the
  // v2 requirements apply only when review_contract_version is review_v2
  review_contract_version: v.optional(reviewContractVersion),
  identity_findings: v.optional(v.array(identityFinding)),
  place_links: v.optional(v.array(placeLinkInput)),
  criteria_assessment: v.optional(criteriaAssessment),
  rejection_kind: v.optional(rejectionKind),
  // ruling register ids (docs/ruling-register.json), at most
  // MAX_RULINGS_CITED; proposed ids are kept and shown as proposed
  rulings_cited: v.optional(v.array(v.string())),
});
