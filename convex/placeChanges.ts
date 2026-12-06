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
import { hasFailure, laneOf, runChecks, type ChecklistEntry, type ProposalEntry } from "./lib/placeChangeChecks";
import { canonicalJson, sha256 } from "./lib/sha256";
import { composePlaceChangeBundle, type ReleasedChangeRow } from "./lib/placeChangeBundle";

const SIGNED_IN: readonly ProjectRole[] = ["ra", "reviewer", "pi", "curator", "admin"];
const PROPOSERS: readonly ProjectRole[] = ["ra", "reviewer", "pi"];
const DECIDERS: readonly ProjectRole[] = ["reviewer", "pi"];
const RELEASERS: readonly ProjectRole[] = ["pi"];
const MAX_TEXT = 2000;
const NEAR_M = 50;

const proposalEntry = v.object({ facet: v.string(), value: v.string(), reason: v.string(), evidence: v.optional(v.array(v.string())) });

function assertText(label: string, value: string, max = MAX_TEXT): void {
  if (value.length > max) throw new Error(`The ${label} is longer than ${max} characters.`);
}

// a contributor's pseudonymous label: never a name, initials or address
export function pseudonymOf(userId: Id<"users"> | string): string {
  return `contributor-${sha256(`place-change-pseudonym:${String(userId)}`).slice(0, 6)}`;
}

function metres(a: { lat: number; lon: number }, b: { lat: number; lon: number }): number {
  const r = 6371008.8;
  const dLat = ((b.lat - a.lat) * Math.PI) / 180;
  const dLon = ((b.lon - a.lon) * Math.PI) / 180;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos((a.lat * Math.PI) / 180) * Math.cos((b.lat * Math.PI) / 180) * Math.sin(dLon / 2) ** 2;
  return 2 * r * Math.asin(Math.sqrt(h));
}

// the place's version: the serial of its latest released change, or v0
export async function placeVersion(ctx: QueryCtx | MutationCtx, placeKey: string): Promise<string> {
  if (placeKey === "new") return "v0";
  const rows = await ctx.db.query("place_changes").withIndex("by_place_key", (q) => q.eq("place_key", placeKey)).collect();
  const released = rows.filter((r) => r.state === "released" && r.release).sort((a, b) => a.release!.at - b.release!.at);
  return released.length ? `v${released[released.length - 1].change_serial}` : "v0";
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

function summary(row: Doc<"place_changes">, viewer: Doc<"users">) {
  return {
    serial: row.change_serial,
    place_key: row.place_key,
    place_label: row.place_label ?? null,
    location: row.location ?? null,
    state: row.state,
    // a change with a failed check is in no lane until it is fixed
    lane: hasFailure(row.checklist as ChecklistEntry[]) ? null : row.lane,
    base_version: row.base_version,
    author: pseudonymOf(row.author_user_id),
    mine: row.author_user_id === viewer._id,
    basis: row.basis ?? null,
    proposal: row.proposal,
    checklist: row.checklist,
    decision: row.decision ? { outcome: row.decision.outcome, by: pseudonymOf(row.decision.by), at: row.decision.at, note: row.decision.note } : null,
    release: row.release ? { by: pseudonymOf(row.release.by), at: row.release.at, place_version: row.release.place_version } : null,
    created_at: row.created_at,
  };
}

// who is signed in, as the panel needs it: roles and a pseudonymous key
export const session = query({
  args: {},
  handler: async (ctx) => {
    const user = await requireUser(ctx, SIGNED_IN);
    return { user_key: pseudonymOf(user._id), roles: user.roles };
  },
});

export const propose = mutation({
  args: {
    clientSubmissionId: v.string(),
    placeKey: v.string(),
    placeLabel: v.optional(v.string()),
    countryCode: v.optional(v.string()),
    location: v.optional(v.object({ lat: v.number(), lon: v.number() })),
    baseVersion: v.string(),
    basis: v.optional(v.string()),
    proposal: v.array(proposalEntry),
  },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx, PROPOSERS);
    if (!/^[A-Za-z0-9_-]{8,80}$/.test(args.clientSubmissionId)) throw new Error("The submission identifier is malformed.");
    if (!/^(osm:[nwr][1-9][0-9]*|task:[A-Za-z0-9_.:-]{1,120}|new)$/.test(args.placeKey)) throw new Error("The place key is malformed.");
    if (args.proposal.length < 1 || args.proposal.length > 12) throw new Error("A change proposes between one and twelve values.");
    for (const p of args.proposal) {
      assertText("value", p.value, 300);
      assertText("reason", p.reason);
      for (const e of p.evidence ?? []) assertText("evidence link", e, 500);
    }
    assertText("basis", args.basis ?? "");
    assertText("place label", args.placeLabel ?? "", 300);
    // the same submission returns the first change
    const submissionKey = `${user._id}:${args.clientSubmissionId}`;
    const repeat = await ctx.db.query("place_changes").withIndex("by_submission_key", (q) => q.eq("submission_key", submissionKey)).unique();
    if (repeat) return { serial: repeat.change_serial, repeated: true };
    const proposal: ProposalEntry[] = args.proposal.map((p) => ({ facet: p.facet, value: p.value.trim(), reason: p.reason.trim(), ...(p.evidence?.length ? { evidence: p.evidence } : {}) }));
    const contentHash = sha256(canonicalJson({ author: String(user._id), place_key: args.placeKey, base_version: args.baseVersion, location: args.location ?? null, basis: (args.basis ?? "").trim(), proposal }));
    const sameContent = await ctx.db.query("place_changes").withIndex("by_content_hash", (q) => q.eq("content_hash", contentHash)).collect();
    const firstOpen = sameContent.find((r) => r.state === "open");
    if (firstOpen) return { serial: firstOpen.change_serial, repeated: true };
    const current = await placeVersion(ctx, args.placeKey);
    if (args.baseVersion !== current) throw new Error(`This place has changed since you opened it (now ${current}). Reload the place and draft again.`);
    // other open changes on the place, or within 50 m of a new one, flag c4
    const open = await ctx.db.query("place_changes").withIndex("by_state", (q) => q.eq("state", "open")).take(2000);
    const nearbyOpen = open.filter((r) => r.author_user_id !== user._id && (
      (args.placeKey !== "new" && r.place_key === args.placeKey)
      || (args.location !== undefined && r.location !== undefined && metres(args.location, r.location) <= NEAR_M)
    )).length;
    const now = Date.now();
    const authorKind = user.roles.includes("ra") && !canReview(user.roles) ? "ra" : user.roles.includes("service") ? "import" : "reviewer";
    const checklist: ChecklistEntry[] = runChecks({ authorKind, proposal, basis: args.basis, location: args.location ?? null, isNewPlace: args.placeKey === "new", nearbyOpen }, now);
    const last = await ctx.db.query("place_changes").withIndex("by_serial").order("desc").first();
    const serial = (last?.change_serial ?? 10000) + 1;
    await ctx.db.insert("place_changes", {
      change_serial: serial,
      content_hash: contentHash,
      submission_key: submissionKey,
      place_key: args.placeKey,
      ...(args.placeLabel ? { place_label: args.placeLabel } : {}),
      ...(args.countryCode ? { country_code: args.countryCode } : {}),
      ...(args.location ? { location: args.location } : {}),
      base_version: args.baseVersion,
      author_user_id: user._id,
      author_kind: authorKind,
      ...(args.basis ? { basis: args.basis.trim() } : {}),
      proposal,
      checklist,
      lane: laneOf(checklist),
      state: "open",
      created_at: now,
      updated_at: now,
    });
    await appendEvent(ctx, serial, "opened", user, authorKind, now);
    return { serial, repeated: false };
  },
});

// a reviewer accepts or declines an open change. acceptance needs every check
// clean of failures and the place still at the version the change pinned
export const decide = mutation({
  args: { serial: v.number(), outcome: v.union(v.literal("accepted"), v.literal("declined")), note: v.string() },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx, DECIDERS);
    assertText("note", args.note);
    const row = await changeOrThrow(ctx, args.serial);
    if (row.state !== "open") throw new Error(`Change ${args.serial} is ${row.state}, not open.`);
    if (row.author_user_id === user._id) throw new Error("A change is decided by someone other than its author.");
    if (args.outcome === "accepted") {
      if (hasFailure(row.checklist as ChecklistEntry[])) throw new Error("A failed check blocks acceptance.");
      const current = await placeVersion(ctx, row.place_key);
      if (current !== row.base_version) throw new Error(`Change ${args.serial} was drafted against ${row.base_version}, but the place is now at ${current}. It cannot be accepted; draft it again on the current place.`);
    } else if (args.note.trim().length < 3) {
      throw new Error("A decline needs a note.");
    }
    const now = Date.now();
    const decisionHash = sha256(canonicalJson({ change_serial: row.change_serial, content_hash: row.content_hash, base_version: row.base_version, outcome: args.outcome, by: String(user._id), at: now, note: args.note.trim() }));
    await ctx.db.patch(row._id, { state: args.outcome, decision: { outcome: args.outcome, by: user._id, at: now, note: args.note.trim(), decision_hash: decisionHash }, updated_at: now });
    await appendEvent(ctx, row.change_serial, args.outcome, user, user.roles.includes("reviewer") ? "reviewer" : "pi", now, args.note.trim() || undefined);
    return { serial: row.change_serial, state: args.outcome };
  },
});

// only the lead (pi) releases, one change at a time in lane 0; lane 3 withholds
export const release = mutation({
  args: { serial: v.number(), note: v.string() },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx, RELEASERS);
    assertText("note", args.note);
    const row = await changeOrThrow(ctx, args.serial);
    if (row.state !== "accepted" || !row.decision) throw new Error(`Change ${args.serial} is ${row.state}; only an accepted change is released.`);
    if (row.lane === 3) throw new Error("Lane 3 is withheld until its interface is built.");
    const current = await placeVersion(ctx, row.place_key);
    if (current !== row.base_version) throw new Error(`Change ${args.serial} was accepted on ${row.base_version}, but the place is now at ${current}. It cannot be released.`);
    const now = Date.now();
    const placeVersionAfter = `v${row.change_serial}`;
    const releaseHash = sha256(canonicalJson({ change_serial: row.change_serial, decision_hash: row.decision.decision_hash, by: String(user._id), at: now, place_version: placeVersionAfter }));
    await ctx.db.patch(row._id, { state: "released", release: { by: user._id, at: now, note: args.note.trim(), release_hash: releaseHash, place_version: placeVersionAfter }, updated_at: now });
    await appendEvent(ctx, row.change_serial, "released", user, "pi", now, args.note.trim() || undefined);
    // the release ends in a frozen export bundle, written in the same transaction
    const released = await changeOrThrow(ctx, row.change_serial);
    const bundleId = `place-change-release-${row.change_serial}-${now}`;
    const built = composePlaceChangeBundle({ bundleId, countryCode: released.country_code ?? "ZZ", createdAt: now, frozenAt: now, rows: [await bundleRow(ctx, released)] });
    await ctx.db.insert("place_change_bundles", { bundle_id: bundleId, change_serials: [row.change_serial], released_by: user._id, frozen_at: now, manifest_hash: built.manifestHash, files: built.files });
    return { serial: row.change_serial, state: "released" as const, place_version: placeVersionAfter, bundle_id: bundleId, manifest_hash: built.manifestHash };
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
    checklist: row.checklist,
    lane: row.lane,
    state: row.state,
    decision: row.decision ? { outcome: row.decision.outcome, by: pseudonymOf(row.decision.by), at: row.decision.at, decision_hash: row.decision.decision_hash } : null,
    release: row.release ? { by: pseudonymOf(row.release.by), at: row.release.at, place_version: row.release.place_version, release_hash: row.release.release_hash } : null,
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
  args: { serial: v.number() },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx, PROPOSERS);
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
    return { version: await placeVersion(ctx, args.placeKey), changes: visible.sort((a, b) => b.change_serial - a.change_serial).map((r) => summary(r, user)) };
  },
});

// a place's history: its released changes in order, with each event
export const history = query({
  args: { placeKey: v.string() },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx, SIGNED_IN);
    const rows = (await ctx.db.query("place_changes").withIndex("by_place_key", (q) => q.eq("place_key", args.placeKey)).collect())
      .filter((r) => r.state === "released")
      .sort((a, b) => a.release!.at - b.release!.at);
    const out = [];
    for (const r of rows) {
      const events = await ctx.db.query("place_change_events").withIndex("by_change", (q) => q.eq("change_serial", r.change_serial)).collect();
      out.push({ ...summary(r, user), events: events.sort((a, b) => a.at - b.at).map((e) => ({ kind: e.kind, by: pseudonymOf(e.actor_user_id), role: e.actor_role, at: e.at })) });
    }
    return out;
  },
});

// what waits for review and is absent from the public tiles: open tasks with
// no openstreetmap identity, and open changes that propose a new place
export const candidates = query({
  args: {},
  handler: async (ctx) => {
    const user = await requireUser(ctx, SIGNED_IN);
    const reviewer = canReview(user.roles);
    const tasks = await ctx.db.query("tasks").take(2000);
    const fromTasks = tasks
      .filter((t) => !t.matched_osm_id && !["rejected", "exported", "pi_accepted", "cancelled", "superseded"].includes(String(t.status)))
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
      }));
    return [...fromTasks, ...fromChanges];
  },
});
