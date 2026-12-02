import { submitOccupanciesResult } from "./lib/submissionReceiptModel";
export { submitOccupanciesResult } from "./lib/submissionReceiptModel";
// occupancy lane (docs/development/occupancy-build-brief-2026-09-02.md):
// ras record where and when a place of worship was used; the server
// derives per-census-year presence and location as proposals; reviewers
// confirm, override, or reject each year, with an append-only trail. only
// a reviewer action writes into the observed vocabulary on the parent
// draft (target_year_statuses + target_year_basis).
import { v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import { mutation, query } from "./_generated/server";
import { assertOwnsOrCanReview, canReview, chooseActorRole, requireUser, type ProjectRole } from "./lib/auth";
import { dateFloorYear, targetYearsOrEmpty } from "./lib/countryYears";
import { isFirstSubmission } from "./lib/firstSubmission";
import { assertEvidenceDraftDates } from "./lib/limits";
import { isHistoricalClaimParentContract } from "./lib/historicalClaims";
import { assertConfirmers, confirmationsFor, confirmersForRoles } from "./lib/partialDates";
import {
  assertChainAgreesWithPeriods,
  assertFunctionChain,
  chainDateText,
  compileChain,
  deriveFunctions,
  FUNCTION_DERIVATION_VERSION,
  functionChainInputsHash,
  stateLabel,
  type ChainDateInput,
  type FunctionChainInput,
} from "./lib/functionChain";
import {
  assertClientContextLimit,
  assertMaxString,
  MEDIUM_TEXT_MAX,
  SHORT_TEXT_MAX,
  TASK_REASON_MAX,
} from "./lib/limits";
import {
  assertOccupancySet,
  bridgeableGaps,
  deriveLocations,
  derivePresence,
  endPrecision,
  namedLinkIds,
  functionChainContextFor,
  OCCUPANCY_CONTRACT_V2,
  OCCUPANCY_DERIVATION_VERSION,
  OCCUPANCY_DERIVATION_VERSION_V4,
  occupancyInputsHash,
  occupancyInputsHashV3,
  PROPOSED_RULES_V4,
  occupancyReferenceDate,
  periodsOverlap,
  presenceConflicts,
  resolveLocation,
  segmentBounds,
  segmentClass,
  startPrecision,
  type DerivedPresence,
  type OccupancyLinkAttributes,
  type OccupancySegment,
  type OccupancySegmentInput,
} from "./lib/occupancies";
import { currentDefinitionStamp, DECISION_DEFAULTS, v1WritesRefused } from "./lib/definitionRules";
import type { ActiveBridge } from "./lib/portalContracts";
import { intakeRateLimiter } from "./lib/rateLimits";
import { assertRapidSubmissionId } from "./lib/rapidEntry";
import { appendTaskEvent } from "./lib/taskEvents";
import { recordEvidenceVersion, recordHeadChange } from "./evidenceVersions";
import {
  derivedStateEventDoc,
  derivedTargetYearFunctionDoc,
  derivedTargetYearStateDoc,
  derivedYearLocationDoc,
  occupancyBridgeDoc,
  occupancyLinkDoc,
  siteOccupancyDoc,
} from "./lib/validators";
import {
  assignLinkCommunityArgs,
  derivedPresenceStatus,
  derivedUseLevel,
  functionChainInput,
  occupancyLinkInput,
  occupancySegmentInput,
  recordBridgeArgs,
} from "./model";
import type { Infer } from "convex/values";

type DerivedUseLevel = Infer<typeof derivedUseLevel>;
type DerivedPresenceStatus = Infer<typeof derivedPresenceStatus>;

const ACTIVE_HISTORY_STATUSES = new Set(["needs_review", "unresolved_note", "changes_requested"]);
const DECISION_NOTE_MIN = 8;
const CONFLICT_CHECK_ID = "lifespan_conflicts_observation";

const occupancyClientContext = v.object({
  portal_version: v.optional(v.string()),
});

async function getTaskOrThrow(ctx: QueryCtx | MutationCtx, taskId: string): Promise<Doc<"tasks">> {
  const task = await ctx.db
    .query("tasks")
    .withIndex("by_task_id", (q) => q.eq("task_id", taskId))
    .unique();
  if (task === null) {
    throw new Error("The selected task is no longer available. Refresh the portal and try again.");
  }
  return task;
}

async function getParentEvidenceOrThrow(
  ctx: QueryCtx | MutationCtx,
  evidenceDraftId: string,
): Promise<Doc<"evidence_drafts">> {
  const draft = await ctx.db
    .query("evidence_drafts")
    .withIndex("by_evidence_draft_id", (q) => q.eq("evidence_draft_id", evidenceDraftId))
    .unique();
  if (draft === null) {
    throw new Error("The parent evidence record is no longer available. Refresh the portal and try again.");
  }
  return draft;
}

export function taskPoint(task: Doc<"tasks">): { latitude: number; longitude: number } {
  const coordinates = (task.geometry as { coordinates?: unknown } | undefined)?.coordinates;
  if (!Array.isArray(coordinates) || coordinates.length < 2) {
    throw new Error("This task has no usable point, so periods cannot be located against it.");
  }
  return { latitude: Number(coordinates[1]), longitude: Number(coordinates[0]) };
}

export function taskTargetYears(task: Doc<"tasks">): number[] {
  return task.target_years && task.target_years.length > 0
    ? task.target_years
    : targetYearsOrEmpty(task.country_code);
}

// the derivation input shape of a stored row
export function segmentOf(row: Doc<"site_occupancies">): OccupancySegment {
  return {
    contract_version: row.contract_version,
    ...(row.link_id !== undefined ? { link_id: row.link_id } : {}),
    ...(row.card_kind !== undefined ? { card_kind: row.card_kind } : {}),
    ...(row.occurrence !== undefined ? { occurrence: row.occurrence } : {}),
    ...(row.established_basis !== undefined ? { established_basis: row.established_basis } : {}),
    ...(row.coverage !== undefined ? { coverage: row.coverage } : {}),
    ...(row.source_kind !== undefined ? { source_kind: row.source_kind } : {}),
    source_title: row.source_title,
    ...(row.source_reference !== undefined ? { source_reference: row.source_reference } : {}),
    occupancy_id: row.occupancy_id,
    segment_index: row.segment_index,
    start_mode: row.start_mode,
    start_date: row.start_date,
    start_not_earlier_than: row.start_not_earlier_than,
    start_not_later_than: row.start_not_later_than,
    start_basis: row.start_basis,
    end_mode: row.end_mode,
    end_date: row.end_date,
    end_not_earlier_than: row.end_not_earlier_than,
    end_not_later_than: row.end_not_later_than,
    end_basis: row.end_basis,
    end_reason: row.end_reason,
    still_active_asof: row.still_active_asof,
    use_frequency: row.use_frequency,
    latitude: row.latitude,
    longitude: row.longitude,
    location_mode: row.location_mode,
    location_basis: row.location_basis,
    uncertainty_radius_m: row.uncertainty_radius_m,
  };
}

export async function activeOccupancies(ctx: QueryCtx | MutationCtx, parentEvidenceDraftId: string): Promise<Doc<"site_occupancies">[]> {
  const rows = await ctx.db
    .query("site_occupancies")
    .withIndex("by_parent_status_and_segment", (q) =>
      q.eq("parent_evidence_draft_id", parentEvidenceDraftId).eq("claim_status", "submitted"),
    )
    .take(21);
  if (rows.length > 20) {
    throw new Error("This evidence record has more than 20 active periods. Ask JB to repair the duplicate active set before continuing.");
  }
  return rows.sort((a, b) => a.segment_index - b.segment_index);
}

async function presenceRows(ctx: QueryCtx | MutationCtx, parentEvidenceDraftId: string): Promise<Doc<"derived_target_year_states">[]> {
  return await ctx.db
    .query("derived_target_year_states")
    .withIndex("by_parent_evidence_draft_id", (q) => q.eq("parent_evidence_draft_id", parentEvidenceDraftId))
    .collect();
}

async function locationRows(ctx: QueryCtx | MutationCtx, parentEvidenceDraftId: string): Promise<Doc<"derived_year_locations">[]> {
  return await ctx.db
    .query("derived_year_locations")
    .withIndex("by_parent_evidence_draft_id", (q) => q.eq("parent_evidence_draft_id", parentEvidenceDraftId))
    .collect();
}

async function functionRows(ctx: QueryCtx | MutationCtx, parentEvidenceDraftId: string): Promise<Doc<"derived_target_year_functions">[]> {
  return await ctx.db
    .query("derived_target_year_functions")
    .withIndex("by_parent_evidence_draft_id", (q) => q.eq("parent_evidence_draft_id", parentEvidenceDraftId))
    .collect();
}

function snapshotFunction(row: Doc<"derived_target_year_functions"> | null) {
  if (row === null) return null;
  return {
    derived_status: row.derived_status,
    label: row.label ?? null,
    candidate_labels: row.candidate_labels,
    rule_id: row.rule_id,
    review_state: row.review_state,
    override_label: row.override_label ?? null,
    inputs_hash: row.inputs_hash,
  };
}

// the parent's per-year use levels after one year is written or cleared
function useLevelsAfter(
  parent: Doc<"evidence_drafts">,
  year: number,
  level: DerivedUseLevel | undefined,
): Record<string, DerivedUseLevel> {
  const next = { ...((parent.target_year_use_levels ?? {}) as Record<string, DerivedUseLevel>) };
  if (level === undefined) delete next[String(year)];
  else next[String(year)] = level;
  return next;
}

function snapshotPresence(row: Doc<"derived_target_year_states"> | null) {
  if (row === null) return null;
  return {
    derived_status: row.derived_status,
    rule_id: row.rule_id,
    use_level: row.use_level ?? null,
    review_state: row.review_state,
    override_status: row.override_status ?? null,
    inputs_hash: row.inputs_hash,
  };
}

function snapshotLocations(rows: Doc<"derived_year_locations">[]) {
  return rows.map((row) => ({
    occupancy_id: row.occupancy_id,
    rule_id: row.rule_id,
    location_status: row.location_status,
    review_state: row.review_state,
    latitude: row.override_latitude ?? row.latitude,
    longitude: row.override_longitude ?? row.longitude,
    uncertainty_radius_m: row.override_uncertainty_radius_m ?? row.uncertainty_radius_m ?? null,
  }));
}

async function appendDerivedEvent(
  ctx: MutationCtx,
  args: {
    taskId: string;
    parentEvidenceDraftId: string;
    targetYear: number;
    action: "derived" | "invalidated" | "confirmed" | "overridden" | "rejected";
    derivation?: "presence" | "function";
    actorUserId: Id<"users">;
    actorRole: string;
    before?: unknown;
    after?: unknown;
    note?: string;
    now: number;
  },
): Promise<void> {
  await ctx.db.insert("derived_state_events", {
    event_id: `${args.parentEvidenceDraftId}:${args.derivation === "function" ? "function:" : ""}${args.targetYear}:${args.action}:${args.now}:${args.actorUserId}`,
    task_id: args.taskId,
    parent_evidence_draft_id: args.parentEvidenceDraftId,
    target_year: args.targetYear,
    action: args.action,
    ...(args.derivation === "function" ? { derivation: "function" as const } : {}),
    actor_user_id: args.actorUserId,
    actor_role: args.actorRole,
    ...(args.before !== undefined ? { before: args.before } : {}),
    ...(args.after !== undefined ? { after: args.after } : {}),
    ...(args.note !== undefined ? { note: args.note } : {}),
    created_at: args.now,
  });
}

// the link rows of the links the given periods name, one indexed read per
// distinct link id (a set has at most 20 periods), so links a resubmission
// left behind never crowd out a current one
export async function linksNamedBy(
  ctx: QueryCtx | MutationCtx,
  parentEvidenceDraftId: string,
  segments: readonly { link_id?: string }[],
): Promise<Doc<"occupancy_links">[]> {
  const ids = [...new Set(segments.map((s) => s.link_id).filter((id): id is string => typeof id === "string" && id !== ""))].sort();
  const rows: Doc<"occupancy_links">[] = [];
  for (const linkId of ids) {
    const row = await ctx.db
      .query("occupancy_links")
      .withIndex("by_parent_link", (q) => q.eq("parent_draft_id", parentEvidenceDraftId).eq("link_id", linkId))
      .first();
    if (row !== null) rows.push(row);
  }
  return rows;
}

// the active bridges of a parent, read by status, so stale bridges from
// earlier revisions never hide one
async function activeBridgeRows(ctx: QueryCtx | MutationCtx, parentEvidenceDraftId: string): Promise<Doc<"occupancy_bridges">[]> {
  return await ctx.db
    .query("occupancy_bridges")
    .withIndex("by_parent_status", (q) => q.eq("parent_draft_id", parentEvidenceDraftId).eq("status", "active"))
    .collect();
}

// every bridge of a parent, active or stale, for display and the review
// snapshot
async function allBridgeRows(ctx: QueryCtx | MutationCtx, parentEvidenceDraftId: string): Promise<Doc<"occupancy_bridges">[]> {
  return await ctx.db
    .query("occupancy_bridges")
    .withIndex("by_parent", (q) => q.eq("parent_draft_id", parentEvidenceDraftId))
    .collect();
}

const asActiveBridge = (row: Doc<"occupancy_bridges">): ActiveBridge => ({
  link_id: row.link_id,
  from_year: row.from_year,
  to_year: row.to_year,
  gap_years: row.gap_years,
  status: row.status,
});

// what the v4 derivation reads for a parent: its active periods, the
// names of its links, and its active bridges (a bridge whose gap the
// periods no longer leave is reported as stale and not applied)
export async function derivationInputs(
  ctx: QueryCtx | MutationCtx,
  parentEvidenceDraftId: string,
): Promise<{
  segments: OccupancySegment[];
  links: Doc<"occupancy_links">[];
  bridges: ActiveBridge[];
  staleBridges: Doc<"occupancy_bridges">[];
}> {
  const segments = (await activeOccupancies(ctx, parentEvidenceDraftId)).map(segmentOf);
  // links exist only for v2 periods. every active bridge is read: one that
  // matches a gap the periods leave applies, and one that matches none
  // (including when the periods leave no gap at all) is stale, marked so
  // by the next re-derivation and never applied again, even if the same
  // gap returns
  const links = await linksNamedBy(ctx, parentEvidenceDraftId, segments);
  const gaps = bridgeableGaps(segments);
  const bridges: ActiveBridge[] = [];
  const staleBridges: Doc<"occupancy_bridges">[] = [];
  for (const row of await activeBridgeRows(ctx, parentEvidenceDraftId)) {
    if (row.status !== "active") continue;
    const matches = gaps.some((g) => g.link_id === row.link_id && g.from_year === row.from_year && g.to_year === row.to_year);
    if (matches) bridges.push(asActiveBridge(row));
    else staleBridges.push(row);
  }
  return { segments, links, bridges, staleBridges };
}

// the v4 rows for a parent, with the hash the stored rows are compared with
export function deriveForParent(
  inputs: { segments: OccupancySegment[]; links: Doc<"occupancy_links">[]; bridges: ActiveBridge[] },
  targetYears: readonly number[],
): {
  presences: DerivedPresence[];
  inputsHash: string;
  // the hash a year's rows carry: the periods and only the bridges whose
  // years hold it, so recording a bridge resets no confirmation outside it
  hashForYear: (year: number) => string;
  // the hash v4 would have stored for the same inputs (v4 version, the
  // switches as v4 held them): equal to a stored hash means only the
  // derivation version changed
  v4HashForYear: (year: number) => string;
  communitiesByYear: Map<number, number | null>;
} {
  const presences = derivePresence(inputs.segments, targetYears, { bridges: inputs.bridges, links: inputs.links });
  const yearHash = (options: { version?: string; rules?: typeof PROPOSED_RULES_V4 }) => {
    const hashes = new Map<string, string>();
    return (year: number) => {
      const covering = inputs.bridges.filter((b) => b.from_year <= year && year <= b.to_year);
      const key = covering.map((b) => `${b.link_id}|${b.from_year}|${b.to_year}`).sort().join(",");
      let hash = hashes.get(key);
      if (hash === undefined) {
        hash = occupancyInputsHash(inputs.segments, { bridges: covering, ...options });
        hashes.set(key, hash);
      }
      return hash;
    };
  };
  return {
    presences,
    inputsHash: occupancyInputsHash(inputs.segments, { bridges: inputs.bridges }),
    hashForYear: yearHash({}),
    v4HashForYear: yearHash({ version: OCCUPANCY_DERIVATION_VERSION_V4, rules: PROPOSED_RULES_V4 }),
    communitiesByYear: new Map(presences.map((p) => [p.target_year, p.communities_in_use ?? null])),
  };
}

const CONFIRMED_STATES = new Set(["reviewer_confirmed", "reviewer_overridden"]);
// the draft bases a reviewer's decision on a derived year writes
const REVIEWER_SET_BASES: ReadonlySet<string> = new Set(["reviewer_confirmed_derivation", "reviewer_override", "bridged"]);

// a contributor's own reading of one census year: the status, its basis
// (absent means source_observation), and any gap and level of use recorded
// with it
type ObservedYear = { status: string; basis?: string; gap_years?: number; use_level?: string };

// the contributor's own reading of each given year beneath a reviewer's
// decision. a confirmation, override or bridge writes over the draft's
// status for the year, so the observation is kept only in the draft's
// recorded evidence versions: walking back from the newest, the first
// version whose year is not reviewer-set holds it, and a year absent there
// was not observed. a year with no such version maps to null
async function observedYearsBeneathDecisions(
  ctx: QueryCtx | MutationCtx,
  evidenceDraftId: string,
  years: readonly number[],
): Promise<Map<string, ObservedYear | null>> {
  const found = new Map<string, ObservedYear | null>();
  if (years.length === 0) return found;
  const versions = (await ctx.db
    .query("evidence_versions")
    .withIndex("by_draft_version", (q) => q.eq("evidence_draft_id", evidenceDraftId))
    .collect()).sort((a, b) => b.version_index - a.version_index);
  const pending = new Set(years.map(String));
  for (const version of versions) {
    if (pending.size === 0) break;
    let evidence: Record<string, unknown> = {};
    try {
      const envelope = JSON.parse(version.envelope_json) as { payload?: { evidence?: Record<string, unknown> } };
      evidence = envelope.payload?.evidence ?? {};
    } catch {
      continue;
    }
    const read = <T>(field: string) => (evidence[field] ?? {}) as Record<string, T>;
    const statuses = read<string>("target_year_statuses");
    const basis = read<string>("target_year_basis");
    const gapYears = read<number>("target_year_gap_years");
    const useLevels = read<string>("target_year_use_levels");
    for (const key of [...pending]) {
      if (REVIEWER_SET_BASES.has(basis[key] ?? "")) continue;
      pending.delete(key);
      const status = statuses[key];
      found.set(key, typeof status !== "string" ? null : {
        status,
        ...(typeof basis[key] === "string" ? { basis: basis[key] } : {}),
        ...(typeof gapYears[key] === "number" ? { gap_years: gapYears[key] } : {}),
        ...(typeof useLevels[key] === "string" ? { use_level: useLevels[key] } : {}),
      });
    }
  }
  for (const key of pending) found.set(key, null);
  return found;
}

// takes the given years' reviewer-set status, basis, gap and level of use
// off the draft and puts back the contributor's own reading of the year
// where one was recorded before the decision; a status the contributor
// observed (any other basis) stays. returns whether the draft changed
async function clearReviewerSetYears(
  ctx: MutationCtx,
  parent: Doc<"evidence_drafts">,
  years: readonly number[],
  now: number,
): Promise<boolean> {
  const latest = (await ctx.db.get(parent._id)) ?? parent;
  const basis = { ...((latest.target_year_basis ?? {}) as Record<string, string>) };
  const statuses = { ...((latest.target_year_statuses ?? {}) as Record<string, string>) };
  const gapYears = { ...((latest.target_year_gap_years ?? {}) as Record<string, number>) };
  const useLevels = { ...((latest.target_year_use_levels ?? {}) as Record<string, string>) };
  const decided = years.filter((year) => REVIEWER_SET_BASES.has(basis[String(year)] ?? ""));
  const observed = await observedYearsBeneathDecisions(ctx, latest.evidence_draft_id, decided);
  let changed = false;
  for (const year of decided) {
    const key = String(year);
    delete basis[key];
    delete statuses[key];
    delete gapYears[key];
    delete useLevels[key];
    const own = observed.get(key) ?? null;
    if (own !== null) {
      statuses[key] = own.status;
      if (own.basis !== undefined) basis[key] = own.basis;
      if (own.gap_years !== undefined) gapYears[key] = own.gap_years;
      if (own.use_level !== undefined) useLevels[key] = own.use_level;
    }
    changed = true;
  }
  if (changed) {
    await ctx.db.patch(parent._id, {
      target_year_basis: basis as Doc<"evidence_drafts">["target_year_basis"],
      target_year_statuses: statuses as Doc<"evidence_drafts">["target_year_statuses"],
      target_year_gap_years: gapYears,
      target_year_use_levels: useLevels as Doc<"evidence_drafts">["target_year_use_levels"],
      updated_at: now,
    });
  }
  return changed;
}

// the statuses the contributor observed: the draft's year statuses less
// those a reviewer's decision wrote (their basis says so). only these can
// conflict with a derivation; a reviewer's own confirmation never does
export function contributorObservedStatuses(parent: Pick<Doc<"evidence_drafts">, "target_year_statuses" | "target_year_basis">): Record<string, string> {
  const statuses = (parent.target_year_statuses ?? {}) as Record<string, string>;
  const basis = (parent.target_year_basis ?? {}) as Record<string, string>;
  return Object.fromEntries(Object.entries(statuses).filter(([year]) => !REVIEWER_SET_BASES.has(basis[year] ?? "")));
}

// whether the current derivation would give a stored row something different:
// its status, rule or level of use (an unstated level and none are the same)
export function wouldChange(row: Doc<"derived_target_year_states">, presence: DerivedPresence): boolean {
  const level = (value: string | undefined) => value ?? "not_stated";
  return row.derived_status !== presence.derived_status
    || row.rule_id !== presence.rule_id
    || (presence.derived_status === "present" && level(row.use_level) !== level(presence.use_level));
}

// whether a recorded pending result differs from a fresh derivation in
// status, rule or level of use, as wouldChange reads a stored row
export function pendingDiffers(
  pending: { derived_status: string; rule_id: string; use_level?: string },
  presence: DerivedPresence,
): boolean {
  const level = (value: string | undefined) => value ?? "not_stated";
  return pending.derived_status !== presence.derived_status
    || pending.rule_id !== presence.rule_id
    || (presence.derived_status === "present" && level(pending.use_level) !== level(presence.use_level));
}

function pendingFrom(presence: DerivedPresence, now: number) {
  return {
    derivation_version: OCCUPANCY_DERIVATION_VERSION,
    derived_status: presence.derived_status,
    ...(presence.use_level !== undefined ? { use_level: presence.use_level } : {}),
    rule_id: presence.rule_id,
    computed_at: now,
  };
}

// migration guard: marks what the current derivation would give
// each confirmed or overridden row without touching its status. a row
// whose current result is the same carries no pending value. used by rederive
// for a version-only change and by derivationMigration for decided parents
export async function markPendingRederivation(
  ctx: MutationCtx,
  task: Doc<"tasks">,
  parent: Doc<"evidence_drafts">,
  now: number,
  options: { allRows?: boolean } = {},
): Promise<number[]> {
  const inputs = await derivationInputs(ctx, parent.evidence_draft_id);
  const { presences } = deriveForParent(inputs, taskTargetYears(task));
  const byYear = new Map(presences.map((p) => [p.target_year, p]));
  const marked: number[] = [];
  for (const row of await presenceRows(ctx, parent.evidence_draft_id)) {
    if (row.review_state === "superseded") continue;
    if (!options.allRows && !CONFIRMED_STATES.has(row.review_state)) continue;
    const presence = byYear.get(row.target_year);
    if (presence === undefined) continue;
    if (wouldChange(row, presence)) {
      await ctx.db.patch(row._id, { pending_rederivation: pendingFrom(presence, now), updated_at: now });
      marked.push(row.target_year);
    } else if (row.pending_rederivation !== undefined) {
      await ctx.db.patch(row._id, { pending_rederivation: undefined, updated_at: now });
    }
  }
  return marked;
}

// inserts a year's derived location rows under the given hash and state
async function insertYearLocations(
  ctx: MutationCtx,
  task: Doc<"tasks">,
  parent: Doc<"evidence_drafts">,
  year: number,
  yearLocations: ReturnType<typeof deriveLocations>,
  inputsHash: string,
  reviewState: "derived_unconfirmed" | "reviewer_confirmed",
  now: number,
): Promise<void> {
  for (const location of yearLocations) {
    await ctx.db.insert("derived_year_locations", {
      derived_location_id: `${parent.evidence_draft_id}:location:${year}:${location.occupancy_id}`,
      task_id: task.task_id,
      parent_evidence_draft_id: parent.evidence_draft_id,
      target_year: year,
      occupancy_id: location.occupancy_id,
      location_status: location.location_status,
      rule_id: location.rule_id,
      latitude: location.latitude,
      longitude: location.longitude,
      location_mode: location.location_mode,
      location_basis: location.location_basis,
      ...(location.uncertainty_radius_m !== undefined ? { uncertainty_radius_m: location.uncertainty_radius_m } : {}),
      ...(location.gap_years !== undefined ? { gap_years: location.gap_years } : {}),
      ...(location.transition_group !== undefined ? { transition_group: location.transition_group } : {}),
      derivation_version: OCCUPANCY_DERIVATION_VERSION,
      inputs_hash: inputsHash,
      review_state: reviewState,
      created_at: now,
      updated_at: now,
    });
  }
}

// re-runs both derivations for a parent draft and reconciles the stored
// derived rows: unchanged rows keep their review state, changed rows go
// back to derived_unconfirmed with an invalidated event, rows no rule
// produces any more become superseded. never deletes. a confirmed or
// overridden row whose stored hash is the v3 hash, or the v4 hash, of the
// current inputs changed only by derivation version: it keeps its status and
// records the current result as pending_rederivation (the guard)
export async function rederive(
  ctx: MutationCtx,
  task: Doc<"tasks">,
  parent: Doc<"evidence_drafts">,
  actorUserId: Id<"users">,
  actorRole: string,
  now: number,
): Promise<{ years: number[]; conflicts: number[]; pending: number[] }> {
  const inputs = await derivationInputs(ctx, parent.evidence_draft_id);
  for (const stale of inputs.staleBridges) {
    await ctx.db.patch(stale._id, { status: "stale" });
  }
  const segments = inputs.segments;
  const targetYears = taskTargetYears(task);
  const { presences, hashForYear, v4HashForYear } = deriveForParent(inputs, targetYears);
  const locations = deriveLocations(segments, presences, targetYears);
  const v3Hash = segments.length > 0 ? occupancyInputsHashV3(segments) : "";
  const observed = contributorObservedStatuses(parent);
  // a year a reviewer decided keeps the contributor's own reading beneath
  // the decision; resetting the year puts that reading back, so the reset
  // year's conflict is read against it
  const decidedYears = Object.entries((parent.target_year_basis ?? {}) as Record<string, string>)
    .filter(([, basis]) => REVIEWER_SET_BASES.has(basis))
    .map(([year]) => Number(year));
  for (const [key, own] of await observedYearsBeneathDecisions(ctx, parent.evidence_draft_id, decidedYears)) {
    if (own !== null) observed[key] = own.status;
  }

  const existingPresence = new Map((await presenceRows(ctx, parent.evidence_draft_id)).map((row) => [row.target_year, row]));
  const existingLocations = await locationRows(ctx, parent.evidence_draft_id);
  const conflicts: number[] = [];
  const pending: number[] = [];
  const derivedYears = new Set(presences.map((p) => p.target_year));
  // a confirmed row whose stored hash is the v3 hash, or the v4 hash, of
  // the current inputs changed only by derivation version
  const versionOnly = (row: Doc<"derived_target_year_states">) =>
    CONFIRMED_STATES.has(row.review_state) && v3Hash !== "" && row.derivation_version !== OCCUPANCY_DERIVATION_VERSION
    && (row.inputs_hash === v3Hash || (row.derivation_version === OCCUPANCY_DERIVATION_VERSION_V4 && row.inputs_hash === v4HashForYear(row.target_year)));

  // years whose reviewer-confirmed or overridden row is reset here: the
  // draft's reviewer-set status for the year no longer rests on a decision
  const resetDecided: number[] = [];
  for (const presence of presences) {
    const year = presence.target_year;
    const inputsHash = hashForYear(year);
    const observedStatus = observed[String(year)];
    const conflict = presenceConflicts(observedStatus, presence.derived_status);
    const existing = existingPresence.get(year) ?? null;
    const yearLocations = locations.filter((l) => l.target_year === year);
    if (existing !== null && existing.inputs_hash === inputsHash && existing.review_state !== "superseded") {
      // naming or matching a community is outside the hash: refresh the
      // count without touching the review state
      const count = presence.communities_in_use ?? null;
      if ((existing.communities_in_use ?? null) !== count) {
        await ctx.db.patch(existing._id, { communities_in_use: count, updated_at: now });
      }
      continue;
    }
    // a rejected v4 proposal that v5 would derive the same way, from the
    // same inputs, stays rejected: the version change alone reopens nothing
    // (a rejection refuses the stored proposal; a v5 result that differs is
    // a new proposal, put to the reviewer once)
    if (existing !== null && existing.review_state === "reviewer_rejected"
      && existing.derivation_version === OCCUPANCY_DERIVATION_VERSION_V4
      && existing.inputs_hash === v4HashForYear(year) && !wouldChange(existing, presence)) {
      continue;
    }
    if (existing !== null && versionOnly(existing)) {
      // naming or matching a community is outside the hash: the count
      // follows it here too, without touching the decision
      const count = presence.communities_in_use ?? null;
      if ((existing.communities_in_use ?? null) !== count) {
        await ctx.db.patch(existing._id, { communities_in_use: count, updated_at: now });
      }
      if (wouldChange(existing, presence)) {
        await ctx.db.patch(existing._id, { pending_rederivation: pendingFrom(presence, now), updated_at: now });
        pending.push(year);
      } else if (existing.pending_rederivation !== undefined) {
        // a result recorded earlier that the current derivation no longer
        // gives is cleared, as markPendingRederivation clears it
        await ctx.db.patch(existing._id, { pending_rederivation: undefined, updated_at: now });
      }
      continue;
    }
    if (conflict) conflicts.push(year);
    if (existing !== null && CONFIRMED_STATES.has(existing.review_state)) resetDecided.push(year);
    const before = snapshotPresence(existing);
    const record = {
      derived_status: presence.derived_status,
      rule_id: presence.rule_id,
      use_level: presence.use_level,
      segment_rules: presence.segment_rules,
      derivation_version: OCCUPANCY_DERIVATION_VERSION,
      inputs_hash: inputsHash,
      review_state: "derived_unconfirmed" as const,
      override_status: undefined,
      conflicts_observation: conflict,
      link_statuses: presence.link_statuses ?? [],
      communities_in_use: presence.communities_in_use ?? null,
      bridgeable: presence.bridgeable,
      bridgeable_gaps: presence.bridgeable_gaps,
      pending_rederivation: undefined,
      confirmed_definition_stamp: undefined,
      updated_at: now,
    };
    if (existing === null) {
      await ctx.db.insert("derived_target_year_states", {
        derived_state_id: `${parent.evidence_draft_id}:presence:${year}`,
        task_id: task.task_id,
        parent_evidence_draft_id: parent.evidence_draft_id,
        target_year: year,
        ...record,
        created_at: now,
      });
    } else {
      await ctx.db.patch(existing._id, record);
    }
    // location rows are keyed by occupancy id, which changes with every
    // submission, so the year's earlier rows are superseded and new ones
    // inserted
    for (const old of existingLocations.filter((l) => l.target_year === year && l.review_state !== "superseded")) {
      await ctx.db.patch(old._id, { review_state: "superseded", updated_at: now });
    }
    await insertYearLocations(ctx, task, parent, year, yearLocations, inputsHash, "derived_unconfirmed", now);
    await appendDerivedEvent(ctx, {
      taskId: task.task_id,
      parentEvidenceDraftId: parent.evidence_draft_id,
      targetYear: year,
      action: existing === null ? "derived" : "invalidated",
      actorUserId,
      actorRole,
      before,
      after: {
        presence: { derived_status: presence.derived_status, rule_id: presence.rule_id, review_state: "derived_unconfirmed", inputs_hash: inputsHash },
        locations: yearLocations.map((l) => ({ occupancy_id: l.occupancy_id, rule_id: l.rule_id, location_status: l.location_status, latitude: l.latitude, longitude: l.longitude, uncertainty_radius_m: l.uncertainty_radius_m ?? null })),
      },
      now,
    });
  }
  // years no rule produces any more
  for (const [year, row] of existingPresence) {
    if (derivedYears.has(year) || row.review_state === "superseded") continue;
    // a decided year the derivation no longer gives takes its reviewer-set
    // status, gap and level off the draft with it
    if (CONFIRMED_STATES.has(row.review_state)) resetDecided.push(year);
    await ctx.db.patch(row._id, { review_state: "superseded", updated_at: now });
    for (const old of existingLocations.filter((l) => l.target_year === year && l.review_state !== "superseded")) {
      await ctx.db.patch(old._id, { review_state: "superseded", updated_at: now });
    }
    await appendDerivedEvent(ctx, {
      taskId: task.task_id,
      parentEvidenceDraftId: parent.evidence_draft_id,
      targetYear: year,
      action: "invalidated",
      actorUserId,
      actorRole,
      before: snapshotPresence(row),
      after: null,
      now,
    });
  }
  // a reset year whose draft status a reviewer set (a confirmation, an
  // override or a bridge) leaves the draft: the year waits for a new
  // decision, and the record never carries a bridged status whose bridge
  // has gone stale. the contributor's own observed statuses stay
  if (resetDecided.length > 0) {
    await clearReviewerSetYears(ctx, parent, resetDecided, now);
  }
  // a derived value that contradicts an observed one raises a check the
  // reviewer must settle; the engine never resolves it
  const checks = (task.automated_checks ?? []) as Array<{ check_id?: string }>;
  if (conflicts.length > 0 && !checks.some((check) => check?.check_id === CONFLICT_CHECK_ID)) {
    await ctx.db.patch(task._id, {
      automated_checks: [
        ...(task.automated_checks ?? []),
        {
          check_id: CONFLICT_CHECK_ID,
          severity: "warning",
          message: `Derived occupancy states differ from observed target-year statuses for ${conflicts.join(", ")}. Confirm is refused for those years; override with a note or reject.`,
          suggested_action: "review_derived_years",
        },
      ],
      updated_at: now,
    });
  }
  return { years: presences.map((p) => p.target_year), conflicts, pending };
}

// pr-f: re-runs the function derivation for a parent draft against its
// stored chain (or none) and reconciles the derived_target_year_functions
// rows exactly as rederive does for presence: unchanged rows keep their
// review state, changed rows go back to derived_unconfirmed with an
// invalidated event, rows no rule produces any more become superseded
async function rederiveFunctions(
  ctx: MutationCtx,
  task: Doc<"tasks">,
  parent: Doc<"evidence_drafts">,
  chain: FunctionChainInput | undefined,
  chainId: string,
  actorUserId: Id<"users">,
  actorRole: string,
  now: number,
): Promise<number[]> {
  const targetYears = taskTargetYears(task);
  const derived = chain === undefined ? [] : deriveFunctions(chain, targetYears);
  const inputsHash = chain === undefined ? "" : functionChainInputsHash(chain);
  const existing = new Map((await functionRows(ctx, parent.evidence_draft_id)).map((row) => [row.target_year, row]));
  const derivedYears = new Set(derived.map((d) => d.target_year));
  for (const row of derived) {
    const year = row.target_year;
    const current = existing.get(year) ?? null;
    if (current !== null && current.inputs_hash === inputsHash && current.review_state !== "superseded") continue;
    const before = snapshotFunction(current);
    const record = {
      derived_status: row.derived_status,
      label: row.label,
      candidate_labels: row.candidate_labels,
      rule_id: row.rule_id,
      chain_id: chainId,
      derivation_version: FUNCTION_DERIVATION_VERSION,
      inputs_hash: inputsHash,
      review_state: "derived_unconfirmed" as const,
      override_label: undefined,
      updated_at: now,
    };
    if (current === null) {
      await ctx.db.insert("derived_target_year_functions", {
        derived_function_id: `${parent.evidence_draft_id}:function:${year}`,
        task_id: task.task_id,
        parent_evidence_draft_id: parent.evidence_draft_id,
        target_year: year,
        ...record,
        created_at: now,
      });
    } else {
      await ctx.db.patch(current._id, record);
    }
    await appendDerivedEvent(ctx, {
      taskId: task.task_id,
      parentEvidenceDraftId: parent.evidence_draft_id,
      targetYear: year,
      action: current === null ? "derived" : "invalidated",
      derivation: "function",
      actorUserId,
      actorRole,
      before,
      after: { function: { derived_status: row.derived_status, label: row.label ?? null, candidate_labels: row.candidate_labels, rule_id: row.rule_id, review_state: "derived_unconfirmed", inputs_hash: inputsHash } },
      now,
    });
  }
  for (const [year, row] of existing) {
    if (derivedYears.has(year) || row.review_state === "superseded") continue;
    await ctx.db.patch(row._id, { review_state: "superseded", updated_at: now });
    await appendDerivedEvent(ctx, {
      taskId: task.task_id,
      parentEvidenceDraftId: parent.evidence_draft_id,
      targetYear: year,
      action: "invalidated",
      derivation: "function",
      actorUserId,
      actorRole,
      before: snapshotFunction(row),
      after: null,
      now,
    });
  }
  return derived.map((d) => d.target_year);
}

// pr-f: the author's earlier chain claims on the task are superseded as a
// set on every set write, whether or not the new set carries a chain, so
// a resubmission without one never leaves an earlier chain active. the
// affected parents (this one and earlier ones) lose their stored chain
// and their derived denominations are rederived to nothing
async function supersedeEarlierFunctionChains(
  ctx: MutationCtx,
  task: Doc<"tasks">,
  parent: Doc<"evidence_drafts">,
  user: Doc<"users">,
  actorRole: ProjectRole,
  now: number,
): Promise<Set<string>> {
  const earlier = await ctx.db
    .query("historical_claims")
    .withIndex("by_task_creator_and_created_at", (q) => q.eq("task_id", task.task_id).eq("created_by", user._id))
    .take(501);
  if (earlier.length > 500) {
    throw new Error("This task has more than 500 historical claims for the contributor. Ask JB to repair the set before continuing.");
  }
  const affectedParents = new Set<string>();
  for (const claim of earlier) {
    if (claim.chain_id === undefined || claim.claim_status !== "submitted") continue;
    await ctx.db.patch(claim._id, { claim_status: "superseded", updated_at: now });
    affectedParents.add(claim.parent_evidence_draft_id);
  }
  if (parent.function_chain !== undefined) affectedParents.add(parent.evidence_draft_id);
  for (const affectedId of affectedParents) {
    const affected = affectedId === parent.evidence_draft_id
      ? parent
      : await ctx.db
        .query("evidence_drafts")
        .withIndex("by_evidence_draft_id", (q) => q.eq("evidence_draft_id", affectedId))
        .unique();
    if (affected === null) continue;
    if (affected.function_chain !== undefined) {
      await ctx.db.patch(affected._id, { function_chain: undefined, updated_at: now });
    }
    await rederiveFunctions(ctx, task, affected, undefined, "", user._id, actorRole, now);
  }
  affectedParents.delete(parent.evidence_draft_id);
  return affectedParents;
}

// the claim ledger's bound columns for a chain date: a by-date has no
// earliest bound, and none is invented for it
function claimBounds(date: ChainDateInput): { earliest?: string; latest?: string } {
  const t = (value: string | undefined) => (value ?? "").trim();
  switch (date.mode) {
    case "known":
      return { earliest: t(date.date), latest: t(date.date) };
    case "between":
      return { earliest: t(date.not_earlier_than), latest: t(date.not_later_than) };
    case "by":
      return { latest: t(date.not_later_than) };
    default:
      return {};
  }
}

// pr-f: the one write route for a function chain. validates the chain
// against the parent evidence date and the just-recorded periods,
// compiles it to ordered historical claims that share the periods'
// provenance, stores the chain typed on the parent, and derives the
// denomination per census year as unconfirmed proposals. the author's
// earlier chains were superseded by recordOccupancySet before this runs
export async function recordFunctionChain(
  ctx: MutationCtx,
  args: {
    task: Doc<"tasks">;
    parent: Doc<"evidence_drafts">;
    user: Doc<"users">;
    actorRole: ProjectRole;
    submissionKey: string;
    submissionToken: string;
    chain: FunctionChainInput;
    segments: OccupancySegmentInput[];
    links?: readonly OccupancyLinkAttributes[];
    referenceDate: string;
    now: number;
  },
): Promise<{ states: number; changes: number; derivedYears: number[] }> {
  const { task, parent, user, actorRole, chain, now } = args;
  assertConfirmers(chain.confirmed_dates, confirmersForRoles(user.roles));
  // on v2 the communities are links, so a second named
  // community is a link, not a shared-use change
  assertFunctionChain(chain, args.referenceDate, dateFloorYear(task.country_code), functionChainContextFor(args.segments, args.links));
  if (args.segments.length === 0) {
    throw new Error("The function chain rests on the periods' source; record at least one period with it.");
  }
  assertChainAgreesWithPeriods(chain, args.segments);
  const chainId = `${task.task_id}:${user._id}:chain:${args.submissionToken}`;
  const provenance = args.segments[0];
  const { states, events } = compileChain(chain);
  const claimBase = {
    task_id: task.task_id,
    parent_evidence_draft_id: parent.evidence_draft_id,
    claim_status: "submitted" as const,
    contract_version: "historical_claim_v1" as const,
    created_by: user._id,
    created_at: now,
    updated_at: now,
    reference_date: args.referenceDate,
    reference_date_basis: "parent_evidence_date" as const,
    confidence: provenance.confidence,
    confidence_basis: provenance.confidence_basis.trim(),
    source_basis: provenance.source_basis,
    source_title: provenance.source_title.trim(),
    ...(provenance.source_reference?.trim() ? { source_reference: provenance.source_reference.trim() } : {}),
    source_account: provenance.source_account.trim(),
    ...(provenance.uncertainty_note?.trim() ? { uncertainty_note: provenance.uncertainty_note.trim() } : {}),
    privacy_flag: provenance.privacy_flag as "clear" | "needs_review" | "restricted",
    chain_id: chainId,
  };
  let claimIndex = 0;
  for (const state of states) {
    const label = stateLabel(state);
    const from = chainDateText(state.from);
    const to = state.to ? chainDateText(state.to) : "";
    const fromBounds = claimBounds(state.from);
    const toBounds = state.to ? claimBounds(state.to) : {};
    await ctx.db.insert("historical_claims", {
      ...claimBase,
      historical_claim_id: `${chainId}:${claimIndex}`,
      intake_submission_key: `${args.submissionKey}:chain:${claimIndex}`,
      claim_kind: state.shared_with ? "shared_use" : "denomination_or_affiliation",
      claim_timing: "state",
      claim_text: `${label} from ${from}${to ? ` until ${to} (${String(state.ended_by).replaceAll("_", " ")})` : ""}`,
      ...(fromBounds.earliest ? { earliest_supported_date: fromBounds.earliest } : {}),
      ...(toBounds.latest ? { latest_supported_date: toBounds.latest } : {}),
      // the chain's confirmations of this claim's own bounds travel with it
      confirmed_dates: confirmationsFor(chain.confirmed_dates, [fromBounds.earliest, toBounds.latest]),
      continues_through_observation: state.to === undefined,
      chain_index: claimIndex,
      chain_change: state.began_by,
      chain_label: label,
    });
    claimIndex += 1;
  }
  for (const event of events) {
    const kind = event.change === "building_rebuilt" ? "structure" : event.change === "other" ? "other" : "worship_function";
    const when = chainDateText(event.date);
    const words = event.change === "use_became_intermittent"
      ? `Use became intermittent (${event.use_frequency}) ${when}`
      : event.change === "desacralised"
        ? `Desacralised ${when}`
        : event.change === "building_rebuilt"
          ? `Building rebuilt ${when}`
          : `${event.note ?? "Other change"} (${when})`;
    await ctx.db.insert("historical_claims", {
      ...claimBase,
      historical_claim_id: `${chainId}:${claimIndex}`,
      intake_submission_key: `${args.submissionKey}:chain:${claimIndex}`,
      claim_kind: kind,
      claim_timing: "event",
      claim_text: words,
      ...(claimBounds(event.date).earliest ? { earliest_supported_date: claimBounds(event.date).earliest } : {}),
      ...(claimBounds(event.date).latest ? { latest_supported_date: claimBounds(event.date).latest } : {}),
      confirmed_dates: confirmationsFor(chain.confirmed_dates, [claimBounds(event.date).earliest, claimBounds(event.date).latest]),
      continues_through_observation: false,
      chain_index: claimIndex,
      chain_change: event.change,
    });
    claimIndex += 1;
  }
  await ctx.db.patch(parent._id, { function_chain: chain, updated_at: now });
  const derivedYears = await rederiveFunctions(ctx, task, parent, chain, chainId, user._id, actorRole, now);
  await appendTaskEvent(ctx, {
    taskId: task.task_id,
    eventType: "note_added",
    actorUserId: user._id,
    actorRole,
    previousStatus: task.status,
    newStatus: task.status,
    reason: `Recorded a function chain of ${states.length} state${states.length === 1 ? "" : "s"} and ${chain.changes.length} change${chain.changes.length === 1 ? "" : "s"}; derived ${derivedYears.length} census-year denomination proposal${derivedYears.length === 1 ? "" : "s"} awaiting reviewer confirmation.`,
    evidenceDraftId: parent.evidence_draft_id,
  });
  return { states: states.length, changes: chain.changes.length, derivedYears };
}

// Supersede this author's active periods on every other parent for the task.
// The exact task+author+status index makes the read proportional to one active
// set; more than 20 rows violates the submission invariant and fails closed.
async function supersedeEarlierOccupancySets(
  ctx: MutationCtx,
  task: Doc<"tasks">,
  parent: Doc<"evidence_drafts">,
  user: Doc<"users">,
  actorRole: ProjectRole,
  now: number,
): Promise<Set<string>> {
  const rows = await ctx.db
    .query("site_occupancies")
    .withIndex("by_task_creator_status_and_created_at", (q) =>
      q.eq("task_id", task.task_id).eq("created_by", user._id).eq("claim_status", "submitted"),
    )
    .take(21);
  if (rows.length > 20) {
    throw new Error("This task has more than 20 active periods for the contributor. Ask JB to repair the duplicate active set before continuing.");
  }
  const earlierParents = new Set<string>();
  for (const row of rows) {
    if (row.parent_evidence_draft_id === parent.evidence_draft_id) continue;
    await ctx.db.patch(row._id, { claim_status: "superseded", updated_at: now });
    earlierParents.add(row.parent_evidence_draft_id);
  }
  for (const earlierParentId of earlierParents) {
    const earlierParent = await ctx.db
      .query("evidence_drafts")
      .withIndex("by_evidence_draft_id", (q) => q.eq("evidence_draft_id", earlierParentId))
      .unique();
    if (earlierParent !== null) await rederive(ctx, task, earlierParent, user._id, actorRole, now);
  }
  return earlierParents;
}

// the one write route for a set of periods: supersedes the author's earlier
// set for the parent, inserts the rows, rederives the census-year proposals,
// and records the task event. the ra mutation and the bulk import both call
// it, so the stored shape cannot drift between them. the caller has already
// authorised the actor and validated the set
export async function recordOccupancySet(
  ctx: MutationCtx,
  args: {
    task: Doc<"tasks">;
    parent: Doc<"evidence_drafts">;
    user: Doc<"users">;
    actorRole: ProjectRole;
    submissionKey: string;
    submissionToken: string;
    segments: OccupancySegmentInput[];
    // occupancy_v2: the set's community-use links (validated with the set)
    links?: readonly OccupancyLinkAttributes[];
    now: number;
    clientContext?: unknown;
    eventTaskStatus?: Doc<"tasks">["status"];
  },
): Promise<{ occupancyIds: string[]; derived: { years: number[]; conflicts: number[] } }> {
  const { task, parent, user, actorRole, now } = args;
  for (const segment of args.segments) assertConfirmers(segment.confirmed_dates, confirmersForRoles(user.roles));
  const point = args.segments.length > 0 ? taskPoint(task) : null;
  // the author's earlier set for this parent is superseded, never rewritten
  for (const row of await activeOccupancies(ctx, parent.evidence_draft_id)) {
    if (row.created_by === user._id) {
      await ctx.db.patch(row._id, { claim_status: "superseded", updated_at: now });
    }
  }
  // pr-e (revision lineage): a set recorded against a revision parent
  // replaces the author's set on the task's earlier parents, so one author
  // holds one active set per task. those parents' derived proposals are
  // rederived to nothing, which marks them superseded with an event each
  const retiredSetParents = await supersedeEarlierOccupancySets(ctx, task, parent, user, actorRole, now);
  // pr-f: the author's earlier function chains go the same way, chain or no chain
  const retiredChainParents = await supersedeEarlierFunctionChains(ctx, task, parent, user, actorRole, now);
  // retiring an earlier parent's active set or chain changes what that
  // submitted record says, so each affected earlier parent takes a child
  // version recording the retirement (evidence-version.v1 inventory). when
  // the earlier parent is already decided, the retirement is loud: a
  // note_added event names both versions, so the trail shows the decision
  // still refers to the earlier one
  for (const earlierParentId of new Set([...retiredSetParents, ...retiredChainParents])) {
    const earlierParent = await ctx.db
      .query("evidence_drafts")
      .withIndex("by_evidence_draft_id", (q) => q.eq("evidence_draft_id", earlierParentId))
      .unique();
    if (earlierParent === null || earlierParent.evidence_version_hash === undefined) continue;
    const previousHash = earlierParent.evidence_version_hash;
    const wasDecided = earlierParent.draft_status === "accepted_for_export" || earlierParent.draft_status === "rejected";
    const recorded = await recordEvidenceVersion(ctx, {
      draftRowId: earlierParent._id,
      actor: user,
      kind: "superseded_by_later_set",
      now,
      reason: `Active periods and function chain retired by the author's later set on ${parent.evidence_draft_id}.`,
    });
    if (recorded.created && wasDecided) {
      await appendTaskEvent(ctx, {
        taskId: task.task_id,
        eventType: "note_added",
        actorUserId: user._id,
        actorRole,
        previousStatus: task.status,
        newStatus: task.status,
        evidenceDraftId: earlierParentId,
        evidenceVersionHash: recorded.object_hash,
        reason: `Active periods on decided evidence ${earlierParentId} were retired by a later set on ${parent.evidence_draft_id}. The review decision refers to version ${previousHash} and does not extend to the current version ${recorded.object_hash}.`,
      });
    }
  }
  // the cards saved with the draft are now rows
  if (parent.pending_occupancy_cards !== undefined) {
    await ctx.db.patch(parent._id, { pending_occupancy_cards: undefined, updated_at: now });
  }
  if (args.links !== undefined && args.links.length > 0) await upsertOccupancyLinks(ctx, task, parent, args.links, now);
  const occupancyIds: string[] = [];
  for (const segment of [...args.segments].sort((a, b) => a.segment_index - b.segment_index)) {
    const location = resolveLocation(segment, point!);
    const occupancyId = `${task.task_id}:${user._id}:occupancy:${args.submissionToken}:${segment.segment_index}`;
    occupancyIds.push(occupancyId);
    const trimmed = (value: string | undefined) => (value?.trim() ? value.trim() : undefined);
    await ctx.db.insert("site_occupancies", {
      occupancy_id: occupancyId,
      task_id: task.task_id,
      parent_evidence_draft_id: parent.evidence_draft_id,
      claim_status: "submitted",
      contract_version: segment.contract_version,
      submission_key: args.submissionKey,
      segment_index: segment.segment_index,
      start_mode: segment.start_mode,
      ...(trimmed(segment.start_date) ? { start_date: trimmed(segment.start_date) } : {}),
      ...(trimmed(segment.start_not_earlier_than) ? { start_not_earlier_than: trimmed(segment.start_not_earlier_than) } : {}),
      ...(trimmed(segment.start_not_later_than) ? { start_not_later_than: trimmed(segment.start_not_later_than) } : {}),
      start_precision: startPrecision(segment),
      start_basis: segment.start_basis,
      end_mode: segment.end_mode,
      ...(trimmed(segment.end_date) ? { end_date: trimmed(segment.end_date) } : {}),
      ...(trimmed(segment.end_not_earlier_than) ? { end_not_earlier_than: trimmed(segment.end_not_earlier_than) } : {}),
      ...(trimmed(segment.end_not_later_than) ? { end_not_later_than: trimmed(segment.end_not_later_than) } : {}),
      end_precision: endPrecision(segment),
      end_basis: segment.end_basis,
      ...(segment.end_reason !== undefined ? { end_reason: segment.end_reason } : {}),
      ...(trimmed(segment.still_active_asof) ? { still_active_asof: trimmed(segment.still_active_asof) } : {}),
      ...(trimmed(segment.successor_site_id) ? { successor_site_id: trimmed(segment.successor_site_id) } : {}),
      ...(segment.use_frequency !== undefined ? { use_frequency: segment.use_frequency } : {}),
      location_relation: segment.location_relation,
      latitude: location.latitude,
      longitude: location.longitude,
      location_mode: location.location_mode,
      location_basis: location.location_basis,
      ...(location.uncertainty_radius_m !== undefined ? { uncertainty_radius_m: location.uncertainty_radius_m } : {}),
      ...(location.location_wording ? { location_wording: location.location_wording } : {}),
      location_confidence: location.location_confidence,
      confidence: segment.confidence,
      confidence_basis: segment.confidence_basis.trim(),
      source_basis: segment.source_basis,
      source_title: segment.source_title.trim(),
      ...(trimmed(segment.source_reference) ? { source_reference: trimmed(segment.source_reference) } : {}),
      source_account: segment.source_account.trim(),
      ...(trimmed(segment.uncertainty_note) ? { uncertainty_note: trimmed(segment.uncertainty_note) } : {}),
      privacy_flag: segment.privacy_flag as "clear" | "needs_review" | "restricted",
      // occupancy_v2 fields (definition 0.1.7)
      ...(segment.link_id !== undefined ? { link_id: segment.link_id } : {}),
      ...(segment.card_kind !== undefined ? { card_kind: segment.card_kind } : {}),
      ...(segment.occurrence !== undefined ? { occurrence: segment.occurrence } : {}),
      ...(segment.established_basis !== undefined ? { established_basis: [...segment.established_basis] } : {}),
      ...(segment.coverage !== undefined ? { coverage: segment.coverage } : {}),
      ...(segment.source_kind !== undefined ? { source_kind: segment.source_kind } : {}),
      ...(trimmed(segment.second_source_reference) ? { second_source_reference: trimmed(segment.second_source_reference) } : {}),
      created_by: user._id,
      created_at: now,
      updated_at: now,
      ...(segment.confirmed_dates !== undefined ? { confirmed_dates: segment.confirmed_dates } : {}),
    });
  }
  const derived = await rederive(ctx, task, parent, user._id, actorRole, now);
  await appendTaskEvent(ctx, {
    taskId: task.task_id,
    eventType: "note_added",
    actorUserId: user._id,
    actorRole,
    previousStatus: args.eventTaskStatus ?? task.status,
    newStatus: args.eventTaskStatus ?? task.status,
    reason: `Recorded ${args.segments.length} occupancy period${args.segments.length === 1 ? "" : "s"}; derived ${derived.years.length} census-year proposal${derived.years.length === 1 ? "" : "s"} awaiting reviewer confirmation.`,
    evidenceDraftId: parent.evidence_draft_id,
    clientContext: args.clientContext,
  });
  return { occupancyIds, derived };
}

// from the date in DECISION_DEFAULTS.refuse_v1_writes_from
// (none yet) an ra's new periods must be occupancy_v2. the bulk import and
// the seeds keep writing v1 until that cut-over is ruled
export function assertV1WritesAccepted(
  segments: readonly OccupancySegmentInput[],
  now: number,
  from: string | null = DECISION_DEFAULTS.refuse_v1_writes_from,
): void {
  if (v1WritesRefused(now, from) && segments.some((s) => s.contract_version !== OCCUPANCY_CONTRACT_V2)) {
    throw new Error("This portal version records periods in the old format, which is no longer accepted. Reload the portal and enter the periods again.");
  }
}

// the set's community-use links become rows keyed by (parent, link_id).
// a resubmission updates a link's attributes and keeps its community_id; a
// link the new set no longer names stays on record
async function upsertOccupancyLinks(
  ctx: MutationCtx,
  task: Doc<"tasks">,
  parent: Doc<"evidence_drafts">,
  links: readonly OccupancyLinkAttributes[],
  now: number,
): Promise<void> {
  const trimmed = (value: string | undefined) => (value?.trim() ? value.trim() : undefined);
  for (const link of links) {
    const fields = {
      community_label: trimmed(link.community_label),
      community_role: link.community_role as Doc<"occupancy_links">["community_role"],
      participation_mode: link.participation_mode as Doc<"occupancy_links">["participation_mode"],
      async_basis: link.async_basis as Doc<"occupancy_links">["async_basis"],
      space_label: trimmed(link.space_label),
      organising_body_label: trimmed(link.organising_body_label),
      worship_form_label: trimmed(link.worship_form_label),
      tradition_label: trimmed(link.tradition_label),
      grouping_basis: link.grouping_basis as Doc<"occupancy_links">["grouping_basis"],
      grouping_note: trimmed(link.grouping_note),
      updated_at: now,
    };
    const existing = await ctx.db
      .query("occupancy_links")
      .withIndex("by_parent_link", (q) => q.eq("parent_draft_id", parent.evidence_draft_id).eq("link_id", link.link_id))
      .first();
    if (existing !== null) {
      await ctx.db.patch(existing._id, fields);
    } else {
      const defined = Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== undefined)) as typeof fields;
      await ctx.db.insert("occupancy_links", {
        parent_draft_id: parent.evidence_draft_id,
        task_id: task.task_id,
        link_id: link.link_id,
        ...defined,
        created_at: now,
      });
    }
  }
}

// lists the task's periods: reviewers see all, an ra sees their own
export const listTaskOccupancies = query({
  args: {
    taskId: v.string(),
    limit: v.optional(v.number()),
  },
  returns: v.array(siteOccupancyDoc),
  handler: async (ctx, args) => {
    const user = await requireUser(ctx, ["ra", "reviewer", "curator", "admin"]);
    const task = await getTaskOrThrow(ctx, args.taskId);
    const limit = Math.min(Math.max(Math.trunc(args.limit ?? 100), 1), 200);
    const rows = await ctx.db
      .query("site_occupancies")
      .withIndex("by_task_and_created_at", (q) => q.eq("task_id", task.task_id))
      .order("desc")
      .take(limit);
    if (canReview(user.roles)) return rows;
    assertOwnsOrCanReview(user._id, user.roles, task.assigned_to);
    return rows.filter((row) => row.created_by === user._id);
  },
});

// the community-use links of one evidence record's current periods, read by
// the link ids those periods name, so the form can restore each link's
// attributes onto its first card however many earlier revisions left links
// behind. an investigator reads only the links of evidence they submitted
export const listOccupancyLinks = query({
  args: { parentDraftId: v.string() },
  returns: v.array(occupancyLinkDoc),
  handler: async (ctx, args) => {
    const user = await requireUser(ctx, ["ra", "reviewer", "curator", "admin"]);
    assertMaxString("parent evidence draft id", args.parentDraftId, MEDIUM_TEXT_MAX);
    const parent = await getParentEvidenceOrThrow(ctx, args.parentDraftId);
    if (parent.created_by !== user._id && !canReview(user.roles)) {
      throw new Error("Only the investigator who submitted this evidence, or a reviewer, can read its community links.");
    }
    return await linksNamedBy(ctx, args.parentDraftId, await activeOccupancies(ctx, args.parentDraftId));
  },
});

// the derived proposals and their trail for one task
export const listDerivedStates = query({
  args: { taskId: v.string() },
  returns: v.object({
    presence: v.array(derivedTargetYearStateDoc),
    locations: v.array(derivedYearLocationDoc),
    functions: v.array(derivedTargetYearFunctionDoc),
    events: v.array(derivedStateEventDoc),
    // definition 0.1.7: the task's community-use links and reviewer bridges
    links: v.optional(v.array(occupancyLinkDoc)),
    bridges: v.optional(v.array(occupancyBridgeDoc)),
  }),
  handler: async (ctx, args) => {
    const user = await requireUser(ctx, ["ra", "reviewer", "curator", "admin"]);
    const task = await getTaskOrThrow(ctx, args.taskId);
    if (!canReview(user.roles)) {
      assertOwnsOrCanReview(user._id, user.roles, task.assigned_to);
    }
    const presence = await ctx.db
      .query("derived_target_year_states")
      .withIndex("by_task", (q) => q.eq("task_id", task.task_id))
      .collect();
    const locations = await ctx.db
      .query("derived_year_locations")
      .withIndex("by_task", (q) => q.eq("task_id", task.task_id))
      .collect();
    const functions = await ctx.db
      .query("derived_target_year_functions")
      .withIndex("by_task", (q) => q.eq("task_id", task.task_id))
      .collect();
    const events = await ctx.db
      .query("derived_state_events")
      .withIndex("by_task_and_created_at", (q) => q.eq("task_id", task.task_id))
      .order("desc")
      .take(200);
    const parents = [...new Set(presence.map((row) => row.parent_evidence_draft_id))].slice(0, 20);
    const links: Doc<"occupancy_links">[] = [];
    const bridges: Doc<"occupancy_bridges">[] = [];
    for (const parentId of parents) {
      links.push(...(await linksNamedBy(ctx, parentId, await activeOccupancies(ctx, parentId))));
      bridges.push(...(await allBridgeRows(ctx, parentId)));
    }
    return { presence, locations, functions, events, links, bridges };
  },
});

// records the author's set of periods for a submitted evidence record and
// derives the per-year proposals; a resubmission supersedes the earlier set
export const submitOccupanciesArgs = v.object({
    clientSubmissionId: v.string(),
    taskId: v.string(),
    parentEvidenceDraftId: v.string(),
    segments: v.array(occupancySegmentInput),
    // occupancy_v2: one entry per community-use link the periods name
    links: v.optional(v.array(occupancyLinkInput)),
    chain: v.optional(functionChainInput),
    clientContext: v.optional(occupancyClientContext),
  });


// shared transaction body; the legacy endpoint retains its input and result contracts
export async function submitOccupanciesHandler(ctx: MutationCtx, args: typeof submitOccupanciesArgs.type): Promise<typeof submitOccupanciesResult.type> {
    const user = await requireUser(ctx, ["ra", "reviewer", "curator", "admin"]);
    assertRapidSubmissionId(args.clientSubmissionId);
    assertMaxString("task id", args.taskId, MEDIUM_TEXT_MAX);
    assertMaxString("parent evidence draft id", args.parentEvidenceDraftId, MEDIUM_TEXT_MAX);
    assertMaxString("portal version", args.clientContext?.portal_version, SHORT_TEXT_MAX);
    assertClientContextLimit(args.clientContext);

    const submissionKey = `${user._id}:${args.clientSubmissionId}`;
    const existing = await ctx.db
      .query("site_occupancies")
      .withIndex("by_submission_key", (q) => q.eq("submission_key", submissionKey))
      .take(21);
    if (existing.length > 0) {
      if (existing[0].created_by !== user._id) {
        throw new Error("The submission identifier is already in use.");
      }
      return {
        occupancy_ids: existing.map((row) => row.occupancy_id),
        derived_years: [],
        conflict_years: [],
        deduped: true,
      };
    }

    const task = await getTaskOrThrow(ctx, args.taskId);
    const parent = await getParentEvidenceOrThrow(ctx, args.parentEvidenceDraftId);
    if (!ACTIVE_HISTORY_STATUSES.has(task.status)) {
      throw new Error("This task is closed for history entry. Ask JB to reopen it before adding periods.");
    }
    if (parent.task_id !== task.task_id || !isHistoricalClaimParentContract(parent.observation_contract_version)) {
      throw new Error("Periods must attach to submitted rapid or guided evidence for this task.");
    }
    if (parent.created_by !== user._id) {
      throw new Error("Only the investigator who submitted the parent evidence can record its periods.");
    }
    if (parent.draft_status !== "submitted" && parent.draft_status !== "unresolved_note") {
      throw new Error("Record periods against the latest submitted evidence record, not an earlier version.");
    }
    // deep-time stage 1: periods give their parent a new evidence version, so
    // a parent never submitted meets the date checks stage 1 adds first
    if (await isFirstSubmission(ctx, parent)) {
      assertEvidenceDraftDates(parent, dateFloorYear(task.country_code));
    }
    const now = Date.now();
    const referenceDate = occupancyReferenceDate(parent.source_date_or_capture_date, now);
    const point = taskPoint(task);
    assertOccupancySet(args.segments, referenceDate, point, dateFloorYear(task.country_code), args.links);
    assertV1WritesAccepted(args.segments, now);

    await intakeRateLimiter.limit(ctx, "occupancyPerUser", { key: user._id, throws: true });
    await intakeRateLimiter.limit(ctx, "occupancyGlobal", { throws: true });

    const actorRole = chooseActorRole(user, ["ra", "reviewer", "curator", "admin"]);
    const { occupancyIds, derived } = await recordOccupancySet(ctx, {
      task,
      parent,
      user,
      actorRole,
      submissionKey,
      submissionToken: args.clientSubmissionId,
      segments: args.segments,
      links: args.links,
      now,
      clientContext: args.clientContext,
    });
    let functionYears: number[] = [];
    if (args.chain !== undefined) {
      const recorded = await recordFunctionChain(ctx, {
        task,
        parent,
        user,
        actorRole,
        submissionKey,
        submissionToken: args.clientSubmissionId,
        chain: args.chain,
        segments: args.segments,
        links: args.links,
        referenceDate,
        now,
      });
      functionYears = recorded.derivedYears;
    }
    // periods recorded against submitted evidence change what was
    // submitted: the parent takes a child version naming the new set
    const version = await recordEvidenceVersion(ctx, {
      draftRowId: parent._id,
      actor: user,
      kind: "occupancy_set_recorded",
      now,
      idempotencyKey: `periods:${submissionKey}`,
    });
    await appendTaskEvent(ctx, {
      taskId: task.task_id,
      eventType: "note_added",
      actorUserId: user._id,
      actorRole,
      previousStatus: task.status,
      newStatus: task.status,
      evidenceDraftId: parent.evidence_draft_id,
      evidenceVersionHash: version.object_hash,
      reason: `Recorded ${args.segments.length} period${args.segments.length === 1 ? "" : "s"} as evidence version ${version.object_hash.slice(0, 19)}.`,
    });
    return {
      occupancy_ids: occupancyIds,
      derived_years: derived.years,
      conflict_years: derived.conflicts,
      derived_function_years: functionYears,
      deduped: false,
    };
  }

export const submitOccupancies = mutation({
  args: submitOccupanciesArgs.fields,
  returns: submitOccupanciesResult,
  handler: submitOccupanciesHandler,
});

type DecisionAction = "confirm" | "override" | "reject";

// a draft submitted before evidence versioning has no recorded version, so
// its observed census years live only on the row, and a reviewer's write
// over an observed year would leave nothing to restore on a rejection or a
// reset. before the first such write the row is recorded as it stands, as a
// migration copy of a pre-contract submission (the contributor stays the
// source, and the copy never claims a hash existed at submission). a row
// that already names a version, or a year the contributor did not observe,
// needs no copy: the reviewer's own version, recorded at the end of the
// decision, keeps every year it did not write
const BEFORE_REVIEWER_WRITE_RUN = "before-first-reviewer-write";
async function versionBeforeFirstReviewerWrite(
  ctx: MutationCtx,
  user: Doc<"users">,
  parentId: Id<"evidence_drafts">,
  year: number,
  now: number,
): Promise<void> {
  const latest = await ctx.db.get(parentId);
  if (latest === null || latest.evidence_version_hash !== undefined) return;
  if (contributorObservedStatuses(latest)[String(year)] === undefined) return;
  await recordEvidenceVersion(ctx, {
    draftRowId: parentId,
    actor: user,
    kind: "migration_copy",
    now,
    migration: { runId: BEFORE_REVIEWER_WRITE_RUN },
    idempotencyKey: `migration:${BEFORE_REVIEWER_WRITE_RUN}:${latest.evidence_draft_id}`,
    reason: "Pre-contract submission recorded before a reviewer's first write over its census years.",
  });
}

// the shared body of a per-year decision; returns the status written
export async function applyYearDecision(
  ctx: MutationCtx,
  user: Doc<"users">,
  task: Doc<"tasks">,
  parent: Doc<"evidence_drafts">,
  presence: Doc<"derived_target_year_states">,
  action: DecisionAction,
  note: string | undefined,
  override: { status?: DerivedPresenceStatus; use_level?: DerivedUseLevel; latitude?: number; longitude?: number; uncertainty_radius_m?: number } | undefined,
  now: number,
): Promise<string | null> {
  const year = presence.target_year;
  if (action !== "reject") await versionBeforeFirstReviewerWrite(ctx, user, parent._id, year, now);
  // a confirmation or override settles any pending result and records
  // the definition it was made under
  const settled = { pending_rederivation: undefined, confirmed_definition_stamp: currentDefinitionStamp() };
  type YearStatus = NonNullable<Doc<"evidence_drafts">["target_year_statuses"]>[string];
  type YearBasis = NonNullable<Doc<"evidence_drafts">["target_year_basis"]>[string];
  const gapYearsAfter = (latest: Doc<"evidence_drafts">, gap: number | undefined): Record<string, number> => {
    const next = { ...((latest.target_year_gap_years ?? {}) as Record<string, number>) };
    if (gap === undefined) delete next[String(year)];
    else next[String(year)] = gap;
    return next;
  };
  const actorRole = chooseActorRole(user, ["reviewer", "curator", "admin"]);
  const currentYearLocations = async () => (await locationRows(ctx, parent.evidence_draft_id)).filter(
    (row) => row.target_year === year && row.review_state !== "superseded",
  );
  let yearLocations = await currentYearLocations();
  const before = { presence: snapshotPresence(presence), locations: snapshotLocations(yearLocations) };
  let written: string | null = null;
  // confirming or overriding a year that waits on a newer derivation, or
  // one stored under an earlier version whose result the current derivation
  // repeats, takes the current derivation first: its status, rule, level,
  // version and hash, and the year's locations derived with it. an override
  // then applies the reviewer's changes on top, so no decided year stays
  // under the earlier derivation, and a bridge refused over it can then be
  // recorded. a year from an earlier version that the current derivation
  // would change, with no pending result shown, is decided as shown
  let settledUnderCurrent = false;
  const earlierVersion = presence.derivation_version !== OCCUPANCY_DERIVATION_VERSION;
  if (action !== "reject" && (presence.pending_rederivation !== undefined || earlierVersion)) {
    const inputs = await derivationInputs(ctx, parent.evidence_draft_id);
    const targetYears = taskTargetYears(task);
    const { presences, hashForYear } = deriveForParent(inputs, targetYears);
    const fresh = presences.find((p) => p.target_year === year);
    if (fresh === undefined && presence.pending_rederivation !== undefined) {
      throw new Error(`The newer derivation gives no ${year} state; reject this year, or re-derive the record before deciding it.`);
    }
    // the pending result is what the reviewer was shown: a current
    // derivation that no longer repeats it is never taken in its place
    if (fresh !== undefined && presence.pending_rederivation !== undefined && pendingDiffers(presence.pending_rederivation, fresh)) {
      throw new Error(`The newer ${year} result has changed since it was recorded; reject this year, or re-derive the record before deciding it.`);
    }
    const freshLocations = deriveLocations(inputs.segments, presences, targetYears).filter((l) => l.target_year === year);
    // a year from an earlier version settles only when the current
    // derivation repeats both its status and its location results, so a
    // kept location row never carries a label it was not derived under
    const locationKey = (rows: readonly { occupancy_id: string; rule_id: string; location_status: string }[]) =>
      rows.map((l) => `${l.occupancy_id}|${l.rule_id}|${l.location_status}`).sort().join(",");
    const repeats = fresh !== undefined && !wouldChange(presence, fresh) && locationKey(freshLocations) === locationKey(yearLocations);
    if (fresh !== undefined && (presence.pending_rederivation !== undefined || repeats)) {
      settledUnderCurrent = true;
      // the contributor's own reading of the year, restored from beneath an
      // earlier reviewer decision, as rederive reads it
      let observedStatus = contributorObservedStatuses(parent)[String(year)];
      if (REVIEWER_SET_BASES.has(((parent.target_year_basis ?? {}) as Record<string, string>)[String(year)] ?? "")) {
        const own = (await observedYearsBeneathDecisions(ctx, parent.evidence_draft_id, [year])).get(String(year)) ?? null;
        if (own !== null) observedStatus = own.status;
      }
      const conflict = presenceConflicts(observedStatus, fresh.derived_status);
      if (action === "confirm" && conflict) {
        throw new Error(`The derived ${year} state conflicts with an observed status; override it with a note or reject it.`);
      }
      const inputsHash = hashForYear(year);
      const refreshed = {
        derived_status: fresh.derived_status,
        rule_id: fresh.rule_id,
        use_level: fresh.use_level,
        segment_rules: fresh.segment_rules,
        derivation_version: OCCUPANCY_DERIVATION_VERSION,
        inputs_hash: inputsHash,
        conflicts_observation: conflict,
        link_statuses: fresh.link_statuses ?? [],
        communities_in_use: fresh.communities_in_use ?? null,
        bridgeable: fresh.bridgeable,
        bridgeable_gaps: fresh.bridgeable_gaps,
      };
      // an override that keeps the year in use keeps a corrected location row
      // the newer derivation no longer gives (a pending not in use has none),
      // under the version it was derived with; every other row is replaced
      const effectiveStatus = action === "override" ? (override?.status ?? fresh.derived_status) : fresh.derived_status;
      const freshIds = new Set(freshLocations.map((l) => l.occupancy_id));
      const keptCorrections = presence.pending_rederivation !== undefined && action === "override" && effectiveStatus !== "absent"
        ? yearLocations.filter((l) => !freshIds.has(l.occupancy_id) && (l.override_latitude !== undefined || l.override_uncertainty_radius_m !== undefined))
        : [];
      // checked before any write: a point or radius needs a location row
      if (action === "override" && override !== undefined && (override.latitude !== undefined || override.uncertainty_radius_m !== undefined)
        && (presence.pending_rederivation !== undefined ? freshLocations.length + keptCorrections.length : yearLocations.length) === 0) {
        throw new Error(`The ${year} state as now derived has no location to correct, so a point or radius would not be kept. Override the status alone, then record the place's location for that year in its periods.`);
      }
      await ctx.db.patch(presence._id, refreshed);
      if (presence.pending_rederivation !== undefined) {
        const kept = new Set(keptCorrections.map((l) => l._id));
        for (const row of yearLocations) {
          if (kept.has(row._id)) continue;
          await ctx.db.patch(row._id, { review_state: "superseded", updated_at: now });
        }
        await insertYearLocations(ctx, task, parent, year, freshLocations, inputsHash, "reviewer_confirmed", now);
        // an override keeps an earlier reviewer correction of a period's
        // location ("leave blank to keep"); the fields it supplies apply on top
        if (action === "override") {
          const corrected = new Map(yearLocations
            .filter((l) => l.override_latitude !== undefined || l.override_uncertainty_radius_m !== undefined)
            .map((l) => [l.occupancy_id, l]));
          for (const row of await currentYearLocations()) {
            const earlier = corrected.get(row.occupancy_id);
            if (earlier === undefined) continue;
            await ctx.db.patch(row._id, {
              ...(earlier.override_latitude !== undefined ? { override_latitude: earlier.override_latitude, override_longitude: earlier.override_longitude } : {}),
              ...(earlier.override_uncertainty_radius_m !== undefined ? { override_uncertainty_radius_m: earlier.override_uncertainty_radius_m } : {}),
              updated_at: now,
            });
          }
        }
      } else {
        // the same result under the current version: the year's location
        // rows, with any earlier reviewer correction, stay; only their
        // version and hash move with the year
        for (const row of yearLocations) {
          await ctx.db.patch(row._id, { derivation_version: OCCUPANCY_DERIVATION_VERSION, inputs_hash: inputsHash, updated_at: now });
        }
      }
      presence = { ...presence, ...refreshed, pending_rederivation: undefined };
      yearLocations = await currentYearLocations();
    }
  }
  // a decision that writes not in use for a year settled under the current
  // derivation takes away any location row kept from an earlier version (an
  // earlier override kept it while the year was in use): the current
  // derivation gives a not-in-use year no location
  const dropKeptLocations = async (status: string) => {
    if (status !== "absent" || presence.derivation_version !== OCCUPANCY_DERIVATION_VERSION) return;
    for (const row of yearLocations.filter((l) => l.derivation_version !== OCCUPANCY_DERIVATION_VERSION)) {
      await ctx.db.patch(row._id, { review_state: "superseded", updated_at: now });
    }
    yearLocations = await currentYearLocations();
  };
  if (!settledUnderCurrent && action === "confirm" && presence.conflicts_observation) {
    throw new Error(`The derived ${year} state conflicts with an observed status; override it with a note or reject it.`);
  }
  if (action === "confirm") {
    await dropKeptLocations(presence.derived_status);
    await ctx.db.patch(presence._id, { review_state: "reviewer_confirmed", override_status: undefined, ...settled, updated_at: now });
    for (const row of yearLocations) {
      if (row.review_state !== "reviewer_confirmed") await ctx.db.patch(row._id, { review_state: "reviewer_confirmed", updated_at: now });
    }
    written = presence.derived_status;
    // a year a reviewer bridged keeps that basis and its gap
    const bridged = presence.rule_id === "bridged";
    // merge into the row as it stands now: a batch confirmation decides
    // several years against one parent doc, and each write must keep the
    // earlier years' statuses
    const latest = (await ctx.db.get(parent._id)) ?? parent;
    await ctx.db.patch(parent._id, {
      target_year_statuses: { ...((latest.target_year_statuses ?? {}) as Record<string, YearStatus>), [String(year)]: presence.derived_status },
      target_year_basis: { ...((latest.target_year_basis ?? {}) as Record<string, YearBasis>), [String(year)]: bridged ? "bridged" : "reviewer_confirmed_derivation" },
      target_year_gap_years: gapYearsAfter(latest, bridged ? presence.bridgeable?.gap_years : undefined),
      // r-f1': the level of use is confirmed with the presence
      target_year_use_levels: useLevelsAfter(latest, year, presence.derived_status === "present" ? presence.use_level : undefined),
      updated_at: now,
    });
  } else if (action === "override") {
    if (override === undefined || (override.status === undefined && override.use_level === undefined && override.latitude === undefined && override.longitude === undefined && override.uncertainty_radius_m === undefined)) {
      throw new Error("An override needs a status, a point, or a radius.");
    }
    if ((override.latitude === undefined) !== (override.longitude === undefined)) {
      throw new Error("An overriding point needs both latitude and longitude.");
    }
    // the rows that will survive this decision: writing not in use takes
    // away a row kept from an earlier version (dropKeptLocations)
    const surviving = (override.status ?? presence.derived_status) === "absent" && presence.derivation_version === OCCUPANCY_DERIVATION_VERSION
      ? yearLocations.filter((l) => l.derivation_version === OCCUPANCY_DERIVATION_VERSION)
      : yearLocations;
    if ((override.latitude !== undefined || override.uncertainty_radius_m !== undefined) && surviving.length === 0) {
      throw new Error(`The ${year} state as now derived has no location to correct, so a point or radius would not be kept. Override the status alone, then record the place's location for that year in its periods.`);
    }
    const status = override.status ?? presence.derived_status;
    await dropKeptLocations(status);
    await ctx.db.patch(presence._id, { review_state: "reviewer_overridden", override_status: status, ...settled, updated_at: now });
    for (const row of yearLocations) {
      await ctx.db.patch(row._id, {
        review_state: "reviewer_overridden",
        ...(override.latitude !== undefined ? { override_latitude: override.latitude, override_longitude: override.longitude } : {}),
        ...(override.uncertainty_radius_m !== undefined ? { override_uncertainty_radius_m: override.uncertainty_radius_m } : {}),
        updated_at: now,
      });
    }
    written = status;
    const latest = (await ctx.db.get(parent._id)) ?? parent;
    await ctx.db.patch(parent._id, {
      target_year_statuses: { ...((latest.target_year_statuses ?? {}) as Record<string, YearStatus>), [String(year)]: status },
      target_year_basis: { ...((latest.target_year_basis ?? {}) as Record<string, YearBasis>), [String(year)]: "reviewer_override" },
      target_year_gap_years: gapYearsAfter(latest, undefined),
      // an overriding present carries the reviewer's level of use, else
      // the derived one; any other status carries none
      target_year_use_levels: useLevelsAfter(latest, year, status === "present" ? (override.use_level ?? presence.use_level) : undefined),
      updated_at: now,
    });
  } else {
    await ctx.db.patch(presence._id, { review_state: "reviewer_rejected", override_status: undefined, updated_at: now });
    for (const row of yearLocations) {
      await ctx.db.patch(row._id, { review_state: "reviewer_rejected", updated_at: now });
    }
    // a status an earlier confirmation, override or bridge wrote for the
    // year no longer rests on a decision: it leaves the draft with its
    // basis, gap and level, and the contributor's own observation stays
    await clearReviewerSetYears(ctx, parent, [year], now);
  }
  const afterPresence = await ctx.db.get(presence._id);
  const afterLocations = (await locationRows(ctx, parent.evidence_draft_id)).filter(
    (row) => row.target_year === year && row.review_state !== "superseded",
  );
  await appendDerivedEvent(ctx, {
    taskId: task.task_id,
    parentEvidenceDraftId: parent.evidence_draft_id,
    targetYear: year,
    action: action === "confirm" ? "confirmed" : action === "override" ? "overridden" : "rejected",
    actorUserId: user._id,
    actorRole,
    before,
    after: { presence: snapshotPresence(afterPresence), locations: snapshotLocations(afterLocations), written_status: written },
    ...(note !== undefined ? { note } : {}),
    now,
  });
  return written;
}

async function reviewerAndParent(
  ctx: MutationCtx,
  taskId: string,
  parentEvidenceDraftId: string,
): Promise<{ user: Doc<"users">; task: Doc<"tasks">; parent: Doc<"evidence_drafts"> }> {
  const user = await requireUser(ctx, ["reviewer", "curator", "admin"]);
  const task = await getTaskOrThrow(ctx, taskId);
  const parent = await getParentEvidenceOrThrow(ctx, parentEvidenceDraftId);
  if (parent.task_id !== task.task_id) {
    throw new Error("The evidence record belongs to a different task.");
  }
  // author-cannot-accept-own holds for derived years as for decisions
  if (parent.created_by === user._id) {
    throw new Error("You submitted this evidence; another team member must confirm its derived years.");
  }
  // a derivation decision writes census-year statuses, use levels, or
  // denominations onto the parent row, so it is a content write and obeys
  // the lifecycle rule: only a record awaiting review takes one. a decided
  // record is what its decision refers to; a superseded or withdrawn one is
  // retired. reopen the task and correct through a revision instead
  if (parent.draft_status !== "submitted" && parent.draft_status !== "unresolved_note") {
    throw new Error("This evidence record is decided, superseded, or withdrawn and stays on record. Reopen the task and decide the derived years on the current submission instead.");
  }
  return { user, task, parent };
}

// pr-f: one reviewer action on one derived census-year denomination;
// confirm writes the derived label (an uncertain year has none, so it
// needs an override naming the label or a rejection), override writes
// the reviewer's label, reject writes nothing
async function applyFunctionDecision(
  ctx: MutationCtx,
  user: Doc<"users">,
  task: Doc<"tasks">,
  parent: Doc<"evidence_drafts">,
  row: Doc<"derived_target_year_functions">,
  action: DecisionAction,
  note: string | undefined,
  overrideLabel: string | undefined,
  now: number,
): Promise<string | null> {
  const year = row.target_year;
  const actorRole = chooseActorRole(user, ["reviewer", "curator", "admin"]);
  const before = snapshotFunction(row);
  let written: string | null = null;
  const writeLabel = async (label: string, basis: "reviewer_confirmed_derivation" | "reviewer_override") => {
    const latest = (await ctx.db.get(parent._id)) ?? parent;
    await ctx.db.patch(parent._id, {
      target_year_denominations: { ...((latest.target_year_denominations ?? {}) as Record<string, string>), [String(year)]: label },
      target_year_denomination_basis: { ...((latest.target_year_denomination_basis ?? {}) as Record<string, "source_observation" | "reviewer_confirmed_derivation" | "reviewer_override">), [String(year)]: basis },
      updated_at: now,
    });
  };
  if (action === "confirm") {
    if (row.derived_status !== "stated" || row.label === undefined) {
      throw new Error(`The derived ${year} denomination is uncertain (${row.candidate_labels.join(" or ")}); override it with the label the source supports, or reject it.`);
    }
    await ctx.db.patch(row._id, { review_state: "reviewer_confirmed", override_label: undefined, updated_at: now });
    written = row.label;
    await writeLabel(row.label, "reviewer_confirmed_derivation");
  } else if (action === "override") {
    const label = overrideLabel?.trim() ?? "";
    if (label.length < 2) throw new Error("An override of a derived denomination needs the label to write.");
    assertMaxString("override label", label, SHORT_TEXT_MAX);
    await ctx.db.patch(row._id, { review_state: "reviewer_overridden", override_label: label, updated_at: now });
    written = label;
    await writeLabel(label, "reviewer_override");
  } else {
    await ctx.db.patch(row._id, { review_state: "reviewer_rejected", override_label: undefined, updated_at: now });
  }
  const after = await ctx.db.get(row._id);
  await appendDerivedEvent(ctx, {
    taskId: task.task_id,
    parentEvidenceDraftId: parent.evidence_draft_id,
    targetYear: year,
    action: action === "confirm" ? "confirmed" : action === "override" ? "overridden" : "rejected",
    derivation: "function",
    actorUserId: user._id,
    actorRole,
    before,
    after: { function: snapshotFunction(after), written_label: written },
    ...(note !== undefined ? { note } : {}),
    now,
  });
  return written;
}

// one reviewer action on one derived census year (presence by default;
// derivation "function" decides the year's denomination instead)
export const decideDerivedYear = mutation({
  args: {
    taskId: v.string(),
    parentEvidenceDraftId: v.string(),
    targetYear: v.number(),
    action: v.union(v.literal("confirm"), v.literal("override"), v.literal("reject")),
    derivation: v.optional(v.union(v.literal("presence"), v.literal("function"))),
    note: v.optional(v.string()),
    override: v.optional(v.object({
      status: v.optional(derivedPresenceStatus),
      // r-f1': an overriding present may name its level of use
      use_level: v.optional(derivedUseLevel),
      latitude: v.optional(v.number()),
      longitude: v.optional(v.number()),
      uncertainty_radius_m: v.optional(v.number()),
      label: v.optional(v.string()),
    })),
    // the year as the reviewer saw it: its status, rule and any pending
    // newer result. when given, a year that changed since is refused
    expected: v.optional(v.object({
      derived_status: v.string(),
      rule_id: v.string(),
      pending_status: v.optional(v.string()),
    })),
  },
  returns: v.object({
    target_year: v.number(),
    review_state: v.string(),
    written_status: v.union(v.string(), v.null()),
  }),
  handler: async (ctx, args) => {
    const { user, task, parent } = await reviewerAndParent(ctx, args.taskId, args.parentEvidenceDraftId);
    assertMaxString("decision note", args.note, TASK_REASON_MAX);
    const note = args.note?.trim();
    if (args.action !== "confirm" && (note ?? "").length < DECISION_NOTE_MIN) {
      throw new Error(`An override or rejection needs a note of at least ${DECISION_NOTE_MIN} characters.`);
    }
    if (args.derivation === "function") {
      const row = (await functionRows(ctx, parent.evidence_draft_id)).find(
        (r) => r.target_year === args.targetYear && r.review_state !== "superseded",
      );
      if (row === undefined) {
        throw new Error(`No derived denomination exists for ${args.targetYear} on this evidence record.`);
      }
      const now = Date.now();
      const written = await applyFunctionDecision(ctx, user, task, parent, row, args.action, note, args.override?.label, now);
      const version = args.action === "reject"
        ? { created: false, object_hash: parent.evidence_version_hash ?? "" }
        : await recordEvidenceVersion(ctx, { draftRowId: parent._id, actor: user, kind: "reviewer_derivation_decision", now });
      await appendTaskEvent(ctx, {
        taskId: task.task_id,
        eventType: "note_added",
        actorUserId: user._id,
        actorRole: chooseActorRole(user, ["reviewer", "curator", "admin"]),
        previousStatus: task.status,
        newStatus: task.status,
        evidenceVersionHash: version.created ? version.object_hash : undefined,
        reason: `Derived ${args.targetYear} denomination ${args.action === "confirm" ? "confirmed" : args.action === "override" ? "overridden" : "rejected"}${written ? ` as ${written}` : ""}.`,
        evidenceDraftId: parent.evidence_draft_id,
      });
      const after = await ctx.db.get(row._id);
      return { target_year: args.targetYear, review_state: after?.review_state ?? "derived_unconfirmed", written_status: written };
    }
    const presence = (await presenceRows(ctx, parent.evidence_draft_id)).find(
      (row) => row.target_year === args.targetYear && row.review_state !== "superseded",
    );
    if (presence === undefined) {
      throw new Error(`No derived state exists for ${args.targetYear} on this evidence record.`);
    }
    if (args.expected !== undefined && (
      presence.derived_status !== args.expected.derived_status
      || presence.rule_id !== args.expected.rule_id
      || presence.pending_rederivation?.derived_status !== args.expected.pending_status
    )) {
      throw new Error(`The derived ${args.targetYear} state changed after this view loaded. Look at it again, then decide.`);
    }
    const now = Date.now();
    const yearFields = (row: Doc<"evidence_drafts"> | null) => JSON.stringify([
      row?.target_year_statuses ?? {}, row?.target_year_basis ?? {}, row?.target_year_gap_years ?? {}, row?.target_year_use_levels ?? {},
    ]);
    const draftBefore = yearFields(await ctx.db.get(parent._id));
    const written = await applyYearDecision(ctx, user, task, parent, presence, args.action, note, args.override, now);
    // a confirmation or override writes onto the submitted row, so the
    // reviewer's write is a child version of the contributor's submission;
    // a rejection records one only when it took an earlier reviewer-set
    // status off the row
    const draftChanged = yearFields(await ctx.db.get(parent._id)) !== draftBefore;
    const version = args.action === "reject" && !draftChanged
      ? { created: false, object_hash: parent.evidence_version_hash ?? "" }
      : await recordEvidenceVersion(ctx, { draftRowId: parent._id, actor: user, kind: "reviewer_derivation_decision", now });
    await appendTaskEvent(ctx, {
      taskId: task.task_id,
      eventType: "note_added",
      actorUserId: user._id,
      actorRole: chooseActorRole(user, ["reviewer", "curator", "admin"]),
      previousStatus: task.status,
      newStatus: task.status,
      evidenceVersionHash: version.created ? version.object_hash : undefined,
      reason: `Derived ${args.targetYear} state ${args.action === "confirm" ? "confirmed" : args.action === "override" ? "overridden" : "rejected"}${written ? ` as ${written}` : ""}.`,
      evidenceDraftId: parent.evidence_draft_id,
    });
    const after = await ctx.db.get(presence._id);
    return { target_year: args.targetYear, review_state: after?.review_state ?? "derived_unconfirmed", written_status: written };
  },
});

// confirms every year the ruled criteria allow (rules 1, 2, 4 with l1 or
// no location rows, no conflict); the rest are listed with the reason
// why confirmAllDerived leaves an unconfirmed year to a per-year decision,
// or null when it may confirm it. in use inside a period or in its dated
// boundary year; not in use from stated evidence; unknown, confirmed as
// unknown. a bridge is never made or confirmed here: a reviewer bridges a
// gap with recordBridge. a year waiting on a newer result is decided on its
// own, where the reviewer sees that result
const BULK_CONFIRMABLE_RULES = new Set([
  "inside_interval", "boundary_year_attested",
  "before_stated_founding", "before_stated_reopening", "after_stated_closure", "other_purposes_only",
]);
export function bulkConfirmSkipReason(
  row: Pick<Doc<"derived_target_year_states">, "rule_id" | "derived_status" | "conflicts_observation" | "pending_rederivation">,
  yearLocations: readonly Pick<Doc<"derived_year_locations">, "rule_id">[],
): string | null {
  if (row.rule_id === "bridged") return "a bridged year needs a per-year decision";
  if (row.pending_rederivation !== undefined) return "a year waiting on a newer result needs a per-year decision";
  if (!BULK_CONFIRMABLE_RULES.has(row.rule_id) && row.derived_status !== "unknown") return "uncertain years need a per-year decision";
  if (row.conflicts_observation) return "conflicts with an observed status";
  if (yearLocations.some((l) => l.rule_id !== "occupancy_covers_year")) return "location is uncertain or imputed";
  return null;
}

export const confirmAllDerived = mutation({
  args: {
    taskId: v.string(),
    parentEvidenceDraftId: v.string(),
    note: v.optional(v.string()),
  },
  returns: v.object({
    confirmed: v.array(v.number()),
    skipped: v.array(v.object({ target_year: v.number(), reason: v.string() })),
    confirmed_functions: v.optional(v.array(v.number())),
    skipped_functions: v.optional(v.array(v.object({ target_year: v.number(), reason: v.string() }))),
  }),
  handler: async (ctx, args) => {
    const { user, task, parent } = await reviewerAndParent(ctx, args.taskId, args.parentEvidenceDraftId);
    assertMaxString("decision note", args.note, TASK_REASON_MAX);
    const rows = (await presenceRows(ctx, parent.evidence_draft_id))
      .filter((row) => row.review_state === "derived_unconfirmed")
      .sort((a, b) => a.target_year - b.target_year);
    const locations = (await locationRows(ctx, parent.evidence_draft_id)).filter((row) => row.review_state !== "superseded");
    const confirmed: number[] = [];
    const skipped: { target_year: number; reason: string }[] = [];
    const now = Date.now();
    for (const row of rows) {
      const reason = bulkConfirmSkipReason(row, locations.filter((l) => l.target_year === row.target_year));
      if (reason !== null) {
        skipped.push({ target_year: row.target_year, reason });
        continue;
      }
      await applyYearDecision(ctx, user, task, parent, row, "confirm", args.note?.trim() || undefined, undefined, now + confirmed.length);
      confirmed.push(row.target_year);
    }
    // pr-f (ruling r-f4): a year inside one function state with no window
    // rides the same action; uncertain years need a per-year decision
    const confirmedFunctions: number[] = [];
    const skippedFunctions: { target_year: number; reason: string }[] = [];
    const functionsToDecide = (await functionRows(ctx, parent.evidence_draft_id))
      .filter((row) => row.review_state === "derived_unconfirmed")
      .sort((a, b) => a.target_year - b.target_year);
    for (const row of functionsToDecide) {
      if (row.rule_id !== "inside_state" || row.derived_status !== "stated") {
        skippedFunctions.push({ target_year: row.target_year, reason: "uncertain denomination needs a per-year decision" });
        continue;
      }
      await applyFunctionDecision(ctx, user, task, parent, row, "confirm", args.note?.trim() || undefined, undefined, now + confirmed.length + confirmedFunctions.length);
      confirmedFunctions.push(row.target_year);
    }
    if (confirmed.length > 0 || confirmedFunctions.length > 0) {
      const version = await recordEvidenceVersion(ctx, { draftRowId: parent._id, actor: user, kind: "reviewer_derivation_decision", now });
      await appendTaskEvent(ctx, {
        taskId: task.task_id,
        eventType: "note_added",
        actorUserId: user._id,
        actorRole: chooseActorRole(user, ["reviewer", "curator", "admin"]),
        previousStatus: task.status,
        newStatus: task.status,
        evidenceVersionHash: version.created ? version.object_hash : undefined,
        reason: [
          confirmed.length > 0 ? `Confirmed derived states for ${confirmed.join(", ")}.` : "",
          confirmedFunctions.length > 0 ? `Confirmed derived denominations for ${confirmedFunctions.join(", ")}.` : "",
        ].filter(Boolean).join(" "),
        evidenceDraftId: parent.evidence_draft_id,
      });
    }
    return { confirmed, skipped, confirmed_functions: confirmedFunctions, skipped_functions: skippedFunctions };
  },
});

const BRIDGE_NOTE_MIN = 8;

// a reviewer bridges the years between two records of one
// community. refused unless the current periods leave exactly that gap;
// the bridge enters the derivation, and the bridged target years are
// confirmed with basis bridged and their gap. confirmAllDerived never bridges
export async function recordBridgeForParent(
  ctx: MutationCtx,
  user: Doc<"users">,
  task: Doc<"tasks">,
  parent: Doc<"evidence_drafts">,
  args: { linkId: string; fromYear: number; toYear: number; note: string },
  now: number,
): Promise<{ bridged_years: number[]; gap_years: number }> {
  const note = args.note.trim();
  if (note.length < BRIDGE_NOTE_MIN) {
    throw new Error(`A bridge needs a note of at least ${BRIDGE_NOTE_MIN} characters saying why worship continued between the two records.`);
  }
  assertMaxString("bridge note", note, TASK_REASON_MAX);
  const inputs = await derivationInputs(ctx, parent.evidence_draft_id);
  const gap = bridgeableGaps(inputs.segments).find((g) => g.link_id === args.linkId && g.from_year === args.fromYear && g.to_year === args.toYear);
  if (gap === undefined) {
    throw new Error("These years are not a gap the periods leave between two records of this community. Refresh and choose the gap again.");
  }
  if (inputs.bridges.some((b) => b.link_id === gap.link_id && b.from_year === gap.from_year && b.to_year === gap.to_year)) {
    throw new Error("This gap is already bridged.");
  }
  // a year held under an earlier derivation version would stay as it is,
  // and the bridge would confirm nothing: the reviewer settles it first
  const held = (await presenceRows(ctx, parent.evidence_draft_id)).filter((row) =>
    row.target_year >= gap.from_year && row.target_year <= gap.to_year
    && CONFIRMED_STATES.has(row.review_state) && row.derivation_version !== OCCUPANCY_DERIVATION_VERSION);
  if (held.length > 0) {
    throw new Error(`${held.map((row) => row.target_year).sort((a, b) => a - b).join(", ")} ${held.length === 1 ? "was" : "were"} confirmed under the earlier rules. Confirm or override ${held.length === 1 ? "that year" : "those years"} under the current rules before bridging.`);
  }
  await ctx.db.insert("occupancy_bridges", {
    parent_draft_id: parent.evidence_draft_id,
    task_id: task.task_id,
    link_id: gap.link_id,
    from_year: gap.from_year,
    to_year: gap.to_year,
    gap_years: gap.gap_years,
    reviewer_id: user._id,
    note,
    created_at: now,
    definition_stamp: currentDefinitionStamp(),
    status: "active",
  });
  const actorRole = chooseActorRole(user, ["reviewer", "curator", "admin"]);
  await rederive(ctx, task, parent, user._id, actorRole, now);
  const bridgedYears: number[] = [];
  const rows = (await presenceRows(ctx, parent.evidence_draft_id))
    .filter((row) => row.review_state === "derived_unconfirmed" && row.rule_id === "bridged"
      && row.target_year >= gap.from_year && row.target_year <= gap.to_year)
    .sort((a, b) => a.target_year - b.target_year);
  for (const row of rows) {
    await applyYearDecision(ctx, user, task, parent, row, "confirm", note, undefined, now + bridgedYears.length);
    bridgedYears.push(row.target_year);
  }
  return { bridged_years: bridgedYears, gap_years: gap.gap_years };
}

export const recordBridge = mutation({
  args: recordBridgeArgs,
  returns: v.object({ bridged_years: v.array(v.number()), gap_years: v.number() }),
  handler: async (ctx, args) => {
    const parentRow = await getParentEvidenceOrThrow(ctx, args.parentDraftId);
    const { user, task, parent } = await reviewerAndParent(ctx, parentRow.task_id, args.parentDraftId);
    const now = Date.now();
    const result = await recordBridgeForParent(ctx, user, task, parent, args, now);
    const version = await recordEvidenceVersion(ctx, { draftRowId: parent._id, actor: user, kind: "reviewer_derivation_decision", now });
    await appendTaskEvent(ctx, {
      taskId: task.task_id,
      eventType: "note_added",
      actorUserId: user._id,
      actorRole: chooseActorRole(user, ["reviewer", "curator", "admin"]),
      previousStatus: task.status,
      newStatus: task.status,
      evidenceVersionHash: version.created ? version.object_hash : undefined,
      reason: `Bridged ${args.fromYear}–${args.toYear} (${result.gap_years} years) between two records of one community${result.bridged_years.length > 0 ? `; confirmed ${result.bridged_years.join(", ")}` : ""}.`,
      evidenceDraftId: parent.evidence_draft_id,
    });
    return result;
  },
});

// matches a link to a community in the registry. it
// patches the link only: community_id is outside the derivation's hash, so
// no year is re-derived and no confirmation resets; the stored count of
// communities in use is refreshed. refused when two links whose periods
// overlap would map to one community
export async function assignLinkCommunityForParent(
  ctx: MutationCtx,
  parent: Doc<"evidence_drafts">,
  args: { linkId: string; communityId: string },
  now: number,
): Promise<{ link_id: string; community_id: string }> {
  const link = await ctx.db
    .query("occupancy_links")
    .withIndex("by_parent_link", (q) => q.eq("parent_draft_id", parent.evidence_draft_id).eq("link_id", args.linkId))
    .first();
  if (link === null) throw new Error("This record has no community link with that id.");
  const community = await ctx.db
    .query("communities")
    .withIndex("by_community_id", (q) => q.eq("community_id", args.communityId))
    .first();
  if (community === null) throw new Error("No community has that id. Add it to the communities registry first.");
  const active = await activeOccupancies(ctx, parent.evidence_draft_id);
  const links = await linksNamedBy(ctx, parent.evidence_draft_id, active);
  const segments = active.map(segmentOf).filter((s) => segmentClass(s) !== "OTHER");
  const own = segments.filter((s) => s.link_id === args.linkId).map((s) => segmentBounds(s));
  for (const other of links) {
    if (other.link_id === args.linkId || other.community_id !== args.communityId) continue;
    const theirs = segments.filter((s) => s.link_id === other.link_id).map((s) => segmentBounds(s));
    if (own.some((a) => theirs.some((b) => periodsOverlap(a, b)))) {
      throw new Error("Another community link on this record already names that community for overlapping years. One community has one link at a place at a time.");
    }
  }
  await ctx.db.patch(link._id, { community_id: args.communityId, updated_at: now });
  // the count of named communities in use follows the names, not the hash
  const named = namedLinkIds(links.map((l) => (l._id === link._id ? { ...l, community_id: args.communityId } : l)));
  for (const row of await presenceRows(ctx, parent.evidence_draft_id)) {
    if (row.review_state === "superseded" || row.link_statuses === undefined) continue;
    const inUse = row.link_statuses.filter((l) => l.link_status === "in_use");
    // a v1 record's unnamed link is not listed; its count stays null
    if (row.communities_in_use === null && inUse.length === 0) continue;
    const count = inUse.every((l) => named.has(l.link_id)) ? inUse.length : null;
    if ((row.communities_in_use ?? null) !== count) {
      await ctx.db.patch(row._id, { communities_in_use: count, updated_at: now });
    }
  }
  return { link_id: args.linkId, community_id: args.communityId };
}

export const assignLinkCommunity = mutation({
  args: assignLinkCommunityArgs,
  returns: v.object({ link_id: v.string(), community_id: v.string() }),
  handler: async (ctx, args) => {
    const user = await requireUser(ctx, ["ra", "reviewer", "curator", "admin"]);
    assertMaxString("link id", args.linkId, MEDIUM_TEXT_MAX);
    assertMaxString("community id", args.communityId, MEDIUM_TEXT_MAX);
    const parent = await getParentEvidenceOrThrow(ctx, args.parentDraftId);
    // the author of the periods, or a reviewer, may match a link
    if (parent.created_by !== user._id && !canReview(user.roles)) {
      throw new Error("Only the investigator who recorded these periods, or a reviewer, can match a community.");
    }
    // the count of communities in use is exported, so matching a link is a
    // content write and obeys the lifecycle rule of every derivation
    // decision: only a record not yet decided takes one
    if (parent.draft_status !== "draft" && parent.draft_status !== "submitted" && parent.draft_status !== "unresolved_note") {
      throw new Error("This evidence record is decided, superseded, or withdrawn and stays on record. Reopen the task and match the community on the current submission instead.");
    }
    const task = await getTaskOrThrow(ctx, parent.task_id);
    const now = Date.now();
    const result = await assignLinkCommunityForParent(ctx, parent, args, now);
    await appendTaskEvent(ctx, {
      taskId: task.task_id,
      eventType: "note_added",
      actorUserId: user._id,
      actorRole: chooseActorRole(user, ["ra", "reviewer", "curator", "admin"]),
      previousStatus: task.status,
      newStatus: task.status,
      reason: `Matched community link ${args.linkId} to community ${args.communityId}.`,
      evidenceDraftId: parent.evidence_draft_id,
    });
    return result;
  },
});
