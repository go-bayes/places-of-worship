// occupancy_v1: one segment of a place of worship's history — a period with
// uncertainty at one location with uncertainty — and the derivation of
// per-census-year presence and location from a set of segments. contract
// and rules per docs/development/occupancy-build-brief-2026-09-02.md,
// implementing the ruled temporal plan (jb 2026-08-31) with location added
// (jb 2026-09-02). derived values are proposals: they reach the observed
// vocabulary only through reviewer confirmation in convex/occupancies.ts.
import { partialDateLower, partialDateUpper } from "./historicalClaims.ts";
import { DEFAULT_DATE_FLOOR_YEAR } from "./countryYears.ts";
import { assertConfirmedDates, assertHistoricalDate, type ConfirmedDate } from "./partialDates.ts";
import { assertLocationAssertion, type LocationAssertionInput } from "./locationAssertions.ts";
import { canonicalJson, sha256 } from "./sha256.ts";
import {
  DECISION_DEFAULTS,
  enabledProposedRules,
  isProposedRuleEnabled,
  PROPOSED_RULES,
  type ProposedRules,
} from "./definitionRules.ts";
import {
  LEGACY_LINK_KEY,
  linkKeyOf,
  type ActiveBridge,
  type Bridgeable,
  type CardKind,
  type Coverage,
  type DeriveLinkYearFn,
  type DeriveLinkYearInput,
  type EstablishedBasis,
  type LinkYearResult,
  type LinkYearStatus,
  type Occurrence,
  type RollUpPlaceYearFn,
  type SegmentClassFn,
  type SiteClaim,
  type SourceKind,
  type TemporalRelation,
  type TemporalRelationFn,
} from "./portalContracts.ts";

export const OCCUPANCY_CONTRACT = "occupancy_v1";
export const OCCUPANCY_CONTRACT_V2 = "occupancy_v2";
// v2 (pr-f): rule 11 intermittent_use reads use_frequency (ruling r-f1)
// v3 (r-f1', jb 2026-09-03): presence stays epistemic — annual or occasional
// use derives present with use_level "intermittent"; only an uncertain
// frequency derives uncertain. rarity can be the significance; certainty
// about rare use is still certainty
// v4 (definition 0.1.7): each community-use link is derived on its own,
// then rolled up to the place; years no source covers are unknown; known
// boundary years of established worship are in use; reviewers may bridge
// the gap between two records of one community
// v5 (definition 0.1.7, line 33 ruled): with no link in use, the place
// roll-up reads site not-in-use evidence before an uncertain link (switch
// link_rollup_not_in_use_before_uncertain on); every other rule as in v4
export const OCCUPANCY_DERIVATION_VERSION = "occupancy_derivation_v5";
export const OCCUPANCY_DERIVATION_VERSION_V4 = "occupancy_derivation_v4";
export const OCCUPANCY_DERIVATION_VERSION_V3 = "occupancy_derivation_v3";
// the switches as v4 held them, for the migration guard's v4 hash
export const PROPOSED_RULES_V4: ProposedRules = Object.freeze({ link_rollup_not_in_use_before_uncertain: false });

// Period dates are interpreted against the evidence they describe. The
// recorded date is only a legacy fallback for parents that predate that field.
export function occupancyReferenceDate(parentEvidenceDate: string | undefined, recordedAt: number): string {
  return parentEvidenceDate?.trim() || new Date(recordedAt).toISOString().slice(0, 10);
}

export type StartMode = "known" | "between" | "by" | "unknown";
export type EndMode = "still_active" | "known" | "between" | "after" | "unknown";
// arrival_stated and departure_stated are occupancy_v2 bases (definition
// 0.1.7); the v1 checks below refuse them on a v1 period
export type StartBasis = "founding_stated" | "reopening_stated" | "organisation_founded" | "building_dedication" | "first_seen_only" | "unknown" | "arrival_stated";
export type EndBasis = "closure_stated" | "last_seen_only" | "unknown" | "departure_stated";
// definition 0.1.6 (2026-09-22): "relocated" is a move to a distinct
// property, which ends this place at its site and starts a new place with
// its own identifier, linked here by successor_site_id; "moved_within_site"
// is a building shifted within its own site or parcel, which stays the same
// place and continues in the next period at the new position
export type EndReason = "closed" | "relocated" | "moved_within_site" | "demolished" | "use_changed" | "desacralised" | "unknown";
// on_occasion_of_need and not_stated are occupancy_v2 frequencies (definition
// 0.1.7); USE_FREQUENCIES below stays the v1 list
export type UseFrequency = "regular" | "monthly" | "several_times_a_year" | "annual" | "occasional" | "uncertain" | "on_occasion_of_need" | "not_stated";
// ruling r-f1: these frequencies count as in use for the census derivation;
// annual, occasional, and uncertain derive uncertain (rule 11)
export const IN_USE_FREQUENCIES: ReadonlySet<UseFrequency> = new Set<UseFrequency>(["regular", "monthly", "several_times_a_year"]);
// the level of use a present census year carries (r-f1'): regular from
// regular, monthly, or several-times-a-year use; intermittent from annual
// or occasional use; none when the frequency was not stated (an unstated
// frequency asserts nothing — every pr-e and woodberry period is here) or
// is uncertain (which derives an uncertain presence instead)
// definition 0.1.7 adds on_occasion_of_need and not_stated, which only the
// v4 derivation gives
export type UseLevel = "regular" | "intermittent" | "on_occasion_of_need" | "not_stated";
export const INTERMITTENT_FREQUENCIES: ReadonlySet<UseFrequency> = new Set<UseFrequency>(["annual", "occasional"]);
export function useLevelFor(frequency: UseFrequency | undefined): UseLevel | undefined {
  if (frequency === undefined) return undefined;
  if (IN_USE_FREQUENCIES.has(frequency)) return "regular";
  if (INTERMITTENT_FREQUENCIES.has(frequency)) return "intermittent";
  return undefined;
}
export const USE_FREQUENCIES: readonly UseFrequency[] = ["regular", "monthly", "several_times_a_year", "annual", "occasional", "uncertain"];
// occupancy_v2 (definition 0.1.7): uncertain is no longer offered
export const USE_FREQUENCIES_V2: readonly UseFrequency[] = ["regular", "monthly", "several_times_a_year", "annual", "occasional", "on_occasion_of_need", "not_stated"];
const V2_ONLY_START_BASES: ReadonlySet<StartBasis> = new Set<StartBasis>(["arrival_stated"]);
const V2_ONLY_END_BASES: ReadonlySet<EndBasis> = new Set<EndBasis>(["departure_stated"]);
export type DatePrecision = "day" | "month" | "year" | "bounded" | "unknown";
export type LocationRelation = "same_as_task_point" | "distinct";

// occupancy_v2 period fields (convex/model.ts); absent on v1 segments
export type OccupancyV2Fields = {
  link_id?: string;
  card_kind?: CardKind;
  occurrence?: Occurrence;
  established_basis?: EstablishedBasis[];
  coverage?: Coverage;
  source_kind?: SourceKind;
};

export type OccupancySegmentInput = OccupancyV2Fields & {
  contract_version: "occupancy_v1" | "occupancy_v2";
  second_source_reference?: string;
  segment_index: number;
  start_mode: StartMode;
  start_date?: string;
  start_not_earlier_than?: string;
  start_not_later_than?: string;
  start_basis: StartBasis;
  end_mode: EndMode;
  end_date?: string;
  end_not_earlier_than?: string;
  end_not_later_than?: string;
  end_basis: EndBasis;
  end_reason?: EndReason;
  still_active_asof?: string;
  successor_site_id?: string;
  use_frequency?: UseFrequency;
  location_relation: LocationRelation;
  location?: LocationAssertionInput;
  confidence: "high" | "moderate" | "low" | "uncertain";
  confidence_basis: string;
  source_basis: "inscription_or_document_observed" | "local_investigator_account" | "named_public_source" | "other" | "community_own_account";
  source_title: string;
  source_reference?: string;
  source_account: string;
  uncertainty_note?: string;
  privacy_flag: string;
  confirmed_dates?: ConfirmedDate[];
};

// the stored, self-contained segment the derivation consumes. the v2
// fields, the contract version and the source reference are optional so
// every v1 caller still builds one; derivation v4 reads them
export type OccupancySegment = OccupancyV2Fields & {
  contract_version?: "occupancy_v1" | "occupancy_v2";
  source_reference?: string;
  // the source title and reference tell two records' sources apart, which
  // a bridge needs
  source_title?: string;
  occupancy_id: string;
  segment_index: number;
  start_mode: StartMode;
  start_date?: string;
  start_not_earlier_than?: string;
  start_not_later_than?: string;
  start_basis: StartBasis;
  end_mode: EndMode;
  end_date?: string;
  end_not_earlier_than?: string;
  end_not_later_than?: string;
  end_basis: EndBasis;
  end_reason?: EndReason;
  still_active_asof?: string;
  use_frequency?: UseFrequency;
  latitude: number;
  longitude: number;
  location_mode: "building_identified" | "approximate_area";
  location_basis: string;
  uncertainty_radius_m?: number;
};

const MAX_TEXT = 2_000;
const MAX_SUCCESSOR_ID = 200;
const MIN_UNCERTAINTY_NOTE = 12;

function blank(value: string | undefined): boolean {
  return value === undefined || value.trim() === "";
}

function assertPartialDate(
  label: string,
  value: string | undefined,
  referenceDate: string,
  floorYear: number,
  confirmed: readonly ConfirmedDate[] | undefined,
): string {
  const text = (value ?? "").trim();
  assertHistoricalDate(label, text, floorYear, confirmed);
  if (partialDateLower(text) > partialDateUpper(referenceDate)) {
    throw new Error(`${label} cannot be later than the evidence reference date (${referenceDate}).`);
  }
  return text;
}

function assertAbsent(label: string, value: string | undefined, why: string): void {
  if (!blank(value)) {
    throw new Error(`${label} must be blank ${why}.`);
  }
}

export function datePrecision(value: string | undefined): DatePrecision {
  if (blank(value)) return "unknown";
  const text = (value ?? "").trim();
  if (/^\d{4}$/.test(text)) return "year";
  if (/^\d{4}-\d{2}$/.test(text)) return "month";
  return "day";
}

export function startPrecision(segment: Pick<OccupancySegmentInput, "start_mode" | "start_date">): DatePrecision {
  if (segment.start_mode === "known") return datePrecision(segment.start_date);
  if (segment.start_mode === "unknown") return "unknown";
  return "bounded";
}

export function endPrecision(segment: Pick<OccupancySegmentInput, "end_mode" | "end_date">): DatePrecision {
  if (segment.end_mode === "known") return datePrecision(segment.end_date);
  if (segment.end_mode === "unknown" || segment.end_mode === "still_active") return "unknown";
  return "bounded";
}

// validates one segment's own fields against the parent evidence date
export function assertOccupancySegment(
  segment: OccupancySegmentInput,
  referenceDate: string,
  floorYear: number = DEFAULT_DATE_FLOOR_YEAR,
): void {
  if (segment.contract_version !== OCCUPANCY_CONTRACT && segment.contract_version !== OCCUPANCY_CONTRACT_V2) {
    throw new Error("Unsupported occupancy contract version.");
  }
  const v2 = segment.contract_version === OCCUPANCY_CONTRACT_V2;
  if (!Number.isInteger(segment.segment_index) || segment.segment_index < 0) {
    throw new Error("Each period needs a non-negative segment index.");
  }
  const s = segment;
  assertConfirmedDates(s.confirmed_dates, [
    s.start_date, s.start_not_earlier_than, s.start_not_later_than,
    s.end_date, s.end_not_earlier_than, s.end_not_later_than, s.still_active_asof,
  ]);
  const checkDate = (label: string, value: string | undefined) =>
    assertPartialDate(label, value, referenceDate, floorYear, s.confirmed_dates);
  // start
  switch (s.start_mode) {
    case "known":
      checkDate("The start date", s.start_date);
      assertAbsent("The start bounds", s.start_not_earlier_than, "when the start date is known");
      assertAbsent("The start bounds", s.start_not_later_than, "when the start date is known");
      break;
    case "between":
      checkDate("The earliest possible start", s.start_not_earlier_than);
      checkDate("The latest possible start", s.start_not_later_than);
      if (partialDateLower(s.start_not_earlier_than!.trim()) > partialDateUpper(s.start_not_later_than!.trim())) {
        throw new Error("The earliest possible start must not be after the latest possible start.");
      }
      assertAbsent("The start date", s.start_date, "when the start is given as bounds");
      break;
    case "by":
      checkDate("The latest possible start", s.start_not_later_than);
      assertAbsent("The start date", s.start_date, "when the start is given as a latest date");
      assertAbsent("The earliest possible start", s.start_not_earlier_than, "when the start is given as a latest date");
      break;
    case "unknown":
      assertAbsent("The start date", s.start_date, "when the start is unknown");
      assertAbsent("The start bounds", s.start_not_earlier_than, "when the start is unknown");
      assertAbsent("The start bounds", s.start_not_later_than, "when the start is unknown");
      break;
    default:
      throw new Error("Choose how the start of the period is known.");
  }
  // basis asymmetry: a dated basis needs a date; an undated start has no basis
  if (s.start_mode === "unknown" && s.start_basis !== "unknown") {
    throw new Error("An unknown start cannot carry a start basis; record it as unknown.");
  }
  if (s.start_mode !== "unknown" && s.start_basis === "unknown") {
    throw new Error(v2
      ? "A dated start needs its basis: founding stated, reopening stated, the community began worshipping here, organisation founded, building dedication, or first seen only."
      : "A dated start needs its basis: founding stated, reopening stated, organisation founded, building dedication, or first seen only.");
  }
  if (!v2 && V2_ONLY_START_BASES.has(s.start_basis)) {
    throw new Error("\"The community began worshipping here\" is an occupancy_v2 start basis; send the period as occupancy_v2.");
  }
  // end
  switch (s.end_mode) {
    case "still_active":
      checkDate("The still-active date", s.still_active_asof);
      assertAbsent("The end date", s.end_date, "while the place is still active");
      assertAbsent("The end bounds", s.end_not_earlier_than, "while the place is still active");
      assertAbsent("The end bounds", s.end_not_later_than, "while the place is still active");
      if (s.end_reason !== undefined) {
        throw new Error("A still-active period has no end reason.");
      }
      if (!blank(s.successor_site_id)) {
        throw new Error("A still-active period has no successor identifier.");
      }
      break;
    case "known":
      checkDate("The end date", s.end_date);
      assertAbsent("The end bounds", s.end_not_earlier_than, "when the end date is known");
      assertAbsent("The end bounds", s.end_not_later_than, "when the end date is known");
      break;
    case "between":
      checkDate("The earliest possible end", s.end_not_earlier_than);
      checkDate("The latest possible end", s.end_not_later_than);
      if (partialDateLower(s.end_not_earlier_than!.trim()) > partialDateUpper(s.end_not_later_than!.trim())) {
        throw new Error("The earliest possible end must not be after the latest possible end.");
      }
      assertAbsent("The end date", s.end_date, "when the end is given as bounds");
      break;
    case "after":
      checkDate("The earliest possible end", s.end_not_earlier_than);
      assertAbsent("The end date", s.end_date, "when the end is given as an earliest date");
      assertAbsent("The latest possible end", s.end_not_later_than, "when the end is given as an earliest date");
      break;
    case "unknown":
      assertAbsent("The end date", s.end_date, "when the end is unknown");
      assertAbsent("The end bounds", s.end_not_earlier_than, "when the end is unknown");
      assertAbsent("The end bounds", s.end_not_later_than, "when the end is unknown");
      break;
    default:
      throw new Error("Choose how the end of the period is known.");
  }
  if (s.end_mode !== "still_active") {
    assertAbsent("The still-active date", s.still_active_asof, "unless the place is still active");
  }
  const endUndated = s.end_mode === "still_active" || s.end_mode === "unknown";
  if (endUndated && s.end_basis !== "unknown") {
    throw new Error("An undated end cannot carry an end basis; record it as unknown.");
  }
  if (!endUndated && s.end_basis === "unknown") {
    throw new Error(v2
      ? "A dated end needs its basis: closure stated, the community left, or last seen only."
      : "A dated end needs its basis: closure stated or last seen only.");
  }
  if (!v2 && V2_ONLY_END_BASES.has(s.end_basis)) {
    throw new Error("\"The community left\" is an occupancy_v2 end basis; send the period as occupancy_v2.");
  }
  if (!endUndated && s.end_mode !== "unknown" && s.end_reason === undefined) {
    throw new Error("A dated end needs its reason: closed, moved to a different property, moved within its site, demolished, use changed, desacralised, or unknown.");
  }
  if (s.use_frequency !== undefined && !(v2 ? USE_FREQUENCIES_V2 : USE_FREQUENCIES).includes(s.use_frequency)) {
    throw new Error(v2
      ? "Choose how often the place was used: weekly or more often, monthly, several times a year, annual, occasional, on occasion of need, or not stated."
      : "Choose how often the place was used: regular, monthly, several times a year, annual, occasional, or uncertain.");
  }
  if (s.successor_site_id !== undefined && s.successor_site_id.length > MAX_SUCCESSOR_ID) {
    throw new Error(`The successor identifier must be ${MAX_SUCCESSOR_ID} characters or fewer.`);
  }
  if (!blank(s.successor_site_id) && s.end_reason === "moved_within_site") {
    throw new Error("A building moved within its site stays the same place of worship; a successor identifier is only for a move to a different property.");
  }
  // ordering within the segment
  const b = segmentBounds(s);
  if (b.startLower !== undefined && b.endUpper !== undefined && b.startLower > b.endUpper) {
    throw new Error("The period cannot end before it begins.");
  }
  if (b.startUpper !== undefined && b.endLower !== undefined && b.startUpper > b.endLower && s.end_mode !== "still_active") {
    // the certain core would be empty: allowed only when the windows are
    // honestly overlapping bounds, so require them to overlap rather than invert
    if (b.startLower !== undefined && b.startLower > b.endLower) {
      throw new Error("The period cannot end before it begins.");
    }
  }
  // a wholly undated period needs its wording preserved
  if (s.start_mode === "unknown" && s.end_mode === "unknown" && (s.uncertainty_note ?? "").trim().length < MIN_UNCERTAINTY_NOTE) {
    throw new Error(`A period with no dated start or end needs an uncertainty note of at least ${MIN_UNCERTAINTY_NOTE} characters.`);
  }
  // location
  if (s.location_relation === "distinct") {
    if (s.location === undefined) {
      throw new Error("A period at a different place needs its location.");
    }
    assertLocationAssertion(s.location);
  } else if (s.location_relation !== "same_as_task_point") {
    throw new Error("Say whether the period was at the pin or at a different place.");
  } else if (s.location !== undefined) {
    assertLocationAssertion(s.location);
  }
  // provenance text
  if (blank(s.source_title)) throw new Error("Name the source for this period.");
  if ((s.source_account ?? "").trim().length < 12) {
    throw new Error("Record what the source says about this period (at least 12 characters).");
  }
  if (blank(s.confidence_basis)) throw new Error("Say what the confidence rests on.");
  for (const [label, value] of [
    ["source title", s.source_title],
    ["source reference", s.source_reference],
    ["source account", s.source_account],
    ["confidence basis", s.confidence_basis],
    ["uncertainty note", s.uncertainty_note],
    ["second source reference", s.second_source_reference],
  ] as const) {
    if (value !== undefined && value.length > MAX_TEXT) {
      throw new Error(`The ${label} must be ${MAX_TEXT} characters or fewer.`);
    }
  }
  if (v2) assertV2Fields(s);
  else assertNoV2Fields(s);
}

// a community-use link id, minted by the client: "link:" and 16 base32
// characters (the same pattern as LINK_ID_PATTERN in convex/model.ts)
export const LINK_ID_PATTERN = /^link:[a-z2-7]{16}$/;
// the longest community, space, body, form or tradition label (MAX_LINK_LABEL
// in convex/model.ts)
export const MAX_LINK_LABEL = 200;
const MIN_GROUPING_NOTE = 8;
// two communities' overlapping periods further apart than this (or than
// either point's radius) need a note saying why they are one place
export const GROUPING_DISTANCE_M = 50;

function assertNoV2Fields(s: OccupancySegmentInput): void {
  const v2Fields = ["link_id", "card_kind", "occurrence", "established_basis", "coverage", "source_kind", "second_source_reference"] as const;
  const present = v2Fields.filter((field) => s[field] !== undefined);
  if (present.length > 0) {
    throw new Error(`An occupancy_v1 period cannot carry ${present.join(", ")}; send it as occupancy_v2.`);
  }
}

// whether a period's bounds can span more than one calendar year; an
// undated start or end can
export function spansMultipleYears(s: Pick<OccupancySegmentInput,
  "start_mode" | "start_date" | "start_not_earlier_than" | "start_not_later_than"
  | "end_mode" | "end_date" | "end_not_earlier_than" | "end_not_later_than" | "still_active_asof">): boolean {
  const b = segmentBounds(s);
  const lower = b.startLower ?? b.startUpper;
  const upper = b.endUpper ?? b.endLower;
  if (lower === undefined || upper === undefined) return true;
  return lower.slice(0, 4) !== upper.slice(0, 4);
}

// the occupancy_v2 fields of one period
function assertV2Fields(s: OccupancySegmentInput): void {
  if (!LINK_ID_PATTERN.test(s.link_id ?? "")) {
    throw new Error("Each period needs the id of its community link (link: and 16 letters or digits).");
  }
  if (s.card_kind !== "period" && s.card_kind !== "attestation") {
    throw new Error("Say what the card is: a period of worship or one dated record.");
  }
  if (s.occurrence !== "took_place" && s.occurrence !== "did_not_take_place" && s.occurrence !== "not_stated") {
    throw new Error("Say what the source shows: worship took place, the site was used only for other purposes, or the source says nothing either way.");
  }
  const basis = s.established_basis ?? [];
  if (new Set(basis).size !== basis.length) {
    throw new Error("List each sign of established worship once.");
  }
  if (s.occurrence !== "took_place" && basis.length > 0) {
    throw new Error("Signs of established worship belong only on a card where worship took place.");
  }
  if (s.card_kind === "attestation") {
    if (s.start_mode !== "known" || s.end_mode !== "known" || (s.start_date ?? "").trim() !== (s.end_date ?? "").trim()) {
      throw new Error("One dated record has a single known date: give it as both the start and the end.");
    }
    if (s.coverage !== undefined) {
      throw new Error("One dated record covers its date only; it has no coverage.");
    }
  } else if (s.occurrence === "took_place" && s.coverage === undefined && spansMultipleYears(s)) {
    throw new Error("Say whether the source shows worship across all these years or at some time within them.");
  }
  if (s.occurrence !== "took_place" && s.coverage !== undefined) {
    throw new Error("Coverage says how worship spread across the years; leave it out of a card that records other use or a source silent on worship.");
  }
  if (s.confidence === "uncertain") {
    throw new Error("Choose high, moderate or low confidence.");
  }
  // a named public source gives its reference, and a second source is a
  // different record from the first (the browser refuses both alike)
  if (s.source_basis === "named_public_source" && blank(s.source_reference)) {
    throw new Error("Add the public source URL, archive reference, or agreed file reference.");
  }
  if (!blank(s.second_source_reference) && normalisedReference(s.second_source_reference) === normalisedReference(s.source_reference)) {
    throw new Error("The second source repeats the first: give the reference of a different, independent record.");
  }
  if (s.confidence === "high" && blank(s.second_source_reference)) {
    throw new Error("High confidence needs a second, independent source; add its reference.");
  }
  const capped = s.source_kind === "osm_record"
    || (s.source_kind === "street_imagery" && DECISION_DEFAULTS.street_imagery_only === "cap_low");
  if (capped && blank(s.second_source_reference) && s.confidence !== "low") {
    throw new Error(s.source_kind === "osm_record"
      ? "An OpenStreetMap record alone supports low confidence only. Add another source or choose low."
      : "Street imagery alone supports low confidence only. Add another source or choose low.");
  }
}

// a source reference compared for sameness: case, surrounding space, the
// web scheme, a leading www. and trailing slashes do not make two records
// different
export function normalisedReference(reference: string | undefined): string {
  return (reference ?? "").trim().toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/\/+$/, "");
}

// advisories a period set raises without being refused
export function occupancyAdvisories(segments: readonly OccupancySegmentInput[]): string[] {
  const out: string[] = [];
  if (DECISION_DEFAULTS.street_imagery_only === "advisory"
    && segments.some((s) => s.source_kind === "street_imagery" && blank(s.second_source_reference))) {
    out.push("Imagery shows the building, not worship.");
  }
  return out;
}

// a community-use link's attributes as the period set carries them
export type OccupancyLinkAttributes = {
  link_id: string;
  community_label?: string;
  community_role?: string;
  participation_mode?: string;
  async_basis?: string;
  space_label?: string;
  organising_body_label?: string;
  worship_form_label?: string;
  tradition_label?: string;
  grouping_basis?: string;
  grouping_note?: string;
};

// a period after a move to a different property, placed at the new
// property. the destination may already be a place of worship, or a new
// one; the wording says nothing about which of the destination cases applies
export const RELOCATION_ELSEWHERE_REFUSAL = "A move to a different property ends this period: the identifier stays with this site, and a later period in this record stays at this site. Record worship at the destination on that place's own record. The destination may already be a place of worship; name it as the linked place if so. Choose \"moved within its site\" for a move inside the area the place used before.";

// metres between two points (haversine, mean earth radius)
export function distanceMetres(a: { latitude: number; longitude: number }, b: { latitude: number; longitude: number }): number {
  const rad = Math.PI / 180;
  const dLat = (b.latitude - a.latitude) * rad;
  const dLon = (b.longitude - a.longitude) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.latitude * rad) * Math.cos(b.latitude * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * 6_371_008.8 * Math.asin(Math.min(1, Math.sqrt(h)));
}

// two periods certainly share time: each certainly ends after the other
// certainly starts (the v1 test, made symmetric)
export function periodsOverlap(a: SegmentBounds, b: SegmentBounds): boolean {
  return a.endLower !== undefined && b.startUpper !== undefined && a.endLower > b.startUpper
    && b.endLower !== undefined && a.startUpper !== undefined && b.endLower > a.startUpper;
}

// the one-place-at-a-time and move rules over consecutive periods; on v2
// they run per community-use link
function assertConsecutive(
  ordered: OccupancySegmentInput[],
  taskPoint: { latitude: number; longitude: number },
  perLink: boolean,
): void {
  for (let i = 0; i < ordered.length - 1; i += 1) {
    const here = segmentBounds(ordered[i]);
    const next = segmentBounds(ordered[i + 1]);
    if (ordered[i].end_mode === "still_active") {
      throw new Error(perLink ? "A still-active period must be the last period for its community." : "A still-active period must be the last period.");
    }
    if (here.endLower !== undefined && next.startUpper !== undefined && here.endLower > next.startUpper) {
      throw new Error(perLink ? "Two periods for the same community overlap." : "Periods overlap: a place of worship occupies one place at a time.");
    }
    const a = resolveLocation(ordered[i], taskPoint);
    const b = resolveLocation(ordered[i + 1], taskPoint);
    const samePoint = Math.abs(a.latitude - b.latitude) < 1e-7 && Math.abs(a.longitude - b.longitude) < 1e-7;
    if (ordered[i].end_reason === "moved_within_site" && samePoint) {
      throw new Error("A building moved within its site must be followed by a period at its new position.");
    }
    // the identifier stays with this site (ruled, 2026-09-22): worship at
    // the new property belongs to the place there, which may be new or may
    // already be a place of worship, named as the linked place; a later
    // period here can only be renewed worship at this site
    if (ordered[i].end_reason === "relocated" && !samePoint) {
      throw new Error(RELOCATION_ELSEWHERE_REFUSAL);
    }
  }
  const last = ordered[ordered.length - 1];
  if (last.end_reason === "moved_within_site") {
    throw new Error("A building moved within its site needs the following period at its new position.");
  }
}

const LINK_LABEL_FIELDS = ["community_label", "space_label", "organising_body_label", "worship_form_label", "tradition_label"] as const;

// the attributes of each community-use link of a v2 set
export function assertOccupancyLinks(links: readonly OccupancyLinkAttributes[], segments: readonly OccupancySegmentInput[]): void {
  const used = new Map<string, number>();
  for (const s of segments) {
    const id = s.link_id ?? "";
    used.set(id, Math.min(used.get(id) ?? Number.POSITIVE_INFINITY, s.segment_index));
  }
  const seen = new Set<string>();
  for (const link of links) {
    if (!LINK_ID_PATTERN.test(link.link_id ?? "")) {
      throw new Error("Each community link needs its id (link: and 16 letters or digits).");
    }
    if (seen.has(link.link_id)) throw new Error("Each community link appears once.");
    seen.add(link.link_id);
    if (!used.has(link.link_id)) throw new Error("A community link must belong to at least one period.");
    for (const field of LINK_LABEL_FIELDS) {
      const value = link[field];
      if (value !== undefined && value.length > MAX_LINK_LABEL) {
        throw new Error(`The ${field.replaceAll("_", " ")} must be ${MAX_LINK_LABEL} characters or fewer.`);
      }
    }
    if (link.grouping_note !== undefined && link.grouping_note.length > MAX_TEXT) {
      throw new Error(`The grouping note must be ${MAX_TEXT} characters or fewer.`);
    }
    if (link.participation_mode === "separately" && link.async_basis === undefined) {
      throw new Error("When people came separately, say why it still counts: a consecrated place, a staffed place, a custodian or religious body, or a named shrine or pilgrimage.");
    }
    if (link.async_basis !== undefined && link.participation_mode !== "separately" && link.participation_mode !== "both") {
      throw new Error("Give why it counts only when people came separately.");
    }
    if (link.grouping_basis === "same_body" && blank(link.organising_body_label)) {
      throw new Error("Name the body that schedules the worship and appoints the leaders for both communities.");
    }
  }
  // a second community at one place says why it belongs here (the one-body
  // gate): every link but the first carries its grouping basis
  if (used.size >= 2) {
    const first = [...used.entries()].sort((a, b) => a[1] - b[1])[0][0];
    const byId = new Map(links.map((l) => [l.link_id, l]));
    for (const id of used.keys()) {
      if (id === first) continue;
      if (byId.get(id)?.grouping_basis === undefined) {
        throw new Error("Say why each further community belongs to this place: one body organises the worship, they share one room, or not sure.");
      }
    }
  }
}

// validates a whole submission: indices, one-place-at-a-time, and the two
// kinds of move under definition 0.1.6. on occupancy_v2 the one-place rules
// run per community-use link, overlap across links needs a grouping note
// when the points are far apart, and a stated closure cannot stand while
// another community's period continues
export function assertOccupancySet(
  segments: OccupancySegmentInput[],
  referenceDate: string,
  taskPoint: { latitude: number; longitude: number },
  floorYear: number = DEFAULT_DATE_FLOOR_YEAR,
  links?: readonly OccupancyLinkAttributes[],
): void {
  if (!Array.isArray(segments) || segments.length === 0) {
    throw new Error("Record at least one period.");
  }
  if (segments.length > 20) {
    throw new Error("A submission carries at most 20 periods.");
  }
  segments.forEach((segment) => assertOccupancySegment(segment, referenceDate, floorYear));
  const versions = new Set(segments.map((s) => s.contract_version));
  if (versions.size > 1) {
    throw new Error("All periods in one submission use the same contract version.");
  }
  const ordered = [...segments].sort((a, b) => a.segment_index - b.segment_index);
  ordered.forEach((segment, index) => {
    if (segment.segment_index !== index) {
      throw new Error("Periods must be numbered 0, 1, 2… without gaps.");
    }
  });
  if (ordered[0].contract_version !== OCCUPANCY_CONTRACT_V2) {
    if (links !== undefined && links.length > 0) {
      throw new Error("Community links need occupancy_v2 periods.");
    }
    assertConsecutive(ordered, taskPoint, false);
    return;
  }
  const byLink = new Map<string, OccupancySegmentInput[]>();
  for (const segment of ordered) {
    const list = byLink.get(segment.link_id!) ?? [];
    list.push(segment);
    byLink.set(segment.link_id!, list);
  }
  for (const linkSegments of byLink.values()) assertConsecutive(linkSegments, taskPoint, true);
  assertOccupancyLinks(links ?? [], ordered);
  const linkOf = new Map((links ?? []).map((l) => [l.link_id, l]));
  const firstIndex = new Map([...byLink].map(([id, list]) => [id, list[0].segment_index]));
  const isWorshipInput = (s: OccupancySegmentInput) => s.occurrence === "took_place";
  for (let i = 0; i < ordered.length; i += 1) {
    for (let j = i + 1; j < ordered.length; j += 1) {
      const a = ordered[i];
      const b = ordered[j];
      if (a.link_id === b.link_id) continue;
      if (!periodsOverlap(segmentBounds(a), segmentBounds(b))) continue;
      const pa = resolveLocation(a, taskPoint);
      const pb = resolveLocation(b, taskPoint);
      const limit = Math.max(pa.uncertainty_radius_m ?? 0, pb.uncertainty_radius_m ?? 0, GROUPING_DISTANCE_M);
      if (distanceMetres(pa, pb) <= limit) continue;
      const laterLink = firstIndex.get(a.link_id!)! > firstIndex.get(b.link_id!)! ? a.link_id! : b.link_id!;
      if ((linkOf.get(laterLink)?.grouping_note ?? "").trim().length < MIN_GROUPING_NOTE) {
        throw new Error("Two communities' periods overlap at points over 50 m apart. Say why they belong to one place.");
      }
    }
  }
  // a stated closure says all worship here stopped; another community's
  // worship that spans the closure date contradicts it
  for (const closed of ordered) {
    if (closed.end_basis !== "closure_stated") continue;
    const end = segmentBounds(closed).endUpper;
    if (end === undefined) continue;
    for (const other of ordered) {
      if (other.link_id === closed.link_id || !isWorshipInput(other)) continue;
      const b = segmentBounds(other);
      const starts = b.startLower ?? b.startUpper;
      const continues = b.endLower;
      if ((starts === undefined || starts <= end) && continues !== undefined && continues > end) {
        throw new Error("The source says worship here stopped, but another community's period continues. Use 'The community left' for this one.");
      }
    }
  }
}

// the point and assertion fields a segment stores
export function resolveLocation(
  segment: Pick<OccupancySegmentInput, "location_relation" | "location">,
  taskPoint: { latitude: number; longitude: number },
): {
  latitude: number;
  longitude: number;
  location_mode: "building_identified" | "approximate_area";
  location_basis: string;
  uncertainty_radius_m?: number;
  location_wording?: string;
  location_confidence: string;
} {
  if (segment.location !== undefined) {
    return {
      latitude: segment.location.latitude,
      longitude: segment.location.longitude,
      location_mode: segment.location.mode,
      location_basis: segment.location.basis,
      ...(segment.location.uncertainty_radius_m !== undefined ? { uncertainty_radius_m: segment.location.uncertainty_radius_m } : {}),
      ...(segment.location.source_wording ? { location_wording: segment.location.source_wording } : {}),
      location_confidence: segment.location.confidence,
    };
  }
  return {
    latitude: taskPoint.latitude,
    longitude: taskPoint.longitude,
    location_mode: "building_identified",
    location_basis: "map_placement",
    location_confidence: "high",
  };
}

export type SegmentBounds = {
  startLower?: string;
  startUpper?: string;
  endLower?: string;
  endUpper?: string;
  open: boolean;
  asof?: string;
};

// iso day bounds of a segment's start and end; still_active anchors the
// end's lower bound at the as-of date and leaves the upper bound open
export function segmentBounds(
  s: Pick<OccupancySegmentInput,
    "start_mode" | "start_date" | "start_not_earlier_than" | "start_not_later_than"
    | "end_mode" | "end_date" | "end_not_earlier_than" | "end_not_later_than" | "still_active_asof">,
): SegmentBounds {
  const t = (value: string | undefined) => (value ?? "").trim();
  const bounds: SegmentBounds = { open: false };
  switch (s.start_mode) {
    case "known":
      bounds.startLower = partialDateLower(t(s.start_date));
      bounds.startUpper = partialDateUpper(t(s.start_date));
      break;
    case "between":
      bounds.startLower = partialDateLower(t(s.start_not_earlier_than));
      bounds.startUpper = partialDateUpper(t(s.start_not_later_than));
      break;
    case "by":
      bounds.startUpper = partialDateUpper(t(s.start_not_later_than));
      break;
    default:
      break;
  }
  switch (s.end_mode) {
    case "still_active":
      bounds.open = true;
      bounds.asof = partialDateUpper(t(s.still_active_asof));
      bounds.endLower = bounds.asof;
      break;
    case "known":
      bounds.endLower = partialDateLower(t(s.end_date));
      bounds.endUpper = partialDateUpper(t(s.end_date));
      break;
    case "between":
      bounds.endLower = partialDateLower(t(s.end_not_earlier_than));
      bounds.endUpper = partialDateUpper(t(s.end_not_later_than));
      break;
    case "after":
      bounds.endLower = partialDateLower(t(s.end_not_earlier_than));
      break;
    default:
      break;
  }
  return bounds;
}

// stored and derived place-year statuses. unknown (derivation v4): no source
// covers the year
export type PresenceStatus = "present" | "absent" | "uncertain" | "unknown";
export type PresenceRuleId =
  // v3 rules (occupancy_derivation_v3); intermittent_use stays readable on
  // rows confirmed under v3
  | "inside_interval"
  | "before_stated_founding"
  | "before_stated_reopening"
  | "before_first_record"
  | "after_stated_closure"
  | "after_last_record"
  | "within_start_window"
  | "within_end_window"
  | "beyond_active_anchor"
  | "start_unknown"
  | "end_unknown"
  | "intermittent_use"
  // v4 rules (definition 0.1.7)
  | "boundary_year_attested"
  | "somewhere_within"
  | "occurrence_without_establishment"
  | "worship_not_stated"
  | "legacy_uncertain_frequency"
  | "other_purposes_only"
  | "before_stated_arrival"
  | "after_stated_departure"
  | "between_attestations"
  | "bridged";

export type SegmentFiring = {
  occupancy_id: string;
  rule_id: PresenceRuleId;
  status: PresenceStatus;
  use_level?: UseLevel;
};

export type DerivedLinkStatusRow = {
  link_id: string;
  link_status: LinkYearStatus;
  use_level?: UseLevel;
  rule_id: string;
  basis?: "bridged";
};

export type DerivedPresence = {
  target_year: number;
  derived_status: PresenceStatus;
  rule_id: string;
  segment_rules: SegmentFiring[];
  // r-f1': the level of use behind a present year; absent otherwise
  use_level?: UseLevel;
  // derivation v4: each named link's status this year (the unnamed link of
  // a v1 record is never listed), the number of communities in use (null
  // when any link in use is unnamed), a gap a reviewer may bridge, and the
  // bridge that makes the year present
  link_statuses?: DerivedLinkStatusRow[];
  communities_in_use?: number | null;
  bridgeable?: Bridgeable;
  bridgeable_gaps?: Bridgeable[];
  basis?: "bridged";
  gap_years?: number;
};

// ---- derivation v3, frozen (occupancy_derivation_v3) ----
// kept verbatim as the reference the v4 differential test and the
// migration guard compare against. nothing writes v3 rows any more

// the ruled rule table, first match wins; rule 8 precedes rule 7 so an open
// segment reports its anchor; rule 10 (end_unknown) is the brief's addition
export function presenceForSegmentV3(segment: OccupancySegment, year: number): SegmentFiring | null {
  const yStart = `${year}-01-01`;
  const yEnd = `${year}-12-31`;
  const b = segmentBounds(segment);
  const fire = (rule_id: PresenceRuleId, status: PresenceStatus): SegmentFiring => ({ occupancy_id: segment.occupancy_id, rule_id, status });

  if (b.startUpper !== undefined && b.startUpper <= yStart && b.endLower !== undefined && yEnd <= b.endLower) {
    // rule 11 (pr-f, r-f1'): only an uncertain frequency of use leaves the
    // covered year uncertain; annual or occasional use is present at the
    // intermittent level, regular or more is present at the regular level
    if (segment.use_frequency === "uncertain") {
      return fire("intermittent_use", "uncertain");
    }
    return { ...fire("inside_interval", "present"), use_level: useLevelFor(segment.use_frequency) };
  }
  // a stated founding or a stated reopening both license absence before
  // the start: a source that states a reopening states that the place was
  // out of use until then (rule 2 and its pr-e twin 2b)
  if (b.startLower !== undefined && yEnd < b.startLower) {
    if (segment.start_basis === "founding_stated") return fire("before_stated_founding", "absent");
    if (segment.start_basis === "reopening_stated") return fire("before_stated_reopening", "absent");
    return fire("before_first_record", "uncertain");
  }
  if (b.endUpper !== undefined && yStart > b.endUpper) {
    return segment.end_basis === "closure_stated"
      ? fire("after_stated_closure", "absent")
      : fire("after_last_record", "uncertain");
  }
  if (b.startUpper !== undefined && yStart < b.startUpper && (b.startLower === undefined || yEnd >= b.startLower)) {
    return fire("within_start_window", "uncertain");
  }
  if (b.open && b.asof !== undefined && yEnd > b.asof) {
    return fire("beyond_active_anchor", "uncertain");
  }
  if (!b.open && b.endLower !== undefined && yEnd > b.endLower && (b.endUpper === undefined || yStart <= b.endUpper)) {
    return fire("within_end_window", "uncertain");
  }
  if (b.startUpper === undefined && b.startLower === undefined && (b.endLower === undefined || yEnd <= b.endLower)) {
    return fire("start_unknown", "uncertain");
  }
  if (b.startUpper !== undefined && b.startUpper <= yStart && b.endLower === undefined && !b.open) {
    return fire("end_unknown", "uncertain");
  }
  return null;
}

// a present year is regular if any covering period is regular, else intermittent
export function combinedUseLevel(firings: SegmentFiring[]): UseLevel | undefined {
  const present = firings.filter((f) => f.status === "present" && f.use_level !== undefined);
  if (present.length === 0) return undefined;
  return present.some((f) => f.use_level === "regular") ? "regular" : "intermittent";
}

// combines the per-segment firings for one year
export function combinePresenceV3(year: number, firings: SegmentFiring[]): DerivedPresence | null {
  if (firings.length === 0) return null;
  const pick = (status: PresenceStatus) => firings.find((f) => f.status === status);
  const present = pick("present");
  if (present) {
    const use_level = combinedUseLevel(firings);
    return { target_year: year, derived_status: "present", rule_id: present.rule_id, segment_rules: firings, ...(use_level ? { use_level } : {}) };
  }
  const uncertain = pick("uncertain");
  if (uncertain) return { target_year: year, derived_status: "uncertain", rule_id: uncertain.rule_id, segment_rules: firings };
  return { target_year: year, derived_status: "absent", rule_id: firings[0].rule_id, segment_rules: firings };
}

export function derivePresenceV3(segments: OccupancySegment[], targetYears: readonly number[]): DerivedPresence[] {
  const out: DerivedPresence[] = [];
  for (const year of targetYears) {
    const firings = segments
      .map((segment) => presenceForSegmentV3(segment, year))
      .filter((f): f is SegmentFiring => f !== null);
    const combined = combinePresenceV3(year, firings);
    if (combined !== null) out.push(combined);
  }
  return out;
}

// the v3 inputs hash, verbatim, including its reading of a missing
// frequency as "regular". the rederive guard compares a stored hash with
// this one: equal means only the derivation version changed
export function occupancyInputsHashV3(segments: OccupancySegment[]): string {
  const consumed = [...segments]
    .sort((a, b) => a.segment_index - b.segment_index)
    .map((s) => ({
      occupancy_id: s.occupancy_id,
      segment_index: s.segment_index,
      start_mode: s.start_mode,
      start_date: s.start_date ?? null,
      start_not_earlier_than: s.start_not_earlier_than ?? null,
      start_not_later_than: s.start_not_later_than ?? null,
      start_basis: s.start_basis,
      end_mode: s.end_mode,
      end_date: s.end_date ?? null,
      end_not_earlier_than: s.end_not_earlier_than ?? null,
      end_not_later_than: s.end_not_later_than ?? null,
      end_basis: s.end_basis,
      still_active_asof: s.still_active_asof ?? null,
      use_frequency: s.use_frequency ?? "regular",
      latitude: s.latitude,
      longitude: s.longitude,
      location_mode: s.location_mode,
      uncertainty_radius_m: s.uncertainty_radius_m ?? null,
    }));
  return sha256(canonicalJson({ version: OCCUPANCY_DERIVATION_VERSION_V3, segments: consumed }));
}

// ---- derivation v4 (definition 0.1.7) ----
// each community-use link is derived on its own, then
// the place rolls the links up with site-level not-in-use evidence (4.5).
// v1 segments form one unnamed link (LEGACY_LINK_KEY) and are all EST with
// coverage throughout

const year4 = (iso: string): number => Number(iso.slice(0, 4));

// the claim class of a segment
export const segmentClass: SegmentClassFn = (segment) => {
  if (segment.contract_version !== "occupancy_v2") return "EST";
  switch (segment.occurrence) {
    case "took_place":
      return (segment.established_basis ?? []).length > 0 ? "EST" : "OCC";
    case "did_not_take_place":
      return "OTHER";
    default:
      // not_stated, or a v2 segment that names no occurrence (validation
      // refuses one): the source says nothing about worship
      return "SILENT";
  }
};

const isWorship = (segment: OccupancySegment): boolean => {
  const cls = segmentClass(segment);
  return cls === "EST" || cls === "OCC";
};

// coverage of a segment: throughout for v1 and for a one-record attestation
export function segmentCoverage(segment: Pick<OccupancySegment, "contract_version" | "card_kind" | "coverage">): Coverage {
  if (segment.contract_version !== "occupancy_v2" || segment.card_kind === "attestation") return "throughout";
  return segment.coverage ?? "throughout";
}

// where year Y lies when it is outside a segment's bounds: before its
// start, after its end, or past the date a still-active segment was seen;
// null when the year lies inside the bounds
export type YearSide = "before" | "after" | "beyond_anchor";
// the first and last day of a year as stored dates write them, with the year
// in four digits, so a year before 1000 compares in order as text
function yearText(year: number): string {
  return String(year).padStart(4, "0");
}
function yearFirstDay(year: number): string {
  return `${yearText(year)}-01-01`;
}
function yearLastDay(year: number): string {
  return `${yearText(year)}-12-31`;
}
export function yearSide(segment: OccupancySegment, year: number): YearSide | null {
  const yStart = yearFirstDay(year);
  const yEnd = yearLastDay(year);
  const b = segmentBounds(segment);
  if (b.startLower !== undefined && yEnd < b.startLower) return "before";
  if (b.endUpper !== undefined && yStart > b.endUpper) return "after";
  // past the as-of date only once the whole year is: the year that holds
  // the as-of date is attested by it, whatever the date's precision
  if (b.open && b.asof !== undefined && yStart > b.asof) return "beyond_anchor";
  return null;
}

// the temporal relation of year Y to a segment whose bounds contain it,
// classified in this order; null outside the bounds
export const temporalRelation: TemporalRelationFn = (segment, year) => {
  if (yearSide(segment, year) !== null) return null;
  const yStart = yearFirstDay(year);
  const yEnd = yearLastDay(year);
  const b = segmentBounds(segment);
  // a still-active record reaches the end of the year that holds its as-of
  // date, so "as of 2024-06" and "as of 2024" read the same
  const endLower = b.open && b.asof !== undefined ? `${b.asof.slice(0, 4)}-12-31` : b.endLower;
  const y = yearText(year);
  // a known date (an "around" year is compiled to bounds, so never known)
  if (segment.start_mode === "known" && (segment.start_date ?? "").trim().slice(0, 4) === y) return "START_YEAR";
  if (segment.end_mode === "known" && (segment.end_date ?? "").trim().slice(0, 4) === y) return "END_YEAR";
  if (b.startUpper !== undefined && yStart < b.startUpper && (b.startLower === undefined || yEnd >= b.startLower)) return "START_WINDOW";
  if (!b.open && b.endLower !== undefined && yEnd > b.endLower && (b.endUpper === undefined || yStart <= b.endUpper)) return "END_WINDOW";
  if (b.startUpper === undefined && b.startLower === undefined && (endLower === undefined || yEnd <= endLower)) return "START_UNBOUNDED";
  if (b.startUpper !== undefined && b.startUpper <= yStart && b.endLower === undefined && !b.open) return "END_UNBOUNDED";
  if (b.startUpper !== undefined && b.startUpper <= yStart && endLower !== undefined && yEnd <= endLower) return "CORE";
  return null;
};

// the use level of an in-use year
export function useLevelV4(frequency: UseFrequency | undefined): UseLevel {
  switch (frequency) {
    case "regular":
    case "monthly":
    case "several_times_a_year":
      return "regular";
    case "annual":
    case "occasional":
      return "intermittent";
    case "on_occasion_of_need":
      return "on_occasion_of_need";
    default:
      return "not_stated";
  }
}
export const USE_LEVEL_ORDER: readonly UseLevel[] = ["regular", "intermittent", "on_occasion_of_need", "not_stated"];
function bestLevel(levels: readonly (UseLevel | undefined)[]): UseLevel | undefined {
  const present = levels.filter((l): l is UseLevel => l !== undefined);
  if (present.length === 0) return undefined;
  return USE_LEVEL_ORDER.find((level) => present.includes(level));
}
function lowerLevel(a: UseLevel, b: UseLevel): UseLevel {
  return USE_LEVEL_ORDER.indexOf(a) >= USE_LEVEL_ORDER.indexOf(b) ? a : b;
}

// what one segment says about its link in a year inside its bounds.
// status null: no link firing; site_other: the segment is
// site-level not-in-use evidence for the year
export type InSegmentFiring = {
  status: LinkYearStatus | null;
  rule_id: PresenceRuleId;
  use_level?: UseLevel;
  site_other?: boolean;
};
export function inSegmentFiring(segment: OccupancySegment, relation: TemporalRelation): InSegmentFiring | null {
  const cls = segmentClass(segment);
  const isYear = relation === "START_YEAR" || relation === "END_YEAR";
  const isWindow = relation === "START_WINDOW" || relation === "END_WINDOW";
  const isUnbounded = relation === "START_UNBOUNDED" || relation === "END_UNBOUNDED";
  if (cls === "OTHER") {
    return isYear || relation === "CORE" ? { status: null, rule_id: "other_purposes_only", site_other: true } : null;
  }
  if (cls === "SILENT") return { status: "unknown", rule_id: "worship_not_stated" };
  // a v1 period whose frequency was recorded as uncertain keeps its v3
  // status in every year inside it
  if (segment.use_frequency === "uncertain") return { status: "uncertain", rule_id: "legacy_uncertain_frequency" };
  const coverage = segmentCoverage(segment);
  if (isUnbounded) {
    // uncertain by default, as v3; DECISION_DEFAULTS can make it unknown
    const status: LinkYearStatus = DECISION_DEFAULTS.unbounded_years_status;
    if (cls === "OCC") return { status, rule_id: "occurrence_without_establishment" };
    if (coverage === "somewhere_within") return { status, rule_id: "somewhere_within" };
    return { status, rule_id: relation === "START_UNBOUNDED" ? "start_unknown" : "end_unknown" };
  }
  if (cls === "OCC") return { status: "uncertain", rule_id: "occurrence_without_establishment" };
  if (coverage === "somewhere_within") return { status: "uncertain", rule_id: "somewhere_within" };
  if (isYear) {
    // a known founding or closure year with established worship
    // is in use, read from ruled line 209
    if (DECISION_DEFAULTS.boundary_year_attested_in_use) {
      return { status: "in_use", rule_id: "boundary_year_attested", use_level: useLevelV4(segment.use_frequency) };
    }
    return { status: "uncertain", rule_id: relation === "START_YEAR" ? "within_start_window" : "within_end_window" };
  }
  if (isWindow) return { status: "uncertain", rule_id: relation === "START_WINDOW" ? "within_start_window" : "within_end_window" };
  return { status: "in_use", rule_id: "inside_interval", use_level: useLevelV4(segment.use_frequency) };
}

const STATUS_RANK: Record<LinkYearStatus, number> = { in_use: 3, uncertain: 2, not_in_use: 1, unknown: 0 };

// the source a segment cites, for the different-sources test of a bridge
function sourceKey(segment: OccupancySegment): string {
  // compared as the second-source check compares references, so one record
  // cited with and without a trailing slash is one source
  const reference = normalisedReference(segment.source_reference);
  if (reference !== "") return `ref:${reference}`;
  return `title:${(segment.source_title ?? "").trim().toLowerCase()}`;
}

// the furthest a segment can reach in time: its latest possible end, its
// still-active date, or open (undefined)
function segmentReachUpper(segment: OccupancySegment): string | undefined {
  const b = segmentBounds(segment);
  return b.open ? b.asof : b.endUpper;
}

const NOT_IN_USE_END_BASES: ReadonlySet<EndBasis> = new Set<EndBasis>(["closure_stated", "departure_stated"]);
const NOT_IN_USE_START_BASES: ReadonlySet<StartBasis> = new Set<StartBasis>(["founding_stated", "reopening_stated", "arrival_stated"]);

// the gap between two consecutive segments of one link that a reviewer may
// bridge, or null. a founding stated at the later record
// blocks a bridge as a closure does
export function bridgeableGapBetween(
  linkId: string,
  earlier: OccupancySegment,
  later: OccupancySegment,
  allSegments: readonly OccupancySegment[],
): Bridgeable | null {
  if (!isWorship(earlier) || !isWorship(later)) return null;
  if (sourceKey(earlier) === sourceKey(later)) return null;
  if (NOT_IN_USE_END_BASES.has(earlier.end_basis) || NOT_IN_USE_START_BASES.has(later.start_basis)) return null;
  const endUpper = segmentBounds(earlier).endUpper;
  const startLower = segmentBounds(later).startLower;
  if (endUpper === undefined || startLower === undefined) return null;
  const from = year4(endUpper) + 1;
  const to = year4(startLower) - 1;
  if (from > to) return null;
  const gapLower = yearFirstDay(from);
  const gapUpper = yearLastDay(to);
  for (const other of allSegments) {
    if (segmentClass(other) !== "OTHER") continue;
    const lower = segmentBounds(other).startLower;
    const upper = segmentReachUpper(other);
    if ((lower === undefined || lower <= gapUpper) && (upper === undefined || upper >= gapLower)) return null;
  }
  // no evidence of a break: a stated closure, founding or reopening on any
  // link that makes a gap year not in use at the site refuses the bridge
  for (let year = from; year <= to; year += 1) {
    if (siteNotInUseEvidence(allSegments, year) !== null) return null;
  }
  return { link_id: linkId, from_year: from, to_year: to, gap_years: to - from + 1 };
}

// the date order of a link's segments: the earliest start bound, then the
// segment index (identityFindings orders passages the same way)
function startOrderKey(segment: OccupancySegment): string {
  const b = segmentBounds(segment);
  return `${b.startLower ?? b.startUpper ?? "0000-00-00"}|${String(segment.segment_index).padStart(6, "0")}`;
}

// the segments of one link that the nearest-evidence rules order: every
// segment except OTHER, which is site-level evidence only, in date order
function linkOrder(segments: readonly OccupancySegment[]): OccupancySegment[] {
  return segments
    .filter((s) => segmentClass(s) !== "OTHER")
    .sort((a, b) => {
      const ka = startOrderKey(a);
      const kb = startOrderKey(b);
      return ka < kb ? -1 : ka > kb ? 1 : 0;
    });
}

// every bridgeable gap of a set of segments, whatever the target years
export function bridgeableGaps(segments: readonly OccupancySegment[]): Bridgeable[] {
  const out: Bridgeable[] = [];
  for (const [linkId, linkSegments] of groupByLink(segments)) {
    const ordered = linkOrder(linkSegments);
    for (let i = 0; i < ordered.length - 1; i += 1) {
      const gap = bridgeableGapBetween(linkId, ordered[i], ordered[i + 1], segments);
      if (gap !== null) out.push(gap);
    }
  }
  return out;
}

// the segments of each link by segment index, the links in link-id order,
// so neither the order of the array nor the numbering across links changes
// which link's rule a year reports
export function groupByLink(segments: readonly OccupancySegment[]): Map<string, OccupancySegment[]> {
  const sorted = [...segments].sort((a, b) => a.segment_index - b.segment_index);
  const grouped = new Map<string, OccupancySegment[]>();
  for (const segment of sorted) {
    const key = linkKeyOf(segment);
    const list = grouped.get(key) ?? [];
    list.push(segment);
    grouped.set(key, list);
  }
  return new Map([...grouped].sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0)));
}

type LinkYearDetail = { result: LinkYearResult; firings: SegmentFiring[] };

function linkToPresence(status: LinkYearStatus): PresenceStatus {
  switch (status) {
    case "in_use":
      return "present";
    case "not_in_use":
      return "absent";
    default:
      return status;
  }
}

// one link's status for one year, with the per-segment firings behind it
function linkYearDetail(input: DeriveLinkYearInput): LinkYearDetail {
  const { link_id, year } = input;
  const ordered = linkOrder(input.linkSegments);
  const outcome = (
    link_status: LinkYearStatus,
    rule_id: PresenceRuleId,
    governing: readonly OccupancySegment[],
    extra: Partial<LinkYearResult> = {},
  ): LinkYearDetail => ({
    result: { link_id, link_status, rule_id, occupancy_ids: governing.map((s) => s.occupancy_id), ...extra },
    firings: governing.map((s) => ({
      occupancy_id: s.occupancy_id,
      rule_id,
      status: linkToPresence(link_status),
      ...(extra.use_level !== undefined ? { use_level: extra.use_level } : {}),
    })),
  });
  if (ordered.length === 0) return outcome("unknown", "worship_not_stated", []);
  // inside a segment's bounds: the best of the segments that
  // touch the year, in the order in_use, uncertain, unknown
  const inside: { segment: OccupancySegment; firing: InSegmentFiring }[] = [];
  for (const segment of ordered) {
    const relation = temporalRelation(segment, year);
    if (relation === null) continue;
    const firing = inSegmentFiring(segment, relation);
    if (firing !== null && firing.status !== null) inside.push({ segment, firing });
  }
  if (inside.length > 0) {
    const bestRank = Math.max(...inside.map((f) => STATUS_RANK[f.firing.status!]));
    const best = inside.filter((f) => STATUS_RANK[f.firing.status!] === bestRank);
    const status = best[0].firing.status!;
    const level = status === "in_use" ? bestLevel(best.map((f) => f.firing.use_level)) : undefined;
    return {
      result: {
        link_id,
        link_status: status,
        rule_id: best[0].firing.rule_id,
        ...(level !== undefined ? { use_level: level } : {}),
        occupancy_ids: inside.map((f) => f.segment.occupancy_id),
      },
      firings: inside.map((f) => ({
        occupancy_id: f.segment.occupancy_id,
        rule_id: f.firing.rule_id,
        status: linkToPresence(f.firing.status!),
        ...(f.firing.use_level !== undefined ? { use_level: f.firing.use_level } : {}),
      })),
    };
  }
  // outside every segment: the adjacent segments govern
  const sides = ordered.map((segment) => yearSide(segment, year));
  if (sides.some((side) => side === null)) {
    // a year no relation classifies; never seen in practice
    return outcome("unknown", "between_attestations", []);
  }
  const nextIndex = sides.findIndex((side) => side === "before");
  if (nextIndex === 0) {
    const first = ordered[0];
    switch (first.start_basis) {
      case "founding_stated":
        return outcome("not_in_use", "before_stated_founding", [first], { site_claim: "founded" });
      case "reopening_stated":
        return outcome("not_in_use", "before_stated_reopening", [first], { site_claim: "reopened" });
      case "arrival_stated":
        return outcome("not_in_use", "before_stated_arrival", [first]);
      default:
        return outcome("unknown", "before_first_record", [first]);
    }
  }
  if (nextIndex === -1) {
    const last = ordered[ordered.length - 1];
    if (sides[sides.length - 1] === "beyond_anchor") return outcome("unknown", "beyond_active_anchor", [last]);
    switch (last.end_basis) {
      case "closure_stated":
        return outcome("not_in_use", "after_stated_closure", [last], { site_claim: "closed" });
      case "departure_stated":
        return outcome("not_in_use", "after_stated_departure", [last]);
      default:
        return outcome("unknown", "after_last_record", [last]);
    }
  }
  const earlier = ordered[nextIndex - 1];
  const later = ordered[nextIndex];
  if (earlier.end_basis === "closure_stated") return outcome("not_in_use", "after_stated_closure", [earlier, later], { site_claim: "gap" });
  if (later.start_basis === "reopening_stated") return outcome("not_in_use", "before_stated_reopening", [earlier, later], { site_claim: "gap" });
  if (earlier.end_basis === "departure_stated") return outcome("not_in_use", "after_stated_departure", [earlier, later]);
  if (later.start_basis === "arrival_stated") return outcome("not_in_use", "before_stated_arrival", [earlier, later]);
  const gap = bridgeableGapBetween(link_id, earlier, later, input.allSegments);
  if (gap !== null) {
    const bridge = input.bridges.find((b) => b.status === "active" && b.link_id === gap.link_id && b.from_year === gap.from_year && b.to_year === gap.to_year);
    if (bridge !== undefined) {
      // the bridged years take the lower of the two adjacent use levels
      const level = lowerLevel(useLevelV4(earlier.use_frequency), useLevelV4(later.use_frequency));
      return outcome("in_use", "bridged", [earlier, later], { use_level: level, basis: "bridged", gap_years: gap.gap_years, bridgeable: gap });
    }
    return outcome("unknown", "between_attestations", [earlier, later], { bridgeable: gap });
  }
  return outcome("unknown", "between_attestations", [earlier, later]);
}

// one community-use link's status for one year
export const deriveLinkYear: DeriveLinkYearFn = (input) => linkYearDetail(input).result;

// site-level not-in-use evidence for year Y: an OTHER
// segment covers the year; or no worship segment of any link reaches the
// year, and the latest worship record before it (an ended period, or a
// still-active one last seen before the year) ended with a stated closure,
// or the earliest that starts after it starts with a stated founding or
// reopening. a closure stops counting once later worship
// evidence exists, and one community's founding never closes earlier years
// another community's records reach
export function siteNotInUseEvidence(segments: readonly OccupancySegment[], year: number): SiteClaim | null {
  for (const segment of segments) {
    if (segmentClass(segment) !== "OTHER") continue;
    const relation = temporalRelation(segment, year);
    if (relation === "START_YEAR" || relation === "END_YEAR" || relation === "CORE") return "other_purposes_only";
  }
  const worship = segments.filter(isWorship);
  if (worship.some((segment) => temporalRelation(segment, year) !== null)) return null;
  // the worship records that lie wholly before the year: ended ones, and
  // still-active ones last seen before it. the latest of them governs, so a
  // still-active record seen after a closure overrides the closure
  const earlier = worship.filter((segment) => {
    const side = yearSide(segment, year);
    return side === "after" || side === "beyond_anchor";
  });
  if (earlier.length > 0) {
    const latest = earlier.reduce((a, b) => {
      const ra = segmentReachUpper(a)!;
      const rb = segmentReachUpper(b)!;
      return rb > ra || (rb === ra && b.segment_index > a.segment_index) ? b : a;
    });
    if (yearSide(latest, year) === "after" && latest.end_basis === "closure_stated") return "closed";
  }
  const later = worship.filter((segment) => yearSide(segment, year) === "before");
  if (later.length > 0) {
    const earliest = later.reduce((a, b) => {
      const sa = segmentBounds(a).startLower!;
      const sb = segmentBounds(b).startLower!;
      return sb < sa || (sb === sa && b.segment_index < a.segment_index) ? b : a;
    });
    if (earliest.start_basis === "founding_stated") return "founded";
    if (earliest.start_basis === "reopening_stated") return "reopened";
  }
  return null;
}

const SITE_CLAIM_RULE: Record<SiteClaim, PresenceRuleId> = {
  other_purposes_only: "other_purposes_only",
  closed: "after_stated_closure",
  founded: "before_stated_founding",
  reopened: "before_stated_reopening",
  gap: "after_stated_closure",
};

// the place's status for one year from its links. the
// switch link_rollup_not_in_use_before_uncertain (on since v5) puts
// site not-in-use evidence (step 3) before an uncertain link (step 2)
export const rollUpPlaceYear: RollUpPlaceYearFn = (input) => {
  if (!input.hasAnySegment) return null;
  const { year, links, siteNotInUse, namedLinks } = input;
  const inUse = links.filter((l) => l.link_status === "in_use");
  const uncertain = links.filter((l) => l.link_status === "uncertain");
  const communities_in_use = inUse.every((l) => namedLinks.has(l.link_id)) ? inUse.length : null;
  // the gap a bridge applies to when a bridged link is in use (the one
  // whose length the year carries), else the first eligible gap; every
  // eligible gap, one per link, when there are several
  const gaps = links.filter((l) => l.bridgeable !== undefined).map((l) => l.bridgeable as Bridgeable);
  const bridgeable = inUse.find((l) => l.basis === "bridged" && l.bridgeable !== undefined)?.bridgeable ?? gaps[0];
  const base = {
    target_year: year,
    link_statuses: [...links],
    communities_in_use,
    ...(bridgeable !== undefined ? { bridgeable } : {}),
    ...(gaps.length > 1 ? { bridgeable_gaps: gaps } : {}),
  };
  if (inUse.length > 0) {
    const use_level = bestLevel(inUse.map((l) => l.use_level));
    const direct = inUse.find((l) => l.basis !== "bridged");
    if (direct !== undefined) {
      return { ...base, derived_status: "present", rule_id: direct.rule_id, ...(use_level !== undefined ? { use_level } : {}) };
    }
    const bridged = inUse[0];
    return {
      ...base,
      derived_status: "present",
      rule_id: "bridged",
      ...(use_level !== undefined ? { use_level } : {}),
      basis: "bridged",
      ...(bridged.gap_years !== undefined ? { gap_years: bridged.gap_years } : {}),
    };
  }
  const absent = siteNotInUse !== null ? { ...base, derived_status: "absent" as const, rule_id: SITE_CLAIM_RULE[siteNotInUse] } : null;
  const unsure = uncertain.length > 0 ? { ...base, derived_status: "uncertain" as const, rule_id: uncertain[0].rule_id } : null;
  const order = isProposedRuleEnabled("link_rollup_not_in_use_before_uncertain", input.rules ?? PROPOSED_RULES) ? [absent, unsure] : [unsure, absent];
  for (const candidate of order) if (candidate !== null) return candidate;
  const unknownLink = links.find((l) => l.link_status === "unknown") ?? links[0];
  return { ...base, derived_status: "unknown", rule_id: unknownLink?.rule_id ?? "worship_not_stated" };
};

export type DeriveOptions = {
  // reviewer bridges on the parent; only active ones apply
  bridges?: readonly ActiveBridge[];
  // the proposed-rule switch (convex/lib/definitionRules.ts)
  rules?: ProposedRules;
  // link attributes; a link with a community label or a community_id is named
  links?: readonly { link_id: string; community_label?: string; community_id?: string }[];
};

export function namedLinkIds(links: DeriveOptions["links"]): Set<string> {
  return new Set((links ?? [])
    .filter((l) => (l.community_label ?? "").trim() !== "" || (l.community_id ?? "").trim() !== "")
    .map((l) => l.link_id));
}

// what the function chain's check needs to know of the periods beside it:
// their contract, and how many named community links they use. a second
// named community on v2 is a link, not a shared-use change
export function functionChainContextFor(
  segments: readonly Pick<OccupancySegmentInput, "contract_version" | "link_id">[],
  links: DeriveOptions["links"],
): { occupancyContract: "occupancy_v1" | "occupancy_v2"; namedLinkCount: number } {
  const v2 = segments.some((s) => s.contract_version === OCCUPANCY_CONTRACT_V2);
  const linkIds = new Set(segments.map((s) => s.link_id).filter((id): id is string => id !== undefined));
  return {
    occupancyContract: v2 ? OCCUPANCY_CONTRACT_V2 : "occupancy_v1",
    namedLinkCount: [...namedLinkIds(links)].filter((id) => linkIds.has(id)).length,
  };
}

// derivation v4 for every target year. a year with no segment at all is
// left out (it stays not_assessed)
export function derivePresence(
  segments: OccupancySegment[],
  targetYears: readonly number[],
  options: DeriveOptions = {},
): DerivedPresence[] {
  const out: DerivedPresence[] = [];
  if (segments.length === 0) return out;
  const bridges = options.bridges ?? [];
  const named = namedLinkIds(options.links);
  // links whose segments are all OTHER are site records, not community use
  const links = [...groupByLink(segments)].filter(([, linkSegments]) => linkSegments.some((s) => segmentClass(s) !== "OTHER"));
  for (const year of targetYears) {
    const details = links.map(([link_id, linkSegments]) => linkYearDetail({ link_id, linkSegments, allSegments: segments, year, bridges, rules: options.rules }));
    const site = siteNotInUseEvidence(segments, year);
    const rolled = rollUpPlaceYear({
      year,
      links: details.map((d) => d.result),
      siteNotInUse: site,
      hasAnySegment: true,
      namedLinks: named,
      rules: options.rules,
    });
    if (rolled === null) continue;
    const firings = details.flatMap((d) => d.firings);
    for (const segment of segments) {
      if (segmentClass(segment) !== "OTHER") continue;
      const relation = temporalRelation(segment, year);
      if (relation === "START_YEAR" || relation === "END_YEAR" || relation === "CORE") {
        firings.push({ occupancy_id: segment.occupancy_id, rule_id: "other_purposes_only", status: "absent" });
      }
    }
    const link_statuses: DerivedLinkStatusRow[] = rolled.link_statuses
      .filter((l) => l.link_id !== LEGACY_LINK_KEY)
      .map((l) => ({
        link_id: l.link_id,
        link_status: l.link_status,
        ...(l.use_level !== undefined ? { use_level: l.use_level } : {}),
        rule_id: l.rule_id,
        ...(l.basis !== undefined ? { basis: l.basis } : {}),
      }));
    out.push({
      target_year: year,
      derived_status: rolled.derived_status,
      rule_id: rolled.rule_id,
      segment_rules: firings,
      ...(rolled.use_level !== undefined ? { use_level: rolled.use_level } : {}),
      link_statuses,
      communities_in_use: rolled.communities_in_use,
      ...(rolled.bridgeable !== undefined ? { bridgeable: rolled.bridgeable } : {}),
      ...(rolled.bridgeable_gaps !== undefined ? { bridgeable_gaps: rolled.bridgeable_gaps } : {}),
      ...(rolled.basis !== undefined ? { basis: rolled.basis } : {}),
      ...(rolled.gap_years !== undefined ? { gap_years: rolled.gap_years } : {}),
    });
  }
  return out;
}

// statuses a reviewer's observed status may differ from without a
// conflict: uncertain and unknown are both "not shown in use or out of use"
export function presenceConflicts(observed: string | undefined, derived: PresenceStatus): boolean {
  if (observed === undefined || observed === "not_assessed" || observed === derived) return false;
  const soft = new Set(["uncertain", "unknown"]);
  return !(soft.has(observed) && soft.has(derived));
}

export type LocationRuleId = "occupancy_covers_year" | "transition_window" | "within_own_window" | "imputed_from_nearest";
export type LocationStatus = "located" | "located_uncertain" | "imputed";

export type DerivedLocation = {
  target_year: number;
  occupancy_id: string;
  rule_id: LocationRuleId;
  location_status: LocationStatus;
  latitude: number;
  longitude: number;
  location_mode: "building_identified" | "approximate_area";
  location_basis: string;
  uncertainty_radius_m?: number;
  gap_years?: number;
  transition_group?: string;
};

// firings that place the year inside a period where worship is in use
const COVERING_RULES = new Set<string>(["inside_interval", "boundary_year_attested"]);

function locationRow(segment: OccupancySegment, year: number, rule_id: LocationRuleId, location_status: LocationStatus): DerivedLocation {
  return {
    target_year: year,
    occupancy_id: segment.occupancy_id,
    rule_id,
    location_status,
    latitude: segment.latitude,
    longitude: segment.longitude,
    location_mode: segment.location_mode,
    location_basis: segment.location_basis,
    ...(segment.uncertainty_radius_m !== undefined ? { uncertainty_radius_m: segment.uncertainty_radius_m } : {}),
  };
}

// years between the census year and the segment's nearest dated bound
export function gapYears(segment: OccupancySegment, year: number): number {
  const b = segmentBounds(segment);
  const yStart = yearFirstDay(year);
  const yEnd = yearLastDay(year);
  if (b.startLower !== undefined && b.startLower > yEnd) return Number(b.startLower.slice(0, 4)) - year;
  const lastKnown = b.endUpper ?? b.endLower;
  if (lastKnown !== undefined && lastKnown < yStart) return year - Number(lastKnown.slice(0, 4));
  return 0;
}

function locationKey(segment: OccupancySegment): string {
  return `${segment.latitude.toFixed(7)}|${segment.longitude.toFixed(7)}|${segment.uncertainty_radius_m ?? ""}`;
}

// rules l1–l5 on one year's per-segment firings. firings whose locations
// agree merge, so two links in one building stay located. years that are
// not in use or unknown carry no location
export function locationsForYear(
  segments: OccupancySegment[],
  presence: DerivedPresence | null,
  year: number,
): DerivedLocation[] {
  if (presence === null || presence.derived_status === "absent" || presence.derived_status === "unknown") return [];
  const byId = new Map(segments.map((segment) => [segment.occupancy_id, segment]));
  const covering = presence.segment_rules.filter((f) => f.status === "present" && COVERING_RULES.has(f.rule_id) && byId.has(f.occupancy_id));
  const windowed = presence.segment_rules.filter((f) => f.status === "uncertain" && byId.has(f.occupancy_id));
  const distinct = new Map<string, SegmentFiring>();
  for (const firing of [...covering, ...windowed]) {
    const key = locationKey(byId.get(firing.occupancy_id)!);
    if (!distinct.has(key)) distinct.set(key, firing);
  }
  const candidates = [...distinct.values()];
  if (covering.length > 0 && candidates.length === 1) {
    return [locationRow(byId.get(covering[0].occupancy_id)!, year, "occupancy_covers_year", "located")];
  }
  if (candidates.length >= 2) {
    const group = `${year}:${candidates.map((f) => f.occupancy_id).join("|")}`;
    return candidates.map((f) => ({
      ...locationRow(byId.get(f.occupancy_id)!, year, "transition_window", "located_uncertain"),
      transition_group: group,
    }));
  }
  if (candidates.length === 1) {
    return [locationRow(byId.get(candidates[0].occupancy_id)!, year, "within_own_window", "located_uncertain")];
  }
  // l4: presence derived but no segment reaches the year (a bridged year)
  let nearest: OccupancySegment | null = null;
  let nearestGap = Number.POSITIVE_INFINITY;
  for (const segment of segments) {
    if (segmentClass(segment) === "OTHER") continue;
    const gap = gapYears(segment, year);
    if (gap < nearestGap) {
      nearestGap = gap;
      nearest = segment;
    }
  }
  if (nearest === null) return [];
  return [{ ...locationRow(nearest, year, "imputed_from_nearest", "imputed"), gap_years: nearestGap }];
}

export function deriveLocations(
  segments: OccupancySegment[],
  presences: DerivedPresence[],
  targetYears: readonly number[],
): DerivedLocation[] {
  const byYear = new Map(presences.map((p) => [p.target_year, p]));
  return targetYears.flatMap((year) => locationsForYear(segments, byYear.get(year) ?? null, year));
}

// the decision defaults that change a derived status; part of the hash so
// a ruling that flips one resets unconfirmed proposals
function derivationDefaults(): { boundary_year_attested_in_use: boolean; unbounded_years_status: string } {
  return {
    boundary_year_attested_in_use: DECISION_DEFAULTS.boundary_year_attested_in_use,
    unbounded_years_status: DECISION_DEFAULTS.unbounded_years_status,
  };
}

// hash over every field the v4 and v5 derivations consume: the
// segments with their v2 fields and link_id, the active bridges, and the
// enabled proposed rules. link attributes and community_id are left out, so
// naming or matching a community never resets a confirmation. version
// defaults to the current one; the migration guard passes v4
export function occupancyInputsHash(
  segments: OccupancySegment[],
  options: Pick<DeriveOptions, "bridges" | "rules"> & { version?: string } = {},
): string {
  const consumed = [...segments]
    .sort((a, b) => a.segment_index - b.segment_index)
    .map((s) => ({
      occupancy_id: s.occupancy_id,
      segment_index: s.segment_index,
      contract_version: s.contract_version ?? "occupancy_v1",
      link_id: s.link_id ?? null,
      card_kind: s.card_kind ?? null,
      occurrence: s.occurrence ?? null,
      established_basis: s.established_basis ? [...s.established_basis].sort() : null,
      coverage: s.coverage ?? null,
      source_kind: s.source_kind ?? null,
      source_reference: (s.source_reference ?? "").trim() || null,
      source_title: (s.source_title ?? "").trim() || null,
      start_mode: s.start_mode,
      start_date: s.start_date ?? null,
      start_not_earlier_than: s.start_not_earlier_than ?? null,
      start_not_later_than: s.start_not_later_than ?? null,
      start_basis: s.start_basis,
      end_mode: s.end_mode,
      end_date: s.end_date ?? null,
      end_not_earlier_than: s.end_not_earlier_than ?? null,
      end_not_later_than: s.end_not_later_than ?? null,
      end_basis: s.end_basis,
      still_active_asof: s.still_active_asof ?? null,
      use_frequency: s.use_frequency ?? null,
      latitude: s.latitude,
      longitude: s.longitude,
      location_mode: s.location_mode,
      uncertainty_radius_m: s.uncertainty_radius_m ?? null,
    }));
  const bridges = (options.bridges ?? [])
    .filter((b) => b.status === "active")
    .map((b) => ({ link_id: b.link_id, from_year: b.from_year, to_year: b.to_year }))
    .sort((a, b) => (a.link_id < b.link_id ? -1 : a.link_id > b.link_id ? 1 : a.from_year - b.from_year));
  return sha256(canonicalJson({
    version: options.version ?? OCCUPANCY_DERIVATION_VERSION,
    segments: consumed,
    bridges,
    proposed_rules: enabledProposedRules(options.rules ?? PROPOSED_RULES),
    decision_defaults: derivationDefaults(),
  }));
}

// plain words for the reviewer's confirm bar
export const PRESENCE_RULE_TEXT: Record<PresenceRuleId, string> = {
  inside_interval: "the year falls inside the recorded period",
  boundary_year_attested: "the source dates the start or end of established worship to this year",
  before_stated_founding: "the year is before the stated founding",
  before_stated_reopening: "the year is before the stated reopening",
  before_stated_arrival: "the year is before this community began worshipping here; the source says nothing about earlier worship here",
  before_first_record: "the year is before the first record, and no source covers it",
  after_stated_closure: "the year is after the stated closure",
  after_stated_departure: "this community had left by this year; the source says nothing about other worship here, so the year is unknown",
  after_last_record: "the year is after the last record, and no source covers it",
  within_start_window: "the year falls inside the start uncertainty window",
  within_end_window: "the year falls inside the end uncertainty window",
  beyond_active_anchor: "the year is after the still-active date; an observation cannot speak past itself",
  start_unknown: "the start is unknown",
  end_unknown: "the end is unknown",
  somewhere_within: "the source shows worship at some time within the period, not in every year of it",
  occurrence_without_establishment: "the source shows worship took place but not that it was established",
  worship_not_stated: "the source says nothing either way about worship in this period",
  legacy_uncertain_frequency: "the period's frequency of use was recorded as uncertain, a choice no longer offered",
  other_purposes_only: "the source shows the site used only for other purposes",
  between_attestations: "no source covers this year between two records of the same community; a reviewer may bridge it",
  bridged: "a reviewer bridged the years between two records of the same community",
  intermittent_use: "the year falls inside a period whose frequency of use is uncertain",
};

export const USE_FREQUENCY_TEXT: Record<UseFrequency, string> = {
  regular: "regular (weekly or more)",
  monthly: "monthly",
  several_times_a_year: "several times a year",
  annual: "annual",
  occasional: "occasional or irregular",
  uncertain: "frequency uncertain",
  on_occasion_of_need: "on occasion of need",
  not_stated: "frequency not stated",
};

export const LOCATION_RULE_TEXT: Record<LocationRuleId, string> = {
  occupancy_covers_year: "one period certainly covers the year",
  transition_window: "the year falls between two periods' uncertainty windows",
  within_own_window: "the year falls inside this period's uncertainty window",
  imputed_from_nearest: "no dated period reaches the year; location carried from the nearest period",
};
