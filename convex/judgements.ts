// the model toggle on one place (portal climb, round 4, lane m). a reviewer
// or the lead turns judging on for a place from its card, and off again; an
// ra cannot. with it on, each open change of that place is read once by the
// model the deployment names (POW_MODEL_ENDPOINT and POW_MODEL_NAME; with
// either unset, "No model is configured" and nothing is read). the result is
// recorded inside the checklist entries of the checks the model judged, with
// its name, version, instruction hash and time, and moves the lane as a
// rule's flag would. nothing is read for a place whose toggle is off, and
// nothing in lane 3 is sent.
import { v } from "convex/values";
import type { Doc } from "./_generated/dataModel";
import { internalAction, internalMutation, internalQuery, mutation, query } from "./_generated/server";
import { requireUser, type ProjectRole } from "./lib/auth";
import { laneAfter, type ChecklistEntry } from "./lib/placeChangeChecks";
import { reviewerOrganisationRefusal, type OrgIdentity } from "./lib/reviewerOrganisation";
import { applyReading, INSTRUCTION_HASH, judgingState, modelConfig, NO_MODEL, parseReading, READ_CHANGES, readingPayload } from "./lib/judgements";
import { makeFunctionReference } from "convex/server";
import { patchChange, pseudonymOf, resolvePlaceKey } from "./placeChanges";

const SIGNED_IN: readonly ProjectRole[] = ["ra", "reviewer", "pi", "curator", "admin"];
const DECIDERS: readonly ProjectRole[] = ["reviewer", "pi"];
const READ_TIMEOUT_MS = 20000;

type Unread = { serial: number; content_hash: string; payload: ReturnType<typeof readingPayload> };
const UNREAD = makeFunctionReference<"query", { serials: number[] }, Unread[]>("judgements:unread");
const RECORD = makeFunctionReference<"mutation", { serial: number; contentHash: string; model: string; version?: string; status: "read" | "error"; judgements: { check: string; result: "pass" | "hit"; note?: string }[]; error?: string }, { recorded: boolean }>("judgements:recordReading");

// a change a model may read now: open, not in lane 3, not read before
async function readable(ctx: { db: any }, r: Doc<"place_changes">): Promise<boolean> {
  if (r.state !== "open" || r.lane === 3) return false;
  const readings: Doc<"place_change_readings">[] = await ctx.db.query("place_change_readings").withIndex("by_change", (q: any) => q.eq("change_serial", r.change_serial)).collect();
  return !readings.some((x) => x.status === "read");
}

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
    if ((before?.on ?? false) !== args.on) await ctx.db.insert("place_judging", { place_key: placeKey, on: args.on, by: user._id, at: now });
    // turning it on reads the open changes already there, once; pressing on
    // again while it is on schedules nothing more
    let queued = 0;
    if (turnedOn && config) {
      const serials = (await unreadOf(ctx, placeKey)).map((r) => r.change_serial);
      queued = serials.length;
      if (queued) await ctx.scheduler.runAfter(0, READ_CHANGES, { serials });
    }
    return { place_key: placeKey, on: args.on, configured: config !== null, queued, message: config ? null : `${NO_MODEL}: judging is ${args.on ? "on" : "off"} for this place, and nothing is read.` };
  },
});

// of the given changes, those a model may read now: judging on for the
// place, a model configured, open, outside lane 3 and unread
export const unread = internalQuery({
  args: { serials: v.array(v.number()) },
  handler: async (ctx, args): Promise<Unread[]> => {
    const config = modelConfig();
    if (!config) return [];
    const out: Unread[] = [];
    for (const serial of args.serials.slice(0, 200)) {
      const r = await ctx.db.query("place_changes").withIndex("by_serial", (q) => q.eq("change_serial", serial)).unique();
      if (!r || !(await judgingState(ctx, r.place_key))?.on || !(await readable(ctx, r))) continue;
      out.push({ serial: r.change_serial, content_hash: r.content_hash, payload: readingPayload(r as never, config) });
    }
    return out;
  },
});

// reads each of the given changes once, if judging is still on for its place
export const readChanges = internalAction({
  args: { serials: v.array(v.number()) },
  handler: async (ctx, args) => {
    const config = modelConfig();
    if (!config) return { read: 0 };
    const pending = await ctx.runQuery(UNREAD, { serials: args.serials });
    let read = 0;
    for (const p of pending) {
      let parsed: ReturnType<typeof parseReading>;
      try {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), READ_TIMEOUT_MS);
        const res = await fetch(config.endpoint, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(p.payload), signal: controller.signal });
        clearTimeout(timer);
        parsed = res.ok ? parseReading(await res.json().catch(() => null)) : { ok: false, error: `the model's endpoint answered ${res.status}` };
      } catch (error) {
        parsed = { ok: false, error: `the model's endpoint could not be reached (${error instanceof Error ? error.message.slice(0, 120) : "unknown"})` };
      }
      const out = await ctx.runMutation(RECORD, parsed.ok
        ? { serial: p.serial, contentHash: p.content_hash, model: config.name, version: parsed.version, status: "read", judgements: parsed.judgements }
        : { serial: p.serial, contentHash: p.content_hash, model: config.name, status: "error", judgements: [], error: parsed.error });
      if (out.recorded && parsed.ok) read += 1;
    }
    return { read };
  },
});

// records one reading. the change must still be open, unchanged, outside lane
// 3 and unread, and judging still on for its place; otherwise nothing is written
export const recordReading = internalMutation({
  args: {
    serial: v.number(),
    contentHash: v.string(),
    model: v.string(),
    version: v.optional(v.string()),
    status: v.union(v.literal("read"), v.literal("error")),
    judgements: v.array(v.object({ check: v.string(), result: v.union(v.literal("pass"), v.literal("hit")), note: v.optional(v.string()) })),
    error: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const row = await ctx.db.query("place_changes").withIndex("by_serial", (q) => q.eq("change_serial", args.serial)).unique();
    if (!row || row.state !== "open" || row.content_hash !== args.contentHash || row.lane === 3) return { recorded: false };
    const state = await judgingState(ctx, row.place_key);
    if (!state?.on) return { recorded: false };
    const earlier = await ctx.db.query("place_change_readings").withIndex("by_change", (q) => q.eq("change_serial", args.serial)).collect();
    if (earlier.some((x) => x.status === "read")) return { recorded: false };
    const now = Date.now();
    if (args.status === "error") {
      await ctx.db.insert("place_change_readings", { change_serial: row.change_serial, content_hash: row.content_hash, place_key: row.place_key, status: "error", model: args.model, instruction_hash: INSTRUCTION_HASH, at: now, results: [], error: args.error ?? "unknown" });
      return { recorded: true };
    }
    const version = args.version ?? "unknown";
    const checklist = applyReading(row.checklist as ChecklistEntry[], args.judgements as never, { name: args.model, version, instruction_hash: INSTRUCTION_HASH, at: now });
    const results = checklist.flatMap((c) => {
      const m = (c as ChecklistEntry & { model?: { result: string; rule_result: string; at: number; note?: string } }).model;
      return m && m.at === now ? [{ check: c.check, result: m.result, rule_result: m.rule_result, ...(m.note ? { note: m.note } : {}) }] : [];
    });
    await ctx.db.insert("place_change_readings", { change_serial: row.change_serial, content_hash: row.content_hash, place_key: row.place_key, status: "read", model: args.model, version, instruction_hash: INSTRUCTION_HASH, at: now, results });
    // a model's flag moves the lane as a rule's would; a model's failure blocks
    // acceptance as a rule's does (a reviewer may override c1 to c7)
    await patchChange(ctx, row, { checklist: checklist as never, lane: laneAfter(checklist), updated_at: now });
    return { recorded: true };
  },
});
