import { v } from "convex/values";
import { internalMutation } from "./_generated/server";
import type { Doc } from "./_generated/dataModel";
import { exportAuthorityDecision } from "./lib/exportEligibility";
import { mapRefOf } from "./lib/placeRefs";
import {
  applyPlacePlan,
  placeForTask,
  placeLinksForDecision,
  planPlace,
  type PlanMode,
} from "./lib/placeRegistry";

// the place registry backfill (plan sections 5.3 and 7; decision d7: a
// write run needs written authority). it registers every accepted task
// accepted before the registry existed, one page at a time, by the rules
// recordAcceptance applies. a task whose map ref another accepted task
// shares is a collision: the run reports it and writes it only once a
// person has reviewed it and named a resolution. run a dry run first:
//   npx convex run places:backfillRegistry '{"dryRun":true,"cursor":null}'
// then the same with "status":"exported", then the write runs.

const BACKFILL_PAGE_DEFAULT = 50;
const BACKFILL_PAGE_MAX = 200;
const ACCEPTED_STATUSES = ["pi_accepted", "exported"] as const;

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

async function tasksSharingMapRef(ctx: any, task: Doc<"tasks">): Promise<string[]> {
  const others = new Set<string>();
  const collect = async (index: string, field: string, value: string | undefined) => {
    if (value === undefined || value.trim() === "") return;
    const rows: Doc<"tasks">[] = await ctx.db.query("tasks").withIndex(index, (q: any) => q.eq(field, value)).collect();
    for (const row of rows) {
      if (row.task_id !== task.task_id && (ACCEPTED_STATUSES as readonly string[]).includes(row.status)) others.add(row.task_id);
    }
  };
  await collect("by_matched_site", "matched_current_site_id", task.matched_current_site_id);
  await collect("by_candidate_site", "candidate_site_id", task.candidate_site_id);
  return [...others].sort();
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
    const counts = { already_registered: 0, reused: 0, minted: 0, grandfathered: 0, collision: 0, refused: 0 };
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
