// the public row of a released change (portal climb, round 4 repair). no text
// a person typed reaches a release bundle: a row carries facet values chosen
// from the project's vocabularies, years and periods, the generalised or
// exact location, evidence links as urls only (screened by c8; a flagged
// link is dropped), hashes, pseudonyms, each check's id and result, and the
// decision's outcome. reasons, the basis, notes, override reasons, check
// notes and a source's verbatim claim stay on the backend, readable by
// reviewers and the lead only. a place's name (a new place's label, or a
// proposed name) is the one typed value published: in lanes 1 and 2 only,
// once a reviewer confirmed it (or it is an import source's own name), and
// only when the name screens find nothing (round 5, b1; convex/lib/placeNames.ts).
// an existing place's label is a copy the browser sent and is never published;
// a lane-3 row carries no label and no name.
// `pow export verify` (crates/pow-cli/src/export.rs) refuses any row field
// this file does not write, so the two lists move together.
import { DENOMINATION_WORDS } from "./denominations.generated";
import { holdsPersonalDetail, PERIOD, PROPOSABLE_FACETS, TRADITIONS, WORSHIP_USE, type ChecklistEntry, type ProposalEntry } from "./placeChangeChecks";
import { sha256 } from "./sha256";
import { nameScreen } from "./placeNames";

// every field a released row may carry, at each level (docs/development/change-record.md)
export const PUBLIC_ROW_FIELDS = [
  "change_serial", "place_key", "place_id", "place_label", "country_code", "location", "location_precision",
  "base_version", "content_hash", "author", "author_kind", "proposal", "source_claim", "checklist", "lane",
  "state", "review_state", "corrects", "decision", "release", "events", "created_at",
] as const;
export const PUBLIC_PROPOSAL_FIELDS = ["facet", "value", "value_hash", "evidence"] as const;
export const PUBLIC_SOURCE_CLAIM_FIELDS = ["record_ref", "release", "licence", "attribution"] as const;
export const PUBLIC_CHECK_FIELDS = ["check", "result", "overridden"] as const;
export const PUBLIC_DECISION_FIELDS = ["outcome", "by", "at", "decision_hash"] as const;
export const PUBLIC_RELEASE_FIELDS = ["by", "at", "place_version", "release_hash", "batch_id", "generalised"] as const;
export const PUBLIC_EVENT_FIELDS = ["kind", "by", "role", "at", "event_hash"] as const;

const DENOMINATIONS: ReadonlySet<string> = new Set([...DENOMINATION_WORDS, "unknown"]);

// whether a facet's value is one the project's vocabulary, or a year or
// period, holds (a name is typed and is judged by the lane, not here)
export function isVocabularyValue(facet: string, value: string): boolean {
  const v = value.trim();
  switch (facet) {
    case "tradition": return (TRADITIONS as readonly string[]).includes(v);
    case "worship_use": return (WORSHIP_USE as readonly string[]).includes(v);
    case "denomination": return DENOMINATIONS.has(v.toLowerCase());
    case "start_year":
    case "end_year": return /^\d{1,4}$/.test(v);
    case "period": { const m = PERIOD.exec(v); return !!m && !!(m[1] || m[2]); }
    default: return false;
  }
}

// a link as it may be published: an http(s) url with no account part, whose
// text (decoded) holds no personal detail; anything else is dropped
export function publicLink(link: string): string | null {
  const text = link.trim();
  if (!/^https?:\/\/[^\s]+$/i.test(text)) return null;
  let url: URL;
  try { url = new URL(text); } catch { return null; }
  if (url.username || url.password) return null;
  let decoded = text;
  try { decoded = decodeURIComponent(text.replace(/\+/g, " ")); } catch { return null; }
  if (decoded.includes("@") || holdsPersonalDetail(decoded) || holdsPersonalDetail(text)) return null;
  return text;
}

// one proposal entry as it may be published, or null when it is dropped:
// a name is published in lanes 1 and 2 only; a value outside its vocabulary
// (a reviewer may override c6) is published as its hash, never as typed
// a name as it may be published, or null: outside lane 3, confirmed (or the
// source's own) and passing every screen
export function publicName(text: string | null | undefined, lane: number, cleared: boolean): string | null {
  const t = (text ?? "").trim();
  if (!t || lane === 3 || !cleared) return null;
  if (nameScreen(t) || holdsPersonalDetail(t)) return null;
  return t;
}

export function publicEntry(p: ProposalEntry, lane: number, namesCleared = false): Record<string, unknown> | null {
  if (!(PROPOSABLE_FACETS as readonly string[]).includes(p.facet)) return null;
  const links = lane === 3 ? [] : (p.evidence ?? []).map(publicLink).filter((l): l is string => l !== null);
  const evidence = links.length ? { evidence: links } : {};
  if (p.facet === "name") {
    const name = publicName(p.value, lane, namesCleared);
    return name === null ? null : { facet: "name", value: name, ...evidence };
  }
  if (isVocabularyValue(p.facet, p.value)) return { facet: p.facet, value: p.value.trim(), ...evidence };
  return { facet: p.facet, value_hash: sha256(p.value), ...evidence };
}

export interface PublicRowInput {
  change_serial: number;
  place_key: string;
  place_id?: string;
  place_label?: string | null;
  country_code?: string | null;
  location?: { lat: number; lon: number } | null;
  base_version: string;
  content_hash: string;
  author: string;
  author_kind: string;
  proposal: ProposalEntry[];
  source_claim?: Record<string, unknown> | null;
  checklist: ChecklistEntry[];
  lane: number;
  state: string;
  review_state: string;
  corrects?: number;
  decision: { outcome: string; by: string; at: number; decision_hash: string } | null;
  release: { by: string; at: number; place_version: string; release_hash: string; batch_id?: string; generalised?: { precision: string; location: { lat: number; lon: number } } } | null;
  events: { kind: string; by: string; role: string; at: number; event_hash: string }[];
  created_at: number;
  // every typed name was confirmed by a reviewer (or is the source's own)
  names_cleared?: boolean;
  // the change proposed a new place (its label is a name); an existing place's label is never published
  new_place?: boolean;
}

// the rule pow export verify applies to a published text (reads_as_personal_detail
// in crates/pow-cli/src/export.rs), mirrored: any at sign or spelt-out "at" or
// "dot", words about where a person lives or their number, or a run of 7 to 15
// digits that starts with 0, + or a bracket. schemas/fixtures/source-claim-contact.v1.json
// holds the vectors both sides are tested against
const CONTACT_WORDS = ["lives at", "lives in", "home address", "phone number", "mobile number"];
export function readsAsContactDetail(text: string): boolean {
  const lower = text.toLowerCase();
  if (/[@\uFF20\uFE6B]/.test(lower) || lower.includes("[at]") || lower.includes("(at)") || lower.includes(" dot ")) return true;
  if (CONTACT_WORDS.some((w) => lower.includes(w))) return true;
  const chars = [...lower];
  const digit = (c: string | undefined) => c !== undefined && c >= "0" && c <= "9";
  let i = 0;
  while (i < chars.length) {
    const startOk = (chars[i] === "0" || chars[i] === "+" || chars[i] === "(") && (i === 0 || !(digit(chars[i - 1]) || chars[i - 1] === "." || chars[i - 1] === ","));
    if (startOk) {
      let digits = 0;
      let j = i;
      while (j < chars.length && (digit(chars[j]) || " .-()+".includes(chars[j]))) {
        if (digit(chars[j])) digits += 1;
        j += 1;
      }
      const wholeNumber = j >= chars.length || !/^[a-z0-9]$/i.test(chars[j]);
      const run = chars.slice(i, j);
      const separators = run.filter((c) => !digit(c)).length;
      // a plain decimal such as 169.03500 has one dot and no other mark
      const decimal = run.filter((c) => c === ".").length === 1 && separators === 1;
      if (digits >= 7 && digits <= 15 && wholeNumber && !decimal) return true;
      i = Math.max(j, i + 1);
      continue;
    }
    i += 1;
  }
  return false;
}

// a source's record, release, licence and attribution as published: a field
// that holds an email address, a telephone number or another personal detail,
// by the checks' rule or by the verifier's, is dropped (c8 flags such a
// change; this keeps it out of any bundle, so verify never refuses one)
export function publicSourceClaim(claim: Record<string, unknown>): Record<string, string> {
  return Object.fromEntries(PUBLIC_SOURCE_CLAIM_FIELDS.filter((k) => typeof claim[k] === "string" && !holdsPersonalDetail(claim[k] as string) && !readsAsContactDetail(claim[k] as string)).map((k) => [k, claim[k] as string]));
}

// the released change as its bundle row, built from the allow-lists above
export function publicRow(r: PublicRowInput): { change_serial: number; [key: string]: unknown } {
  const generalised = r.release?.generalised;
  const claim = r.source_claim ?? null;
  const proposal = r.proposal.map((p) => publicEntry(p, r.lane, r.names_cleared === true)).filter((p): p is Record<string, unknown> => p !== null);
  return {
    change_serial: r.change_serial,
    place_key: r.place_key,
    ...(r.place_id ? { place_id: r.place_id } : {}),
    // a new place's label, confirmed, screened and outside lane 3; otherwise none
    place_label: r.new_place ? publicName(r.place_label, r.lane, r.names_cleared === true) : null,
    country_code: r.country_code ?? null,
    location: generalised ? generalised.location : (r.location ?? null),
    ...(generalised ? { location_precision: generalised.precision } : {}),
    base_version: r.base_version,
    content_hash: r.content_hash,
    author: r.author,
    author_kind: r.author_kind,
    proposal,
    ...(claim ? { source_claim: publicSourceClaim(claim) } : {}),
    checklist: r.checklist.map((c) => ({ check: c.check, result: c.result, ...(c.override ? { overridden: true } : {}) })),
    lane: r.lane,
    state: r.state,
    review_state: r.review_state,
    ...(r.corrects !== undefined ? { corrects: r.corrects } : {}),
    decision: r.decision ? { outcome: r.decision.outcome, by: r.decision.by, at: r.decision.at, decision_hash: r.decision.decision_hash } : null,
    release: r.release
      ? { by: r.release.by, at: r.release.at, place_version: r.release.place_version, release_hash: r.release.release_hash, ...(r.release.batch_id ? { batch_id: r.release.batch_id } : {}), ...(generalised ? { generalised: { precision: generalised.precision, location: generalised.location } } : {}) }
      : null,
    events: r.events.map((e) => ({ kind: e.kind, by: e.by, role: e.role, at: e.at, event_hash: e.event_hash })),
    created_at: r.created_at,
  };
}
