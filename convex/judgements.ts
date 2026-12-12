// the model toggle on one place (portal climb, round 4, lane m). a reviewer
// or the lead turns judging on for a place from its card, and off again; an
// ra cannot. with it on, each open change of that place is read once by the
// model the deployment names (convex/lib/judgements.ts, modelConfig: claude
// through the messages api once a key is set, or the kit's loopback stub;
// otherwise "No model is configured" and nothing is read). the result is
// recorded inside the checklist entries of the checks the model judged, with
// its name, version, instruction hash and time, and moves the lane as a
// rule's flag would. nothing is read for a place whose toggle is off, and
// nothing in lane 3, nor any change whose c8 flagged or failed, is sent. the
// model's name and version are recorded from its reply.
import { v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import { internalAction, internalMutation, mutation, query } from "./_generated/server";
import { requireUser, type ProjectRole } from "./lib/auth";
import { laneAfter, type ChecklistEntry } from "./lib/placeChangeChecks";
import { reviewerOrganisationRefusal, type OrgIdentity } from "./lib/reviewerOrganisation";
import { applyReading, instructionHashOf, instructionSent, isClaudeFamilyAlias, judgingState, modelChange, modelConfig, modelRequest, modelsListRequest, NO_MODEL, pickLatestClaudeModel, READ_CHANGES, readReply, sendable, type ModelChange, type ReadReply } from "./lib/judgements";
import { sha256 } from "./lib/sha256";
import { makeFunctionReference } from "convex/server";
import { patchChange, pseudonymOf, resolvePlaceKey } from "./placeChanges";

const SIGNED_IN: readonly ProjectRole[] = ["ra", "reviewer", "pi", "curator", "admin"];
const DECIDERS: readonly ProjectRole[] = ["reviewer", "pi"];
const READ_TIMEOUT_MS = 20000;

type Claimed = { reading: Id<"place_change_readings">; serial: number; content_hash: string; change: ModelChange };
const CLAIM = makeFunctionReference<"mutation", { serial: number; generation: string }, Claimed | null>("judgements:claimReading");
const RECORD = makeFunctionReference<"mutation", { reading: Id<"place_change_readings">; generation: string; contentHash: string; instructionHash: string; model?: string; version?: string; status: "read" | "error"; judgements: { check: string; result: "pass" | "hit"; note?: string }[]; error?: string }, { recorded: boolean }>("judgements:recordReading");

// a change a model may read now: open, not in lane 3, c8 neither flagged nor
// failed, and never sent before (a reading sent, read or discarded is not
// sent again; an error may be retried)
async function readable(ctx: { db: any }, r: Doc<"place_changes">): Promise<boolean> {
  if (r.state !== "open" || !sendable(r as never)) return false;
  const readings: Doc<"place_change_readings">[] = await ctx.db.query("place_change_readings").withIndex("by_change", (q: any) => q.eq("change_serial", r.change_serial)).collect();
  return !readings.some((x) => x.status !== "error");
}

// whether judging is on for a place under the toggle row that scheduled the reading
async function stillOn(ctx: { db: any }, placeKey: string, generation: string): Promise<boolean> {
  const state = await judgingState(ctx as never, placeKey);
  return !!state?.on && String(state._id) === generation;
}

export const DISCARDED = "judging was turned off while this change was being read, so the model's answer was discarded and nothing was changed";

// the open changes of a place a model may read now
async function unreadOf(ctx: { db: any }, placeKey: string): Promise<Doc<"place_changes">[]> {
  const rows: Doc<"place_changes">[] = await ctx.db.query("place_changes").withIndex("by_place_key", (q: any) => q.eq("place_key", placeKey)).collect();
  const out: Doc<"place_changes">[] = [];
  for (const r of rows) {
    if (!(await readable(ctx, r))) continue;
    out.push(r);
  }
  return out;
}

// the toggle's state and the model readings of a place, for the card
export const forPlace = query({
  args: { placeKey: v.string() },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx, SIGNED_IN);
    const placeKey = await resolvePlaceKey(ctx, args.placeKey, false);
    const state = await judgingState(ctx, placeKey);
    const config = modelConfig();
    const reviewer = user.roles.includes("reviewer") || user.roles.includes("pi");
    const readings = reviewer ? await ctx.db.query("place_change_readings").withIndex("by_place", (q) => q.eq("place_key", placeKey)).collect() : [];
    return {
      place_key: placeKey,
      on: state?.on ?? false,
      by: state ? pseudonymOf(state.by) : null,
      at: state?.at ?? null,
      can_toggle: reviewer,
      configured: config !== null,
      model: config?.name ?? null,
      message: config ? null : `${NO_MODEL}: turning judging on reads nothing.`,
      readings: readings.sort((a, b) => a.at - b.at).map((r) => ({ serial: r.change_serial, status: r.status, model: r.model, version: r.version ?? null, instruction_hash: r.instruction_hash, at: r.at, results: r.results, error: r.error ?? null })),
    };
  },
});

// one action turns judging on for a place, or off again. reviewers and the
// lead only; through workos, the reviewers' organisation only
export const setJudging = mutation({
  args: { expectedUserKey: v.string(), placeKey: v.string(), on: v.boolean() },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx, DECIDERS);
    if (args.expectedUserKey !== pseudonymOf(user._id)) throw new Error("This was opened by another account. Reload the page to continue as the account now signed in.");
    const refusal = reviewerOrganisationRefusal((await ctx.auth.getUserIdentity()) as OrgIdentity | null);
    if (refusal) throw new Error(refusal);
    const placeKey = await resolvePlaceKey(ctx, args.placeKey, false);
    const before = await judgingState(ctx, placeKey);
    const config = modelConfig();
    const now = Date.now();
    const turnedOn = args.on && !(before?.on ?? false);
    const toggled = (before?.on ?? false) !== args.on ? await ctx.db.insert("place_judging", { place_key: placeKey, on: args.on, by: user._id, at: now }) : null;
    // turning it on reads the open changes already there, once; pressing on
    // again while it is on schedules nothing more
    let queued = 0;
    if (turnedOn && config) {
      const serials = (await unreadOf(ctx, placeKey)).map((r) => r.change_serial);
      queued = serials.length;
      if (queued && toggled) await ctx.scheduler.runAfter(0, READ_CHANGES, { serials, generation: String(toggled) });
    }
    return { place_key: placeKey, on: args.on, configured: config !== null, queued, message: config ? null : `${NO_MODEL}: judging is ${args.on ? "on" : "off"} for this place, and nothing is read.` };
  },
});

// claims one change for a reading just before it is sent: judging still on
// under the toggle row that scheduled it, a model configured, the change open,
// outside lane 3, c8 clear and never sent. the claim is written first, so turning the
// toggle off and on again never sends the same change twice
export const claimReading = internalMutation({
  args: { serial: v.number(), generation: v.string() },
  handler: async (ctx, args): Promise<Claimed | null> => {
    const config = modelConfig();
    if (!config) return null;
    const r = await ctx.db.query("place_changes").withIndex("by_serial", (q) => q.eq("change_serial", args.serial)).unique();
    if (!r || !(await stillOn(ctx, r.place_key, args.generation)) || !(await readable(ctx, r))) return null;
    // the name requested; replaced by the name the reply gives once it answers
    const reading = await ctx.db.insert("place_change_readings", { change_serial: r.change_serial, content_hash: r.content_hash, place_key: r.place_key, status: "sent", model: config.name, instruction_hash: instructionHashOf(config), at: Date.now(), results: [] });
    // the name the project holds for a task's place, against which the browser's label is read (closure b9)
    const taskId = /^task:(.+)$/.exec(r.place_key)?.[1];
    const task = taskId ? await ctx.db.query("tasks").withIndex("by_task_id", (q) => q.eq("task_id", taskId)).unique() : null;
    return { reading, serial: r.change_serial, content_hash: r.content_hash, change: modelChange({ ...r, stored_label: task?.name ?? null } as never) };
  },
});

// reads each of the given changes once, each only if judging is still on for
// its place under the same toggle row at the moment it would be sent
export const readChanges = internalAction({
  args: { serials: v.array(v.number()), generation: v.string() },
  handler: async (ctx, args) => {
    const config = modelConfig();
    if (!config) return { read: 0 };
    // resolve a claude family alias (e.g. "claude-sonnet") once per run through
    // the Models API; fail closed on any error without sending any change
    let resolvedModel: string | undefined;
    let resolveError: string | null = null;
    if (config.provider === "anthropic" && isClaudeFamilyAlias(config.name)) {
      try {
        const listReq = modelsListRequest(config);
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), READ_TIMEOUT_MS);
        const res = await fetch(listReq.url, { ...listReq.init, signal: controller.signal });
        clearTimeout(timer);
        if (!res.ok) {
          resolveError = `the models endpoint answered ${res.status} while resolving ${config.name}`;
        } else {
          const picked = pickLatestClaudeModel(await res.json().catch(() => null), config.name);
          if (!picked) resolveError = `no model matched family ${config.name}`;
          else resolvedModel = picked;
        }
      } catch (error) {
        resolveError = `the models endpoint could not be reached (${error instanceof Error && error.name === "AbortError" ? "no answer in time" : "network error"})`;
      }
    }
    let read = 0;
    for (const serial of args.serials.slice(0, 200)) {
      const p = await ctx.runMutation(CLAIM, { serial, generation: args.generation });
      if (!p) continue;
      if (resolveError) {
        await ctx.runMutation(RECORD, { reading: p.reading, generation: args.generation, contentHash: p.content_hash, instructionHash: instructionHashOf(config), status: "error", judgements: [], error: resolveError });
        continue;
      }
      const request = modelRequest(p.change, config, resolvedModel);
      // the hash recorded is of the instruction as it stands in the request sent
      const instructionHash = sha256(instructionSent(request.init.body, config.provider));
      let parsed: ReadReply;
      try {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), READ_TIMEOUT_MS);
        const res = await fetch(request.url, { ...request.init, signal: controller.signal });
        clearTimeout(timer);
        // an error reply's body is not read or kept: it could echo the request
        parsed = res.ok ? readReply(await res.json().catch(() => null), config.provider) : { ok: false, error: `the model's endpoint answered ${res.status}` };
      } catch (error) {
        parsed = { ok: false, error: `the model's endpoint could not be reached (${error instanceof Error && error.name === "AbortError" ? "no answer in time" : "network error"})` };
      }
      const base = { reading: p.reading, generation: args.generation, contentHash: p.content_hash, instructionHash };
      const out = await ctx.runMutation(RECORD, parsed.ok
        ? { ...base, model: parsed.name, version: parsed.version, status: "read", judgements: parsed.judgements }
        : { ...base, status: "error", judgements: [], error: parsed.error });
      if (out.recorded && parsed.ok) read += 1;
    }
    return { read };
  },
});

// records one reading on its claim. the change must still be open, unchanged
// and outside lane 3, and judging still on under the same toggle row;
// otherwise the claim is marked discarded and nothing is applied
export const recordReading = internalMutation({
  args: {
    reading: v.id("place_change_readings"),
    generation: v.string(),
    contentHash: v.string(),
    instructionHash: v.string(),
    // the model's name and version as its reply gives them (a read reading)
    model: v.optional(v.string()),
    version: v.optional(v.string()),
    status: v.union(v.literal("read"), v.literal("error")),
    judgements: v.array(v.object({ check: v.string(), result: v.union(v.literal("pass"), v.literal("hit")), note: v.optional(v.string()) })),
    error: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const claim = await ctx.db.get(args.reading);
    if (!claim || claim.status !== "sent") return { recorded: false };
    const row = await ctx.db.query("place_changes").withIndex("by_serial", (q) => q.eq("change_serial", claim.change_serial)).unique();
    const now = Date.now();
    if (!row || row.state !== "open" || row.content_hash !== args.contentHash || row.lane === 3 || !(await stillOn(ctx, row.place_key, args.generation))) {
      await ctx.db.patch(claim._id, { status: "discarded", at: now, error: DISCARDED });
      return { recorded: false };
    }
    if (args.status === "error") {
      await ctx.db.patch(claim._id, { status: "error", at: now, instruction_hash: args.instructionHash, error: args.error ?? "unknown" });
      return { recorded: true };
    }
    if (!args.model || !args.version) {
      await ctx.db.patch(claim._id, { status: "error", at: now, instruction_hash: args.instructionHash, error: "the model's answer names no model or version" });
      return { recorded: true };
    }
    const model = args.model;
    const version = args.version;
    const checklist = applyReading(row.checklist as ChecklistEntry[], args.judgements as never, { name: model, version, instruction_hash: args.instructionHash, at: now });
    const results = checklist.flatMap((c) => {
      const m = (c as ChecklistEntry & { model?: { result: string; rule_result: string; at: number; note?: string } }).model;
      return m && m.at === now ? [{ check: c.check, result: m.result, rule_result: m.rule_result, ...(m.note ? { note: m.note } : {}) }] : [];
    });
    await ctx.db.patch(claim._id, { status: "read", model, version, instruction_hash: args.instructionHash, at: now, results });
    // a model's flag moves the lane as a rule's would; a model's failure blocks
    // acceptance as a rule's does (a reviewer may override c1 to c7)
    await patchChange(ctx, row, { checklist: checklist as never, lane: laneAfter(checklist), updated_at: now });
    return { recorded: true };
  },
});
