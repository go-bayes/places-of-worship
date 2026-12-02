// the place registry (definition 0.1.7, line 107): site_id is the
// place-of-worship identifier. resolveOrMintPlace runs inside
// recordAcceptance when the outcome is accepted: it reuses the task's
// place, or the one active place its duplicate or same-site decision names,
// or mints one. a task's own map ref with no place yet becomes the
// site_id, so published ids stay stable; otherwise the id is "pow:" and 26
// random base32 characters. nothing is deleted or reused: an accepted merge
// or split retires a place and names the places that replace it. a lookup
// that cannot be completed (a ref or replacement naming a place the
// registry does not hold, or a cycle of replacements) refuses the
// acceptance rather than minting.
import type { Doc } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { mapRefOf, refSpellings, registryRefsOf, type RegistryTask } from "./placeRefs";
import type { PlaceRefKind, ResolvedPlace, ResolveOrMintPlaceFn } from "./portalContracts";
import { DECISION_DEFAULTS } from "./definitionRules";

const BASE32 = "abcdefghijklmnopqrstuvwxyz234567";
const MINT_ATTEMPTS = 8;

// a new site_id: "pow:" and 26 base32 characters (130 random bits)
export function mintSiteId(random: (bytes: Uint8Array) => Uint8Array = (bytes) => crypto.getRandomValues(bytes)): string {
  const bytes = random(new Uint8Array(26));
  return "pow:" + Array.from(bytes, (byte) => BASE32[byte & 31]).join("");
}

// the decision fields the registry reads: the identity basis and its links
// (v1), and the typed place links of a review_v2 decision
export type RegistryDecision = Pick<Doc<"review_decisions">, "review_decision_id" | "identity_decision" | "linked_site_ids">;
export type RegistryPlaceLink = Pick<Doc<"place_links">, "link_type" | "to_ref">;

// what an acceptance does to the registry, worked out before anything is
// written, so the backfill's dry run reports exactly what a write run does
export type PlacePlan = {
  outcome: ResolvedPlace["outcome"];
  // null when a new pow: id is still to be minted
  site_id: string | null;
  refs: { ref: string; ref_kind: PlaceRefKind }[];
  // the task's own place is retired into these places (merge)
  retire_self_into: string[];
  // these places are retired, each replaced by the task's place (split_from,
  // v1 split)
  retire_into_self: string[];
  // the decision's identity basis, stored on a new place
  identity_decision?: string;
};

type Reader = Pick<QueryCtx, "db">;

export async function placeBySiteId(ctx: Reader, siteId: string): Promise<Doc<"places"> | null> {
  return await ctx.db.query("places").withIndex("by_site_id", (q) => q.eq("site_id", siteId)).first();
}

// every place a ref names, under any of its spellings, sorted by site_id. a
// ref that is itself a registry site_id (a minted pow: id, which no task
// carries) names that place, unless the lookup is limited to ref kinds
export async function placesForRef(ctx: Reader, ref: string, kinds?: readonly PlaceRefKind[]): Promise<Doc<"places">[]> {
  const siteIds = new Set<string>();
  if (kinds === undefined && (await placeBySiteId(ctx, ref)) !== null) siteIds.add(ref);
  for (const spelling of refSpellings(ref)) {
    const rows = await ctx.db.query("place_refs").withIndex("by_ref", (q) => q.eq("ref", spelling)).collect();
    for (const row of rows) {
      if (kinds === undefined || kinds.includes(row.ref_kind)) siteIds.add(row.site_id);
    }
  }
  const places: Doc<"places">[] = [];
  for (const siteId of [...siteIds].sort()) {
    const place = await placeBySiteId(ctx, siteId);
    // a ref naming a place the registry does not hold is an incomplete
    // lookup: it is refused rather than read as naming nothing, so a place
    // is never minted beside the one the ref names
    if (place === null) throw new Error(`The ref ${ref} names the place ${siteId}, which is not in the place registry.`);
    places.push(place);
  }
  return places;
}

// the active places a place stands for: itself when active, else the
// active places its replacements lead to. the replacements are followed to
// the end, however many steps, each place read once. a replacement missing
// from the registry, a retired place naming no replacement, or a cycle of
// replacements is refused, so a lookup that cannot be completed never reads
// as naming no place (which would let an acceptance mint a second id for
// the same place)
export async function activePlacesFor(ctx: Reader, place: Doc<"places">): Promise<string[]> {
  const out = new Set<string>();
  // depth-first: "open" while a place's replacements are being followed,
  // "done" once all of them are; meeting an open place again is a cycle
  const state = new Map<string, "open" | "done">();
  const stack: { place: Doc<"places">; next: number }[] = [];
  const enter = (current: Doc<"places">): void => {
    state.set(current.site_id, "open");
    stack.push({ place: current, next: 0 });
  };
  enter(place);
  while (stack.length > 0) {
    const top = stack[stack.length - 1];
    const current = top.place;
    if (current.status === "active") {
      out.add(current.site_id);
    } else if (current.replaced_by.length === 0) {
      throw new Error(`The retired place ${current.site_id} names no place that replaces it; the registry cannot say which place it now stands for.`);
    } else if (top.next < current.replaced_by.length) {
      const id = current.replaced_by[top.next];
      top.next += 1;
      const seen = state.get(id);
      if (seen === "open") throw new Error(`The replacements of ${place.site_id} form a cycle through ${id}; the registry cannot say which place it now stands for.`);
      if (seen === "done") continue;
      const replacement = await placeBySiteId(ctx, id);
      if (replacement === null) {
        throw new Error(`The place ${id}, which replaces ${current.site_id}, is not in the place registry; the registry cannot say which place ${place.site_id} now stands for.`);
      }
      enter(replacement);
      continue;
    }
    state.set(current.site_id, "done");
    stack.pop();
  }
  if (out.size === 0) throw new Error(`The replacements of ${place.site_id} lead to no active place.`);
  return [...out].sort();
}

// the place this task was registered under, if any (its task ref)
export async function placeForTask(ctx: Reader, taskId: string): Promise<Doc<"places"> | null> {
  const places = await placesForRef(ctx, taskId, ["task"]);
  if (places.length > 1) {
    throw new Error(`Task ${taskId} is registered under more than one place (${places.map((p) => p.site_id).join(", ")}).`);
  }
  return places[0] ?? null;
}

// the place a ref names as its site_id, under any spelling (n123 or
// osm:node/123), or null
export async function placeNamedBySiteId(ctx: Reader, ref: string): Promise<Doc<"places"> | null> {
  for (const spelling of refSpellings(ref)) {
    const place = await placeBySiteId(ctx, spelling);
    if (place !== null) return place;
  }
  return null;
}

// the places a linked ref names: a registry site_id names its own place,
// even where another place shares its osm point; any other ref names every
// place that holds it
async function placesForLinkedRef(ctx: Reader, ref: string): Promise<Doc<"places">[]> {
  const named = await placeNamedBySiteId(ctx, ref);
  return named !== null ? [named] : await placesForRef(ctx, ref);
}

// the place a split_from link or a v1 split names as its source: the named
// place itself, active or already retired by an earlier split, so a second
// successor is added to the same source rather than retiring the first
// successor. refuses a ref that names none or several
async function oneSplitSource(ctx: Reader, ref: string): Promise<string> {
  const named = await placesForLinkedRef(ctx, ref);
  if (named.length > 1) throw new Error("This reference names two places; choose one in the link.");
  const [only] = named;
  if (only === undefined) {
    throw new Error(`The linked place ${ref} is not in the place registry yet; accept that place first, or run the registry backfill.`);
  }
  return only.site_id;
}

// the place a split source ref names, or null when it names none or
// several (for the exporter, which lists a retired source beside its
// successor)
export async function splitSourcePlace(ctx: Reader, ref: string): Promise<Doc<"places"> | null> {
  const named = await placesForLinkedRef(ctx, ref);
  return named.length === 1 ? named[0] : null;
}

// the one active place a linked ref names; refuses a ref that names none
// or several
async function oneActivePlace(ctx: Reader, ref: string): Promise<string> {
  const active = new Set<string>();
  for (const place of await placesForLinkedRef(ctx, ref)) {
    for (const id of await activePlacesFor(ctx, place)) active.add(id);
  }
  if (active.size > 1) throw new Error("This reference names two places; choose one in the link.");
  const [only] = [...active];
  if (only === undefined) {
    throw new Error(`The linked place ${ref} is not in the place registry yet; accept that place first, or run the registry backfill.`);
  }
  return only;
}

// the active places a set of refs names, for reuse: at most one, or a
// refusal. linked: the refs are links a decision names, so a registry
// site_id names its own place; otherwise they are the task's own map refs.
// skip: places left out before the active places are worked out
async function reusablePlace(
  ctx: Reader,
  refs: readonly string[],
  { linked = false, skip }: { linked?: boolean; skip?: (place: Doc<"places">) => boolean } = {},
): Promise<string | null> {
  const active = new Set<string>();
  for (const ref of refs) {
    for (const place of linked ? await placesForLinkedRef(ctx, ref) : await placesForRef(ctx, ref)) {
      if (skip?.(place) === true) continue;
      for (const id of await activePlacesFor(ctx, place)) active.add(id);
    }
  }
  if (active.size > 1) throw new Error("This reference names two places; choose one in the link.");
  return [...active][0] ?? null;
}

const ACCEPTED_TASK_STATUSES: readonly string[] = ["pi_accepted", "exported"];

// bases under which the task is about the place its own map ref names
export const SAME_PLACE_BASES: readonly string[] = ["same_site", "conversion"];
// bases under which the task's place is a new place, which may share an osm
// point with another place (two chapels at one hospital point)
export const NEW_PLACE_BASES: readonly string[] = ["new_candidate", "end_and_new_foundation", "successor_at_new_site", "split", "uncertain"];

// the other tasks that carry a ref as their map site id, candidate id or
// osm object, under any spelling, whatever their status (capped: a ref many
// tasks share is reported as shared)
export async function otherTasksCarryingRef(ctx: Reader, taskId: string, ref: string, limit = 20): Promise<string[]> {
  const out = new Set<string>();
  for (const spelling of refSpellings(ref)) {
    for (const [index, field] of [["by_matched_site", "matched_current_site_id"], ["by_candidate_site", "candidate_site_id"]] as const) {
      const rows = await ctx.db.query("tasks").withIndex(index, (q: any) => q.eq(field, spelling)).take(limit + 1);
      for (const row of rows) if (row.task_id !== taskId) out.add(row.task_id);
    }
    const osm = /^osm:(node|way|relation)\/([1-9][0-9]*)$/.exec(spelling);
    if (osm !== null) {
      const rows = await ctx.db.query("tasks").withIndex("by_osm", (q: any) => q.eq("matched_osm_id", osm[2])).take(limit + 1);
      for (const row of rows) if (row.task_id !== taskId && row.osm_object_type === osm[1]) out.add(row.task_id);
    }
  }
  return [...out].sort();
}

// the other accepted tasks that share a map ref with this task: its map
// site id, candidate id or osm object, under every spelling (n33 and
// osm:node/33 name one object). the impact report uses the same test
export async function tasksSharingMapRef(ctx: Reader, task: RegistryTask): Promise<string[]> {
  const osmRef = task.osm_object_type !== undefined && (task.matched_osm_id ?? "").trim() !== "" ? `osm:${task.osm_object_type}/${(task.matched_osm_id ?? "").trim()}` : undefined;
  const refs = [task.matched_current_site_id?.trim(), task.candidate_site_id?.trim(), osmRef].filter((ref): ref is string => ref !== undefined && ref !== "");
  const candidates = new Set<string>();
  for (const ref of refs) for (const id of await otherTasksCarryingRef(ctx, task.task_id, ref, 200)) candidates.add(id);
  const others: string[] = [];
  for (const id of [...candidates].sort()) {
    const row = await ctx.db.query("tasks").withIndex("by_task_id", (q) => q.eq("task_id", id)).first();
    if (row !== null && ACCEPTED_TASK_STATUSES.includes(row.status)) others.push(id);
  }
  return others;
}

// works out, without writing, how an accepted decision on a task registers
// its place:
// 1. a task already registered keeps its place;
// 2. a duplicate reuses the one active place its links name, and is
//    refused when they name none; a same-site or conversion decision
//    reuses the one active place its own map ref names, leaving out a place
//    another task registered as new at that point unless the map ref is
//    that place's site_id, when the decision is refused; two places refuse
//    the acceptance;
// 3. otherwise a new place: the task's own map ref when no place has it as
//    its site_id (and, for a new-place basis, no other task carries it),
//    else a minted pow: id.
// merges and splits then name the retirements (typed links of a review_v2
// decision first, the v1 basis and its linked places otherwise)
// how step 2 runs: by the decision (auto), or, for a backfill collision a
// person has reviewed, as a place of its own or as the place its map ref names
export type PlanMode = "auto" | "own_place" | "join_map_ref_place";

export async function planPlace(
  ctx: Reader,
  task: RegistryTask,
  decision: RegistryDecision | null,
  placeLinks: readonly RegistryPlaceLink[],
  mode: PlanMode = "auto",
  // DECISION_DEFAULTS.grandfather_map_refs_as_site_id: a new place takes its task's map ref as its
  // site_id when no place holds it; off, every new place gets a minted id
  grandfatherMapRefs: boolean = DECISION_DEFAULTS.grandfather_map_refs_as_site_id,
): Promise<PlacePlan> {
  const refs = registryRefsOf(task);
  const basis = decision?.identity_decision;
  // the place a duplicate repeats: its own linked places only, never the
  // other end of a typed link it also records
  const duplicateRefs = decision?.linked_site_ids ?? [];

  let outcome: PlacePlan["outcome"];
  let siteId: string | null;
  const own = await placeForTask(ctx, task.task_id);
  if (own !== null) {
    outcome = "reused";
    siteId = own.site_id;
  } else {
    let reused: string | null = null;
    const ownMapRefs = refs.filter((ref) => ref.ref_kind !== "task").map((ref) => ref.ref);
    if (mode === "join_map_ref_place") {
      reused = await reusablePlace(ctx, ownMapRefs);
      if (reused === null) throw new Error(`No place in the registry holds the map ref of task ${task.task_id}.`);
    } else if (mode === "own_place") {
      reused = null;
    } else if (basis === "duplicate") {
      // a duplicate is one place with its target, never a place of its own:
      // the place its links name, else the place its own map ref names
      reused = duplicateRefs.length > 0
        ? await reusablePlace(ctx, duplicateRefs, { linked: true })
        : await reusablePlace(ctx, ownMapRefs);
      if (reused === null) {
        throw new Error(duplicateRefs.length > 0
          ? "The place this duplicate repeats is not in the place registry yet; accept that place first, or run the registry backfill."
          : "A duplicate names the place it repeats: no place in the registry holds this task's map ref, so link the place it repeats.");
      }
    } else if (basis !== undefined && SAME_PLACE_BASES.includes(basis)) {
      const ownSpellings = new Set(ownMapRefs.flatMap((ref) => refSpellings(ref)));
      const newElsewhere = (place: Doc<"places">) =>
        place.minted_from_task_id !== task.task_id
        && place.minted_identity_decision !== undefined
        && NEW_PLACE_BASES.includes(place.minted_identity_decision);
      for (const ref of ownMapRefs) {
        const named = await placeNamedBySiteId(ctx, ref);
        if (named !== null && named.status === "active" && newElsewhere(named)) {
          throw new Error(`The map ref ${ref} is the site_id of a place another task (${named.minted_from_task_id}) recorded as a new place at this point. If this task is about that place, record it as a duplicate naming ${named.site_id}; if it is a different place at the same point, choose new place and link it as sharing a precinct with ${named.site_id}.`);
        }
      }
      // a place another task registered as new here sits at the point
      // without being the place its map ref names
      reused = await reusablePlace(ctx, ownMapRefs, {
        skip: (place) => newElsewhere(place) && !ownSpellings.has(place.site_id),
      });
    }
    if (reused !== null) {
      outcome = "reused";
      siteId = reused;
    } else {
      const mapRef = mapRefOf(task);
      let held = !grandfatherMapRefs || mapRef === null || (await placeNamedBySiteId(ctx, mapRef)) !== null;
      // a new place at a point another task carries does not take the
      // point's ref, which names the place that task is about
      if (!held && basis !== undefined && NEW_PLACE_BASES.includes(basis)) {
        held = (await otherTasksCarryingRef(ctx, task.task_id, mapRef as string)).length > 0;
      }
      outcome = held ? "minted" : "grandfathered";
      siteId = held ? null : mapRef;
    }
  }

  const retireSelfInto: string[] = [];
  const retireIntoSelf: string[] = [];
  const typed = placeLinks.filter((link) => link.link_type === "merged_into" || link.link_type === "split_from");
  if (typed.length > 0) {
    for (const link of typed) {
      if (link.link_type === "merged_into") retireSelfInto.push(await oneActivePlace(ctx, link.to_ref));
      else retireIntoSelf.push(await oneSplitSource(ctx, link.to_ref));
    }
  } else if (basis === "merge") {
    for (const ref of decision?.linked_site_ids ?? []) retireSelfInto.push(await oneActivePlace(ctx, ref));
  } else if (basis === "split") {
    // a v1 split names the place it split from, which is retired and
    // replaced by this task's place, as a typed split_from link does
    for (const ref of decision?.linked_site_ids ?? []) retireIntoSelf.push(await oneSplitSource(ctx, ref));
  }
  const unique = (ids: string[]) => [...new Set(ids)].sort();
  const plan: PlacePlan = {
    outcome,
    site_id: siteId,
    refs,
    retire_self_into: unique(retireSelfInto),
    retire_into_self: unique(retireIntoSelf),
    ...(basis === undefined ? {} : { identity_decision: basis }),
  };
  if (siteId !== null && (plan.retire_self_into.includes(siteId) || plan.retire_into_self.includes(siteId))) {
    throw new Error("A merge or split links a place to itself; name the other place in the link.");
  }
  // a reused place may not be linked to itself (a shares-precinct link to
  // the place this task joins)
  if (outcome === "reused" && siteId !== null) {
    for (const link of placeLinks) {
      const named = await placesForLinkedRef(ctx, link.to_ref);
      if (named.length === 1 && named[0].site_id === siteId) {
        throw new Error(`The link to ${link.to_ref} names the place this task is registered under (${siteId}); a link must name another place.`);
      }
    }
  }
  return plan;
}

// writes a plan: the place (minted under a fresh id never used before),
// the task's refs it lacks, and any retirement. returns the site_id
export async function applyPlacePlan(
  ctx: Pick<MutationCtx, "db">,
  task: RegistryTask,
  plan: PlacePlan,
  acceptanceId: string,
  now: number,
): Promise<ResolvedPlace> {
  let siteId = plan.site_id;
  if (plan.outcome !== "reused") {
    if (siteId === null) {
      for (let attempt = 0; attempt < MINT_ATTEMPTS && siteId === null; attempt += 1) {
        const candidate = mintSiteId();
        if ((await placeBySiteId(ctx, candidate)) === null) siteId = candidate;
      }
      if (siteId === null) throw new Error("Could not mint a site_id that is not already in the registry.");
    } else if ((await placeBySiteId(ctx, siteId)) !== null) {
      // an id is never reused, whatever the status of the place holding it
      throw new Error(`The site_id ${siteId} is already in the place registry.`);
    }
    await ctx.db.insert("places", {
      site_id: siteId,
      status: "active",
      replaced_by: [],
      minted_from_task_id: task.task_id,
      minted_acceptance_id: acceptanceId,
      ...(plan.identity_decision === undefined ? {} : { minted_identity_decision: plan.identity_decision }),
      created_at: now,
    });
  }
  const placeId = siteId as string;
  const existing = await ctx.db.query("place_refs").withIndex("by_site_id", (q) => q.eq("site_id", placeId)).collect();
  const held = new Set(existing.map((row) => row.ref));
  for (const ref of plan.refs) {
    if (held.has(ref.ref)) continue;
    await ctx.db.insert("place_refs", { site_id: placeId, ref: ref.ref, ref_kind: ref.ref_kind, created_at: now });
  }
  const retire = async (retiredId: string, replacements: readonly string[]) => {
    const place = await placeBySiteId(ctx, retiredId);
    if (place === null) throw new Error(`The place ${retiredId} is not in the registry.`);
    const replacedBy = [...new Set([...place.replaced_by, ...replacements])].sort();
    await ctx.db.patch(place._id, {
      status: "retired",
      replaced_by: replacedBy,
      retired_by_acceptance_id: place.retired_by_acceptance_id ?? acceptanceId,
    });
    // each replacement records what it replaces, whatever decision retired it
    for (const replacementId of replacements) {
      const replacement = await placeBySiteId(ctx, replacementId);
      if (replacement === null) continue;
      const replaces = [...new Set([...(replacement.replaces ?? []), retiredId])].sort();
      if (replaces.length !== (replacement.replaces ?? []).length) await ctx.db.patch(replacement._id, { replaces });
    }
  };
  if (plan.retire_self_into.length > 0) await retire(placeId, plan.retire_self_into);
  for (const sourceId of plan.retire_into_self) await retire(sourceId, [placeId]);
  return { site_id: placeId, outcome: plan.outcome };
}

// the typed place links an accepted review_v2 decision wrote
export async function placeLinksForDecision(ctx: Reader, reviewDecisionId: string): Promise<Doc<"place_links">[]> {
  return await ctx.db
    .query("place_links")
    .withIndex("by_review_decision_id", (q) => q.eq("review_decision_id", reviewDecisionId))
    .collect();
}

// plans and writes the place for an accepted decision on a task
export async function registerPlaceForDecision(
  ctx: Pick<MutationCtx, "db">,
  task: RegistryTask,
  decision: RegistryDecision | null,
  acceptanceId: string,
  now: number,
): Promise<ResolvedPlace> {
  const links = decision === null ? [] : await placeLinksForDecision(ctx, decision.review_decision_id);
  const plan = await planPlace(ctx, task, decision, links);
  return await applyPlacePlan(ctx, task, plan, acceptanceId, now);
}

// the contract signature (portalContracts.ts): the decision is the newest
// on the task, the one recordAcceptance ratifies
export const resolveOrMintPlace: ResolveOrMintPlaceFn = async (ctx, task, acceptanceId) => {
  const decisions = await ctx.db.query("review_decisions").withIndex("by_task", (q) => q.eq("task_id", task.task_id)).collect();
  decisions.sort((a, b) => b.created_at - a.created_at);
  return await registerPlaceForDecision(ctx, task, decisions[0] ?? null, acceptanceId, Date.now());
};
