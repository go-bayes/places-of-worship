// batch review on the preview (docs/development/batch-review.md). a
// reviewer or the lead reads the cards of a frozen review batch and decides
// them; every write appends one entry to the batch's hash chain. the preview
// never exports or releases: the entries return to the batch's own decision
// record through a private tool, which recomputes what matters from the
// frozen batch. every write checks the caller (requireDecider), the batch's
// review location, and the card's hash and digest against the stored card
import { v } from "convex/values";
import type { Doc } from "./_generated/dataModel";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import { internalMutation, internalQuery, mutation, query } from "./_generated/server";
import { chooseActorRole, requireUser, type ProjectRole } from "./lib/auth";
import { reviewerOrganisationRefusal, type OrgIdentity } from "./lib/reviewerOrganisation";
import { objectHash } from "./lib/canonicalJson";
import { pseudonymOf } from "./placeChanges";
import { drawRefs, sampleSeed, SAMPLE_SIZE } from "./lib/pyRandom";
import {
  cardValidator,
  dispositionValidator,
  entryHash,
  evidenceNeeded,
  groupValidator,
  hasEvidence,
  LICENCE_NEEDS_REVIEW,
  licenceValidator,
  locationLeak,
  MAX_NOTE,
  allowListed,
  ALLOW_VARIABLE,
  decidedOneByOne,
  signoffKey,
  policyValidator,
  cardPolicyValidator,
  type CardPolicy,
  type Policy,
  nameOnlyRefusal,
  pointValidator,
  reviewLocationValidator,
  reviewStateOf,
  sampleValidator,
  screenCodeValidator,
  signOffRefusal,
  switchRefusal,
  verifyEntries,
  type ChainEntry,
  type Disposition,
  type EntryKind,
} from "./lib/batchReviewChain";

declare const process: { env: Record<string, string | undefined> };

// the lead's own role first, so the chain records the lead as the lead
const DECIDERS: readonly ProjectRole[] = ["pi", "reviewer"];
const IMPORT_PAGE = 100;
const LIVE_NAME = "pastel-goshawk-398";
const PREVIEW_URL = /^https:\/\/bold-fly-61\.convex\.cloud\/?$/;
const LOOPBACK_URL = /^http:\/\/(127\.0\.0\.1|localhost):\d+\/?$/;

type Actor = { user_key: string; initials: string; role: string };

// the import and the export run on the preview and the kit's loopback
// backend only, read from the deployment's own url
function assertPreviewDeployment(): void {
  const url = process.env.CONVEX_CLOUD_URL ?? "";
  if (url.includes(LIVE_NAME)) throw new Error("Batch review import and export are refused on the live backend.");
  if (!PREVIEW_URL.test(url) && !LOOPBACK_URL.test(url)) throw new Error("Batch review import and export run only on the preview backend or the local kit.");
}

// the caller: an active reviewer or lead, the account the page was opened
// under, and for a workos sign-in one through the reviewers' organisation
export async function requireDecider(ctx: MutationCtx, expectedUserKey: string): Promise<{ user: Doc<"users">; actor: Actor }> {
  const user = await requireUser(ctx, DECIDERS);
  const userKey = pseudonymOf(user._id);
  if (expectedUserKey !== userKey) throw new Error("This was opened by another account. Reload the page to continue as the account now signed in.");
  const refusal = reviewerOrganisationRefusal((await ctx.auth.getUserIdentity()) as OrgIdentity | null);
  if (refusal) throw new Error(refusal);
  return { user, actor: { user_key: userKey, initials: user.initials ?? "", role: chooseActorRole(user, DECIDERS) } };
}

async function batchRow(ctx: QueryCtx | MutationCtx, batchId: string): Promise<Doc<"batch_review_batches"> | null> {
  return await ctx.db.query("batch_review_batches").withIndex("by_batch_id", (q) => q.eq("batch_id", batchId)).unique();
}

async function cardRow(ctx: QueryCtx | MutationCtx, batchId: string, ref: string): Promise<Doc<"batch_review_cards"> | null> {
  return await ctx.db.query("batch_review_cards").withIndex("by_batch_ref", (q) => q.eq("batch_id", batchId).eq("candidate_ref", ref)).unique();
}

// a batch a read may show: imported in full and on the deployment's
// allow-list. any other batch is invisible to every read, as to listBatches
async function visibleBatch(ctx: QueryCtx | MutationCtx, batchId: string): Promise<Doc<"batch_review_batches"> | null> {
  const batch = await batchRow(ctx, batchId);
  if (!batch || batch.imported_at === null) return null;
  if (!allowListed(batch.batch_id, process.env[ALLOW_VARIABLE], loopbackDeployment())) return null;
  return batch;
}

async function batchForWrite(ctx: MutationCtx, batchId: string): Promise<Doc<"batch_review_batches">> {
  const batch = await batchRow(ctx, batchId);
  if (!batch || batch.imported_at === null) throw new Error("This batch is not on the preview.");
  assertAllowed(batch.batch_id);
  if (batch.review_location !== "preview") throw new Error("This batch is being reviewed on the local screen, so it cannot be decided here.");
  return batch;
}

async function cardForWrite(ctx: MutationCtx, batch: Doc<"batch_review_batches">, ref: string, cardHash: string, digest: string): Promise<Doc<"batch_review_cards">> {
  const card = await cardRow(ctx, batch.batch_id, ref);
  if (!card) throw new Error("This card is not in the batch.");
  if (card.card_hash !== cardHash || card.preview_card_digest !== digest) throw new Error("This card has changed since it was shown. Reload the batch before deciding it.");
  return card;
}

// a repeat of a write under the same client key returns the first entry; a
// different write under the key is refused
async function repeated(ctx: MutationCtx, batchId: string, clientKey: string, requestHash: string): Promise<{ entry_hash: string; seq: number; duplicate: true; signed_count?: number; wrong_refs?: string[] } | null> {
  const first = await ctx.db.query("batch_review_entries").withIndex("by_batch_client_key", (q) => q.eq("batch_id", batchId).eq("client_key", clientKey)).first();
  if (!first) return null;
  if (first.request_hash !== requestHash) throw new Error("This save key was already used for a different decision. Reload the card.");
  // a sign-off sent again answers as the first did, so the panel can regroup
  if (first.kind === "batch_signoff") {
    const signed = (first.payload?.candidates_signed ?? []) as string[];
    const results = (first.payload?.sample_results ?? []) as Array<{ candidate_ref: string; wrong: boolean }>;
    return { entry_hash: first.entry_hash, seq: first.seq, duplicate: true, signed_count: signed.length, wrong_refs: results.filter((r) => r.wrong && !signed.includes(r.candidate_ref)).map((r) => r.candidate_ref).sort() };
  }
  return { entry_hash: first.entry_hash, seq: first.seq, duplicate: true };
}

function requestHashOf(fn: string, args: Record<string, unknown>, actor: Actor): string {
  const { expectedUserKey: _ignored, ...rest } = args;
  return objectHash({ fn, args: JSON.parse(JSON.stringify(rest)), user_key: actor.user_key });
}

// appends one entry to the batch's chain and moves the batch's head
async function append(
  ctx: MutationCtx,
  batch: Doc<"batch_review_batches">,
  entry: { candidate_ref: string | null; kind: EntryKind; payload: Record<string, unknown>; actor: Actor; client_key: string | null; request_hash: string | null },
): Promise<{ entry_hash: string; seq: number; at: number }> {
  const fresh = (await ctx.db.get(batch._id))!;
  const chain: ChainEntry = {
    batch_id: fresh.batch_id,
    seq: fresh.entry_count + 1,
    candidate_ref: entry.candidate_ref,
    kind: entry.kind,
    payload: entry.payload,
    parent_hash: fresh.head_hash,
    actor: entry.actor,
    at: Date.now(),
    client_key: entry.client_key,
  };
  const hash = entryHash(chain);
  await ctx.db.insert("batch_review_entries", { ...chain, kind: entry.kind, payload: entry.payload, entry_hash: hash, request_hash: entry.request_hash });
  await ctx.db.patch(fresh._id, { head_hash: hash, entry_count: chain.seq });
  return { entry_hash: hash, seq: chain.seq, at: chain.at };
}

function assertNote(note: string): void {
  if (note.length > MAX_NOTE) throw new Error(`The evidence is longer than ${MAX_NOTE} characters.`);
}

function assertNoLocationText(batch: Doc<"batch_review_batches">, text: string): void {
  if (!batch.policy.coordinates_withheld) return;
  const leak = locationLeak(text);
  if (leak) throw new Error(`Cards from this source cannot carry ${leak}. Describe the evidence without it.`);
}

// the local screen's list group (history.list_group): a yes or a no moves a
// card out of Needs you and Ready (settled one by one, or held with a
// decision recorded); a can't tell (not_considered) leaves it where it was,
// as a skip does on the local screen; a card signed off together moves out
// of Ready. "ready" is the local screen's "Settled: nothing needs a read".
// a card parked with Later moves from Ready to Needs you until it is undone,
// and a card marked wrong in a sign-off's sample, not signed, moves there to
// be decided one by one
export type ListGroup = "needs_you" | "ready" | "other";
export function listGroup(group: ListGroup, decided: Disposition | null, signed: boolean, later = false, overturned = false): ListGroup {
  if (decidedOneByOne(decided)) return "other";
  if (signed) return "other";
  if ((later || overturned) && group === "ready") return "needs_you";
  return group;
}

// what the panel needs to decide a card from its slim row, before the full
// card arrives: the hashes, the standing decision it would replace, and the
// evidence and location rules
const slim = (c: Doc<"batch_review_cards">, signed: Set<string> = new Set(), overturned: Set<string> = new Set()) => ({
  candidate_ref: c.candidate_ref,
  seq: c.seq,
  name: c.card.name,
  municipality: c.card.municipality ?? null,
  group: c.group,
  list_group: listGroup(c.group, c.decided, signed.has(c.candidate_ref), c.later, overturned.has(c.candidate_ref)),
  flags: c.flags,
  holds: c.holds,
  card_hash: c.card_hash,
  preview_card_digest: c.preview_card_digest,
  decided: c.decided,
  standing_hash: c.standing_hash,
  later: c.later,
  // after a preview sign-off: whether the sign-off covers the card, and
  // whether its sample marked it wrong (then it is not signed: it needs a
  // reviewer one by one)
  signed: signed.has(c.candidate_ref),
  sample_wrong: overturned.has(c.candidate_ref),
  needs_evidence_on_yes: c.needs_evidence_on_yes,
  release_on_yes: c.release_on_yes,
  coordinates_withheld: c.policy.coordinates_withheld || c.card.kind === "name_only",
});

const publicBatch = (b: Doc<"batch_review_batches">) => ({
  batch_id: b.batch_id,
  source_id: b.source_id,
  label: b.label,
  card_count: b.card_count,
  licence: b.licence,
  review_location: b.review_location,
  hold: b.hold,
  signoff: b.signoff,
  policy: b.policy,
  coordinates_withheld: b.policy.coordinates_withheld,
  counts: b.counts,
  head_hash: b.head_hash,
  entry_count: b.entry_count,
});

const publicEntry = (e: Doc<"batch_review_entries">) => ({
  batch_id: e.batch_id,
  seq: e.seq,
  candidate_ref: e.candidate_ref,
  kind: e.kind,
  payload: e.payload,
  parent_hash: e.parent_hash,
  entry_hash: e.entry_hash,
  actor: e.actor,
  at: e.at,
  client_key: e.client_key,
});

// the cards a preview sign-off signed together, and those its sample marked
// wrong (not signed: they go back to one-by-one review)
async function signoffSets(ctx: QueryCtx | MutationCtx, batch: Doc<"batch_review_batches">): Promise<{ signed: Set<string>; overturned: Set<string> }> {
  if (!batch.signoff) return { signed: new Set(), overturned: new Set() };
  const entry = await ctx.db.query("batch_review_entries").withIndex("by_entry_hash", (q) => q.eq("entry_hash", batch.signoff!.entry_hash)).unique();
  const results = (entry?.payload?.sample_results ?? []) as Array<{ candidate_ref: string; wrong: boolean }>;
  return { signed: new Set((entry?.payload?.candidates_signed ?? []) as string[]), overturned: new Set(results.filter((r) => r.wrong).map((r) => r.candidate_ref)) };
}

// queries -------------------------------------------------------------------

export const listBatches = query({
  args: {},
  handler: async (ctx) => {
    await requireUser(ctx, DECIDERS);
    const rows = await ctx.db.query("batch_review_batches").collect();
    return rows.filter((b) => b.imported_at !== null && allowListed(b.batch_id, process.env[ALLOW_VARIABLE], loopbackDeployment())).sort((a, b) => a.label.localeCompare(b.label)).map(publicBatch);
  },
});

export const batchCards = query({
  args: { batch_id: v.string(), after_seq: v.optional(v.number()), limit: v.optional(v.number()), group: v.optional(groupValidator) },
  handler: async (ctx, args) => {
    await requireUser(ctx, DECIDERS);
    const limit = Math.max(1, Math.min(200, Math.floor(args.limit ?? 100)));
    const after = args.after_seq ?? 0;
    const batch = await visibleBatch(ctx, args.batch_id);
    if (!batch) return { cards: [], next_seq: null };
    const { signed, overturned } = await signoffSets(ctx, batch);
    const cards: Doc<"batch_review_cards">[] = [];
    let last = after;
    let more = false;
    for await (const c of ctx.db.query("batch_review_cards").withIndex("by_batch_seq", (q) => q.eq("batch_id", args.batch_id).gt("seq", after))) {
      if (cards.length >= limit) { more = true; break; }
      last = c.seq;
      if (args.group && c.group !== args.group) continue;
      cards.push(c);
    }
    return { cards: cards.map((c) => slim(c, signed, overturned)), next_seq: more ? last : null };
  },
});

export const card = query({
  args: { batch_id: v.string(), candidate_ref: v.string() },
  handler: async (ctx, args) => {
    await requireUser(ctx, DECIDERS);
    const batch = await visibleBatch(ctx, args.batch_id);
    const row = batch ? await cardRow(ctx, args.batch_id, args.candidate_ref) : null;
    if (!batch || !row) return null;
    const entries = await ctx.db.query("batch_review_entries").withIndex("by_batch_card", (q) => q.eq("batch_id", args.batch_id).eq("candidate_ref", args.candidate_ref)).collect();
    const standing = [...entries].reverse().find((e) => e.kind === "disposition") ?? null;
    const laterRow = [...entries].reverse().find((e) => e.kind === "later" || e.kind === "later_undone") ?? null;
    const { _id, _creationTime, ...stored } = row;
    // the sign-off's sets, as the slim rows carry them: a full card that
    // replaces its slim row keeps whether it was signed or marked wrong
    const { signed, overturned } = await signoffSets(ctx, batch);
    return {
      ...stored,
      signed: signed.has(row.candidate_ref),
      sample_wrong: overturned.has(row.candidate_ref),
      list_group: listGroup(row.group, row.decided, signed.has(row.candidate_ref), row.later, overturned.has(row.candidate_ref)),
      licence: batch.licence,
      review_location: batch.review_location,
      standing: standing ? publicEntry(standing) : null,
      // the park's own entry, only while the card is parked: a decision
      // clears the park (decide) and leaves the later entry in the history
      later_entry: row.later && laterRow && laterRow.kind === "later" ? publicEntry(laterRow) : null,
    };
  },
});

export const cardHistory = query({
  args: { batch_id: v.string(), candidate_ref: v.string() },
  handler: async (ctx, args) => {
    await requireUser(ctx, DECIDERS);
    if (!(await visibleBatch(ctx, args.batch_id))) return [];
    const rows = await ctx.db.query("batch_review_entries").withIndex("by_batch_card", (q) => q.eq("batch_id", args.batch_id).eq("candidate_ref", args.candidate_ref)).order("desc").collect();
    return rows.map(publicEntry);
  },
});

export const batchHistory = query({
  args: { batch_id: v.string(), before_seq: v.optional(v.number()), limit: v.optional(v.number()) },
  handler: async (ctx, args) => {
    await requireUser(ctx, DECIDERS);
    if (!(await visibleBatch(ctx, args.batch_id))) return { entries: [], next_before_seq: null };
    const limit = Math.max(1, Math.min(200, Math.floor(args.limit ?? 50)));
    const before = args.before_seq ?? Number.MAX_SAFE_INTEGER;
    const rows = await ctx.db.query("batch_review_entries").withIndex("by_batch_seq", (q) => q.eq("batch_id", args.batch_id).lt("seq", before)).order("desc").take(limit + 1);
    const page = rows.slice(0, limit);
    return { entries: page.map(publicEntry), next_before_seq: rows.length > limit ? page[page.length - 1].seq : null };
  },
});

async function chainOf(ctx: QueryCtx | MutationCtx, batch: Doc<"batch_review_batches">) {
  const rows = await ctx.db.query("batch_review_entries").withIndex("by_batch_seq", (q) => q.eq("batch_id", batch.batch_id)).collect();
  return verifyEntries(rows as unknown as ChainEntry[], batch.head_hash, batch.batch_id);
}

export const verifyChain = query({
  args: { batch_id: v.string() },
  handler: async (ctx, args) => {
    await requireUser(ctx, DECIDERS);
    const batch = await visibleBatch(ctx, args.batch_id);
    if (!batch) throw new Error("This batch is not on the preview.");
    return await chainOf(ctx, batch);
  },
});

// the draw's population: the cards marked eligible and not decided one by
// one (a yes or a no stands on them; the local screen's sign-off plan counts
// such a card as settled, not eligible); after a preview sign-off, the cards
// it signed; with neither, the cards that would be settled once the licence
// is accepted, on the same rule. a card parked with Later stays in it, as the
// local plan does not read the preview's events
async function populationOf(ctx: QueryCtx | MutationCtx, batch: Doc<"batch_review_batches">): Promise<{ kind: "eligible" | "signed" | "would_be"; refs: string[] }> {
  if (batch.signoff) {
    const entry = await ctx.db.query("batch_review_entries").withIndex("by_entry_hash", (q) => q.eq("entry_hash", batch.signoff!.entry_hash)).unique();
    const signed = (entry?.payload?.candidates_signed ?? []) as string[];
    if (signed.length) return { kind: "signed", refs: signed };
  }
  const eligible = await ctx.db.query("batch_review_cards").withIndex("by_batch_sample", (q) => q.eq("batch_id", batch.batch_id).eq("sample", "eligible")).collect();
  const open = eligible.filter((c) => !decidedOneByOne(c.decided));
  if (open.length) return { kind: "eligible", refs: open.map((c) => c.candidate_ref) };
  const would = await ctx.db.query("batch_review_cards").withIndex("by_batch_sample", (q) => q.eq("batch_id", batch.batch_id).eq("sample", "would_be")).collect();
  return { kind: "would_be", refs: would.filter((c) => !decidedOneByOne(c.decided)).map((c) => c.candidate_ref) };
}

async function recordedDraws(ctx: QueryCtx | MutationCtx, batch: Doc<"batch_review_batches">): Promise<Doc<"batch_review_entries">[]> {
  const rows = await ctx.db.query("batch_review_entries").withIndex("by_batch_card", (q) => q.eq("batch_id", batch.batch_id).eq("candidate_ref", null)).collect();
  return rows.filter((e) => e.kind === "sample_draw");
}

async function drawOf(ctx: QueryCtx | MutationCtx, batch: Doc<"batch_review_batches">, draw?: number, size: number = SAMPLE_SIZE) {
  if (!Number.isInteger(size) || size < 1 || size > 200) throw new Error("A sample is 1 to 200 cards.");
  const recorded = await recordedDraws(ctx, batch);
  const next = batch.prior_draws + recorded.length + 1;
  const number = draw ?? next;
  if (!Number.isInteger(number) || number < 1 || number > next) throw new Error(`Draw ${number} is not recorded; the next draw is ${next}.`);
  const population = await populationOf(ctx, batch);
  const seed = sampleSeed(batch.batch_id, number);
  return {
    draw: number,
    seed: seed.toString(),
    population_kind: population.kind,
    population_size: population.refs.length,
    n: size,
    refs: drawRefs(population.refs, size, seed),
    recorded: recorded.some((e) => e.payload?.draw === number) || number <= batch.prior_draws,
  };
}

export const sampleDraw = query({
  args: { batch_id: v.string(), draw: v.optional(v.number()), n: v.optional(v.number()) },
  handler: async (ctx, args) => {
    await requireUser(ctx, DECIDERS);
    const batch = await visibleBatch(ctx, args.batch_id);
    if (!batch) throw new Error("This batch is not on the preview.");
    return await drawOf(ctx, batch, args.draw, args.n);
  },
});

// mutations -----------------------------------------------------------------

const decideArgs = {
  expectedUserKey: v.string(),
  batch_id: v.string(),
  candidate_ref: v.string(),
  card_hash: v.string(),
  preview_card_digest: v.string(),
  disposition: dispositionValidator,
  note: v.string(),
  checks_ticked: v.array(v.string()),
  name_edit: v.optional(v.union(v.string(), v.null())),
  location_edit: v.optional(v.union(pointValidator, v.null())),
  replaces: v.optional(v.union(v.string(), v.null())),
  client_key: v.string(),
};

export const decide = mutation({
  args: decideArgs,
  handler: async (ctx, args) => {
    const { actor } = await requireDecider(ctx, args.expectedUserKey);
    const batch = await batchForWrite(ctx, args.batch_id);
    const requestHash = requestHashOf("decide", args, actor);
    const again = await repeated(ctx, batch.batch_id, args.client_key, requestHash);
    if (again) return again;
    const card = await cardForWrite(ctx, batch, args.candidate_ref, args.card_hash, args.preview_card_digest);
    const disposition = args.disposition as Disposition;
    assertNote(args.note);
    assertNoLocationText(batch, args.note);
    if (evidenceNeeded(disposition, card.needs_evidence_on_yes) && !hasEvidence(args.note)) {
      throw new Error(disposition === "agreed" ? "This card is held or flagged: give the evidence for yes (8 characters or more)." : "Give the evidence for this answer (8 characters or more).");
    }
    const howIds = new Set(card.card.guides.how.map((h) => h.id));
    const ticked = [...new Set(args.checks_ticked)];
    for (const id of ticked) if (!howIds.has(id)) throw new Error(`"${id}" is not one of this card's checks.`);
    // a name or location correction says what the place is, so it goes with a yes
    if (disposition !== "agreed" && ((args.name_edit?.trim() || null) !== null || (args.location_edit ?? null) !== null)) {
      throw new Error("A name or location correction goes with a yes. Answer yes with the correction, or clear it to answer no or can't tell.");
    }
    const nameEdit = args.name_edit?.trim() || null;
    if (nameEdit !== null) {
      if (nameEdit.length > 300) throw new Error("The name is longer than 300 characters.");
      assertNoLocationText(batch, nameEdit);
    }
    const locationEdit = args.location_edit ?? null;
    if (locationEdit !== null) {
      if (batch.policy.coordinates_withheld || card.policy.coordinates_withheld || card.card.kind === "name_only") throw new Error("Cards from this source carry no location, so none can be corrected here.");
      if (!(Math.abs(locationEdit.lat) <= 90 && Math.abs(locationEdit.lon) <= 180)) throw new Error("That location is not on the map.");
      if (!hasEvidence(args.note)) throw new Error("A location correction needs evidence (8 characters or more): say how you know where the place is.");
    }
    const replaces = args.replaces ?? null;
    if (card.standing_hash !== null && replaces !== card.standing_hash) {
      throw new Error(replaces === null ? "This card already has a decision. Open its history to correct it." : "This card's decision changed since it was shown. Reload the card.");
    }
    if (card.standing_hash === null && replaces !== null) throw new Error("This card has no decision to correct.");
    const releaseAllowed = batch.policy.release_allowed && card.policy.release_allowed && batch.licence.status !== LICENCE_NEEDS_REVIEW && card.policy.licence_status !== LICENCE_NEEDS_REVIEW;
    const payload = {
      card_hash: card.card_hash,
      preview_card_digest: card.preview_card_digest,
      disposition,
      note: args.note,
      checks_ticked: ticked,
      name_edit: nameEdit,
      location_edit: locationEdit,
      replaces,
      review_state: reviewStateOf(disposition),
      release_on_return: disposition === "agreed" && card.release_on_yes && hasEvidence(args.note) && releaseAllowed,
      licence_status: batch.licence.status,
      surface: { name: "preview" },
    };
    const written = await append(ctx, batch, { candidate_ref: card.candidate_ref, kind: "disposition", payload, actor, client_key: args.client_key, request_hash: requestHash });
    if (replaces !== null) {
      await append(ctx, batch, { candidate_ref: card.candidate_ref, kind: "correction", payload: { supersedes: replaces, by: written.entry_hash }, actor, client_key: null, request_hash: null });
    }
    const counts = { ...batch.counts };
    if (card.decided === null) counts.decided += 1;
    const sets = await signoffSets(ctx, batch);
    const signed = sets.signed.has(card.candidate_ref);
    const overturned = sets.overturned.has(card.candidate_ref);
    // a decision ends a park with Later: the card leaves the parked count,
    // and its group is the one the decision gives it
    const before = listGroup(card.group, card.decided, signed, card.later, overturned);
    const after = listGroup(card.group, disposition, signed, false, overturned);
    if (before !== after) {
      counts[before] -= 1;
      counts[after] += 1;
    }
    if (card.later) counts.later = Math.max(0, counts.later - 1);
    await ctx.db.patch(card._id, { decided: disposition, standing_hash: written.entry_hash, later: false });
    await ctx.db.patch(batch._id, { counts });
    return { entry_hash: written.entry_hash, seq: written.seq, duplicate: false };
  },
});

export const later = mutation({
  args: {
    expectedUserKey: v.string(),
    batch_id: v.string(),
    candidate_ref: v.string(),
    card_hash: v.string(),
    preview_card_digest: v.string(),
    note: v.optional(v.string()),
    undo: v.optional(v.boolean()),
    client_key: v.string(),
  },
  handler: async (ctx, args) => {
    const { actor } = await requireDecider(ctx, args.expectedUserKey);
    const batch = await batchForWrite(ctx, args.batch_id);
    const requestHash = requestHashOf("later", args, actor);
    const again = await repeated(ctx, batch.batch_id, args.client_key, requestHash);
    if (again) return again;
    const card = await cardForWrite(ctx, batch, args.candidate_ref, args.card_hash, args.preview_card_digest);
    const note = args.note ?? "";
    assertNote(note);
    assertNoLocationText(batch, note);
    const undo = args.undo === true;
    if (undo && !card.later) throw new Error("This card is not parked for later.");
    if (!undo && card.later) throw new Error("This card is already parked for later.");
    const written = await append(ctx, batch, { candidate_ref: card.candidate_ref, kind: undo ? "later_undone" : "later", payload: { card_hash: card.card_hash, preview_card_digest: card.preview_card_digest, note }, actor, client_key: args.client_key, request_hash: requestHash });
    await ctx.db.patch(card._id, { later: !undo });
    // a parked Ready card moves to Needs you until the park is undone
    const counts = { ...batch.counts, later: batch.counts.later + (undo ? -1 : 1) };
    const sets = await signoffSets(ctx, batch);
    const signed = sets.signed.has(card.candidate_ref);
    const overturned = sets.overturned.has(card.candidate_ref);
    const before = listGroup(card.group, card.decided, signed, card.later, overturned);
    const after = listGroup(card.group, card.decided, signed, !undo, overturned);
    if (before !== after) {
      counts[before] -= 1;
      counts[after] += 1;
    }
    await ctx.db.patch(batch._id, { counts });
    return { entry_hash: written.entry_hash, seq: written.seq, duplicate: false };
  },
});

export const holdBatch = mutation({
  args: { expectedUserKey: v.string(), batch_id: v.string(), reason: v.string(), undo: v.optional(v.boolean()), client_key: v.string() },
  handler: async (ctx, args) => {
    const { actor } = await requireDecider(ctx, args.expectedUserKey);
    const batch = await batchForWrite(ctx, args.batch_id);
    const requestHash = requestHashOf("holdBatch", args, actor);
    const again = await repeated(ctx, batch.batch_id, args.client_key, requestHash);
    if (again) return again;
    const reason = args.reason.trim();
    assertNote(reason);
    assertNoLocationText(batch, reason);
    const undo = args.undo === true;
    if (undo && !batch.hold) throw new Error("This batch is not on hold.");
    if (!undo && batch.hold) throw new Error("This batch is already on hold.");
    if (!undo && reason.length < 3) throw new Error("Say why the batch is on hold.");
    const written = await append(ctx, batch, { candidate_ref: null, kind: undo ? "hold_undone" : "hold", payload: { reason }, actor, client_key: args.client_key, request_hash: requestHash });
    await ctx.db.patch(batch._id, { hold: undo ? null : { reason, entry_hash: written.entry_hash, at: written.at, actor } });
    return { entry_hash: written.entry_hash, seq: written.seq, duplicate: false };
  },
});

export const signOff = mutation({
  args: {
    expectedUserKey: v.string(),
    batch_id: v.string(),
    draw: v.number(),
    n: v.optional(v.number()),
    sample_results: v.array(v.object({ candidate_ref: v.string(), wrong: v.boolean(), note: v.optional(v.string()) })),
    client_key: v.string(),
  },
  handler: async (ctx, args) => {
    const { actor } = await requireDecider(ctx, args.expectedUserKey);
    const batch = await batchForWrite(ctx, args.batch_id);
    const requestHash = requestHashOf("signOff", args, actor);
    const again = await repeated(ctx, batch.batch_id, args.client_key, requestHash);
    if (again) return again;
    const drawn = await drawOf(ctx, batch, args.draw, args.n);
    const given = args.sample_results.map((r) => r.candidate_ref).sort();
    if (given.length !== drawn.refs.length || given.some((ref, i) => ref !== [...drawn.refs].sort()[i])) {
      throw new Error("The results do not cover exactly the cards of this draw. Reload the sample.");
    }
    for (const r of args.sample_results) {
      assertNote(r.note ?? "");
      assertNoLocationText(batch, r.note ?? "");
    }
    const wrong = args.sample_results.filter((r) => r.wrong).length;
    const refusal = signOffRefusal({ licenceStatus: batch.licence.status, groupSignoffAllowed: batch.policy.group_signoff_allowed, hold: batch.hold, wrong, sampleSize: drawn.refs.length, populationKind: drawn.population_kind, alreadySigned: batch.signoff !== null });
    if (refusal) throw new Error(refusal);
    if (!drawn.recorded) {
      await append(ctx, batch, { candidate_ref: null, kind: "sample_draw", payload: { draw: drawn.draw, n: drawn.n, seed: drawn.seed, population_kind: drawn.population_kind, population_size: drawn.population_size, refs: drawn.refs }, actor, client_key: null, request_hash: null });
    }
    // a card marked wrong in the sample is not signed: it goes back to one-by-one
    // review, as the local rule holds it (signed = population less overturned)
    const population = await populationOf(ctx, batch);
    const overturned = new Set(args.sample_results.filter((r) => r.wrong).map((r) => r.candidate_ref));
    const candidatesSigned = population.refs.filter((ref) => !overturned.has(ref)).sort();
    const written = await append(ctx, batch, {
      candidate_ref: null,
      kind: "batch_signoff",
      payload: { draw: drawn.draw, sample_results: args.sample_results.map((r) => ({ candidate_ref: r.candidate_ref, wrong: r.wrong, note: r.note ?? "" })), wrong, candidates_signed: candidatesSigned, signoff_key: signoffKey(batch.batch_id, drawn.draw, candidatesSigned) },
      actor,
      client_key: args.client_key,
      request_hash: requestHash,
    });
    // the cards signed together leave Ready, as on the local screen; the
    // cards marked wrong, not signed, move to Needs you
    const counts = { ...batch.counts };
    const move = (before: ListGroup, after: ListGroup) => {
      if (before !== after) {
        counts[before] -= 1;
        counts[after] += 1;
      }
    };
    for (const ref of candidatesSigned) {
      const row = await cardRow(ctx, batch.batch_id, ref);
      if (row) move(listGroup(row.group, row.decided, false, row.later), listGroup(row.group, row.decided, true, row.later));
    }
    for (const ref of overturned) {
      const row = await cardRow(ctx, batch.batch_id, ref);
      if (row && !candidatesSigned.includes(ref)) move(listGroup(row.group, row.decided, false, row.later), listGroup(row.group, row.decided, false, row.later, true));
    }
    await ctx.db.patch(batch._id, { signoff: { entry_hash: written.entry_hash, at: written.at, draw: drawn.draw }, counts });
    // the panel regroups its open session from these: the cards signed, and
    // those the sample marked wrong, which now need a reviewer one by one
    return { entry_hash: written.entry_hash, seq: written.seq, duplicate: false, signed_count: candidatesSigned.length, wrong_refs: [...overturned].filter((ref) => !candidatesSigned.includes(ref)).sort() };
  },
});

// internal: the import and the export ----------------------------------------

const importCard = v.object({
  candidate_ref: v.string(),
  seq: v.number(),
  card_hash: v.string(),
  preview_card_digest: v.string(),
  card: cardValidator,
  group: groupValidator,
  flags: v.array(v.string()),
  holds: v.array(v.string()),
  needs_evidence_on_yes: v.boolean(),
  release_on_yes: v.boolean(),
  sample: sampleValidator,
  policy: cardPolicyValidator,
});

const importMeta = v.object({
  batch_id: v.string(),
  source_id: v.string(),
  label: v.string(),
  manifest_hash: v.string(),
  screen_code: screenCodeValidator,
  card_count: v.number(),
  licence: licenceValidator,
  review_location: reviewLocationValidator,
  prior_draws: v.number(),
  import_digest: v.string(),
  policy: policyValidator,
});

const loopbackDeployment = (): boolean => LOOPBACK_URL.test(process.env.CONVEX_CLOUD_URL ?? "");

// the deploy-time allow-list: a batch not on it is refused, and an unset
// list refuses every batch
function assertAllowed(batchId: string): void {
  if (!allowListed(batchId, process.env[ALLOW_VARIABLE], loopbackDeployment())) {
    throw new Error(`${batchId} is not on this deployment's batch allow-list, so it is refused.`);
  }
}

// a licence that needs review overrides the flags: such a batch is never
// signed off together and nothing of it is released, whatever they say
const samePolicy = (a: Policy | CardPolicy, b: Policy | CardPolicy): boolean => a.coordinates_withheld === b.coordinates_withheld && a.group_signoff_allowed === b.group_signoff_allowed && a.release_allowed === b.release_allowed && a.licence_status === b.licence_status;

export const importBatch = internalMutation({
  args: { batch: importMeta, cards: v.array(importCard), final: v.boolean() },
  handler: async (ctx, args) => {
    assertPreviewDeployment();
    const meta = args.batch;
    assertAllowed(meta.batch_id);
    if (args.cards.length > IMPORT_PAGE) throw new Error(`At most ${IMPORT_PAGE} cards a call.`);
    if (meta.policy.licence_status !== meta.licence.status) throw new Error("The batch's policy and its licence name different licence statuses.");
    let batch = await batchRow(ctx, meta.batch_id);
    if (batch) {
      const same = batch.source_id === meta.source_id && batch.manifest_hash === meta.manifest_hash && batch.card_count === meta.card_count
        && batch.import_digest === meta.import_digest && batch.screen_code.commit === meta.screen_code.commit
        && batch.review_location === meta.review_location && batch.licence.status === meta.licence.status && batch.licence.line === meta.licence.line
        && samePolicy(batch.policy, meta.policy);
      if (!same) throw new Error(`${meta.batch_id} is already on the preview with different contents; it is not replaced.`);
    } else {
      const id = await ctx.db.insert("batch_review_batches", {
        ...meta,
        hold: null,
        signoff: null,
        imported_at: null,
        head_hash: null,
        entry_count: 0,
        counts: { needs_you: 0, ready: 0, other: 0, decided: 0, later: 0 },
      });
      batch = (await ctx.db.get(id))!;
    }
    let inserted = 0;
    let unchanged = 0;
    const counts = { ...batch.counts };
    for (const c of args.cards) {
      const withheld = meta.policy.coordinates_withheld || c.policy.coordinates_withheld;
      if (meta.policy.coordinates_withheld && !c.policy.coordinates_withheld) throw new Error(`${c.candidate_ref}: the batch withholds coordinates, so every card must.`);
      if (withheld) {
        const refusal = nameOnlyRefusal(c.card as Record<string, unknown>);
        if (refusal) throw new Error(`${c.candidate_ref}: ${refusal}`);
      } else if (c.card.kind !== "standard") {
        throw new Error(`${c.candidate_ref}: only a card whose coordinates are withheld is name-only.`);
      }
      if (c.release_on_yes && !(meta.policy.release_allowed && c.policy.release_allowed)) throw new Error(`${c.candidate_ref}: a release where the policy allows none.`);
      if (objectHash(c.card) !== c.preview_card_digest) throw new Error(`${c.candidate_ref}: the card digest does not match the card.`);
      if (!Number.isInteger(c.seq) || c.seq < 1 || c.seq > meta.card_count) throw new Error(`${c.candidate_ref}: seq out of range.`);
      const existing = await cardRow(ctx, meta.batch_id, c.candidate_ref);
      if (existing) {
        if (existing.card_hash !== c.card_hash || existing.preview_card_digest !== c.preview_card_digest || existing.seq !== c.seq || !samePolicy(existing.policy, c.policy)) {
          throw new Error(`${c.candidate_ref} is already on the preview with a different card; it is not replaced.`);
        }
        unchanged += 1;
        continue;
      }
      await ctx.db.insert("batch_review_cards", { ...c, batch_id: meta.batch_id, decided: null, standing_hash: null, later: false });
      counts[c.group] += 1;
      inserted += 1;
    }
    if (inserted) await ctx.db.patch(batch._id, { counts });
    let complete = batch.imported_at !== null;
    if (args.final && !complete) {
      const rows = await ctx.db.query("batch_review_cards").withIndex("by_batch_seq", (q) => q.eq("batch_id", meta.batch_id)).collect();
      if (rows.length !== meta.card_count) throw new Error(`${meta.batch_id}: ${rows.length} cards arrived of ${meta.card_count}.`);
      if (rows.some((r, i) => r.seq !== i + 1)) throw new Error(`${meta.batch_id}: the cards' order has a gap.`);
      if (objectHash(rows.map((r) => r.preview_card_digest)) !== meta.import_digest) throw new Error(`${meta.batch_id}: the import digest does not match the cards.`);
      await ctx.db.patch(batch._id, { imported_at: Date.now() });
      complete = true;
    }
    return { inserted, unchanged, complete };
  },
});

// moves a batch imported for the local screen to the preview, so a reviewer
// can decide it there. refused unless the batch is imported in full, on the
// allow-list, the caller names its stored import digest, it has no entry,
// sign-off or hold, and it is still local (switchRefusal). only
// review_location changes; the reverse is not offered
export const switchToPreview = internalMutation({
  args: { batch_id: v.string(), expected_import_digest: v.string() },
  handler: async (ctx, args) => {
    assertPreviewDeployment();
    const batch = await batchRow(ctx, args.batch_id);
    if (!batch) throw new Error(`${args.batch_id} is not on the preview.`);
    assertAllowed(batch.batch_id);
    const entry = await ctx.db.query("batch_review_entries").withIndex("by_batch_seq", (q) => q.eq("batch_id", batch.batch_id)).first();
    const refusal = switchRefusal({
      batchId: batch.batch_id,
      imported: batch.imported_at !== null,
      reviewLocation: batch.review_location,
      importDigest: batch.import_digest,
      expectedImportDigest: args.expected_import_digest,
      entries: Math.max(batch.entry_count, batch.head_hash === null && !entry ? 0 : 1),
      signedOff: batch.signoff !== null,
      onHold: batch.hold !== null,
    });
    if (refusal) throw new Error(refusal);
    const state = (b: Doc<"batch_review_batches">) => ({ review_location: b.review_location, import_digest: b.import_digest, entry_count: b.entry_count, head_hash: b.head_hash, signoff: b.signoff, hold: b.hold });
    const before = state(batch);
    await ctx.db.patch(batch._id, { review_location: "preview" });
    return { batch_id: batch.batch_id, before, after: state((await ctx.db.get(batch._id))!) };
  },
});

export const exportEntries = internalQuery({
  args: { batch_id: v.string(), after_hash: v.optional(v.union(v.string(), v.null())), limit: v.optional(v.number()) },
  handler: async (ctx, args) => {
    assertPreviewDeployment();
    const batch = await batchRow(ctx, args.batch_id);
    if (!batch) throw new Error("This batch is not on the preview.");
    const limit = Math.max(1, Math.min(500, Math.floor(args.limit ?? 500)));
    let after = 0;
    if (args.after_hash) {
      const from = await ctx.db.query("batch_review_entries").withIndex("by_entry_hash", (q) => q.eq("entry_hash", args.after_hash!)).unique();
      if (!from || from.batch_id !== batch.batch_id) throw new Error("That hash is not in this batch's chain.");
      after = from.seq;
    }
    const rows = await ctx.db.query("batch_review_entries").withIndex("by_batch_seq", (q) => q.eq("batch_id", batch.batch_id).gt("seq", after)).take(limit);
    const { _id, _creationTime, ...stored } = batch;
    return { batch: stored, entries: rows.map(publicEntry), head_hash: batch.head_hash, chain: await chainOf(ctx, batch) };
  },
});
