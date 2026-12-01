// the place registry (definition 0.1.7, line 107): site_id is the
// place-of-worship identifier. resolveOrMintPlace runs inside
// recordAcceptance when the outcome is accepted: it reuses the task's
// place, or the one active place its duplicate or same-site decision names,
// or mints one. a task's own map ref with no place yet becomes the
// site_id, so published ids stay stable; otherwise the id is "pow:" and 26
// random base32 characters. nothing is deleted or reused: an accepted merge
// or split retires a place and names the places that replace it.
import type { Doc } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { mapRefOf, refSpellings, registryRefsOf, type RegistryTask } from "./placeRefs";
import type { PlaceRefKind, ResolvedPlace, ResolveOrMintPlaceFn } from "./portalContracts";

const BASE32 = "abcdefghijklmnopqrstuvwxyz234567";
// a retired place's replacements are followed at most this many steps
const MAX_REPLACEMENT_STEPS = 16;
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
  // the task's own place is retired into these places (merge, v1 split)
  retire_self_into: string[];
  // these places are retired, each replaced by the task's place (split_from)
  retire_into_self: string[];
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
    if (place !== null) places.push(place);
  }
  return places;
}

// the active places a place stands for: itself when active, else the
// active places its replacements lead to
export async function activePlacesFor(ctx: Reader, place: Doc<"places">): Promise<string[]> {
  const out = new Set<string>();
  const seen = new Set<string>();
  let frontier = [place];
  for (let step = 0; step < MAX_REPLACEMENT_STEPS && frontier.length > 0; step += 1) {
    const next: Doc<"places">[] = [];
    for (const current of frontier) {
      if (seen.has(current.site_id)) continue;
      seen.add(current.site_id);
      if (current.status === "active") {
        out.add(current.site_id);
        continue;
      }
      for (const id of current.replaced_by) {
        const replacement = await placeBySiteId(ctx, id);
        if (replacement !== null) next.push(replacement);
      }
    }
    frontier = next;
  }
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

// the one active place a linked ref names; refuses a ref that names none
// or several
async function oneActivePlace(ctx: Reader, ref: string): Promise<string> {
  const active = new Set<string>();
  for (const place of await placesForRef(ctx, ref)) {
    for (const id of await activePlacesFor(ctx, place)) active.add(id);
  }
  if (active.size > 1) throw new Error("This reference names two places; choose one in the link.");
  const [only] = [...active];
  if (only === undefined) {
    throw new Error(`The linked place ${ref} is not in the place registry yet; accept that place first, or run the registry backfill.`);
  }
  return only;
}

// the active places a set of refs names, for reuse: at most one, or a refusal
async function reusablePlace(ctx: Reader, refs: readonly string[]): Promise<string | null> {
  const active = new Set<string>();
  for (const ref of refs) {
    for (const place of await placesForRef(ctx, ref)) {
      for (const id of await activePlacesFor(ctx, place)) active.add(id);
    }
  }
  if (active.size > 1) throw new Error("This reference names two places; choose one in the link.");
  return [...active][0] ?? null;
}

// bases under which the task is about the place its own map ref names
const SAME_PLACE_BASES: readonly string[] = ["same_site", "conversion"];

// works out, without writing, how an accepted decision on a task registers
// its place:
// 1. a task already registered keeps its place;
// 2. a duplicate reuses the one active place its links name; a same-site
//    or conversion decision reuses the one active place its own map ref
//    names; two places refuse the acceptance;
// 3. otherwise a new place: the task's own map ref when no place holds it,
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
): Promise<PlacePlan> {
  const refs = registryRefsOf(task);
  const basis = decision?.identity_decision;
  const linkedRefs = [...(decision?.linked_site_ids ?? []), ...placeLinks.map((link) => link.to_ref)];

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
    } else if (basis === "duplicate" && linkedRefs.length > 0) {
      reused = await reusablePlace(ctx, linkedRefs);
    } else if (basis !== undefined && SAME_PLACE_BASES.includes(basis)) {
      reused = await reusablePlace(ctx, ownMapRefs);
    }
    if (reused !== null) {
      outcome = "reused";
      siteId = reused;
    } else {
      const mapRef = mapRefOf(task);
      const held = mapRef === null
        ? true
        : (await placeBySiteId(ctx, mapRef)) !== null || (await placesForRef(ctx, mapRef)).length > 0;
      outcome = held ? "minted" : "grandfathered";
      siteId = held ? null : mapRef;
    }
  }

  const retireSelfInto: string[] = [];
  const retireIntoSelf: string[] = [];
  const typed = placeLinks.filter((link) => link.link_type === "merged_into" || link.link_type === "split_from");
  if (typed.length > 0) {
    for (const link of typed) {
      const target = await oneActivePlace(ctx, link.to_ref);
      (link.link_type === "merged_into" ? retireSelfInto : retireIntoSelf).push(target);
    }
  } else if (basis === "merge" || basis === "split") {
    for (const ref of decision?.linked_site_ids ?? []) retireSelfInto.push(await oneActivePlace(ctx, ref));
  }
  const unique = (ids: string[]) => [...new Set(ids)].sort();
  const plan: PlacePlan = {
    outcome,
    site_id: siteId,
    refs,
    retire_self_into: unique(retireSelfInto),
    retire_into_self: unique(retireIntoSelf),
  };
  if (siteId !== null && (plan.retire_self_into.includes(siteId) || plan.retire_into_self.includes(siteId))) {
    throw new Error("A merge or split links a place to itself; name the other place in the link.");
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
