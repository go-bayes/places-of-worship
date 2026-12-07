// portal kit seed: copied into the kit's overlay of convex/ and pushed only
// to the loopback backend. it is not part of the committed backend.
import { v } from "convex/values";
import { internalMutation } from "./_generated/server";
import type { Id } from "./_generated/dataModel";

const role = v.union(v.literal("ra"), v.literal("reviewer"), v.literal("curator"), v.literal("admin"), v.literal("service"), v.literal("pi"));

// a task in a draft batch, with no openstreetmap identity, for the overlay's
// draft gate (closure b7): returns its task id
export const draftTask = internalMutation({
  args: { taskId: v.string(), lat: v.number(), lon: v.number() },
  handler: async (ctx, args) => {
    const now = Date.now();
    const lead = (await ctx.db.query("users").collect()).find((u) => u.auth_subject?.endsWith("|kit-lead"));
    if (!lead) throw new Error("kit seed needs the lead");
    if (!(await ctx.db.query("task_batches").withIndex("by_batch_id", (q) => q.eq("batch_id", "kit-batch-draft")).unique())) {
      await ctx.db.insert("task_batches", { batch_id: "kit-batch-draft", country_code: "NZ", source_kind: "system_check", target_years: [2026], status: "draft", created_by: lead._id, created_at: now, updated_at: now, notes: "portal kit draft batch" });
    }
    await ctx.db.insert("tasks", { task_id: args.taskId, batch_id: "kit-batch-draft", country_code: "NZ", task_type: "missing_from_project_map", name: "Draft batch chapel", geometry: { type: "Point", coordinates: [args.lon, args.lat] }, task_brief: "Synthetic draft-batch place.", source_record_id: args.taskId, source_context: {}, priority: "medium", status: "open", target_years: [2026], created_at: now, updated_at: now, last_event_at: now });
    return args.taskId;
  },
});

export const seed = internalMutation({
  args: {
    users: v.array(v.object({ auth_subject: v.string(), initials: v.string(), display_name: v.string(), roles: v.array(role) })),
    tasks: v.array(v.object({
      task_id: v.string(),
      country_code: v.string(),
      task_type: v.union(v.literal("verify_existing_site"), v.literal("missing_from_project_map"), v.literal("possible_duplicate")),
      name: v.string(),
      geometry: v.any(),
      task_brief: v.string(),
      source_record_id: v.string(),
      source_context: v.any(),
      portal_work: v.boolean(),
      reviewed: v.optional(v.boolean()),
      matched_osm_id: v.optional(v.string()),
      osm_object_type: v.optional(v.union(v.literal("node"), v.literal("way"), v.literal("relation"))),
    })),
  },
  handler: async (ctx, args) => {
    const now = Date.now();
    const ids: Record<string, Id<"users">> = {};
    for (const user of args.users) {
      const existing = await ctx.db.query("users").withIndex("by_auth_subject", (q) => q.eq("auth_subject", user.auth_subject)).unique();
      ids[user.auth_subject] = existing?._id ?? await ctx.db.insert("users", { ...user, status: "active", created_at: now, updated_at: now });
    }
    const leadId = Object.entries(ids).find(([subject]) => subject.endsWith("|kit-lead"))?.[1];
    const raId = Object.entries(ids).find(([subject]) => subject.endsWith("|kit-ra"))?.[1];
    if (!leadId || !raId) throw new Error("kit seed needs the lead and the ra");
    const batch = await ctx.db.query("task_batches").withIndex("by_batch_id", (q) => q.eq("batch_id", "kit-batch-1")).unique();
    if (!batch) {
      await ctx.db.insert("task_batches", { batch_id: "kit-batch-1", country_code: "NZ", source_kind: "system_check", target_years: [2026], status: "active", created_by: leadId, created_at: now, updated_at: now, notes: "portal kit synthetic fixture" });
    }
    let created = 0;
    for (const task of args.tasks) {
      const existing = await ctx.db.query("tasks").withIndex("by_task_id", (q) => q.eq("task_id", task.task_id)).unique();
      if (existing) continue;
      const { portal_work, reviewed, ...fields } = task;
      await ctx.db.insert("tasks", {
        ...fields,
        batch_id: "kit-batch-1",
        priority: "medium",
        status: reviewed ? "reviewed" : portal_work ? "needs_review" : "open",
        claimed_by: portal_work ? raId : undefined,
        claimed_at: portal_work ? now : undefined,
        target_years: [2026],
        created_at: now,
        updated_at: now,
        last_event_at: now,
      });
      await ctx.db.insert("task_events", { event_id: `${task.task_id}-imported`, task_id: task.task_id, event_type: "imported", actor_user_id: leadId, actor_role: "pi", occurred_at: now, new_status: "open" });
      if (reviewed) {
        await ctx.db.insert("task_events", { event_id: `${task.task_id}-reviewed`, task_id: task.task_id, event_type: "review_decided", actor_user_id: leadId, actor_role: "reviewer", occurred_at: now + 3, previous_status: "needs_review", new_status: "reviewed", reason: "Synthetic accepted portal work." });
      }
      if (portal_work) {
        await ctx.db.insert("task_events", { event_id: `${task.task_id}-claimed`, task_id: task.task_id, event_type: "claimed", actor_user_id: raId, actor_role: "ra", occurred_at: now + 1, previous_status: "open", new_status: "in_progress" });
        await ctx.db.insert("task_events", { event_id: `${task.task_id}-submitted`, task_id: task.task_id, event_type: "submitted_for_review", actor_user_id: raId, actor_role: "ra", occurred_at: now + 2, previous_status: "in_progress", new_status: "needs_review", reason: "Synthetic portal work." });
      }
      created += 1;
    }
    return { users: Object.keys(ids).length, tasksCreated: created };
  },
});
