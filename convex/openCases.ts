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
import { AREA_RADIUS_M, OPEN_CASE_SCREEN_VERSION, openCaseExportRows, publicCase, screenOpenCase, type CommunityRequest, type OpenCaseRecord } from "./lib/openCaseScreen";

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
  },
  handler: async (ctx, args) => {
    const who = await caller(ctx);
    if (!who) throw new Error("Sign in to nominate a place.");
    if (!/^[A-Za-z0-9_-]{8,80}$/.test(args.clientSubmissionId)) throw new Error("The submission identifier is malformed.");
    assertName("name", args.name, 200);
    assertName("area", args.areaLabel, 120);
    const submissionKey = `${who.key}:${args.clientSubmissionId}`;
    const repeat = await ctx.db.query("open_cases").withIndex("by_submission_key", (q) => q.eq("submission_key", submissionKey)).unique();
    if (repeat) return { case_id: `oc-${repeat.case_serial}`, status: STATUS_WORDS[repeat.state], repeated: true };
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
    const screen = screenOpenCase(input);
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
      source_withholds: false,
      sensitivity_queue: "none",
      worship_prohibited: false,
      reasons: reasonsFor("nomination", args.locationPrecision),
      credit: { kind: args.creditKind, label: args.creditKind === "contributor" ? "a contributor" : null },
      screen: { version: screen.version, outcome, codes, at: now },
      state: placed.state,
      ...(placed.hold ? { hold: placed.hold } : {}),
      created_at: now,
      updated_at: now,
    });
    return { case_id: `oc-${serial}`, status: STATUS_WORDS[placed.state], repeated: false };
  },
});

// a nomination by an invited account through placeChanges.propose: the new
// place's change becomes an open case under the same screen
export async function openCaseForChange(ctx: MutationCtx, user: Doc<"users">, row: Doc<"place_changes">): Promise<void> {
  if (!row.location || !row.country_code) return;
  const existing = await ctx.db.query("open_cases").withIndex("by_change_serial", (q) => q.eq("change_serial", row.change_serial)).first();
  if (existing) return;
  const now = Date.now();
  const tradition = row.proposal.find((p) => p.facet === "tradition")?.value ?? "unknown";
  const input = { name: (row.place_label ?? "").trim(), area_label: null, tradition, country_code: row.country_code, location_precision: "exact", venue_type: null, source_withholds: false, sensitivity_queue: "none", worship_prohibited: false };
  const screen = screenOpenCase(input);
  const key = `user:${String(user._id)}`;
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
    credit: { kind: "contributor", label: "a contributor" },
    screen: { ...screen, at: now },
    state: placed.state,
    ...(placed.hold ? { hold: placed.hold } : {}),
    created_at: now,
    updated_at: now,
  });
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
    const screen = screenOpenCase(next);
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
    return { cases: rows.map((c) => ({ case_id: `oc-${c.case_serial}`, name: c.name, state: c.state, status: STATUS_WORDS[c.state] })) };
  },
});

// the public layer: unauthenticated, bounded, allowed keys only
export const inBounds = query({
  args: { west: v.number(), south: v.number(), east: v.number(), north: v.number() },
  handler: async (ctx, args) => {
    const { west, south, east, north } = args;
    if (![west, south, east, north].every(Number.isFinite) || south > north || south < -90 || north > 90 || west < -180 || east > 180) throw new Error("The bounds are malformed.");
    const within = (p: { lat: number; lon: number }) => p.lat >= south && p.lat <= north && (west <= east ? p.lon >= west && p.lon <= east : p.lon >= west || p.lon <= east);
    const requests = await appliedRequests(ctx);
    const rows = await ctx.db.query("open_cases").withIndex("by_state", (q) => q.eq("state", "open")).take(SCAN_LIMIT);
    const cases: Record<string, unknown>[] = [];
    for (const c of rows) {
      if (cases.length >= PUBLIC_LIMIT) break;
      const shown = publicCase(asRecord(c), requests);
      if (!shown || !within(shown.centre as { lat: number; lon: number })) continue;
      if (!(await changeStillOpen(ctx, c))) continue;
      cases.push(shown);
    }
    return { screen_version: OPEN_CASE_SCREEN_VERSION, cases };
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
      // the screen still decides: a restored case it holds stays held
      const screen = screenOpenCase(asRecord(c));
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

// leads from a source the project read (tools/open-cases/import.mjs): the
// service account only, the screen first, and a source reference a
// community asked to remove is held
export const importLeads = mutation({
  args: {
    importBatchId: v.string(),
    rows: v.array(v.object({
      clientRowId: v.string(),
      sourceRef: v.string(),
      name: v.string(),
      areaLabel: v.optional(v.string()),
      tradition: v.string(),
      countryCode: v.string(),
      location: point,
      locationPrecision: precision,
      radiusM: v.number(),
      venueType: v.optional(v.string()),
      sourceWithholds: v.boolean(),
      sensitivityQueue: v.optional(v.string()),
      worshipProhibited: v.boolean(),
      reasons: v.array(v.string()),
      creditLabel: v.string(),
    })),
  },
  handler: async (ctx, args) => {
    await requireUser(ctx, SERVICE);
    if (!/^[A-Za-z0-9_.:-]{3,120}$/.test(args.importBatchId)) throw new Error("The import batch identifier is malformed.");
    if (args.rows.length < 1 || args.rows.length > IMPORT_ROWS) throw new Error(`An import call carries between 1 and ${IMPORT_ROWS} rows.`);
    const requests = await appliedRequests(ctx);
    const results: { clientRowId: string; case_id: string; outcome: string; codes: string[]; repeated: boolean }[] = [];
    for (const r of args.rows) {
      if (!/^[A-Za-z0-9_.:-]{1,120}$/.test(r.clientRowId) || !/^[A-Za-z0-9_.:/-]{1,200}$/.test(r.sourceRef)) throw new Error("A row identifier or source reference is malformed.");
      if (!Number.isFinite(r.radiusM) || r.radiusM < 0 || r.radiusM > 50000) throw new Error("A radius is out of range.");
      const submissionKey = `import:${args.importBatchId}:${r.clientRowId}`;
      const repeat = await ctx.db.query("open_cases").withIndex("by_submission_key", (q) => q.eq("submission_key", submissionKey)).unique();
      if (repeat) {
        results.push({ clientRowId: r.clientRowId, case_id: `oc-${repeat.case_serial}`, outcome: repeat.screen.outcome, codes: repeat.screen.codes, repeated: true });
        continue;
      }
      const now = Date.now();
      const input = { name: r.name.trim(), area_label: r.areaLabel?.trim() || null, tradition: r.tradition, country_code: r.countryCode.trim().toUpperCase(), location_precision: r.locationPrecision, venue_type: r.venueType ?? null, source_withholds: r.sourceWithholds, sensitivity_queue: r.sensitivityQueue ?? "none", worship_prohibited: r.worshipProhibited };
      const screen = screenOpenCase(input);
      const removed = requests.some((q) => q.kind === "remove" && q.source_ref === r.sourceRef);
      const outcome = removed ? "held" : screen.outcome;
      const codes = removed ? [...screen.codes, "community_removed"] : screen.codes;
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
        location_precision: r.locationPrecision,
        radius_m: r.locationPrecision === "exact" ? 0 : r.radiusM,
        placement: { method: r.locationPrecision === "area" ? "area_frame_centre" : "source", by: "import", at: now, source: r.sourceRef },
        ...(r.venueType ? { venue_type: r.venueType } : {}),
        source_withholds: r.sourceWithholds,
        ...(r.sensitivityQueue ? { sensitivity_queue: r.sensitivityQueue } : {}),
        worship_prohibited: r.worshipProhibited,
        source_ref: r.sourceRef,
        reasons: reasonsFor("lead", r.locationPrecision, r.reasons),
        credit: { kind: "source", label: r.creditLabel.slice(0, 120) },
        screen: { version: screen.version, outcome, codes, at: now },
        state: outcome === "public" ? "open" : "held",
        ...(outcome === "public" ? {} : { hold: removed ? "community_removed" : "screen" }),
        created_at: now,
        updated_at: now,
      });
      results.push({ clientRowId: r.clientRowId, case_id: `oc-${serial}`, outcome, codes, repeated: false });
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
    return { scope, rows: openCaseExportRows(live.map(asRecord), await appliedRequests(ctx), scope) };
  },
});
