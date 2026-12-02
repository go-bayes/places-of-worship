// the v4 derivation's write paths under node, on an in-memory database:
// the migration guard, reviewer bridges, matching a community
// (invariance of statuses), and the conflict rule for uncertain against
// unknown
import assert from "node:assert/strict";
import fs from "node:fs";
import { registerHooks } from "node:module";
import test from "node:test";
import { fileURLToPath } from "node:url";

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith(".") && !/\.[a-z]+$/i.test(specifier)) {
      for (const extension of [".js", ".ts"]) {
        const candidate = new URL(`${specifier}${extension}`, context.parentURL);
        if (fs.existsSync(fileURLToPath(candidate))) return nextResolve(candidate.href, context);
      }
    }
    return nextResolve(specifier, context);
  },
});

const occupancies = await import("../occupancies.ts");
const { applyYearDecision, assignLinkCommunityForParent, markPendingRederivation, recordBridgeForParent, rederive } = occupancies;
const lib = await import("./occupancies.ts");

function fakeDb(seed) {
  const tables = Object.fromEntries(Object.entries(seed).map(([table, rows]) => [table, rows.map((row, i) => ({ _id: `${table}:${i}`, _creationTime: i, ...row }))]));
  let next = 1000;
  const find = (id) => Object.values(tables).flat().find((row) => row._id === id) ?? null;
  return {
    tables,
    async get(id) { return find(id); },
    async insert(table, doc) {
      const row = { _id: `${table}:${next++}`, _creationTime: next, ...doc };
      for (const key of Object.keys(row)) if (row[key] === undefined) delete row[key];
      (tables[table] ??= []).push(row);
      return row._id;
    },
    async patch(id, fields) {
      const row = find(id);
      for (const [key, value] of Object.entries(fields)) {
        if (value === undefined) delete row[key];
        else row[key] = value;
      }
    },
    query(table) {
      const filters = [];
      const q = { eq(field, value) { filters.push([field, value]); return q; } };
      const rows = () => (tables[table] ?? []).filter((row) => filters.every(([field, value]) => row[field] === value));
      const cursor = {
        withIndex(_name, select) { if (select) select(q); return cursor; },
        order() { return cursor; },
        async take(n) { return rows().slice(0, n); },
        async collect() { return rows(); },
        async first() { return rows()[0] ?? null; },
        async unique() { return rows()[0] ?? null; },
      };
      return cursor;
    },
  };
}

const ra = { _id: "users:ra", roles: ["ra"], status: "active" };
const reviewer = { _id: "users:rev", roles: ["reviewer"], status: "active" };
const task = { _id: "tasks:0", task_id: "task_1", country_code: "NZ", status: "needs_review", target_years: [2013, 2018, 2023], geometry: { type: "Point", coordinates: [172.637, -43.531] } };
const parent = { evidence_draft_id: "draft_1", task_id: "task_1", draft_status: "submitted", created_by: ra._id };
const AT = { latitude: -43.531, longitude: 172.637, location_mode: "building_identified", location_basis: "map_placement", location_relation: "same_as_task_point", location_confidence: "high" };
const PROV = { confidence: "moderate", confidence_basis: "Read.", source_basis: "named_public_source", source_account: "The source dates the worship.", privacy_flag: "clear" };

function row(id, over) {
  return { occupancy_id: id, task_id: "task_1", parent_evidence_draft_id: "draft_1", claim_status: "submitted", submission_key: "k", created_by: ra._id, created_at: 1, updated_at: 1, source_title: "Parish history", ...AT, ...PROV, ...over };
}

async function seededWorld(occupancyRows, extra = {}) {
  const db = fakeDb({ tasks: [task], users: [ra, reviewer], evidence_drafts: [parent], site_occupancies: occupancyRows, ...extra });
  const ctx = { db };
  const draft = db.tables.evidence_drafts[0];
  return { db, ctx, draft, taskDoc: db.tables.tasks[0] };
}

test("a version-only change keeps confirmed years and records what v4 would derive; an ra edit resets", async () => {
  const v1 = row("o:0", { contract_version: "occupancy_v1", segment_index: 0, start_mode: "known", start_date: "1888", start_basis: "founding_stated", end_mode: "still_active", still_active_asof: "2016-05", end_basis: "unknown" });
  const segments = [occupancies.segmentOf(v1)];
  const v3Hash = lib.occupancyInputsHashV3(segments);
  const v3Rows = lib.derivePresenceV3(segments, task.target_years).map((p) => ({
    derived_state_id: `draft_1:presence:${p.target_year}`,
    task_id: "task_1",
    parent_evidence_draft_id: "draft_1",
    target_year: p.target_year,
    derived_status: p.derived_status,
    rule_id: p.rule_id,
    segment_rules: p.segment_rules,
    derivation_version: "occupancy_derivation_v3",
    inputs_hash: v3Hash,
    review_state: p.target_year === 2023 ? "derived_unconfirmed" : "reviewer_confirmed",
    conflicts_observation: false,
    created_at: 1,
    updated_at: 1,
  }));
  assert.deepEqual(v3Rows.map((r) => `${r.target_year}:${r.derived_status}`), ["2013:present", "2018:uncertain", "2023:uncertain"]);
  const { db, ctx, draft, taskDoc } = await seededWorld([v1], { derived_target_year_states: v3Rows });
  const result = await rederive(ctx, taskDoc, draft, ra._id, "ra", 5);
  assert.deepEqual(result.pending, [2018]);
  const byYear = (year) => db.tables.derived_target_year_states.find((r) => r.target_year === year);
  // 2013: v4 gives the same, so nothing pending and nothing reset
  assert.equal(byYear(2013).review_state, "reviewer_confirmed");
  assert.equal(byYear(2013).pending_rederivation, undefined);
  // 2018: confirmed under v3; v4 would derive unknown (beyond the still-active date)
  assert.equal(byYear(2018).review_state, "reviewer_confirmed");
  assert.equal(byYear(2018).derived_status, "uncertain");
  assert.deepEqual([byYear(2018).pending_rederivation.derived_status, byYear(2018).pending_rederivation.rule_id], ["unknown", "beyond_active_anchor"]);
  // 2023: unconfirmed, so it is re-derived
  assert.deepEqual([byYear(2023).review_state, byYear(2023).derived_status, byYear(2023).derivation_version], ["derived_unconfirmed", "unknown", "occupancy_derivation_v5"]);
  // a confirmation settles the pending value and stamps the definition
  await applyYearDecision(ctx, reviewer, taskDoc, draft, byYear(2018), "confirm", undefined, undefined, 6);
  assert.equal(byYear(2018).pending_rederivation, undefined);
  assert.equal(byYear(2018).confirmed_definition_stamp.definition_version, "0.1.7");
  // an ra edit is a real input change: the confirmed year resets
  const edited = row("o:1", { contract_version: "occupancy_v1", segment_index: 0, start_mode: "known", start_date: "1888", start_basis: "founding_stated", end_mode: "still_active", still_active_asof: "2024-05", end_basis: "unknown" });
  db.tables.site_occupancies[0].claim_status = "superseded";
  db.tables.site_occupancies.push({ _id: "site_occupancies:9", ...edited });
  await rederive(ctx, taskDoc, draft, ra._id, "ra", 7);
  assert.deepEqual([byYear(2013).review_state, byYear(2018).review_state, byYear(2018).derived_status], ["derived_unconfirmed", "derived_unconfirmed", "present"]);
  assert.equal(byYear(2018).pending_rederivation, undefined);
});

test("v4 to v5: a confirmed v4 year keeps its status and records the ruled roll-up order as pending; an unconfirmed one is re-derived", async () => {
  // link a: worship took place, not shown established (uncertain), 2010 to
  // 2020; link b: the site used for other purposes only, 2015 to 2022. in
  // 2018 no link is in use, a link is uncertain and the site is not in use
  const occurred = { card_kind: "attestation", occurrence: "took_place", established_basis: [] };
  const a = row("o:0", { contract_version: "occupancy_v2", segment_index: 0, link_id: "link:aaaaaaaaaaaaaaaa", ...occurred, start_mode: "known", start_date: "2010", start_basis: "first_seen_only", end_mode: "known", end_date: "2020", end_basis: "last_seen_only", end_reason: "unknown" });
  const b = row("o:1", { contract_version: "occupancy_v2", segment_index: 1, link_id: "link:bbbbbbbbbbbbbbbb", card_kind: "attestation", occurrence: "did_not_take_place", established_basis: [], start_mode: "known", start_date: "2015", start_basis: "first_seen_only", end_mode: "known", end_date: "2022", end_basis: "last_seen_only", end_reason: "unknown", source_title: "Council register", source_reference: "https://example.org/register" });
  const segments = [occupancies.segmentOf(a), occupancies.segmentOf(b)];
  const OFF = { link_rollup_not_in_use_before_uncertain: false };
  const v4Hash = lib.occupancyInputsHash(segments, { rules: OFF, version: lib.OCCUPANCY_DERIVATION_VERSION_V4 });
  const v4 = lib.derivePresence(segments, task.target_years, { rules: OFF });
  const v5 = lib.derivePresence(segments, task.target_years);
  const brief = (rows) => rows.map((p) => `${p.target_year}:${p.derived_status}`);
  assert.deepEqual(brief(v4), ["2013:uncertain", "2018:uncertain", "2023:unknown"]);
  assert.deepEqual(brief(v5), ["2013:uncertain", "2018:absent", "2023:unknown"]);
  const v4Rows = v4.map((p) => ({
    derived_state_id: `draft_1:presence:${p.target_year}`,
    task_id: "task_1",
    parent_evidence_draft_id: "draft_1",
    target_year: p.target_year,
    derived_status: p.derived_status,
    rule_id: p.rule_id,
    segment_rules: p.segment_rules,
    derivation_version: "occupancy_derivation_v4",
    inputs_hash: v4Hash,
    review_state: p.target_year === 2023 ? "derived_unconfirmed" : "reviewer_confirmed",
    conflicts_observation: false,
    created_at: 1,
    updated_at: 1,
  }));
  // 2023 unconfirmed under v4 with the same status v5 gives
  const { db, ctx, draft, taskDoc } = await seededWorld([a, b], { derived_target_year_states: v4Rows });
  const result = await rederive(ctx, taskDoc, draft, ra._id, "ra", 5);
  assert.deepEqual(result.pending, [2018]);
  const byYear = (year) => db.tables.derived_target_year_states.find((r) => r.target_year === year);
  // 2013: v5 gives the same, so the confirmed v4 row is untouched
  assert.deepEqual([byYear(2013).review_state, byYear(2013).derivation_version, byYear(2013).inputs_hash, byYear(2013).pending_rederivation], ["reviewer_confirmed", "occupancy_derivation_v4", v4Hash, undefined]);
  // 2018: confirmed uncertain under v4 stays so, with not in use pending
  assert.deepEqual([byYear(2018).review_state, byYear(2018).derived_status, byYear(2018).derivation_version], ["reviewer_confirmed", "uncertain", "occupancy_derivation_v4"]);
  assert.deepEqual([byYear(2018).pending_rederivation.derived_status, byYear(2018).pending_rederivation.rule_id, byYear(2018).pending_rederivation.derivation_version], ["absent", "other_purposes_only", "occupancy_derivation_v5"]);
  // 2023: unconfirmed, so it is re-derived under v5
  assert.deepEqual([byYear(2023).review_state, byYear(2023).derived_status, byYear(2023).derivation_version], ["derived_unconfirmed", "unknown", "occupancy_derivation_v5"]);
  // a confirmation takes the v5 result
  await applyYearDecision(ctx, reviewer, taskDoc, draft, byYear(2018), "confirm", undefined, undefined, 6);
  assert.deepEqual([byYear(2018).review_state, byYear(2018).derived_status, byYear(2018).derivation_version, byYear(2018).pending_rederivation], ["reviewer_confirmed", "absent", "occupancy_derivation_v5", undefined]);
  // a confirmed v4 row whose stored hash no longer matches its inputs is a
  // real input change, and resets as before
  const stale = await seededWorld([a, b], { derived_target_year_states: v4Rows.map((r) => ({ ...r, inputs_hash: "edited" })) });
  await rederive(stale.ctx, stale.taskDoc, stale.draft, ra._id, "ra", 7);
  assert.ok(stale.db.tables.derived_target_year_states.every((r) => r.review_state === "derived_unconfirmed" && r.derivation_version === "occupancy_derivation_v5"));
});

test("markPendingRederivation marks decided parents without touching their statuses", async () => {
  const v1 = row("o:0", { contract_version: "occupancy_v1", segment_index: 0, start_mode: "known", start_date: "1990", start_basis: "first_seen_only", end_mode: "known", end_date: "2015", end_basis: "last_seen_only", end_reason: "unknown" });
  const states = [2013, 2018, 2023].map((year) => ({ derived_state_id: `d:${year}`, task_id: "task_1", parent_evidence_draft_id: "draft_1", target_year: year, derived_status: year === 2013 ? "present" : "uncertain", rule_id: year === 2013 ? "inside_interval" : "after_last_record", segment_rules: [], derivation_version: "occupancy_derivation_v3", inputs_hash: "old", review_state: "reviewer_confirmed", conflicts_observation: false, created_at: 1, updated_at: 1 }));
  const { db, ctx, draft, taskDoc } = await seededWorld([v1], { derived_target_year_states: states });
  const marked = await markPendingRederivation(ctx, taskDoc, draft, 3);
  assert.deepEqual(marked, [2018, 2023]);
  assert.ok(db.tables.derived_target_year_states.every((r) => r.review_state === "reviewer_confirmed" && r.derivation_version === "occupancy_derivation_v3"));
});

const LINK = "link:aaaaaaaaaaaaaaaa";
const v2 = (id, index, over) => row(id, { contract_version: "occupancy_v2", segment_index: index, link_id: LINK, card_kind: "attestation", occurrence: "took_place", established_basis: ["named_as_functioning"], ...over });
const founding = v2("o:0", 0, { start_mode: "known", start_date: "1888", start_basis: "founding_stated", end_mode: "known", end_date: "1888", end_basis: "last_seen_only", end_reason: "unknown", source_title: "Founding record", source_reference: "archive:1888" });
const directory = v2("o:1", 1, { start_mode: "known", start_date: "2016", start_basis: "first_seen_only", end_mode: "known", end_date: "2016", end_basis: "last_seen_only", end_reason: "unknown", source_title: "Directory", source_reference: "https://example.org/directory" });
const linkRow = { parent_draft_id: "draft_1", task_id: "task_1", link_id: LINK, community_label: "Parish", created_at: 1, updated_at: 1 };
// a gap that holds target years: 2013 and 2018 fall between 1888 and 2023
const later = v2("o:1", 1, { start_mode: "known", start_date: "2023", start_basis: "first_seen_only", end_mode: "known", end_date: "2023", end_basis: "last_seen_only", end_reason: "unknown", source_title: "Directory", source_reference: "https://example.org/directory" });

test("a reviewer bridges a gap; the bridge survives a resubmission and goes stale when a record moves", async () => {
  const { db, ctx, draft, taskDoc } = await seededWorld([founding, later], { occupancy_links: [linkRow] });
  await rederive(ctx, taskDoc, draft, ra._id, "ra", 2);
  const byYear = (year) => db.tables.derived_target_year_states.find((r) => r.target_year === year);
  assert.deepEqual([byYear(2013).derived_status, byYear(2013).rule_id], ["unknown", "between_attestations"]);
  assert.deepEqual(byYear(2013).bridgeable, { link_id: LINK, from_year: 1889, to_year: 2022, gap_years: 134 });
  await assert.rejects(recordBridgeForParent(ctx, reviewer, taskDoc, draft, { linkId: LINK, fromYear: 1889, toYear: 2021, note: "Parish records show continuous services." }, 3), /not a gap the periods leave/);
  await assert.rejects(recordBridgeForParent(ctx, reviewer, taskDoc, draft, { linkId: LINK, fromYear: 1889, toYear: 2022, note: "short" }, 3), /at least 8 characters/);
  const result = await recordBridgeForParent(ctx, reviewer, taskDoc, draft, { linkId: LINK, fromYear: 1889, toYear: 2022, note: "Parish records show continuous services." }, 3);
  assert.deepEqual(result, { bridged_years: [2013, 2018], gap_years: 134 });
  assert.deepEqual([byYear(2013).review_state, byYear(2013).derived_status, byYear(2013).rule_id], ["reviewer_confirmed", "present", "bridged"]);
  assert.deepEqual(draft.target_year_statuses, { 2013: "present", 2018: "present" });
  assert.deepEqual(draft.target_year_basis, { 2013: "bridged", 2018: "bridged" });
  assert.deepEqual(draft.target_year_gap_years, { 2013: 134, 2018: 134 });
  assert.equal(db.tables.occupancy_bridges[0].definition_stamp.definition_version, "0.1.7");
  await assert.rejects(recordBridgeForParent(ctx, reviewer, taskDoc, draft, { linkId: LINK, fromYear: 1889, toYear: 2022, note: "Parish records show continuous services." }, 4), /already bridged/);
  // a resubmission with the same records: the bridge still applies
  for (const r of db.tables.site_occupancies) r.claim_status = "superseded";
  db.tables.site_occupancies.push({ _id: "site_occupancies:20", ...founding, occupancy_id: "o:2" }, { _id: "site_occupancies:21", ...later, occupancy_id: "o:3" });
  await rederive(ctx, taskDoc, draft, ra._id, "ra", 5);
  assert.equal(db.tables.occupancy_bridges[0].status, "active");
  assert.deepEqual([byYear(2013).derived_status, byYear(2013).rule_id], ["present", "bridged"]);
  // moving the later record changes the gap: the bridge goes stale
  for (const r of db.tables.site_occupancies) r.claim_status = "superseded";
  db.tables.site_occupancies.push({ _id: "site_occupancies:22", ...founding, occupancy_id: "o:4" }, { _id: "site_occupancies:23", ...later, occupancy_id: "o:5", start_date: "2022", end_date: "2022" });
  await rederive(ctx, taskDoc, draft, ra._id, "ra", 6);
  assert.equal(db.tables.occupancy_bridges[0].status, "stale");
  assert.deepEqual([byYear(2013).derived_status, byYear(2013).rule_id], ["unknown", "between_attestations"]);
});

test("a gap whose derived unknown a reviewer confirmed can still be bridged: the confirmation is not an observation", async () => {
  const { db, ctx, draft, taskDoc } = await seededWorld([founding, later], { occupancy_links: [linkRow] });
  await rederive(ctx, taskDoc, draft, ra._id, "ra", 2);
  const byYear = (year) => db.tables.derived_target_year_states.find((r) => r.target_year === year);
  await applyYearDecision(ctx, reviewer, taskDoc, draft, byYear(2018), "confirm", undefined, undefined, 3);
  assert.deepEqual([draft.target_year_statuses["2018"], draft.target_year_basis["2018"]], ["unknown", "reviewer_confirmed_derivation"]);
  const result = await recordBridgeForParent(ctx, reviewer, taskDoc, draft, { linkId: LINK, fromYear: 1889, toYear: 2022, note: "Parish records show continuous services." }, 4);
  assert.deepEqual(result.bridged_years, [2013, 2018]);
  assert.deepEqual([byYear(2018).review_state, byYear(2018).derived_status, byYear(2018).conflicts_observation], ["reviewer_confirmed", "present", false]);
  assert.deepEqual([draft.target_year_statuses["2018"], draft.target_year_basis["2018"], draft.target_year_gap_years["2018"]], ["present", "bridged", 134]);
});

test("rejecting a year takes an earlier reviewer-set status off the draft and leaves the contributor's own", async () => {
  const { db, ctx, draft, taskDoc } = await seededWorld([founding, later], { occupancy_links: [linkRow] });
  await rederive(ctx, taskDoc, draft, ra._id, "ra", 2);
  const byYear = (year) => db.tables.derived_target_year_states.find((r) => r.target_year === year);
  await applyYearDecision(ctx, reviewer, taskDoc, draft, byYear(2018), "override", "The parish records say otherwise.", { status: "uncertain" }, 3);
  assert.deepEqual([draft.target_year_statuses["2018"], draft.target_year_basis["2018"]], ["uncertain", "reviewer_override"]);
  // the contributor's own reading of 2013 is not a reviewer's
  draft.target_year_statuses = { ...draft.target_year_statuses, 2013: "present" };
  draft.target_year_basis = { ...draft.target_year_basis, 2013: "observed" };
  await applyYearDecision(ctx, reviewer, taskDoc, draft, byYear(2018), "reject", "Neither reading holds.", undefined, 4);
  assert.equal(byYear(2018).review_state, "reviewer_rejected");
  assert.deepEqual([draft.target_year_statuses["2018"], draft.target_year_basis["2018"], draft.target_year_use_levels?.["2018"]], [undefined, undefined, undefined]);
  await applyYearDecision(ctx, reviewer, taskDoc, draft, byYear(2013), "reject", "Not this reading either.", undefined, 5);
  assert.deepEqual([draft.target_year_statuses["2013"], draft.target_year_basis["2013"]], ["present", "observed"]);
});

test("a decided year the derivation no longer gives leaves the draft with its basis and gap", async () => {
  const { db, ctx, draft, taskDoc } = await seededWorld([founding, later], { occupancy_links: [linkRow] });
  await rederive(ctx, taskDoc, draft, ra._id, "ra", 2);
  await recordBridgeForParent(ctx, reviewer, taskDoc, draft, { linkId: LINK, fromYear: 1889, toYear: 2022, note: "Parish records show continuous services." }, 3);
  assert.deepEqual(draft.target_year_basis, { 2013: "bridged", 2018: "bridged" });
  // every period is withdrawn: no year is derived any more
  for (const r of db.tables.site_occupancies) r.claim_status = "superseded";
  await rederive(ctx, taskDoc, draft, ra._id, "ra", 4);
  assert.ok(db.tables.derived_target_year_states.every((r) => r.review_state === "superseded"));
  assert.deepEqual([draft.target_year_statuses, draft.target_year_basis, draft.target_year_gap_years], [{}, {}, {}]);
});

test("links and bridges left by earlier revisions never hide the current link or an active bridge", async () => {
  const oldLinks = Array.from({ length: 45 }, (_, i) => ({ ...linkRow, link_id: `link:old${String(i).padStart(12, "a")}` }));
  const { db, ctx, draft, taskDoc } = await seededWorld([founding, later], { occupancy_links: [...oldLinks, linkRow] });
  await rederive(ctx, taskDoc, draft, ra._id, "ra", 2);
  const byYear = (year) => db.tables.derived_target_year_states.find((r) => r.target_year === year);
  assert.deepEqual(byYear(2013).link_statuses.map((l) => l.link_id), [LINK]);
  await recordBridgeForParent(ctx, reviewer, taskDoc, draft, { linkId: LINK, fromYear: 1889, toYear: 2022, note: "Parish records show continuous services." }, 3);
  // 210 stale bridges from earlier revisions, read before the active one
  const active = db.tables.occupancy_bridges[0];
  db.tables.occupancy_bridges.unshift(...Array.from({ length: 210 }, (_, i) => ({ ...active, _id: `occupancy_bridges:stale${i}`, from_year: 1000 + i, to_year: 1001 + i, status: "stale" })));
  for (const r of db.tables.site_occupancies) r.claim_status = "superseded";
  db.tables.site_occupancies.push({ _id: "site_occupancies:40", ...founding, occupancy_id: "o:40" }, { _id: "site_occupancies:41", ...later, occupancy_id: "o:41" });
  await rederive(ctx, taskDoc, draft, ra._id, "ra", 4);
  assert.equal(active.status, "active");
  assert.deepEqual([byYear(2013).derived_status, byYear(2013).rule_id], ["present", "bridged"]);
});

test("a bridge is refused across a stated closure", async () => {
  const closed = { ...founding, end_basis: "closure_stated", end_reason: "closed" };
  const { ctx, draft, taskDoc } = await seededWorld([closed, later], { occupancy_links: [linkRow] });
  await rederive(ctx, taskDoc, draft, ra._id, "ra", 2);
  await assert.rejects(recordBridgeForParent(ctx, reviewer, taskDoc, draft, { linkId: LINK, fromYear: 1889, toYear: 2022, note: "Parish records show continuous services." }, 3), /not a gap/);
});

test("matching a community changes the count, never a status or a confirmation", async () => {
  const B = "link:bbbbbbbbbbbbbbbb";
  const a = v2("o:0", 0, { card_kind: "period", coverage: "throughout", start_mode: "known", start_date: "1950", start_basis: "founding_stated", end_mode: "still_active", still_active_asof: "2024", end_basis: "unknown" });
  const b = v2("o:1", 1, { link_id: B, card_kind: "period", coverage: "throughout", start_mode: "known", start_date: "1980", start_basis: "arrival_stated", end_mode: "still_active", still_active_asof: "2024", end_basis: "unknown" });
  const links = [{ ...linkRow }, { ...linkRow, link_id: B, community_label: undefined }];
  const { db, ctx, draft, taskDoc } = await seededWorld([a, b], { occupancy_links: links, communities: [{ community_id: "community:one", community_type: "congregation", name: "One", aliases: [], created_by: reviewer._id, created_from_task_id: "task_1", created_at: 1 }] });
  await rederive(ctx, taskDoc, draft, ra._id, "ra", 2);
  const byYear = (year) => db.tables.derived_target_year_states.find((r) => r.target_year === year);
  assert.equal(byYear(2013).communities_in_use, null);
  await applyYearDecision(ctx, reviewer, taskDoc, draft, byYear(2013), "confirm", undefined, undefined, 3);
  const before = db.tables.derived_target_year_states.map((r) => `${r.target_year}:${r.derived_status}:${r.review_state}:${r.inputs_hash}`);
  await assignLinkCommunityForParent(ctx, draft, { linkId: B, communityId: "community:one" }, 4);
  assert.equal(byYear(2013).communities_in_use, 2);
  assert.deepEqual(db.tables.derived_target_year_states.map((r) => `${r.target_year}:${r.derived_status}:${r.review_state}:${r.inputs_hash}`), before);
  // a second, overlapping link may not name the same community
  await assert.rejects(assignLinkCommunityForParent(ctx, draft, { linkId: LINK, communityId: "community:one" }, 5), /already names that community/);
  await assert.rejects(assignLinkCommunityForParent(ctx, draft, { linkId: LINK, communityId: "community:none" }, 5), /No community has that id/);
  // rederive with unchanged inputs keeps the confirmation
  await rederive(ctx, taskDoc, draft, ra._id, "ra", 6);
  assert.equal(byYear(2013).review_state, "reviewer_confirmed");
});

test("conflict check: an observed uncertain against a derived unknown raises no conflict", async () => {
  const anchored = row("o:0", { contract_version: "occupancy_v1", segment_index: 0, start_mode: "known", start_date: "1888", start_basis: "founding_stated", end_mode: "still_active", still_active_asof: "2016-05", end_basis: "unknown" });
  const { db, ctx, draft, taskDoc } = await seededWorld([anchored]);
  draft.target_year_statuses = { 2018: "uncertain", 2023: "present" };
  const result = await rederive(ctx, taskDoc, draft, ra._id, "ra", 2);
  assert.deepEqual(result.conflicts, [2023]);
  assert.equal(db.tables.derived_target_year_states.find((r) => r.target_year === 2018).conflicts_observation, false);
});

test("recording a bridge keeps the confirmations and overrides of years outside its gap", async () => {
  const p0 = v2("o:0", 0, { card_kind: "period", coverage: "throughout", start_mode: "known", start_date: "1888", start_basis: "founding_stated", end_mode: "known", end_date: "2014", end_basis: "last_seen_only", end_reason: "unknown" });
  const p1 = v2("o:1", 1, { card_kind: "period", coverage: "throughout", start_mode: "known", start_date: "2020", start_basis: "first_seen_only", end_mode: "still_active", still_active_asof: "2024", end_basis: "unknown", source_title: "Directory", source_reference: "https://example.org/directory" });
  const { db, ctx, draft, taskDoc } = await seededWorld([p0, p1], { occupancy_links: [linkRow] });
  await rederive(ctx, taskDoc, draft, ra._id, "ra", 2);
  const byYear = (year) => db.tables.derived_target_year_states.find((r) => r.target_year === year);
  await applyYearDecision(ctx, reviewer, taskDoc, draft, byYear(2013), "confirm", undefined, undefined, 3);
  await applyYearDecision(ctx, reviewer, taskDoc, draft, byYear(2023), "override", "The parish moved its services.", { status: "uncertain" }, 4);
  const result = await recordBridgeForParent(ctx, reviewer, taskDoc, draft, { linkId: LINK, fromYear: 2015, toYear: 2019, note: "Parish records show continuous services." }, 5);
  assert.deepEqual(result.bridged_years, [2018]);
  assert.deepEqual([2013, 2018, 2023].map((y) => `${y}:${byYear(y).review_state}:${byYear(y).rule_id}`), [
    "2013:reviewer_confirmed:inside_interval", "2018:reviewer_confirmed:bridged", "2023:reviewer_overridden:inside_interval",
  ]);
  assert.deepEqual(draft.target_year_basis, { 2013: "reviewer_confirmed_derivation", 2018: "bridged", 2023: "reviewer_override" });
});

test("a bridge whose gap vanishes goes stale, is not applied when the gap returns, and leaves no bridged year on the draft", async () => {
  const { db, ctx, draft, taskDoc } = await seededWorld([founding, later], { occupancy_links: [linkRow] });
  await rederive(ctx, taskDoc, draft, ra._id, "ra", 2);
  await recordBridgeForParent(ctx, reviewer, taskDoc, draft, { linkId: LINK, fromYear: 1889, toYear: 2022, note: "Parish records show continuous services." }, 3);
  assert.deepEqual(draft.target_year_basis, { 2013: "bridged", 2018: "bridged" });
  const byYear = (year) => db.tables.derived_target_year_states.find((r) => r.target_year === year);
  // the later record becomes a period from 1889: no gap is left
  for (const r of db.tables.site_occupancies) r.claim_status = "superseded";
  db.tables.site_occupancies.push({ _id: "site_occupancies:30", ...founding, occupancy_id: "o:6" }, { _id: "site_occupancies:31", ...later, occupancy_id: "o:7", card_kind: "period", coverage: "throughout", start_date: "1889", end_date: "2023" });
  await rederive(ctx, taskDoc, draft, ra._id, "ra", 6);
  assert.equal(db.tables.occupancy_bridges[0].status, "stale");
  assert.deepEqual(draft.target_year_basis, {});
  assert.deepEqual(draft.target_year_statuses, {});
  assert.deepEqual(draft.target_year_gap_years, {});
  // the same gap returns: the stale bridge stays stale and unapplied
  for (const r of db.tables.site_occupancies) r.claim_status = "superseded";
  db.tables.site_occupancies.push({ _id: "site_occupancies:32", ...founding, occupancy_id: "o:8" }, { _id: "site_occupancies:33", ...later, occupancy_id: "o:9" });
  await rederive(ctx, taskDoc, draft, ra._id, "ra", 7);
  assert.equal(db.tables.occupancy_bridges[0].status, "stale");
  assert.deepEqual([byYear(2013).derived_status, byYear(2013).rule_id], ["unknown", "between_attestations"]);
});
