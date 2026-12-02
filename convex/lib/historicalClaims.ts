import {
  LONG_TEXT_MAX,
  MEDIUM_TEXT_MAX,
  URL_OR_FILE_MAX,
  assertMaxString,
  isValidPartialDateBeforeStage1,
} from "./limits.ts";
import { DEFAULT_DATE_FLOOR_YEAR } from "./countryYears.ts";
import { assertConfirmedDates, assertHistoricalDate, isConfirmedDate, isValidHistoricalDate, type ConfirmedDate } from "./partialDates.ts";
import {
  LEGAL_STANDING_CODES,
  LEGAL_STANDING_NOT_STATED,
  MAX_OTHER_USE_LABEL,
  SITE_STATE_CODES,
} from "../model.ts";

export type HistoricalClaimShape = {
  // definition 0.1.7 adds the dated-attribute kinds, which carry value_code
  // (and issuing_authority for classification_legal)
  claim_kind: "structure" | "worship_function" | "denomination_or_affiliation" | "leadership" | "shared_use" | "other"
    | "legal_standing" | "site_state" | "other_use" | "classification_local" | "classification_legal" | "polity";
  value_code?: string;
  issuing_authority?: string;
  claim_timing: "event" | "state";
  claim_text: string;
  earliest_supported_date?: string;
  latest_supported_date?: string;
  continues_through_observation: boolean;
  confidence: "high" | "moderate" | "low" | "uncertain";
  confidence_basis: string;
  source_basis: "inscription_or_document_observed" | "local_investigator_account" | "named_public_source" | "other" | "community_own_account";
  source_title: string;
  source_reference?: string;
  source_account: string;
  uncertainty_note?: string;
  privacy_flag: "clear" | "needs_review" | "restricted";
  confirmed_dates?: ConfirmedDate[];
};

export type HistoricalClaimReference = {
  referenceDate: string;
  referenceDateBasis: "parent_evidence_date" | "claim_recorded_date";
};

// accepts the two versioned evidence contracts that can anchor known history.
export function isHistoricalClaimParentContract(value: string | undefined): boolean {
  return value === "rapid_current_v1" || value === "guided_observation_v1";
}

// uses the parent evidence date when available and otherwise records the claim date.
// a parent date the check from before stage 1 accepts counts, as it did; a
// documentary source's date before 1000 counts only when the parent confirms it
export function historicalClaimReferenceDate(
  parentEvidenceDate: string | undefined,
  claimRecordedDate: string,
  parentConfirmed?: readonly ConfirmedDate[],
): HistoricalClaimReference {
  const parentDate = parentEvidenceDate?.trim() ?? "";
  const early = /^[0-9]{4}/.test(parentDate) && Number(parentDate.slice(0, 4)) < 1000;
  if (parentDate && (early
    ? isValidHistoricalDate(parentDate) && isConfirmedDate(parentConfirmed, parentDate)
    : isValidPartialDateBeforeStage1(parentDate))) {
    return {
      referenceDate: parentDate,
      referenceDateBasis: "parent_evidence_date",
    };
  }
  return {
    referenceDate: claimRecordedDate,
    referenceDateBasis: "claim_recorded_date",
  };
}

// converts a supported partial date to its earliest possible calendar date.
export function partialDateLower(value: string): string {
  if (/^\d{4}$/.test(value)) return `${value}-01-01`;
  if (/^\d{4}-\d{2}$/.test(value)) return `${value}-01`;
  return value;
}

// converts a supported partial date to its latest possible calendar date.
export function partialDateUpper(value: string): string {
  if (/^\d{4}$/.test(value)) return `${value}-12-31`;
  if (/^\d{4}-\d{2}$/.test(value)) {
    const [year, month] = value.split("-").map(Number);
    const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
    return `${value}-${String(lastDay).padStart(2, "0")}`;
  }
  return value;
}

// validates one provisional claim without deriving dates or scientific states.
export function assertHistoricalClaim(
  claim: HistoricalClaimShape,
  referenceDate: string,
  floorYear: number = DEFAULT_DATE_FLOOR_YEAR,
): void {
  const claimText = claim.claim_text.trim();
  const confidenceBasis = claim.confidence_basis.trim();
  const sourceTitle = claim.source_title.trim();
  const sourceAccount = claim.source_account.trim();
  const sourceReference = claim.source_reference?.trim() ?? "";
  const uncertainty = claim.uncertainty_note?.trim() ?? "";
  const earliest = claim.earliest_supported_date?.trim() ?? "";
  const latest = claim.latest_supported_date?.trim() ?? "";

  assertMaxString("historical claim", claim.claim_text, MEDIUM_TEXT_MAX);
  assertMaxString("confidence basis", claim.confidence_basis, MEDIUM_TEXT_MAX);
  assertMaxString("source title or description", claim.source_title, MEDIUM_TEXT_MAX);
  assertMaxString("source reference", claim.source_reference, URL_OR_FILE_MAX);
  assertMaxString("source wording or account", claim.source_account, LONG_TEXT_MAX);
  assertMaxString("historical uncertainty", claim.uncertainty_note, LONG_TEXT_MAX);

  if (claimText.length < 3) {
    throw new Error("Describe the historical event or state.");
  }
  if (confidenceBasis.length < 5) {
    throw new Error("Briefly explain the confidence category.");
  }
  if (sourceTitle.length < 3) {
    throw new Error("Name or briefly describe the source or informant basis.");
  }
  if (sourceAccount.length < 5) {
    throw new Error("Retain the source wording or a short dictated account.");
  }
  if (claim.source_basis === "named_public_source" && !sourceReference) {
    throw new Error("A named public source requires a URL, archive reference, or agreed file reference.");
  }
  if (claim.continues_through_observation && claim.claim_timing !== "state") {
    throw new Error("Only a historical state can remain open through the evidence reference date.");
  }
  if (claim.continues_through_observation && latest) {
    throw new Error("Leave the latest supported date blank when the state remains open through the evidence reference date.");
  }
  if (!earliest && !latest && uncertainty.length < 12) {
    throw new Error("Add supported date bounds or explain why the dates remain unresolved.");
  }

  assertConfirmedDates(claim.confirmed_dates, [earliest, latest]);
  for (const [label, value] of [["earliest", earliest], ["latest", latest]] as const) {
    if (!value) continue;
    assertHistoricalDate(`The ${label} supported date`, value, floorYear, claim.confirmed_dates);
    if (partialDateLower(value) > partialDateUpper(referenceDate)) {
      throw new Error(`The ${label} supported date cannot be after the evidence reference date.`);
    }
  }
  if (earliest && latest && partialDateLower(earliest) > partialDateUpper(latest)) {
    throw new Error("The earliest supported date cannot be after the latest supported date.");
  }
  assertClaimValueCode(claim.claim_kind, claim.value_code, claim.issuing_authority);
}

// definition 0.1.7: the dated-attribute kinds carry a coded value. legal
// standing and site state take one of their codes; other use, the two
// classifications and polity take a short label; a legal classification
// names the authority that issued it. no other kind carries a value code.
// these claims never feed the yearly derivation
export const CODED_CLAIM_KINDS: readonly HistoricalClaimShape["claim_kind"][] = Object.freeze([
  "legal_standing", "site_state", "other_use", "classification_local", "classification_legal", "polity",
] as HistoricalClaimShape["claim_kind"][]);
export const MIN_VALUE_LABEL = 2;

const LEGAL_STANDING_TEXT = "established, tolerated, unregistered, prohibited or concealed";
const SITE_STATE_TEXT = "standing, derelict, ruined, destroyed, abandoned or restored";

export function assertClaimValueCode(
  kind: HistoricalClaimShape["claim_kind"],
  valueCode: string | undefined,
  issuingAuthority: string | undefined,
): void {
  const code = valueCode?.trim() ?? "";
  const authority = issuingAuthority?.trim() ?? "";
  if (!CODED_CLAIM_KINDS.includes(kind)) {
    if (code) throw new Error("A coded value applies only to legal standing, site state, other use, a classification or a polity.");
    if (authority) throw new Error("An issuing authority applies only to a legal classification.");
    return;
  }
  if (kind === "legal_standing") {
    if (!(LEGAL_STANDING_CODES as readonly string[]).includes(code)) {
      throw new Error(`Choose the legal standing: ${LEGAL_STANDING_TEXT}. Leave legal standing out when the source does not state it.`);
    }
  } else if (kind === "site_state") {
    if (!(SITE_STATE_CODES as readonly string[]).includes(code)) {
      throw new Error(`Choose the state of the site: ${SITE_STATE_TEXT}.`);
    }
  } else {
    if (code.length < MIN_VALUE_LABEL) {
      throw new Error(kind === "other_use" ? "Name the other use, such as museum, café or dwelling." : kind === "polity" ? "Name the polity." : "Name the classification.");
    }
    if (code.length > MAX_OTHER_USE_LABEL) {
      throw new Error(`The value must be ${MAX_OTHER_USE_LABEL} characters or fewer.`);
    }
  }
  if (kind === "classification_legal" && authority.length < 3) {
    throw new Error("A legal classification names the authority that issued it.");
  }
  if (authority && kind !== "classification_legal" && kind !== "classification_local") {
    throw new Error("An issuing authority applies only to a classification.");
  }
  assertMaxString("issuing authority", issuingAuthority, MEDIUM_TEXT_MAX);
}

// the span of days a claim supports: a state open through the evidence
// reference date runs to that date and no further (no claim speaks for
// years after its evidence); a claim with one bound covers that bound alone
export type DatedClaim = {
  claim_kind: string;
  claim_status?: string;
  value_code?: string;
  earliest_supported_date?: string;
  latest_supported_date?: string;
  continues_through_observation: boolean;
  reference_date?: string;
};

function claimSpan(claim: DatedClaim): { lower: string; upper: string } | undefined {
  const earliest = claim.earliest_supported_date?.trim() ?? "";
  const latest = claim.latest_supported_date?.trim() ?? "";
  if (!earliest && !latest) return undefined;
  const lower = partialDateLower(earliest || latest);
  const reference = claim.reference_date?.trim() ?? "";
  const upper = !claim.continues_through_observation
    ? partialDateUpper(latest || earliest)
    : reference
      ? partialDateUpper(reference.slice(0, 10))
      : "9999-12-31";
  return { lower, upper };
}

function claimCoversYear(claim: DatedClaim, year: number): boolean {
  const span = claimSpan(claim);
  if (span === undefined) return false;
  // a target year before 1000 is written with four digits, as stored dates are
  const text = String(year).padStart(4, "0");
  return span.lower <= `${text}-12-31` && span.upper >= `${text}-01-01`;
}

function active(claim: DatedClaim): boolean {
  return claim.claim_status === undefined || claim.claim_status === "submitted";
}

// the legal standing in force in a year, or not_stated when no claim
// covers it (definition line 26: the default is not stated). where two
// claims cover the year, the one that starts later is in force
export function legalStandingForYear(claims: readonly DatedClaim[], year: number): string {
  const covering = claims
    .filter((claim) => active(claim) && claim.claim_kind === "legal_standing" && claimCoversYear(claim, year))
    .sort((a, b) => ((claimSpan(a) as { lower: string }).lower < (claimSpan(b) as { lower: string }).lower ? -1 : 1));
  return covering.at(-1)?.value_code ?? LEGAL_STANDING_NOT_STATED;
}

// the review pane's warning: a site_state claim of destroyed or ruined, or
// an other_use claim, covering a year marked in use. claims never change
// the derivation; the reviewer decides
export const CLAIM_IN_USE_WARNING = "A claim says the site was ruined, destroyed or in other use in a year marked in use.";

export function claimsConflictingWithInUse(claims: readonly DatedClaim[], inUseYears: readonly number[]): { claim: DatedClaim; years: number[] }[] {
  const out: { claim: DatedClaim; years: number[] }[] = [];
  for (const claim of claims) {
    if (!active(claim)) continue;
    const conflicting = (claim.claim_kind === "site_state" && (claim.value_code === "destroyed" || claim.value_code === "ruined"))
      || claim.claim_kind === "other_use";
    if (!conflicting) continue;
    const years = inUseYears.filter((year) => claimCoversYear(claim, year));
    if (years.length > 0) out.push({ claim, years });
  }
  return out;
}
