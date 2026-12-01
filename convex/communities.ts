// the minimal communities registry (definition 0.1.7, "Purpose and entity":
// each community has a unique identifier, and its worship at a place is a
// dated community-use link). a reviewer matches each link of a record to a
// community already registered, searched by name and alias, or records a
// new one with its type and name. the match itself is
// occupancies:assignLinkCommunity, which patches the link alone, so naming
// a community never resets a confirmation.
import { v } from "convex/values";
import type { Doc } from "./_generated/dataModel";
import { mutation, query } from "./_generated/server";
import type { QueryCtx } from "./_generated/server";
import { communityType } from "./model";
import { requireUser } from "./lib/auth";
import { MEDIUM_TEXT_MAX } from "./lib/limits";

export const MAX_COMMUNITY_NAME = 200;
export const MAX_COMMUNITY_ALIASES = 10;
export const MIN_COMMUNITY_NAME = 2;
// the alias scan reads at most this many of the newest communities; the
// name search uses the search index and has no such bound
export const ALIAS_SCAN_LIMIT = 500;
export const COMMUNITY_ID_PATTERN = /^community:[a-z2-7]{16}$/;

const BASE32 = "abcdefghijklmnopqrstuvwxyz234567";

// "community:" and 16 crypto-random base32 characters, as link ids are minted
export function mintCommunityId(random: (bytes: Uint8Array) => Uint8Array = (bytes) => crypto.getRandomValues(bytes)): string {
  const bytes = random(new Uint8Array(16));
  let out = "community:";
  for (const byte of bytes) out += BASE32[byte & 31];
  return out;
}

// names compare without case, accents or repeated spaces
export function normaliseCommunityName(name: string): string {
  return name.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase().replace(/\s+/g, " ").trim();
}

const CONTROL = /\p{Cc}/u;

// checks a community's type-free fields and returns them trimmed: a name of
// 2 to 200 characters and up to 10 distinct aliases, none a repeat of the name
export function checkCommunityNames(name: string, aliases: readonly string[] | undefined): { name: string; aliases: string[] } {
  const cleanName = name.trim().replace(/\s+/g, " ");
  if (cleanName.length < MIN_COMMUNITY_NAME) throw new Error("Give the community's name as a source gives it.");
  if (cleanName.length > MAX_COMMUNITY_NAME) throw new Error(`A community's name must be ${MAX_COMMUNITY_NAME} characters or fewer.`);
  if (CONTROL.test(cleanName)) throw new Error("A community's name cannot contain control characters.");
  const cleanAliases = (aliases ?? []).map((alias) => alias.trim().replace(/\s+/g, " ")).filter((alias) => alias.length > 0);
  if (cleanAliases.length > MAX_COMMUNITY_ALIASES) throw new Error(`A community takes at most ${MAX_COMMUNITY_ALIASES} other names.`);
  const seen = new Set([normaliseCommunityName(cleanName)]);
  for (const alias of cleanAliases) {
    if (alias.length > MAX_COMMUNITY_NAME) throw new Error(`Each other name must be ${MAX_COMMUNITY_NAME} characters or fewer.`);
    if (CONTROL.test(alias)) throw new Error("A community's other names cannot contain control characters.");
    const key = normaliseCommunityName(alias);
    if (seen.has(key)) throw new Error(`"${alias}" is given twice among the community's names.`);
    seen.add(key);
  }
  return { name: cleanName, aliases: cleanAliases };
}

// true when a query matches the community's name or one of its aliases
export function communityMatches(row: Pick<Doc<"communities">, "name" | "aliases">, search: string): boolean {
  const needle = normaliseCommunityName(search);
  if (needle.length === 0) return false;
  return [row.name, ...row.aliases].some((name) => normaliseCommunityName(name).includes(needle));
}

const communityResult = v.object({
  community_id: v.string(),
  community_type: communityType,
  name: v.string(),
  aliases: v.array(v.string()),
});

function present(row: Doc<"communities">) {
  return { community_id: row.community_id, community_type: row.community_type, name: row.name, aliases: row.aliases };
}

async function findCommunities(ctx: QueryCtx, search: string, limit: number): Promise<Doc<"communities">[]> {
  const byName = await ctx.db
    .query("communities")
    .withSearchIndex("search_name", (q) => q.search("name", search))
    .take(limit);
  const found = new Map(byName.map((row) => [row.community_id, row]));
  if (found.size < limit) {
    const recent = await ctx.db.query("communities").order("desc").take(ALIAS_SCAN_LIMIT);
    for (const row of recent) {
      if (found.size >= limit) break;
      if (!found.has(row.community_id) && communityMatches(row, search)) found.set(row.community_id, row);
    }
  }
  return [...found.values()].slice(0, limit);
}

// the communities whose name or alias matches the search, for "Match an
// existing community" in the review pane
export const searchCommunities = query({
  args: { search: v.string(), limit: v.optional(v.number()) },
  returns: v.array(communityResult),
  handler: async (ctx, args) => {
    await requireUser(ctx, ["reviewer", "curator", "admin"]);
    const search = args.search.trim();
    if (search.length < MIN_COMMUNITY_NAME) return [];
    if (search.length > MAX_COMMUNITY_NAME) throw new Error(`Search with at most ${MAX_COMMUNITY_NAME} characters.`);
    const limit = Math.min(Math.max(Math.trunc(args.limit ?? 10), 1), 25);
    return (await findCommunities(ctx, search, limit)).map(present);
  },
});

// "Record as a new community": a reviewer registers a community with its
// type and name. a community of the same type whose name or alias matches
// the new name exactly is refused, so the reviewer matches it instead
export const recordCommunity = mutation({
  args: {
    taskId: v.string(),
    communityType: communityType,
    name: v.string(),
    aliases: v.optional(v.array(v.string())),
  },
  returns: communityResult,
  handler: async (ctx, args) => {
    const user = await requireUser(ctx, ["reviewer", "curator", "admin"]);
    if (args.taskId.length > MEDIUM_TEXT_MAX) throw new Error("Task id is too long.");
    const task = await ctx.db.query("tasks").withIndex("by_task_id", (q) => q.eq("task_id", args.taskId)).unique();
    if (task === null) throw new Error(`Task not found: ${args.taskId}`);
    const { name, aliases } = checkCommunityNames(args.name, args.aliases);
    const key = normaliseCommunityName(name);
    for (const row of await findCommunities(ctx, name, 25)) {
      if (row.community_type !== args.communityType) continue;
      if ([row.name, ...row.aliases].some((existing) => normaliseCommunityName(existing) === key)) {
        throw new Error(`"${row.name}" is already registered as this type of community. Match it instead of recording it again.`);
      }
    }
    let communityId = mintCommunityId();
    // convex has no unique index; a collision of 80 random bits is checked anyway
    while ((await ctx.db.query("communities").withIndex("by_community_id", (q) => q.eq("community_id", communityId)).first()) !== null) {
      communityId = mintCommunityId();
    }
    const row = {
      community_id: communityId,
      community_type: args.communityType,
      name,
      aliases,
      created_by: user._id,
      created_from_task_id: task.task_id,
      created_at: Date.now(),
    };
    await ctx.db.insert("communities", row);
    return present(row as Doc<"communities">);
  },
});

// the community-use links of a draft, with the community each is matched
// to, for the review pane's one row per link
export const listDraftCommunityLinks = query({
  args: { taskId: v.string(), parentDraftId: v.string() },
  returns: v.array(v.object({
    link_id: v.string(),
    community_label: v.optional(v.string()),
    community_role: v.optional(v.string()),
    participation_mode: v.optional(v.string()),
    space_label: v.optional(v.string()),
    organising_body_label: v.optional(v.string()),
    tradition_label: v.optional(v.string()),
    grouping_basis: v.optional(v.string()),
    community: v.union(communityResult, v.null()),
  })),
  handler: async (ctx, args) => {
    await requireUser(ctx, ["reviewer", "curator", "admin"]);
    const links = await ctx.db
      .query("occupancy_links")
      .withIndex("by_parent", (q) => q.eq("parent_draft_id", args.parentDraftId))
      .take(21);
    const out = [];
    for (const link of links) {
      if (link.task_id !== args.taskId) throw new Error("This evidence record belongs to another task.");
      const communityId = link.community_id;
      const community = communityId === undefined
        ? null
        : await ctx.db.query("communities").withIndex("by_community_id", (q) => q.eq("community_id", communityId)).first();
      out.push({
        link_id: link.link_id,
        community_label: link.community_label,
        community_role: link.community_role,
        participation_mode: link.participation_mode,
        space_label: link.space_label,
        organising_body_label: link.organising_body_label,
        tradition_label: link.tradition_label,
        grouping_basis: link.grouping_basis,
        community: community === null ? null : present(community),
      });
    }
    return out.sort((a, b) => (a.link_id < b.link_id ? -1 : 1));
  },
});
