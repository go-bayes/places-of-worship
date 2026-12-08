// open cases (docs/development/open-cases.md): leads and nominations not yet
// checked, shown in the map's combined layer with possible and former places.
// one screen (lib/openCaseScreen.ts) runs on the import, a nomination, every
// edit, the public query and the exports; anything it cannot classify is held.
// the public reads a case only through inBounds, which returns the allowed
// keys of a case that passes the current screen, with community requests
// applied. nothing here is counted on the data panes
import { v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import { mutation, query } from "./_generated/server";
import { findUserForIdentity, requireUser, type ProjectRole } from "./lib/auth";
import { countryAtPoint } from "./lib/placeChangeChecks";
import { intakeRateLimiter } from "./lib/rateLimits";
import { sha256 } from "./lib/sha256";
import { AREA_RADIUS_M, HOLD_CODES, OPEN_CASE_SCREEN_VERSION, openCaseExportRows, publicCase, screenOpenCase, SOURCE_CREDIT_KEYS, type CommunityRequest, type OpenCaseRecord, type ScreenPolicy } from "./lib/openCaseScreen";

declare const process: { env: Record<string, string | undefined> };

// the screen's policy for a venue nobody classified, from the deployment's
// environment: OPEN_CASE_UNKNOWN_VENUE=area_only publishes such a case at
// area precision only; anything else (the default) holds it for a reviewer
export const screenPolicy = (): ScreenPolicy => ({ unknown_venue: process.env.OPEN_CASE_UNKNOWN_VENUE === "area_only" ? "area_only" : "hold" });

const DECIDERS: readonly ProjectRole[] = ["reviewer", "pi"];
const SERVICE: readonly ProjectRole[] = ["service"];
// unsettled public cases one account may have at once; past it a nomination is held
export const OPEN_CASE_ACCOUNT_CAP = 5;
const PUBLIC_LIMIT = 500;
const SCAN_LIMIT = 5000;
const IMPORT_ROWS = 100;
// the card's reasons (private_home, not_worship, wrong_details, offensive) and the earlier names
const REPORT_REASONS = ["private_home", "not_worship", "wrong_details", "offensive", "not_a_place_of_worship", "wrong_place", "duplicate", "other"] as const;

const point = v.object({ lat: v.number(), lon: v.number() });
const precision = v.union(v.literal("exact"), v.literal("street"), v.literal("area"), v.literal("reviewer_placed"));

// the caller's sign-in, or null signed out. any signed-in identity may
// nominate, invited or not; a service account or an inactive invited account may not
async function caller(ctx: QueryCtx | MutationCtx): Promise<{ key: string; user: Doc<"users"> | null } | null> {
  const identity = await ctx.auth.getUserIdentity();
  if (identity === null) return null;
  const user = await findUserForIdentity(ctx, identity);
  if (user && user.status !== "active") throw new Error("This account is not active in the project.");
  if (user && user.roles.includes("service")) throw new Error("Service accounts do not nominate.");
  return { key: sha256(`open-case-nominator:${identity.tokenIdentifier}`), user };
}

async function nextSerial(ctx: MutationCtx): Promise<number> {
  const last = await ctx.db.query("open_cases").withIndex("by_serial").order("desc").first();
  return (last?.case_serial ?? 0) + 1;
}

export async function appliedRequests(ctx: QueryCtx | MutationCtx): Promise<CommunityRequest[]> {
  const rows = await ctx.db.query("open_case_requests").withIndex("by_state", (q) => q.eq("state", "applied")).collect();
  return rows.map((r) => ({ kind: r.kind, case_serial: r.case_serial ?? null, source_ref: r.source_ref ?? null }));
}

const asRecord = (c: Doc<"open_cases">): OpenCaseRecord => c as unknown as OpenCaseRecord;

// whether a case linked to a place change is still open there (a withdrawn,
// declined or released change takes its case off the layer)
export async function changeStillOpen(ctx: QueryCtx | MutationCtx, c: Doc<"open_cases">): Promise<boolean> {
  if (c.change_serial === undefined) return true;
  const row = await ctx.db.query("place_changes").withIndex("by_serial", (q) => q.eq("change_serial", c.change_serial!)).unique();
  return !!row && (row.state === "open" || row.state === "accepted");
}

// the state a freshly screened case takes: held when the screen holds it or
// its account is at the cap, otherwise open (public in the same transaction)
async function stateAfterScreen(ctx: MutationCtx, outcome: string, nominatorKey: string | undefined, self?: Id<"open_cases">): Promise<{ state: "open" | "held"; hold?: string }> {
  if (outcome !== "public") return { state: "held", hold: "screen" };
  if (nominatorKey) {
    const open = await ctx.db.query("open_cases").withIndex("by_nominator_state", (q) => q.eq("nominator_key", nominatorKey).eq("state", "open")).collect();
    if (open.filter((c) => c._id !== self).length >= OPEN_CASE_ACCOUNT_CAP) return { state: "held", hold: "account_cap" };
  }
  return { state: "open" };
}

function reasonsFor(origin: "lead" | "nomination", p: string, extra: readonly string[] = []): string[] {
  const out = new Set<string>(origin === "nomination" ? ["not_yet_checked", "name_unconfirmed"] : []);
  if (p === "area") out.add("location_coarse");
  if (p === "street") out.add("location_street");
  for (const r of extra) out.add(r);
  return [...out];
}

function assertName(label: string, text: string | undefined, max: number): void {
  if (text !== undefined && (typeof text !== "string" || text.length > max)) throw new Error(`The ${label} is at most ${max} characters.`);
}

// a public reason for holding names no rule: the author reads "Waiting for a reviewer"
const STATUS_WORDS: Record<Doc<"open_cases">["state"], string> = {
  open: "On the map as not yet checked",
  held: "Waiting for a reviewer",
  hidden: "Hidden while a reviewer looks at a report",
  settled: "Settled by a reviewer",
};
// what the author can still do while a nomination waits: the fields the
// edit takes, never the reason it waits
const STATUS_NEXT: Partial<Record<Doc<"open_cases">["state"], string>> = {
  held: "While it waits, you can change its name, tradition, area or kind of place.",
};

export const nominate = mutation({
  args: {
    clientSubmissionId: v.string(),
    name: v.string(),
    tradition: v.string(),
    countryCode: v.string(),
    location: point,
    locationPrecision: v.union(v.literal("exact"), v.literal("street"), v.literal("area")),
    areaLabel: v.optional(v.string()),
    venueType: v.optional(v.string()),
    creditKind: v.union(v.literal("contributor"), v.literal("anonymous")),
    // the open case this nomination helps place ("Can you help?" on its card)
    helpsCase: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const who = await caller(ctx);
    if (!who) throw new Error("Sign in to nominate a place.");
    const helped = args.helpsCase === undefined ? null : await caseOrThrow(ctx, args.helpsCase);
    if (!/^[A-Za-z0-9_-]{8,80}$/.test(args.clientSubmissionId)) throw new Error("The submission identifier is malformed.");
    assertName("name", args.name, 200);
    assertName("area", args.areaLabel, 120);
    const submissionKey = `${who.key}:${args.clientSubmissionId}`;
    const repeat = await ctx.db.query("open_cases").withIndex("by_submission_key", (q) => q.eq("submission_key", submissionKey)).unique();
    if (repeat) return { case_id: `oc-${repeat.case_serial}`, status: STATUS_WORDS[repeat.state], ...(STATUS_NEXT[repeat.state] ? { next: STATUS_NEXT[repeat.state] } : {}), repeated: true };
    await intakeRateLimiter.limit(ctx, "nominationPerAccount", { key: who.key, throws: true });
    await intakeRateLimiter.limit(ctx, "nominationGlobal", { throws: true });
    const now = Date.now();
    const country = args.countryCode.trim().toUpperCase();
    const input = {
      name: args.name.trim(),
      area_label: args.areaLabel?.trim() || null,
      tradition: args.tradition,
      country_code: country,
      location_precision: args.locationPrecision,
      venue_type: args.venueType ?? null,
      source_withholds: false,
      sensitivity_queue: "none",
      worship_prohibited: false,
    };
    const screen = screenOpenCase(input, screenPolicy());
    // a point outside the stated country cannot be classified: held
    const located = countryAtPoint(args.location, country) === country;
    const outcome = located ? screen.outcome : "held";
    const codes = located ? screen.codes : [...screen.codes, "unclassifiable"];
    const placed = await stateAfterScreen(ctx, outcome, who.key);
    const serial = await nextSerial(ctx);
    await ctx.db.insert("open_cases", {
      case_serial: serial,
      origin: "nomination",
      nominator_key: who.key,
      ...(who.user ? { author_user_id: who.user._id } : {}),
      submission_key: submissionKey,
      name: input.name,
      ...(input.area_label ? { area_label: input.area_label } : {}),
      tradition: input.tradition,
      country_code: country,
      location: args.location,
      location_precision: args.locationPrecision,
      radius_m: args.locationPrecision === "exact" ? 0 : AREA_RADIUS_M.town,
      placement: { method: args.locationPrecision === "exact" ? "nominator_map_tap" : "nominator_area", by: "nominator", at: now, source: "nomination" },
      ...(args.venueType ? { venue_type: args.venueType } : {}),
      ...(helped ? { helps_case_serial: helped.case_serial } : {}),
      source_withholds: false,
      sensitivity_queue: "none",
      worship_prohibited: false,
      reasons: reasonsFor("nomination", args.locationPrecision),
      status: "unverified",
      // structured: the public label comes from the credit table, never from here
      credit: { kind: args.creditKind },
      screen: { version: screen.version, outcome, codes, at: now },
      state: placed.state,
      ...(placed.hold ? { hold: placed.hold } : {}),
      created_at: now,
      updated_at: now,
    });
    return { case_id: `oc-${serial}`, status: STATUS_WORDS[placed.state], ...(STATUS_NEXT[placed.state] ? { next: STATUS_NEXT[placed.state] } : {}), repeated: false };
  },
});

// a nomination by an invited account through placeChanges.propose: the new
// place's change becomes an open case under the same screen
export async function openCaseForChange(ctx: MutationCtx, user: Doc<"users">, row: Doc<"place_changes">): Promise<void> {
  const existing = await ctx.db.query("open_cases").withIndex("by_change_serial", (q) => q.eq("change_serial", row.change_serial)).first();
  if (existing) return;
  const now = Date.now();
  // the place's case, found through every revision before this one: a
  // revision keeps its place's case (the same serial), so the community
  // requests applied to it hold through the whole chain, and a removed case
  // is never opened again as a new one
  const prior = await caseOfRevisedPlace(ctx, row);
  if (!row.location || !row.country_code) {
    // a revision without a location keeps the chain: the case follows it,
    // held for a reviewer (it cannot be screened without a place)
    if (prior) await ctx.db.patch(prior._id, { change_serial: row.change_serial, ...(prior.state === "open" ? { state: "held" as const, hold: "screen" } : {}), updated_at: now });
    return;
  }
  const tradition = row.proposal.find((p) => p.facet === "tradition")?.value ?? "unknown";
  // a proposal names no venue, so under the default policy its case waits
  // for a reviewer (venue_unknown); the proposal's own personal-details and
  // location-sensitivity checks (C8, C9) hold it as well when either is not a pass
  const input = { name: (row.place_label ?? "").trim(), area_label: null, tradition, country_code: row.country_code, location_precision: "exact", venue_type: null, source_withholds: false, sensitivity_queue: "none", worship_prohibited: false };
  const screened = screenOpenCase(input, screenPolicy());
  const codes = new Set<string>([...screened.codes, ...changeCheckHolds(row.checklist)]);
  const screen = { version: screened.version, outcome: codes.size ? "held" : "public", codes: HOLD_CODES.filter((c) => codes.has(c)) as string[] };
  const key = `user:${String(user._id)}`;
  // a revision of a new place keeps its case: re-pointed to the revising
  // change and screened again. a held, hidden or settled case keeps its
  // state; an open one is screened as new
  if (prior) {
    const placedAgain = prior.state === "open" ? await stateAfterScreen(ctx, screen.outcome, prior.nominator_key, prior._id) : { state: prior.state, hold: prior.hold };
    await ctx.db.patch(prior._id, {
      change_serial: row.change_serial,
      name: input.name,
      tradition,
      country_code: row.country_code,
      location: row.location,
      screen: { ...screen, at: now },
      state: placedAgain.state,
      hold: placedAgain.hold,
      updated_at: now,
    });
    return;
  }
  const placed = await stateAfterScreen(ctx, screen.outcome, key);
  await ctx.db.insert("open_cases", {
    case_serial: await nextSerial(ctx),
    origin: "nomination",
    change_serial: row.change_serial,
    nominator_key: key,
    author_user_id: user._id,
    submission_key: `change:${row.change_serial}`,
    name: input.name,
    tradition,
    country_code: row.country_code,
    location: row.location,
    location_precision: "exact",
    radius_m: 0,
    placement: { method: "nominator_map_tap", by: "nominator", at: now, source: `change:${row.change_serial}` },
    source_withholds: false,
    sensitivity_queue: "none",
    worship_prohibited: false,
    reasons: reasonsFor("nomination", "exact"),
    status: "unverified",
    credit: { kind: "contributor" },
    screen: { ...screen, at: now },
    state: placed.state,
    ...(placed.hold ? { hold: placed.hold } : {}),
    created_at: now,
    updated_at: now,
  });
}

// the case of the place a change revises: each change the revision chain
// names, newest first, until one has a case (at most 100 steps)
async function caseOfRevisedPlace(ctx: MutationCtx, row: Doc<"place_changes">): Promise<Doc<"open_cases"> | null> {
  let serial = row.revises;
  for (let step = 0; serial !== undefined && step < 100; step += 1) {
    const s = serial;
    const c = await ctx.db.query("open_cases").withIndex("by_change_serial", (q) => q.eq("change_serial", s)).first();
    if (c) return c;
    const back = await ctx.db.query("place_changes").withIndex("by_serial", (q) => q.eq("change_serial", s)).unique();
    serial = back?.revises;
  }
  return null;
}

// a case linked to a place change is screened with its change's checks too:
// a missing change, or a C8 or C9 that is not a pass, holds it
async function screenWithLinked(ctx: QueryCtx | MutationCtx, c: Doc<"open_cases">, record: OpenCaseRecord): Promise<{ version: string; outcome: string; codes: string[] }> {
  const screened = screenOpenCase(record, screenPolicy());
  if (c.change_serial === undefined) return screened;
  const s = c.change_serial;
  const change = await ctx.db.query("place_changes").withIndex("by_serial", (q) => q.eq("change_serial", s)).unique();
  const codes = new Set<string>([...screened.codes, ...changeCheckHolds(change?.checklist)]);
  return { version: screened.version, outcome: codes.size ? "held" : "public", codes: HOLD_CODES.filter((x) => codes.has(x)) as string[] };
}

// the proposal's personal-details (C8) and location-sensitivity (C9) checks:
// a hold for each that is not a pass, a missing one included
export function changeCheckHolds(checklist: readonly { check: string; result: string }[] | undefined): string[] {
  const result = (id: string) => (checklist ?? []).find((c) => c.check === id)?.result;
  const out: string[] = [];
  if (result("C8") !== "pass") out.push("private_home");
  if (result("C9") !== "pass") out.push("sensitivity_private");
  return out;
}

// the author edits a case's structured fields; the screen runs again
export const edit = mutation({
  args: {
    caseId: v.string(),
    name: v.optional(v.string()),
    tradition: v.optional(v.string()),
    areaLabel: v.optional(v.string()),
    venueType: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const who = await caller(ctx);
    if (!who) throw new Error("Sign in to change your nomination.");
    const c = await caseOrThrow(ctx, args.caseId);
    if (c.nominator_key !== who.key) throw new Error("Only the nominator changes a nomination.");
    if (c.state === "settled" || c.state === "hidden") throw new Error("A reviewer is looking at this place, so it cannot be changed now.");
    assertName("name", args.name, 200);
    assertName("area", args.areaLabel, 120);
    const next = { ...c, ...(args.name !== undefined ? { name: args.name.trim() } : {}), ...(args.tradition !== undefined ? { tradition: args.tradition } : {}), ...(args.areaLabel !== undefined ? { area_label: args.areaLabel.trim() } : {}), ...(args.venueType !== undefined ? { venue_type: args.venueType } : {}) };
    const now = Date.now();
    const screen = await screenWithLinked(ctx, c, asRecord(next));
    // a held case stays held until a reviewer settles or restores it (fail
    // closed): an edit never moves a case onto the layer
    const placed = c.state === "held" ? { state: "held" as const, hold: c.hold ?? "screen" } : await stateAfterScreen(ctx, screen.outcome, c.nominator_key, c._id);
    await ctx.db.patch(c._id, {
      name: next.name,
      tradition: next.tradition,
      ...(next.area_label ? { area_label: next.area_label } : {}),
      ...(next.venue_type ? { venue_type: next.venue_type } : {}),
      screen: { ...screen, at: now },
      state: placed.state,
      hold: placed.hold,
      updated_at: now,
    });
    return { case_id: args.caseId, status: STATUS_WORDS[placed.state] };
  },
});

async function caseOrThrow(ctx: QueryCtx | MutationCtx, caseId: string): Promise<Doc<"open_cases">> {
  const m = /^oc-([1-9][0-9]{0,9})$/.exec(caseId);
  if (!m) throw new Error("The case identifier is malformed.");
  const c = await ctx.db.query("open_cases").withIndex("by_serial", (q) => q.eq("case_serial", Number(m[1]))).unique();
  if (!c) throw new Error(`No open case ${caseId}.`);
  return c;
}

// the caller's own cases and what is happening to each
export const mine = query({
  args: {},
  handler: async (ctx) => {
    const who = await caller(ctx);
    if (!who) return { cases: [] };
    const rows = await ctx.db.query("open_cases").withIndex("by_nominator_state", (q) => q.eq("nominator_key", who.key)).take(200);
    return {
      cases: rows.map((c) => ({
        case_id: `oc-${c.case_serial}`,
        name: c.name,
        state: c.state,
        status: STATUS_WORDS[c.state],
        ...(STATUS_NEXT[c.state] ? { next: STATUS_NEXT[c.state] } : {}),
        ...(c.helps_case_serial ? { helps_case: `oc-${c.helps_case_serial}` } : {}),
      })),
    };
  },
});

// every case the public may see now, as the public sees it, and the epoch:
// a digest of all of them under the screen's version. any change to what is
// public (an applied request, a withholding edit, a report, a decision on a
// linked change, a new screen version) changes the epoch, so a browser that
// holds an older one fetches again and closes or redraws what changed
async function publicWorld(ctx: QueryCtx): Promise<{ cases: Record<string, unknown>[]; epoch: string }> {
  const requests = await appliedRequests(ctx);
  const rows = await ctx.db.query("open_cases").withIndex("by_state", (q) => q.eq("state", "open")).take(SCAN_LIMIT);
  const cases: Record<string, unknown>[] = [];
  const linked: boolean[] = [];
  for (const c of rows) {
    const still = await changeStillOpen(ctx, c);
    linked.push(still);
    const shown = publicCase(asRecord(c), requests, screenPolicy());
    if (!shown || !still) continue;
    cases.push(shown);
  }
  cases.sort((a, b) => String(a.case_id).localeCompare(String(b.case_id), "en", { numeric: true }));
  return { cases, epoch: epochOf(rows, linked, requests) };
}

// the epoch from what the public projection is made of, not from the
// projection itself: each open case's stored row as it stands and whether
// its linked change is still open, the applied requests, the screen's
// version and its policy. any change to a stored case, by a mutation or by
// hand, moves the epoch; a change that leaves the public cases as they were
// may move it too, which costs a browser one extra read. a freshness check
// then reads the open cases' index and their linked changes without
// screening or projecting any of them (and Convex serves the query from its
// cache until one of those rows changes)
function epochOf(rows: Doc<"open_cases">[], linked: boolean[], requests: CommunityRequest[]): string {
  const parts = rows.map((c, i) => `${linked[i] ? 1 : 0}${JSON.stringify(c)}`).sort();
  const asked = requests.map((r) => `${r.kind}:${r.case_serial ?? ""}:${r.source_ref ?? ""}`).sort();
  return `${OPEN_CASE_SCREEN_VERSION}:${sha256([screenPolicy().unknown_venue, parts.join(","), asked.join(",")].join("|")).slice(0, 16)}`;
}

async function epochNow(ctx: QueryCtx): Promise<string> {
  const requests = await appliedRequests(ctx);
  const rows = await ctx.db.query("open_cases").withIndex("by_state", (q) => q.eq("state", "open")).take(SCAN_LIMIT);
  const linked: boolean[] = [];
  for (const c of rows) linked.push(await changeStillOpen(ctx, c));
  return epochOf(rows, linked, requests);
}

// the epoch alone, for a browser to ask cheaply whether what it holds is current
export const epoch = query({
  args: {},
  handler: async (ctx) => {
    return { screen_version: OPEN_CASE_SCREEN_VERSION, epoch: await epochNow(ctx) };
  },
});

// the public layer: unauthenticated, bounded, allowed keys only
export const inBounds = query({
  args: { west: v.number(), south: v.number(), east: v.number(), north: v.number() },
  handler: async (ctx, args) => {
    const { west, south, east, north } = args;
    if (![west, south, east, north].every(Number.isFinite) || south > north || south < -90 || north > 90 || west < -180 || east > 180) throw new Error("The bounds are malformed.");
    const within = (p: { lat: number; lon: number }) => p.lat >= south && p.lat <= north && (west <= east ? p.lon >= west && p.lon <= east : p.lon >= west || p.lon <= east);
    const world = await publicWorld(ctx);
    const cases = world.cases.filter((c) => within(c.centre as { lat: number; lon: number })).slice(0, PUBLIC_LIMIT);
    return { screen_version: OPEN_CASE_SCREEN_VERSION, epoch: world.epoch, cases };
  },
});

// "report this": signed in, the case is hidden pending review in the same
// transaction; signed out, the report only queues
export const report = mutation({
  args: { caseId: v.string(), reason: v.string() },
  handler: async (ctx, args) => {
    if (!(REPORT_REASONS as readonly string[]).includes(args.reason)) throw new Error("Choose one of the listed reasons.");
    const who = await caller(ctx);
    if (who) await intakeRateLimiter.limit(ctx, "reportPerAccount", { key: who.key, throws: true });
    await intakeRateLimiter.limit(ctx, "reportGlobal", { throws: true });
    const c = await caseOrThrow(ctx, args.caseId);
    const now = Date.now();
    await ctx.db.insert("open_case_reports", { case_serial: c.case_serial, ...(who ? { reporter_key: who.key } : {}), signed_in: !!who, reason: args.reason, state: "queued", created_at: now });
    if (who && c.state === "open") await ctx.db.patch(c._id, { state: "hidden", updated_at: now });
    return { hidden: !!who && (c.state === "open" || c.state === "hidden"), queued: true };
  },
});

// a community asks the project to mask, jitter or remove a place: queued
// until a reviewer applies it
export const requestChange = mutation({
  args: { caseId: v.string(), kind: v.union(v.literal("mask"), v.literal("jitter"), v.literal("remove")) },
  handler: async (ctx, args) => {
    const who = await caller(ctx);
    await intakeRateLimiter.limit(ctx, "communityRequestGlobal", { throws: true });
    const c = await caseOrThrow(ctx, args.caseId);
    await ctx.db.insert("open_case_requests", { case_serial: c.case_serial, ...(c.source_ref ? { source_ref: c.source_ref } : {}), kind: args.kind, ...(who ? { requester_key: who.key } : {}), state: "queued", created_at: Date.now() });
    return { queued: true };
  },
});

// a reviewer applies or declines a community request; an applied request
// holds on every path (the query, the import and both exports)
export const applyRequest = mutation({
  args: { requestId: v.id("open_case_requests"), apply: v.boolean() },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx, DECIDERS);
    const r = await ctx.db.get(args.requestId);
    if (!r || r.state !== "queued") throw new Error("That request is not waiting.");
    await ctx.db.patch(r._id, { state: args.apply ? "applied" : "declined", decided: { by: user._id, at: Date.now() } });
    return { state: args.apply ? "applied" : "declined" };
  },
});

// a reviewer settles a case (it leaves the layer), restores a hidden or held
// case to the layer after review, or holds it for a reviewer
export const settle = mutation({
  args: { caseId: v.string(), outcome: v.union(v.literal("confirmed"), v.literal("declined"), v.literal("withdrawn"), v.literal("restore"), v.literal("hold")) },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx, DECIDERS);
    const c = await caseOrThrow(ctx, args.caseId);
    const now = Date.now();
    if (args.outcome === "restore") {
      // the screen still decides, with a linked change's C8 and C9: a
      // restored case either holds stays held
      const screen = await screenWithLinked(ctx, c, asRecord(c));
      await ctx.db.patch(c._id, { screen: { ...screen, at: now }, state: screen.outcome === "public" ? "open" : "held", hold: screen.outcome === "public" ? undefined : "screen", updated_at: now });
    } else if (args.outcome === "hold") {
      await ctx.db.patch(c._id, { state: "held", hold: "reviewer", updated_at: now });
    } else {
      await ctx.db.patch(c._id, { state: "settled", settled: { outcome: args.outcome, by: user._id, at: now }, updated_at: now });
    }
    for (const r of await ctx.db.query("open_case_reports").withIndex("by_case", (q) => q.eq("case_serial", c.case_serial)).collect()) {
      if (r.state === "queued") await ctx.db.patch(r._id, { state: "resolved", resolved: { outcome: args.outcome, by: user._id, at: now } });
    }
    return { case_id: args.caseId };
  },
});

// what waits for a reviewer: held and hidden cases, queued reports and requests
export const reviewQueue = query({
  args: {},
  handler: async (ctx) => {
    await requireUser(ctx, DECIDERS);
    const held = await ctx.db.query("open_cases").withIndex("by_state", (q) => q.eq("state", "held")).take(200);
    const hidden = await ctx.db.query("open_cases").withIndex("by_state", (q) => q.eq("state", "hidden")).take(200);
    const reports = await ctx.db.query("open_case_reports").withIndex("by_state", (q) => q.eq("state", "queued")).take(200);
    const requests = await ctx.db.query("open_case_requests").withIndex("by_state", (q) => q.eq("state", "queued")).take(200);
    const row = (c: Doc<"open_cases">) => ({ case_id: `oc-${c.case_serial}`, name: c.name, state: c.state, hold: c.hold ?? null, screen: c.screen, origin: c.origin, location_precision: c.location_precision });
    return { held: held.map(row), hidden: hidden.map(row), reports: reports.map((r) => ({ case_id: `oc-${r.case_serial}`, reason: r.reason, signed_in: r.signed_in, at: r.created_at })), requests: requests.map((r) => ({ request_id: r._id, case_id: r.case_serial ? `oc-${r.case_serial}` : null, kind: r.kind, at: r.created_at })) };
  },
});

// leads from a source the project read (tools/open-cases/import.mjs, whose
// planned calls this takes as they are): the service account only, the
// screen first, and a source reference a community asked to remove is held.
// no geocoding: an area case sits at its area's point; a street case at its
// area's point or at a street centroid from street geometry the project holds
const PLACEMENT_METHODS: Record<string, readonly string[]> = { exact: ["source"], area: ["area_point"], street: ["area_point", "street_centroid"] };
export const importLeads = mutation({
  args: {
    source_id: v.string(),
    cases: v.array(v.object({
      source_ref: v.string(),
      name: v.string(),
      area_label: v.optional(v.union(v.string(), v.null())),
      tradition: v.string(),
      country_code: v.string(),
      location: point,
      location_precision: v.union(v.literal("exact"), v.literal("street"), v.literal("area")),
      radius_m: v.number(),
      placement: v.object({ method: v.string(), by: v.string(), at: v.string(), source: v.string(), street_source: v.optional(v.string()) }),
      venue_type: v.optional(v.union(v.string(), v.null())),
      // a missing withholding flag is accepted here and held by the screen
      source_withholds: v.optional(v.union(v.boolean(), v.null())),
      sensitivity_queue: v.optional(v.union(v.string(), v.null())),
      worship_prohibited: v.optional(v.union(v.boolean(), v.null())),
      reasons: v.array(v.string()),
      // the lead's rating: only yes or probably is admitted (an unrated or
      // unclear lead is refused, as the import tool refuses it)
      rating: v.optional(v.union(v.string(), v.null())),
      // the import's status indicator; a historic case is at area precision only
      status: v.union(v.literal("unverified"), v.literal("uncertain"), v.literal("historic")),
      // a key from the credit table; no free text or address
      credit: v.object({ kind: v.literal("source"), key: v.string() }),
    })),
  },
  handler: async (ctx, args) => {
    // the load is enabled on the preview deployment only, by its environment
    // (OPEN_CASE_IMPORT_ENABLED=1, set there and on the kit's loopback backend)
    if (process.env.OPEN_CASE_IMPORT_ENABLED !== "1") throw new Error("Open-case import is not enabled on this deployment.");
    await requireUser(ctx, SERVICE);
    for (const r of args.cases) if (!SOURCE_CREDIT_KEYS.includes(r.credit.key)) throw new Error("A credit names no key in the credit table.");
    // refused, as the import tool refuses it: the whole call writes nothing
    for (const r of args.cases) if (r.rating !== "yes" && r.rating !== "probably") throw new Error("A lead rated neither yes nor probably is refused.");
    for (const r of args.cases) if (r.status === "historic" && r.location_precision !== "area") throw new Error("A historic case is at area precision only.");
    if (!/^[A-Za-z0-9_.:-]{3,120}$/.test(args.source_id)) throw new Error("The source identifier is malformed.");
    if (args.cases.length < 1 || args.cases.length > IMPORT_ROWS) throw new Error(`An import call carries between 1 and ${IMPORT_ROWS} cases.`);
    const requests = await appliedRequests(ctx);
    const results: { source_ref: string; case_id: string; outcome: string; codes: string[]; repeated: boolean }[] = [];
    for (const r of args.cases) {
      if (!/^[A-Za-z0-9_.:/-]{1,200}$/.test(r.source_ref)) throw new Error("A source reference is malformed.");
      if (!Number.isFinite(r.radius_m) || r.radius_m < 0 || r.radius_m > 50000) throw new Error("A radius is out of range.");
      const submissionKey = `import:${args.source_id}:${r.source_ref}`;
      const repeat = await ctx.db.query("open_cases").withIndex("by_submission_key", (q) => q.eq("submission_key", submissionKey)).unique();
      if (repeat) {
        results.push({ source_ref: r.source_ref, case_id: `oc-${repeat.case_serial}`, outcome: repeat.screen.outcome, codes: repeat.screen.codes, repeated: true });
        continue;
      }
      const now = Date.now();
      const input = { name: r.name.trim(), area_label: r.area_label?.trim() || null, tradition: r.tradition, country_code: r.country_code.trim().toUpperCase(), location_precision: r.location_precision, venue_type: r.venue_type ?? null, source_withholds: r.source_withholds ?? null, sensitivity_queue: r.sensitivity_queue ?? null, worship_prohibited: r.worship_prohibited ?? null };
      const screen = screenOpenCase(input, screenPolicy());
      // a placement method that does not suit the precision, or an area or
      // street case with no radius, cannot be classified: held
      const placedBy = (PLACEMENT_METHODS[r.location_precision] ?? []).includes(r.placement?.method) && (r.location_precision === "exact" || r.radius_m > 0);
      const removed = requests.some((q) => q.kind === "remove" && q.source_ref === r.source_ref);
      const outcome = removed || !placedBy ? "held" : screen.outcome;
      const codes = [...screen.codes, ...(!placedBy && !screen.codes.includes("unclassifiable") ? ["unclassifiable"] : []), ...(removed ? ["community_removed"] : [])];
      const placedAt = Date.parse(r.placement.at);
      const serial = await nextSerial(ctx);
      await ctx.db.insert("open_cases", {
        case_serial: serial,
        origin: "lead",
        submission_key: submissionKey,
        name: input.name,
        ...(input.area_label ? { area_label: input.area_label } : {}),
        tradition: input.tradition,
        country_code: input.country_code,
        location: r.location,
        location_precision: r.location_precision,
        radius_m: r.location_precision === "exact" ? 0 : r.radius_m,
        placement: { method: r.placement.method, by: r.placement.by.slice(0, 80), at: Number.isFinite(placedAt) ? placedAt : now, source: r.placement.source.slice(0, 200), ...(r.placement.street_source ? { street_source: r.placement.street_source.slice(0, 200) } : {}) },
        ...(r.venue_type ? { venue_type: r.venue_type } : {}),
        ...(typeof r.source_withholds === "boolean" ? { source_withholds: r.source_withholds } : {}),
        ...(r.sensitivity_queue ? { sensitivity_queue: r.sensitivity_queue } : {}),
        ...(typeof r.worship_prohibited === "boolean" ? { worship_prohibited: r.worship_prohibited } : {}),
        source_ref: r.source_ref,
        reasons: reasonsFor("lead", r.location_precision, r.reasons),
        status: r.status,
        credit: { kind: "source", key: r.credit.key },
        screen: { version: screen.version, outcome, codes, at: now },
        state: outcome === "public" ? "open" : "held",
        ...(outcome === "public" ? {} : { hold: removed ? "community_removed" : "screen" }),
        created_at: now,
        updated_at: now,
      });
      results.push({ source_ref: r.source_ref, case_id: `oc-${serial}`, outcome, codes, repeated: false });
    }
    return { results };
  },
});

// open cases in an export (docs/development/open-cases.md, section 6): the
// default analysis scope carries none; the full scope carries each case that
// passes the current screen and no community removal, marked "open_case".
// kept here, beside the screen, so the frozen-export module's harness does
// not load the screen's country tables
export const exportRows = query({
  args: { scope: v.optional(v.union(v.literal("analysis"), v.literal("full"))) },
  handler: async (ctx, args) => {
    await requireUser(ctx, ["reviewer", "pi", "curator", "admin"]);
    const scope = args.scope ?? "analysis";
    if (scope === "analysis") return { scope, rows: [] };
    const cases = await ctx.db.query("open_cases").withIndex("by_state", (q) => q.eq("state", "open")).take(SCAN_LIMIT);
    const live: Doc<"open_cases">[] = [];
    for (const c of cases) if (await changeStillOpen(ctx, c)) live.push(c);
    return { scope, rows: openCaseExportRows(live.map(asRecord), await appliedRequests(ctx), scope, screenPolicy()) };
  },
});
