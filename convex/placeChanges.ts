// one record for every change (portal climb, lane 0, "one loop"). a signed-in
// contributor proposes a change to one place from the main map; a reviewer
// accepts or declines it; only the lead (the pi role) releases it. every
// function checks the caller's role here, on the backend. five states (open,
// accepted, released, declined, withdrawn); each move appends an event.
//
// repeat-safety follows rapidEntry's contract: "<user>:<clientSubmissionId>"
// names one submission, and the same content from the same author while the
// first is open returns the first change. versions are checked at the moment
// of decision, as acceptances.ts refuses a moved evidence version: a change
// pins the place's version when drafted, and acceptance and release refuse a
// change whose pinned version is no longer the place's current one.
import { v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import { internalMutation, mutation, query } from "./_generated/server";
import { internal } from "./_generated/api";
import { canReview, requireUser, type ProjectRole } from "./lib/auth";
import { countryAtPoint, isoCountry, failedChecks, hasFailure, holdsPersonalDetail, registrationWords, laneAfter, OVERRIDABLE, runChecks, type ChecklistEntry, type CheckId, type ProposalEntry } from "./lib/placeChangeChecks";
import { canonicalJson, sha256 } from "./lib/sha256";
import { composeBundleManifest, composePlaceChangeBundle, PLACE_CHANGES_FILE, verifyPlaceChangeBundleFiles, type ReleasedChangeRow } from "./lib/placeChangeBundle";
import { shaFinal, shaInit, shaUpdate } from "./lib/sha256Stream";
import { publicEntry, publicName, publicRow, publicSourceClaim } from "./lib/placeChangePublic";
import { WORLD_INTAKE_BOUNDS } from "./lib/countryRegistry.generated";
import { objectHash } from "./lib/canonicalJson";
import { releaseActorRefusal, reviewerOrganisationRefusal, workosOrganisation, type OrgIdentity } from "./lib/reviewerOrganisation";
import { drawSample, generalise, mintPlaceId, PRECISIONS, registrationCountry, type Precision } from "./lib/placeChangeRelease";
import { checkPlaceId } from "./lib/placeIdentifier";
import { judgeIfToggled, ranByOf } from "./lib/judgements";
import { laneWithNames, namesConfirmed, namesHash, rowNames } from "./lib/placeNames";
import { latestWithdrawal, standingSignoff } from "./lib/signoffs";
import { calendarOf, standingOf } from "./lib/contributorPage";

const SIGNED_IN: readonly ProjectRole[] = ["ra", "reviewer", "pi", "curator", "admin"];
const PROPOSERS: readonly ProjectRole[] = ["ra", "reviewer", "pi"];
const AUTHORS: readonly ProjectRole[] = ["ra", "reviewer", "pi", "service"];
const DECIDERS: readonly ProjectRole[] = ["reviewer", "pi"];
const RELEASERS: readonly ProjectRole[] = ["pi"];
const SERVICE: readonly ProjectRole[] = ["service"];
const MAX_TEXT = 2000;
const NEAR_M = 50;
const SAMPLE_SIZE = 20;
// a batch whose spot check finds this many wrong is not released together
const WRONG_LIMIT = 3;
const IMPORT_ROWS = 100;
const PAGE_SIZE = 50;
const MAX_PAGE = 200;
// a bundle file is stored in chunks of at most this many characters (under
// 0.75 MB of utf-8), so no row nears the backend's document size limit
const CHUNK_CHARS = 180000;

// a new place is keyed by its own first change from proposal on
export const newPlaceKey = (serial: number): string => `change:${serial}`;
// the change that proposed a new place (not a later edit of a released one)
export const isNewOrigin = (row: { place_key: string; change_serial: number }): boolean => row.place_key === newPlaceKey(row.change_serial);
const PLACE_ID = /^[A-Z]{2}-\d{2}-\d{2}-\d{5}$/;

// the key a caller's place key names: a minted identifier is read as the key
// of the place it was minted for; "change:<serial>" must name a released new
// place (an open candidate is changed by its author, or decided)
export async function resolvePlaceKey(ctx: QueryCtx | MutationCtx, placeKey: string, forWrite: boolean): Promise<string> {
  if (PLACE_ID.test(placeKey)) {
    if (!checkPlaceId(placeKey).ok) throw new Error(`${placeKey} is not a valid place identifier (its check digit does not match).`);
    const row = await ctx.db.query("place_identifiers").withIndex("by_place_id", (q) => q.eq("place_id", placeKey)).unique();
    if (!row) throw new Error(`No place has the identifier ${placeKey}.`);
    return row.place_key;
  }
  const m = /^change:([1-9][0-9]*)$/.exec(placeKey);
  if (m && forWrite) {
    const origin = await ctx.db.query("place_changes").withIndex("by_serial", (q) => q.eq("change_serial", Number(m[1]))).unique();
    if (!origin || !isNewOrigin(origin)) throw new Error(`Change ${m[1]} did not propose a new place.`);
    if (origin.state !== "released") throw new Error(`The new place of change ${m[1]} is not released yet; its author revises it, or a reviewer decides it.`);
  }
  return placeKey;
}

// the counter a change is counted under: an open change with a failed check,
// or one a later release overtook (stale), cannot be accepted yet
function countKey(row: { state: string; lane: number; checklist: unknown; stale?: boolean }): string {
  return row.state === "open" && (hasFailure(row.checklist as ChecklistEntry[]) || row.stale === true) ? "open:blocked" : `${row.state}:${row.lane}`;
}
// each change is counted under its key, and under its key for its author, so
// a reviewer's queue can leave out the changes they proposed; under its
// author's tallies (the contributor counts); and, while an import is open,
// under its source (the lead's sources list). every count is read from these
// rows, never by reading the changes, so each stays exact at any size
const authorKey = (key: string, author: unknown) => `${key}@${String(author)}`;
type Countable = { state: string; lane: number; checklist: unknown; stale?: boolean; author_user_id: unknown; author_kind?: string; source_claim?: unknown; decision?: { outcome: string; withheld?: boolean } | null; revises?: number };
export const AUTHOR_TALLIES = ["proposed", "accepted", "declined", "withheld", "accepted_after_revision", "open", "withdrawn"] as const;
const sourceGroupOf = (claim: unknown): string | null => {
  const source = sourceOf(claim);
  const c = claim as { licence?: unknown; attribution?: unknown } | null | undefined;
  return source && c ? canonicalJson([source, String(c.licence ?? ""), String(c.attribution ?? "")]) : null;
};
function keysOf(row: Countable): string[] {
  const key = countKey(row);
  const keys = [key, authorKey(key, row.author_user_id)];
  const a = `author:${String(row.author_user_id)}:`;
  keys.push(`${a}proposed`);
  if (row.decision?.outcome === "accepted") {
    keys.push(`${a}accepted`);
    if (row.revises !== undefined) keys.push(`${a}accepted_after_revision`);
  }
  if (row.decision?.outcome === "declined") keys.push(row.decision.withheld ? `${a}withheld` : `${a}declined`);
  if (row.state === "open") keys.push(`${a}open`);
  if (row.state === "withdrawn") keys.push(`${a}withdrawn`);
  const group = row.author_kind === "import" && row.state === "open" ? sourceGroupOf(row.source_claim) : null;
  if (group) {
    keys.push(`source:open:${group}`);
    if (row.lane === 1 && (row.checklist as ChecklistEntry[]).every((x) => x.result === "pass")) keys.push(`source:clean:${group}`);
  }
  return keys;
}
async function bumpRow(ctx: MutationCtx, row: Countable, by: number): Promise<void> {
  for (const key of keysOf(row)) await bump(ctx, key, by);
}
async function bump(ctx: MutationCtx, key: string, by: number): Promise<void> {
  const row = await ctx.db.query("place_change_counts").withIndex("by_key", (q) => q.eq("key", key)).unique();
  if (row) await ctx.db.patch(row._id, { n: row.n + by });
  else await ctx.db.insert("place_change_counts", { key, n: by });
}
async function readCount(ctx: QueryCtx | MutationCtx, key: string): Promise<number> {
  return (await ctx.db.query("place_change_counts").withIndex("by_key", (q) => q.eq("key", key)).unique())?.n ?? 0;
}
// every patch of a change's state, lane or checklist goes through here, so
// the counters move in the same transaction
type ChangePatch = Partial<Omit<Doc<"place_changes">, "_id" | "_creationTime">>;
export async function patchChange(ctx: MutationCtx, row: Doc<"place_changes">, patchIn: ChangePatch): Promise<Doc<"place_changes">> {
  // a change with a name a person typed is never in lane 1, whoever sets its lane (b1)
  const patch = patchIn.lane === 1 && rowNames({ ...row, ...patchIn }).length ? { ...patchIn, lane: 2 } : patchIn;
  const merged = { ...row, ...patch } as Doc<"place_changes">;
  const key = countKey(merged);
  const next = (merged.count_key === key ? merged : { ...merged, count_key: key }) as Doc<"place_changes">;
  await ctx.db.patch(row._id, next.count_key === row.count_key ? patch : { ...patch, count_key: key });
  const before = new Set(keysOf(row));
  const after = new Set(keysOf(next));
  for (const k of before) if (!after.has(k)) await bump(ctx, k, -1);
  for (const k of after) if (!before.has(k)) await bump(ctx, k, 1);
  return next;
}

const proposalEntry = v.object({ facet: v.string(), value: v.string(), reason: v.string(), evidence: v.optional(v.array(v.string())), was: v.optional(v.string()) });
const point = v.object({ lat: v.number(), lon: v.number() });

function assertText(label: string, value: string, max = MAX_TEXT): void {
  if (value.length > max) throw new Error(`The ${label} is longer than ${max} characters.`);
}

// a contributor's pseudonymous label: never a name, initials or address
export function pseudonymOf(userId: Id<"users"> | string): string {
  return `contributor-${sha256(`place-change-pseudonym:${String(userId)}`).slice(0, 6)}`;
}

// the caller, with the account the surface was opened under: a tab left open
// after the account changed in another tab cannot write under the new one
async function requireCaller(ctx: QueryCtx | MutationCtx, roles: readonly ProjectRole[], expectedUserKey: string): Promise<Doc<"users">> {
  const user = await requireUser(ctx, roles);
  if (expectedUserKey !== pseudonymOf(user._id)) {
    throw new Error("This was opened by another account. Reload the page to continue as the account now signed in.");
  }
  return user;
}

// reviewer and lead writes through workos need the reviewers' organisation
async function requireDecider(ctx: MutationCtx, roles: readonly ProjectRole[], expectedUserKey: string): Promise<Doc<"users">> {
  const user = await requireCaller(ctx, roles, expectedUserKey);
  const refusal = reviewerOrganisationRefusal((await ctx.auth.getUserIdentity()) as OrgIdentity | null);
  if (refusal) throw new Error(refusal);
  return user;
}

function metres(a: { lat: number; lon: number }, b: { lat: number; lon: number }): number {
  const r = 6371008.8;
  const dLat = ((b.lat - a.lat) * Math.PI) / 180;
  const dLon = ((b.lon - a.lon) * Math.PI) / 180;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos((a.lat * Math.PI) / 180) * Math.cos((b.lat * Math.PI) / 180) * Math.sin(dLon / 2) ** 2;
  return 2 * r * Math.asin(Math.sqrt(h));
}

// a 0.01-degree grid cell; the cells a 50 m circle can touch
export function gridCell(p: { lat: number; lon: number }): string {
  return `${Math.floor(p.lat * 100)}:${Math.floor(p.lon * 100)}`;
}
function cellsNear(p: { lat: number; lon: number }): string[] {
  const dLat = 0.0006;
  const dLon = 0.0006 / Math.max(0.05, Math.cos((p.lat * Math.PI) / 180));
  const out = new Set<string>();
  for (const a of [-dLat, 0, dLat]) for (const b of [-dLon, 0, dLon]) out.add(gridCell({ lat: p.lat + a, lon: p.lon + b }));
  return [...out];
}

// the location the place was last released at, generalised, or null when no
// released change on it was generalised
async function generalisedLocationOf(ctx: QueryCtx | MutationCtx, placeKey: string): Promise<{ lat: number; lon: number } | null> {
  const rows = await ctx.db.query("place_changes").withIndex("by_place_key", (q) => q.eq("place_key", placeKey)).collect();
  const latest = rows.filter((r) => r.state === "released" && r.release?.generalised).sort((a, b) => b.release!.at - a.release!.at)[0];
  return latest?.release?.generalised?.location ?? null;
}

// whether any released change on the place was released at a generalised location
async function releasedGeneralised(ctx: QueryCtx | MutationCtx, placeKey: string): Promise<boolean> {
  const rows = await ctx.db.query("place_changes").withIndex("by_place_key", (q) => q.eq("place_key", placeKey)).collect();
  return rows.some((r) => r.state === "released" && r.release?.generalised);
}

// the place's version: the serial of its latest released change, or v0
export async function placeVersion(ctx: QueryCtx | MutationCtx, placeKey: string): Promise<string> {
  if (placeKey === "new") return "v0";
  const rows = await ctx.db.query("place_changes").withIndex("by_place_key", (q) => q.eq("place_key", placeKey)).collect();
  const released = rows.filter((r) => r.state === "released" && r.release).sort((a, b) => a.release!.at - b.release!.at);
  return released.length ? `v${released[released.length - 1].change_serial}` : "v0";
}

// facets that move together: a period of use and the older start and end years
const facetGroup = (facet: string): string => (facet === "start_year" || facet === "end_year" ? "period" : facet);
const FACET_WORDS: Record<string, string> = { name: "name", tradition: "tradition", denomination: "denomination", worship_use: "worship use", period: "period of use" };
const facetWords = (facets: string[]): string => facets.map((f) => FACET_WORDS[f] ?? f).join(" and ");

// what a later release changed on the place that this change also proposes.
// a change drafted on an earlier version stays acceptable unless a release
// since its base changed one of its facets; null when nothing it proposes moved
export type Stale = { current: string; facets: string[] };
// reads shared within one query or mutation: each place's released changes
// and each source's sign-offs are read once, however many changes name them
export type Reads = { released: Map<string, Doc<"place_changes">[]>; signoffs: Map<string, Doc<"place_change_source_signoffs">[]> };
export const newReads = (): Reads => ({ released: new Map(), signoffs: new Map() });

async function releasedOn(ctx: QueryCtx | MutationCtx, placeKey: string, reads?: Reads): Promise<Doc<"place_changes">[]> {
  const hit = reads?.released.get(placeKey);
  if (hit) return hit;
  const rows = await ctx.db.query("place_changes").withIndex("by_place_key", (q) => q.eq("place_key", placeKey)).collect();
  const released = rows.filter((r) => r.state === "released" && r.release).sort((a, b) => a.release!.at - b.release!.at);
  reads?.released.set(placeKey, released);
  return released;
}

export async function staleFor(ctx: QueryCtx | MutationCtx, row: { place_key: string; change_serial?: number; state?: string; base_version: string; proposal: { facet: string }[] }, reads?: Reads): Promise<Stale | null> {
  if (row.place_key === "new") return null;
  // an unreleased new place has no release that could have moved it
  if (row.change_serial !== undefined && row.state !== "released" && row.place_key === newPlaceKey(row.change_serial)) return null;
  const released = await releasedOn(ctx, row.place_key, reads);
  const current = released.length ? `v${released[released.length - 1].change_serial}` : "v0";
  if (current === row.base_version) return null;
  // the releases after the base; an unknown base counts every release as later
  const baseIndex = row.base_version === "v0" ? -1 : released.findIndex((r) => `v${r.change_serial}` === row.base_version);
  const later = released.slice(baseIndex + 1);
  const mine = new Set(row.proposal.map((p) => facetGroup(p.facet)));
  const facets = [...new Set(later.flatMap((r) => r.proposal.map((p) => facetGroup(p.facet))).filter((f) => mine.has(f)))];
  return facets.length ? { current, facets } : null;
}

// review state, apart from provenance: "reviewed" when a named reviewer (or
// the lead) accepted the change one by one; a change released on the rules
// alone, or not yet decided, is "not yet reviewed"
export function reviewStateOf(row: Doc<"place_changes">): "reviewed" | "not yet reviewed" {
  return row.decision?.outcome === "accepted" && !row.decision.on_rules ? "reviewed" : "not yet reviewed";
}

// an import's source: the part of its record reference before the first colon
// ("<source>:<release>:<record>")
export function sourceOf(claim: unknown): string | null {
  const ref = (claim as { record_ref?: unknown } | null | undefined)?.record_ref;
  if (typeof ref !== "string" || !ref.trim()) return null;
  return ref.includes(":") ? ref.slice(0, ref.indexOf(":")) : ref;
}

// the lead's sign-off that covers this change's source, licence and attribution
async function signoffFor(ctx: QueryCtx | MutationCtx, row: Doc<"place_changes">, reads?: Reads): Promise<Doc<"place_change_source_signoffs"> | null> {
  const claim = row.source_claim as { licence?: string; attribution?: string } | undefined;
  const source = sourceOf(claim);
  if (!claim || !source) return null;
  let rows = reads?.signoffs.get(source);
  if (!rows) {
    rows = await ctx.db.query("place_change_source_signoffs").withIndex("by_source", (q) => q.eq("source", source)).collect();
    reads?.signoffs.set(source, rows);
  }
  return standingSignoff(rows, String(claim.licence ?? ""), String(claim.attribution ?? ""));
}

// an open import the lead's lane-1 batch takes without a reviewer's
// acceptance: from a signed-off source, in lane 1, every check passing and
// nothing flagged. returns the sign-off, or null
async function onRulesSignoff(ctx: QueryCtx | MutationCtx, row: Doc<"place_changes">, reads?: Reads): Promise<Doc<"place_change_source_signoffs"> | null> {
  if (row.author_kind !== "import" || row.state !== "open" || row.lane !== 1) return null;
  // marked wrong in an earlier sample: a reviewer decides it now
  if (row.decision?.outcome === "returned") return null;
  if (!(row.checklist as ChecklistEntry[]).every((c) => c.result === "pass")) return null;
  return signoffFor(ctx, row, reads);
}

// what the lead's lane-1 batch would take now: accepted lane-1 changes, and
// open imports from signed-off sources that pass every check; one per place
// (the oldest), none with a failed check, a self-accepted decision, or a
// later release on its facets
async function batchCandidates(ctx: QueryCtx | MutationCtx, reads: Reads = newReads()): Promise<{ row: Doc<"place_changes">; signoff: Doc<"place_change_source_signoffs"> | null }[]> {
  const acceptedRows = await ctx.db.query("place_changes").withIndex("by_state_lane", (q) => q.eq("state", "accepted").eq("lane", 1)).collect();
  const openImports = (await ctx.db.query("place_changes").withIndex("by_state_lane", (q) => q.eq("state", "open").eq("lane", 1)).collect()).filter((r) => r.author_kind === "import");
  const all: { row: Doc<"place_changes">; signoff: Doc<"place_change_source_signoffs"> | null }[] = acceptedRows.map((row) => ({ row, signoff: null }));
  for (const row of openImports) {
    const signoff = await onRulesSignoff(ctx, row, reads);
    if (signoff) all.push({ row, signoff });
  }
  all.sort((a, b) => a.row.change_serial - b.row.change_serial);
  const seen = new Set<string>();
  const out: typeof all = [];
  for (const c of all) {
    const r = c.row;
    if (r.decision && r.decision.by === r.author_user_id) continue;
    if (hasFailure(r.checklist as ChecklistEntry[])) continue;
    if (r.place_key !== "new" && seen.has(r.place_key)) continue;
    if (await staleFor(ctx, r, reads)) continue;
    seen.add(r.place_key);
    out.push(c);
  }
  return out;
}

async function changeOrThrow(ctx: QueryCtx | MutationCtx, serial: number): Promise<Doc<"place_changes">> {
  const row = await ctx.db.query("place_changes").withIndex("by_serial", (q) => q.eq("change_serial", serial)).unique();
  if (!row) throw new Error(`Change ${serial} does not exist.`);
  return row;
}

async function appendEvent(ctx: MutationCtx, serial: number, kind: Doc<"place_change_events">["kind"], user: Doc<"users">, role: string, at: number, note?: string): Promise<void> {
  const body = { change_serial: serial, kind, actor_user_id: String(user._id), actor_role: role, at, ...(note ? { note } : {}) };
  await ctx.db.insert("place_change_events", { ...body, actor_user_id: user._id, event_hash: sha256(canonicalJson(body)) });
}

// a change the personal-details screen (c8) flagged or failed is never
// released, in any lane: the lead withholds it, and its author may withdraw it
// and propose it again without the detail
export function hasPersonalDetail(checklist: readonly ChecklistEntry[]): boolean {
  return checklist.some((c) => c.check === "C8" && (c.result === "flag" || c.result === "fail"));
}
const PERSONAL_DETAIL = {
  reason: "It holds a personal detail (C8 Personal details: an email, a telephone number or words about a person), so it is never released.",
  remedy: "Withhold it. Its author can withdraw it and propose it again without the detail.",
};
const NO_LOCATION = {
  reason: "It has no location, so there is nothing to release at a generalised location.",
  remedy: "Withhold it, or its author can withdraw it; either way its author can propose it again with a location.",
};
// lane 3 offers the lead only "withhold" when the change holds a personal
// detail or has no location to generalise; null when release is open too
export function withholdOnly(row: { lane: number; checklist: unknown; location?: { lat: number; lon: number } | null }): { reason: string; remedy: string } | null {
  if (hasPersonalDetail(row.checklist as ChecklistEntry[])) return PERSONAL_DETAIL;
  if (row.lane === 3 && !row.location) return NO_LOCATION;
  return null;
}

const CHECK_NAMES: Record<string, string> = { C1: "Source", C2: "Reasons", C3: "Location", C4: "Duplicates", C5: "Worship use", C6: "Vocabulary", C7: "Dates", C8: "Personal details", C9: "Sensitivity" };

// why the viewer's next action on this change is not open, and what would
// open it; null when it is open (accept or decline for a reviewer, release
// for the lead, nothing to do for anyone else)
function blockedFor(row: Doc<"place_changes">, viewer: Doc<"users">, stale: Stale | null): { reason: string; remedy: string } | null {
  const failed = failedChecks(row.checklist as ChecklistEntry[]);
  const failedText = failed.map((c) => `${c.check} ${CHECK_NAMES[c.check]}${c.note ? ` (${c.note})` : ""}`).join("; ");
  const mine = row.author_user_id === viewer._id;
  const decider = viewer.roles.includes("reviewer") || viewer.roles.includes("pi");
  if (row.state === "open") {
    if (mine) {
      if (failed.length) return { reason: `It cannot be accepted: ${failedText}.`, remedy: "Withdraw it and suggest it again with the missing reason or source, or wait for a reviewer to override the check with a reason." };
      if (decider) return { reason: "You proposed this change, so another reviewer decides it.", remedy: "Leave it for another reviewer in the queue." };
      return null;
    }
    if (!decider) return null;
    if (row.lane === 3 && !failed.length) {
      if (!viewer.roles.includes("pi")) return { reason: "Lane 3 (restricted) is decided by the lead one by one.", remedy: "Decline it with a note if it is wrong; otherwise leave it for the lead." };
      return null;
    }
    if (stale) return { reason: `It was drafted against ${row.base_version}, but a later release (the place is now at ${stale.current}) changed the ${facetWords(stale.facets)} it proposes.`, remedy: "Decline it with a note; the author suggests it again on the current place." };
    if (failed.length) return { reason: `A failed check blocks acceptance: ${failedText}.`, remedy: failed.every((c) => (OVERRIDABLE as readonly string[]).includes(c.check)) ? "Override each failed check with a reason (the change then goes to lane 2), or decline it with a note." : "Decline it with a note." };
    return null;
  }
  if (row.state === "accepted" && viewer.roles.includes("pi")) {
    if (row.lane === 3) return null;
    if (stale) return { reason: `It was accepted on ${row.base_version}, but a later release (the place is now at ${stale.current}) changed the ${facetWords(stale.facets)} it proposes.`, remedy: "Decline it; its author suggests it again on the current place." };
  }
  return null;
}

// the typed names still waiting for a reviewer's confirmation, or null
function nameToConfirm(row: Doc<"place_changes">): string[] | null {
  const names = rowNames(row);
  return names.length && !namesConfirmed(row) ? names : null;
}
const confirmFirst = (names: readonly string[]): string =>
  `Confirm the name first: "${names.join('", "')}". A reviewer confirms each name a person typed, as its own step, before the change is accepted.`;

// a contributor who hides their pseudonym (their display choice, "hidden")
// is named "a contributor" from then on to other contributors (the ra role)
// and to the public: on change cards, in a place's history (portal work
// too), in the contributor counts, and in release bundles frozen after the
// choice. reviewers, the lead and the service account still see who made
// each change, everywhere (cards, queues, a batch's sample, history, a
// change's record). the author still sees their own pseudonym. the choice is
// read once per request (loadHidden, in each query that names authors) and
// kept with the viewer's record; an author is named as before where it was
// not read. bundles frozen before the choice are left as they are; no hash is
// of the names a bundle shows (the hashes are of stored account ids, which no
// bundle carries). a reviewer's or the lead's own decisions, overrides and
// releases keep the pseudonym: the choice covers authorship only
export const HIDDEN_AUTHOR = "a contributor";
const HIDDEN_AUTHORS = new WeakMap<object, Set<string>>();
async function loadHidden(ctx: QueryCtx | MutationCtx, viewer: Doc<"users">): Promise<void> {
  // reviewers, the lead and the service account see every author
  if (canReview(viewer.roles)) { HIDDEN_AUTHORS.set(viewer, new Set()); return; }
  const rows = await ctx.db.query("place_change_contributors").collect();
  HIDDEN_AUTHORS.set(viewer, new Set(rows.filter((r) => r.display === "hidden").map((r) => String(r.user_id))));
}
// whether one person has turned sharing off (for a read that names one author)
async function authorHidden(ctx: QueryCtx | MutationCtx, userId: Id<"users">): Promise<boolean> {
  const pref = await ctx.db.query("place_change_contributors").withIndex("by_user", (q) => q.eq("user_id", userId)).unique();
  return pref?.display === "hidden";
}
function authorName(userId: Id<"users"> | string, viewer: Doc<"users">): string {
  if (String(userId) === String(viewer._id)) return pseudonymOf(userId);
  return HIDDEN_AUTHORS.get(viewer)?.has(String(userId)) ? HIDDEN_AUTHOR : pseudonymOf(userId);
}

function summary(row: Doc<"place_changes">, viewer: Doc<"users">, stale: Stale | null = null) {
  const checklist = row.checklist as ChecklistEntry[];
  const generalised = row.release?.generalised ?? null;
  // a released lane-3 change shows another contributor what its bundle row
  // shows: no label, basis, reasons, notes or override reasons, and the
  // source's published fields only. reviewers, the lead and its author see it whole
  const asBundle = row.state === "released" && row.lane === 3 && !canReview(viewer.roles) && row.author_user_id !== viewer._id;
  if (asBundle) {
    return {
      ...summaryWhole(row, viewer, checklist, generalised, stale),
      place_label: null,
      basis: null,
      proposal: row.proposal.map((p) => publicEntry(p, 3)).filter((p): p is Record<string, unknown> => p !== null),
      source_claim: row.source_claim ? publicSourceClaim(row.source_claim as Record<string, unknown>) : null,
      checklist: checklist.map((c) => ({ check: c.check, result: c.result, ...(c.override ? { overridden: true } : {}) })),
      decision: row.decision ? { outcome: row.decision.outcome, by: pseudonymOf(row.decision.by), at: row.decision.at, note: null } : null,
      name_to_confirm: null,
    };
  }
  return summaryWhole(row, viewer, checklist, generalised, stale);
}

function summaryWhole(row: Doc<"place_changes">, viewer: Doc<"users">, checklist: ChecklistEntry[], generalised: { precision: string; location: { lat: number; lon: number } } | null, stale: Stale | null) {
  return {
    serial: row.change_serial,
    place_key: row.place_key,
    place_id: row.place_id ?? null,
    place_label: row.place_label ?? null,
    country_code: row.country_code ?? null,
    // a lane-3 change released at a generalised location shows only that
    // location to anyone but a reviewer or the lead
    location: generalised && !canReview(viewer.roles) ? null : (row.location ?? null),
    generalised,
    state: row.state,
    // a change with a failed check is in no lane until it is fixed or overridden
    lane: hasFailure(checklist) ? null : row.lane,
    base_version: row.base_version,
    author: authorName(row.author_user_id, viewer),
    author_kind: row.author_kind,
    mine: row.author_user_id === viewer._id,
    basis: row.basis ?? null,
    proposal: row.proposal,
    source_claim: generalised && !canReview(viewer.roles) && row.source_claim ? (({ verbatim: _v, ...rest }) => rest)(row.source_claim as Record<string, unknown>) : (row.source_claim ?? null),
    checklist: checklist.map((c) => (c.override ? { ...c, override: { reason: c.override.reason, by: pseudonymOf(c.override.by), at: c.override.at } } : c)),
    decision: row.decision ? { outcome: row.decision.outcome, by: pseudonymOf(row.decision.by), at: row.decision.at, note: row.decision.note } : null,
    release: row.release ? { by: pseudonymOf(row.release.by), at: row.release.at, place_version: row.release.place_version, batch_id: row.release.batch_id ?? null } : null,
    corrects: row.corrects ?? null,
    revises: row.revises ?? null,
    review_state: reviewStateOf(row),
    on_rules: row.decision?.on_rules ? { batch_id: row.decision.on_rules.batch_id, source: row.decision.on_rules.source } : null,
    blocked: blockedFor(row, viewer, stale),
    // a new place not yet released: the country its identifier will take, said
    // before the release (ZZ where no outline lies within 2 km)
    registers_as: isNewOrigin(row) && !row.place_id && row.location ? registrationWords(row.location) : null,
    // lane 3: why the lead may only withhold this change, with what its author can do
    withhold_only: row.lane === 3 && (row.state === "open" || row.state === "accepted") ? withholdOnly(row) : null,
    // b1: the names a person typed, which a reviewer confirms as shown before
    // accepting; null when there are none or they are confirmed
    name_to_confirm: nameToConfirm(row),
    name_confirmed: row.name_confirmed && namesConfirmed(row) ? { by: pseudonymOf(row.name_confirmed.by), at: row.name_confirmed.at } : null,
    created_at: row.created_at,
  };
}

// who is signed in, as the panel needs it: roles and a pseudonymous key
export const session = query({
  args: {},
  handler: async (ctx) => {
    const user = await requireUser(ctx, [...SIGNED_IN, "service"]);
    return { user_key: pseudonymOf(user._id), roles: user.roles };
  },
});

type NewChange = {
  submissionKey: string;
  placeKey: string;
  placeLabel?: string;
  countryCode?: string;
  location?: { lat: number; lon: number };
  baseVersion: string;
  basis?: string;
  proposal: ProposalEntry[];
  nearbyKnown?: string[];
  corrects?: number;
  sourceClaim?: { record_ref: string; release: string; licence: string; attribution: string; verbatim: unknown };
  importBatchId?: string;
  clientRowId?: string;
  revises?: number;
};

function checkShape(c: NewChange): void {
  if (!/^(osm:[nwr][1-9][0-9]*|task:[A-Za-z0-9_.:-]{1,120}|change:[1-9][0-9]*|new)$/.test(c.placeKey)) throw new Error("The place key is malformed.");
  if (c.proposal.length < 1 || c.proposal.length > 12) throw new Error("A change proposes between one and twelve values.");
  for (const p of c.proposal) {
    assertText("value", p.value, 300);
    assertText("reason", p.reason);
    assertText("earlier value", p.was ?? "", 300);
    for (const e of p.evidence ?? []) assertText("evidence link", e, 500);
    // a value the same as the one shown is no change: refused before it is saved
    if (p.was !== undefined && p.facet !== "period" && p.was.trim().toLowerCase() === p.value.trim().toLowerCase()) {
      throw new Error(`The proposed ${FACET_WORDS[facetGroup(p.facet)] ?? p.facet} is the same as the current value (${p.was.trim()}). Give a different value, or leave it as "No change".`);
    }
  }
  assertText("basis", c.basis ?? "");
  assertText("place label", c.placeLabel ?? "", 300);
  if (c.countryCode !== undefined && !/^[A-Za-z]{2}$/.test(c.countryCode)) throw new Error("The country code is two letters.");
  if ((c.nearbyKnown?.length ?? 0) > 50) throw new Error("At most fifty nearby objects are named.");
}

// open changes by others on the place; for a new place, open changes,
// released new places and portal candidates within 50 m
// the open tasks with no openstreetmap identity, read once per mutation however
// many rows an import carries
type TaskCache = { unmatched?: Doc<"tasks">[] };
async function nearbyCount(ctx: MutationCtx, user: Doc<"users">, c: NewChange, cache: TaskCache = {}): Promise<number> {
  if (c.placeKey !== "new") {
    const rows = await ctx.db.query("place_changes").withIndex("by_place_key", (q) => q.eq("place_key", c.placeKey)).collect();
    return rows.filter((r) => r.state === "open" && r.author_user_id !== user._id).length;
  }
  if (!c.location) return 0;
  const here = c.location;
  let n = 0;
  for (const cell of cellsNear(here)) {
    const rows = await ctx.db.query("place_changes").withIndex("by_grid_cell", (q) => q.eq("grid_cell", cell)).collect();
    n += rows.filter((r) => r.author_user_id !== user._id && (r.state === "open" || r.state === "released" || r.state === "accepted") && r.location && metres(here, r.location) <= NEAR_M).length;
  }
  cache.unmatched ??= await ctx.db.query("tasks").withIndex("by_osm", (q) => q.eq("matched_osm_id", undefined)).take(2000);
  n += cache.unmatched.filter((t) => {
    const coords = t.geometry && Array.isArray(t.geometry.coordinates) ? t.geometry.coordinates : null;
    return coords && !TERMINAL_TASK.includes(String(t.status)) && metres(here, { lat: Number(coords[1]), lon: Number(coords[0]) }) <= NEAR_M;
  }).length;
  return n;
}

async function insertChange(ctx: MutationCtx, user: Doc<"users">, c: NewChange, cache: TaskCache = {}): Promise<{ serial: number; repeated: boolean; place_key: string }> {
  checkShape(c);
  // the same submission returns the first change
  const repeat = await ctx.db.query("place_changes").withIndex("by_submission_key", (q) => q.eq("submission_key", c.submissionKey)).unique();
  if (repeat) return { serial: repeat.change_serial, repeated: true, place_key: repeat.place_key };
  const proposal: ProposalEntry[] = c.proposal.map((p) => ({ facet: p.facet, value: p.value.trim(), reason: p.reason.trim(), ...(p.evidence?.length ? { evidence: p.evidence } : {}), ...(p.was !== undefined ? { was: p.was } : {}) }));
  const authorKind = user.roles.includes("service") ? "import" : user.roles.includes("ra") && !canReview(user.roles) ? "ra" : "reviewer";
  const contentHash = sha256(canonicalJson({ author: String(user._id), place_key: c.placeKey, base_version: c.baseVersion, location: c.location ?? null, basis: (c.basis ?? "").trim(), proposal, source_claim: c.sourceClaim ?? null }));
  const sameContent = await ctx.db.query("place_changes").withIndex("by_content_hash", (q) => q.eq("content_hash", contentHash)).collect();
  // an import's repeated content returns the first change whatever its state;
  // a person's, the first while it is open
  const first = authorKind === "import" ? sameContent[0] : sameContent.find((r) => r.state === "open");
  if (first) return { serial: first.change_serial, repeated: true, place_key: first.place_key };
  const current = await placeVersion(ctx, c.placeKey);
  if (c.baseVersion !== current) throw new Error(`This place has changed since you opened it (now ${current}). Reload the place and draft again.`);
  const now = Date.now();
  const checklist: ChecklistEntry[] = runChecks({
    authorKind,
    proposal,
    basis: c.basis,
    sourceClaim: c.sourceClaim ?? null,
    placeLabel: c.placeLabel,
    location: c.location ?? null,
    countryCode: c.countryCode ?? null,
    isNewPlace: c.placeKey === "new",
    nearbyOpen: await nearbyCount(ctx, user, c, cache),
    nearbyKnown: c.nearbyKnown,
  }, now, WORLD_INTAKE_BOUNDS);
  // a place the lead released at a generalised location stays restricted: a
  // later change on it (a correction, an edit) is flagged by c9 and so is in
  // lane 3, released only alone and generalised, never at its exact point
  if (c.placeKey !== "new" && (await releasedGeneralised(ctx, c.placeKey))) {
    const i = checklist.findIndex((x) => x.check === "C9");
    const entry: ChecklistEntry = { check: "C9", result: "flag", by: checklist[i]?.by ?? "rules", at: now, note: "the place was released at a generalised location, so its changes stay restricted" };
    if (i >= 0) checklist[i] = entry;
    else checklist.push(entry);
  }
  const last = await ctx.db.query("place_changes").withIndex("by_serial").order("desc").first();
  const serial = (last?.change_serial ?? 10000) + 1;
  // a new place is stored under its own key from proposal on
  const placeKey = c.placeKey === "new" ? newPlaceKey(serial) : c.placeKey;
  // a name a person typed (a new place's label, a proposed name) goes to lane 2 at least (b1)
  const lane = laneWithNames(laneAfter(checklist), rowNames({ place_key: placeKey, change_serial: serial, author_kind: authorKind, place_label: c.placeLabel, proposal, source_claim: c.sourceClaim }));
  await ctx.db.insert("place_changes", {
    change_serial: serial,
    content_hash: contentHash,
    submission_key: c.submissionKey,
    place_key: placeKey,
    ...(c.placeLabel ? { place_label: c.placeLabel } : {}),
    ...(c.countryCode ? { country_code: isoCountry(c.countryCode) } : {}),
    ...(c.location ? { location: c.location } : {}),
    ...(c.placeKey === "new" && c.location ? { grid_cell: gridCell(c.location) } : {}),
    base_version: c.baseVersion,
    author_user_id: user._id,
    author_kind: authorKind,
    ...(c.basis ? { basis: c.basis.trim() } : {}),
    proposal,
    ...(c.sourceClaim ? { source_claim: c.sourceClaim } : {}),
    checklist,
    lane,
    state: "open",
    ...(c.corrects !== undefined ? { corrects: c.corrects } : {}),
    ...(c.importBatchId ? { import_batch_id: c.importBatchId } : {}),
    ...(c.clientRowId ? { client_row_id: c.clientRowId } : {}),
    ...(c.revises !== undefined ? { revises: c.revises } : {}),
    count_key: countKey({ state: "open", lane, checklist }),
    created_at: now,
    updated_at: now,
  });
  await appendEvent(ctx, serial, "opened", user, authorKind, now);
  await bumpRow(ctx, { state: "open", lane, checklist, author_user_id: user._id, author_kind: authorKind, source_claim: c.sourceClaim, ...(c.revises !== undefined ? { revises: c.revises } : {}) }, 1);
  await judgeIfToggled(ctx, placeKey, serial);
  return { serial, repeated: false, place_key: placeKey };
}

function assertSubmissionId(id: string): void {
  if (!/^[A-Za-z0-9_-]{8,80}$/.test(id)) throw new Error("The submission identifier is malformed.");
}

export const propose = mutation({
  args: {
    expectedUserKey: v.string(),
    clientSubmissionId: v.string(),
    placeKey: v.string(),
    placeLabel: v.optional(v.string()),
    countryCode: v.optional(v.string()),
    location: v.optional(point),
    baseVersion: v.string(),
    basis: v.optional(v.string()),
    proposal: v.array(proposalEntry),
    nearbyKnown: v.optional(v.array(v.string())),
    corrects: v.optional(v.number()),
    // a revision: the author's open change this one replaces, withdrawn in the same step
    revises: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const user = await requireCaller(ctx, PROPOSERS, args.expectedUserKey);
    assertSubmissionId(args.clientSubmissionId);
    if (args.corrects !== undefined && (await changeOrThrow(ctx, args.corrects)).state !== "released") throw new Error(`Change ${args.corrects} is not released, so it is not corrected; withdraw or decline it instead.`);
    const replaced = args.revises !== undefined ? await changeOrThrow(ctx, args.revises) : null;
    if (replaced && (replaced.author_user_id !== user._id || replaced.state !== "open")) throw new Error(`Change ${args.revises} is not your open change, so it cannot be revised. Suggest a new change instead.`);
    const { expectedUserKey: _k, clientSubmissionId, ...rest } = args;
    // a revision of the author's own new place, not yet released, is proposed
    // again as a new place under its own key; the one it replaces is withdrawn
    const revisesNew = replaced !== null && isNewOrigin(replaced) && args.placeKey === replaced.place_key;
    const placeKey = revisesNew ? "new" : await resolvePlaceKey(ctx, args.placeKey, true);
    const out = await insertChange(ctx, user, { ...rest, placeKey, submissionKey: `${user._id}:${clientSubmissionId}` });
    let withdrew: number | null = null;
    if (replaced && !out.repeated) {
      const now = Date.now();
      await patchChange(ctx, replaced, { state: "withdrawn", updated_at: now });
      await appendEvent(ctx, replaced.change_serial, "withdrawn", user, "author", now, `revised as change ${out.serial}`);
      withdrew = replaced.change_serial;
    }
    const row = await changeOrThrow(ctx, out.serial);
    return { ...out, lane: summary(row, user).lane, blocked: blockedFor(row, user, null), revises: row.revises ?? null, withdrawn: withdrew };
  },
});

// one action corrects a released change: a new open change on the same place,
// at its current version, linked to the change it corrects. without new
// values it restores the values shown before that change
export const correct = mutation({
  args: { expectedUserKey: v.string(), clientSubmissionId: v.string(), serial: v.number(), basis: v.string(), proposal: v.optional(v.array(proposalEntry)) },
  handler: async (ctx, args) => {
    const user = await requireCaller(ctx, PROPOSERS, args.expectedUserKey);
    assertSubmissionId(args.clientSubmissionId);
    const released = await changeOrThrow(ctx, args.serial);
    if (released.state !== "released") throw new Error(`Change ${args.serial} is ${released.state}; only a released change is corrected. An open change is withdrawn by its author or declined by a reviewer.`);
    // on a place released at a generalised location, a contributor's correction
    // carries what the bundle shows: the generalised location and no label,
    // and it gives new values rather than restoring the withheld ones
    const generalisedAt = await generalisedLocationOf(ctx, released.place_key);
    const guarded = !canReview(user.roles) && (generalisedAt !== null || released.lane === 3);
    if (guarded && !args.proposal) throw new Error(`Change ${args.serial} was released at a generalised location, so its earlier values are not restored from here. Give the corrected values instead.`);
    let proposal: ProposalEntry[] | undefined = args.proposal;
    if (!proposal) {
      const restorable = released.proposal.filter((p) => p.was !== undefined);
      if (!restorable.length) throw new Error(`Change ${args.serial} kept no earlier values to restore. Give the corrected values instead.`);
      proposal = restorable.map((p) => ({ facet: p.facet, value: p.was!, reason: `restores the value before change ${args.serial}`, was: p.value }));
    }
    const out = await insertChange(ctx, user, {
      submissionKey: `${user._id}:${args.clientSubmissionId}`,
      placeKey: released.place_key,
      placeLabel: guarded ? undefined : released.place_label,
      countryCode: released.country_code,
      location: guarded ? (generalisedAt ?? undefined) : released.location,
      baseVersion: await placeVersion(ctx, released.place_key),
      basis: args.basis,
      proposal,
      corrects: released.change_serial,
    });
    return { ...out, corrects: released.change_serial };
  },
});

// a reviewer accepts or declines an open change. acceptance needs every
// failed check overridden with a reason (c1 to c7 only; an override sends
// the change to lane 2) and the place still at the version the change pinned
export const decide = mutation({
  args: {
    expectedUserKey: v.string(),
    serial: v.number(),
    outcome: v.union(v.literal("accepted"), v.literal("declined")),
    note: v.string(),
    overrides: v.optional(v.array(v.object({ check: v.string(), reason: v.string() }))),
  },
  handler: async (ctx, args) => {
    const user = await requireDecider(ctx, DECIDERS, args.expectedUserKey);
    assertText("note", args.note);
    const row = await changeOrThrow(ctx, args.serial);
    if (row.state !== "open") throw new Error(`Change ${args.serial} is ${row.state}, not open.`);
    if (row.author_user_id === user._id) throw new Error("A change is decided by someone other than its author.");
    const now = Date.now();
    let checklist = row.checklist as ChecklistEntry[];
    const overrides = args.overrides ?? [];
    if (overrides.length && args.outcome !== "accepted") throw new Error("An override goes with an acceptance.");
    if (args.outcome === "accepted") {
      const failed = new Set(failedChecks(checklist).map((c) => c.check));
      for (const o of overrides) {
        if (!(OVERRIDABLE as readonly string[]).includes(o.check)) throw new Error(`${o.check} cannot be overridden; a change it flags is decided in lane 3.`);
        if (!failed.has(o.check as CheckId)) throw new Error(`${o.check} did not fail, so there is nothing to override.`);
        if (o.reason.trim().length < 3) throw new Error(`The override of ${o.check} needs a reason.`);
        assertText("override reason", o.reason);
        if (holdsPersonalDetail(o.reason)) throw new Error(`The override reason of ${o.check} holds a personal detail (an email, a telephone number or words about a person). Write it without the detail: override reasons are kept on the change for reviewers and the lead.`);
      }
      const named = new Set(overrides.map((o) => o.check));
      const left = [...failed].filter((c) => !named.has(c));
      if (left.length) throw new Error(`A failed check blocks acceptance: ${left.map((c) => `${c} ${CHECK_NAMES[c]}`).join(", ")}. Override it with a reason, or decline the change.`);
      const stale = await staleFor(ctx, row);
      if (stale) throw new Error(`Change ${args.serial} was drafted against ${row.base_version}, but a later release (the place is now at ${stale.current}) changed the ${facetWords(stale.facets)} it proposes. It cannot be accepted; draft it again on the current place.`);
      checklist = checklist.map((c) => {
        const o = overrides.find((x) => x.check === c.check);
        return o ? { ...c, override: { reason: o.reason.trim(), by: String(user._id), at: now } } : c;
      });
    } else if (args.note.trim().length < 3) {
      throw new Error("A decline needs a note.");
    }
    const lane = laneWithNames(laneAfter(checklist), rowNames(row));
    if (lane === 3 && args.outcome === "accepted") throw new Error(`Change ${args.serial} is in lane 3 (restricted). The lead decides it one by one: released at a generalised location, or withheld with a reason.`);
    // a name a person typed is confirmed as its own step before acceptance (b1)
    const unconfirmed = args.outcome === "accepted" ? nameToConfirm(row) : null;
    if (unconfirmed) throw new Error(confirmFirst(unconfirmed));
    const decisionHash = sha256(canonicalJson({ change_serial: row.change_serial, content_hash: row.content_hash, base_version: row.base_version, outcome: args.outcome, by: String(user._id), at: now, note: args.note.trim(), overrides }));
    await patchChange(ctx, row, { state: args.outcome, checklist, lane, decision: { outcome: args.outcome, by: user._id, at: now, note: args.note.trim(), decision_hash: decisionHash }, updated_at: now });
    await appendEvent(ctx, row.change_serial, args.outcome, user, user.roles.includes("reviewer") ? "reviewer" : "pi", now, args.note.trim() || undefined);
    return { serial: row.change_serial, state: args.outcome, lane };
  },
});

// a reviewer (or the lead) confirms the names a person typed on a change, as
// shown on the card, before accepting it (b1). no state, event or verb is
// added: the confirmation is a field on the change, for these names only
export const confirmName = mutation({
  args: { expectedUserKey: v.string(), serial: v.number(), names: v.array(v.string()) },
  handler: async (ctx, args) => {
    const user = await requireDecider(ctx, DECIDERS, args.expectedUserKey);
    const row = await changeOrThrow(ctx, args.serial);
    if (row.state !== "open" && row.state !== "accepted") throw new Error(`Change ${args.serial} is ${row.state}; a name is confirmed on an open or accepted change.`);
    if (row.author_user_id === user._id) throw new Error("A change's name is confirmed by someone other than its author.");
    if (hasPersonalDetail(row.checklist as ChecklistEntry[]) || row.lane === 3) throw new Error(`Change ${args.serial} is in lane 3 (restricted), which publishes no name; the lead withholds it or releases it at a generalised location.`);
    const names = rowNames(row);
    if (!names.length) throw new Error(`Change ${args.serial} carries no name a person typed; there is nothing to confirm.`);
    const given = args.names.map((n) => n.trim());
    if (JSON.stringify(given) !== JSON.stringify(names)) throw new Error("The names shown have changed; reload the card and confirm the names it shows now.");
    const hash = namesHash(names);
    if (row.name_confirmed?.names_hash === hash) return { serial: row.change_serial, names, confirmed: true as const, repeated: true };
    await patchChange(ctx, row, { name_confirmed: { by: user._id, at: Date.now(), names_hash: hash }, updated_at: Date.now() });
    return { serial: row.change_serial, names, confirmed: true as const, repeated: false };
  },
});

// one queue by lane for reviewers and the lead, read through the state and
// lane index a page at a time; changes with a failed check are listed apart
// as "blocked". counts are exact at any size: they come from the counter rows
export const queue = query({
  args: {
    lane: v.optional(v.union(v.literal(1), v.literal(2), v.literal(3))),
    state: v.optional(v.union(v.literal("open"), v.literal("accepted"))),
    // the next page of one lane: pass the continue_cursor of that lane's page,
    // with lane and state named
    cursor: v.optional(v.union(v.string(), v.null())),
    pageSize: v.optional(v.number()),
    // "cannot be accepted yet": the viewer's blocked changes, a page at a time
    // (a failed check or a later release, through the counter index, then the
    // viewer's own open changes); name no lane or state with it
    blocked: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx, DECIDERS);
    await loadHidden(ctx, user);
    if (args.blocked) return blockedPage(ctx, user, args.cursor ?? null, args.pageSize, !!(args.lane || args.state));
    const states = args.state ? [args.state] : (["open", "accepted"] as const);
    const lanes = args.lane ? [args.lane] : [1, 2, 3];
    const size = Math.max(1, Math.min(MAX_PAGE, Math.round(args.pageSize ?? PAGE_SIZE)));
    if (args.cursor && !(args.lane && args.state)) throw new Error("A cursor pages one lane: name the lane and the state with it.");
    const after = args.cursor ? Number(args.cursor) : null;
    if (after !== null && !Number.isFinite(after)) throw new Error("The cursor is malformed.");
    // open counts are the viewer's: a change they proposed is not theirs to
    // decide, so it counts under "blocked" (cannot be accepted yet) with the
    // failed and the stale ones
    const counts = { open: { 1: 0, 2: 0, 3: 0, blocked: 0 }, accepted: { 1: 0, 2: 0, 3: 0 } };
    counts.open.blocked = await readCount(ctx, "open:blocked");
    for (const lane of [1, 2, 3] as const) {
      const own = await readCount(ctx, authorKey(`open:${lane}`, user._id));
      counts.open[lane] = (await readCount(ctx, `open:${lane}`)) - own;
      counts.open.blocked += own;
      counts.accepted[lane] = await readCount(ctx, `accepted:${lane}`);
    }
    const items = [];
    const pages: Record<string, { continue_cursor: string | null; is_done: boolean }> = {};
    const reads = newReads();
    for (const state of states) {
      for (const lane of lanes) {
        // oldest first; the cursor is the creation time of the last row read
        const rows = await ctx.db
          .query("place_changes")
          .withIndex("by_state_lane", (q) => (after !== null ? q.eq("state", state).eq("lane", lane).gt("_creationTime", after) : q.eq("state", state).eq("lane", lane)))
          .take(size + 1);
        const page = rows.slice(0, size);
        pages[`${state}:${lane}`] = { continue_cursor: rows.length > size ? String(page[page.length - 1]!._creationTime) : null, is_done: rows.length <= size };
        for (const r of page) {
          const blocked = state === "open" && (hasFailure(r.checklist as ChecklistEntry[]) || r.stale === true || r.author_user_id === user._id);
          // a lane asked for by name lists only what is in it; blocked changes
          // are listed when the whole queue is read
          if (blocked && args.lane) continue;
          items.push(summary(r, user, await staleFor(ctx, r, reads)));
        }
      }
    }
    // lane 1 first, blocked last, oldest first within each
    const rank = (s: { lane: number | null }) => (s.lane === null ? 9 : s.lane);
    items.sort((a, b) => rank(a) - rank(b) || a.serial - b.serial);
    // what the lead's lane-1 batch would take now, counted here so the lead's
    // panel says the backend's number: accepted by a reviewer, and imports
    // from signed-off sources released on the rules alone
    const batch = await batchCandidates(ctx, reads);
    const onRules = batch.filter((c) => c.signoff).length;
    return { items, counts: { ...counts, batch: { waiting: batch.length, accepted: batch.length - onRules, on_rules: onRules } }, pages };
  },
});

async function queueCounts(ctx: QueryCtx, user: Doc<"users">) {
  const counts = { open: { 1: 0, 2: 0, 3: 0, blocked: 0 }, accepted: { 1: 0, 2: 0, 3: 0 } };
  counts.open.blocked = await readCount(ctx, "open:blocked");
  for (const lane of [1, 2, 3] as const) {
    const own = await readCount(ctx, authorKey(`open:${lane}`, user._id));
    counts.open[lane] = (await readCount(ctx, `open:${lane}`)) - own;
    counts.open.blocked += own;
    counts.accepted[lane] = await readCount(ctx, `accepted:${lane}`);
  }
  return counts;
}

async function blockedPage(ctx: QueryCtx, user: Doc<"users">, cursor: string | null, pageSize: number | undefined, named: boolean) {
  if (named) throw new Error("The blocked list pages on its own: name no lane or state with it.");
  await loadHidden(ctx, user);
  const size = Math.max(1, Math.min(MAX_PAGE, Math.round(pageSize ?? PAGE_SIZE)));
  let at: { phase: "blocked" | "own"; after: number | null };
  try {
    at = cursor ? JSON.parse(cursor) : { phase: "blocked", after: null };
  } catch {
    throw new Error("The cursor is malformed.");
  }
  if (at.phase !== "blocked" && at.phase !== "own") throw new Error("The cursor is malformed.");
  const items = [];
  const reads = newReads();
  let next: string | null = null;
  if (at.phase === "blocked") {
    const rows = await ctx.db.query("place_changes").withIndex("by_count_key", (q) => (at.after !== null ? q.eq("count_key", "open:blocked").gt("_creationTime", at.after) : q.eq("count_key", "open:blocked"))).take(size + 1);
    const page = rows.slice(0, size);
    for (const r of page) items.push(summary(r, user, await staleFor(ctx, r, reads)));
    next = JSON.stringify(rows.length > size ? { phase: "blocked", after: page[page.length - 1]!._creationTime } : { phase: "own", after: null });
  } else {
    // the viewer's own open changes in a lane: blocked for them alone
    const rows = await ctx.db.query("place_changes").withIndex("by_author_state", (q) => (at.after !== null ? q.eq("author_user_id", user._id).eq("state", "open").gt("_creationTime", at.after) : q.eq("author_user_id", user._id).eq("state", "open"))).take(size + 1);
    const page = rows.slice(0, size);
    for (const r of page) if (r.count_key !== "open:blocked") items.push(summary(r, user, await staleFor(ctx, r, reads)));
    next = rows.length > size ? JSON.stringify({ phase: "own", after: page[page.length - 1]!._creationTime }) : null;
  }
  return { items, counts: await queueCounts(ctx, user), pages: { blocked: { continue_cursor: next, is_done: next === null } } };
}

// only the lead (pi) releases one change; lane 3 is withheld
export const release = mutation({
  args: { expectedUserKey: v.string(), serial: v.number(), note: v.string() },
  handler: async (ctx, args) => {
    const user = await requireDecider(ctx, RELEASERS, args.expectedUserKey);
    assertText("note", args.note);
    const row = await changeOrThrow(ctx, args.serial);
    const now = Date.now();
    const done = await releaseOne(ctx, user, row, now, args.note.trim());
    const bundle = await freezeBundle(ctx, user, [done], `place-change-release-${row.change_serial}-${now}`, now);
    return { serial: row.change_serial, state: "released" as const, place_version: `v${row.change_serial}`, place_id: done.place_id ?? null, bundle_id: bundle.bundle_id, manifest_hash: bundle.manifest_hash, released: 1 };
  },
});

// releases one accepted change and returns it as released. a new place gets
// its identifier here, minted by the backend alone and never reused. lane 3
// is released only through decideLane3, at a generalised location
async function releaseOne(ctx: MutationCtx, user: Doc<"users">, row: Doc<"place_changes">, now: number, note: string, batchId?: string, generalised?: { precision: string; location: { lat: number; lon: number } }, reads?: Reads): Promise<Doc<"place_changes">> {
  if (row.state !== "accepted" || !row.decision) throw new Error(`Change ${row.change_serial} is ${row.state}; only an accepted change is released.`);
  // independent review invariant: the accepting decision must come from someone
  // other than the change's author (on-rules imports are authored by a service
  // account and accepted by the lead's signed-off batch)
  if (row.decision.by === row.author_user_id) throw new Error("A change must be accepted by someone other than its author before release.");
  if (hasPersonalDetail(row.checklist as ChecklistEntry[])) throw new Error(`Change ${row.change_serial}: ${PERSONAL_DETAIL.reason} ${PERSONAL_DETAIL.remedy}`);
  if (row.lane === 3 && (!generalised || batchId)) throw new Error(`Change ${row.change_serial} is in lane 3 (restricted): the lead decides it one by one, released at a generalised location or withheld.`);
  if (hasFailure(row.checklist as ChecklistEntry[])) throw new Error(`Change ${row.change_serial} has a failed check that was not overridden.`);
  // a name a person typed goes out only once a reviewer confirmed it (b1); lane 3 publishes none
  if (row.lane !== 3) {
    const unconfirmed = nameToConfirm(row);
    if (unconfirmed) throw new Error(`Change ${row.change_serial}: ${confirmFirst(unconfirmed)}`);
  }
  const stale = await staleFor(ctx, row, reads);
  if (stale) throw new Error(`Change ${row.change_serial} was accepted on ${row.base_version}, but a later release (the place is now at ${stale.current}) changed the ${facetWords(stale.facets)} it proposes. It cannot be released.`);
  const placeVersionAfter = `v${row.change_serial}`;
  let placeId = row.place_id;
  let countryPatch: { country_code?: string } = {};
  if (isNewOrigin(row) && !placeId) {
    // the country of the point, by the backend's own lookup: the outlines
    // (convex/lib/countries); the browser's stated country is ignored
    const country = registrationCountry(row.location ? countryAtPoint(row.location, row.country_code) : null);
    if (country !== "ZZ" && row.country_code !== country) countryPatch = { country_code: country };
    placeId = await mintPlaceId(country, async (id) => (await ctx.db.query("place_identifiers").withIndex("by_place_id", (q) => q.eq("place_id", id)).first()) !== null);
    await ctx.db.insert("place_identifiers", { place_id: placeId, place_key: row.place_key, change_serial: row.change_serial, country_code: country, minted_by: user._id, minted_at: now });
  }
  const releaseHash = sha256(canonicalJson({ change_serial: row.change_serial, decision_hash: row.decision.decision_hash, by: String(user._id), at: now, place_version: placeVersionAfter, batch_id: batchId ?? null, ...(generalised ? { generalised } : {}) }));
  const done = await patchChange(ctx, row, { state: "released", ...countryPatch, ...(placeId ? { place_id: placeId } : {}), release: { by: user._id, at: now, note, release_hash: releaseHash, place_version: placeVersionAfter, ...(batchId ? { batch_id: batchId } : {}), ...(generalised ? { generalised } : {}) }, updated_at: now });
  await appendEvent(ctx, row.change_serial, "released", user, "pi", now, note || undefined);
  // open changes on the same place that this release overtook cannot be
  // accepted any more: they move to "cannot be accepted yet" in the counts
  if (!isNewOrigin(row)) {
    for (const o of await ctx.db.query("place_changes").withIndex("by_place_key", (q) => q.eq("place_key", row.place_key)).collect()) {
      if (o.state === "open" && o.stale !== true && o._id !== row._id && (await staleFor(ctx, o))) await patchChange(ctx, o, { stale: true });
    }
  }
  return done;
}

// the release ends in a frozen export bundle, written in the same
// transaction. its files are stored in chunks, so a batch of any size keeps
// every row well under the document size limit
async function freezeBundle(ctx: MutationCtx, user: Doc<"users">, released: Doc<"place_changes">[], bundleId: string, now: number): Promise<{ bundle_id: string; manifest_hash: string }> {
  const rows: ReleasedChangeRow[] = [];
  const countries = new Set<string>();
  for (const r of released) {
    countries.add(r.country_code ?? "ZZ");
    rows.push(await bundleRow(ctx, r));
  }
  const serials = released.map((r) => r.change_serial);
  const built = composePlaceChangeBundle({ bundleId, countryCode: countries.size === 1 ? [...countries][0]! : "ZZ", createdAt: now, frozenAt: now, rows });
  await ctx.db.insert("place_change_bundles", { bundle_id: bundleId, change_serials: serials, released_by: user._id, frozen_at: now, manifest_hash: built.manifestHash, chunked: true });
  for (const f of built.files) {
    for (let i = 0, seq = 0; i === 0 || i < f.text.length; i += CHUNK_CHARS, seq += 1) {
      await ctx.db.insert("place_change_bundle_chunks", { bundle_id: bundleId, filename: f.filename, content_type: f.content_type, seq, text: f.text.slice(i, i + CHUNK_CHARS) });
      if (!f.text.length) break;
    }
  }
  for (const r of released) await ctx.db.patch(r._id, { release: { ...r.release!, bundle_id: bundleId } });
  return { bundle_id: bundleId, manifest_hash: built.manifestHash };
}

// the lead prepares a batch release of lane 1: every accepted lane-1 change
// (one per place, the oldest) pinned with its content hash and version, and a
// random sample of about twenty drawn for the lead to read
export const prepareBatch = mutation({
  args: { expectedUserKey: v.string(), lane: v.literal(1), sampleSize: v.optional(v.number()) },
  handler: async (ctx, args) => {
    const user = await requireDecider(ctx, RELEASERS, args.expectedUserKey);
    await loadHidden(ctx, user);
    const candidates = await batchCandidates(ctx);
    const pinned = candidates.map((c) => c.row);
    const onRules = new Set(candidates.filter((c) => c.signoff).map((c) => c.row.change_serial));
    if (!pinned.length) throw new Error("No change waits for the lane-1 batch. Accept lane-1 changes in the queue, or sign off the source of an import whose checks all pass.");
    const size = Math.max(1, Math.min(pinned.length, Math.round(args.sampleSize ?? SAMPLE_SIZE)));
    const serials = pinned.map((r) => r.change_serial);
    const now = Date.now();
    // the sample is drawn by a seeded shuffle; the seed is recorded with the
    // batch, so the draw can be repeated from the pinned list
    const seed = sha256(canonicalJson({ by: String(user._id), now, serials, salt: Math.random() })).slice(0, 16);
    const sample = drawSample(serials, seed, size);
    const sampleSet = new Set(sample);
    const batchId = `lane-1-${now}-${seed.slice(0, 8)}`;
    await ctx.db.insert("place_change_releases", {
      batch_id: batchId,
      lane: 1,
      prepared_by: user._id,
      prepared_at: now,
      pinned: pinned.map((r) => ({ serial: r.change_serial, content_hash: r.content_hash, base_version: r.base_version, ...(onRules.has(r.change_serial) ? { on_rules: true } : {}) })),
      sample,
      sample_seed: seed,
    });
    return {
      batch_id: batchId,
      lane: 1 as const,
      sample_seed: seed,
      count: pinned.length,
      on_rules: onRules.size,
      // the pins as serials only: the batch row keeps each pin's hash and
      // version, and the answer stays small at thousands of changes (s5)
      pinned: pinned.map((r) => (onRules.has(r.change_serial) ? { serial: r.change_serial, on_rules: true } : { serial: r.change_serial, on_rules: false })),
      sample: pinned.filter((r) => sampleSet.has(r.change_serial)).map((r) => summary(r, user)),
    };
  },
});

// the lead releases a prepared batch after reading its sample: a verdict on
// every sampled change, fewer than three wrong, and every pinned change still
// as it was shown. a change marked wrong is not released: it returns to its
// lane as open, with the lead's verdict as its decision. a retry returns the
// first result
const releasedMessage = (released: number, returned: number): string =>
  `Released ${released} change${released === 1 ? "" : "s"}${returned ? `; ${returned} marked wrong returned to the queue` : ""}`;

// a pinned change still as it was shown, its source still signed off: the
// reason it is not, or null; a withdrawn sign-off refuses the whole batch (b4)
async function pinMoved(ctx: MutationCtx, p: { serial: number; content_hash: string; base_version: string; on_rules?: boolean }, reads: Reads): Promise<{ row: Doc<"place_changes">; signoff: Doc<"place_change_source_signoffs"> | null; moved: boolean; withdrawn: string | null }> {
  const r = await changeOrThrow(ctx, p.serial);
  // an import pinned on the rules is still open, still clean and still signed off
  const signoff = p.on_rules ? await onRulesSignoff(ctx, r, reads) : null;
  let withdrawn: string | null = null;
  if (p.on_rules && !signoff) {
    const claim = r.source_claim as { licence?: string; attribution?: string } | undefined;
    const source = sourceOf(claim);
    const w = source && claim ? await withdrawnSignoff(ctx, source, String(claim.licence ?? ""), String(claim.attribution ?? "")) : null;
    if (w) withdrawn = `The lead withdrew the sign-off of source ${source} (${w.reason}). Nothing was released; prepare the batch again.`;
  }
  const expected = p.on_rules ? "open" : "accepted";
  const moved = r.state !== expected || (p.on_rules === true && !signoff) || r.content_hash !== p.content_hash || r.base_version !== p.base_version || r.lane === 3 || !!(await staleFor(ctx, r, reads));
  return { row: r, signoff, moved, withdrawn };
}

// one pinned change of a batch the lead releases: marked wrong, it returns to
// its lane as open with the lead's verdict as its decision; otherwise it is
// accepted on the rules (an import from a signed-off source) and released
async function releasePinned(ctx: MutationCtx, user: Doc<"users">, batchId: string, row: Doc<"place_changes">, signoff: Doc<"place_change_source_signoffs"> | null, wrong: boolean, now: number, note: string, reads: Reads): Promise<Doc<"place_changes"> | null> {
  let r = row;
  if (wrong) {
    const returnNote = `marked wrong in the sample of batch ${batchId}${note ? `: ${note}` : ""}`;
    const decisionHash = sha256(canonicalJson({ change_serial: r.change_serial, content_hash: r.content_hash, base_version: r.base_version, outcome: "returned", by: String(user._id), at: now, note: returnNote, batch_id: batchId }));
    await patchChange(ctx, r, { state: "open", decision: { outcome: "returned", by: user._id, at: now, note: returnNote, decision_hash: decisionHash, returned: { batch_id: batchId } }, updated_at: now });
    await appendEvent(ctx, r.change_serial, "returned", user, "pi", now, returnNote);
    return null;
  }
  if (signoff) {
    // the lead's batch accepts an import on the rules alone: the decision
    // says so, and the change stays "not yet reviewed"
    const source = sourceOf(r.source_claim) ?? "";
    const onRulesNote = `accepted on the rules in batch ${batchId}: source ${source} signed off by the lead`;
    const onRules = { batch_id: batchId, source, signoff_hash: signoff.signoff_hash };
    const decisionHash = sha256(canonicalJson({ change_serial: r.change_serial, content_hash: r.content_hash, base_version: r.base_version, outcome: "accepted", by: String(user._id), at: now, note: onRulesNote, on_rules: onRules }));
    r = await patchChange(ctx, r, { state: "accepted", decision: { outcome: "accepted", by: user._id, at: now, note: onRulesNote, decision_hash: decisionHash, on_rules: onRules }, updated_at: now });
    await appendEvent(ctx, r.change_serial, "accepted", user, "pi", now, onRulesNote);
  }
  return releaseOne(ctx, user, r, now, note, batchId, undefined, reads);
}

// a batch larger than this is released in scheduled steps (b2): every pin is
// checked first, a page at a time, then released a page at a time, and the
// one frozen bundle is written by the last step; each step stays well under
// the backend's 1 s limit
const BATCH_INLINE = 40;
const CHECK_STEP = 250;
const RELEASE_STEP = 40;
// staged pages written into the bundle file per freeze step (about 80 KB each)
const FREEZE_PARTS = 25;
const batchBundleId = (batchId: string): string => `place-change-batch-${batchId}`;

function batchProgress(batch: Doc<"place_change_releases">) {
  const total = batch.pinned.length;
  if (batch.released) {
    const returned = batch.released.returned ?? [];
    return { batch_id: batch.batch_id, status: "released" as const, done: total, total, released: batch.released.serials.length, returned: returned.length, returned_serials: returned, message: releasedMessage(batch.released.serials.length, returned.length), serials: batch.released.serials, bundle_id: batch.released.bundle_id, manifest_hash: batch.released.manifest_hash, skipped: batch.releasing?.skipped ?? [], ...(batch.releasing ? { on_rules: batch.releasing.on_rules ?? 0 } : {}), ...(batch.releasing?.stopped ? { stopped: batch.releasing.stopped } : {}) };
  }
  const rel = batch.releasing;
  if (!rel) return { batch_id: batch.batch_id, status: "prepared" as const, done: 0, total, message: `Prepared: ${total} change${total === 1 ? "" : "s"} waiting for your release` };
  if (rel.refused) return { batch_id: batch.batch_id, status: "refused" as const, done: 0, total, message: rel.refused, refused: rel.refused };
  const done = rel.phase === "check" ? 0 : rel.phase === "release" ? rel.cursor : total;
  if (rel.phase === "freeze" || rel.phase === "seal") return { batch_id: batch.batch_id, status: "releasing" as const, done, total, message: `Writing the release bundle of ${rel.released} changes` };
  return { batch_id: batch.batch_id, status: "releasing" as const, done, total, message: rel.phase === "check" ? `Checking ${Math.min(rel.cursor, total)} of ${total} changes before release` : `Releasing ${done} of ${total} changes` };
}

export const releaseBatch = mutation({
  args: { expectedUserKey: v.string(), batchId: v.string(), verdicts: v.array(v.object({ serial: v.number(), verdict: v.union(v.literal("right"), v.literal("wrong")) })), note: v.string() },
  handler: async (ctx, args) => {
    const user = await requireDecider(ctx, RELEASERS, args.expectedUserKey);
    assertText("note", args.note);
    const batch = await ctx.db.query("place_change_releases").withIndex("by_batch_id", (q) => q.eq("batch_id", args.batchId)).unique();
    if (!batch) throw new Error(`Batch ${args.batchId} does not exist.`);
    if (batch.released) return { ...batchProgress(batch), repeated: true };
    // a retry while the steps run, or after they refused, reads where they are
    if (batch.releasing) {
      const progress = batchProgress(batch);
      if (progress.status === "refused") throw new Error(progress.refused);
      return { ...progress, repeated: true };
    }
    if (batch.prepared_by !== user._id) throw new Error("A batch is released by the lead who prepared it and read its sample.");
    const given = new Map(args.verdicts.map((x) => [x.serial, x.verdict]));
    const missing = batch.sample.filter((s) => !given.has(s));
    if (missing.length) throw new Error(`Read every sampled change first: ${missing.length} of ${batch.sample.length} have no verdict (${missing.join(", ")}).`);
    if (args.verdicts.some((x) => !batch.sample.includes(x.serial))) throw new Error("A verdict names a change outside the sample.");
    const wrong = batch.sample.filter((s) => given.get(s) === "wrong");
    if (wrong.length >= WRONG_LIMIT) throw new Error(`${wrong.length} of the ${batch.sample.length} sampled changes are wrong, so this batch is not released together. Release or decline its changes one by one, and prepare a new batch.`);
    const verdicts = batch.sample.map((s) => ({ serial: s, verdict: given.get(s)! }));
    const now = Date.now();
    const note = args.note.trim();
    if (batch.pinned.length > BATCH_INLINE) {
      // one lead action: the steps are scheduled now and run without him
      const org = workosOrganisation((await ctx.auth.getUserIdentity()) as OrgIdentity | null);
      await ctx.db.patch(batch._id, { releasing: { by: user._id, at: now, note, verdicts, phase: "check", cursor: 0, released: 0, returned: wrong, ...(org ? { org_id: org } : {}) } });
      await ctx.scheduler.runAfter(0, internal.placeChanges.releaseBatchStep, { batchId: batch.batch_id });
      const after = await ctx.db.get(batch._id);
      return { ...batchProgress(after!), repeated: false };
    }
    const reads = newReads();
    const pins = [];
    for (const p of batch.pinned) pins.push(await pinMoved(ctx, p, reads));
    const withdrawn = pins.find((x) => x.withdrawn)?.withdrawn;
    if (withdrawn) throw new Error(withdrawn);
    const selfAccepted = pins.filter((x) => x.row.decision?.by === x.row.author_user_id).map((x) => x.row.change_serial);
    if (selfAccepted.length) throw new Error(`${selfAccepted.length} change(s) in this batch lack an independent acceptance (${selfAccepted.join(", ")}). Nothing was released; prepare the batch again.`);
    const moved = pins.filter((x) => x.moved).map((x) => x.row.change_serial);
    if (moved.length) throw new Error(`${moved.length} change(s) in this batch changed after it was shown (${moved.join(", ")}). Nothing was released; prepare the batch again.`);
    const wrongSet = new Set(wrong);
    const released: Doc<"place_changes">[] = [];
    for (const { row, signoff } of pins) {
      const done = await releasePinned(ctx, user, batch.batch_id, row, signoff, wrongSet.has(row.change_serial), now, note, reads);
      if (done) released.push(done);
    }
    const serials = released.map((r) => r.change_serial);
    if (!serials.length) throw new Error("Every change in this batch was marked wrong; nothing would be released.");
    const bundle = await freezeBundle(ctx, user, released, batchBundleId(batch.batch_id), now);
    await ctx.db.patch(batch._id, { released: { by: user._id, at: now, serials, verdicts, bundle_id: bundle.bundle_id, manifest_hash: bundle.manifest_hash, returned: wrong } });
    return { batch_id: batch.batch_id, status: "released" as const, done: batch.pinned.length, total: batch.pinned.length, released: serials.length, returned: wrong.length, returned_serials: wrong, message: releasedMessage(serials.length, wrong.length), on_rules: released.filter((r) => r.decision?.on_rules).length, serials, bundle_id: bundle.bundle_id, manifest_hash: bundle.manifest_hash, repeated: false };
  },
});

// one step of a batch release in pages (b2). check: every pin as shown, a
// page at a time; a moved pin or a withdrawn sign-off refuses the batch
// before anything is released. release: a page of pins released, and their
// bundle rows staged. freeze: the staged rows joined into the one frozen
// bundle. a step that finds the batch done or refused does nothing
export const releaseBatchStep = internalMutation({
  args: { batchId: v.string() },
  handler: async (ctx, args) => {
    const batch = await ctx.db.query("place_change_releases").withIndex("by_batch_id", (q) => q.eq("batch_id", args.batchId)).unique();
    const rel = batch?.releasing;
    if (!batch || !rel || rel.refused || batch.released || rel.phase === "done") return null;
    const actor = await ctx.db.get(rel.by);
    const user = actor!;
    const reads = newReads();
    const bundleId = batchBundleId(batch.batch_id);
    const next = () => ctx.scheduler.runAfter(0, internal.placeChanges.releaseBatchStep, { batchId: batch.batch_id });
    // the lead's authority is read again at every step that checks or
    // releases: a lead who lost the role, or whose organisation the
    // deployment no longer names, releases nothing more. before any release
    // the batch is refused; part way, the rest is left accepted and what was
    // released is still written into its bundle
    const refusal = rel.phase === "check" || rel.phase === "release" ? releaseActorRefusal(actor, rel.org_id) : null;
    if (refusal && rel.phase === "check") {
      await ctx.db.patch(batch._id, { releasing: { ...rel, refused: refusal } });
      return null;
    }
    if (refusal) {
      const rest = batch.pinned.slice(rel.cursor).map((p) => p.serial);
      await ctx.db.patch(batch._id, { releasing: { ...rel, stopped: refusal, skipped: [...(rel.skipped ?? []), ...rest], phase: "freeze" as const, cursor: batch.pinned.length } });
      await next();
      return null;
    }
    if (rel.phase === "check") {
      const page = batch.pinned.slice(rel.cursor, rel.cursor + CHECK_STEP);
      const pins = [];
      for (const p of page) pins.push(await pinMoved(ctx, p, reads));
      const withdrawn = pins.find((x) => x.withdrawn)?.withdrawn;
      const selfAccepted = pins.filter((x) => x.row.decision?.by === x.row.author_user_id).map((x) => x.row.change_serial);
      const moved = pins.filter((x) => x.moved).map((x) => x.row.change_serial);
      if (withdrawn || selfAccepted.length || moved.length) {
        const msg = withdrawn
          ?? (selfAccepted.length ? `${selfAccepted.length} change(s) in this batch lack an independent acceptance (${selfAccepted.slice(0, 20).join(", ")}). Nothing was released; prepare the batch again.` : `${moved.length} change(s) in this batch changed after it was shown (${moved.slice(0, 20).join(", ")}${moved.length > 20 ? ", …" : ""}). Nothing was released; prepare the batch again.`);
        await ctx.db.patch(batch._id, { releasing: { ...rel, refused: msg } });
        return null;
      }
      const cursor = rel.cursor + page.length;
      await ctx.db.patch(batch._id, { releasing: { ...rel, ...(cursor >= batch.pinned.length ? { phase: "release" as const, cursor: 0 } : { cursor }) } });
      await next();
      return null;
    }
    if (rel.phase === "release") {
      const page = batch.pinned.slice(rel.cursor, rel.cursor + RELEASE_STEP);
      const wrongSet = new Set(rel.returned);
      const lines: string[] = [];
      const serials: number[] = [];
      const countries: string[] = [];
      const skipped: number[] = [...(rel.skipped ?? [])];
      let onRules = rel.on_rules ?? 0;
      for (const p of page) {
        const pin = await pinMoved(ctx, p, reads);
        // a change someone moved in the moments since the check, or without an
        // independent acceptance, is skipped rather than stranding earlier pages
        if (pin.moved || pin.withdrawn || pin.row.decision?.by === pin.row.author_user_id) {
          skipped.push(p.serial);
          continue;
        }
        const done = await releasePinned(ctx, user, batch.batch_id, pin.row, pin.signoff, wrongSet.has(p.serial), rel.at, rel.note, reads);
        if (!done) continue;
        if (pin.signoff) onRules += 1;
        const withBundle = { ...done, release: { ...done.release!, bundle_id: bundleId } } as Doc<"place_changes">;
        await ctx.db.patch(done._id, { release: withBundle.release });
        lines.push(JSON.stringify(await bundleRow(ctx, withBundle)));
        serials.push(done.change_serial);
        countries.push(done.country_code ?? "ZZ");
      }
      if (serials.length) await ctx.db.insert("place_change_bundle_parts", { bundle_id: bundleId, seq: rel.cursor, text: lines.map((l) => l + "\n").join(""), serials, countries });
      const cursor = rel.cursor + page.length;
      await ctx.db.patch(batch._id, { releasing: { ...rel, released: rel.released + serials.length, released_serials: [...(rel.released_serials ?? []), ...serials], countries: [...new Set([...(rel.countries ?? []), ...countries])], skipped, on_rules: onRules, ...(cursor >= batch.pinned.length ? { phase: "freeze" as const, cursor } : { cursor }) } });
      await next();
      return null;
    }
    // freeze: the staged rows, a few pages a step, are written in serial
    // order as place_changes.jsonl and hashed as they go
    if (rel.phase === "freeze") {
      const parts = await ctx.db.query("place_change_bundle_parts").withIndex("by_bundle", (q) => q.eq("bundle_id", bundleId)).take(FREEZE_PARTS);
      let sha = rel.sha ?? shaInit();
      let seq = rel.chunk_seq ?? 0;
      for (const part of parts) {
        sha = shaUpdate(sha, part.text);
        for (let i = 0; i < part.text.length; i += CHUNK_CHARS) {
          await ctx.db.insert("place_change_bundle_chunks", { bundle_id: bundleId, filename: PLACE_CHANGES_FILE, content_type: "application/x-ndjson", seq, text: part.text.slice(i, i + CHUNK_CHARS) });
          seq += 1;
        }
        await ctx.db.delete(part._id);
      }
      await ctx.db.patch(batch._id, { releasing: { ...rel, sha, chunk_seq: seq, ...(parts.length < FREEZE_PARTS ? { phase: "seal" as const } : {}) } });
      await next();
      return null;
    }
    // seal: the manifest and the empty members, and the batch's result
    const serials = rel.released_serials ?? [];
    if (!serials.length) {
      await ctx.db.patch(batch._id, { releasing: { ...rel, refused: rel.stopped ?? "Every change in this batch was marked wrong or moved; nothing was released." } });
      return null;
    }
    const countries = new Set(rel.countries ?? []);
    const sha = rel.sha ?? shaInit();
    if ((rel.chunk_seq ?? 0) === 0) await ctx.db.insert("place_change_bundle_chunks", { bundle_id: bundleId, filename: PLACE_CHANGES_FILE, content_type: "application/x-ndjson", seq: 0, text: "" });
    const built = composeBundleManifest({ bundleId, countryCode: countries.size === 1 ? [...countries][0]! : "ZZ", createdAt: rel.at, frozenAt: Date.now(), serials, placeChangesSha: shaFinal(sha), placeChangesBytes: sha.length });
    await ctx.db.insert("place_change_bundles", { bundle_id: bundleId, change_serials: serials, released_by: user._id, frozen_at: built.frozenAt, manifest_hash: built.manifestHash, chunked: true });
    for (const f of built.files) {
      for (let i = 0, seq = 0; i === 0 || i < f.text.length; i += CHUNK_CHARS, seq += 1) {
        await ctx.db.insert("place_change_bundle_chunks", { bundle_id: bundleId, filename: f.filename, content_type: f.content_type, seq, text: f.text.slice(i, i + CHUNK_CHARS) });
        if (!f.text.length) break;
      }
    }
    await ctx.db.patch(batch._id, { releasing: { ...rel, phase: "done" }, released: { by: user._id, at: rel.at, serials, verdicts: rel.verdicts, bundle_id: bundleId, manifest_hash: built.manifestHash, returned: rel.returned } });
    return null;
  },
});

// the lead reads where a batch release stands (b2): prepared, releasing (with
// how many are done), released (with the result releaseBatch gives), or
// refused (nothing released, with the reason)
export const batchRelease = query({
  args: { batchId: v.string() },
  handler: async (ctx, args) => {
    await requireUser(ctx, RELEASERS);
    const batch = await ctx.db.query("place_change_releases").withIndex("by_batch_id", (q) => q.eq("batch_id", args.batchId)).unique();
    if (!batch) throw new Error(`Batch ${args.batchId} does not exist.`);
    return batchProgress(batch);
  },
});


// a released change as its bundle row (convex/lib/placeChangePublic.ts):
// pseudonyms for every person, hashes for every decision, facet values from
// the vocabularies, links as urls only, and nothing a person typed but a
// place's name in lanes 1 and 2. reasons, the basis, notes, override reasons,
// check notes and the source's verbatim claim stay on the backend
async function bundleRow(ctx: MutationCtx, row: Doc<"place_changes">): Promise<ReleasedChangeRow> {
  const events = await ctx.db.query("place_change_events").withIndex("by_change", (q) => q.eq("change_serial", row.change_serial)).collect();
  // an author who has turned sharing off is "a contributor" in a bundle frozen
  // from now on, as author and on their own events
  const hide = await authorHidden(ctx, row.author_user_id);
  const nameOf = (id: Id<"users">) => (hide && String(id) === String(row.author_user_id) ? HIDDEN_AUTHOR : pseudonymOf(id));
  return publicRow({
    change_serial: row.change_serial,
    place_key: row.place_key,
    ...(row.place_id ? { place_id: row.place_id } : {}),
    place_label: row.place_label ?? null,
    country_code: row.country_code ?? null,
    location: row.location ?? null,
    base_version: row.base_version,
    content_hash: row.content_hash,
    author: nameOf(row.author_user_id),
    author_kind: row.author_kind,
    proposal: row.proposal as ProposalEntry[],
    source_claim: (row.source_claim as Record<string, unknown> | undefined) ?? null,
    checklist: row.checklist as ChecklistEntry[],
    lane: row.lane,
    state: row.state,
    review_state: reviewStateOf(row),
    ...(row.corrects !== undefined ? { corrects: row.corrects } : {}),
    decision: row.decision ? { outcome: row.decision.outcome, by: pseudonymOf(row.decision.by), at: row.decision.at, decision_hash: row.decision.decision_hash } : null,
    release: row.release ? { by: pseudonymOf(row.release.by), at: row.release.at, place_version: row.release.place_version, release_hash: row.release.release_hash, ...(row.release.batch_id ? { batch_id: row.release.batch_id } : {}), ...(row.release.generalised ? { generalised: row.release.generalised } : {}) } : null,
    events: events.sort((a, b) => a.at - b.at).map((e) => ({ kind: e.kind, by: nameOf(e.actor_user_id), role: e.actor_role, at: e.at, event_hash: e.event_hash })),
    created_at: row.created_at,
    names_cleared: namesConfirmed(row),
    new_place: isNewOrigin(row),
  });
}

// the lead reads a frozen release bundle back, file by file, to materialise it
export const releaseBundle = query({
  args: { bundleId: v.string() },
  handler: async (ctx, args) => {
    await requireUser(ctx, RELEASERS);
    const bundle = await ctx.db.query("place_change_bundles").withIndex("by_bundle_id", (q) => q.eq("bundle_id", args.bundleId)).unique();
    if (!bundle) throw new Error(`Bundle ${args.bundleId} does not exist.`);
    let files = bundle.files ?? [];
    if (bundle.chunked) {
      const chunks = await ctx.db.query("place_change_bundle_chunks").withIndex("by_bundle", (q) => q.eq("bundle_id", bundle.bundle_id)).collect();
      const byName = new Map<string, { filename: string; content_type: string; parts: { seq: number; text: string }[] }>();
      for (const c of chunks) {
        const f = byName.get(c.filename) ?? { filename: c.filename, content_type: c.content_type, parts: [] };
        f.parts.push({ seq: c.seq, text: c.text });
        byName.set(c.filename, f);
      }
      files = [...byName.values()].map((f) => ({ filename: f.filename, content_type: f.content_type, text: f.parts.sort((a, b) => a.seq - b.seq).map((p) => p.text).join("") }));
    }
    verifyPlaceChangeBundleFiles(files, bundle.manifest_hash);
    return { bundle_id: bundle.bundle_id, manifest_hash: bundle.manifest_hash, frozen_at: bundle.frozen_at, change_serials: bundle.change_serials, files };
  },
});

// the author withdraws an open change
export const withdraw = mutation({
  args: { expectedUserKey: v.string(), serial: v.number() },
  handler: async (ctx, args) => {
    const user = await requireCaller(ctx, AUTHORS, args.expectedUserKey);
    const row = await changeOrThrow(ctx, args.serial);
    if (row.author_user_id !== user._id) throw new Error("Only the author withdraws a change.");
    if (row.state !== "open") throw new Error(`Change ${args.serial} is ${row.state}, not open.`);
    const now = Date.now();
    await patchChange(ctx, row, { state: "withdrawn", updated_at: now });
    await appendEvent(ctx, row.change_serial, "withdrawn", user, "author", now);
    return { serial: row.change_serial, state: "withdrawn" as const };
  },
});

// the changes on one place that the caller may see: a reviewer or the lead
// sees every change; a contributor sees their own and the released ones
export const forPlace = query({
  args: { placeKey: v.string() },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx, SIGNED_IN);
    await loadHidden(ctx, user);
    const placeKey = await resolvePlaceKey(ctx, args.placeKey, false);
    const rows = await ctx.db.query("place_changes").withIndex("by_place_key", (q) => q.eq("place_key", placeKey)).collect();
    const reviewer = canReview(user.roles);
    const visible = rows.filter((r) => reviewer || r.author_user_id === user._id || r.state === "released");
    const version = await placeVersion(ctx, placeKey);
    const placeId = rows.find((r) => r.place_id)?.place_id ?? null;
    const changes = [];
    const reads = newReads();
    for (const r of visible.sort((a, b) => b.change_serial - a.change_serial)) changes.push(summary(r, user, r.state === "open" || r.state === "accepted" ? await staleFor(ctx, r, reads) : null));
    // the place's review state: reviewed once a released change on it was
    // accepted one by one; otherwise not yet reviewed
    const releasedRows = rows.filter((r) => r.state === "released");
    const review_state = releasedRows.some((r) => reviewStateOf(r) === "reviewed") ? "reviewed" : "not yet reviewed";
    // the sources of its released changes, for the provenance badges
    const sources = [...new Map(releasedRows.filter((r) => r.source_claim).map((r) => {
      const c = r.source_claim as { record_ref: string; licence: string; attribution: string };
      const shown = publicSourceClaim(c as unknown as Record<string, unknown>);
      return [sourceOf(c) ?? c.record_ref, { source: sourceOf(c) ?? c.record_ref, licence: shown.licence ?? "", attribution: shown.attribution ?? "" }] as const;
    })).values()];
    return { version, place_key: placeKey, place_id: placeId, review_state, sources, changes };
  },
});

// task statuses that leave nothing waiting for review (valid taskStatus values)
const TERMINAL_TASK = ["exported", "pi_accepted", "provisionally_closed"];
// portal work that counts as accepted or released in a place's history
const PORTAL_DONE: Record<string, "accepted" | "released"> = { reviewed: "accepted", pi_accepted: "accepted", exported: "released" };
// a portal task's events that are the contributor's own work (as the author
// of a change): a contributor who has turned sharing off is "a contributor"
// on these to other contributors; a reviewer's or the lead's events keep
// their pseudonym
const PORTAL_CONTRIBUTING: ReadonlySet<string> = new Set(["claimed", "unclaimed", "draft_saved", "row_copied", "skipped", "submitted_for_review", "submitted_unresolved_note", "provisionally_closed", "note_added", "draft_withdrawn", "comment_provided"]);

async function portalTasksFor(ctx: QueryCtx, placeKey: string): Promise<Doc<"tasks">[]> {
  const osm = /^osm:([nwr])([1-9][0-9]*)$/.exec(placeKey);
  if (osm) {
    const type = { n: "node", w: "way", r: "relation" }[osm[1] as "n" | "w" | "r"];
    const rows = await ctx.db.query("tasks").withIndex("by_osm", (q) => q.eq("matched_osm_id", osm[2])).collect();
    return rows.filter((t) => !t.osm_object_type || t.osm_object_type === type);
  }
  const task = /^task:(.+)$/.exec(placeKey);
  if (task) {
    const row = await ctx.db.query("tasks").withIndex("by_task_id", (q) => q.eq("task_id", task[1])).unique();
    return row ? [row] : [];
  }
  return [];
}

// a place's history from one read path: its released changes, and the
// accepted work on it from the existing portals, in time order
export const history = query({
  args: { placeKey: v.string() },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx, SIGNED_IN);
    await loadHidden(ctx, user);
    const placeKey = await resolvePlaceKey(ctx, args.placeKey, false);
    const rows = (await ctx.db.query("place_changes").withIndex("by_place_key", (q) => q.eq("place_key", placeKey)).collect()).filter((r) => r.state === "released");
    const entries: Array<{ origin: "change" | "portal"; at: number; [k: string]: unknown }> = [];
    for (const r of rows) {
      const events = await ctx.db.query("place_change_events").withIndex("by_change", (q) => q.eq("change_serial", r.change_serial)).collect();
      entries.push({ origin: "change", ...summary(r, user), at: r.release!.at, events: events.sort((a, b) => a.at - b.at).map((e) => ({ kind: e.kind, by: e.actor_user_id === r.author_user_id ? authorName(e.actor_user_id, user) : pseudonymOf(e.actor_user_id), role: e.actor_role, at: e.at })) });
    }
    for (const t of await portalTasksFor(ctx, placeKey)) {
      const state = PORTAL_DONE[String(t.status)];
      if (!state) continue;
      // rejected, duplicate and deferred legacy decisions also leave status "reviewed";
      // omit any reviewed task whose newest recorded decision was not accepted_for_export
      if (t.status === "reviewed") {
        const decisions = await ctx.db.query("review_decisions").withIndex("by_task", (q) => q.eq("task_id", t.task_id)).collect();
        if (decisions.length > 0) {
          decisions.sort((a, b) => b.created_at - a.created_at);
          if (decisions[0]!.decision_status !== "accepted_for_export") continue;
        }
      }
      const events = await ctx.db.query("task_events").withIndex("by_task_time", (q) => q.eq("task_id", t.task_id)).collect();
      entries.push({
        origin: "portal",
        task_id: t.task_id,
        state,
        at: t.last_event_at ?? t.updated_at,
        summary: `${t.name}: portal work ${state === "released" ? "exported" : "accepted"}`,
        events: events.map((e) => ({ kind: e.event_type, by: PORTAL_CONTRIBUTING.has(e.event_type) ? authorName(e.actor_user_id, user) : pseudonymOf(e.actor_user_id), role: e.actor_role, at: e.occurred_at })),
      });
    }
    entries.sort((a, b) => a.at - b.at);
    return { entries };
  },
});

// a task that must not reach a contributor: flagged for sensitivity or
// personal details by its source, or screened as such
function restrictedTask(t: Doc<"tasks">): boolean {
  const ctxRow = (t.source_context ?? {}) as { flags?: unknown; sensitive?: unknown; lane?: unknown };
  const flags = Array.isArray(ctxRow.flags) ? ctxRow.flags.map(String) : [];
  if (ctxRow.sensitive === true || ctxRow.lane === 3 || flags.some((f) => /sensitiv|personal|restricted|private/i.test(f))) return true;
  const screened = runChecks({ authorKind: "ra", proposal: [{ facet: "name", value: t.name, reason: t.task_brief ?? "" }], isNewPlace: true, nearbyOpen: 0 }, Date.now());
  return screened.some((c) => (c.check === "C8" || c.check === "C9") && c.result === "flag");
}

// what waits for review and is absent from the public tiles: open tasks with
// no openstreetmap identity (through the by_osm index), and open changes that
// propose a new place. a contributor never receives a restricted task or
// another person's lane-3 change
// with a cursor (null for the first page) the layer pages: tasks first, then
// new-place changes, each read through its index from where the last page
// stopped; without one it reads every row through the same indexes (no cap)
const CANDIDATE_PAGE = 200;
const MAX_CANDIDATE_PAGE = 500;
export const candidates = query({
  args: { cursor: v.optional(v.union(v.string(), v.null())), pageSize: v.optional(v.number()) },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx, SIGNED_IN);
    const reviewer = canReview(user.roles);
    const paged = args.cursor !== undefined;
    const size = Math.max(1, Math.min(MAX_CANDIDATE_PAGE, Math.round(args.pageSize ?? CANDIDATE_PAGE)));
    let at: { phase: "task" | "change"; after: number | null; key?: string };
    try {
      at = args.cursor ? JSON.parse(args.cursor) : { phase: "task", after: null };
    } catch {
      throw new Error("The cursor is malformed.");
    }
    // as the portals' task lists (tasks.ts, listTasksFor): a task in a draft
    // batch reaches no one who cannot review
    const drafts = reviewer ? new Set<string>() : new Set((await ctx.db.query("task_batches").collect()).filter((b) => b.status === "draft").map((b) => b.batch_id));
    const taskRows = (rows: Doc<"tasks">[]) => rows
      .filter((t) => !TERMINAL_TASK.includes(String(t.status)))
      .filter((t) => !drafts.has(t.batch_id))
      .filter((t) => reviewer || !restrictedTask(t))
      .map((t) => {
        const ctxRow = (t.source_context ?? {}) as { tradition?: unknown };
        const coords = t.geometry && Array.isArray(t.geometry.coordinates) ? t.geometry.coordinates : null;
        return {
          place_key: `task:${t.task_id}`,
          label: t.name,
          country_code: t.country_code,
          tradition: typeof ctxRow.tradition === "string" ? ctxRow.tradition : null,
          location: coords ? { lat: Number(coords[1]), lon: Number(coords[0]) } : null,
          kind: "task" as const,
          restricted: reviewer ? restrictedTask(t) : false,
          source_claim: null,
        };
      });
    // new places open for review: by state and key ("change:<serial>") for a
    // reviewer, by author and state for anyone else (their own only)
    const changeQuery = (after: number | null, key?: string) =>
      reviewer
        ? ctx.db.query("place_changes").withIndex("by_state_place_key", (q) => (key ? q.eq("state", "open").gt("place_key", key).lt("place_key", "change;") : q.eq("state", "open").gte("place_key", "change:").lt("place_key", "change;")))
        : ctx.db.query("place_changes").withIndex("by_author_state", (q) => (after !== null ? q.eq("author_user_id", user._id).eq("state", "open").gt("_creationTime", after) : q.eq("author_user_id", user._id).eq("state", "open")));
    const changeRows = (rows: Doc<"place_changes">[]) => rows
      .filter((r) => isNewOrigin(r) && (reviewer || r.author_user_id === user._id))
      .map((r) => ({
        place_key: `change:${r.change_serial}`,
        label: r.place_label ?? `Change ${r.change_serial}`,
        country_code: r.country_code ?? null,
        tradition: r.proposal.find((p) => p.facet === "tradition")?.value ?? null,
        location: r.location ?? null,
        kind: "change" as const,
        restricted: r.lane === 3,
        // the source's record, licence and attribution, for the provenance badge
        source_claim: r.source_claim ? (({ record_ref, licence, attribution }) => ({ record_ref, licence, attribution }))(r.source_claim as { record_ref: string; licence: string; attribution: string }) : null,
      }));
    if (!paged) {
      const tasks = await ctx.db.query("tasks").withIndex("by_osm", (q) => q.eq("matched_osm_id", undefined)).collect();
      return [...taskRows(tasks), ...changeRows(await changeQuery(null).collect())];
    }
    if (at.phase === "task") {
      const rows = await ctx.db.query("tasks").withIndex("by_osm", (q) => (at.after !== null ? q.eq("matched_osm_id", undefined).gt("_creationTime", at.after) : q.eq("matched_osm_id", undefined))).take(size + 1);
      const page = rows.slice(0, size);
      const more = rows.length > size;
      return { items: taskRows(page), continue_cursor: JSON.stringify(more ? { phase: "task", after: page[page.length - 1]!._creationTime } : { phase: "change", after: null }), is_done: false };
    }
    const rows = await changeQuery(at.after, at.key).take(size + 1);
    const page = rows.slice(0, size);
    const last = page[page.length - 1];
    const more = rows.length > size;
    return { items: changeRows(page), continue_cursor: more && last ? JSON.stringify({ phase: "change", after: last._creationTime, key: reviewer ? last.place_key : undefined }) : null, is_done: !more };
  },
});

// the change as change-record.v1, for the import tool, the review packet and
// the contract test
export const record = query({
  args: { serial: v.number() },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx, [...SIGNED_IN, "service"]);
    const row = await changeOrThrow(ctx, args.serial);
    if (!canReview(user.roles) && row.author_user_id !== user._id) throw new Error("Project role does not permit this action.");
    const events = (await ctx.db.query("place_change_events").withIndex("by_change", (q) => q.eq("change_serial", row.change_serial)).collect()).sort((a, b) => a.at - b.at);
    const batch = row.release?.batch_id ? await ctx.db.query("place_change_releases").withIndex("by_batch_id", (q) => q.eq("batch_id", row.release!.batch_id!)).unique() : null;
    // its readers (reviewers, the lead, the service account, the author) see the author
    return toChangeRecord(row, events, batch?.released?.serials.length ?? batch?.pinned.length ?? 1);
  },
});

const iso = (ms: number) => new Date(ms).toISOString();

export function toChangeRecord(row: Doc<"place_changes">, events: Doc<"place_change_events">[], batchSize = 1) {
  const proposal = row.proposal.map((p) => ({ facet: p.facet, value: p.value, ...(p.reason ? { reason: p.reason } : {}), ...(p.evidence?.length ? { evidence_links: p.evidence } : {}) }));
  const proposalHash = objectHash(proposal);
  const checklist = row.checklist as ChecklistEntry[];
  const claim = row.source_claim as NewChange["sourceClaim"] | undefined;
  return {
    contract: "change-record.v1" as const,
    change_number: row.change_serial,
    content_hash: `sha256:${row.content_hash}`,
    place: { site_id: isNewOrigin(row) ? (row.place_id ?? null) : row.place_key, base_version: row.base_version },
    author: { kind: row.author_kind, contributor_id: pseudonymOf(row.author_user_id) },
    proposal,
    ...(claim ? { source_claim: { verbatim: claim.verbatim, source_record: { record_ref: claim.record_ref, release: claim.release, licence: claim.licence, attribution: claim.attribution } } } : {}),
    checklist: checklist.map((c) => ({ check: c.check, result: c.result, ran_by: ranByOf(c), at: iso(c.at) })),
    overrides: checklist.filter((c) => c.override).map((c) => ({ check: c.check, reason: c.override!.reason, by: pseudonymOf(c.override!.by), at: iso(c.override!.at) })),
    ...(row.corrects !== undefined ? { supersedes: row.corrects } : {}),
    ...(row.release?.bundle_id ? { links: { export_batch_id: row.release.bundle_id } } : {}),
    events: events.map((e, i) => ({
      seq: i + 1,
      action: e.kind,
      at: iso(e.at),
      actor: pseudonymOf(e.actor_user_id),
      actor_role: e.actor_role,
      ...(e.kind === "opened" || e.kind === "accepted" || e.kind === "released" ? { proposal_hash: proposalHash } : {}),
      ...(e.kind === "accepted" || e.kind === "released" ? { place_version: row.base_version } : {}),
      ...(e.kind === "released" && row.release?.batch_id ? { batch: { batch_id: row.release.batch_id, size: batchSize, lane: row.lane as 1 | 2 | 3 } } : {}),
      ...(e.note ? { note: e.note } : {}),
    })),
  };
}

// an import proposes open changes in bulk, as the service role. it can create
// open changes and nothing else; a repeated content hash returns the first
// change whatever its state
export const proposeFromImport = mutation({
  args: {
    expectedUserKey: v.string(),
    importBatchId: v.string(),
    rows: v.array(v.object({
      clientRowId: v.string(),
      placeKey: v.string(),
      placeLabel: v.optional(v.string()),
      countryCode: v.string(),
      location: v.optional(point),
      proposal: v.array(proposalEntry),
      sourceClaim: v.object({ record_ref: v.string(), release: v.string(), licence: v.string(), attribution: v.string(), verbatim: v.any() }),
      nearbyKnown: v.optional(v.array(v.string())),
    })),
  },
  handler: async (ctx, args) => {
    const user = await requireCaller(ctx, SERVICE, args.expectedUserKey);
    if (!/^[A-Za-z0-9_.:-]{3,120}$/.test(args.importBatchId)) throw new Error("The import batch identifier is malformed.");
    if (args.rows.length < 1 || args.rows.length > IMPORT_ROWS) throw new Error(`An import call carries between 1 and ${IMPORT_ROWS} rows.`);
    const results = [];
    const cache: TaskCache = {};
    for (const r of args.rows) {
      if (!/^[A-Za-z0-9_.:-]{1,120}$/.test(r.clientRowId)) throw new Error("A row identifier is malformed.");
      assertText("source claim", JSON.stringify(r.sourceClaim), 8000);
      const out = await insertChange(ctx, user, {
        submissionKey: `${user._id}:import:${args.importBatchId}:${r.clientRowId}`,
        placeKey: r.placeKey,
        placeLabel: r.placeLabel,
        countryCode: r.countryCode,
        location: r.location,
        baseVersion: await placeVersion(ctx, r.placeKey),
        proposal: r.proposal,
        sourceClaim: r.sourceClaim,
        nearbyKnown: r.nearbyKnown,
        importBatchId: args.importBatchId,
        clientRowId: r.clientRowId,
      }, cache);
      results.push({ clientRowId: r.clientRowId, ...out });
    }
    return { results };
  },
});

// what happened to an import batch's changes
export const importStatus = query({
  args: { importBatchId: v.string() },
  handler: async (ctx, args) => {
    await requireUser(ctx, ["service", "reviewer", "pi"]);
    const rows = await ctx.db.query("place_changes").withIndex("by_import_batch", (q) => q.eq("import_batch_id", args.importBatchId)).collect();
    const by_state = { open: 0, accepted: 0, released: 0, declined: 0, withdrawn: 0 };
    for (const r of rows) by_state[r.state] += 1;
    return {
      import_batch_id: args.importBatchId,
      total: rows.length,
      by_state,
      changes: rows.sort((a, b) => a.change_serial - b.change_serial).map((r) => ({ client_row_id: r.client_row_id ?? null, serial: r.change_serial, place_key: r.place_key, place_id: r.place_id ?? null, state: r.state, lane: hasFailure(r.checklist as ChecklistEntry[]) ? null : r.lane })),
    };
  },
});

// the import withdraws its batch's open changes; decided ones stay
export const withdrawImport = mutation({
  args: { expectedUserKey: v.string(), importBatchId: v.string() },
  handler: async (ctx, args) => {
    const user = await requireCaller(ctx, SERVICE, args.expectedUserKey);
    const rows = await ctx.db.query("place_changes").withIndex("by_import_batch", (q) => q.eq("import_batch_id", args.importBatchId)).collect();
    const now = Date.now();
    let withdrawn = 0;
    for (const r of rows) {
      if (r.state !== "open" || r.author_user_id !== user._id) continue;
      await patchChange(ctx, r, { state: "withdrawn", updated_at: now });
      await appendEvent(ctx, r.change_serial, "withdrawn", user, "author", now);
      withdrawn += 1;
    }
    return { withdrawn };
  },
});

// each contributor's counts, from the change records alone: proposed,
// accepted (now accepted or released), declined, accepted after revision,
// open and withdrawn. a reviewer or the lead reads every contributor; anyone
// else reads their own row. read through the author index
export const contributorCounts = query({
  // mine: a reviewer or the lead reads only their own row (a contributor
  // without the reviewer role always does)
  args: { mine: v.optional(v.boolean()) },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx, SIGNED_IN);
    await loadHidden(ctx, user);
    // read from each author's counter rows ("author:<id>:<measure>"), moved with
    // every change, so the counts cost the same at any number of changes
    const prefix = canReview(user.roles) && !args.mine ? "author:" : `author:${String(user._id)}:`;
    const rows = await ctx.db.query("place_change_counts").withIndex("by_key", (q) => q.gte("key", prefix).lt("key", `${prefix.slice(0, -1)};`)).collect();
    const tallies = new Map<string, Record<string, number>>();
    for (const r of rows) {
      const m = /^author:([^:]+):([a-z_]+)$/.exec(r.key);
      if (!m) continue;
      const t = tallies.get(m[1]!) ?? {};
      t[m[2]!] = r.n;
      tallies.set(m[1]!, t);
    }
    const contributors = [];
    for (const [author, t] of tallies) {
      if (!t.proposed) continue;
      const first = await ctx.db.query("place_changes").withIndex("by_author", (q) => q.eq("author_user_id", author as Id<"users">)).first();
      const accepted = t.accepted ?? 0;
      // a lane-3 change the lead withheld was not judged wrong: counted in neither
      const declined = t.declined ?? 0;
      contributors.push({
        pseudonym: authorName(author, user),
        author_kind: first?.author_kind ?? "ra",
        proposed: t.proposed,
        accepted,
        declined,
        // the denominator of accepted over decided
        decided: accepted + declined,
        withheld: t.withheld ?? 0,
        accepted_after_revision: t.accepted_after_revision ?? 0,
        open: t.open ?? 0,
        withdrawn: t.withdrawn ?? 0,
      });
    }
    return { contributors };
  },
});


// the caller's own contributor page (round 5, a1): their counts with the
// denominator, the calendar of contributions by day, their display choice,
// how many people contribute, and their standing band once twenty or more
// do. no other person's figures are returned
export const contributorPage = query({
  args: {},
  handler: async (ctx) => {
    const user = await requireUser(ctx, SIGNED_IN);
    const tallies = new Map<string, Record<string, number>>();
    for (const r of await ctx.db.query("place_change_counts").withIndex("by_key", (q) => q.gte("key", "author:").lt("key", "author;")).collect()) {
      const m = /^author:([^:]+):([a-z_]+)$/.exec(r.key);
      if (!m) continue;
      const t = tallies.get(m[1]!) ?? {};
      t[m[2]!] = r.n;
      tallies.set(m[1]!, t);
    }
    // people only: an import's service account is not a contributor
    const people: number[] = [];
    for (const [author, t] of tallies) {
      if (!t.proposed) continue;
      const first = await ctx.db.query("place_changes").withIndex("by_author", (q) => q.eq("author_user_id", author as Id<"users">)).first();
      if (first?.author_kind === "import") continue;
      people.push(t.accepted ?? 0);
    }
    const t = tallies.get(String(user._id)) ?? {};
    const accepted = t.accepted ?? 0;
    const declined = t.declined ?? 0;
    const mine = await ctx.db.query("place_changes").withIndex("by_author", (q) => q.eq("author_user_id", user._id)).collect();
    const pref = await ctx.db.query("place_change_contributors").withIndex("by_user", (q) => q.eq("user_id", user._id)).unique();
    const sortedMine = [...mine].sort((a, b) => (b.updated_at - a.updated_at) || (b.change_serial - a.change_serial));
    const submissions = sortedMine.slice(0, 200).map((r) => ownSubmissionSummary(r));
    return {
      pseudonym: pseudonymOf(user._id),
      display: pref?.display ?? "shown",
      counts: { proposed: t.proposed ?? 0, accepted, declined, decided: accepted + declined, withheld: t.withheld ?? 0, accepted_after_revision: t.accepted_after_revision ?? 0, open: t.open ?? 0, withdrawn: t.withdrawn ?? 0 },
      days: calendarOf(mine, Date.now()),
      contributors: people.length,
      standing: standingOf(accepted, people),
      submissions,
      submissions_total: mine.length,
    };
  },
});

function ownSubmissionSummary(r: Doc<"place_changes">) {
  // never expose exact coordinates for restricted (lane 3) or withheld changes
  // so "Show on map" cannot leak them to third-party basemap tile requests
  const safeLocation = r.lane === 3 || r.decision?.withheld
    ? (r.release?.generalised?.location ?? null)
    : (r.location ?? null);
  return {
    serial: r.change_serial,
    place_key: r.place_key,
    place_label: r.place_label ?? r.place_key,
    country_code: r.country_code ?? null,
    state: r.state,
    lane: r.lane,
    facets: r.proposal.map((p) => p.facet),
    place_id: r.place_id ?? null,
    location: safeLocation,
    created_at: r.created_at,
    updated_at: r.updated_at,
    released_at: r.release?.at ?? null,
    outcome: r.decision
      ? {
          status: r.decision.outcome,
          note: r.decision.note,
          at: r.decision.at,
          withheld: Boolean(r.decision.withheld),
        }
      : null,
  };
}

// the caller's own submissions, newest first, optionally filtered by state
export const mySubmissions = query({
  args: {
    state: v.optional(v.union(v.literal("open"), v.literal("accepted"), v.literal("released"), v.literal("declined"), v.literal("withdrawn"))),
    limit: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx, SIGNED_IN);
    const limit = Math.max(1, Math.min(200, Math.round(args.limit ?? 100)));
    const rows = args.state
      ? await ctx.db
          .query("place_changes")
          .withIndex("by_author_state", (q) => q.eq("author_user_id", user._id).eq("state", args.state!))
          .collect()
      : await ctx.db
          .query("place_changes")
          .withIndex("by_author", (q) => q.eq("author_user_id", user._id))
          .collect();
    rows.sort((a, b) => (b.updated_at - a.updated_at) || (b.change_serial - a.change_serial));
    return {
      total: rows.length,
      submissions: rows.slice(0, limit).map((r) => ownSubmissionSummary(r)),
    };
  },
});

// the contributor chooses whether their page shows their pseudonym (a1)
export const setContributorDisplay = mutation({
  args: { expectedUserKey: v.string(), display: v.union(v.literal("shown"), v.literal("hidden")) },
  handler: async (ctx, args) => {
    const user = await requireCaller(ctx, SIGNED_IN, args.expectedUserKey);
    const pref = await ctx.db.query("place_change_contributors").withIndex("by_user", (q) => q.eq("user_id", user._id)).unique();
    if (pref) await ctx.db.patch(pref._id, { display: args.display, at: Date.now() });
    else await ctx.db.insert("place_change_contributors", { user_id: user._id, display: args.display, at: Date.now() });
    return { display: args.display };
  },
});

// the lead signs off an import source once: an appended decision naming the
// source, its licence and its attribution. no state, lane or verb is added;
// an open import from that source whose claim names the same licence and
// attribution and whose every check passes may then enter the lead's lane-1
// batch without a reviewer's acceptance (it is released "not yet reviewed").
// a repeat returns the first sign-off
export const signOffSource = mutation({
  args: { expectedUserKey: v.string(), source: v.string(), licence: v.string(), attribution: v.string(), note: v.string() },
  handler: async (ctx, args) => {
    const user = await requireDecider(ctx, RELEASERS, args.expectedUserKey);
    const source = args.source.trim();
    const licence = args.licence;
    const attribution = args.attribution;
    if (!/^[A-Za-z0-9_.-]{1,120}$/.test(source)) throw new Error("The source is named by its identifier, the part of a record reference before the first colon.");
    if (!licence.trim()) throw new Error("A source is signed off with its licence. Record the licence in the source's claim, then sign it off.");
    if (!attribution.trim()) throw new Error("A source is signed off with its attribution. Record the attribution in the source's claim, then sign it off.");
    assertText("licence", licence, 500);
    assertText("attribution", attribution, 1000);
    assertText("note", args.note);
    // a withdrawn sign-off is history: signing the source off again makes a new one (b4)
    const earlier = standingSignoff(await ctx.db.query("place_change_source_signoffs").withIndex("by_source", (q) => q.eq("source", source)).collect(), licence, attribution);
    if (earlier) return { source, signoff_hash: earlier.signoff_hash, by: pseudonymOf(earlier.by), at: earlier.at, repeated: true };
    const now = Date.now();
    const signoffHash = sha256(canonicalJson({ source, licence, attribution, by: String(user._id), at: now, note: args.note.trim() }));
    await ctx.db.insert("place_change_source_signoffs", { source, licence, attribution, by: user._id, at: now, note: args.note.trim(), signoff_hash: signoffHash });
    return { source, signoff_hash: signoffHash, by: pseudonymOf(user._id), at: now, repeated: false };
  },
});

// the lead withdraws a source's sign-off (b4): from then its imports are not
// taken on the rules, and a prepared batch holding them is refused at release
// with this reason. the withdrawal is a new row naming the sign-off it
// withdraws; no row is edited, and no state or verb is added
export const withdrawSignOff = mutation({
  args: { expectedUserKey: v.string(), source: v.string(), licence: v.string(), attribution: v.string(), reason: v.string() },
  handler: async (ctx, args) => {
    const user = await requireDecider(ctx, RELEASERS, args.expectedUserKey);
    const reason = args.reason.trim();
    assertText("reason", reason, 500);
    if (reason.length < 3) throw new Error("A withdrawal of a sign-off needs a reason.");
    if (holdsPersonalDetail(reason)) throw new Error("The reason holds a personal detail (an email, a telephone number or words about a person). Write it without the detail.");
    const rows = await ctx.db.query("place_change_source_signoffs").withIndex("by_source", (q) => q.eq("source", args.source.trim())).collect();
    const current = standingSignoff(rows, args.licence, args.attribution);
    if (!current) {
      const done = latestWithdrawal(rows, args.licence, args.attribution);
      if (done) return { source: args.source.trim(), withdrawn: { by: pseudonymOf(done.by), at: done.at, reason: done.reason }, repeated: true };
      throw new Error(`Source ${args.source} has no sign-off with that licence and attribution to withdraw.`);
    }
    const at = Date.now();
    // appended, never patched: the earlier sign-off row stays as it was
    const signoffHash = sha256(canonicalJson({ source: current.source, licence: current.licence, attribution: current.attribution, by: String(user._id), at, note: reason, withdraws: current.signoff_hash }));
    await ctx.db.insert("place_change_source_signoffs", { source: current.source, licence: current.licence, attribution: current.attribution, by: user._id, at, note: reason, signoff_hash: signoffHash, withdraws: current.signoff_hash });
    return { source: current.source, withdrawn: { by: pseudonymOf(user._id), at, reason }, repeated: false };
  },
});

// the sign-off of this source that the lead withdrew most recently, if no sign-off stands
async function withdrawnSignoff(ctx: QueryCtx | MutationCtx, source: string, licence: string, attribution: string): Promise<{ by: Id<"users">; at: number; reason: string } | null> {
  return latestWithdrawal(await ctx.db.query("place_change_source_signoffs").withIndex("by_source", (q) => q.eq("source", source)).collect(), licence, attribution);
}

// the sources of open imports, for the lead's panel: each source, licence and
// attribution with its open changes, how many the batch may take on the
// rules, and the lead's sign-off if there is one
export const importSources = query({
  args: {},
  handler: async (ctx) => {
    await requireUser(ctx, DECIDERS);
    // read from the counter rows (one per source group and measure), not the changes
    const counted = async (measure: "open" | "clean") => {
      const prefix = `source:${measure}:`;
      const rows = await ctx.db.query("place_change_counts").withIndex("by_key", (q) => q.gte("key", prefix).lt("key", `source:${measure};`)).collect();
      return new Map(rows.filter((r) => r.n > 0).map((r) => [r.key.slice(prefix.length), r.n]));
    };
    const open = await counted("open");
    const clean = await counted("clean");
    const sources = [];
    for (const [k, n] of open) {
      const [source, licence, attribution] = JSON.parse(k) as [string, string, string];
      const signoffs = await ctx.db.query("place_change_source_signoffs").withIndex("by_source", (q) => q.eq("source", source)).collect();
      const s = standingSignoff(signoffs, licence, attribution);
      const w = s ? null : latestWithdrawal(signoffs, licence, attribution);
      sources.push({ source, licence, attribution, open: n, clean: clean.get(k) ?? 0, signed_off: s ? { by: pseudonymOf(s.by), at: s.at } : null, withdrawn: w ? { by: pseudonymOf(w.by), at: w.at, reason: w.reason } : null });
    }
    return { sources: sources.sort((a, b) => a.source.localeCompare(b.source)) };
  },
});

// the country a new place at this point would be registered under, before
// it is saved: the same words c3 and the release use (the outlines; a point
// more than NEAR_KM from every outline is ZZ). any signed-in person
export const registration = query({
  args: { location: v.object({ lat: v.number(), lon: v.number() }) },
  handler: async (ctx, args) => {
    await requireUser(ctx, SIGNED_IN);
    const p = args.location;
    if (!Number.isFinite(p.lat) || !Number.isFinite(p.lon) || Math.abs(p.lat) > 90 || Math.abs(p.lon) > 180) throw new Error("The point is not on the earth.");
    return registrationWords(p);
  },
});

// the lead decides a lane-3 (restricted) change one by one: released at a
// generalised location of stated precision, or withheld with a reason. never
// in a batch. a release writes a one-change bundle carrying the generalised
// location only; a withheld change is declined, marked withheld
export const decideLane3 = mutation({
  args: {
    expectedUserKey: v.string(),
    serial: v.number(),
    action: v.union(v.literal("release"), v.literal("withhold")),
    precision: v.optional(v.union(v.literal("1km"), v.literal("10km"))),
    reason: v.string(),
  },
  handler: async (ctx, args) => {
    const user = await requireDecider(ctx, RELEASERS, args.expectedUserKey);
    assertText("reason", args.reason);
    const reason = args.reason.trim();
    if (reason.length < 3) throw new Error("A lane-3 decision needs a reason.");
    let row = await changeOrThrow(ctx, args.serial);
    if (row.lane !== 3) throw new Error(`Change ${args.serial} is not in lane 3; decide it in the queue.`);
    if (row.state !== "open" && row.state !== "accepted") throw new Error(`Change ${args.serial} is ${row.state}; only an open or accepted change is decided.`);
    if (row.author_user_id === user._id) throw new Error("A change is decided by someone other than its author.");
    const now = Date.now();
    if (args.action === "withhold") {
      const note = `withheld: ${reason}`;
      const decisionHash = sha256(canonicalJson({ change_serial: row.change_serial, content_hash: row.content_hash, base_version: row.base_version, outcome: "declined", withheld: true, by: String(user._id), at: now, note }));
      await patchChange(ctx, row, { state: "declined", decision: { outcome: "declined", by: user._id, at: now, note, decision_hash: decisionHash, withheld: true }, updated_at: now });
      await appendEvent(ctx, row.change_serial, "declined", user, "pi", now, note);
      return { serial: row.change_serial, state: "declined" as const, place_id: null, generalised: null, bundle_id: null, manifest_hash: null, released: 0 };
    }
    const only = withholdOnly(row);
    if (only) throw new Error(`Change ${args.serial}: ${only.reason} ${only.remedy}`);
    if (!args.precision) throw new Error("Release at a generalised location needs its precision: 1km or 10km.");
    if (hasFailure(row.checklist as ChecklistEntry[])) throw new Error(`Change ${args.serial} has a failed check; withhold it, or decline it with a note.`);
    const stale = await staleFor(ctx, row);
    if (stale) throw new Error(`Change ${args.serial} was drafted against ${row.base_version}, but a later release changed the ${facetWords(stale.facets)} it proposes. Withhold it; its author suggests it again.`);
    if (row.state === "open") {
      const decisionHash = sha256(canonicalJson({ change_serial: row.change_serial, content_hash: row.content_hash, base_version: row.base_version, outcome: "accepted", by: String(user._id), at: now, note: reason }));
      row = await patchChange(ctx, row, { state: "accepted", decision: { outcome: "accepted", by: user._id, at: now, note: reason, decision_hash: decisionHash }, updated_at: now });
      await appendEvent(ctx, row.change_serial, "accepted", user, "pi", now, reason);
    }
    if (!row.location) throw new Error(`Change ${args.serial}: ${NO_LOCATION.reason} ${NO_LOCATION.remedy}`);
    const precision = args.precision as Precision;
    const generalised = { precision: PRECISIONS[precision].words, location: generalise(row.location, precision) };
    const done = await releaseOne(ctx, user, row, now, reason, undefined, generalised);
    const bundle = await freezeBundle(ctx, user, [done], `place-change-release-${row.change_serial}-${now}`, now);
    return { serial: row.change_serial, state: "released" as const, place_id: done.place_id ?? null, generalised, bundle_id: bundle.bundle_id, manifest_hash: bundle.manifest_hash, released: 1 };
  },
});

// the released new places, with their current released values, for the
// signed-in overlay. a lane-3 place carries only its generalised location
export const releasedPlaces = query({
  // with a cursor (null for the first page) the registry is read a page at a
  // time in the order identifiers were minted; without one, all of it
  args: { cursor: v.optional(v.union(v.string(), v.null())), pageSize: v.optional(v.number()) },
  handler: async (ctx, args) => {
    await requireUser(ctx, SIGNED_IN);
    const paged = args.cursor !== undefined;
    const size = Math.max(1, Math.min(MAX_CANDIDATE_PAGE, Math.round(args.pageSize ?? CANDIDATE_PAGE)));
    const after = args.cursor ? Number(args.cursor) : null;
    if (after !== null && !Number.isFinite(after)) throw new Error("The cursor is malformed.");
    const read = paged ? await ctx.db.query("place_identifiers").withIndex("by_creation_time", (q) => (after !== null ? q.gt("_creationTime", after) : q)).take(size + 1) : await ctx.db.query("place_identifiers").collect();
    const registry = paged ? read.slice(0, size) : read;
    const places = [];
    for (const id of registry) {
      const rows = (await ctx.db.query("place_changes").withIndex("by_place_key", (q) => q.eq("place_key", id.place_key)).collect())
        .filter((r) => r.state === "released" && r.release)
        .sort((a, b) => a.release!.at - b.release!.at);
      const origin = rows.find((r) => r.change_serial === id.change_serial);
      if (!origin) continue;
      const value: Record<string, string> = {};
      // names by the bundle's own projection: confirmed (or the source's own),
      // screened, never from lane 3 (b1); other facets as released
      let name: string | null = publicName(origin.place_label, origin.lane, namesConfirmed(origin));
      for (const r of rows) {
        for (const p of r.proposal) {
          if (p.facet === "name") name = publicName(p.value, r.lane, namesConfirmed(r)) ?? name;
          else value[p.facet] = p.value;
        }
      }
      const generalised = origin.release!.generalised ?? null;
      // each source with its licence and attribution, as the card shows them
      const sources = [...new Map(rows.filter((r) => sourceOf(r.source_claim)).map((r) => {
        const c = publicSourceClaim(r.source_claim as Record<string, unknown>);
        const source = sourceOf(r.source_claim)!;
        return [source, { source, licence: c.licence ?? "", attribution: c.attribution ?? "" }] as const;
      })).values()];
      places.push({
        place_id: id.place_id,
        place_key: id.place_key,
        label: origin.lane === 3 || generalised ? id.place_id : (name ?? id.place_id),
        tradition: value.tradition ?? null,
        denomination: value.denomination ?? null,
        worship_use: value.worship_use ?? null,
        location: generalised ? generalised.location : (origin.location ?? null),
        precision: generalised ? generalised.precision : null,
        country_code: id.country_code,
        review_state: rows.some((r) => reviewStateOf(r) === "reviewed") ? "reviewed" : "not yet reviewed",
        sources,
      });
    }
    if (!paged) return { places };
    const more = read.length > size;
    return { places, continue_cursor: more ? String(registry[registry.length - 1]!._creationTime) : null, is_done: !more };
  },
});
