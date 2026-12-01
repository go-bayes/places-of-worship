import { v } from "convex/values";
import { internalMutation } from "./_generated/server";
import type { Doc } from "./_generated/dataModel";
import { exportAuthorityDecision } from "./lib/exportEligibility";
import { mapRefOf, refSpellings, registryRefsOf } from "./lib/placeRefs";
import {
  applyPlacePlan,
  placeForTask,
  placeLinksForDecision,
  planPlace,
  tasksSharingMapRef,
  type PlanMode,
} from "./lib/placeRegistry";

// the place registry backfill (definition 0.1.7; a write run on
// production needs written authority). it registers every accepted task
// accepted before the registry existed, one page at a time, by the rules
// recordAcceptance applies. a task whose map ref another accepted task
// shares is a collision: the run reports it and writes it only once a
// person has reviewed it and named a resolution. run a dry run first:
//   npx convex run places:backfillRegistry '{"dryRun":true,"cursor":null}'
// then the same with "status":"exported", then the write runs.
//
// a dry run reports what the write run with the same arguments writes: a
// task whose plan reads a ref that an earlier task on the same page would
// register is deferred in both, and registered by a rerun once that task
// is in the registry.

const BACKFILL_PAGE_DEFAULT = 50;
// about fifteen indexed reads a task, so a page stays well inside one
// transaction's read limits
const BACKFILL_PAGE_MAX = 100;

const collisionResolution = v.object({
  task_id: v.string(),
  // own_place: the task is a place of its own (its map ref when free, else
  // a minted id); join_map_ref_place: the task is the place its map ref
  // already names
  resolve: v.union(v.literal("own_place"), v.literal("join_map_ref_place")),
});

const taskOutcome = v.object({
  task_id: v.string(),
  outcome: v.union(
    v.literal("already_registered"),
    v.literal("reused"),
    v.literal("minted"),
    v.literal("grandfathered"),
    v.literal("collision"),
    v.literal("refused"),
    v.literal("deferred"),
  ),
  map_ref: v.union(v.string(), v.null()),
  site_id: v.union(v.string(), v.null()),
  // collisions: the other accepted tasks with the same map ref
  other_task_ids: v.optional(v.array(v.string())),
  // a merge or split: the places this one is retired into, and the places
  // retired into this one
  retired_into: v.optional(v.array(v.string())),
  retires: v.optional(v.array(v.string())),
  reason: v.optional(v.string()),
});

// the refs a task's plan reads, every spelling: its own refs and the refs
// its decision links
function refsReadBy(task: Doc<"tasks">, linked: readonly string[]): Set<string> {
  const out = new Set<string>();
  for (const ref of [...registryRefsOf(task).map((row) => row.ref), ...linked]) for (const spelling of refSpellings(ref)) out.add(spelling);
  return out;
}

export const backfillRegistry = internalMutation({
  args: {
    dryRun: v.boolean(),
    cursor: v.union(v.string(), v.null()),
    status: v.optional(v.union(v.literal("pi_accepted"), v.literal("exported"))),
    pageSize: v.optional(v.number()),
    collisionResolutions: v.optional(v.array(collisionResolution)),
  },
  returns: v.object({
    dry_run: v.boolean(),
    status: v.string(),
    is_done: v.boolean(),
    continue_cursor: v.string(),
    counts: v.object({
      already_registered: v.number(),
      reused: v.number(),
      minted: v.number(),
      grandfathered: v.number(),
      collision: v.number(),
      refused: v.number(),
      deferred: v.number(),
    }),
    tasks: v.array(taskOutcome),
  }),
  handler: async (ctx, args) => {
    const status = args.status ?? "pi_accepted";
    const pageSize = Math.min(Math.max(Math.floor(args.pageSize ?? BACKFILL_PAGE_DEFAULT), 1), BACKFILL_PAGE_MAX);
    const resolutions = new Map((args.collisionResolutions ?? []).map((row) => [row.task_id, row.resolve]));
    const page = await ctx.db
      .query("tasks")
      .withIndex("by_status_priority", (q) => q.eq("status", status))
      .paginate({ numItems: pageSize, cursor: args.cursor });
    const now = Date.now();
    const counts = { already_registered: 0, reused: 0, minted: 0, grandfathered: 0, collision: 0, refused: 0, deferred: 0 };
    // every spelling of the refs earlier tasks on this page may register
    const pageRefs = new Set<string>();
    const tasks: Array<typeof taskOutcome.type> = [];

    for (const task of page.page) {
      const mapRef = mapRefOf(task);
      const record = (row: Omit<typeof taskOutcome.type, "task_id" | "map_ref">) => {
        counts[row.outcome] += 1;
        tasks.push({ task_id: task.task_id, map_ref: mapRef, ...row });
      };
      const registered = await placeForTask(ctx, task.task_id);
      if (registered !== null) {
        record({ outcome: "already_registered", site_id: registered.site_id });
        continue;
      }
      const decisions = await ctx.db.query("review_decisions").withIndex("by_task", (q) => q.eq("task_id", task.task_id)).collect();
      const acceptances = await ctx.db.query("task_acceptances").withIndex("by_task", (q) => q.eq("task_id", task.task_id)).collect();
      const { authority, acceptedAcceptances } = exportAuthorityDecision(decisions, acceptances);
      if (authority === null) {
        record({ outcome: "refused", site_id: null, reason: "The task has no accepted-for-export decision to register." });
        continue;
      }
      const links = await placeLinksForDecision(ctx, authority.review_decision_id);
      // a plan that reads what an earlier task on this page registers
      // waits for a rerun, so a dry run and a write run agree
      const reads = refsReadBy(task, [...(authority.linked_site_ids ?? []), ...links.map((link) => link.to_ref)]);
      const dependsOnPage = [...reads].some((ref) => pageRefs.has(ref));
      for (const ref of registryRefsOf(task)) for (const spelling of refSpellings(ref.ref)) pageRefs.add(spelling);
      if (dependsOnPage) {
        record({ outcome: "deferred", site_id: null, reason: "An earlier task on this page registers a place this task's plan reads; a rerun registers it." });
        continue;
      }
      const resolution = resolutions.get(task.task_id);
      const mode: PlanMode = resolution ?? "auto";
      let plan;
      try {
        plan = await planPlace(ctx, task, authority, links, mode);
      } catch (error) {
        record({ outcome: "refused", site_id: null, reason: error instanceof Error ? error.message : String(error) });
        continue;
      }
      // a reuse the decision itself names (duplicate, same site) is not a
      // collision; any other shared map ref waits for a person's ruling
      const others = await tasksSharingMapRef(ctx, task);
      if (others.length > 0 && plan.outcome !== "reused" && resolution === undefined) {
        record({ outcome: "collision", site_id: plan.site_id, other_task_ids: others });
        continue;
      }
      const retirement = {
        ...(plan.retire_self_into.length > 0 ? { retired_into: plan.retire_self_into } : {}),
        ...(plan.retire_into_self.length > 0 ? { retires: plan.retire_into_self } : {}),
      };
      if (args.dryRun) {
        record({ outcome: plan.outcome, site_id: plan.site_id, ...retirement });
        continue;
      }
      const acceptance = acceptedAcceptances[0];
      const acceptanceId = acceptance?.acceptance_id ?? `${task.task_id}:registry-backfill:${now}`;
      const resolved = await applyPlacePlan(ctx, task, plan, acceptanceId, now);
      if (acceptance !== undefined) {
        const row = await ctx.db
          .query("task_acceptances")
          .withIndex("by_acceptance_id", (q) => q.eq("acceptance_id", acceptance.acceptance_id))
          .unique();
        if (row !== null && row.site_registry_id === undefined) await ctx.db.patch(row._id, { site_registry_id: resolved.site_id });
      }
      record({ outcome: resolved.outcome, site_id: resolved.site_id, ...retirement });
    }

    return {
      dry_run: args.dryRun,
      status,
      is_done: page.isDone,
      continue_cursor: page.continueCursor,
      counts,
      tasks,
    };
  },
});
