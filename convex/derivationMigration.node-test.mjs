// derivation v4 migration: the impact report and
// rederiveUnconfirmed on an in-memory database: what the report lists, and
// which parents a re-derivation may touch
import assert from "node:assert/strict";
import fs from "node:fs";
import { registerHooks } from "node:module";
import test from "node:test";
import { fileURLToPath } from "node:url";

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith(".") && !/\.(m?[jt]s|json)$/i.test(specifier)) {
      for (const extension of [".js", ".ts"]) {
        const candidate = new URL(`${specifier}${extension}`, context.parentURL);
        if (fs.existsSync(fileURLToPath(candidate))) return nextResolve(candidate.href, context);
      }
    }
    return nextResolve(specifier, context);
  },
});

const { rederiveUnconfirmed, v4ImpactReport, IMPACT_REPORT_COLUMNS } = await import("./derivationMigration.ts");
const lib = await import("./lib/occupancies.ts");

function fakeDb(seed) {
  const tables = Object.fromEntries(Object.entries(seed).map(([table, rows]) => [table, rows.map((row, i) => ({ _id: `${table}:${i}`, _creationTime: i, ...row }))]));
  let next = 1000;
  const writes = [];
  const find = (id) => Object.values(tables).flat().find((row) => row._id === id) ?? null;
  return {
    tables,
    writes,
    async get(id) { return find(id); },
    async insert(table, doc) {
      writes.push(["insert", table]);
      const row = { _id: `${table}:${next++}`, _creationTime: next, ...doc };
      for (const key of Object.keys(row)) if (row[key] === undefined) delete row[key];
      (tables[table] ??= []).push(row);
      return row._id;
    },
    async patch(id, fields) {
      writes.push(["patch", id]);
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
        async paginate({ cursor: at, numItems }) {
          const start = at === null ? 0 : Number(at);
          const all = rows();
          const page = all.slice(start, start + numItems);
          return { page, continueCursor: String(start + page.length), isDone: start + page.length >= all.length };
        },
        [Symbol.asyncIterator]() { const list = rows(); let i = 0; return { async next() { return i < list.length ? { done: false, value: list[i++] } : { done: true, value: undefined }; } }; },
      };
      return cursor;
    },
  };
}

const AT = { latitude: -43.531, longitude: 172.637, location_mode: "building_identified", location_basis: "map_placement", location_relation: "same_as_task_point", location_confidence: "high" };
const PROV = { confidence: "moderate", confidence_basis: "Read.", source_basis: "named_public_source", source_title: "History", source_account: "The source dates the worship.", privacy_flag: "clear" };
const occupancy = (id, parent, over) => ({ occupancy_id: id, task_id: parent.replace("draft", "task"), parent_evidence_draft_id: parent, claim_status: "submitted", submission_key: "k", created_by: "users:ra", created_at: 1, updated_at: 1, contract_version: "occupancy_v1", segment_index: 0, ...AT, ...PROV, ...over });
const anchored = { start_mode: "known", start_date: "1888", start_basis: "founding_stated", end_mode: "still_active", still_active_asof: "2016-05", end_basis: "unknown" };

function v3Rows(parentId, taskId, occupancyRow, state) {
  const segment = { ...occupancyRow };
  const hash = lib.occupancyInputsHashV3([segment]);
  return lib.derivePresenceV3([segment], [2013, 2018, 2023]).map((p) => ({
    derived_state_id: `${parentId}:presence:${p.target_year}`, task_id: taskId, parent_evidence_draft_id: parentId, target_year: p.target_year,
    derived_status: p.derived_status, rule_id: p.rule_id, segment_rules: p.segment_rules, derivation_version: "occupancy_derivation_v3",
    inputs_hash: hash, review_state: state, conflicts_observation: false, created_at: 1, updated_at: 1,
  }));
}

function world() {
  const tasks = [
    { task_id: "task_1", status: "needs_review", country_code: "NZ", target_years: [2013, 2018, 2023], geometry: { type: "Point", coordinates: [172.637, -43.531] } },
    { task_id: "task_2", status: "pi_accepted", country_code: "NZ", target_years: [2013, 2018, 2023], geometry: { type: "Point", coordinates: [172.637, -43.531] }, matched_current_site_id: "nz-osm-way-1" },
    { task_id: "task_3", status: "exported", country_code: "NZ", target_years: [2013, 2018, 2023], geometry: { type: "Point", coordinates: [172.637, -43.531] }, matched_current_site_id: "nz-osm-way-1" },
  ];
  const o1 = occupancy("o1", "draft_1", { ...anchored, use_frequency: "uncertain" });
  const o2 = occupancy("o2", "draft_2", anchored);
  return fakeDb({
    users: [{ _id: "users:curator", roles: ["curator"] }],
    tasks,
    evidence_drafts: [
      { evidence_draft_id: "draft_1", task_id: "task_1", draft_status: "submitted", created_by: "users:ra" },
      { evidence_draft_id: "draft_2", task_id: "task_2", draft_status: "accepted_for_export", created_by: "users:ra", target_year_statuses: { 2013: "present" } },
      { evidence_draft_id: "draft_2b", task_id: "task_2", draft_status: "accepted_for_export", created_by: "users:ra", target_year_statuses: { 2013: "present" } },
      { evidence_draft_id: "draft_4", task_id: "task_3", draft_status: "accepted_for_export", created_by: "users:ra" },
    ],
    site_occupancies: [o1, o2],
    derived_target_year_states: [...v3Rows("draft_1", "task_1", o1, "derived_unconfirmed"), ...v3Rows("draft_2", "task_2", o2, "reviewer_confirmed")],
  });
}

test("the impact report lists changed confirmations, legacy frequencies, possible silent bridges, wide-row changes and collisions, and writes nothing", async () => {
  const db = world();
  const ctx = { db };
  const derivation = await v4ImpactReport._handler(ctx, { section: "derivation", paginationOpts: { cursor: null, numItems: 10 } });
  const lines = derivation.csv.trim().split("\n");
  assert.equal(lines[0], IMPACT_REPORT_COLUMNS.join(","));
  const kinds = lines.slice(1).map((line) => line.split(",").slice(0, 4).join(","));
  assert.deepEqual(kinds, [
    "legacy_uncertain_frequency,task_1,draft_1,",
    "possible_silent_bridge,task_1,draft_1,",
    "confirmed_year_changes,task_2,draft_2,2018",
    "confirmed_year_changes,task_2,draft_2,2023",
    "possible_silent_bridge,task_2,draft_2,",
  ]);
  assert.ok(lines.some((line) => line.startsWith("confirmed_year_changes,task_2,draft_2,2018,uncertain,beyond_active_anchor,unknown,beyond_active_anchor")));
  assert.equal(derivation.isDone, true);
  assert.ok(derivation.reads.documents > 0);
  const tasks = await v4ImpactReport._handler(ctx, { section: "tasks", paginationOpts: { cursor: null, numItems: 10 } });
  const taskLines = tasks.csv.trim().split("\n").slice(1);
  assert.deepEqual(taskLines.map((line) => line.split(",").slice(0, 2).join(",")), [
    "wide_row_count_changes,task_2",
    "registry_collision,task_2",
    "wide_row_count_changes,task_3",
  ]);
  assert.deepEqual(db.writes, []);
});

test("rederiveUnconfirmed re-derives only undecided parents and marks the rest", async () => {
  const db = world();
  const ctx = { db };
  await assert.rejects(rederiveUnconfirmed._handler(ctx, { dryRun: false, cursor: null }), /Name the curator/);
  const dry = await rederiveUnconfirmed._handler(ctx, { dryRun: true, cursor: null });
  assert.deepEqual(dry.rederived, ["draft_1"]);
  assert.deepEqual(dry.pending, [{ parent_evidence_draft_id: "draft_2", years: [2018, 2023] }]);
  assert.deepEqual(db.writes, []);
  const run = await rederiveUnconfirmed._handler(ctx, { dryRun: false, cursor: null, actorUserId: "users:curator" });
  assert.deepEqual(run.rederived, ["draft_1"]);
  const rows = (parent) => db.tables.derived_target_year_states.filter((r) => r.parent_evidence_draft_id === parent);
  assert.ok(rows("draft_1").every((r) => r.derivation_version === "occupancy_derivation_v5"));
  assert.deepEqual(rows("draft_1").map((r) => `${r.target_year}:${r.derived_status}:${r.rule_id}`), ["2013:uncertain:legacy_uncertain_frequency", "2018:unknown:beyond_active_anchor", "2023:unknown:beyond_active_anchor"]);
  // the accepted task's confirmed years keep their status, with the v4 result pending
  assert.ok(rows("draft_2").every((r) => r.review_state === "reviewer_confirmed" && r.derivation_version === "occupancy_derivation_v3"));
  assert.deepEqual(rows("draft_2").filter((r) => r.pending_rederivation).map((r) => `${r.target_year}:${r.pending_rederivation.derived_status}`), ["2018:unknown", "2023:unknown"]);
  // the observed vocabulary on the drafts is untouched
  assert.deepEqual(db.tables.evidence_drafts[1].target_year_statuses, { 2013: "present" });
});

test("confirming a year that waits on the v4 result takes that result: status, rule, version, hash and locations", async () => {
  const { applyYearDecision } = await import("./occupancies.ts");
  const db = world();
  await rederiveUnconfirmed._handler({ db }, { dryRun: false, cursor: null, actorUserId: "users:curator" });
  const row = db.tables.derived_target_year_states.find((r) => r.parent_evidence_draft_id === "draft_2" && r.target_year === 2018);
  assert.equal(row.pending_rederivation.derived_status, "unknown");
  const reviewer = { _id: "users:reviewer", roles: ["reviewer"] };
  const task = db.tables.tasks.find((t) => t.task_id === "task_2");
  const parent = db.tables.evidence_drafts.find((d) => d.evidence_draft_id === "draft_2");
  const written = await applyYearDecision({ db }, reviewer, task, parent, row, "confirm", undefined, undefined, 5000);
  assert.equal(written, "unknown");
  const after = db.tables.derived_target_year_states.find((r) => r._id === row._id);
  assert.deepEqual([after.derived_status, after.rule_id, after.derivation_version, after.review_state, after.pending_rederivation], ["unknown", "beyond_active_anchor", "occupancy_derivation_v5", "reviewer_confirmed", undefined]);
  assert.notEqual(after.inputs_hash, lib.occupancyInputsHashV3([db.tables.site_occupancies.find((o) => o.occupancy_id === "o2")]));
  assert.equal(parent.target_year_statuses["2018"], "unknown");
  assert.equal(parent.target_year_basis["2018"], "reviewer_confirmed_derivation");
  // the year's locations follow the confirmed v4 result
  const live = db.tables.derived_year_locations?.filter((l) => l.parent_evidence_draft_id === "draft_2" && l.target_year === 2018 && l.review_state !== "superseded") ?? [];
  assert.ok(live.every((l) => l.derivation_version === "occupancy_derivation_v5" && l.inputs_hash === after.inputs_hash && l.review_state === "reviewer_confirmed"));
});

test("overriding a year that waits on the v4 result refreshes it first, so no decided year stays under v3", async () => {
  const { applyYearDecision } = await import("./occupancies.ts");
  const db = world();
  await rederiveUnconfirmed._handler({ db }, { dryRun: false, cursor: null, actorUserId: "users:curator" });
  const row = db.tables.derived_target_year_states.find((r) => r.parent_evidence_draft_id === "draft_2" && r.target_year === 2018);
  assert.equal(row.pending_rederivation.derived_status, "unknown");
  const reviewer = { _id: "users:reviewer", roles: ["reviewer"] };
  const task = db.tables.tasks.find((t) => t.task_id === "task_2");
  const parent = db.tables.evidence_drafts.find((d) => d.evidence_draft_id === "draft_2");
  // a location-only override is refused: the newer result has no location
  // row to carry the radius, so it would be dropped
  await assert.rejects(applyYearDecision({ db }, reviewer, task, parent, row, "override", "The radius is wider than the record says.", { uncertainty_radius_m: 800 }, 5000), /no location to correct/);
  assert.equal(db.tables.derived_target_year_states.find((r) => r._id === row._id).derivation_version, "occupancy_derivation_v3");
  const written = await applyYearDecision({ db }, reviewer, task, parent, row, "override", "The sources leave the year open.", { status: "uncertain" }, 5001);
  assert.equal(written, "uncertain");
  const after = db.tables.derived_target_year_states.find((r) => r._id === row._id);
  assert.deepEqual([after.derived_status, after.derivation_version, after.review_state, after.override_status, after.pending_rederivation], ["unknown", "occupancy_derivation_v5", "reviewer_overridden", "uncertain", undefined]);
  assert.deepEqual([parent.target_year_statuses["2018"], parent.target_year_basis["2018"]], ["uncertain", "reviewer_override"]);
  const live = db.tables.derived_year_locations?.filter((l) => l.parent_evidence_draft_id === "draft_2" && l.target_year === 2018 && l.review_state !== "superseded") ?? [];
  assert.equal(live.length, 0);
});

test("rederiveUnconfirmed leaves a reviewed task's accepted draft and a superseded draft alone", async () => {
  const o1 = occupancy("o1", "draft_r", { ...anchored, use_frequency: "uncertain" });
  const o2 = occupancy("o2", "draft_s", { ...anchored, use_frequency: "uncertain" });
  const db = fakeDb({
    users: [{ _id: "users:curator", roles: ["curator"] }],
    tasks: [
      { task_id: "task_r", status: "reviewed", country_code: "NZ", target_years: [2013, 2018, 2023], geometry: { type: "Point", coordinates: [172.637, -43.531] } },
      { task_id: "task_s", status: "needs_review", country_code: "NZ", target_years: [2013, 2018, 2023], geometry: { type: "Point", coordinates: [172.637, -43.531] } },
    ],
    evidence_drafts: [
      { evidence_draft_id: "draft_r", task_id: "task_r", draft_status: "accepted_for_export", created_by: "users:ra" },
      { evidence_draft_id: "draft_s", task_id: "task_s", draft_status: "superseded", created_by: "users:ra" },
    ],
    site_occupancies: [o1, o2],
    derived_target_year_states: [...v3Rows("draft_r", "task_r", o1, "derived_unconfirmed"), ...v3Rows("draft_s", "task_s", o2, "derived_unconfirmed")],
  });
  const before = JSON.stringify(db.tables.derived_target_year_states.map((r) => [r.parent_evidence_draft_id, r.derived_status, r.rule_id]));
  const run = await rederiveUnconfirmed._handler({ db }, { dryRun: false, cursor: null, actorUserId: "users:curator" });
  assert.deepEqual(run.rederived, []);
  assert.equal(JSON.stringify(db.tables.derived_target_year_states.map((r) => [r.parent_evidence_draft_id, r.derived_status, r.rule_id])), before);
});

test("the impact report clamps its page size", async () => {
  const db = world();
  const tasks = await v4ImpactReport._handler({ db }, { section: "tasks", paginationOpts: { cursor: null, numItems: 100000 } });
  assert.equal(tasks.isDone, true);
});
