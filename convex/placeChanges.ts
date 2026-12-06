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
import { mutation, query } from "./_generated/server";
import { canReview, requireUser, type ProjectRole } from "./lib/auth";
import { failedChecks, hasFailure, laneAfter, OVERRIDABLE, runChecks, type ChecklistEntry, type CheckId, type ProposalEntry } from "./lib/placeChangeChecks";
import { canonicalJson, sha256 } from "./lib/sha256";
import { composePlaceChangeBundle, type ReleasedChangeRow } from "./lib/placeChangeBundle";
import { WORLD_INTAKE_BOUNDS } from "./lib/countryRegistry.generated";
import { objectHash } from "./lib/canonicalJson";
import { reviewerOrganisationRefusal, type OrgIdentity } from "./lib/reviewerOrganisation";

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

export async function staleFor(ctx: QueryCtx | MutationCtx, row: { place_key: string; base_version: string; proposal: { facet: string }[] }, reads?: Reads): Promise<Stale | null> {
  if (row.place_key === "new") return null;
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
  return rows.find((s) => s.licence === claim.licence && s.attribution === claim.attribution) ?? null;
}

// an open import the lead's lane-1 batch takes without a reviewer's
// acceptance: from a signed-off source, in lane 1, every check passing and
// nothing flagged. returns the sign-off, or null
async function onRulesSignoff(ctx: QueryCtx | MutationCtx, row: Doc<"place_changes">, reads?: Reads): Promise<Doc<"place_change_source_signoffs"> | null> {
  if (row.author_kind !== "import" || row.state !== "open" || row.lane !== 1) return null;
  if (!(row.checklist as ChecklistEntry[]).every((c) => c.result === "pass")) return null;
  return signoffFor(ctx, row, reads);
}

// what the lead's lane-1 batch would take now: accepted lane-1 changes, and
// open imports from signed-off sources that pass every check; one per place
// (the oldest), none with a failed check or a later release on its facets
async function batchCandidates(ctx: QueryCtx | MutationCtx, reads: Reads = newReads()): Promise<{ row: Doc<"place_changes">; signoff: Doc<"place_change_source_signoffs"> | null }[]> {
  const acceptedRows = await ctx.db.query("place_changes").withIndex("by_state_lane", (q) => q.eq("state", "accepted").eq("lane", 1)).take(2000);
  const openImports = (await ctx.db.query("place_changes").withIndex("by_state_lane", (q) => q.eq("state", "open").eq("lane", 1)).take(2000)).filter((r) => r.author_kind === "import");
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
    if (stale) return { reason: `It was drafted against ${row.base_version}, but a later release (the place is now at ${stale.current}) changed the ${facetWords(stale.facets)} it proposes.`, remedy: "Decline it with a note; the author suggests it again on the current place." };
    if (failed.length) return { reason: `A failed check blocks acceptance: ${failedText}.`, remedy: failed.every((c) => (OVERRIDABLE as readonly string[]).includes(c.check)) ? "Override each failed check with a reason (the change then goes to lane 2), or decline it with a note." : "Decline it with a note." };
    return null;
  }
  if (row.state === "accepted" && viewer.roles.includes("pi")) {
    if (row.lane === 3) return { reason: "Lane 3 (restricted) is withheld until its screen is built.", remedy: "It stays withheld; nothing to do now." };
    if (stale) return { reason: `It was accepted on ${row.base_version}, but a later release (the place is now at ${stale.current}) changed the ${facetWords(stale.facets)} it proposes.`, remedy: "Decline it; its author suggests it again on the current place." };
  }
  return null;
}

function summary(row: Doc<"place_changes">, viewer: Doc<"users">, stale: Stale | null = null) {
  const checklist = row.checklist as ChecklistEntry[];
  return {
    serial: row.change_serial,
    place_key: row.place_key,
    place_label: row.place_label ?? null,
    country_code: row.country_code ?? null,
    location: row.location ?? null,
    state: row.state,
    // a change with a failed check is in no lane until it is fixed or overridden
    lane: hasFailure(checklist) ? null : row.lane,
    base_version: row.base_version,
    author: pseudonymOf(row.author_user_id),
    author_kind: row.author_kind,
    mine: row.author_user_id === viewer._id,
    basis: row.basis ?? null,
    proposal: row.proposal,
    source_claim: row.source_claim ?? null,
    checklist: checklist.map((c) => (c.override ? { ...c, override: { reason: c.override.reason, by: pseudonymOf(c.override.by), at: c.override.at } } : c)),
    decision: row.decision ? { outcome: row.decision.outcome, by: pseudonymOf(row.decision.by), at: row.decision.at, note: row.decision.note } : null,
    release: row.release ? { by: pseudonymOf(row.release.by), at: row.release.at, place_version: row.release.place_version, batch_id: row.release.batch_id ?? null } : null,
    corrects: row.corrects ?? null,
    revises: row.revises ?? null,
    review_state: reviewStateOf(row),
    on_rules: row.decision?.on_rules ? { batch_id: row.decision.on_rules.batch_id, source: row.decision.on_rules.source } : null,
    blocked: blockedFor(row, viewer, stale),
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
  if (!/^(osm:[nwr][1-9][0-9]*|task:[A-Za-z0-9_.:-]{1,120}|new)$/.test(c.placeKey)) throw new Error("The place key is malformed.");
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
async function nearbyCount(ctx: MutationCtx, user: Doc<"users">, c: NewChange): Promise<number> {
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
  const tasks = await ctx.db.query("tasks").withIndex("by_osm", (q) => q.eq("matched_osm_id", undefined)).take(2000);
  n += tasks.filter((t) => {
    const coords = t.geometry && Array.isArray(t.geometry.coordinates) ? t.geometry.coordinates : null;
    return coords && !TERMINAL_TASK.includes(String(t.status)) && metres(here, { lat: Number(coords[1]), lon: Number(coords[0]) }) <= NEAR_M;
  }).length;
  return n;
}

async function insertChange(ctx: MutationCtx, user: Doc<"users">, c: NewChange): Promise<{ serial: number; repeated: boolean }> {
  checkShape(c);
  // the same submission returns the first change
  const repeat = await ctx.db.query("place_changes").withIndex("by_submission_key", (q) => q.eq("submission_key", c.submissionKey)).unique();
  if (repeat) return { serial: repeat.change_serial, repeated: true };
  const proposal: ProposalEntry[] = c.proposal.map((p) => ({ facet: p.facet, value: p.value.trim(), reason: p.reason.trim(), ...(p.evidence?.length ? { evidence: p.evidence } : {}), ...(p.was !== undefined ? { was: p.was } : {}) }));
  const authorKind = user.roles.includes("service") ? "import" : user.roles.includes("ra") && !canReview(user.roles) ? "ra" : "reviewer";
  const contentHash = sha256(canonicalJson({ author: String(user._id), place_key: c.placeKey, base_version: c.baseVersion, location: c.location ?? null, basis: (c.basis ?? "").trim(), proposal, source_claim: c.sourceClaim ?? null }));
  const sameContent = await ctx.db.query("place_changes").withIndex("by_content_hash", (q) => q.eq("content_hash", contentHash)).collect();
  // an import's repeated content returns the first change whatever its state;
  // a person's, the first while it is open
  const first = authorKind === "import" ? sameContent[0] : sameContent.find((r) => r.state === "open");
  if (first) return { serial: first.change_serial, repeated: true };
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
    nearbyOpen: await nearbyCount(ctx, user, c),
    nearbyKnown: c.nearbyKnown,
  }, now, WORLD_INTAKE_BOUNDS);
  const last = await ctx.db.query("place_changes").withIndex("by_serial").order("desc").first();
  const serial = (last?.change_serial ?? 10000) + 1;
  await ctx.db.insert("place_changes", {
    change_serial: serial,
    content_hash: contentHash,
    submission_key: c.submissionKey,
    place_key: c.placeKey,
    ...(c.placeLabel ? { place_label: c.placeLabel } : {}),
    ...(c.countryCode ? { country_code: c.countryCode.toUpperCase() } : {}),
    ...(c.location ? { location: c.location } : {}),
    ...(c.placeKey === "new" && c.location ? { grid_cell: gridCell(c.location) } : {}),
    base_version: c.baseVersion,
    author_user_id: user._id,
    author_kind: authorKind,
    ...(c.basis ? { basis: c.basis.trim() } : {}),
    proposal,
    ...(c.sourceClaim ? { source_claim: c.sourceClaim } : {}),
    checklist,
    lane: laneAfter(checklist),
    state: "open",
    ...(c.corrects !== undefined ? { corrects: c.corrects } : {}),
    ...(c.importBatchId ? { import_batch_id: c.importBatchId } : {}),
    ...(c.clientRowId ? { client_row_id: c.clientRowId } : {}),
    ...(c.revises !== undefined ? { revises: c.revises } : {}),
    created_at: now,
    updated_at: now,
  });
  await appendEvent(ctx, serial, "opened", user, authorKind, now);
  return { serial, repeated: false };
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
    const out = await insertChange(ctx, user, { ...rest, submissionKey: `${user._id}:${clientSubmissionId}` });
    let withdrew: number | null = null;
    if (replaced && !out.repeated) {
      const now = Date.now();
      await ctx.db.patch(replaced._id, { state: "withdrawn", updated_at: now });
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
    let proposal: ProposalEntry[] | undefined = args.proposal;
    if (!proposal) {
      const restorable = released.proposal.filter((p) => p.was !== undefined);
      if (!restorable.length) throw new Error(`Change ${args.serial} kept no earlier values to restore. Give the corrected values instead.`);
      proposal = restorable.map((p) => ({ facet: p.facet, value: p.was!, reason: `restores the value before change ${args.serial}`, was: p.value }));
    }
    const out = await insertChange(ctx, user, {
      submissionKey: `${user._id}:${args.clientSubmissionId}`,
      placeKey: released.place_key,
      placeLabel: released.place_label,
      countryCode: released.country_code,
      location: released.location,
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
    const lane = laneAfter(checklist);
    const decisionHash = sha256(canonicalJson({ change_serial: row.change_serial, content_hash: row.content_hash, base_version: row.base_version, outcome: args.outcome, by: String(user._id), at: now, note: args.note.trim(), overrides }));
    await ctx.db.patch(row._id, { state: args.outcome, checklist, lane, decision: { outcome: args.outcome, by: user._id, at: now, note: args.note.trim(), decision_hash: decisionHash }, updated_at: now });
    await appendEvent(ctx, row.change_serial, args.outcome, user, user.roles.includes("reviewer") ? "reviewer" : "pi", now, args.note.trim() || undefined);
    return { serial: row.change_serial, state: args.outcome, lane };
  },
});

// one queue by lane for reviewers and the lead, read through the state and
// lane index; changes with a failed check are listed apart as "blocked"
export const queue = query({
  args: { lane: v.optional(v.union(v.literal(1), v.literal(2), v.literal(3))), state: v.optional(v.union(v.literal("open"), v.literal("accepted"))) },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx, DECIDERS);
    const states = args.state ? [args.state] : (["open", "accepted"] as const);
    const lanes = args.lane ? [args.lane] : [1, 2, 3];
    const counts = { open: { 1: 0, 2: 0, 3: 0, blocked: 0 }, accepted: { 1: 0, 2: 0, 3: 0 } };
    const items = [];
    const reads = newReads();
    for (const state of states) {
      for (const lane of lanes) {
        const rows = await ctx.db.query("place_changes").withIndex("by_state_lane", (q) => q.eq("state", state).eq("lane", lane)).take(500);
        for (const r of rows) {
          const blocked = state === "open" && hasFailure(r.checklist as ChecklistEntry[]);
          if (blocked) counts.open.blocked += 1;
          else (counts[state] as Record<number, number>)[lane] += 1;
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
    return { items, counts: { ...counts, batch: { waiting: batch.length, accepted: batch.length - onRules, on_rules: onRules } } };
  },
});

// only the lead (pi) releases one change; lane 3 is withheld
export const release = mutation({
  args: { expectedUserKey: v.string(), serial: v.number(), note: v.string() },
  handler: async (ctx, args) => {
    const user = await requireDecider(ctx, RELEASERS, args.expectedUserKey);
    assertText("note", args.note);
    const row = await changeOrThrow(ctx, args.serial);
    const now = Date.now();
    await releaseOne(ctx, user, row, now, args.note.trim());
    const bundle = await freezeBundle(ctx, user, [row.change_serial], `place-change-release-${row.change_serial}-${now}`, now);
    return { serial: row.change_serial, state: "released" as const, place_version: `v${row.change_serial}`, bundle_id: bundle.bundle_id, manifest_hash: bundle.manifest_hash, released: 1 };
  },
});

async function releaseOne(ctx: MutationCtx, user: Doc<"users">, row: Doc<"place_changes">, now: number, note: string, batchId?: string): Promise<void> {
  if (row.state !== "accepted" || !row.decision) throw new Error(`Change ${row.change_serial} is ${row.state}; only an accepted change is released.`);
  if (row.lane === 3) throw new Error(`Lane 3 is withheld until its screen is built (change ${row.change_serial}).`);
  if (hasFailure(row.checklist as ChecklistEntry[])) throw new Error(`Change ${row.change_serial} has a failed check that was not overridden.`);
  const stale = await staleFor(ctx, row);
  if (stale) throw new Error(`Change ${row.change_serial} was accepted on ${row.base_version}, but a later release (the place is now at ${stale.current}) changed the ${facetWords(stale.facets)} it proposes. It cannot be released.`);
  const placeVersionAfter = `v${row.change_serial}`;
  const releaseHash = sha256(canonicalJson({ change_serial: row.change_serial, decision_hash: row.decision.decision_hash, by: String(user._id), at: now, place_version: placeVersionAfter, batch_id: batchId ?? null }));
  await ctx.db.patch(row._id, { state: "released", release: { by: user._id, at: now, note, release_hash: releaseHash, place_version: placeVersionAfter, ...(batchId ? { batch_id: batchId } : {}) }, updated_at: now });
  await appendEvent(ctx, row.change_serial, "released", user, "pi", now, note || undefined);
}

// the release ends in a frozen export bundle, written in the same transaction
async function freezeBundle(ctx: MutationCtx, user: Doc<"users">, serials: number[], bundleId: string, now: number): Promise<{ bundle_id: string; manifest_hash: string }> {
  const rows: ReleasedChangeRow[] = [];
  const countries = new Set<string>();
  for (const serial of serials) {
    const released = await changeOrThrow(ctx, serial);
    countries.add(released.country_code ?? "ZZ");
    rows.push(await bundleRow(ctx, released));
  }
  const built = composePlaceChangeBundle({ bundleId, countryCode: countries.size === 1 ? [...countries][0] : "ZZ", createdAt: now, frozenAt: now, rows });
  await ctx.db.insert("place_change_bundles", { bundle_id: bundleId, change_serials: serials, released_by: user._id, frozen_at: now, manifest_hash: built.manifestHash, files: built.files });
  for (const serial of serials) {
    const r = await changeOrThrow(ctx, serial);
    await ctx.db.patch(r._id, { release: { ...r.release!, bundle_id: bundleId } });
  }
  return { bundle_id: bundleId, manifest_hash: built.manifestHash };
}

// the lead prepares a batch release of lane 1: every accepted lane-1 change
// (one per place, the oldest) pinned with its content hash and version, and a
// random sample of about twenty drawn for the lead to read
export const prepareBatch = mutation({
  args: { expectedUserKey: v.string(), lane: v.literal(1), sampleSize: v.optional(v.number()) },
  handler: async (ctx, args) => {
    const user = await requireDecider(ctx, RELEASERS, args.expectedUserKey);
    const candidates = await batchCandidates(ctx);
    const pinned = candidates.map((c) => c.row);
    const onRules = new Set(candidates.filter((c) => c.signoff).map((c) => c.row.change_serial));
    if (!pinned.length) throw new Error("No change waits for the lane-1 batch. Accept lane-1 changes in the queue, or sign off the source of an import whose checks all pass.");
    const size = Math.max(1, Math.min(pinned.length, Math.round(args.sampleSize ?? SAMPLE_SIZE)));
    const order = pinned.map((r) => r.change_serial);
    for (let i = order.length - 1; i > 0; i -= 1) {
      const j = Math.floor(Math.random() * (i + 1));
      [order[i], order[j]] = [order[j], order[i]];
    }
    const sample = order.slice(0, size).sort((a, b) => a - b);
    const now = Date.now();
    const batchId = `lane-1-${now}-${sha256(canonicalJson({ by: String(user._id), now, order })).slice(0, 8)}`;
    await ctx.db.insert("place_change_releases", {
      batch_id: batchId,
      lane: 1,
      prepared_by: user._id,
      prepared_at: now,
      pinned: pinned.map((r) => ({ serial: r.change_serial, content_hash: r.content_hash, base_version: r.base_version, ...(onRules.has(r.change_serial) ? { on_rules: true } : {}) })),
      sample,
    });
    return {
      batch_id: batchId,
      lane: 1 as const,
      count: pinned.length,
      on_rules: onRules.size,
      pinned: pinned.map((r) => ({ serial: r.change_serial, content_hash: r.content_hash, base_version: r.base_version, on_rules: onRules.has(r.change_serial) })),
      sample: pinned.filter((r) => sample.includes(r.change_serial)).map((r) => summary(r, user)),
    };
  },
});

// the lead releases a prepared batch after reading its sample: a verdict on
// every sampled change, fewer than three wrong, and every pinned change still
// as it was shown. a retry returns the first result
export const releaseBatch = mutation({
  args: { expectedUserKey: v.string(), batchId: v.string(), verdicts: v.array(v.object({ serial: v.number(), verdict: v.union(v.literal("right"), v.literal("wrong")) })), note: v.string() },
  handler: async (ctx, args) => {
    const user = await requireDecider(ctx, RELEASERS, args.expectedUserKey);
    assertText("note", args.note);
    const batch = await ctx.db.query("place_change_releases").withIndex("by_batch_id", (q) => q.eq("batch_id", args.batchId)).unique();
    if (!batch) throw new Error(`Batch ${args.batchId} does not exist.`);
    if (batch.released) return { batch_id: batch.batch_id, released: batch.released.serials.length, serials: batch.released.serials, bundle_id: batch.released.bundle_id, manifest_hash: batch.released.manifest_hash, repeated: true };
    if (batch.prepared_by !== user._id) throw new Error("A batch is released by the lead who prepared it and read its sample.");
    const given = new Map(args.verdicts.map((x) => [x.serial, x.verdict]));
    const missing = batch.sample.filter((s) => !given.has(s));
    if (missing.length) throw new Error(`Read every sampled change first: ${missing.length} of ${batch.sample.length} have no verdict (${missing.join(", ")}).`);
    if (args.verdicts.some((x) => !batch.sample.includes(x.serial))) throw new Error("A verdict names a change outside the sample.");
    const wrong = batch.sample.filter((s) => given.get(s) === "wrong");
    if (wrong.length >= WRONG_LIMIT) throw new Error(`${wrong.length} of the ${batch.sample.length} sampled changes are wrong, so this batch is not released together. Release or decline its changes one by one, and prepare a new batch.`);
    const moved: number[] = [];
    const rows: { row: Doc<"place_changes">; signoff: Doc<"place_change_source_signoffs"> | null }[] = [];
    for (const p of batch.pinned) {
      const r = await changeOrThrow(ctx, p.serial);
      // an import pinned on the rules is still open, still clean and still signed off
      const signoff = p.on_rules ? await onRulesSignoff(ctx, r) : null;
      const expected = p.on_rules ? "open" : "accepted";
      if (r.state !== expected || (p.on_rules && !signoff) || r.content_hash !== p.content_hash || r.base_version !== p.base_version || r.lane === 3 || (await staleFor(ctx, r))) moved.push(p.serial);
      rows.push({ row: r, signoff });
    }
    if (moved.length) throw new Error(`${moved.length} change(s) in this batch changed after it was shown (${moved.join(", ")}). Nothing was released; prepare the batch again.`);
    const now = Date.now();
    for (const { row, signoff } of rows) {
      let r = row;
      if (signoff) {
        // the lead's batch accepts an import on the rules alone: the decision
        // says so, and the change stays "not yet reviewed"
        const source = sourceOf(r.source_claim) ?? "";
        const onRulesNote = `accepted on the rules in batch ${batch.batch_id}: source ${source} signed off by the lead`;
        const onRules = { batch_id: batch.batch_id, source, signoff_hash: signoff.signoff_hash };
        const decisionHash = sha256(canonicalJson({ change_serial: r.change_serial, content_hash: r.content_hash, base_version: r.base_version, outcome: "accepted", by: String(user._id), at: now, note: onRulesNote, on_rules: onRules }));
        await ctx.db.patch(r._id, { state: "accepted", decision: { outcome: "accepted", by: user._id, at: now, note: onRulesNote, decision_hash: decisionHash, on_rules: onRules }, updated_at: now });
        await appendEvent(ctx, r.change_serial, "accepted", user, "pi", now, onRulesNote);
        r = await changeOrThrow(ctx, r.change_serial);
      }
      await releaseOne(ctx, user, r, now, args.note.trim(), batch.batch_id);
    }
    const serials = rows.map((x) => x.row.change_serial);
    const bundle = await freezeBundle(ctx, user, serials, `place-change-batch-${batch.batch_id}`, now);
    const verdicts = batch.sample.map((s) => ({ serial: s, verdict: given.get(s)! }));
    await ctx.db.patch(batch._id, { released: { by: user._id, at: now, serials, verdicts, bundle_id: bundle.bundle_id, manifest_hash: bundle.manifest_hash } });
    return { batch_id: batch.batch_id, released: serials.length, on_rules: rows.filter((x) => x.signoff).length, serials, bundle_id: bundle.bundle_id, manifest_hash: bundle.manifest_hash, repeated: false };
  },
});

// a released change as its bundle row: pseudonyms for every person, hashes
// for every decision, and no note
async function bundleRow(ctx: MutationCtx, row: Doc<"place_changes">): Promise<ReleasedChangeRow> {
  const events = await ctx.db.query("place_change_events").withIndex("by_change", (q) => q.eq("change_serial", row.change_serial)).collect();
  return {
    change_serial: row.change_serial,
    place_key: row.place_key,
    place_label: row.place_label ?? null,
    country_code: row.country_code ?? null,
    location: row.location ?? null,
    base_version: row.base_version,
    content_hash: row.content_hash,
    author: pseudonymOf(row.author_user_id),
    author_kind: row.author_kind,
    basis: row.basis ?? null,
    proposal: row.proposal,
    ...(row.source_claim ? { source_claim: row.source_claim } : {}),
    checklist: (row.checklist as ChecklistEntry[]).map((c) => (c.override ? { ...c, override: { reason: c.override.reason, by: pseudonymOf(c.override.by), at: c.override.at } } : c)),
    lane: row.lane,
    state: row.state,
    review_state: reviewStateOf(row),
    ...(row.corrects !== undefined ? { corrects: row.corrects } : {}),
    decision: row.decision ? { outcome: row.decision.outcome, by: pseudonymOf(row.decision.by), at: row.decision.at, decision_hash: row.decision.decision_hash } : null,
    release: row.release ? { by: pseudonymOf(row.release.by), at: row.release.at, place_version: row.release.place_version, release_hash: row.release.release_hash, ...(row.release.batch_id ? { batch_id: row.release.batch_id } : {}) } : null,
    events: events.sort((a, b) => a.at - b.at).map((e) => ({ kind: e.kind, by: pseudonymOf(e.actor_user_id), role: e.actor_role, at: e.at, event_hash: e.event_hash })),
    created_at: row.created_at,
  };
}

// the lead reads a frozen release bundle back, file by file, to materialise it
export const releaseBundle = query({
  args: { bundleId: v.string() },
  handler: async (ctx, args) => {
    await requireUser(ctx, RELEASERS);
    const bundle = await ctx.db.query("place_change_bundles").withIndex("by_bundle_id", (q) => q.eq("bundle_id", args.bundleId)).unique();
    if (!bundle) throw new Error(`Bundle ${args.bundleId} does not exist.`);
    return { bundle_id: bundle.bundle_id, manifest_hash: bundle.manifest_hash, frozen_at: bundle.frozen_at, change_serials: bundle.change_serials, files: bundle.files };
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
    await ctx.db.patch(row._id, { state: "withdrawn", updated_at: now });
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
    const rows = await ctx.db.query("place_changes").withIndex("by_place_key", (q) => q.eq("place_key", args.placeKey)).collect();
    const reviewer = canReview(user.roles);
    const visible = rows.filter((r) => reviewer || r.author_user_id === user._id || r.state === "released");
    const version = await placeVersion(ctx, args.placeKey);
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
      return [sourceOf(c) ?? c.record_ref, { source: sourceOf(c) ?? c.record_ref, licence: c.licence, attribution: c.attribution }] as const;
    })).values()];
    return { version, review_state, sources, changes };
  },
});

// task statuses that leave nothing waiting for review
const TERMINAL_TASK = ["rejected", "exported", "pi_accepted", "cancelled", "superseded"];
// portal work that counts as accepted or released in a place's history
const PORTAL_DONE: Record<string, "accepted" | "released"> = { reviewed: "accepted", pi_accepted: "accepted", exported: "released" };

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
    const rows = (await ctx.db.query("place_changes").withIndex("by_place_key", (q) => q.eq("place_key", args.placeKey)).collect()).filter((r) => r.state === "released");
    const entries: Array<{ origin: "change" | "portal"; at: number; [k: string]: unknown }> = [];
    for (const r of rows) {
      const events = await ctx.db.query("place_change_events").withIndex("by_change", (q) => q.eq("change_serial", r.change_serial)).collect();
      entries.push({ origin: "change", ...summary(r, user), at: r.release!.at, events: events.sort((a, b) => a.at - b.at).map((e) => ({ kind: e.kind, by: pseudonymOf(e.actor_user_id), role: e.actor_role, at: e.at })) });
    }
    for (const t of await portalTasksFor(ctx, args.placeKey)) {
      const state = PORTAL_DONE[String(t.status)];
      if (!state) continue;
      const events = await ctx.db.query("task_events").withIndex("by_task_time", (q) => q.eq("task_id", t.task_id)).collect();
      entries.push({
        origin: "portal",
        task_id: t.task_id,
        state,
        at: t.last_event_at ?? t.updated_at,
        summary: `${t.name}: portal work ${state === "released" ? "exported" : "accepted"}`,
        events: events.map((e) => ({ kind: e.event_type, by: pseudonymOf(e.actor_user_id), role: e.actor_role, at: e.occurred_at })),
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
export const candidates = query({
  args: {},
  handler: async (ctx) => {
    const user = await requireUser(ctx, SIGNED_IN);
    const reviewer = canReview(user.roles);
    const tasks = await ctx.db.query("tasks").withIndex("by_osm", (q) => q.eq("matched_osm_id", undefined)).take(2000);
    const fromTasks = tasks
      .filter((t) => !TERMINAL_TASK.includes(String(t.status)))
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
    const open = await ctx.db.query("place_changes").withIndex("by_state", (q) => q.eq("state", "open")).take(2000);
    const fromChanges = open
      .filter((r) => r.place_key === "new" && (reviewer || r.author_user_id === user._id))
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
    return [...fromTasks, ...fromChanges];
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
    place: { site_id: row.place_key === "new" ? null : row.place_key, base_version: row.base_version },
    author: { kind: row.author_kind, contributor_id: pseudonymOf(row.author_user_id) },
    proposal,
    ...(claim ? { source_claim: { verbatim: claim.verbatim, source_record: { record_ref: claim.record_ref, release: claim.release, licence: claim.licence, attribution: claim.attribution } } } : {}),
    checklist: checklist.map((c) => ({ check: c.check, result: c.result, ran_by: { kind: "rule" as const, name: c.by }, at: iso(c.at) })),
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
      });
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
      changes: rows.sort((a, b) => a.change_serial - b.change_serial).map((r) => ({ client_row_id: r.client_row_id ?? null, serial: r.change_serial, state: r.state, lane: hasFailure(r.checklist as ChecklistEntry[]) ? null : r.lane })),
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
      await ctx.db.patch(r._id, { state: "withdrawn", updated_at: now });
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
  args: {},
  handler: async (ctx) => {
    const user = await requireUser(ctx, SIGNED_IN);
    const authors: Id<"users">[] = canReview(user.roles) ? (await ctx.db.query("users").take(2000)).map((u) => u._id) : [user._id];
    const contributors = [];
    for (const author of authors) {
      const rows = await ctx.db.query("place_changes").withIndex("by_author", (q) => q.eq("author_user_id", author)).collect();
      if (!rows.length) continue;
      let acceptedAfterRevision = 0;
      for (const r of rows) {
        if (r.decision?.outcome !== "accepted") continue;
        // a revision names the change it replaces
        if (r.revises !== undefined) { acceptedAfterRevision += 1; continue; }
        const events = await ctx.db.query("place_change_events").withIndex("by_change", (q) => q.eq("change_serial", r.change_serial)).collect();
        if (events.some((e) => (e.kind as string) === "revised" && e.at < r.decision!.at)) acceptedAfterRevision += 1;
      }
      contributors.push({
        pseudonym: pseudonymOf(author),
        author_kind: rows[0].author_kind,
        proposed: rows.length,
        accepted: rows.filter((r) => r.decision?.outcome === "accepted").length,
        declined: rows.filter((r) => r.decision?.outcome === "declined").length,
        accepted_after_revision: acceptedAfterRevision,
        open: rows.filter((r) => r.state === "open").length,
        withdrawn: rows.filter((r) => r.state === "withdrawn").length,
      });
    }
    return { contributors };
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
    const earlier = (await ctx.db.query("place_change_source_signoffs").withIndex("by_source", (q) => q.eq("source", source)).collect()).find((s) => s.licence === licence && s.attribution === attribution);
    if (earlier) return { source, signoff_hash: earlier.signoff_hash, by: pseudonymOf(earlier.by), at: earlier.at, repeated: true };
    const now = Date.now();
    const signoffHash = sha256(canonicalJson({ source, licence, attribution, by: String(user._id), at: now, note: args.note.trim() }));
    await ctx.db.insert("place_change_source_signoffs", { source, licence, attribution, by: user._id, at: now, note: args.note.trim(), signoff_hash: signoffHash });
    return { source, signoff_hash: signoffHash, by: pseudonymOf(user._id), at: now, repeated: false };
  },
});

// the sources of open imports, for the lead's panel: each source, licence and
// attribution with its open changes, how many the batch may take on the
// rules, and the lead's sign-off if there is one
export const importSources = query({
  args: {},
  handler: async (ctx) => {
    await requireUser(ctx, DECIDERS);
    const open = (await ctx.db.query("place_changes").withIndex("by_state", (q) => q.eq("state", "open")).take(2000)).filter((r) => r.author_kind === "import" && r.source_claim);
    const groups = new Map<string, { source: string; licence: string; attribution: string; open: number; clean: number; signed_off: { by: string; at: number } | null }>();
    const reads = newReads();
    for (const r of open) {
      const c = r.source_claim as { licence: string; attribution: string };
      const source = sourceOf(c);
      if (!source) continue;
      const k = canonicalJson([source, c.licence, c.attribution]);
      let g = groups.get(k);
      if (!g) {
        const s = await signoffFor(ctx, r, reads);
        g = { source, licence: c.licence, attribution: c.attribution, open: 0, clean: 0, signed_off: s ? { by: pseudonymOf(s.by), at: s.at } : null };
        groups.set(k, g);
      }
      g.open += 1;
      if (r.lane === 1 && (r.checklist as ChecklistEntry[]).every((x) => x.result === "pass")) g.clean += 1;
    }
    return { sources: [...groups.values()].sort((a, b) => a.source.localeCompare(b.source)) };
  },
});
