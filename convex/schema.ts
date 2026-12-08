import { receiptRow } from "./lib/submissionReceiptModel";
import { defineSchema, defineTable } from "convex/server";
import {
  actorValidator as batchReviewActor,
  cardValidator as batchReviewCard,
  dispositionValidator as batchReviewDisposition,
  groupValidator as batchReviewGroup,
  kindValidator as batchReviewKind,
  licenceValidator as batchReviewLicence,
  policyValidator as batchReviewPolicy,
  cardPolicyValidator as batchReviewCardPolicy,
  reviewLocationValidator as batchReviewLocation,
  sampleValidator as batchReviewSample,
  screenCodeValidator as batchReviewScreenCode,
} from "./lib/batchReviewChain";
import { v } from "convex/values";
import {
  agentReviewAgreement,
  agentReviewBatchStatus,
  agentReviewRecommendation,
  agentSourceCheck,
  automatedCheck,
  changeClass,
  currentObservationBasis,
  currentObservationStatus,
  denominationLabelBasis,
  denominationRelation,
  evidenceDraftStatus,
  exportBatchStatus,
  exportFormat,
  exportRunStatus,
  historicalClaimConfidence,
  historicalClaimContractVersion,
  historicalClaimKind,
  historicalClaimReferenceDateBasis,
  historicalClaimSourceBasis,
  historicalClaimStatus,
  historicalClaimTiming,
  identityDecision,
  locationOutcome,
  licenceFlag,
  locationAssertionInput,
  observationContractVersion,
  nearbySiteRef,
  privacyFlag,
  projectRole,
  reviewDecisionStatus,
  taskBatchSourceKind,
  taskBatchStatus,
  taskEventType,
  taskPriority,
  taskStatus,
  taskType,
  targetYearAffect,
  targetYearEvidenceSet,
  targetYearConfidenceSet,
  targetYearStatusSet,
  userStatus,
  occupancyContractVersion,
  occupancyStartMode,
  occupancyEndMode,
  occupancyStartBasis,
  occupancyEndBasis,
  occupancyEndReason,
  occupancyDatePrecision,
  occupancyLocationRelation,
  pendingOccupancyCards,
  derivedPresenceStatus,
  derivedReviewState,
  derivedLocationStatus,
  derivedStateAction,
  targetYearBasisSet,
  locationAssertionMode,
  occupancyUseFrequency,
  functionChainInput,
  functionChainChange,
  derivedFunctionStatus,
  derivedFunctionRule,
  derivationKind,
  derivedUseLevel,
  targetYearUseLevelSet,
  acceptanceOutcome,
  evidenceVersionKind,
  evidenceHeadChangeKind,
  revisionIntent,
  occupancyCardKind,
  occupancyOccurrence,
  establishedBasis,
  occupancyCoverage,
  occupancySourceKind,
  communityRole,
  participationMode,
  asyncBasis,
  groupingBasis,
  derivedLinkStatus,
  derivedBridgeable,
  pendingRederivation,
  definitionStamp,
  reviewContractVersion,
  identityFinding,
  criteriaAssessment,
  rejectionKind,
  communityType,
  placeStatus,
  placeRefKind,
  placeLinkType,
  functionChainDateInput,
  occupancyBridgeStatus,
  confirmedDates,
} from "./model";
import {
  judgmentAccessMethod,
  judgmentConfidence,
  judgmentContext,
  judgmentDisposition,
  judgmentJudge,
  judgmentKind,
  judgmentSchemaVersion,
  judgmentScore,
  judgmentRun,
  judgmentSubjectKind,
} from "./lib/agentJudgments";
import { objectStorage } from "./lib/objectReceipts";
import { judgementTables, modelJudgementField } from "./lib/judgements";

// the gzip codec record carried beside every stored export file (pr l1,
// ruling 3; convex/lib/bundleCodec.ts)
const codecRecord = v.object({
  name: v.literal("fflate"),
  version: v.string(),
  level: v.number(),
  header: v.object({ mtime: v.number(), filename: v.boolean() }),
});

// one object a freeze attempt stored (pending_freeze.stored_objects)
const storedObjectEntry = v.object({
  attempt_id: v.string(),
  filename: v.string(),
  object_key: v.string(),
  storage_id: v.id("_storage"),
  sha256: v.string(),
  byte_length: v.number(),
  stored_sha256: v.string(),
  stored_byte_length: v.number(),
  codec_id: v.string(),
  recorded_at: v.number(),
});

export default defineSchema({
  client_submission_receipts: defineTable(receiptRow)
    .index("by_member_submission", ["member_id", "client_submission_id"]),

  users: defineTable({
    auth_subject: v.optional(v.string()),
    // the workos user id (the token's sub) an admin linked to this row
    // (users:adminLinkWorkosSubject); a workos sign-in reaches the row only
    // by this id (convex/lib/auth.ts)
    workos_subject: v.optional(v.string()),
    email: v.optional(v.string()),
    display_name: v.optional(v.string()),
    initials: v.string(),
    roles: v.array(projectRole),
    status: userStatus,
    created_at: v.number(),
    updated_at: v.number(),
  })
    .index("by_auth_subject", ["auth_subject"])
    .index("by_workos_subject", ["workos_subject"])
    .index("by_email", ["email"])
    .index("by_status", ["status"]),

  // each link and unlink of a person's workos account, written only by the
  // admin-key mutations users:adminLinkWorkosSubject and
  // users:adminUnlinkWorkosSubject (docs/development/workos-sessions.md)
  user_auth_events: defineTable({
    user_id: v.id("users"),
    action: v.union(v.literal("link_workos"), v.literal("unlink_workos")),
    workos_subject: v.string(),
    note: v.string(),
    // true when the project lead verified this link by hand, which a row
    // that reviews, curates or administers needs (convex/lib/auth.ts)
    hand_linked: v.optional(v.boolean()),
    created_at: v.number(),
  }).index("by_user", ["user_id"]),

  task_batches: defineTable({
    batch_id: v.string(),
    country_code: v.string(),
    source_kind: taskBatchSourceKind,
    source_manifest_id: v.optional(v.string()),
    target_years: v.array(v.number()),
    status: taskBatchStatus,
    created_by: v.id("users"),
    created_at: v.number(),
    updated_at: v.number(),
    notes: v.optional(v.string()),
  })
    .index("by_country_status", ["country_code", "status"])
    .index("by_batch_id", ["batch_id"]),

  tasks: defineTable({
    task_id: v.string(),
    batch_id: v.string(),
    country_code: v.string(),
    task_type: taskType,
    priority: taskPriority,
    status: taskStatus,
    assigned_to: v.optional(v.id("users")),
    claimed_by: v.optional(v.id("users")),
    claimed_at: v.optional(v.number()),
    // review-side claim pool, mirroring ra claim semantics (jb 2026-09-01);
    // any qualified reviewer except the draft's author may claim
    review_claimed_by: v.optional(v.id("users")),
    review_claimed_at: v.optional(v.number()),
    // second/third-opinion gate: acceptance for export requires this many
    // other reviewers' recorded decisions on the task first
    extra_opinions_required: v.optional(v.number()),
    // return-for-comment (jb 2026-09-01): a reviewer's open question to the
    // contributor, shown in the ra panel until answered or decided; the
    // audit copy lives in task events
    pending_reviewer_comment: v.optional(v.string()),
    // set when a task is reopened from a decided status (reviewed,
    // pi_accepted, exported), so reviewers and the pi see it; cleared when
    // the task next reaches pi_accepted through a new acceptance (jb ruling
    // 2026-10-15)
    reopened_after_decision: v.optional(v.object({
      from_status: v.union(v.literal("reviewed"), v.literal("pi_accepted"), v.literal("exported")),
      reopened_at: v.number(),
      reopened_by: v.id("users"),
      reason: v.string(),
    })),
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
    initial_location_assertion: v.optional(locationAssertionInput),
    nearby_site_refs: v.optional(v.array(nearbySiteRef)),
    automated_checks: v.optional(v.array(automatedCheck)),
    task_brief: v.string(),
    source_context: v.optional(v.any()),
    intake_submission_key: v.optional(v.string()),
    created_at: v.number(),
    updated_at: v.number(),
    last_event_at: v.optional(v.number()),
    // the frozen export batch that last moved this task to exported, and
    // when (stamped by exports:completeFreeze beside the exported patch;
    // lean-storage brief, pr l1)
    last_export_batch_id: v.optional(v.string()),
    last_exported_at: v.optional(v.number()),
  })
    .index("by_task_id", ["task_id"])
    .index("by_status_priority", ["status", "priority"])
    .index("by_country_status", ["country_code", "status"])
    .index("by_assignee_status", ["assigned_to", "status"])
    .index("by_batch_status", ["batch_id", "status"])
    .index("by_source_record_id", ["source_record_id"])
    .index("by_matched_site", ["matched_current_site_id"])
    .index("by_candidate_site", ["candidate_site_id"])
    .index("by_osm", ["matched_osm_id"])
    .index("by_review_claimant", ["review_claimed_by", "status"]),

  task_events: defineTable({
    event_id: v.string(),
    task_id: v.string(),
    event_type: taskEventType,
    actor_user_id: v.id("users"),
    actor_role: projectRole,
    occurred_at: v.number(),
    previous_status: v.optional(taskStatus),
    new_status: v.optional(taskStatus),
    reason: v.optional(v.string()),
    evidence_draft_id: v.optional(v.string()),
    review_decision_id: v.optional(v.string()),
    export_batch_id: v.optional(v.string()),
    acceptance_id: v.optional(v.string()),
    // the immutable evidence version a submission or correction recorded
    evidence_version_hash: v.optional(v.string()),
    client_context: v.optional(v.any()),
  })
    .index("by_task_time", ["task_id", "occurred_at"])
    .index("by_actor_time", ["actor_user_id", "occurred_at"])
    .index("by_event_type_time", ["event_type", "occurred_at"])
    // deep-time stage 1: whether an evidence record was ever submitted
    // (lib/firstSubmission.ts)
    .index("by_draft_event", ["evidence_draft_id", "event_type"]),

  evidence_drafts: defineTable({
    evidence_draft_id: v.string(),
    task_id: v.string(),
    draft_status: evidenceDraftStatus,
    created_by: v.id("users"),
    created_at: v.number(),
    updated_at: v.number(),
    observation_contract_version: v.optional(observationContractVersion),
    source_type: v.optional(v.string()),
    provider: v.optional(v.string()),
    source_title: v.optional(v.string()),
    source_url_or_file: v.optional(v.string()),
    source_date_or_capture_date: v.optional(v.string()),
    // optional reference into the shared source register; the denormalised
    // source strings stay the at-submission snapshot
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
    intake_submission_key: v.optional(v.string()),
    generated_wide_row: v.optional(v.any()),
    // basis of each recorded target-year status (occupancy lane): absent
    // means source_observation, the pre-2026-09-02 default
    target_year_basis: v.optional(targetYearBasisSet),
    target_year_entry_reason: v.optional(v.string()),
    pending_occupancy_cards: v.optional(pendingOccupancyCards),
    // idempotency key for the atomic guided evidence + periods submission
    guided_submission_key: v.optional(v.string()),
    // pr-f: the function chain recorded with the periods (what the place
    // was and how that changed), and the per-census-year denomination a
    // reviewer confirmed or overrode from its derivation
    function_chain: v.optional(functionChainInput),
    target_year_denominations: v.optional(v.record(v.string(), v.string())),
    target_year_denomination_basis: v.optional(targetYearBasisSet),
    // r-f1': the level of use (regular or intermittent) a reviewer confirmed
    // with each present census year
    target_year_use_levels: v.optional(targetYearUseLevelSet),
    // definition 0.1.7: the length of the uncovered gap behind each year a
    // reviewer bridged (basis bridged)
    target_year_gap_years: v.optional(v.record(v.string(), v.number())),
    privacy_flag: privacyFlag,
    licence_flag: licenceFlag,
    validation_summary: v.optional(v.any()),
    // batch-import idempotency (docs/portal-batch-import-and-corrections.md):
    // a row is a duplicate when its (source, locator) key OR its content
    // hash matches an earlier import
    source_claim_key: v.optional(v.string()),
    claim_hash: v.optional(v.string()),
    import_batch_id: v.optional(v.string()),
    // provisional internal agent-research intake; never exportable by itself
    agent_intake_only: v.optional(v.boolean()),
    agent_intake_hash: v.optional(v.string()),
    // content-addressed review (evidence-version.v1): the hash of the
    // immutable version recorded at this row's latest submission, the
    // family that version belongs to, and the lineage a revision clone
    // carries from the submission it corrects or follows. absent on rows
    // submitted before the contract; a migration record may add one later
    evidence_version_hash: v.optional(v.string()),
    evidence_family_id: v.optional(v.string()),
    revision_of_evidence_draft_id: v.optional(v.string()),
    // the source's version hash pinned when the revision was opened, so the
    // correction's parent is the version the contributor cloned even if the
    // source takes later versions before the correction is submitted.
    // absent with revision_of_evidence_draft_id set means the source had no
    // version when the revision opened (a pre-contract submission)
    revision_of_version_hash: v.optional(v.string()),
    revision_intent: v.optional(revisionIntent),
    // deep-time stage 1 (ruling 7): the dates of this record a contributor
    // or curator confirmed below the floor or the observation range; absent
    // on every record without one, so existing hashes are unchanged
    confirmed_dates: v.optional(confirmedDates),
  })
    .index("by_evidence_draft_id", ["evidence_draft_id"])
    .index("by_task_status", ["task_id", "draft_status"])
    .index("by_task_creator_status", ["task_id", "created_by", "draft_status"])
    .index("by_creator_time", ["created_by", "updated_at"])
    .index("by_source_url", ["source_url_or_file"])
    .index("by_source_claim_key", ["source_claim_key"])
    .index("by_claim_hash", ["claim_hash"])
    .index("by_source_id", ["source_id"])
    .index("by_intake_submission_key", ["intake_submission_key"]),

  historical_claims: defineTable({
    historical_claim_id: v.string(),
    task_id: v.string(),
    parent_evidence_draft_id: v.string(),
    claim_status: historicalClaimStatus,
    contract_version: historicalClaimContractVersion,
    created_by: v.id("users"),
    created_at: v.number(),
    updated_at: v.number(),
    claim_kind: historicalClaimKind,
    claim_timing: historicalClaimTiming,
    claim_text: v.string(),
    reference_date: v.string(),
    reference_date_basis: historicalClaimReferenceDateBasis,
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
    intake_submission_key: v.string(),
    // pr-f: a claim compiled from the function chain carries its place in
    // the chain; the chain itself is stored typed on the parent draft
    chain_id: v.optional(v.string()),
    chain_index: v.optional(v.number()),
    chain_change: v.optional(v.union(v.literal("start"), functionChainChange)),
    chain_label: v.optional(v.string()),
    // definition 0.1.7: the coded value of a dated-attribute claim (legal
    // standing, site state, other use, classifications, polity) and the
    // authority behind a legal classification
    value_code: v.optional(v.string()),
    issuing_authority: v.optional(v.string()),
    // deep-time stage 1 (ruling 7): confirmed dates below the floor
    confirmed_dates: v.optional(confirmedDates),
  })
    .index("by_historical_claim_id", ["historical_claim_id"])
    .index("by_parent_evidence_draft_id", ["parent_evidence_draft_id"])
    .index("by_task_and_created_at", ["task_id", "created_at"])
    .index("by_task_creator_and_created_at", ["task_id", "created_by", "created_at"])
    .index("by_intake_submission_key", ["intake_submission_key"]),

  // occupancy_v1 rows: one period at one location per row, attached to a
  // submitted parent draft as historical claims are; supersede-on-revise
  site_occupancies: defineTable({
    occupancy_id: v.string(),
    task_id: v.string(),
    parent_evidence_draft_id: v.string(),
    claim_status: historicalClaimStatus,
    contract_version: occupancyContractVersion,
    submission_key: v.string(),
    segment_index: v.number(),
    start_mode: occupancyStartMode,
    start_date: v.optional(v.string()),
    start_not_earlier_than: v.optional(v.string()),
    start_not_later_than: v.optional(v.string()),
    start_precision: occupancyDatePrecision,
    start_basis: occupancyStartBasis,
    end_mode: occupancyEndMode,
    end_date: v.optional(v.string()),
    end_not_earlier_than: v.optional(v.string()),
    end_not_later_than: v.optional(v.string()),
    end_precision: occupancyDatePrecision,
    end_basis: occupancyEndBasis,
    end_reason: v.optional(occupancyEndReason),
    still_active_asof: v.optional(v.string()),
    successor_site_id: v.optional(v.string()),
    // pr-f: absent on rows recorded before 2026-09-03 means regular
    use_frequency: v.optional(occupancyUseFrequency),
    location_relation: occupancyLocationRelation,
    latitude: v.number(),
    longitude: v.number(),
    location_mode: locationAssertionMode,
    location_basis: v.string(),
    uncertainty_radius_m: v.optional(v.number()),
    location_wording: v.optional(v.string()),
    location_confidence: v.string(),
    confidence: historicalClaimConfidence,
    confidence_basis: v.string(),
    source_basis: historicalClaimSourceBasis,
    source_title: v.string(),
    source_reference: v.optional(v.string()),
    source_account: v.string(),
    uncertainty_note: v.optional(v.string()),
    privacy_flag: privacyFlag,
    // occupancy_v2 (definition 0.1.7); absent on v1 rows
    link_id: v.optional(v.string()),
    card_kind: v.optional(occupancyCardKind),
    occurrence: v.optional(occupancyOccurrence),
    established_basis: v.optional(v.array(establishedBasis)),
    coverage: v.optional(occupancyCoverage),
    source_kind: v.optional(occupancySourceKind),
    second_source_reference: v.optional(v.string()),
    created_by: v.id("users"),
    created_at: v.number(),
    updated_at: v.number(),
    // deep-time stage 1 (ruling 7): confirmed dates below the floor
    confirmed_dates: v.optional(confirmedDates),
  })
    .index("by_occupancy_id", ["occupancy_id"])
    .index("by_parent_evidence_draft_id", ["parent_evidence_draft_id"])
    .index("by_task_and_created_at", ["task_id", "created_at"])
    .index("by_parent_status_and_segment", ["parent_evidence_draft_id", "claim_status", "segment_index"])
    .index("by_task_creator_status_and_created_at", ["task_id", "created_by", "claim_status", "created_at"])
    .index("by_submission_key", ["submission_key"]),

  // derived per-census-year presence: proposals from the occupancy rules,
  // confirmed by a reviewer before entering target_year_statuses
  derived_target_year_states: defineTable({
    derived_state_id: v.string(),
    task_id: v.string(),
    parent_evidence_draft_id: v.string(),
    target_year: v.number(),
    derived_status: derivedPresenceStatus,
    rule_id: v.string(),
    // r-f1': present years carry the level of use behind them
    use_level: v.optional(derivedUseLevel),
    segment_rules: v.array(v.object({
      occupancy_id: v.string(),
      rule_id: v.string(),
      status: derivedPresenceStatus,
      use_level: v.optional(derivedUseLevel),
    })),
    derivation_version: v.string(),
    inputs_hash: v.string(),
    review_state: derivedReviewState,
    override_status: v.optional(derivedPresenceStatus),
    conflicts_observation: v.boolean(),
    // derivation v4 (definition 0.1.7): the status of each community-use
    // link this year; the number of communities in use, null when any link
    // in use is unnamed; a gap a reviewer may bridge; what a newer
    // derivation would give a confirmed row whose inputs did not change;
    // and the definition the confirmation was made under
    link_statuses: v.optional(v.array(derivedLinkStatus)),
    communities_in_use: v.optional(v.union(v.number(), v.null())),
    bridgeable: v.optional(derivedBridgeable),
    // every eligible gap of the year, one per link, when there are several
    bridgeable_gaps: v.optional(v.array(derivedBridgeable)),
    pending_rederivation: v.optional(pendingRederivation),
    confirmed_definition_stamp: v.optional(definitionStamp),
    created_at: v.number(),
    updated_at: v.number(),
  })
    .index("by_derived_state_id", ["derived_state_id"])
    .index("by_parent_evidence_draft_id", ["parent_evidence_draft_id"])
    .index("by_task", ["task_id"]),

  // derived per-census-year location candidates (rules l1–l4)
  derived_year_locations: defineTable({
    derived_location_id: v.string(),
    task_id: v.string(),
    parent_evidence_draft_id: v.string(),
    target_year: v.number(),
    occupancy_id: v.string(),
    location_status: derivedLocationStatus,
    rule_id: v.string(),
    latitude: v.number(),
    longitude: v.number(),
    location_mode: locationAssertionMode,
    location_basis: v.string(),
    uncertainty_radius_m: v.optional(v.number()),
    gap_years: v.optional(v.number()),
    transition_group: v.optional(v.string()),
    derivation_version: v.string(),
    inputs_hash: v.string(),
    review_state: derivedReviewState,
    override_latitude: v.optional(v.number()),
    override_longitude: v.optional(v.number()),
    override_uncertainty_radius_m: v.optional(v.number()),
    created_at: v.number(),
    updated_at: v.number(),
  })
    .index("by_derived_location_id", ["derived_location_id"])
    .index("by_parent_evidence_draft_id", ["parent_evidence_draft_id"])
    .index("by_task", ["task_id"]),

  // pr-f: derived per-census-year denomination from the function chain,
  // confirmed by a reviewer before entering target_year_denominations
  derived_target_year_functions: defineTable({
    derived_function_id: v.string(),
    task_id: v.string(),
    parent_evidence_draft_id: v.string(),
    target_year: v.number(),
    derived_status: derivedFunctionStatus,
    label: v.optional(v.string()),
    candidate_labels: v.array(v.string()),
    rule_id: derivedFunctionRule,
    chain_id: v.string(),
    derivation_version: v.string(),
    inputs_hash: v.string(),
    review_state: derivedReviewState,
    override_label: v.optional(v.string()),
    created_at: v.number(),
    updated_at: v.number(),
  })
    .index("by_derived_function_id", ["derived_function_id"])
    .index("by_parent_evidence_draft_id", ["parent_evidence_draft_id"])
    .index("by_task", ["task_id"]),

  // append-only trail of every action on a derived year (jb 2026-08-31)
  derived_state_events: defineTable({
    event_id: v.string(),
    task_id: v.string(),
    parent_evidence_draft_id: v.string(),
    target_year: v.number(),
    action: derivedStateAction,
    // pr-f: absent means presence (the only derivation before 2026-09-03)
    derivation: v.optional(derivationKind),
    actor_user_id: v.id("users"),
    actor_role: v.string(),
    before: v.optional(v.any()),
    after: v.optional(v.any()),
    note: v.optional(v.string()),
    created_at: v.number(),
  })
    .index("by_event_id", ["event_id"])
    .index("by_parent_evidence_draft_id", ["parent_evidence_draft_id"])
    .index("by_task_and_created_at", ["task_id", "created_at"]),

  review_decisions: defineTable({
    review_decision_id: v.string(),
    task_id: v.string(),
    evidence_draft_id: v.optional(v.string()),
    reviewer_user_id: v.id("users"),
    decision_status: reviewDecisionStatus,
    decision_note: v.optional(v.string()),
    accepted_action: v.optional(v.string()),
    identity_decision: v.optional(identityDecision),
    // the place a successor, end and new foundation, split or merge is
    // linked to (convex/lib/identityLinks.ts); outside decision_hash, like
    // evidence_version_hash, until a version 2 envelope names it
    linked_site_ids: v.optional(v.array(v.string())),
    location_outcome: v.optional(locationOutcome),
    target_year_affects: v.optional(v.array(targetYearAffect)),
    required_follow_up: v.optional(v.string()),
    agent_review_id: v.optional(v.string()),
    agent_review_agreement: v.optional(agentReviewAgreement),
    created_at: v.number(),
    updated_at: v.number(),
    decision_hash: v.optional(v.string()),
    // version 2 (review_v2) adds the findings, place links, criteria,
    // rejection kind, cited rulings and definition hash
    decision_hash_version: v.optional(v.union(v.literal(1), v.literal(2))),
    review_snapshot_hash: v.optional(v.string()),
    // review_v2 (definition 0.1.7). the place links of a v2 decision are
    // rows of place_links, keyed by review_decision_id
    review_contract_version: v.optional(reviewContractVersion),
    identity_findings: v.optional(v.array(identityFinding)),
    criteria_assessment: v.optional(criteriaAssessment),
    rejection_kind: v.optional(rejectionKind),
    rulings_cited: v.optional(v.array(v.string())),
    definition_stamp: v.optional(definitionStamp),
    // the evidence version this decision refers to (outside decision_hash,
    // versions 0 and 1): pins acceptance to the exact content reviewed, so
    // retirement, restoration, or a later write never silently transfers it
    evidence_version_hash: v.optional(v.string()),
  })
    .index("by_review_decision_id", ["review_decision_id"])
    .index("by_task", ["task_id"])
    .index("by_reviewer_time", ["reviewer_user_id", "created_at"])
    .index("by_decision_status", ["decision_status"]),

  // the pi acceptance layer (jb rulings r-p1..r-p5, 2026-09-04): append-only
  // ratifications of a reviewer's accepted-for-export decision by a
  // principal investigator. `accepted` moves the task to pi_accepted, the
  // only status the export takes; `returned` sends it back to needs_review.
  // rows are never edited; a later row supersedes by order.
  task_acceptances: defineTable({
    acceptance_id: v.string(),
    task_id: v.string(),
    review_decision_id: v.string(),
    evidence_draft_id: v.optional(v.string()),
    pi_user_id: v.id("users"),
    outcome: acceptanceOutcome,
    note: v.string(),
    // r-p1: the pi ratified a decision they recorded themselves
    self_decided: v.boolean(),
    // migration rows for tasks exported before the layer existed
    legacy: v.optional(v.boolean()),
    created_at: v.number(),
    acceptance_hash: v.optional(v.string()),
    // the place registry's site_id for the task, stamped on an accepted row
    // (outside acceptance_hash and the decision hash)
    site_registry_id: v.optional(v.string()),
  })
    .index("by_acceptance_id", ["acceptance_id"])
    .index("by_task", ["task_id"])
    .index("by_pi_time", ["pi_user_id", "created_at"])
    .index("by_outcome_time", ["outcome", "created_at"]),

  // community-use links (definition 0.1.7): one row per link of a parent
  // draft; the periods of the link carry its link_id. community_id is set
  // by a reviewer matching or recording the community, which never resets a
  // confirmation. convex has no unique indexes: the writing mutation keeps
  // (parent_draft_id, link_id) unique
  occupancy_links: defineTable({
    parent_draft_id: v.string(),
    task_id: v.string(),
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
    community_id: v.optional(v.string()),
    created_at: v.number(),
    updated_at: v.number(),
  })
    .index("by_parent", ["parent_draft_id"])
    .index("by_parent_link", ["parent_draft_id", "link_id"]),

  // a reviewer's bridge across years between two records of one community
  // (definition 0.1.7). active while its years equal a bridgeable gap the
  // derivation reports; stale, and shown to the reviewer, once they differ
  occupancy_bridges: defineTable({
    parent_draft_id: v.string(),
    task_id: v.string(),
    link_id: v.string(),
    from_year: v.number(),
    to_year: v.number(),
    gap_years: v.number(),
    reviewer_id: v.id("users"),
    note: v.string(),
    created_at: v.number(),
    definition_stamp: definitionStamp,
    status: occupancyBridgeStatus,
  })
    .index("by_parent", ["parent_draft_id"])
    .index("by_parent_status", ["parent_draft_id", "status"]),

  // the place registry (definition 0.1.7, line 107): site_id is the
  // place-of-worship identifier and the unit every count is taken over.
  // minted at pi acceptance; a map ref with no place yet becomes the
  // site_id, so published ids stay stable. never deleted or reused: a merge
  // or split retires the place and names its replacements
  places: defineTable({
    site_id: v.string(),
    status: placeStatus,
    replaced_by: v.array(v.string()),
    minted_from_task_id: v.string(),
    minted_acceptance_id: v.string(),
    // the identity basis of the decision the place was registered under:
    // a place another task registered as new at a shared point is not
    // joined by a same-place decision on that point
    minted_identity_decision: v.optional(v.string()),
    retired_by_acceptance_id: v.optional(v.string()),
    // the places retired into this one (by a merge or a split), so an
    // export holding only this place still records their retirement
    replaces: v.optional(v.array(v.string())),
    created_at: v.number(),
  })
    .index("by_site_id", ["site_id"])
    .index("by_minted_task", ["minted_from_task_id"]),

  // refs that resolve to a place: its tasks, osm objects, candidate ids and
  // source records. a ref may name several places (two chapels at one
  // hospital point), so by_ref is not unique
  place_refs: defineTable({
    site_id: v.string(),
    ref: v.string(),
    ref_kind: placeRefKind,
    created_at: v.number(),
  })
    .index("by_ref", ["ref"])
    .index("by_site_id", ["site_id"]),

  // the minimal communities registry (definition 0.1.7): id, type, names
  communities: defineTable({
    community_id: v.string(),
    community_type: communityType,
    name: v.string(),
    aliases: v.array(v.string()),
    created_by: v.id("users"),
    created_from_task_id: v.string(),
    created_at: v.number(),
  })
    .index("by_community_id", ["community_id"])
    .searchIndex("search_name", { searchField: "name" }),

  // each community's name and aliases, normalised (communities.ts,
  // normaliseCommunityName), so an exact name or alias is found by an index
  // whatever the community's age; written with the community
  community_name_keys: defineTable({
    name_key: v.string(),
    community_type: communityType,
    community_id: v.string(),
  })
    .index("by_key_and_type", ["name_key", "community_type"]),

  // typed, dated links between places written by an accepted review_v2
  // decision. every link reads from from_ref to to_ref (schemas/README.md)
  place_links: defineTable({
    place_link_id: v.string(),
    review_decision_id: v.string(),
    task_id: v.string(),
    from_ref: v.string(),
    to_ref: v.string(),
    link_type: placeLinkType,
    start: v.optional(functionChainDateInput),
    end: v.optional(functionChainDateInput),
    note: v.optional(v.string()),
    created_at: v.number(),
  })
    .index("by_task", ["task_id"])
    .index("by_to_ref", ["to_ref"])
    .index("by_review_decision_id", ["review_decision_id"]),

  // append-only AI review artifacts (docs/portal-claude-batch-review.md).
  // one row per (claim version, prompt version); re-reviews append with a
  // higher version, never overwrite. Advisory only: no function that
  // writes here may change tasks, drafts, or review decisions.
  agent_reviews: defineTable({
    agent_review_id: v.string(),
    task_id: v.string(),
    evidence_draft_id: v.string(),
    batch_id: v.string(),
    version: v.number(),
    recommendation: agentReviewRecommendation,
    reasoning: v.string(),
    sources_checked: v.array(agentSourceCheck),
    cultural_sensitivity: v.object({
      flagged: v.boolean(),
      basis: v.optional(v.string()),
    }),
    agent_name: v.string(),
    model_provider: v.string(),
    model_name: v.string(),
    source_check_model: v.optional(v.string()),
    prompt_version: v.string(),
    actor_user_id: v.id("users"),
    ai_generated: v.literal(true),
    created_at: v.number(),
  })
    .index("by_agent_review_id", ["agent_review_id"])
    .index("by_task", ["task_id"])
    .index("by_draft", ["evidence_draft_id"])
    .index("by_batch", ["batch_id"]),

  // run manifest per batch invocation: the ratified bulk-lane controls
  // (caps, trigger, counts) made inspectable.
  agent_review_batches: defineTable({
    batch_id: v.string(),
    trigger: v.union(v.literal("jb_cli"), v.literal("cron")),
    country_code: v.optional(v.string()),
    prompt_version: v.string(),
    model_name: v.string(),
    source_check_model: v.string(),
    max_items: v.number(),
    status: agentReviewBatchStatus,
    reviewed_count: v.number(),
    skipped_existing_count: v.number(),
    deferred_cultural_count: v.number(),
    failed_count: v.number(),
    error_notes: v.optional(v.array(v.string())),
    started_at: v.number(),
    completed_at: v.optional(v.number()),
  })
    .index("by_batch_id", ["batch_id"])
    .index("by_started", ["started_at"]),

  // append-only ai judgments at claim grain (docs/development/agent-judgments.md,
  // jb rulings r-j1 to r-j7, 2026-09-19). every ai lane writes here through
  // lib/agentJudgments.recordJudgments; the id is the sha256 of the hash
  // envelope, so a retried write collapses and a re-judgment appends with
  // parents. advisory only: no writer here may change a task, draft, or
  // review decision.
  agent_judgments: defineTable({
    judgment_id: v.string(),
    schema_version: judgmentSchemaVersion,
    subject_kind: judgmentSubjectKind,
    subject_ref: v.string(),
    judgment_kind: judgmentKind,
    // vocabulary fixed per judgment_kind by lib/agentJudgments.OUTCOMES_BY_KIND
    outcome: v.string(),
    facet: v.optional(v.string()),
    confidence: v.optional(judgmentConfidence),
    access_method: v.optional(judgmentAccessMethod),
    source_locator: v.optional(v.string()),
    basis_note: v.optional(v.string()),
    // the deterministic scorer's numbers and fired signals (agent-judgment.v1.1)
    score: v.optional(judgmentScore),
    judge: judgmentJudge,
    run: judgmentRun,
    context: judgmentContext,
    parents: v.array(v.string()),
    actor_user_id: v.id("users"),
    ai_generated: v.literal(true),
    created_at: v.number(),
  })
    .index("by_judgment_id", ["judgment_id"])
    // time follows the equality prefix so a bounded read can take the newest
    .index("by_subject", ["subject_ref", "created_at"])
    .index("by_task", ["context.task_id", "created_at"])
    .index("by_batch", ["run.batch_id", "created_at"])
    .index("by_prompt_version", ["judge.prompt_version", "created_at"])
    // one lane's revisions of one judgment on one subject, newest first: the
    // bounded parent lookup in lib/agentJudgments.recordJudgments
    .index("by_lineage", ["subject_ref", "judgment_kind", "judge.agent_name", "facet", "source_locator", "created_at"]),

  // what a person did with one judgment (r-j3): append-only, at claim grain.
  // review_decisions keeps its draft-level agent_review_id link and its hash
  // contracts untouched.
  judgment_dispositions: defineTable({
    disposition_id: v.string(),
    judgment_id: v.string(),
    reviewer_user_id: v.id("users"),
    disposition: judgmentDisposition,
    note: v.optional(v.string()),
    review_decision_id: v.optional(v.string()),
    created_at: v.number(),
  })
    .index("by_disposition_id", ["disposition_id"])
    .index("by_judgment", ["judgment_id", "created_at"])
    .index("by_reviewer_time", ["reviewer_user_id", "created_at"]),

  // Immutable, private copy of an internal research bundle. The bundle is a
  // receipt for human review, not an accepted evidence record.
  agent_intake_receipts: defineTable({
    receipt_id: v.string(),
    submission_key: v.string(),
    bundle_hash: v.string(),
    bundle_json: v.string(),
    task_id: v.string(),
    evidence_draft_id: v.string(),
    agent_review_id: v.string(),
    created_at: v.number(),
  })
    .index("by_submission_key", ["submission_key"])
    .index("by_bundle_hash", ["bundle_hash"])
    .index("by_receipt_id", ["receipt_id"]),

  // receipt for one archived agent-first-pass.v1 record
  // (docs/development/agent-first-passes.md).
  // the backend's copy of the exact archive bytes under the object-receipt.v1
  // contract (lib/objectReceipts): written once by
  // firstPassReceipts.ingestFirstPass, never patched, keyed by the sha256 of
  // the bytes. record_json stays until an independent copy verifies. the
  // index fields repeat what the record says so reviewers can find it; the
  // record itself remains provisional and grants nothing.
  agent_first_pass_receipts: defineTable({
    receipt_id: v.string(),
    receipt_contract: v.literal("object-receipt.v1"),
    record_hash: v.string(),
    record_json: v.string(),
    schema_version: v.literal("agent-first-pass.v1"),
    place_ref: v.string(),
    country_code: v.string(),
    outcome: v.union(v.literal("partial"), v.literal("blocked"), v.literal("researched")),
    stop_reason: v.string(),
    // predecessor records, each already holding a receipt for the same place
    parents: v.array(v.string()),
    record_created_at: v.string(),
    // the portal record the pass served, when the record names one
    task_id: v.optional(v.string()),
    evidence_draft_id: v.optional(v.string()),
    evidence_version_hash: v.optional(v.string()),
    assistance_request_id: v.optional(v.string()),
    agent_run_id: v.string(),
    model_requested: v.string(),
    model_reported: v.optional(v.string()),
    model_unreported_reason: v.optional(v.string()),
    // unknown or unmetered cost stays absent, never zero
    cost_usd: v.optional(v.number()),
    cost_basis: v.union(v.literal("tool_list_price"), v.literal("api_invoice"), v.literal("subscription_unmetered"), v.literal("unknown")),
    storage: objectStorage,
    // agent_judgments rows this record produced at ingest
    judgment_ids: v.array(v.string()),
    submitted_by: v.id("users"),
    created_at: v.number(),
  })
    .index("by_receipt_id", ["receipt_id"])
    .index("by_record_hash", ["record_hash"])
    .index("by_place", ["place_ref", "created_at"])
    .index("by_task", ["task_id", "created_at"]),

  // Provisional Bahamas inspection objects. Exact wire bytes and membership
  // are immutable; a new hash and explicit parents represent a revision.
  // These rows do not grant evidence, review, or release authority.
  inspection_object_receipts: defineTable({
    receipt_id: v.string(),
    receipt_contract: v.literal("object-receipt.v1"),
    object_hash: v.string(),
    object_json: v.string(),
    object_kind: v.union(v.literal("case"), v.literal("collection")),
    country_code: v.literal("bs"),
    logical_ref: v.string(),
    parents: v.array(v.string()),
    case_hashes: v.array(v.string()),
    storage: objectStorage,
    created_at: v.number(),
  })
    .index("by_object_hash", ["object_hash"])
    .index("by_receipt_id", ["receipt_id"])
    .index("by_logical_ref", ["object_kind", "logical_ref", "created_at"]),

  // immutable evidence versions (docs/development/content-addressed-review.md,
  // evidence-version.v1): one row per submission or correction of an
  // evidence record, written once by the server and never patched. the
  // envelope_json holds the canonical hash envelope; object_hash is the
  // sha256 object hash recomputable from it with the pow object command.
  // draft rows stay the mutable locator; a version is the scientific record
  evidence_versions: defineTable({
    object_hash: v.string(),
    hash_contract: v.literal("pow-object.v1"),
    object_type: v.literal("evidence_version"),
    schema_version: v.literal("evidence-version.v1"),
    logical_id: v.string(),
    task_id: v.string(),
    evidence_draft_id: v.string(),
    evidence_family_id: v.string(),
    version_index: v.number(),
    parent_object_hash: v.optional(v.string()),
    version_kind: evidenceVersionKind,
    // identity of the submitted content alone (evidence fields and period
    // set; no version position, actor, time, or lineage): an unchanged
    // resubmission has the same content hash
    content_hash: v.string(),
    // server-scoped idempotency key of the submission that created it, kept
    // on the version for the record; retries are answered from
    // evidence_submission_receipts, which also covers a token whose
    // submission received an existing version by content
    idempotency_key: v.optional(v.string()),
    created_by: v.id("users"),
    recorded_at: v.number(),
    envelope_json: v.string(),
  })
    .index("by_object_hash", ["object_hash"])
    .index("by_draft_version", ["evidence_draft_id", "version_index"])
    // deep-time stage 1: whether a submission route versioned a record
    // (lib/firstSubmission.ts)
    .index("by_draft_kind", ["evidence_draft_id", "version_kind"])
    .index("by_family_version", ["evidence_family_id", "version_index"])
    .index("by_task", ["task_id"]),

  // one caller's receipt for one submission token: which version the token
  // returned, to whom, for which row. written on every keyed call to
  // recordEvidenceVersion whether the version was created or an existing
  // one was returned, so a retry after later versions still answers with
  // the version the original submission received. separate from the
  // version rows, which are never patched
  evidence_submission_receipts: defineTable({
    // route-namespaced idempotency key (submit:, guided:, periods:, rapid:, ...)
    submission_key: v.string(),
    route: v.string(),
    task_id: v.string(),
    evidence_draft_id: v.string(),
    object_hash: v.string(),
    content_hash: v.string(),
    // whether this call created the version or received an existing one
    version_created: v.boolean(),
    created_by: v.id("users"),
    recorded_at: v.number(),
  })
    .index("by_submission_key", ["submission_key"])
    .index("by_draft", ["evidence_draft_id"])
    // deep-time stage 1: whether a submission route receipted a record
    // (lib/firstSubmission.ts)
    .index("by_draft_route", ["evidence_draft_id", "route"]),

  // append-only ledger of changes to a draft row's current version or
  // activity status (docs/development/evidence-versions.md, retirement and
  // restoration): a version_recorded row is written beside every
  // evidence_versions insert; superseded, withdrawn, and restored rows track
  // draft_status transitions that carry no new version. retired evidence
  // stays visible and restorable; this ledger is the record of who moved a
  // draft between active and retired, and why
  evidence_head_changes: defineTable({
    task_id: v.string(),
    evidence_draft_id: v.string(),
    change_kind: evidenceHeadChangeKind,
    // set for version_recorded: which kind of version this change recorded
    version_kind: v.optional(evidenceVersionKind),
    // the current version before and after the change; undefined either
    // side means a pre-contract row with no version at that point
    previous_object_hash: v.optional(v.string()),
    object_hash: v.optional(v.string()),
    // draft statuses either side of the change; set for status changes
    previous_status: v.optional(v.string()),
    new_status: v.optional(v.string()),
    changed_by: v.id("users"),
    reason: v.string(),
    recorded_at: v.number(),
  })
    .index("by_draft_time", ["evidence_draft_id", "recorded_at"])
    .index("by_task", ["task_id"]),

  // Immutable context captured when a batch reviewer inspected a version.
  review_snapshots: defineTable({
    snapshot_hash: v.string(),
    snapshot_json: v.string(),
    created_at: v.number(),
    reviewer_user_id: v.id("users"),
  })
    .index("by_hash", ["snapshot_hash"]),

  export_batches: defineTable({
    export_batch_id: v.string(),
    country_code: v.string(),
    // "full": the bundle carries the country's open cases (open_cases.jsonl)
    open_case_scope: v.optional(v.literal("full")),
    status: exportBatchStatus,
    created_by: v.id("users"),
    created_at: v.number(),
    frozen_at: v.optional(v.number()),
    exported_at: v.optional(v.number()),
    included_task_ids: v.array(v.string()),
    included_review_decision_ids: v.array(v.string()),
    // the pi acceptances the batch rests on (since 2026-09-04)
    included_acceptance_ids: v.optional(v.array(v.string())),
    schema_version: v.string(),
    export_format: exportFormat,
    output_manifest: v.optional(v.any()),
    pow_validation_status: v.optional(v.union(v.literal("not_run"), v.literal("passed"), v.literal("failed"))),
    notes: v.optional(v.string()),
    // frozen exports (docs/development/frozen-exports.md, D20 step two): an
    // in-flight freeze attempt, recorded so a second overlapping attempt or
    // a change mid-freeze is detected rather than silently overwritten
    pending_freeze: v.optional(
      v.object({
        attempt_id: v.string(),
        started_at: v.number(),
        started_by: v.id("users"),
        manifest: v.any(),
        // every object an attempt stored, recorded as it is stored, so an
        // attempt that dies mid-freeze leaves a trail; carried forward when
        // a later attempt replaces this one, and cleaned up (its blobs
        // deleted) when a later attempt commits or fails (pr l1)
        stored_objects: v.optional(v.array(storedObjectEntry)),
      }),
    ),
    // the most recent failed attempt, kept for operator visibility; cleared
    // by the next successful prepareFreeze that reaches the same batch
    last_freeze_failure: v.optional(
      v.object({
        attempt_id: v.string(),
        at: v.number(),
        reason: v.string(),
      }),
    ),
    freeze_completed_at: v.optional(v.number()),
    // the attempt whose completeFreeze committed the batch, so a retry of
    // that attempt (or the action's outcome probe after a lost response)
    // recognises its own commit instead of deleting the stored bytes
    frozen_by_attempt_id: v.optional(v.string()),
    bundle_contract: v.optional(v.string()),
    manifest_hash: v.optional(v.string()),
    // the stored, verified bytes of a frozen bundle: one entry per file,
    // including export_manifest.json. Present only once freezing completes;
    // stays on a withdrawn or superseded batch
    frozen_files: v.optional(
      v.array(
        v.object({
          filename: v.string(),
          storage_id: v.id("_storage"),
          sha256: v.string(),
          byte_length: v.number(),
          content_type: v.string(),
          // the stored encoding (pr l1, ruling 3): sha256 and byte_length
          // above keep describing the plain bytes; these describe the
          // stored gzip bytes and the codec that reproduces them. An entry
          // without `encoding` (frozen before pr l1) stores plain bytes
          encoding: v.optional(v.literal("gzip")),
          stored_sha256: v.optional(v.string()),
          stored_byte_length: v.optional(v.number()),
          codec: v.optional(codecRecord),
        }),
      ),
    ),
    withdrawn_at: v.optional(v.number()),
    withdrawn_by: v.optional(v.id("users")),
    withdrawal_reason: v.optional(v.string()),
    // the earlier frozen batch this one replaces (set at creation; the
    // earlier batch is marked superseded only once this one's freeze
    // completes) and, on the earlier batch itself, the back-reference
    supersedes_export_batch_id: v.optional(v.string()),
    superseded_by_export_batch_id: v.optional(v.string()),
    superseded_at: v.optional(v.number()),
    // budgeted composition (lean-storage brief section 3.1, pr l1): the run
    // that composed this batch, if any, and the estimate the budget was
    // applied to (plain bundle bytes; documents and index ranges the freeze
    // recheck and bundle build read)
    export_run_id: v.optional(v.string()),
    estimated_bytes: v.optional(v.number()),
    estimated_documents: v.optional(v.number()),
    estimated_index_ranges: v.optional(v.number()),
    // a draft replaced by a later composition takes status `archived`
    archived_at: v.optional(v.number()),
    archived_by: v.optional(v.id("users")),
    archived_reason: v.optional(v.string()),
  })
    .index("by_export_batch_id", ["export_batch_id"])
    .index("by_country_status", ["country_code", "status"])
    .index("by_created_time", ["created_at"])
    .index("by_export_run_status", ["export_run_id", "status"]),

  // an export run (lean-storage brief section 3.1, rulings 1 and 2, pr l1):
  // one composition of a country's pi_accepted tasks into budgeted draft
  // batches, then the scheduled chain that freezes them one per invocation.
  // Membership is captured at composition (export_run_members), so the
  // chain freezes exactly that set and a task accepted later waits for the
  // next run. The lease is the per-country run lock: one invocation holds
  // it for one composition step or one batch freeze, and a stopped run
  // resumes once it has expired.
  export_runs: defineTable({
    run_id: v.string(),
    country_code: v.string(),
    status: exportRunStatus,
    started_by: v.id("users"),
    started_at: v.number(),
    // composition progress: archiving (the drafts of the run this one
    // replaced), then estimating (tasks read through tasks.by_country_status
    // one paginated page per step, the page's task ids queued on the run and
    // the continuation cursor stored), then cutting (members cut into
    // batches in seq order)
    phase: v.union(v.literal("archiving"), v.literal("estimating"), v.literal("cutting"), v.literal("done")),
    replacing_run_id: v.optional(v.string()),
    archived_batch_count: v.optional(v.number()),
    candidate_cursor: v.optional(v.union(v.string(), v.null())),
    candidate_queue: v.optional(v.array(v.string())),
    candidates_done: v.optional(v.boolean()),
    next_member_seq: v.number(),
    cut_cursor_seq: v.optional(v.number()),
    member_count: v.number(),
    refused_count: v.number(),
    // the first refusals, for the curator to read; the full list is the
    // refused rows in export_run_members
    refusals: v.array(v.object({ task_id: v.string(), reason: v.string() })),
    batch_count: v.number(),
    frozen_batch_count: v.number(),
    estimated_bytes: v.number(),
    composed_at: v.optional(v.number()),
    // the curator whose authority the scheduled freeze chain acts under
    // (set when freezing starts or resumes) and who is recorded on events
    freeze_actor: v.optional(v.id("users")),
    freeze_started_at: v.optional(v.number()),
    lease: v.optional(
      v.object({
        holder: v.string(),
        expires_at: v.number(),
        export_batch_id: v.optional(v.string()),
      }),
    ),
    last_error: v.optional(
      v.object({ at: v.number(), reason: v.string(), export_batch_id: v.optional(v.string()) }),
    ),
    completed_at: v.optional(v.number()),
    replaced_by_run_id: v.optional(v.string()),
    replaced_at: v.optional(v.number()),
  })
    .index("by_run_id", ["run_id"])
    .index("by_country_started", ["country_code", "started_at"]),

  // one captured member of an export run: the task, the accepted decisions
  // and acceptances it contributes, the authority pins the freeze rechecks,
  // and the estimate the composer measured; or the reason it was refused
  export_run_members: defineTable({
    run_id: v.string(),
    seq: v.number(),
    task_id: v.string(),
    review_decision_ids: v.array(v.string()),
    acceptance_ids: v.array(v.string()),
    authority_review_decision_id: v.optional(v.string()),
    evidence_version_hash: v.optional(v.string()),
    review_snapshot_hash: v.optional(v.string()),
    estimated_bytes: v.number(),
    // the task's share of the batch row (its ids twice, its manifest hashes)
    estimated_row_bytes: v.number(),
    estimated_read_bytes: v.number(),
    estimated_documents: v.number(),
    estimated_index_ranges: v.number(),
    refusal: v.optional(v.string()),
    export_batch_id: v.optional(v.string()),
  })
    .index("by_run_seq", ["run_id", "seq"])
    .index("by_run_task", ["run_id", "task_id"])
    .index("by_export_batch", ["export_batch_id"]),

  // photo and document citations for a task's evidence: metadata only —
  // the bytes live in a private r2 bucket reached through short-lived
  // presigned urls minted per request by role-checked actions. review-tier
  // by ruling (2026-08-31): nothing here reaches a public surface. rows
  // are never hard-deleted; "removed" preserves the audit trail.
  evidence_attachments: defineTable({
    attachment_id: v.string(),
    task_id: v.string(),
    author_user_id: v.id("users"),
    author_role: projectRole,
    r2_key: v.string(),
    content_type: v.string(),
    byte_size: v.number(),
    caption: v.optional(v.string()),
    status: v.union(v.literal("pending"), v.literal("uploaded"), v.literal("removed")),
    created_at: v.number(),
    updated_at: v.number(),
  })
    .index("by_attachment_id", ["attachment_id"])
    .index("by_task_status", ["task_id", "status"])
    .index("by_author_time", ["author_user_id", "created_at"]),

  // one record for every change (portal climb, lane 0): a proposed change to
  // one place with its reasons, its checklist and its decision. five states;
  // every move is an appended row in place_change_events. a tile place is
  // keyed "osm:<id>", a task's place "task:<task_id>", a new place "new"
  place_changes: defineTable({
    change_serial: v.number(),
    content_hash: v.string(),
    submission_key: v.string(),
    place_key: v.string(),
    place_label: v.optional(v.string()),
    country_code: v.optional(v.string()),
    location: v.optional(v.object({ lat: v.number(), lon: v.number() })),
    base_version: v.string(),
    author_user_id: v.id("users"),
    author_kind: v.union(v.literal("import"), v.literal("ra"), v.literal("reviewer")),
    basis: v.optional(v.string()),
    proposal: v.array(v.object({ facet: v.string(), value: v.string(), reason: v.string(), evidence: v.optional(v.array(v.string())), was: v.optional(v.string()) })),
    source_claim: v.optional(v.any()),
    checklist: v.array(v.object({
      check: v.string(),
      result: v.union(v.literal("pass"), v.literal("fail"), v.literal("flag"), v.literal("not_checked")),
      by: v.string(),
      at: v.number(),
      note: v.optional(v.string()),
      override: v.optional(v.object({ reason: v.string(), by: v.string(), at: v.number() })),
      // a model's judgement of this check, read only with the place's toggle on (convex/judgements.ts)
      model: modelJudgementField,
    })),
    // a correction after release names the released change it corrects
    corrects: v.optional(v.number()),
    // a reviewer's confirmation of the names a person typed, as shown (b1,
    // convex/lib/placeNames.ts): valid only for the names it hashes
    name_confirmed: v.optional(v.object({ by: v.id("users"), at: v.number(), names_hash: v.string() })),
    // a new place's 0.01-degree grid cell, for the duplicate check
    grid_cell: v.optional(v.string()),
    // an import's batch and its own row reference
    import_batch_id: v.optional(v.string()),
    client_row_id: v.optional(v.string()),
    // a revision names the author's open change it replaces (that one is withdrawn)
    revises: v.optional(v.number()),
    // a new place's identifier, minted at its first release (place_identifiers)
    place_id: v.optional(v.string()),
    // an open change a later release on its place overtook (counted as blocked)
    stale: v.optional(v.boolean()),
    // the queue counter the change is counted under ("<state>:<lane>" or
    // "open:blocked"), kept with the counters so "cannot be accepted yet" pages by index
    count_key: v.optional(v.string()),
    lane: v.number(),
    state: v.union(v.literal("open"), v.literal("accepted"), v.literal("released"), v.literal("declined"), v.literal("withdrawn")),
    // on_rules: accepted by the lead's batch release on the rules alone (an import
    // from a signed-off source), so the change stays "not yet reviewed"
    // returned: the lead marked it wrong in a batch's sample, so it went back to
    // its lane as open (outcome "returned"); withheld: the lead withheld a lane-3
    // change one by one (outcome "declined")
    decision: v.optional(v.object({ outcome: v.string(), by: v.id("users"), at: v.number(), note: v.string(), decision_hash: v.string(), on_rules: v.optional(v.object({ batch_id: v.string(), source: v.string(), signoff_hash: v.string() })), returned: v.optional(v.object({ batch_id: v.string() })), withheld: v.optional(v.boolean()) })),
    // generalised: a lane-3 change released at a stated precision; only that location leaves the backend
    release: v.optional(v.object({ by: v.id("users"), at: v.number(), note: v.string(), release_hash: v.string(), place_version: v.string(), batch_id: v.optional(v.string()), bundle_id: v.optional(v.string()), generalised: v.optional(v.object({ precision: v.string(), location: v.object({ lat: v.number(), lon: v.number() }) })) })),
    created_at: v.number(),
    updated_at: v.number(),
  })
    .index("by_serial", ["change_serial"])
    .index("by_submission_key", ["submission_key"])
    .index("by_content_hash", ["content_hash"])
    .index("by_place_key", ["place_key"])
    .index("by_state", ["state"])
    .index("by_state_lane", ["state", "lane"])
    .index("by_author", ["author_user_id"])
    .index("by_grid_cell", ["grid_cell"])
    .index("by_import_batch", ["import_batch_id"])
    .index("by_state_place_key", ["state", "place_key"])
    .index("by_author_state", ["author_user_id", "state"])
    .index("by_count_key", ["count_key"]),


  // open cases (docs/development/open-cases.md): a lead or a nomination not
  // yet checked. the public reads a case only through openCases.inBounds,
  // which serves the allowed keys of a case that passes the current screen
  open_cases: defineTable({
    case_serial: v.number(),
    origin: v.union(v.literal("lead"), v.literal("nomination")),
    // a nomination by an invited account through placeChanges.propose names its change
    change_serial: v.optional(v.number()),
    // a hash of the nominator's sign-in identity; never published
    nominator_key: v.optional(v.string()),
    author_user_id: v.optional(v.id("users")),
    submission_key: v.string(),
    name: v.string(),
    area_label: v.optional(v.string()),
    tradition: v.string(),
    country_code: v.string(),
    location: v.object({ lat: v.number(), lon: v.number() }),
    location_precision: v.union(v.literal("exact"), v.literal("street"), v.literal("area"), v.literal("reviewer_placed")),
    radius_m: v.number(),
    placement: v.object({ method: v.string(), by: v.string(), at: v.number(), source: v.string(), street_source: v.optional(v.string()) }),
    venue_type: v.optional(v.string()),
    source_withholds: v.optional(v.boolean()),
    sensitivity_queue: v.optional(v.string()),
    worship_prohibited: v.optional(v.boolean()),
    source_ref: v.optional(v.string()),
    reasons: v.array(v.string()),
    // unverified, uncertain or historic (lib/openCaseContract.ts); a row
    // written before the field reads as unverified
    status: v.optional(v.union(v.literal("unverified"), v.literal("uncertain"), v.literal("historic"))),
    // the open case a nomination helps place, from "Can you help?" on its card
    helps_case_serial: v.optional(v.number()),
    // structured: a key from the credit table (lib/openCaseContract.ts) for a
    // source; the public label is read from the table. label is kept only so
    // rows written before the table stay valid, and is never published
    credit: v.object({ kind: v.union(v.literal("source"), v.literal("contributor"), v.literal("anonymous")), key: v.optional(v.union(v.string(), v.null())), label: v.optional(v.union(v.string(), v.null())) }),
    screen: v.object({ version: v.string(), outcome: v.string(), codes: v.array(v.string()), at: v.number() }),
    // open: public when its screen passes; held: waiting for a reviewer (the
    // screen held it, or its account is at the cap); hidden: a signed-in
    // report hid it pending review; settled: a reviewer settled it
    state: v.union(v.literal("open"), v.literal("held"), v.literal("hidden"), v.literal("settled")),
    hold: v.optional(v.string()),
    settled: v.optional(v.object({ outcome: v.string(), by: v.id("users"), at: v.number() })),
    created_at: v.number(),
    updated_at: v.number(),
  })
    .index("by_serial", ["case_serial"])
    .index("by_state", ["state"])
    .index("by_submission_key", ["submission_key"])
    .index("by_nominator_state", ["nominator_key", "state"])
    .index("by_source_ref", ["source_ref"])
    .index("by_change_serial", ["change_serial"]),

  // reports on an open case: signed in, the case is hidden pending review;
  // signed out, the report only queues
  open_case_reports: defineTable({
    case_serial: v.number(),
    reporter_key: v.optional(v.string()),
    signed_in: v.boolean(),
    reason: v.string(),
    state: v.union(v.literal("queued"), v.literal("resolved")),
    resolved: v.optional(v.object({ outcome: v.string(), by: v.id("users"), at: v.number() })),
    created_at: v.number(),
  })
    .index("by_state", ["state"])
    .index("by_case", ["case_serial"]),

  // a community's request to mask, jitter or remove a place; a reviewer
  // applies it, and an applied request holds on every path
  open_case_requests: defineTable({
    case_serial: v.optional(v.number()),
    source_ref: v.optional(v.string()),
    kind: v.union(v.literal("mask"), v.literal("jitter"), v.literal("remove")),
    requester_key: v.optional(v.string()),
    state: v.union(v.literal("queued"), v.literal("applied"), v.literal("declined")),
    decided: v.optional(v.object({ by: v.id("users"), at: v.number() })),
    created_at: v.number(),
  })
    .index("by_state", ["state"])
    .index("by_case", ["case_serial"])
    .index("by_source_ref", ["source_ref"]),

  // exact queue counts at any size: one row for each "<state>:<lane>" (and
  // "open:blocked"), moved in the same transaction as the change it counts
  place_change_counts: defineTable({ key: v.string(), n: v.number() }).index("by_key", ["key"]),

  // the registry of place identifiers (NZ-48-27-03914): minted by the backend
  // alone at a new place's first release, appended and never reused
  place_identifiers: defineTable({
    place_id: v.string(),
    place_key: v.string(),
    change_serial: v.number(),
    country_code: v.string(),
    minted_by: v.id("users"),
    minted_at: v.number(),
  })
    .index("by_place_id", ["place_id"])
    .index("by_place_key", ["place_key"]),

  // a batch release by the lead: the accepted lane-1 changes pinned with the
  // versions shown, the random sample drawn for the spot check, and, once
  // released, the verdicts and the bundle, so a retry returns the first result
  place_change_releases: defineTable({
    batch_id: v.string(),
    lane: v.number(),
    prepared_by: v.id("users"),
    prepared_at: v.number(),
    // on_rules: an open import from a signed-off source, released on the rules alone
    pinned: v.array(v.object({ serial: v.number(), content_hash: v.string(), base_version: v.string(), on_rules: v.optional(v.boolean()) })),
    sample: v.array(v.number()),
    // the seed the sample was drawn from (convex/lib/placeChangeRelease.ts)
    sample_seed: v.optional(v.string()),
    released: v.optional(v.object({
      by: v.id("users"),
      at: v.number(),
      serials: v.array(v.number()),
      verdicts: v.array(v.object({ serial: v.number(), verdict: v.string() })),
      bundle_id: v.string(),
      manifest_hash: v.string(),
      // the sampled changes the lead marked wrong, returned to their lanes
      returned: v.optional(v.array(v.number())),
    })),
    // a release in steps under way (b2): the lead's one action, then check,
    // release and freeze steps scheduled one after another; refused when a
    // pin moved or a sign-off was withdrawn before anything was released
    releasing: v.optional(v.object({
      by: v.id("users"),
      at: v.number(),
      note: v.string(),
      verdicts: v.array(v.object({ serial: v.number(), verdict: v.string() })),
      phase: v.union(v.literal("check"), v.literal("release"), v.literal("freeze"), v.literal("seal"), v.literal("done")),
      cursor: v.number(),
      released: v.number(),
      returned: v.array(v.number()),
      // pins moved by someone between the check and their page's release: left as they are
      skipped: v.optional(v.array(v.number())),
      // how many were accepted on the rules (imports from a signed-off source)
      on_rules: v.optional(v.number()),
      // the released serials and their countries, for the bundle's manifest
      released_serials: v.optional(v.array(v.number())),
      countries: v.optional(v.array(v.string())),
      // the bundle file's hash so far, and its next chunk (convex/lib/sha256Stream.ts)
      sha: v.optional(v.object({ h: v.array(v.number()), pending: v.string(), length: v.number() })),
      chunk_seq: v.optional(v.number()),
      refused: v.optional(v.string()),
      // the reviewers' organisation the lead's sign-in came through, when workos
      org_id: v.optional(v.string()),
      // why the steps stopped releasing before the end (the lead's role or
      // organisation no longer held); what was released is still bundled
      stopped: v.optional(v.string()),
    })),
  }).index("by_batch_id", ["batch_id"]),

  // the lead's sign-off of an import source, once: appended and never edited.
  // an open import from this source whose every check passes and whose claim
  // names the same licence and attribution may enter the lead's lane-1 batch
  // without a reviewer's acceptance, and is released as "not yet reviewed"
  place_change_source_signoffs: defineTable({
    source: v.string(),
    licence: v.string(),
    attribution: v.string(),
    by: v.id("users"),
    at: v.number(),
    note: v.string(),
    signoff_hash: v.string(),
    // a withdrawal (b4, appended since the round-5 repair): a later row naming
    // the sign-off it withdraws by that row's signoff_hash, the lead's reason as
    // its note. the earlier row is never edited; signing the source off again
    // makes a new sign-off row (convex/lib/signoffs.ts)
    withdraws: v.optional(v.string()),
    // the withdrawal as a rounds-4/5 build patched it onto the sign-off row;
    // read for history, never written
    withdrawn: v.optional(v.object({ by: v.id("users"), at: v.number(), reason: v.string() })),
  }).index("by_source", ["source"]),

  place_change_events: defineTable({
    change_serial: v.number(),
    kind: v.union(v.literal("opened"), v.literal("accepted"), v.literal("declined"), v.literal("released"), v.literal("withdrawn"), v.literal("returned")),
    actor_user_id: v.id("users"),
    actor_role: v.string(),
    at: v.number(),
    note: v.optional(v.string()),
    event_hash: v.string(),
  }).index("by_change", ["change_serial"]),

  // the frozen export bundle each release by the lead ends in
  // (convex/lib/placeChangeBundle.ts): the exact text of every file, kept
  // unchanged once written
  place_change_bundles: defineTable({
    bundle_id: v.string(),
    change_serials: v.array(v.number()),
    released_by: v.id("users"),
    frozen_at: v.number(),
    manifest_hash: v.string(),
    // older bundles hold their files here; a chunked bundle holds them in
    // place_change_bundle_chunks, so no row nears the document size limit
    files: v.optional(v.array(v.object({ filename: v.string(), content_type: v.string(), text: v.string() }))),
    chunked: v.optional(v.boolean()),
  }).index("by_bundle_id", ["bundle_id"]),

  // the rows of a batch released in steps, staged a page at a time until the
  // last step freezes them into one bundle (b2); deleted then
  place_change_bundle_parts: defineTable({
    bundle_id: v.string(),
    seq: v.number(),
    text: v.string(),
    serials: v.array(v.number()),
    countries: v.array(v.string()),
  }).index("by_bundle", ["bundle_id", "seq"]),

  place_change_bundle_chunks: defineTable({
    bundle_id: v.string(),
    filename: v.string(),
    content_type: v.string(),
    seq: v.number(),
    text: v.string(),
  }).index("by_bundle", ["bundle_id", "filename", "seq"]),

  // a contributor's choice of how their own page shows them (round 5, a1):
  // their pseudonym shown or hidden. a display setting, not a change
  place_change_contributors: defineTable({
    user_id: v.id("users"),
    display: v.union(v.literal("shown"), v.literal("hidden")),
    at: v.number(),
  }).index("by_user", ["user_id"]),

  // the model toggle of each place and each model reading (convex/lib/judgements.ts)
  ...judgementTables,


  // batch review on the preview (docs/development/batch-review.md): frozen
  // review batches, their redacted cards and one append-only hash chain of
  // entries per batch. new tables only; decisions return to the batch's own
  // decision record through a private tool
  batch_review_batches: defineTable({
    batch_id: v.string(),
    source_id: v.string(),
    label: v.string(),
    manifest_hash: v.string(),
    screen_code: batchReviewScreenCode,
    card_count: v.number(),
    licence: batchReviewLicence,
    review_location: batchReviewLocation,
    prior_draws: v.number(),
    policy: batchReviewPolicy,
    hold: v.union(v.null(), v.object({ reason: v.string(), entry_hash: v.string(), at: v.number(), actor: batchReviewActor })),
    signoff: v.union(v.null(), v.object({ entry_hash: v.string(), at: v.number(), draw: v.number() })),
    imported_at: v.union(v.number(), v.null()),
    import_digest: v.string(),
    head_hash: v.union(v.string(), v.null()),
    entry_count: v.number(),
    counts: v.object({ needs_you: v.number(), ready: v.number(), other: v.number(), decided: v.number(), later: v.number() }),
  }).index("by_batch_id", ["batch_id"]),

  batch_review_cards: defineTable({
    batch_id: v.string(),
    candidate_ref: v.string(),
    seq: v.number(),
    card_hash: v.string(),
    preview_card_digest: v.string(),
    card: batchReviewCard,
    group: batchReviewGroup,
    flags: v.array(v.string()),
    holds: v.array(v.string()),
    needs_evidence_on_yes: v.boolean(),
    release_on_yes: v.boolean(),
    sample: batchReviewSample,
    policy: batchReviewCardPolicy,
    // the card's standing state, kept from its entries
    decided: v.union(batchReviewDisposition, v.null()),
    standing_hash: v.union(v.string(), v.null()),
    later: v.boolean(),
  })
    .index("by_batch_ref", ["batch_id", "candidate_ref"])
    .index("by_batch_seq", ["batch_id", "seq"])
    .index("by_batch_sample", ["batch_id", "sample"]),

  batch_review_entries: defineTable({
    batch_id: v.string(),
    seq: v.number(),
    candidate_ref: v.union(v.string(), v.null()),
    kind: batchReviewKind,
    payload: v.any(),
    parent_hash: v.union(v.string(), v.null()),
    entry_hash: v.string(),
    actor: batchReviewActor,
    at: v.number(),
    client_key: v.union(v.string(), v.null()),
    // the request the client key first named, so a repeat is recognised
    request_hash: v.union(v.string(), v.null()),
  })
    .index("by_batch_seq", ["batch_id", "seq"])
    .index("by_batch_card", ["batch_id", "candidate_ref", "seq"])
    .index("by_batch_client_key", ["batch_id", "client_key"])
    .index("by_entry_hash", ["entry_hash"]),

  // shared source register: one row per reusable source (a phonebook pdf, a
  // directory), cited from many drafts by source_id while the drafts keep
  // their denormalised source strings as at-submission snapshots. jb rulings
  // 2026-09-01: any collaborator may create a row, creation is identified,
  // and rows are visible to all collaborators. rows are never hard-deleted;
  // "merged"/"retired" preserve the audit trail.
  sources: defineTable({
    source_id: v.string(),
    country_code: v.optional(v.string()),
    source_type: v.string(),
    title: v.string(),
    title_key: v.string(),
    provider: v.optional(v.string()),
    url: v.optional(v.string()),
    archive_ref: v.optional(v.string()),
    licence: v.optional(v.string()),
    publication_date: v.optional(v.string()),
    consulted_date: v.optional(v.string()),
    access_limits: v.optional(v.string()),
    notes: v.optional(v.string()),
    status: v.union(v.literal("active"), v.literal("merged"), v.literal("retired")),
    merged_into_source_id: v.optional(v.string()),
    created_by: v.id("users"),
    created_at: v.number(),
    updated_at: v.number(),
  })
    .index("by_source_id", ["source_id"])
    .index("by_title_key", ["title_key"])
    .index("by_country_status", ["country_code", "status"])
    .searchIndex("search_title", {
      searchField: "title",
      filterFields: ["status", "country_code"],
    }),
});
