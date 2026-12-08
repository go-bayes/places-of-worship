// one screen for every open case (docs/development/open-cases.md, section 1).
// an open case is public at once when it passes, with no reviewer, so the
// screen fails closed: a field it cannot classify, a missing withholding flag
// or sensitivity queue, and a venue nobody classified (under the default
// policy) hold the case. the import, a nomination, every edit, the public
// query and both exports call it, and crates/pow-cli/src/export.rs mirrors it
// (open_case_screen); both read the synthetic rows of
// schemas/fixtures/open-case-screen.v2.json and the kit's sentinels and must
// agree on each
import { holdsPersonalDetail, holdsSensitiveWords, TRADITIONS } from "./placeChangeChecks";
import { nameScreen, rulesLabelScreen } from "./placeNames";
import {
  caseStatus, creditLabel, drawFor, openCaseExportRowsWith, type OpenCaseExportScope, HOLD_CODES, JITTER_RADIUS_M, jitteredCentre, LOCATION_PRECISIONS, OPEN_CASE_COUNTRIES, OPEN_CASE_SCREEN_POLICY,
  OPEN_CASE_SCREEN_VERSION, OPEN_SENSITIVITY_QUEUES, REASON_CODES, requestsFor, screenedPublic, venueUnknown, VENUE_TYPES,
  type CommunityRequest, type HoldCode, type OpenCaseRecord, type ScreenPolicy,
} from "./openCaseContract";

export * from "./openCaseContract";

export interface ScreenInput {
  name: string;
  area_label?: string | null;
  tradition: string;
  country_code: string;
  location_precision: string;
  venue_type?: string | null;
  source_withholds?: boolean | null;
  sensitivity_queue?: string | null;
  worship_prohibited?: boolean | null;
}

export interface ScreenResult {
  version: string;
  outcome: "public" | "held";
  codes: HoldCode[];
  // public at area precision only (a venue nobody classified, under the area_only policy)
  area_only: boolean;
}

const has = (list: readonly string[], value: unknown): boolean => typeof value === "string" && list.includes(value);

// a name that carries a worship term ("Three Kings Congregational Church",
// "Ward 2", "Kingdom Hall 2", "Father's House Church") is not held for its
// number words, digits, possessives or "house": it is held only for a street
// address, a care-of form, a long number, a web address, a telephone number,
// a household, a person by title, a personal detail, or a dwelling phrase
// ("family home", "private home", "home church")
export const WORSHIP_TERM = /\b(?:church|chapel|cathedral|basilica|minster|abbey|priory|monastery|convent|friary|oratory|kirk|tabernacle|parish|congregation|fellowship|assembly|temple|mosque|masjid|musalla|gurdwara|gurudwara|mandir|synagogue|shul|marae|whare\s+karakia|whare\s+k[aā]rakia|meeting[- ]house|kingdom\s+hall|gospel\s+hall|mission\s+hall|church\s+hall|ward|stake|corps|citadel|vihara|pagoda|shrine|ashram)\b/iu;
export const DWELLING = /\b(?:family|private|our|my|his|her|their)\s+(?:homes?|houses?|residences?|flat|apartment|lounge|garage)\b|\bhome\s+(?:church|group|fellowship|meeting)\b|\bhouse\s+group\b/iu;
export const PERSON_TITLE = /\b(?:Mr|Mrs|Ms|Miss|Mx|Dr|Rev|Revd|Pastor|Fr|Imam|Rabbi|Sheikh|Pandit|Whaea|Matua|Koro|Kuia)\.?\s+\p{Lu}/u;
export function worshipNameHolds(text: string): boolean {
  const t = text.normalize("NFKC");
  return nameScreen(t) !== null || holdsPersonalDetail(t) || DWELLING.test(t) || PERSON_TITLE.test(t);
}
// why a name or a label reads as a home, a household, an address, a person or a sensitive place
function textHolds(text: string): boolean {
  if (WORSHIP_TERM.test(text.normalize("NFKC"))) return worshipNameHolds(text);
  return rulesLabelScreen(text) !== null || holdsPersonalDetail(text);
}

export function screenOpenCase(input: ScreenInput, policy: ScreenPolicy = OPEN_CASE_SCREEN_POLICY): ScreenResult {
  const codes = new Set<HoldCode>();
  const name = typeof input.name === "string" ? input.name.trim() : "";
  const label = typeof input.area_label === "string" ? input.area_label.trim() : "";
  const venue = input.venue_type;
  const country = typeof input.country_code === "string" ? input.country_code.trim().toUpperCase() : "";
  if (!name || name.length > 200 || label.length > 120) codes.add("unclassifiable");
  if (!has(TRADITIONS, input.tradition)) codes.add("unclassifiable");
  if (!has(LOCATION_PRECISIONS, input.location_precision)) codes.add("unclassifiable");
  if (!venueUnknown(venue) && !has(VENUE_TYPES, venue)) codes.add("unclassifiable");
  if (!/^[A-Z]{2}$/.test(country)) codes.add("unclassifiable");
  else if (!OPEN_CASE_COUNTRIES.includes(country)) codes.add("jurisdiction_not_cleared");
  if (venue === "home" || (name && textHolds(name)) || (label && textHolds(label))) codes.add("private_home");
  // a venue nobody classified: held, unless the policy publishes it at area precision only
  const areaOnly = venueUnknown(venue) && (policy ?? OPEN_CASE_SCREEN_POLICY).unknown_venue === "area_only";
  if (venueUnknown(venue) && !areaOnly) codes.add("venue_unknown");
  // a flag that is not a plain false holds, a missing one included
  if (input.source_withholds !== false) codes.add("source_withholds");
  if (input.worship_prohibited !== false) codes.add("worship_concealed");
  // a sensitivity queue that is not plainly open holds, a missing one included
  if (!has(OPEN_SENSITIVITY_QUEUES, input.sensitivity_queue)) codes.add("sensitivity_private");
  if ((name && holdsSensitiveWords(name)) || (label && holdsSensitiveWords(label))) codes.add("sensitivity_private");
  const sorted = HOLD_CODES.filter((c) => codes.has(c));
  return { version: OPEN_CASE_SCREEN_VERSION, outcome: sorted.length ? "held" : "public", codes: sorted, area_only: !sorted.length && areaOnly };
}

// a case as the public sees it, or null when it may not be shown: the screen
// runs again under the current version and policy, and applied community
// requests hold. a case public at area precision only is drawn as an area at
// its 0.05-degree cell, never at its point
// the full export's rows, with the screen run again on each case's text and
// fields now (a stored clearance is not trusted alone)
export function openCaseExportRows(cases: readonly OpenCaseRecord[], requests: readonly CommunityRequest[], scope: OpenCaseExportScope = "analysis", policy: ScreenPolicy = OPEN_CASE_SCREEN_POLICY): Record<string, unknown>[] {
  return openCaseExportRowsWith((c) => screenOpenCase(c, policy).outcome === "public", cases, requests, scope, policy);
}

export function publicCase(c: OpenCaseRecord, requests: readonly CommunityRequest[], policy: ScreenPolicy = OPEN_CASE_SCREEN_POLICY): Record<string, unknown> | null {
  if (c.state !== "open") return null;
  if (!screenedPublic(c.screen)) return null;
  const fresh = screenOpenCase(c, policy);
  if (fresh.outcome !== "public") return null;
  const kinds = requestsFor(c, requests);
  if (kinds.has("remove")) return null;
  const status = caseStatus(c);
  if (!status) return null;
  // under area_only an unclassified venue is always generalised: its centre
  // snapped and its radius at least the jitter radius, whatever precision it came with
  const areaOnly = fresh.area_only;
  const coarse = kinds.has("jitter") || areaOnly;
  const precision = coarse ? "area" : c.location_precision;
  const draw = drawFor(precision);
  const reasons = c.reasons.filter((r) => (REASON_CODES as readonly string[]).includes(r));
  if (fresh.area_only && !reasons.includes("venue_unknown")) reasons.push("venue_unknown");
  return {
    case_id: `oc-${c.case_serial}`,
    name: kinds.has("mask") ? null : c.name,
    tradition: c.tradition,
    location_precision: precision,
    draw,
    centre: coarse ? jitteredCentre(c.location) : { lat: c.location.lat, lon: c.location.lon },
    radius_m: coarse ? Math.max(JITTER_RADIUS_M, c.radius_m) : draw === "point" ? 0 : c.radius_m,
    area_label: c.area_label ?? null,
    reasons,
    credit: { kind: c.credit.kind, label: creditLabel(c.credit) },
    origin: c.origin,
    status,
    opened: new Date(c.created_at).toISOString().slice(0, 10),
  };
}
