// the model toggle (portal climb, round 4, lane m). a model reads a change
// only when a reviewer or the lead turns judging on for its place; its result
// is recorded inside the checklist entry of each check it judged (never a
// tenth check), with the model's name, version and instruction hash and the
// time. a model can make a check's result stricter, never looser: it cannot
// pass a check a rule failed or flagged. pure functions and validators only;
// the backend functions are in convex/judgements.ts.
import { defineTable, makeFunctionReference } from "convex/server";
import type { Doc } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { v } from "convex/values";
import { sha256 } from "./sha256";
import type { CheckId, CheckResult, ChecklistEntry } from "./placeChangeChecks";

export const CHECK_IDS: readonly CheckId[] = ["C1", "C2", "C3", "C4", "C5", "C6", "C7", "C8", "C9"];
const CHECK_TEXT: Record<CheckId, string> = {
  C1: "Source: an import names its source record with release, licence and attribution; a person names what they saw or read",
  C2: "Reasons: every proposed value has a reason or an evidence link",
  C3: "Location: the point lies in the stated country, or the change says no location yet",
  C4: "Duplicates: nothing plausible matches this place among known places",
  C5: "Worship use: stated as in use, not in use or unknown",
  C6: "Vocabulary: tradition and denomination are in the project's lists",
  C7: "Dates: any date rests on dated evidence and none is impossible",
  C8: "Personal details: no personal detail about a person (an email, a telephone number, a home)",
  C9: "Sensitivity: nothing restricted, sacred or private that should not be published",
};

// the instruction every reading sends; its hash is recorded with each result
export const INSTRUCTION = [
  "You check one proposed change to a place of worship against the project's checks.",
  "For each check you can judge from the change alone, answer pass, or fail when the change does not meet it.",
  "Leave out any check you cannot judge. Name only the checks listed. Give a short note for any answer other than pass.",
  "Answer as JSON: {\"version\": \"<your model version>\", \"judgements\": [{\"check\": \"C2\", \"result\": \"pass\" | \"fail\", \"note\": \"...\"}]}.",
  ...CHECK_IDS.map((id) => `${id} ${CHECK_TEXT[id]}`),
].join("\n");
export const INSTRUCTION_HASH = sha256(INSTRUCTION);

declare const process: { env: Record<string, string | undefined> };

export const NO_MODEL = "No model is configured";
const NOTE_MAX = 500;

// the endpoint and the model's name come from the deployment's environment;
// with either unset, no model is configured and nothing is read. no key is
// read or sent: the committed configuration names neither
export interface ModelConfig { endpoint: string; name: string }
export function modelConfig(env: Record<string, string | undefined> = process.env): ModelConfig | null {
  const endpoint = (env.POW_MODEL_ENDPOINT ?? "").trim();
  const name = (env.POW_MODEL_NAME ?? "").trim();
  if (!endpoint || !name) return null;
  if (!/^https?:\/\/[^\s]+$/.test(endpoint)) return null;
  return { endpoint, name };
}

// a hit on c4, c8 or c9 is a flag (lane 2 or 3), as the rules write it; on the
// other checks a hit is a failure, which a reviewer may override
export const hitOf = (check: CheckId): CheckResult => (check === "C4" || check === "C8" || check === "C9" ? "flag" : "fail");
const RANK: Record<CheckResult, number> = { not_checked: 0, pass: 0, flag: 1, fail: 2 };

// the result a check carries once a model has judged it: the stricter of the
// rule's and the model's, so a model never passes what a rule failed or flagged
export function combine(rule: CheckResult, model: "pass" | "hit", check: CheckId): CheckResult {
  if (model === "pass") return rule;
  const hit = hitOf(check);
  return RANK[hit] > RANK[rule] ? hit : rule;
}

export interface ModelJudgement { check: CheckId; result: "pass" | "hit"; note?: string }
export type ParsedReading = { ok: true; version: string; judgements: ModelJudgement[] } | { ok: false; error: string };

// reads the model's answer. a check outside c1 to c9, a check named twice or
// a result other than pass, fail or flag refuses the whole reading: nothing
// of it is recorded on the checklist
export function parseReading(body: unknown): ParsedReading {
  if (!body || typeof body !== "object") return { ok: false, error: "the model's answer is not a JSON object" };
  const b = body as { version?: unknown; judgements?: unknown };
  const version = typeof b.version === "string" && b.version.trim() ? b.version.trim().slice(0, 80) : "";
  if (!version) return { ok: false, error: "the model's answer names no version" };
  if (!Array.isArray(b.judgements)) return { ok: false, error: "the model's answer has no judgements" };
  const seen = new Set<string>();
  const out: ModelJudgement[] = [];
  for (const j of b.judgements as unknown[]) {
    const x = (j ?? {}) as { check?: unknown; result?: unknown; note?: unknown };
    const check = String(x.check ?? "");
    if (!(CHECK_IDS as readonly string[]).includes(check)) return { ok: false, error: `the model named a check outside C1 to C9 (${check.slice(0, 20) || "none"})` };
    if (seen.has(check)) return { ok: false, error: `the model judged ${check} twice` };
    seen.add(check);
    const result = String(x.result ?? "");
    if (result !== "pass" && result !== "fail" && result !== "flag") return { ok: false, error: `the model's result for ${check} is not pass, fail or flag` };
    const note = typeof x.note === "string" ? x.note.trim().slice(0, NOTE_MAX) : "";
    out.push({ check: check as CheckId, result: result === "pass" ? "pass" : "hit", ...(note ? { note } : {}) });
  }
  return { ok: true, version, judgements: out };
}

// the checklist after a model's reading: each judged entry keeps the rule's
// result in model.rule_result and carries the stricter result
export function applyReading(checklist: readonly ChecklistEntry[], judgements: readonly ModelJudgement[], model: { name: string; version: string; instruction_hash: string; at: number }): ChecklistEntry[] {
  return checklist.map((c) => {
    const j = judgements.find((x) => x.check === c.check);
    if (!j) return c;
    const ruleResult = (c as ChecklistEntry & { model?: { rule_result: CheckResult } }).model?.rule_result ?? c.result;
    const modelResult: CheckResult = j.result === "pass" ? "pass" : hitOf(c.check);
    return { ...c, result: combine(ruleResult, j.result, c.check), model: { result: modelResult, rule_result: ruleResult, name: model.name, version: model.version, instruction_hash: model.instruction_hash, at: model.at, ...(j.note ? { note: j.note } : {}) } } as ChecklistEntry;
  });
}

// who ran a check, for the change-record contract: the model when its
// judgement set the result, otherwise the rule
export function ranByOf(c: ChecklistEntry & { model?: { result: CheckResult; rule_result: CheckResult; name: string; version: string; instruction_hash: string } }): { kind: "rule" | "model"; name: string; version?: string; instruction_hash?: string } {
  if (c.model && c.result !== c.model.rule_result) return { kind: "model", name: c.model.name, version: c.model.version, instruction_hash: `sha256:${c.model.instruction_hash}` };
  return { kind: "rule", name: c.by };
}

// what a reading sends: the change's own words and values, never an account
// or a pseudonym. a change in lane 3 is never sent
export function readingPayload(row: { change_serial: number; place_label?: string; country_code?: string; location?: { lat: number; lon: number }; basis?: string; proposal: unknown; source_claim?: unknown; checklist: readonly ChecklistEntry[] }, model: ModelConfig) {
  return {
    model: model.name,
    instruction: INSTRUCTION,
    instruction_hash: INSTRUCTION_HASH,
    checks: CHECK_IDS,
    change: {
      serial: row.change_serial,
      place_label: row.place_label ?? null,
      country_code: row.country_code ?? null,
      location: row.location ?? null,
      basis: row.basis ?? null,
      proposal: row.proposal,
      source_claim: row.source_claim ?? null,
      rules: row.checklist.map((c) => ({ check: c.check, result: (c as { model?: { rule_result: CheckResult } }).model?.rule_result ?? c.result })),
    },
  };
}

// ---- scheduling a reading ----------------------------------------------------

// the latest toggle row of a place, or null when no one has turned it on
export async function judgingState(ctx: QueryCtx | MutationCtx, placeKey: string): Promise<Doc<"place_judging"> | null> {
  return await ctx.db.query("place_judging").withIndex("by_place_at", (q) => q.eq("place_key", placeKey)).order("desc").first();
}

// one reading is scheduled for each change, so a change is sent once even
// when the toggle and a new proposal schedule readings at the same moment
// `generation` names the toggle row that turned judging on: a reading is sent
// only while that row is still the place's latest, so turning judging off
// cancels every reading not yet sent, and off and on again starts a new one
export const READ_CHANGES = makeFunctionReference<"action", { serials: number[]; generation: string }>("judgements:readChanges");

// called when a change is proposed: if judging is on for its place and a model
// is configured, that change is read once. nothing is scheduled otherwise, so
// nothing is sent for a place without the toggle
export async function judgeIfToggled(ctx: MutationCtx, placeKey: string, serial: number): Promise<boolean> {
  if (!modelConfig()) return false;
  const state = await judgingState(ctx, placeKey);
  if (!state?.on) return false;
  await ctx.scheduler.runAfter(0, READ_CHANGES, { serials: [serial], generation: String(state._id) });
  return true;
}

// ---- schema (lane b adds these to convex/schema.ts) -------------------------

// the model's judgement inside one checklist entry
export const modelJudgementField = v.optional(v.object({
  result: v.union(v.literal("pass"), v.literal("fail"), v.literal("flag")),
  rule_result: v.union(v.literal("pass"), v.literal("fail"), v.literal("flag"), v.literal("not_checked")),
  name: v.string(),
  version: v.string(),
  instruction_hash: v.string(),
  at: v.number(),
  note: v.optional(v.string()),
}));

export const judgementTables = {
  // the toggle of one place: appended, never edited; the latest row is its state
  place_judging: defineTable({
    place_key: v.string(),
    on: v.boolean(),
    by: v.id("users"),
    at: v.number(),
  }).index("by_place_at", ["place_key", "at"]),
  // each reading of one change by a model: read once; an error records why
  // and applies nothing
  place_change_readings: defineTable({
    change_serial: v.number(),
    content_hash: v.string(),
    place_key: v.string(),
    // sent: claimed and on its way to the model; discarded: judging was turned
    // off (or off and on) before the answer came back, so nothing was applied
    status: v.union(v.literal("read"), v.literal("error"), v.literal("sent"), v.literal("discarded")),
    model: v.string(),
    version: v.optional(v.string()),
    instruction_hash: v.string(),
    at: v.number(),
    results: v.array(v.object({ check: v.string(), result: v.string(), rule_result: v.string(), note: v.optional(v.string()) })),
    error: v.optional(v.string()),
  }).index("by_change", ["change_serial"]).index("by_place", ["place_key"]),
};
