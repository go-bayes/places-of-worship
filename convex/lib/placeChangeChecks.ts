// the nine checks a change carries before release (one record for every
// change, section 3 of the design). every check is a rule that runs on every
// change at no token cost; a model reads a change only when a person turns
// its toggle on, which is not built here. each result is pass, fail, flag or
// not checked, with what ran it and when.

export type CheckResult = "pass" | "fail" | "flag" | "not_checked";
export type CheckId = "C1" | "C2" | "C3" | "C4" | "C5" | "C6" | "C7" | "C8" | "C9";

export interface ProposalEntry {
  facet: string;
  value: string;
  reason: string;
  evidence?: string[];
  // the value the surface showed before the edit, kept so a correction can restore it
  was?: string;
}

export interface ChecklistEntry {
  check: CheckId;
  result: CheckResult;
  by: string;
  at: number;
  note?: string;
  // a reviewer's override of a failed c1 to c7, with its reason
  override?: { reason: string; by: string; at: number };
}

export interface CheckInput {
  authorKind: "import" | "ra" | "reviewer";
  proposal: ProposalEntry[];
  basis?: string;
  sourceClaim?: { record_ref?: string; release?: string; licence?: string; attribution?: string; verbatim?: unknown } | null;
  // the place's label, screened by c8 and c9 with the rest of the change
  placeLabel?: string;
  location?: { lat: number; lon: number } | null;
  countryCode?: string | null;
  isNewPlace: boolean;
  // open changes by other authors on the same place; for a new place, open
  // changes, released new places and portal candidates within 50 m
  nearbyOpen: number;
  // for a new place: the openstreetmap objects the caller found within 50 m
  // in the september 2026 edition; undefined when the caller did not compare
  nearbyKnown?: readonly string[];
}

import { ISO_FOR_PAGE_CODE, WORLD_INTAKE_BOUNDS } from "./countryRegistry.generated";

// a stated country as its iso alpha-2 code, the code natural earth's outlines
// carry: a page code that differs is read as its iso code ("UK" is "GB")
export function isoCountry(code: string | null | undefined): string {
  const upper = String(code ?? "").trim().toUpperCase();
  return ISO_FOR_PAGE_CODE[upper] ?? upper;
}
import { countryAtOutline, hasOutline, NEAR_KM, outlineName, testOutline } from "./countries/outlines";
import { DENOMINATION_WORDS } from "./denominations.generated";
import { readsAsTelephone } from "./contactDetail";
import { holdsNumberInWords, nameScreen } from "./placeNames";

// c6's denomination list: the taxonomy's codes, openstreetmap words and labels,
// and "unknown" (entry stays at openstreetmap's bar: an unknown is allowed)
const DENOMINATION_SET: ReadonlySet<string> = new Set([...DENOMINATION_WORDS, "unknown"]);
export const isKnownDenomination = (value: string): boolean => DENOMINATION_SET.has(value.trim().toLowerCase());

export type CountryBounds = Record<string, { name: string; west: number; south: number; east: number; north: number }>;

// whether a longitude lies within a box whose east edge may pass 180
function lonWithin(lon: number, west: number, east: number): boolean {
  const e = east < west ? east + 360 : east;
  if (e - west >= 360) return true;
  let x = lon;
  while (x < west) x += 360;
  while (x >= west + 360) x -= 360;
  return x <= e;
}

export function pointInCountryBox(point: { lat: number; lon: number }, code: string, bounds: CountryBounds): boolean | null {
  const box = bounds[code.toUpperCase()];
  if (!box) return null;
  return point.lat >= box.south && point.lat <= box.north && lonWithin(point.lon, box.west, box.east);
}

// the country a point lies in, read from the country outlines alone (never
// from the country a browser stated, which this ignores): the country whose
// outline holds the point, else the nearest outline within NEAR_KM, else null
// (no country can be published, and the identifier takes ZZ)
export function countryAtPoint(point: { lat: number; lon: number }, _stated?: string | null): string | null {
  return countryAtOutline(point).code;
}

// what c3 and the release say about the country a new place will be
// registered under, before it is released
export function registrationWords(point: { lat: number; lon: number }): { country: string; words: string } {
  const at = countryAtOutline(point);
  if (!at.code) return { country: "ZZ", words: `no country's outline lies within ${NEAR_KM} km of the point, so the place will be registered as ZZ (no country)` };
  const name = outlineName(at.code) ?? at.code;
  return { country: at.code, words: at.how === "inside" ? `inside ${name}; registered as ${at.code}` : `${at.km} km from ${name}'s outline (within ${NEAR_KM} km); registered as ${at.code}` };
}

// a period of use: "<start>/<end>" in whole years, either side empty when unknown or ongoing
export const PERIOD = /^(\d{1,4})?\/(\d{1,4})?$/;

// the facets the in-map panel may propose in lane 0
export const PROPOSABLE_FACETS = ["tradition", "denomination", "worship_use", "name", "period", "start_year", "end_year"] as const;
export const TRADITIONS = ["christian", "muslim", "hindu", "buddhist", "jewish", "sikh", "shinto", "taoist", "other", "unknown"] as const;
export const WORSHIP_USE = ["in_use", "not_in_use", "unknown"] as const;
export const RULES_VERSION = "place-change-rules.v2";

// an address written out ("warden at example dot org", "warden[at]example.org")
const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}|[A-Za-z0-9._%+-]+\s*[[(]\s*at\s*[\])]\s*[A-Za-z0-9-]+|\b[A-Za-z0-9._%+-]+\s+at\s+[A-Za-z0-9-]+(?:\s+dot\s+[A-Za-z]{2,})+\b/i;
// telephone numbers: international, and new zealand and north american forms
// with spaces, dots, hyphens or brackets ("0215550199", "021 555 019",
// "(04) 499 1234", "021.555.0199", "(555) 123-4567"); never inside a decimal
const PHONE = /\+\d[\d\s.-]{7,}\d|(?<![\d.,])\b0\d{1,2}[\s.-]?\d{3}[\s.-]?\d{3,4}\b(?![.,]?\d)|\(0\d{1,2}\)\s?\d{3}[\s.-]?\d{4}\b|\(\d{3}\)\s?\d{3}[\s.-]\d{4}\b/;
const PERSONAL_WORDS = /\b(home address|lives (?:at|in)|his (?:house|home)|her (?:house|home)|their home|phone number|mobile number|date of birth)\b/i;
// "tapu" alone is not a hit: it is a word in many church names ("Te Hāhi o te
// Wairua Tapu"); "wāhi tapu" (a sacred site) is
const SENSITIVE_WORDS = /\b(restricted|w[aā]hi tapu|secret|private residence|house church in a home|do not publish|sacred site)\b/i;

// the c8 screen on any one text: an override reason is released with its
// change in lanes 1 and 2, so a reviewer's reason is screened the same way
export function holdsPersonalDetail(text: string): boolean {
  // full-width and other compatibility forms ("＠") read as their plain forms
  return [text, decoded(text), text.normalize("NFKC"), decoded(text).normalize("NFKC")].some((t) => EMAIL.test(t) || PHONE.test(t) || readsAsTelephone(t) || PERSONAL_WORDS.test(t) || holdsNumberInWords(t));
}

// a text as a browser would show it: percent-escapes and "+" in a link read as words
function decoded(text: string): string {
  try {
    return decodeURIComponent(text.replace(/\+(?=[^\d])/g, " "));
  } catch {
    return text.replace(/%20|\+/g, " ").replace(/%40/gi, "@");
  }
}

function textOf(input: CheckInput): string {
  const verbatim = input.sourceClaim?.verbatim;
  const claimText = verbatim === undefined || verbatim === null ? "" : typeof verbatim === "string" ? verbatim : JSON.stringify(verbatim);
  return [input.basis ?? "", input.placeLabel ?? "", claimText, ...input.proposal.flatMap((p) => [p.value, p.reason, ...(p.evidence ?? [])])].join(" \n ");
}

// the place's own names: its label, any proposed name and a source claim's name
export function namesOf(input: CheckInput): string[] {
  const verbatim = input.sourceClaim?.verbatim as { name?: unknown } | string | null | undefined;
  const claimName = verbatim && typeof verbatim === "object" && typeof verbatim.name === "string" ? verbatim.name : "";
  return [input.placeLabel ?? "", claimName, ...input.proposal.filter((p) => p.facet === "name").map((p) => p.value)]
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}

// the text with every occurrence of the given names blanked, longest first
export function withoutNames(text: string, names: readonly string[]): string {
  let out = text;
  for (const name of [...names].sort((a, b) => b.length - a.length)) {
    const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    out = out.replace(new RegExp(escaped, "gi"), " ");
    // the same name as JSON.stringify writes it inside a claim
    const json = JSON.stringify(name).slice(1, -1);
    if (json !== name) out = out.split(json).join(" ");
  }
  return out;
}

// a contributor's free-text note travels in the basis after this label, at
// its start or after a blank line (the panel's joinNote writes it; the
// panel's copy of the label in apps/global/panel/panel.js must stay identical,
// which placeChangeChecks.node-test.mjs asserts)
export const NOTE_LABEL = "In the contributor's words: ";

const NOTE_AFTER_BLANK_LINE = new RegExp(`\\n[ \\t]*\\n[ \\t]*${NOTE_LABEL.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`);

// the part of a basis that names a source: the text before the note, so a
// note alone names no source
export function basisSource(basis: string | undefined): string {
  const text = basis ?? "";
  if (text.trimStart().startsWith(NOTE_LABEL)) return "";
  const m = NOTE_AFTER_BLANK_LINE.exec(text);
  return m ? text.slice(0, m.index) : text;
}

export function runChecks(input: CheckInput, at: number, bounds: CountryBounds = WORLD_INTAKE_BOUNDS): ChecklistEntry[] {
  const by = `rules:${RULES_VERSION}`;
  const out: ChecklistEntry[] = [];
  const add = (check: CheckId, result: CheckResult, note?: string) => out.push({ check, result, by, at, ...(note ? { note } : {}) });

  // c1 source: an import names its source record; a person names what they saw or read
  if (input.authorKind === "import") {
    const s = input.sourceClaim;
    add("C1", s && s.release && s.licence && s.attribution ? "pass" : "fail", s ? undefined : "an import must name its source record");
  } else {
    // the note is the contributor's own words, not a source: only the text
    // before it counts
    const named = basisSource(input.basis).trim().length >= 3 || input.proposal.some((p) => (p.evidence ?? []).length > 0);
    add("C1", named ? "pass" : "fail", named ? undefined : "say what you saw or read: a link, a document or a visit");
  }
  // c2 reasons: every proposed value has a reason or an evidence link
  const unreasoned = input.proposal.filter((p) => p.reason.trim().length < 3 && (p.evidence ?? []).length === 0);
  add("C2", input.proposal.length > 0 && unreasoned.length === 0 ? "pass" : "fail", unreasoned.length ? `no reason for ${unreasoned.map((p) => p.facet).join(", ")}` : undefined);
  // c3 location: the point tested against the outline of its stated country,
  // or of the country derived from the point when none is stated (natural
  // earth's admin-0 outlines, simplified; a point within NEAR_KM of an
  // outline counts as on it). a code with no outline falls back to its
  // bounding box. an existing place keeps its location; a new one may say
  // "no location yet"
  if (input.location) {
    const p = input.location;
    const ok = Number.isFinite(p.lat) && Number.isFinite(p.lon) && Math.abs(p.lat) <= 90 && Math.abs(p.lon) <= 180;
    const stated = isoCountry(input.countryCode);
    if (!ok) add("C3", "fail", "the point is not on the earth");
    else if (stated && hasOutline(stated)) {
      const name = outlineName(stated) ?? stated;
      const at = countryAtOutline(p);
      const own = testOutline(p, stated);
      if (at.how === "inside" && at.code !== stated) add("C3", "fail", `the point lies outside ${name}, in ${outlineName(at.code!) ?? at.code}; move the pin or correct the country`);
      else if (own?.result === "inside") add("C3", "pass", `inside ${name}'s outline`);
      else if (own?.result === "near") add("C3", "pass", `${own.km} km from ${name}'s outline, within ${NEAR_KM} km`);
      else add("C3", "fail", `the point lies more than ${NEAR_KM} km outside ${name}; move the pin or correct the country`);
    } else if (stated) {
      const inside = pointInCountryBox(p, stated, bounds);
      if (inside === false) add("C3", "fail", `the point lies outside ${bounds[stated]!.name}; move the pin or correct the country`);
      else if (inside === true) add("C3", "pass", `inside ${stated} at the precision of its bounding box (no outline held)`);
      else add("C3", "not_checked", `no outline held for ${input.countryCode}`);
    } else {
      // no country stated: the country the point lies in, from the outlines
      const reg = registrationWords(p);
      if (reg.country !== "ZZ") add("C3", "pass", `no country stated; ${reg.words}`);
      else add("C3", "fail", `${reg.words}; move the pin, or a reviewer may override this check with a reason`);
    }
  } else {
    add("C3", "pass", input.isNewPlace ? "no location yet" : "location of the existing place");
  }
  // c4 duplicates: an edit is compared with other open changes on the same
  // place; a new place with open changes, released new places and portal
  // candidates within 50 m, and with the openstreetmap edition by the caller.
  // a plausible match is a flag (lane 2)
  if (!input.isNewPlace) {
    add("C4", input.nearbyOpen > 0 ? "flag" : "pass", input.nearbyOpen > 0 ? `${input.nearbyOpen} other open change(s) on this place` : "compared with the other open changes on this place");
  } else {
    const known = input.nearbyKnown?.length ?? 0;
    const hits = input.nearbyOpen + known;
    const edition = input.nearbyKnown === undefined ? "the OpenStreetMap edition was not compared" : `${known} OpenStreetMap object(s) within 50 m`;
    if (hits > 0) add("C4", "flag", `${input.nearbyOpen} project place(s) or open change(s) and ${edition}`);
    else if (input.nearbyKnown === undefined) add("C4", "not_checked", `no project place within 50 m; ${edition}`);
    else add("C4", "pass", "nothing within 50 m in the project or the OpenStreetMap edition");
  }
  // c5 worship use: in use, not in use or unknown
  const use = input.proposal.filter((p) => p.facet === "worship_use");
  add("C5", use.every((p) => (WORSHIP_USE as readonly string[]).includes(p.value)) ? "pass" : "fail");
  // c6 vocabulary: traditions and denominations in the project's lists
  const trad = input.proposal.filter((p) => p.facet === "tradition");
  const badFacet = input.proposal.find((p) => !(PROPOSABLE_FACETS as readonly string[]).includes(p.facet));
  const badDenomination = input.proposal.find((p) => p.facet === "denomination" && !isKnownDenomination(p.value));
  const tradOk = trad.every((p) => (TRADITIONS as readonly string[]).includes(p.value));
  add("C6", !badFacet && tradOk && !badDenomination ? "pass" : "fail", badFacet ? `unknown facet ${badFacet.facet}` : badDenomination ? `"${badDenomination.value}" is not in the project's denominations: choose a denomination from the list` : undefined);
  // c7 dates: none required; any given is a whole year no later than this one, start before end
  const year = new Date(at).getUTCFullYear();
  const years = input.proposal.filter((p) => p.facet === "start_year" || p.facet === "end_year");
  const yearOk = years.every((p) => /^\d{1,4}$/.test(p.value) && Number(p.value) >= 1 && Number(p.value) <= year);
  const start = years.find((p) => p.facet === "start_year");
  const end = years.find((p) => p.facet === "end_year");
  const ordered = !start || !end || Number(start.value) <= Number(end.value);
  const badPeriod = input.proposal.filter((p) => p.facet === "period").find((p) => {
    const m = PERIOD.exec(p.value);
    if (!m || (!m[1] && !m[2])) return true;
    const a = m[1] ? Number(m[1]) : null;
    const b = m[2] ? Number(m[2]) : null;
    return (a !== null && (a < 1 || a > year)) || (b !== null && (b < 1 || b > year)) || (a !== null && b !== null && a > b);
  });
  add("C7", yearOk && ordered && !badPeriod ? "pass" : "fail", badPeriod ? `the period ${badPeriod.value} is not start/end in whole years, start before end` : !yearOk || !ordered ? "a year is impossible or the start follows the end" : undefined);
  // c8 personal details and c9 sensitivity: a hit is a flag that sends the change to lane 3.
  // c9 does not read the place's own name: a word in a church's name is not a
  // reason to restrict it; the reasons, the basis and the source's other words are read
  const text = textOf(input);
  // c8 also reads the source's record, release, licence and attribution:
  // each is published with the change and sent to a model
  const claim = (input.sourceClaim ?? {}) as Record<string, unknown>;
  const claimFields = (["record_ref", "release", "licence", "attribution"] as const).map((k) => (typeof claim[k] === "string" ? claim[k] as string : "")).join(" \n ");
  // a place's own names are also read for an address, a care-of form, a
  // number pattern, a household word or a person by title (round 5, b1)
  const nameHit = namesOf(input).map(nameScreen).find((r) => r !== null);
  const claimHit = claimFields.trim() !== "" && holdsPersonalDetail(claimFields);
  add("C8", holdsPersonalDetail(text) || nameHit || claimHit ? "flag" : "pass", nameHit ? `a name holds ${nameHit}` : claimHit ? "the source's record, licence or attribution holds a contact detail" : undefined);
  add("C9", SENSITIVE_WORDS.test(withoutNames(text, namesOf(input))) ? "flag" : "pass");
  return out;
}

// lane 1 routine, lane 2 attention, lane 3 restricted
export function laneOf(checklist: readonly ChecklistEntry[]): 1 | 2 | 3 {
  if (checklist.some((c) => (c.check === "C8" || c.check === "C9") && c.result === "flag")) return 3;
  if (checklist.some((c) => c.result === "flag")) return 2;
  return 1;
}

// a failed check that no reviewer has overridden
export function hasFailure(checklist: readonly ChecklistEntry[]): boolean {
  return checklist.some((c) => c.result === "fail" && !c.override);
}

export function failedChecks(checklist: readonly ChecklistEntry[]): ChecklistEntry[] {
  return checklist.filter((c) => c.result === "fail" && !c.override);
}

export const OVERRIDABLE: readonly CheckId[] = ["C1", "C2", "C3", "C4", "C5", "C6", "C7"];

// lane after overrides: 3 for any hit on c8 or c9, 2 for a flag or any
// override, otherwise 1
export function laneAfter(checklist: readonly ChecklistEntry[]): 1 | 2 | 3 {
  const lane = laneOf(checklist);
  if (lane === 3) return 3;
  return checklist.some((c) => c.override) ? 2 : lane;
}
