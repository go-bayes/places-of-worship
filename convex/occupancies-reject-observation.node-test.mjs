// a reviewer's decision on a derived census year writes over the draft's
// status for that year. removing the decision (a rejection, or a reset when
// the periods change) puts back the contributor's own reading of the year
// where one was recorded, so the year is never left unassessed when the
// contributor had observed it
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

const { decideDerivedYear, rederive } = await import("./occupancies.ts");
const { recordEvidenceVersion } = await import("./evidenceVersions.ts");

let clock = Date.UTC(2026, 11, 2, 0, 0, 0, 0);
Date.now = () => (clock += 1);

// one in-memory database: equality reads on any field, insertion order with
// order("desc") reversing it, and Convex's patch semantics
function world(seed) {
  const tables = {};
  let next = 0;
  const find = (id) => Object.values(tables).flat().find((row) => row._id === id) ?? null;
  const db = {
    async get(id) { return find(id); },
    async insert(table, doc) {
      const row = { _id: `${table}:${next++}`, _creationTime: next };
      for (const [key, value] of Object.entries(doc)) if (value !== undefined) row[key] = value;
      (tables[table] ??= []).push(row);
      return row._id;
    },
    async patch(id, fields) {
      const row = find(id);
      if (row === null) throw new Error(`Patch of a missing row ${id}.`);
      for (const [key, value] of Object.entries(fields)) {
        if (value === undefined) delete row[key];
        else row[key] = value;
      }
    },
    query(table) {
      const filters = [];
      let descending = false;
      const q = { eq(field, value) { filters.push([field, value]); return q; } };
      const rows = () => {
        const matched = (tables[table] ?? []).filter((row) => filters.every(([field, value]) => row[field] === value));
        return descending ? [...matched].reverse() : matched;
      };
      const cursor = {
        withIndex(_name, select) { if (select) select(q); return cursor; },
        order(direction) { descending = direction === "desc"; return cursor; },
        async take(n) { return rows().slice(0, n); },
        async collect() { return rows(); },
        async first() { return rows()[0] ?? null; },
        async unique() { return rows()[0] ?? null; },
        [Symbol.asyncIterator]() { return rows()[Symbol.iterator](); },
      };
      return cursor;
    },
  };
  let subject = null;
  const ctx = { db, auth: { async getUserIdentity() { return subject === null ? null : { tokenIdentifier: subject }; } } };
  return { tables, db, ctx, as(user) { subject = user.auth_subject; return ctx; }, seed };
}

const AT = { latitude: -43.531, longitude: 172.637, location_mode: "building_identified", location_basis: "map_placement", location_relation: "same_as_task_point", location_confidence: "high" };
const PROV = { confidence: "moderate", confidence_basis: "Read.", source_basis: "named_public_source", source_account: "The source dates the worship.", privacy_flag: "clear" };
const period = (id, over) => ({ occupancy_id: id, task_id: "task_1", parent_evidence_draft_id: "draft_1", claim_status: "submitted", submission_key: "k", created_at: 1, updated_at: 1, source_title: "Parish history", contract_version: "occupancy_v1", segment_index: 0, start_mode: "known", start_date: "1888", start_basis: "founding_stated", ...AT, ...PROV, ...over });
const STILL_ACTIVE = { end_mode: "still_active", still_active_asof: "2024-05", end_basis: "unknown" };
const CLOSED_2015 = { end_mode: "known", end_date: "2015", end_basis: "closure_stated", end_reason: "closed" };

// a submitted draft, its first recorded version, and the years derived from
// one period that runs from 1888 to the present
async function scene(observed, { versioned = true } = {}) {
  const w = world();
  for (const [auth_subject, roles] of [["ra", ["ra"]], ["reviewer", ["reviewer"]]]) {
    await w.db.insert("users", { auth_subject, roles, status: "active", display_name: auth_subject });
  }
  const [ra, reviewer] = w.tables.users;
  await w.db.insert("tasks", { task_id: "task_1", country_code: "NZ", status: "needs_review", target_years: [2013, 2018, 2023], geometry: { type: "Point", coordinates: [172.637, -43.531] } });
  await w.db.insert("evidence_drafts", {
    evidence_draft_id: "draft_1", task_id: "task_1", draft_status: "submitted", created_by: ra._id, created_at: 1, updated_at: 1,
    privacy_flag: "clear", licence_flag: "clear", ...observed,
  });
  await w.db.insert("site_occupancies", period("o:0", { created_by: ra._id, ...STILL_ACTIVE }));
  const draft = w.tables.evidence_drafts[0];
  const task = w.tables.tasks[0];
  if (versioned) await recordEvidenceVersion(w.ctx, { draftRowId: draft._id, actor: ra, kind: "submitted", now: Date.now() });
  await rederive(w.ctx, task, draft, ra._id, "ra", Date.now());
  const decide = (targetYear, action, extra = {}) => decideDerivedYear._handler(w.as(reviewer), { taskId: "task_1", parentEvidenceDraftId: "draft_1", targetYear, action, ...extra });
  const byYear = (year) => w.tables.derived_target_year_states.find((row) => row.target_year === year && row.review_state !== "superseded");
  const yearOf = (key) => [draft.target_year_statuses?.[key], draft.target_year_basis?.[key], draft.target_year_use_levels?.[key], draft.target_year_gap_years?.[key]];
  return { ...w, ra, reviewer, draft, task, decide, byYear, yearOf };
}

const OBSERVED_2018 = { target_year_statuses: { 2018: "present" }, target_year_basis: { 2018: "source_observation" } };
const OVERRIDE_NOTE = "The parish records show only occasional services that year.";
const REJECT_NOTE = "Neither the derivation nor the override holds for this year.";

test("rejecting an override on an observed year restores the contributor's status and basis", async () => {
  const w = await scene(OBSERVED_2018);
  assert.equal(w.byYear(2018).derived_status, "present");
  await w.decide(2018, "override", { note: OVERRIDE_NOTE, override: { status: "uncertain" } });
  assert.deepEqual(w.yearOf("2018"), ["uncertain", "reviewer_override", undefined, undefined]);
  await w.decide(2018, "reject", { note: REJECT_NOTE });
  assert.equal(w.byYear(2018).review_state, "reviewer_rejected");
  assert.deepEqual(w.yearOf("2018"), ["present", "source_observation", undefined, undefined]);
  // the restored reading is recorded as the draft's newest version
  const versions = w.tables.evidence_versions;
  assert.equal(versions.length, 3);
  const newest = JSON.parse(versions.at(-1).envelope_json).payload.evidence;
  assert.deepEqual([newest.target_year_statuses["2018"], newest.target_year_basis["2018"]], ["present", "source_observation"]);
});

test("rejecting after a confirmation and then an override restores the reading beneath both", async () => {
  const w = await scene(OBSERVED_2018);
  await w.decide(2018, "confirm");
  assert.deepEqual(w.yearOf("2018").slice(0, 2), ["present", "reviewer_confirmed_derivation"]);
  await w.decide(2018, "override", { note: OVERRIDE_NOTE, override: { status: "uncertain" } });
  await w.decide(2018, "reject", { note: REJECT_NOTE });
  assert.deepEqual(w.yearOf("2018"), ["present", "source_observation", undefined, undefined]);
  // a second rejection changes nothing further
  const count = w.tables.evidence_versions.length;
  await w.decide(2018, "reject", { note: REJECT_NOTE });
  assert.deepEqual(w.yearOf("2018"), ["present", "source_observation", undefined, undefined]);
  assert.equal(w.tables.evidence_versions.length, count);
});

test("an observation recorded with no basis comes back with no basis", async () => {
  const w = await scene({ target_year_statuses: { 2018: "present" } });
  await w.decide(2018, "override", { note: OVERRIDE_NOTE, override: { status: "absent" } });
  await w.decide(2018, "reject", { note: REJECT_NOTE });
  assert.deepEqual(w.yearOf("2018"), ["present", undefined, undefined, undefined]);
});

test("rejecting an override on a year the contributor never observed leaves it unassessed", async () => {
  const w = await scene({ target_year_statuses: { 2013: "present" }, target_year_basis: { 2013: "source_observation" } });
  await w.decide(2018, "override", { note: OVERRIDE_NOTE, override: { status: "uncertain" } });
  await w.decide(2018, "reject", { note: REJECT_NOTE });
  assert.deepEqual(w.yearOf("2018"), [undefined, undefined, undefined, undefined]);
  assert.deepEqual(w.yearOf("2013"), ["present", "source_observation", undefined, undefined]);
});

test("a period change that resets an overridden year restores the observation and flags its conflict", async () => {
  const w = await scene(OBSERVED_2018);
  await w.decide(2018, "override", { note: OVERRIDE_NOTE, override: { status: "uncertain" } });
  // the contributor's period now closes in 2015: 2018 derives absent
  w.tables.site_occupancies[0].claim_status = "superseded";
  await w.db.insert("site_occupancies", period("o:1", { created_by: w.ra._id, ...CLOSED_2015 }));
  await rederive(w.ctx, w.task, w.draft, w.ra._id, "ra", Date.now());
  assert.deepEqual([w.byYear(2018).review_state, w.byYear(2018).derived_status], ["derived_unconfirmed", "absent"]);
  assert.deepEqual(w.yearOf("2018"), ["present", "source_observation", undefined, undefined]);
  assert.equal(w.byYear(2018).conflicts_observation, true);
  await assert.rejects(w.decide(2018, "confirm"), /conflicts with an observed status/);
});

// a draft submitted before evidence versioning carries no recorded version,
// so its observed years must be kept before a reviewer first writes over
// them: the first reviewer write records the row as it stood, and a later
// rejection finds the contributor's reading there
const kinds = (w) => (w.tables.evidence_versions ?? []).map((row) => row.version_kind);
const evidenceOf = (row) => JSON.parse(row.envelope_json).payload;

test("rejecting an override on an unversioned submitted draft restores the contributor's observation", async () => {
  const w = await scene(OBSERVED_2018, { versioned: false });
  assert.equal(w.draft.evidence_version_hash, undefined);
  await w.decide(2018, "override", { note: OVERRIDE_NOTE, override: { status: "uncertain" } });
  assert.deepEqual(w.yearOf("2018"), ["uncertain", "reviewer_override", undefined, undefined]);
  // the row as submitted is recorded before the override, and names itself a
  // copy of a pre-contract submission with the contributor as its source
  assert.deepEqual(kinds(w), ["migration_copy", "reviewer_derivation_decision"]);
  const base = evidenceOf(w.tables.evidence_versions[0]);
  assert.deepEqual([base.evidence.target_year_statuses["2018"], base.evidence.target_year_basis["2018"]], ["present", "source_observation"]);
  assert.equal(base.migration.source_created_by, `actor:${w.ra._id}`);
  assert.equal(w.tables.evidence_versions[1].parent_object_hash, w.tables.evidence_versions[0].object_hash);
  await w.decide(2018, "reject", { note: REJECT_NOTE });
  assert.deepEqual(w.yearOf("2018"), ["present", "source_observation", undefined, undefined]);
  assert.deepEqual(kinds(w), ["migration_copy", "reviewer_derivation_decision", "reviewer_derivation_decision"]);
});

test("an unversioned draft confirmed in a batch, then overridden and rejected, keeps its observation", async () => {
  const w = await scene({ target_year_statuses: { 2013: "present", 2018: "present" }, target_year_basis: { 2013: "source_observation", 2018: "source_observation" } }, { versioned: false });
  const { confirmAllDerived } = await import("./occupancies.ts");
  const result = await confirmAllDerived._handler(w.as(w.reviewer), { taskId: "task_1", parentEvidenceDraftId: "draft_1" });
  assert.deepEqual(result.confirmed, [2013, 2018, 2023]);
  // one base version for the whole batch, then the batch's own version
  assert.deepEqual(kinds(w), ["migration_copy", "reviewer_derivation_decision"]);
  await w.decide(2018, "override", { note: OVERRIDE_NOTE, override: { status: "absent" } });
  await w.decide(2018, "reject", { note: REJECT_NOTE });
  assert.deepEqual(w.yearOf("2018"), ["present", "source_observation", undefined, undefined]);
  assert.deepEqual(w.yearOf("2013").slice(0, 2), ["present", "reviewer_confirmed_derivation"]);
  assert.equal(kinds(w).filter((kind) => kind === "migration_copy").length, 1);
});

test("a period change that resets an overridden year on an unversioned draft restores the observation", async () => {
  const w = await scene(OBSERVED_2018, { versioned: false });
  await w.decide(2018, "override", { note: OVERRIDE_NOTE, override: { status: "uncertain" } });
  w.tables.site_occupancies[0].claim_status = "superseded";
  await w.db.insert("site_occupancies", period("o:1", { created_by: w.ra._id, ...CLOSED_2015 }));
  await rederive(w.ctx, w.task, w.draft, w.ra._id, "ra", Date.now());
  assert.deepEqual(w.yearOf("2018"), ["present", "source_observation", undefined, undefined]);
  assert.equal(w.byYear(2018).conflicts_observation, true);
});

test("a rejection with no earlier reviewer write records no version on an unversioned draft", async () => {
  const w = await scene(OBSERVED_2018, { versioned: false });
  await w.decide(2018, "reject", { note: REJECT_NOTE });
  assert.deepEqual(w.yearOf("2018"), ["present", "source_observation", undefined, undefined]);
  assert.deepEqual(kinds(w), []);
});

test("a versioned draft takes no extra base version before a reviewer write", async () => {
  const w = await scene(OBSERVED_2018);
  await w.decide(2018, "override", { note: OVERRIDE_NOTE, override: { status: "uncertain" } });
  await w.decide(2018, "reject", { note: REJECT_NOTE });
  assert.deepEqual(kinds(w), ["submitted", "reviewer_derivation_decision", "reviewer_derivation_decision"]);
  assert.deepEqual(w.yearOf("2018"), ["present", "source_observation", undefined, undefined]);
});

test("a batch that reaches an unversioned draft's observed year only after writing unobserved ones still keeps the observation", async () => {
  const w = await scene({ target_year_statuses: { 2023: "present" }, target_year_basis: { 2023: "source_observation" } }, { versioned: false });
  const { confirmAllDerived } = await import("./occupancies.ts");
  await confirmAllDerived._handler(w.as(w.reviewer), { taskId: "task_1", parentEvidenceDraftId: "draft_1" });
  assert.deepEqual(kinds(w), ["migration_copy", "reviewer_derivation_decision"]);
  for (const year of [2013, 2023]) {
    await w.decide(year, "override", { note: OVERRIDE_NOTE, override: { status: "uncertain" } });
    await w.decide(year, "reject", { note: REJECT_NOTE });
  }
  assert.deepEqual(w.yearOf("2023"), ["present", "source_observation", undefined, undefined]);
  assert.deepEqual(w.yearOf("2013"), [undefined, undefined, undefined, undefined]);
});

test("an unversioned draft with no observed year takes no base version before a reviewer write", async () => {
  const w = await scene({}, { versioned: false });
  await w.decide(2018, "override", { note: OVERRIDE_NOTE, override: { status: "uncertain" } });
  assert.deepEqual(kinds(w), ["reviewer_derivation_decision"]);
  await w.decide(2018, "reject", { note: REJECT_NOTE });
  assert.deepEqual(w.yearOf("2018"), [undefined, undefined, undefined, undefined]);
});
