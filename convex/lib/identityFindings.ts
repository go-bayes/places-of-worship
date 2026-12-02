// identity findings (definition 0.1.7, "Resumption after inactivity" and
// "Moves to another site"): the passages of a record that a review_v2
// acceptance must answer with one finding each, matched by passage_key. a
// passage is a resumption (a gap derived not in use or unknown, followed by
// a worship segment), a move (a relocated end or a moved_from link), or a
// change of community (one link ending and another beginning across one
// date, or a denomination_changed change). a record with no passage needs
// no finding.
//
// the passages are read from the segments' own dates and bases, not from
// the derived census years: a resumption is a stretch of days that no
// worship segment of any link covers, or a stated closure or reopening
// between two worship segments, so the list does not depend on which
// census years a country uses.
import type { FunctionChainInput } from "./functionChain.ts";
import { chainDateBounds, chainDateText } from "./functionChain.ts";
// a finding's dates keep the check from before deep-time stage 1 (1000 to
// 2100) until a later step gives a reviewer's dates a floor and confirmations
import { LONG_TEXT_MAX, MEDIUM_TEXT_MAX, isValidPartialDateBeforeStage1 } from "./limits.ts";
import { assertChainDateMembers } from "./partialDates.ts";
import type { OccupancySegment } from "./occupancies.ts";
import { segmentBounds } from "./occupancies.ts";
import type {
  ChainDate,
  IdentityDecision,
  IdentityFinding,
  IdentityPassage,
  IdentityPassageKind,
  ListIdentityPassagesFn,
  OccupancyLinkInput,
  PlaceLinkInput,
} from "./portalContracts.ts";
import { linkKeyOf } from "./portalContracts.ts";

// the shortest rejected reading (MIN_REJECTED_READING in convex/model.ts)
export const MIN_REJECTED_READING = 8;
export const MIN_EVIDENCE_TO_SETTLE = 8;
export const MIN_ACCOUNT_SOURCE = 3;
// one decision answers at most this many findings: twenty passages with a
// competing account each
export const MAX_IDENTITY_FINDINGS = 40;
export const MAX_MOVE_DISTANCE_M = 20_000_000;

// resumed worship that neither continues nor succeeds to the earlier
// use, or that the evidence cannot place, is a new place of worship with its
// own identifier. moving periods to a new identifier is deferred, so the
// acceptance is refused with the remedy
export const RESUMPTION_REFUSAL = "This resumed worship needs its own identifier. Ask the contributor to move these periods to a new place at this point ('Add a new place here instead'), then accept each.";
// a change of community while worship continues is a dated change of
// community attributes, not a new place (definition, "Changes of community")
export const CONTINUING_WORSHIP_REFUSAL = "Worship continues at this place. Date the end of one community's period and the start of the next.";
// the bases refused as a new place while worship continues across a passage
export const NEW_PLACE_BASES: readonly IdentityDecision[] = Object.freeze(["new_candidate", "end_and_new_foundation"] as IdentityDecision[]);

// the shape of a stored period this module reads; site_occupancies rows
// carry every field
export type PassageSegmentRow = Pick<OccupancySegment,
  | "occupancy_id" | "segment_index" | "start_mode" | "start_date" | "start_not_earlier_than" | "start_not_later_than"
  | "start_basis" | "end_mode" | "end_date" | "end_not_earlier_than" | "end_not_later_than" | "end_basis" | "end_reason"
  | "still_active_asof" | "link_id" | "occurrence" | "contract_version">;

const FAR_FUTURE = "9999-12-31";

function t(value: string | undefined): string {
  return (value ?? "").trim();
}

// a period shows worship taking place when its source says so; every v1
// period does (class EST or OCC in the derivation, never OTHER or SILENT)
export function isWorshipSegment(segment: Pick<OccupancySegment, "occurrence">): boolean {
  return segment.occurrence === undefined || segment.occurrence === "took_place";
}

function dayAfter(iso: string): string {
  if (iso >= FAR_FUTURE) return FAR_FUTURE;
  const date = new Date(`${iso}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + 1);
  return date.toISOString().slice(0, 10);
}

function yearOf(iso: string | undefined): number | undefined {
  return iso === undefined ? undefined : Number(iso.slice(0, 4));
}

type Placed = {
  segment: PassageSegmentRow;
  link: string;
  startLower?: string;
  startUpper?: string;
  endLower?: string;
  // the last day the segment may cover: open and unbounded ends reach the
  // far future, so no gap is read after them
  coverEnd: string;
  sortKey: string;
};

function place(segment: PassageSegmentRow): Placed {
  const bounds = segmentBounds(segment);
  const coverEnd = bounds.open ? FAR_FUTURE : bounds.endUpper ?? FAR_FUTURE;
  return {
    segment,
    link: linkKeyOf(segment),
    startLower: bounds.startLower,
    startUpper: bounds.startUpper,
    endLower: bounds.endLower,
    coverEnd,
    sortKey: `${bounds.startLower ?? bounds.startUpper ?? "0000-00-00"}|${String(segment.segment_index).padStart(6, "0")}`,
  };
}

// the date a segment's worship began, as a chain date
export function segmentStartDate(segment: PassageSegmentRow): ChainDate | undefined {
  switch (segment.start_mode) {
    case "known":
      return { mode: "known", date: t(segment.start_date) };
    case "between":
      return { mode: "between", not_earlier_than: t(segment.start_not_earlier_than), not_later_than: t(segment.start_not_later_than) };
    case "by":
      return { mode: "by", not_later_than: t(segment.start_not_later_than) };
    default:
      return undefined;
  }
}

// the date a segment's worship ended, as a chain date. an end known only
// by its earliest date has no chain-date form; it is given as that earliest
// date, which the passage label shows as such
export function segmentEndDate(segment: PassageSegmentRow): ChainDate | undefined {
  switch (segment.end_mode) {
    case "known":
      return { mode: "known", date: t(segment.end_date) };
    case "between":
      return { mode: "between", not_earlier_than: t(segment.end_not_earlier_than), not_later_than: t(segment.end_not_later_than) };
    case "after":
      return { mode: "known", date: t(segment.end_not_earlier_than) };
    default:
      return undefined;
  }
}

function dateKey(date: ChainDate | undefined): string {
  return date === undefined ? "undated" : chainDateText(date).replaceAll(" ", "_");
}

export function passageKey(kind: IdentityPassageKind, ...parts: string[]): string {
  return [kind, ...parts].join("|");
}

// the key a moved_from link's passage takes, so the portal can name it
// before the decision is recorded
export function movedFromPassageKey(otherPlaceRef: string): string {
  return passageKey("move", "moved_from", otherPlaceRef.trim());
}

const KIND_LABEL: Record<IdentityPassageKind, string> = {
  resumption: "Worship resumed",
  move: "Moved",
  community_change: "Community changed",
};

// the fieldset label in the review form, such as "Worship resumed, 2004"
export function passageLabel(passage: Pick<IdentityPassage, "kind" | "passage_date">): string {
  const when = chainDateText(passage.passage_date);
  return when ? `${KIND_LABEL[passage.kind]}, ${when}` : KIND_LABEL[passage.kind];
}

function lowerOf(date: ChainDate): string {
  const bounds = chainDateBounds(date);
  return bounds.lower ?? bounds.upper ?? "";
}

// lists the passages of a record. a moved_from place link given with the
// decision is a move too, so the server passes the decision's links; the
// three-argument form the contract fixes reads segments and chain alone
export function listIdentityPassages(
  segments: readonly PassageSegmentRow[],
  _links: readonly OccupancyLinkInput[],
  chain: FunctionChainInput | undefined,
  placeLinks: readonly PlaceLinkInput[] = [],
): IdentityPassage[] {
  const passages = new Map<string, IdentityPassage>();
  const add = (passage: IdentityPassage) => {
    if (!passages.has(passage.passage_key)) passages.set(passage.passage_key, passage);
  };
  const worship = segments.filter(isWorshipSegment).map(place).sort((a, b) => (a.sortKey < b.sortKey ? -1 : a.sortKey > b.sortKey ? 1 : 0));
  const resumedAt = new Set<string>();

  // resumptions: a worship segment that begins after every earlier worship
  // segment of any link has ended, with at least one whole calendar year
  // between that no worship segment reaches (the derivation's unit), or
  // after a stated closure (or with a stated reopening) that no other link
  // spans
  for (let index = 1; index < worship.length; index += 1) {
    const current = worship[index];
    const earlier = worship.slice(0, index);
    const begins = current.startLower ?? current.startUpper;
    if (begins === undefined) continue;
    const coverEnd = earlier.reduce((max, row) => (row.coverEnd > max ? row.coverEnd : max), "0000-00-00");
    const byDates = current.startLower !== undefined && current.startLower > dayAfter(coverEnd)
      && (yearOf(current.startLower) as number) - (yearOf(coverEnd) as number) >= 2;
    let byBases = false;
    if (!byDates) {
      // the earlier segment that ends last governs the stated bases
      const last = earlier.reduce((best, row) => (row.coverEnd > best.coverEnd ? row : best), earlier[0]);
      const stated = last.segment.end_basis === "closure_stated" || current.segment.start_basis === "reopening_stated";
      const lastEnds = last.endLower ?? last.coverEnd;
      const othersCover = earlier.some((row) => row !== last && row.coverEnd >= begins);
      byBases = stated && last.coverEnd < FAR_FUTURE && begins >= lastEnds && !othersCover;
    }
    if (!byDates && !byBases) continue;
    const date = segmentStartDate(current.segment);
    if (date === undefined) continue;
    const key = passageKey("resumption", dateKey(date), current.link);
    resumedAt.add(current.segment.occupancy_id);
    add({ passage_key: key, kind: "resumption", passage_date: date, link_ids: [current.link], occupancy_ids: [current.segment.occupancy_id] });
  }

  // moves: a period that ends because the community moved to a different
  // property
  for (const row of worship) {
    if (row.segment.end_reason !== "relocated") continue;
    const next = worship.find((other) => other.link === row.link && other.sortKey > row.sortKey);
    const date = segmentEndDate(row.segment) ?? (next ? segmentStartDate(next.segment) : undefined) ?? segmentStartDate(row.segment);
    if (date === undefined) continue;
    add({ passage_key: passageKey("move", row.link, dateKey(date)), kind: "move", passage_date: date, link_ids: [row.link], occupancy_ids: [row.segment.occupancy_id] });
  }
  const firstStart = worship.length > 0 ? segmentStartDate(worship[0].segment) : undefined;
  for (const link of placeLinks) {
    if (link.link_type !== "moved_from") continue;
    const date = link.start ?? link.end ?? firstStart;
    if (date === undefined) continue;
    add({ passage_key: movedFromPassageKey(link.other_place_ref), kind: "move", passage_date: date, link_ids: [], occupancy_ids: [] });
  }

  // changes of community: one link's worship ends and another link's
  // worship begins across one date (the same year or the next), while the
  // first link has no worship reaching past that date. every segment of the
  // incoming link is tested, so a community that returns after another
  // community's period is a change of community too: its earlier segment
  // ended before the other community's segment did
  const byLink = new Map<string, Placed[]>();
  for (const row of worship) byLink.set(row.link, [...(byLink.get(row.link) ?? []), row]);
  for (const [incoming, rows] of byLink) {
    for (const [index, current] of rows.entries()) {
      if (resumedAt.has(current.segment.occupancy_id)) continue;
      const begins = current.startLower ?? current.startUpper;
      if (begins === undefined) continue;
      const previous = index > 0 ? rows[index - 1] : undefined;
      const beginLow = yearOf(current.startLower ?? current.startUpper) as number;
      const beginHigh = yearOf(current.startUpper ?? current.startLower) as number;
      for (const [outgoing, others] of byLink) {
        if (outgoing === incoming) continue;
        const ended = others.find((row) => {
          if (row.coverEnd >= FAR_FUTURE || row.sortKey > current.sortKey) return false;
          // the incoming community's own earlier period ended first
          if (previous !== undefined && !(previous.coverEnd < row.coverEnd)) return false;
          const endLow = yearOf(row.endLower ?? row.coverEnd) as number;
          const endHigh = yearOf(row.coverEnd) as number;
          return beginLow <= endHigh + 1 && beginHigh >= endLow;
        });
        if (ended === undefined) continue;
        if (others.some((row) => row !== ended && row.sortKey <= current.sortKey && row.coverEnd > ended.coverEnd)) continue;
        const date = segmentStartDate(current.segment);
        if (date === undefined) continue;
        add({
          // the first segment keeps the link pair alone; a return adds its date
          passage_key: index === 0
            ? passageKey("community_change", outgoing, incoming)
            : passageKey("community_change", outgoing, incoming, dateKey(date)),
          kind: "community_change",
          passage_date: date,
          link_ids: [outgoing, incoming],
          occupancy_ids: [ended.segment.occupancy_id, current.segment.occupancy_id],
        });
      }
    }
  }
  for (const change of chain?.changes ?? []) {
    if (change.change !== "denomination_changed") continue;
    add({
      passage_key: passageKey("community_change", "chain", dateKey(change.date), t(change.label)),
      kind: "community_change",
      passage_date: change.date,
      link_ids: [],
      occupancy_ids: [],
    });
  }
  return [...passages.values()].sort((a, b) => {
    const left = lowerOf(a.passage_date);
    const right = lowerOf(b.passage_date);
    if (left !== right) return left < right ? -1 : 1;
    return a.passage_key < b.passage_key ? -1 : a.passage_key > b.passage_key ? 1 : 0;
  });
}

// the contract's three-argument form
export const listIdentityPassagesFn: ListIdentityPassagesFn = (segments, links, chain) => listIdentityPassages(segments, links, chain);

// true when a worship segment of any link spans the passage date: worship
// continues across it
export function worshipContinuesAcross(segments: readonly PassageSegmentRow[], date: ChainDate): boolean {
  const bounds = chainDateBounds(date);
  const lower = bounds.lower ?? bounds.upper;
  const upper = bounds.upper ?? bounds.lower;
  if (lower === undefined || upper === undefined) return false;
  return segments.filter(isWorshipSegment).map(place).some((row) => {
    const began = row.startUpper ?? row.startLower;
    return began !== undefined && began < lower && row.coverEnd > upper;
  });
}

// true when two chain dates are the same object as stored: the same mode and
// the same raw members, an absent member distinct from an empty one
function sameChainDate(a: ChainDate, b: ChainDate): boolean {
  return a.mode === b.mode && a.date === b.date && a.not_earlier_than === b.not_earlier_than && a.not_later_than === b.not_later_than;
}

// a finding's date keeps the check from before stage 1 (1000 to 2100), except
// that it may be exactly the stored date of the passage it answers, or, for a
// moved_from passage, of the record's first other passage, which the portal
// gives an undated move: that date comes from the evidence the passages were
// derived from, which met the date checks in force, with its floor and
// confirmations, when it was written (deep-time stage 1)
function assertChainDateShape(label: string, date: ChainDate, passageDates: readonly ChainDate[] = []): void {
  if (passageDates.some((passageDate) => sameChainDate(date, passageDate))) return;
  assertChainDateMembers(label, date);
  const check = (name: string, value: string | undefined) => {
    if (!isValidPartialDateBeforeStage1(t(value))) throw new Error(`${label}: ${name} must be a date as YYYY, YYYY-MM, or YYYY-MM-DD.`);
  };
  if (date.mode === "known") check("the date", date.date);
  else if (date.mode === "between") {
    check("the earliest date", date.not_earlier_than);
    check("the latest date", date.not_later_than);
    const bounds = chainDateBounds(date);
    if ((bounds.lower ?? "") > (bounds.upper ?? "")) throw new Error(`${label}: the earliest date must not be after the latest date.`);
  } else check("the latest date", date.not_later_than);
}

// checks one finding against the identity rules: every finding names
// the reading it set aside; succeeds names the manner of passage; neither
// names why; uncertain names the evidence that would settle it
export function assertIdentityFindingShape(finding: IdentityFinding, label = "Identity finding", passageDates: readonly ChainDate[] = []): void {
  if (t(finding.passage_key).length === 0) throw new Error(`${label}: name the passage it answers.`);
  assertChainDateShape(label, finding.passage_date, passageDates);
  const rejected = t(finding.rejected_reading);
  if (rejected.length < MIN_REJECTED_READING) throw new Error(`${label}: record the reading you set aside (at least ${MIN_REJECTED_READING} characters).`);
  if (rejected.length > MEDIUM_TEXT_MAX) throw new Error(`${label}: the rejected reading must be ${MEDIUM_TEXT_MAX} characters or fewer.`);
  const source = t(finding.account_source);
  if (source.length < MIN_ACCOUNT_SOURCE) throw new Error(`${label}: name the source of this account.`);
  if (source.length > MEDIUM_TEXT_MAX) throw new Error(`${label}: the account's source must be ${MEDIUM_TEXT_MAX} characters or fewer.`);
  if (finding.relation === "succeeds" && finding.manner_of_passage === undefined) {
    throw new Error(`${label}: say how the place passed (gift, sale, lease, bequest, merger, conquest, seizure, exclusion, legal award, other or unknown).`);
  }
  if (finding.relation === "neither" && finding.neither_reason === undefined) {
    throw new Error(`${label}: say why the community neither continues nor succeeds to the earlier use.`);
  }
  if (finding.relation !== "neither" && finding.neither_reason !== undefined) {
    throw new Error(`${label}: a reason for neither applies only when the finding is neither.`);
  }
  const settle = t(finding.evidence_to_settle);
  if (finding.relation === "uncertain" && settle.length < MIN_EVIDENCE_TO_SETTLE) {
    throw new Error(`${label}: state what evidence would settle it (at least ${MIN_EVIDENCE_TO_SETTLE} characters).`);
  }
  if (settle.length > LONG_TEXT_MAX) throw new Error(`${label}: the evidence to settle it must be ${LONG_TEXT_MAX} characters or fewer.`);
  if (finding.move_distance_m !== undefined && (!Number.isFinite(finding.move_distance_m) || finding.move_distance_m < 0 || finding.move_distance_m > MAX_MOVE_DISTANCE_M)) {
    throw new Error(`${label}: the distance moved must be a number of metres from 0 to ${MAX_MOVE_DISTANCE_M}.`);
  }
}

export type IdentityFindingsCheck = {
  passages: readonly IdentityPassage[];
  findings: readonly IdentityFinding[] | undefined;
  accepting: boolean;
  identityDecision: IdentityDecision | undefined;
  placeLinks: readonly PlaceLinkInput[];
  segments: readonly PassageSegmentRow[];
};

// checks a review_v2 decision's findings against the record's passages.
// acceptance needs at least one finding for every passage; competing
// accounts are several findings on one passage, each marked competing and
// each from its own source. resumed worship found neither or uncertain is
// refused at acceptance, and a new-place basis is refused while
// worship continues across a passage
// the stored dates a finding on this passage may carry as they stand: its
// own, and for the passage of an undated moved_from link the date the portal
// falls back on, that of the first passage in the record's order that is not
// a moved_from move
function storedDatesFor(passage: IdentityPassage, passages: readonly IdentityPassage[], placeLinks: readonly PlaceLinkInput[]): ChainDate[] {
  const movedFrom = (row: IdentityPassage) => row.passage_key.startsWith(movedFromPassageKey(""));
  const dates = [passage.passage_date];
  const undatedLink = placeLinks.some((link) => link.link_type === "moved_from"
    && movedFromPassageKey(link.other_place_ref) === passage.passage_key
    && link.start === undefined && link.end === undefined);
  if (movedFrom(passage) && undatedLink) {
    const first = passages.find((row) => !movedFrom(row));
    if (first !== undefined) dates.push(first.passage_date);
  }
  return dates;
}

export function assertIdentityFindings(check: IdentityFindingsCheck): void {
  const findings = check.findings ?? [];
  if (findings.length > MAX_IDENTITY_FINDINGS) throw new Error(`A decision records at most ${MAX_IDENTITY_FINDINGS} identity findings.`);
  const byKey = new Map(check.passages.map((passage) => [passage.passage_key, passage]));
  const grouped = new Map<string, IdentityFinding[]>();
  findings.forEach((finding, index) => {
    const passage = byKey.get(finding.passage_key);
    const label = passage ? `Identity finding for "${passageLabel(passage)}"` : `Identity finding ${index + 1}`;
    assertIdentityFindingShape(finding, label, passage === undefined ? [] : storedDatesFor(passage, check.passages, check.placeLinks));
    if (passage === undefined) {
      throw new Error(`${label} names a passage the record no longer shows. Reload the task and answer its current passages.`);
    }
    grouped.set(finding.passage_key, [...(grouped.get(finding.passage_key) ?? []), finding]);
  });
  for (const [key, group] of grouped) {
    const label = passageLabel(byKey.get(key) as IdentityPassage);
    if (group.length === 1 && group[0].competing) {
      throw new Error(`"${label}": a competing account needs the other account beside it; add it, or untick competing.`);
    }
    if (group.length > 1 && group.some((finding) => !finding.competing)) {
      throw new Error(`"${label}" has ${group.length} findings: mark each as a competing account.`);
    }
    const sources = group.map((finding) => t(finding.account_source).toLowerCase());
    if (new Set(sources).size !== sources.length) throw new Error(`"${label}": each competing account names its own source.`);
    if (group.some((finding) => finding.relation === "uncertain") && !check.placeLinks.some((link) => link.link_type === "possible_continuation")) {
      throw new Error(`"${label}" is uncertain: link the earlier place as a possible continuation (identity decision uncertain), and state what evidence would settle it.`);
    }
  }
  if (check.identityDecision !== undefined && NEW_PLACE_BASES.includes(check.identityDecision)) {
    const continuing = check.passages.some((passage) => passage.kind === "community_change" || worshipContinuesAcross(check.segments, passage.passage_date));
    if (continuing) throw new Error(CONTINUING_WORSHIP_REFUSAL);
  }
  if (!check.accepting) return;
  const missing = check.passages.filter((passage) => !grouped.has(passage.passage_key));
  if (missing.length > 0) {
    throw new Error(`Record an identity finding for each passage before accepting: ${missing.map((passage) => `"${passageLabel(passage)}"`).join(", ")}.`);
  }
  for (const passage of check.passages) {
    if (passage.kind !== "resumption") continue;
    if ((grouped.get(passage.passage_key) ?? []).some((finding) => finding.relation === "neither" || finding.relation === "uncertain")) {
      throw new Error(RESUMPTION_REFUSAL);
    }
  }
}

// findings in their hashed order: by passage_key, then account_source
export function sortedFindings(findings: readonly IdentityFinding[]): IdentityFinding[] {
  return [...findings].sort((a, b) => {
    if (a.passage_key !== b.passage_key) return a.passage_key < b.passage_key ? -1 : 1;
    const left = t(a.account_source);
    const right = t(b.account_source);
    return left < right ? -1 : left > right ? 1 : 0;
  });
}
