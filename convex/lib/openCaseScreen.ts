// one screen for every open case (docs/development/open-cases.md, section 1).
// an open case is public at once when it passes, with no reviewer, so the
// screen fails closed: a field it cannot classify holds the case. the import,
// a nomination, every edit, the public query and both exports call it, and
// crates/pow-cli/src/export.rs mirrors it (open_case_screen); both read the
// synthetic rows of openCaseScreen.fixtures.json and must agree on each
import { holdsPersonalDetail, holdsSensitiveWords, TRADITIONS } from "./placeChangeChecks";
import { rulesLabelScreen } from "./placeNames";

export const OPEN_CASE_SCREEN_VERSION = "open-case-screen.v1";

// countries whose withholding rules were reviewed for open cases. a country
// is added only after that review, so a jurisdiction where worship is
// prohibited or concealed is held by default
export const OPEN_CASE_COUNTRIES: readonly string[] = ["NZ"];

export const LOCATION_PRECISIONS = ["exact", "street", "area", "reviewer_placed"] as const;
export type LocationPrecision = (typeof LOCATION_PRECISIONS)[number];

// marae and whare karakia pass: they are included by default, and a
// community may ask the project to mask, jitter or remove one
export const VENUE_TYPES = ["worship_building", "marae", "whare_karakia", "shared_venue", "home", "unknown"] as const;
export type VenueType = (typeof VENUE_TYPES)[number];

// sensitivity queues the screen knows; "private" (an attack report, say) holds
export const SENSITIVITY_QUEUES = ["none", "public", "private"] as const;

// a street place is drawn as a hollow pin at its street's centroid, which
// shows its uncertainty circle when clicked; an area place stays an area mark
export const STREET_DRAWN_AS = "hollow_pin" as const;

export const HOLD_CODES = ["private_home", "source_withholds", "sensitivity_private", "worship_concealed", "jurisdiction_not_cleared", "unclassifiable"] as const;
export type HoldCode = (typeof HOLD_CODES)[number];

export const REASON_CODES = ["not_yet_checked", "location_coarse", "location_street", "evidence_thin", "name_unconfirmed", "status_unknown", "identity_unresolved"] as const;
export type ReasonCode = (typeof REASON_CODES)[number];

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
}

const has = (list: readonly string[], value: unknown): boolean => typeof value === "string" && list.includes(value);

// why a name or a label reads as a home, a household, an address, a person or a sensitive place
function textHolds(text: string): boolean {
  return rulesLabelScreen(text) !== null || holdsPersonalDetail(text);
}

export function screenOpenCase(input: ScreenInput): ScreenResult {
  const codes = new Set<HoldCode>();
  const name = typeof input.name === "string" ? input.name.trim() : "";
  const label = typeof input.area_label === "string" ? input.area_label.trim() : "";
  const venue = input.venue_type ?? "unknown";
  const country = typeof input.country_code === "string" ? input.country_code.trim().toUpperCase() : "";
  if (!name || name.length > 200 || label.length > 120) codes.add("unclassifiable");
  if (!has(TRADITIONS, input.tradition)) codes.add("unclassifiable");
  if (!has(LOCATION_PRECISIONS, input.location_precision)) codes.add("unclassifiable");
  if (!has(VENUE_TYPES, venue)) codes.add("unclassifiable");
  if (!/^[A-Z]{2}$/.test(country)) codes.add("unclassifiable");
  else if (!OPEN_CASE_COUNTRIES.includes(country)) codes.add("jurisdiction_not_cleared");
  if (venue === "home" || (name && textHolds(name)) || (label && textHolds(label))) codes.add("private_home");
  // a flag that is not plainly false holds
  if (input.source_withholds !== false && input.source_withholds !== undefined && input.source_withholds !== null) codes.add("source_withholds");
  if (input.worship_prohibited !== false && input.worship_prohibited !== undefined && input.worship_prohibited !== null) codes.add("worship_concealed");
  const queue = input.sensitivity_queue ?? "none";
  if (!has(SENSITIVITY_QUEUES, queue) || queue === "private") codes.add("sensitivity_private");
  if ((name && holdsSensitiveWords(name)) || (label && holdsSensitiveWords(label))) codes.add("sensitivity_private");
  const sorted = HOLD_CODES.filter((c) => codes.has(c));
  return { version: OPEN_CASE_SCREEN_VERSION, outcome: sorted.length ? "held" : "public", codes: sorted };
}

// whether a stored screen result lets a case out now: the current version only
export function screenedPublic(screen: { version: string; outcome: string } | null | undefined): boolean {
  return !!screen && screen.version === OPEN_CASE_SCREEN_VERSION && screen.outcome === "public";
}

// how the map draws a case at its precision
export function drawFor(precision: string): "point" | "area" | "hollow_pin" {
  if (precision === "exact" || precision === "reviewer_placed") return "point";
  if (precision === "street") return STREET_DRAWN_AS;
  return "area";
}

// the radius of an area by its size (metres): a suburb; a locality or a town
// of 1,000 to 10,000 people; a town of 10,000 or more
export const AREA_RADIUS_M = { suburb: 2500, town: 4000, large_town: 8000 } as const;
// a jittered place is shown at a 0.05-degree cell's centre with this radius
export const JITTER_RADIUS_M = 5000;

export function jitteredCentre(p: { lat: number; lon: number }): { lat: number; lon: number } {
  const cell = 0.05;
  const snap = (x: number) => Math.round((Math.floor(x / cell) * cell + cell / 2) * 1e4) / 1e4;
  return { lat: snap(p.lat), lon: snap(p.lon) };
}

// the keys the public query returns, and nothing else
export const OPEN_CASE_PUBLIC_KEYS = ["case_id", "name", "tradition", "location_precision", "draw", "centre", "radius_m", "area_label", "reasons", "credit", "origin", "opened"] as const;

export interface OpenCaseRecord {
  case_serial: number;
  origin: "lead" | "nomination";
  name: string;
  area_label?: string | null;
  tradition: string;
  country_code: string;
  location: { lat: number; lon: number };
  location_precision: string;
  radius_m: number;
  venue_type?: string | null;
  source_withholds?: boolean | null;
  sensitivity_queue?: string | null;
  worship_prohibited?: boolean | null;
  source_ref?: string | null;
  reasons: string[];
  credit: { kind: "source" | "contributor" | "anonymous"; label: string | null };
  screen: { version: string; outcome: string; codes: string[]; at: number };
  state: string;
  created_at: number;
}

export type CommunityRequest = { kind: "mask" | "jitter" | "remove"; case_serial?: number | null; source_ref?: string | null };

// the applied community requests that cover a case
export function requestsFor(c: Pick<OpenCaseRecord, "case_serial" | "source_ref">, requests: readonly CommunityRequest[]): Set<string> {
  const kinds = new Set<string>();
  for (const r of requests) {
    if ((r.case_serial != null && r.case_serial === c.case_serial) || (r.source_ref && c.source_ref && r.source_ref === c.source_ref)) kinds.add(r.kind);
  }
  return kinds;
}

// a case as the public sees it, or null when it may not be shown: the screen
// runs again under the current version, and applied community requests hold
export function publicCase(c: OpenCaseRecord, requests: readonly CommunityRequest[]): Record<string, unknown> | null {
  if (c.state !== "open") return null;
  if (!screenedPublic(c.screen)) return null;
  if (screenOpenCase(c).outcome !== "public") return null;
  const kinds = requestsFor(c, requests);
  if (kinds.has("remove")) return null;
  const jitter = kinds.has("jitter");
  const precision = jitter ? "area" : c.location_precision;
  const draw = drawFor(precision);
  return {
    case_id: `oc-${c.case_serial}`,
    name: kinds.has("mask") ? null : c.name,
    tradition: c.tradition,
    location_precision: precision,
    draw,
    centre: jitter ? jitteredCentre(c.location) : { lat: c.location.lat, lon: c.location.lon },
    radius_m: jitter ? Math.max(JITTER_RADIUS_M, c.radius_m) : draw === "point" ? 0 : c.radius_m,
    area_label: c.area_label ?? null,
    reasons: c.reasons.filter((r) => (REASON_CODES as readonly string[]).includes(r)),
    credit: { kind: c.credit.kind, label: c.credit.kind === "anonymous" ? null : c.credit.label },
    origin: c.origin,
    opened: new Date(c.created_at).toISOString().slice(0, 10),
  };
}

// ---- exports (docs/development/open-cases.md, section 6) ---------------------
// the default analysis export leaves open cases out; the full export carries
// each case that passes the current screen and no community removal, marked
// state "open_case" with its reasons, masks and jitter applied
export type OpenCaseExportScope = "analysis" | "full";

export function openCaseExportRows(cases: readonly OpenCaseRecord[], requests: readonly CommunityRequest[], scope: OpenCaseExportScope = "analysis"): Record<string, unknown>[] {
  if (scope !== "full") return [];
  const rows: Record<string, unknown>[] = [];
  for (const c of cases) {
    const shown = publicCase(c, requests);
    if (shown) rows.push({ ...shown, state: "open_case", screen_version: c.screen.version, country_code: c.country_code });
  }
  return rows.sort((a, b) => String(a.case_id).localeCompare(String(b.case_id), "en", { numeric: true }));
}
