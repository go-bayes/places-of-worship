// the batch review's chain and rules (docs/development/batch-review.md):
// entry hashes, chain verification, the evidence rule, the guard for a
// source whose coordinates are withheld, the deploy-time allow-list and
// option two's sign-off rule. pure functions and validators, so node tests
// load them directly
import { v } from "convex/values";
import { objectHash } from "./canonicalJson";

export const ENTRY_SCHEMA = "batch-review-entry/1";
// the deployment setting naming the batches the backend accepts (batch ids,
// separated by commas or new lines; a batch id may hold a space); unset, it
// accepts none
export const ALLOW_VARIABLE = "POW_BATCH_REVIEW_ALLOW";
export const LICENCE_NEEDS_REVIEW = "needs_review";
export const EVIDENCE_MIN = 8;
export const MAX_NOTE = 2000;
// the project's rule for a sample of 20 or more: three or more wrong and the
// batch is not signed off together (wrongAllowed gives the smaller samples)
export const WRONG_LIMIT = 3;

export const DISPOSITIONS = ["agreed", "disagreed", "not_considered"] as const;
export type Disposition = (typeof DISPOSITIONS)[number];
export const KINDS = ["disposition", "correction", "later", "later_undone", "hold", "hold_undone", "batch_signoff", "sample_draw"] as const;
export type EntryKind = (typeof KINDS)[number];

export const dispositionValidator = v.union(v.literal("agreed"), v.literal("disagreed"), v.literal("not_considered"));
export const kindValidator = v.union(...KINDS.map((k) => v.literal(k))) as any;
export const groupValidator = v.union(v.literal("needs_you"), v.literal("ready"), v.literal("other"));
export const sampleValidator = v.union(v.literal("eligible"), v.literal("would_be"), v.null());
export const reviewLocationValidator = v.union(v.literal("local"), v.literal("preview"));
export const screenCodeValidator = v.object({ commit: v.string(), dirty: v.literal(false) });
export const licenceValidator = v.object({ status: v.string(), line: v.string() });
export const pointValidator = v.object({ lat: v.number(), lon: v.number() });
export const actorValidator = v.object({ user_key: v.string(), initials: v.string(), role: v.string() });
// a guide's short labels are optional: why_short holds the short form of
// the why line at the same place (empty where none), and a check its own
const guidesValidator = v.object({
  status: v.literal("draft"),
  why: v.array(v.string()),
  why_short: v.optional(v.array(v.string())),
  how: v.array(v.object({ id: v.string(), text: v.string(), short: v.optional(v.string()) })),
  dont: v.array(v.string()),
});
const detailValidator = v.object({ label: v.string(), value: v.string() });
const linkValidator = v.object({ label: v.string(), url: v.string() });
// the private import's policy for a batch and for each card: no source id
// decides anything on the preview
export const policyValidator = v.object({
  coordinates_withheld: v.boolean(),
  group_signoff_allowed: v.boolean(),
  release_allowed: v.boolean(),
  licence_status: v.string(),
});
export type Policy = { coordinates_withheld: boolean; group_signoff_allowed: boolean; release_allowed: boolean; licence_status: string };
// a card's policy: the two flags that can differ card by card; the batch's
// group sign-off and licence status may be repeated on it
export const cardPolicyValidator = v.object({
  coordinates_withheld: v.boolean(),
  release_allowed: v.boolean(),
  group_signoff_allowed: v.optional(v.boolean()),
  licence_status: v.optional(v.string()),
});
export type CardPolicy = { coordinates_withheld: boolean; release_allowed: boolean; group_signoff_allowed?: boolean; licence_status?: string };

// the allow-list: exact batch ids; a pattern ending in "*" (a prefix, or "*"
// alone) is honoured only on a loopback backend, so the kit can import its
// synthetic batches and the preview takes named batches only
export function allowListed(batchId: string, setting: string | undefined, loopback: boolean): boolean {
  const entries = (setting ?? "").split(/[,\n]+/).map((s) => s.trim()).filter(Boolean);
  return entries.some((e) => (e.endsWith("*") ? loopback && batchId.startsWith(e.slice(0, -1)) : e === batchId));
}

// a card as shown. the name-only card (a source whose coordinates are withheld) has no
// coordinate field at all, and no tiles
export const standardCardValidator = v.object({
  kind: v.literal("standard"),
  name: v.string(),
  municipality: v.optional(v.string()),
  location: v.optional(pointValidator),
  tiles: v.union(v.literal("allowed"), v.literal("barred")),
  guides: guidesValidator,
  details: v.array(detailValidator),
  links: v.array(linkValidator),
});
export const nameOnlyCardValidator = v.object({
  kind: v.literal("name_only"),
  name: v.string(),
  municipality: v.optional(v.string()),
  guides: guidesValidator,
  details: v.array(detailValidator),
  links: v.array(linkValidator),
});
export const cardValidator = v.union(standardCardValidator, nameOnlyCardValidator);

export interface ChainEntry {
  batch_id: string;
  seq: number;
  candidate_ref: string | null;
  kind: string;
  payload: unknown;
  parent_hash: string | null;
  actor: { user_key: string; initials: string; role: string };
  at: number;
  client_key: string | null;
  entry_hash?: string;
}

export function entryHash(e: ChainEntry): string {
  return objectHash({
    schema: ENTRY_SCHEMA,
    batch_id: e.batch_id,
    seq: e.seq,
    candidate_ref: e.candidate_ref,
    kind: e.kind,
    payload: e.payload,
    parent_hash: e.parent_hash,
    actor: e.actor,
    at: e.at,
    client_key: e.client_key,
  });
}

export type ChainResult =
  | { ok: true; count: number; head_hash: string | null }
  | { ok: false; count: number; first_break: { seq: number; reason: string } };

// entries in seq order: seq gapless from 1, each parent the previous hash,
// each hash recomputed, and the batch's head the last hash
export function verifyEntries(entries: readonly ChainEntry[], head: string | null, batchId: string): ChainResult {
  let parent: string | null = null;
  for (let i = 0; i < entries.length; i += 1) {
    const e = entries[i];
    const seq = i + 1;
    if (e.batch_id !== batchId) return { ok: false, count: entries.length, first_break: { seq, reason: "entry of another batch" } };
    if (e.seq !== seq) return { ok: false, count: entries.length, first_break: { seq, reason: `seq ${e.seq} where ${seq} was expected` } };
    if (e.parent_hash !== parent) return { ok: false, count: entries.length, first_break: { seq, reason: "parent hash is not the previous entry's hash" } };
    if (entryHash(e) !== e.entry_hash) return { ok: false, count: entries.length, first_break: { seq, reason: "entry hash does not match its content" } };
    parent = e.entry_hash ?? null;
  }
  if (parent !== head) return { ok: false, count: entries.length, first_break: { seq: entries.length, reason: "the batch's head is not the last entry's hash" } };
  return { ok: true, count: entries.length, head_hash: parent };
}

// a coordinate pair, a degree sign or a map link: refused in any text of a
// card whose coordinates are withheld and in evidence typed on one
const COORDINATE = /-?\d{1,3}\.\d{3,}\s*[,;/\s]\s*-?\d{1,3}\.\d{3,}|\d{1,3}\s*°|-?\d{1,2}\.\d{4,}/;
const MAP_LINK = /google\.[a-z.]+\/maps|maps\.google|goo\.gl\/maps|maps\.app\.goo\.gl|openstreetmap\.org|\bosm\.org|bing\.com\/maps|maps\.apple\.com|waze\.com|mapillary|street\s*view|streetview|\bgeo:|[?&](ll|q|mlat|mlon|query|center|cbll|viewpoint)=-?\d/i;

export function locationLeak(text: string): string | null {
  if (COORDINATE.test(text)) return "a coordinate";
  if (MAP_LINK.test(text)) return "a map link";
  return null;
}

// every string inside a value, with its path
export function stringsOf(value: unknown, path = "card"): Array<[string, string]> {
  if (typeof value === "string") return [[path, value]];
  if (Array.isArray(value)) return value.flatMap((item, i) => stringsOf(item, `${path}[${i}]`));
  if (value && typeof value === "object") return Object.entries(value).flatMap(([k, item]) => stringsOf(item, `${path}.${k}`));
  return [];
}

// the reason a card whose coordinates are withheld is refused at import, or null
export function nameOnlyRefusal(card: Record<string, unknown>): string | null {
  if (card.kind !== "name_only") return "A card whose coordinates are withheld must be name-only: name and municipality, no location and no map.";
  for (const key of ["location", "tiles", "point", "lat", "lon"]) if (key in card) return `A card whose coordinates are withheld carries ${key}.`;
  for (const [path, text] of stringsOf(card)) {
    const leak = locationLeak(text);
    if (leak) return `A card whose coordinates are withheld carries ${leak} in ${path}.`;
  }
  return null;
}

// evidence is needed for every no and can't tell, and for a yes on a held or
// flagged card (or one with no fresh judgment)
export function evidenceNeeded(disposition: Disposition, needsEvidenceOnYes: boolean): boolean {
  return disposition !== "agreed" || needsEvidenceOnYes;
}

export function hasEvidence(note: string): boolean {
  return note.trim().length >= EVIDENCE_MIN;
}

// the project's rule for small samples: with a sample of n cards, the number
// wrong allowed is 2 when n is 20 or more and floor(n / 10) below that (3
// cards allow none, 10 allow 1)
export function wrongAllowed(n: number): number {
  return n >= 20 ? 2 : Math.floor(Math.max(0, n) / 10);
}
export function wrongRefusal(wrong: number, n: number): string {
  const allowed = wrongAllowed(n);
  return `${wrong} of the ${n} sampled cards ${wrong === 1 ? "is" : "are"} wrong; a sample of ${n} allows ${allowed === 0 ? "none" : `at most ${allowed}`} wrong, so the batch is not signed off together. Decide its cards one by one.`;
}

// the reason a group sign-off is refused, or null (option two)
export function signOffRefusal(args: {
  licenceStatus: string;
  groupSignoffAllowed: boolean;
  hold: { reason: string } | null;
  wrong: number;
  sampleSize: number;
  populationKind: string;
  alreadySigned: boolean;
}): string | null {
  if (!args.groupSignoffAllowed || args.licenceStatus === LICENCE_NEEDS_REVIEW) return "This batch's licence still needs review, so its cards are decided one by one and never signed off together.";
  if (args.hold) return `This batch is on hold (${args.hold.reason}). Undo the hold before signing it off.`;
  if (args.alreadySigned) return "This batch's settled cards are already signed off together.";
  if (args.populationKind !== "eligible") return "No cards in this batch can be signed off together yet.";
  const allowed = wrongAllowed(args.sampleSize);
  if (args.wrong > allowed) return wrongRefusal(args.wrong, args.sampleSize);
  return null;
}

// switching a batch from the local screen to the preview
// (batchReview:switchToPreview): only a batch imported in full whose stored
// import digest the caller names, with no entry, sign-off or hold, and still
// local. null when the switch may go ahead
export function switchRefusal(args: {
  batchId: string;
  imported: boolean;
  reviewLocation: string;
  importDigest: string;
  expectedImportDigest: string;
  entries: number;
  signedOff: boolean;
  onHold: boolean;
}): string | null {
  if (!args.imported) return `${args.batchId}: the import is not complete.`;
  if (args.importDigest !== args.expectedImportDigest) return `${args.batchId}: the import digest does not match the stored one.`;
  if (args.entries > 0) return `${args.batchId} has entries, so it is not switched.`;
  if (args.signedOff) return `${args.batchId} is signed off, so it is not switched.`;
  if (args.onHold) return `${args.batchId} is on hold, so it is not switched.`;
  if (args.reviewLocation !== "local") return `${args.batchId} is already reviewed on the ${args.reviewLocation}.`;
  return null;
}

// a card decided one by one: a yes or a no stands on it. such a card leaves
// the sign-off population, as on the local screen (a can't tell does not)
export function decidedOneByOne(decided: Disposition | null): boolean {
  return decided === "agreed" || decided === "disagreed";
}

// the sign-off's stable key: the same batch, draw and signed cards give the
// same key however often the sign-off is sent or returned
export const SIGNOFF_SCHEMA = "batch-review-signoff/1";
export function signoffKey(batchId: string, draw: number, candidatesSigned: readonly string[]): string {
  return objectHash({ schema: SIGNOFF_SCHEMA, batch_id: batchId, draw, candidates_signed: [...candidatesSigned].sort() });
}

// review_state as the local screen writes it
export function reviewStateOf(disposition: Disposition): "confirmed" | "unconfirmed" {
  return disposition === "not_considered" ? "unconfirmed" : "confirmed";
}
