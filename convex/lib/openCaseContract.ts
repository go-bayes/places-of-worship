// the open-case contract's constants and the rules that need no text tables
// (docs/development/open-cases.md). kept apart from the screen
// (openCaseScreen.ts) so the frozen exporter (exports.ts) can build its
// open-case member without loading the country and name tables
export const OPEN_CASE_SCREEN_VERSION = "open-case-screen.v2";

// countries whose withholding rules were reviewed for open cases. a country
// is added only after that review, so a jurisdiction where worship is
// prohibited or concealed is held by default
export const OPEN_CASE_COUNTRIES: readonly string[] = ["NZ"];

export const LOCATION_PRECISIONS = ["exact", "street", "area", "reviewer_placed"] as const;
export type LocationPrecision = (typeof LOCATION_PRECISIONS)[number];

// marae and whare karakia pass: they are included by default, and a
// community may ask the project to mask, jitter or remove one. a venue the
// source did not classify ("unknown", or none given) follows the policy below
export const VENUE_TYPES = ["worship_building", "marae", "whare_karakia", "shared_venue", "home", "unknown"] as const;
export type VenueType = (typeof VENUE_TYPES)[number];

// sensitivity queues that let a case out; "private" (an attack report, say),
// an unknown queue and a missing one hold
export const SENSITIVITY_QUEUES = ["none", "public", "private"] as const;
export const OPEN_SENSITIVITY_QUEUES: readonly string[] = ["none", "public"];

// the screen's policy for a venue nobody classified. "area_only" (the
// default) publishes it at area precision only,
// generalised to 5 km or more and never a street pin or a point, with the
// reason venue_unknown; "hold" (a deployment's choice) holds it for a reviewer
export type UnknownVenuePolicy = "hold" | "area_only";
export interface ScreenPolicy { unknown_venue: UnknownVenuePolicy }
export const OPEN_CASE_SCREEN_POLICY: Readonly<ScreenPolicy> = Object.freeze({ unknown_venue: "area_only" });

// a street place is drawn as a hollow pin at its street's centroid, which
// shows its uncertainty circle when clicked; an area place stays an area mark
export const STREET_DRAWN_AS = "hollow_pin" as const;

export const HOLD_CODES = ["private_home", "source_withholds", "sensitivity_private", "worship_concealed", "jurisdiction_not_cleared", "venue_unknown", "unclassifiable"] as const;
export type HoldCode = (typeof HOLD_CODES)[number];

export const REASON_CODES = ["not_yet_checked", "location_coarse", "location_street", "evidence_thin", "name_unconfirmed", "status_unknown", "identity_unresolved", "venue_unknown"] as const;
export type ReasonCode = (typeof REASON_CODES)[number];

// credit is structured: a fixed key, shown by the label in this table. no
// free text or address is accepted or published
export const SOURCE_CREDIT_LABELS: Readonly<Record<string, string>> = Object.freeze({
  public_directory: "a public directory",
  denomination_list: "a denomination's own list",
  news_report: "a news report",
  community_listing: "a community listing",
  project_search: "the project's own search",
  synthetic: "a synthetic test source",
});
export const SOURCE_CREDIT_KEYS: readonly string[] = Object.keys(SOURCE_CREDIT_LABELS);
export const CONTRIBUTOR_CREDIT_LABEL = "a contributor";
export type CreditKind = "source" | "contributor" | "anonymous";
export interface Credit { kind: CreditKind; key?: string | null; label?: string | null }

// the public label of a stored credit: from the table only, never a stored string
export function creditLabel(credit: Credit | null | undefined): string | null {
  if (!credit) return null;
  if (credit.kind === "contributor") return CONTRIBUTOR_CREDIT_LABEL;
  if (credit.kind === "source" && typeof credit.key === "string" && Object.prototype.hasOwnProperty.call(SOURCE_CREDIT_LABELS, credit.key)) return SOURCE_CREDIT_LABELS[credit.key];
  return null;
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
export const OPEN_CASE_PUBLIC_KEYS = ["case_id", "name", "tradition", "location_precision", "draw", "centre", "radius_m", "area_label", "reasons", "credit", "origin", "status", "opened"] as const;

// a case's status: unverified (nobody has checked it), uncertain (a source
// suggests it, thinly) or historic (worship here in the past). a historic case
// is drawn with the former and possible places, at area precision only
export const OPEN_CASE_STATUSES = ["unverified", "uncertain", "historic"] as const;
export type OpenCaseStatus = (typeof OPEN_CASE_STATUSES)[number];

// the status a case is published with: its stored status, or unverified when
// none was stored. null (kept out) for a value off the list, or a historic
// case stored finer than an area
export function caseStatus(c: { status?: string | null; location_precision: string }): OpenCaseStatus | null {
  const s = c.status ?? "unverified";
  if (!(OPEN_CASE_STATUSES as readonly string[]).includes(s)) return null;
  if (s === "historic" && c.location_precision !== "area") return null;
  return s as OpenCaseStatus;
}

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
  status?: string | null;
  reasons: string[];
  credit: Credit;
  screen: { version: string; outcome: string; codes: string[]; at: number } | null;
  state: string;
  created_at: number;
}

export type CommunityRequest = { kind: "mask" | "jitter" | "remove"; case_serial?: number | null; source_ref?: string | null };

// the applied community requests that cover a case: by its serial (kept
// across an edit and a revision) or its source reference (kept across a re-import)
export function requestsFor(c: Pick<OpenCaseRecord, "case_serial" | "source_ref">, requests: readonly CommunityRequest[]): Set<string> {
  const kinds = new Set<string>();
  for (const r of requests) {
    if ((r.case_serial != null && r.case_serial === c.case_serial) || (r.source_ref && c.source_ref && r.source_ref === c.source_ref)) kinds.add(r.kind);
  }
  return kinds;
}

// whether a stored screen result lets a case out now: the current version only
export function screenedPublic(screen: { version: string; outcome: string } | null | undefined): boolean {
  return !!screen && screen.version === OPEN_CASE_SCREEN_VERSION && screen.outcome === "public";
}

// a venue nobody classified
export const venueUnknown = (venue: unknown): boolean => venue === undefined || venue === null || venue === "unknown";

// the withholding fields as stored, plainly clear: each flag a plain false,
// an open sensitivity queue, a classified venue (or, under area_only, an
// unclassified one), a cleared country. the export's second gate, beside the
// stored screen, and what pow export verify checks on every row
export function withholdingClear(c: Pick<OpenCaseRecord, "venue_type" | "source_withholds" | "sensitivity_queue" | "worship_prohibited" | "country_code">, policy: ScreenPolicy = OPEN_CASE_SCREEN_POLICY): boolean {
  if (c.source_withholds !== false || c.worship_prohibited !== false) return false;
  if (typeof c.sensitivity_queue !== "string" || !OPEN_SENSITIVITY_QUEUES.includes(c.sensitivity_queue)) return false;
  if (c.venue_type === "home") return false;
  if (venueUnknown(c.venue_type) && policy.unknown_venue !== "area_only") return false;
  if (!venueUnknown(c.venue_type) && !(VENUE_TYPES as readonly string[]).includes(c.venue_type as string)) return false;
  return OPEN_CASE_COUNTRIES.includes(String(c.country_code));
}

// ---- the full export (docs/development/open-cases.md, section 6) -----------
// the default analysis export leaves open cases out. the full export is built
// from the stored case, not the public projection: each open case whose
// stored screen is current and public, whose withholding fields are clear and
// that no community asked to remove, marked state "open_case" with its
// reasons, its withholding fields and the community requests applied to it
export type OpenCaseExportScope = "analysis" | "full";
export const OPEN_CASE_EXPORT_KEYS = ["case_id", "state", "screen_version", "origin", "name", "area_label", "tradition", "country_code", "location_precision", "centre", "radius_m", "venue_type", "source_withholds", "sensitivity_queue", "worship_prohibited", "community_requests", "reasons", "credit", "status", "opened"] as const;

export function openCaseExportRow(c: OpenCaseRecord, requests: readonly CommunityRequest[], policy: ScreenPolicy = OPEN_CASE_SCREEN_POLICY): Record<string, unknown> | null {
  if (c.state !== "open" || !screenedPublic(c.screen) || !withholdingClear(c, policy)) return null;
  const kinds = requestsFor(c, requests);
  if (kinds.has("remove")) return null;
  const status = caseStatus(c);
  if (!status) return null;
  const areaOnly = venueUnknown(c.venue_type);
  const coarse = kinds.has("jitter") || areaOnly;
  const reasons = c.reasons.filter((r) => (REASON_CODES as readonly string[]).includes(r));
  if (venueUnknown(c.venue_type) && !reasons.includes("venue_unknown")) reasons.push("venue_unknown");
  return {
    case_id: `oc-${c.case_serial}`,
    state: "open_case",
    screen_version: c.screen!.version,
    origin: c.origin,
    name: kinds.has("mask") ? null : c.name,
    area_label: c.area_label ?? null,
    tradition: c.tradition,
    country_code: c.country_code,
    location_precision: coarse ? "area" : c.location_precision,
    centre: coarse ? jitteredCentre(c.location) : { lat: c.location.lat, lon: c.location.lon },
    radius_m: coarse ? Math.max(JITTER_RADIUS_M, c.radius_m) : drawFor(c.location_precision) === "point" ? 0 : c.radius_m,
    venue_type: venueUnknown(c.venue_type) ? "unknown" : c.venue_type,
    source_withholds: false,
    sensitivity_queue: c.sensitivity_queue,
    worship_prohibited: false,
    community_requests: [...kinds].sort(),
    reasons,
    credit: { kind: c.credit.kind, key: c.credit.kind === "source" ? (c.credit.key ?? null) : null, label: creditLabel(c.credit) },
    status,
    opened: new Date(c.created_at).toISOString().slice(0, 10),
  };
}

// admit: the screen run again on the case's text and fields at export time
// (openCaseExportRows in lib/openCaseScreen.ts passes screenOpenCase), so a
// stored clearance is never trusted on its own
export function openCaseExportRowsWith(admit: (c: OpenCaseRecord) => boolean, cases: readonly OpenCaseRecord[], requests: readonly CommunityRequest[], scope: OpenCaseExportScope = "analysis", policy: ScreenPolicy = OPEN_CASE_SCREEN_POLICY): Record<string, unknown>[] {
  if (scope !== "full") return [];
  const rows: Record<string, unknown>[] = [];
  for (const c of cases) {
    if (!admit(c)) continue;
    const row = openCaseExportRow(c, requests, policy);
    if (row) rows.push(row);
  }
  return rows.sort((a, b) => String(a.case_id).localeCompare(String(b.case_id), "en", { numeric: true }));
}
