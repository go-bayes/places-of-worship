import assert from "node:assert/strict";
import fs from "node:fs";
import { registerHooks } from "node:module";
import test from "node:test";
import { fileURLToPath } from "node:url";

registerHooks({ resolve(specifier, context, nextResolve) { if (specifier.startsWith(".") && !/\.(m?[jt]s|json)$/i.test(specifier)) { for (const ext of [".js", ".ts"]) { const candidate = new URL(`${specifier}${ext}`, context.parentURL); if (fs.existsSync(fileURLToPath(candidate))) return nextResolve(candidate.href, context); } } return nextResolve(specifier, context); } });
const { recordCommunity, searchCommunities, listDraftCommunityLinks, mintCommunityId, checkCommunityNames, communityMatches, COMMUNITY_ID_PATTERN } = await import("./communities.ts");

function world(roles = ["reviewer"]) {
  const rows = {
    users: [{ _id: "u1", auth_subject: "s1", status: "active", roles }],
    tasks: [{ _id: "t", task_id: "task_1" }],
    communities: [],
    occupancy_links: [],
  };
  const db = {
    query(table) {
      const all = () => rows[table] ?? [];
      const result = (pick) => {
        const r = { order() { return r; }, async unique() { return pick()[0] ?? null; }, async first() { return pick()[0] ?? null; }, async take(n) { return pick().slice(0, n); }, async collect() { return pick(); } };
        return r;
      };
      return {
        withIndex(_name, select) {
          const eqs = [];
          const range = { eq(field, value) { eqs.push([field, value]); return range; } };
          select(range);
          return result(() => all().filter((row) => eqs.every(([f, val]) => row[f] === val)));
        },
        // the search index matches whole words of the name only, as convex's does
        withSearchIndex(_name, select) {
          let words = [];
          select({ search(_field, text) { words = text.toLowerCase().split(/\s+/); return {}; } });
          return result(() => all().filter((row) => words.some((word) => row.name.toLowerCase().split(/\s+/).includes(word))));
        },
        order() { return result(() => [...all()].reverse()); },
      };
    },
    async insert(table, value) { (rows[table] ??= []).push(value); return `${table}_${rows[table].length}`; },
  };
  return { auth: { async getUserIdentity() { return { tokenIdentifier: "s1" }; } }, db, rows };
}

test("a community id is 'community:' and 16 base32 characters", () => {
  for (let i = 0; i < 20; i += 1) assert.match(mintCommunityId(), COMMUNITY_ID_PATTERN);
  assert.equal(mintCommunityId((bytes) => bytes.fill(0)), "community:aaaaaaaaaaaaaaaa");
});

test("names are trimmed, bounded and distinct", () => {
  assert.deepEqual(checkCommunityNames("  St John's   parish ", [" Latimer congregation ", ""]), { name: "St John's parish", aliases: ["Latimer congregation"] });
  assert.throws(() => checkCommunityNames(" a "), /Give the community's name/);
  assert.throws(() => checkCommunityNames("x".repeat(201)), /200 characters/);
  assert.throws(() => checkCommunityNames("Ngāti Rāhiri", ["ngati rahiri"]), /given twice/);
  assert.throws(() => checkCommunityNames("Parish", Array.from({ length: 11 }, (_, i) => `alias ${i}`)), /at most 10/);
  assert.ok(communityMatches({ name: "Ngāti Rāhiri", aliases: [] }, "rahiri"));
  assert.ok(communityMatches({ name: "Tongan Methodist", aliases: ["Siasi Uesiliana"] }, "uesiliana"));
  assert.ok(!communityMatches({ name: "Tongan Methodist", aliases: [] }, " "));
});

test("a reviewer records a community, finds it by name or alias, and is refused a second of the same type and name", async () => {
  const ctx = world();
  const recorded = await recordCommunity._handler(ctx, { taskId: "task_1", communityType: "congregation", name: "Tongan Methodist congregation", aliases: ["Siasi Uesiliana"] });
  assert.match(recorded.community_id, COMMUNITY_ID_PATTERN);
  assert.equal(ctx.rows.communities[0].created_from_task_id, "task_1");
  assert.equal(ctx.rows.communities[0].created_by, "u1");
  assert.deepEqual((await searchCommunities._handler(ctx, { search: "methodist" })).map((row) => row.community_id), [recorded.community_id]);
  assert.deepEqual((await searchCommunities._handler(ctx, { search: "uesiliana" })).map((row) => row.name), ["Tongan Methodist congregation"]);
  assert.deepEqual(await searchCommunities._handler(ctx, { search: "x" }), []);
  await assert.rejects(recordCommunity._handler(ctx, { taskId: "task_1", communityType: "congregation", name: "tongan methodist  congregation" }), /already registered/);
  await assert.rejects(recordCommunity._handler(ctx, { taskId: "task_1", communityType: "congregation", name: "Siasi Uesiliana" }), /already registered/);
  // another type with the same name is a different community
  await recordCommunity._handler(ctx, { taskId: "task_1", communityType: "served_population", name: "Tongan Methodist congregation" });
  assert.equal(ctx.rows.communities.length, 2);
  await assert.rejects(recordCommunity._handler(ctx, { taskId: "task_9", communityType: "kin_group", name: "Ngāti Rāhiri" }), /Task not found/);
});

test("an alias older than the alias scan is still found exactly and still refuses a second community", async () => {
  const { ALIAS_SCAN_LIMIT } = await import("./communities.ts");
  const ctx = world();
  const old = await recordCommunity._handler(ctx, { taskId: "task_1", communityType: "congregation", name: "Tongan Methodist congregation", aliases: ["Siasi Uesiliana"] });
  // newer communities push it past the scan window
  for (let i = 0; i < ALIAS_SCAN_LIMIT + 5; i += 1) {
    await recordCommunity._handler(ctx, { taskId: "task_1", communityType: "congregation", name: `Later congregation ${i}` });
  }
  assert.ok(ctx.rows.communities.length > ALIAS_SCAN_LIMIT);
  assert.deepEqual((await searchCommunities._handler(ctx, { search: "siasi uesiliana" })).map((row) => row.community_id), [old.community_id]);
  await assert.rejects(recordCommunity._handler(ctx, { taskId: "task_1", communityType: "congregation", name: "Siasi  Uesiliana" }), /"Tongan Methodist congregation" is already registered/);
  // the key index holds the name and each alias once
  assert.deepEqual(ctx.rows.community_name_keys.filter((row) => row.community_id === old.community_id).map((row) => row.name_key).sort(), ["siasi uesiliana", "tongan methodist congregation"]);
});

test("only review roles record or search communities", async () => {
  const ctx = world(["ra"]);
  await assert.rejects(recordCommunity._handler(ctx, { taskId: "task_1", communityType: "kin_group", name: "Ngāti Rāhiri" }), /does not permit/);
  await assert.rejects(searchCommunities._handler(ctx, { search: "Rāhiri" }), /does not permit/);
});

test("the review pane lists each link the draft's current periods name, with its matched community, however many earlier links it has", async () => {
  const ctx = world();
  const community = await recordCommunity._handler(ctx, { taskId: "task_1", communityType: "congregation", name: "Cathedral congregation" });
  // links an earlier revision left behind come first in the index
  for (let i = 0; i < 30; i += 1) {
    ctx.rows.occupancy_links.push({ parent_draft_id: "d1", task_id: "task_1", link_id: `link:old${String(i).padStart(12, "0")}`, community_label: "Earlier" });
  }
  ctx.rows.occupancy_links.push(
    { parent_draft_id: "d1", task_id: "task_1", link_id: "link:bbbbbbbbbbbbbbbb", community_label: "Cathedral", community_id: community.community_id },
    { parent_draft_id: "d1", task_id: "task_1", link_id: "link:aaaaaaaaaaaaaaaa", community_label: "St John's" },
  );
  ctx.rows.site_occupancies = [
    { parent_evidence_draft_id: "d1", claim_status: "submitted", segment_index: 0, link_id: "link:aaaaaaaaaaaaaaaa" },
    { parent_evidence_draft_id: "d1", claim_status: "submitted", segment_index: 1, link_id: "link:bbbbbbbbbbbbbbbb" },
    { parent_evidence_draft_id: "d1", claim_status: "superseded", segment_index: 0, link_id: "link:old000000000000" },
  ];
  const listed = await listDraftCommunityLinks._handler(ctx, { taskId: "task_1", parentDraftId: "d1" });
  assert.deepEqual(listed.map((row) => [row.link_id, row.community?.name ?? null]), [["link:aaaaaaaaaaaaaaaa", null], ["link:bbbbbbbbbbbbbbbb", "Cathedral congregation"]]);
  await assert.rejects(listDraftCommunityLinks._handler(ctx, { taskId: "task_2", parentDraftId: "d1" }), /another task/);
});
