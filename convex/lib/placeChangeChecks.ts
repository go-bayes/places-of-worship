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
}

export interface ChecklistEntry {
  check: CheckId;
  result: CheckResult;
  by: string;
  at: number;
  note?: string;
}

export interface CheckInput {
  authorKind: "import" | "ra" | "reviewer";
  proposal: ProposalEntry[];
  basis?: string;
  sourceClaim?: { release?: string; licence?: string; attribution?: string } | null;
  location?: { lat: number; lon: number } | null;
  isNewPlace: boolean;
  // open changes by other authors on the same place, or within 50 m of a new one
  nearbyOpen: number;
}

// the facets the in-map panel may propose in lane 0
export const PROPOSABLE_FACETS = ["tradition", "denomination", "worship_use", "name", "start_year", "end_year"] as const;
export const TRADITIONS = ["christian", "muslim", "hindu", "buddhist", "jewish", "sikh", "shinto", "taoist", "other", "unknown"] as const;
export const WORSHIP_USE = ["in_use", "not_in_use", "unknown"] as const;
export const RULES_VERSION = "place-change-rules.v0";

const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/;
const PHONE = /\+\d[\d\s-]{7,}\d|\b0\d{1,2}[\s-]\d{3}[\s-]\d{4}\b/;
const PERSONAL_WORDS = /\b(home address|lives at|his house|her house|phone number|date of birth)\b/i;
const SENSITIVE_WORDS = /\b(restricted|tapu|secret|private residence|house church in a home|do not publish|sacred site)\b/i;

function textOf(input: CheckInput): string {
  return [input.basis ?? "", ...input.proposal.flatMap((p) => [p.value, p.reason, ...(p.evidence ?? [])])].join(" \n ");
}

export function runChecks(input: CheckInput, at: number): ChecklistEntry[] {
  const by = `rules:${RULES_VERSION}`;
  const out: ChecklistEntry[] = [];
  const add = (check: CheckId, result: CheckResult, note?: string) => out.push({ check, result, by, at, ...(note ? { note } : {}) });

  // c1 source: an import names its source record; a person names what they saw or read
  if (input.authorKind === "import") {
    const s = input.sourceClaim;
    add("C1", s && s.release && s.licence && s.attribution ? "pass" : "fail", s ? undefined : "an import must name its source record");
  } else {
    const named = (input.basis ?? "").trim().length >= 3 || input.proposal.some((p) => (p.evidence ?? []).length > 0);
    add("C1", named ? "pass" : "fail", named ? undefined : "say what you saw or read: a link, a document or a visit");
  }
  // c2 reasons: every proposed value has a reason or an evidence link
  const unreasoned = input.proposal.filter((p) => p.reason.trim().length < 3 && (p.evidence ?? []).length === 0);
  add("C2", input.proposal.length > 0 && unreasoned.length === 0 ? "pass" : "fail", unreasoned.length ? `no reason for ${unreasoned.map((p) => p.facet).join(", ")}` : undefined);
  // c3 location: a valid point, or an existing place, or "no location yet" on a new one
  if (input.location) {
    const ok = Number.isFinite(input.location.lat) && Number.isFinite(input.location.lon) && Math.abs(input.location.lat) <= 90 && Math.abs(input.location.lon) <= 180;
    add("C3", ok ? "pass" : "fail", ok ? "country outline not checked by the backend" : "the point is not on the earth");
  } else {
    add("C3", "pass", input.isNewPlace ? "no location yet" : "location of the existing place");
  }
  // c4 duplicates: another open change on the same place or within 50 m is a flag (lane 2)
  add("C4", input.nearbyOpen > 0 ? "flag" : "pass", input.nearbyOpen > 0 ? `${input.nearbyOpen} other open change(s) nearby` : "compared with open changes; the tile edition is compared in the browser only");
  // c5 worship use: in use, not in use or unknown
  const use = input.proposal.filter((p) => p.facet === "worship_use");
  add("C5", use.every((p) => (WORSHIP_USE as readonly string[]).includes(p.value)) ? "pass" : "fail");
  // c6 vocabulary: traditions in the project's list
  const trad = input.proposal.filter((p) => p.facet === "tradition");
  const badFacet = input.proposal.find((p) => !(PROPOSABLE_FACETS as readonly string[]).includes(p.facet));
  add("C6", !badFacet && trad.every((p) => (TRADITIONS as readonly string[]).includes(p.value)) ? "pass" : "fail", badFacet ? `unknown facet ${badFacet.facet}` : undefined);
  // c7 dates: none required; any given is a whole year no later than this one, start before end
  const year = new Date(at).getUTCFullYear();
  const years = input.proposal.filter((p) => p.facet === "start_year" || p.facet === "end_year");
  const yearOk = years.every((p) => /^\d{1,4}$/.test(p.value) && Number(p.value) >= 1 && Number(p.value) <= year);
  const start = years.find((p) => p.facet === "start_year");
  const end = years.find((p) => p.facet === "end_year");
  const ordered = !start || !end || Number(start.value) <= Number(end.value);
  add("C7", yearOk && ordered ? "pass" : "fail");
  // c8 personal details and c9 sensitivity: a hit is a flag that sends the change to lane 3
  const text = textOf(input);
  add("C8", EMAIL.test(text) || PHONE.test(text) || PERSONAL_WORDS.test(text) ? "flag" : "pass");
  add("C9", SENSITIVE_WORDS.test(text) ? "flag" : "pass");
  return out;
}

// lane 1 routine, lane 2 attention, lane 3 restricted
export function laneOf(checklist: readonly ChecklistEntry[]): 1 | 2 | 3 {
  if (checklist.some((c) => (c.check === "C8" || c.check === "C9") && c.result === "flag")) return 3;
  if (checklist.some((c) => c.result === "flag")) return 2;
  return 1;
}

export function hasFailure(checklist: readonly ChecklistEntry[]): boolean {
  return checklist.some((c) => c.result === "fail");
}
