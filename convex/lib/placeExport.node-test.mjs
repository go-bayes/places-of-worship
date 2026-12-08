// the place files of a v2 bundle, built from rows already read: the
// registry lists only refs a clear task of the bundle carries, a community
// link no current period names is not exported, and pooling bundles keeps
// one row per site_id and year
import assert from "node:assert/strict";
import fs from "node:fs";
import { registerHooks } from "node:module";
import test from "node:test";
import { fileURLToPath } from "node:url";

// the convex sources import without extensions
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

const { buildPlaceFiles, poolPlaceYearStates, wideV2Columns } = await import("./placeExport.ts");
const { countPlacesByYear } = await import("./portalContracts.ts");

const YEARS = [2013, 2018];
function input(taskId, { siteId = "n1", privacy = "clear", refs, ownRefs, links = [], periods = [], statuses = { 2013: "present", 2018: "present" }, acceptedAt = 1 } = {}) {
  return {
    task: { task_id: taskId, country_code: "NZ" },
    map_ref: "n1",
    place: {
      place: { site_id: siteId, status: "active", replaced_by: [], minted_from_task_id: "task_a", created_at: 1 },
      refs: refs ?? [{ ref: taskId, ref_kind: "task" }],
    },
    decision: { review_decision_id: taskId + ":review", identity_decision: "same_site", created_at: acceptedAt },
    acceptance_created_at: acceptedAt,
    draft: { evidence_draft_id: taskId + ":draft", privacy_flag: privacy, target_year_statuses: statuses },
    derived_states: [],
    occupancies: periods.map((linkId) => ({ privacy_flag: privacy, link_id: linkId })),
    claims: [],
    occupancy_links: links.map((linkId) => ({ parent_draft_id: taskId + ":draft", link_id: linkId, community_label: linkId })),
    place_links: [],
    to_site_ids: {},
    own_refs: ownRefs ?? [{ ref: taskId, ref_kind: "task" }],
  };
}

test("a registry row names no private or absent sibling's refs", () => {
  const placeRefs = [
    { ref: "task_a", ref_kind: "task" },
    { ref: "task_p", ref_kind: "task" },
    { ref: "task_out", ref_kind: "task" },
    { ref: "n1", ref_kind: "osm" },
    { ref: "house-church-record-77", ref_kind: "source_record" },
  ];
  const clear = input("task_a", { refs: placeRefs, ownRefs: [{ ref: "task_a", ref_kind: "task" }, { ref: "n1", ref_kind: "osm" }], acceptedAt: 2 });
  const hidden = input("task_p", { privacy: "private", refs: placeRefs, ownRefs: [{ ref: "task_p", ref_kind: "task" }, { ref: "house-church-record-77", ref_kind: "source_record" }], acceptedAt: 1 });
  const files = buildPlaceFiles([clear, hidden], YEARS);
  assert.deepEqual(files.place_registry.map((row) => row.refs), [[{ ref: "n1", ref_kind: "osm" }, { ref: "task_a", ref_kind: "task" }]]);
});

test("a community link no current period names is left out of community_use_links", () => {
  const files = buildPlaceFiles([input("task_a", { links: ["link:a", "link:old"], periods: ["link:a"] })], YEARS);
  assert.deepEqual(files.community_use_links.map((row) => row.link_id), ["link:a"]);
});

test("pooling bundles keeps, for each site_id, the rows of the bundle frozen last, and drops a place it lists as retired", () => {
  const early = buildPlaceFiles([input("task_a", { siteId: "n1" }), input("task_b", { siteId: "n2" })], YEARS);
  const late = buildPlaceFiles([input("task_c", { siteId: "n1", statuses: { 2013: "absent", 2018: "present" } })], YEARS);
  const retired = { place_year_states: [], place_registry: [{ site_id: "n2", status: "retired" }] };
  const pooled = poolPlaceYearStates([
    { frozen_at: 10, place_year_states: early.place_year_states, place_registry: early.place_registry },
    { frozen_at: 20, place_year_states: late.place_year_states, place_registry: late.place_registry },
  ]);
  // one row per site_id and year, the later bundle's status for n1
  assert.deepEqual(pooled.map((row) => [row.site_id, row.target_year, row.status]), [["n1", 2013, "absent"], ["n1", 2018, "present"], ["n2", 2013, "present"], ["n2", 2018, "present"]]);
  assert.deepEqual([...countPlacesByYear(pooled, "present").entries()], [[2013, 1], [2018, 2]]);
  const withRetirement = poolPlaceYearStates([
    { frozen_at: 10, place_year_states: early.place_year_states, place_registry: early.place_registry },
    { frozen_at: 30, ...retired },
  ]);
  assert.deepEqual([...new Set(withRetirement.map((row) => row.site_id))], ["n1"]);
  // two bundles frozen at one moment that both list a place: refused, in
  // either order, rather than resolved by input order
  const tie = [
    { frozen_at: 10, place_year_states: early.place_year_states, place_registry: early.place_registry },
    { frozen_at: 10, place_year_states: late.place_year_states, place_registry: late.place_registry },
  ];
  assert.throws(() => poolPlaceYearStates(tie), /distinct frozen_at/);
  assert.throws(() => poolPlaceYearStates([...tie].reverse()), /distinct frozen_at/);
});

test("the wide legal standing is the dated standing the review pane reads: a change within a year, and a claim with one known bound", () => {
  const claim = (id, code, earliest, latest) => ({
    historical_claim_id: id, claim_kind: "legal_standing", claim_status: "submitted", value_code: code, claim_timing: "state",
    earliest_supported_date: earliest, latest_supported_date: latest, continues_through_observation: false, privacy_flag: "clear",
  });
  const base = input("task_a");
  // tolerated from january, prohibited from november of the same year
  const within = wideV2Columns({ ...base, claims: [claim("c1", "tolerated", "2018-01-10", "2018-12-31"), claim("c2", "prohibited", "2018-11-02", "2018-12-31")] }, YEARS);
  assert.equal(within.target_year_2018_legal_standing, "prohibited");
  assert.equal(within.target_year_2013_legal_standing, "not_stated");
  // a claim with only its latest date covers that year alone
  const onlyLatest = wideV2Columns({ ...base, claims: [claim("c3", "registered", undefined, "2013")] }, YEARS);
  assert.equal(onlyLatest.target_year_2013_legal_standing, "registered");
  assert.equal(onlyLatest.target_year_2018_legal_standing, "not_stated");
  // a state open through its evidence dated 2015 covers 2013, not 2018
  const open = wideV2Columns({ ...base, claims: [{ ...claim("c4", "tolerated", "2010", undefined), continues_through_observation: true, reference_date: "2015-03-01" }] }, YEARS);
  assert.equal(open.target_year_2013_legal_standing, "tolerated");
  assert.equal(open.target_year_2018_legal_standing, "not_stated");
});

test("a place retired into a written place is listed as retired even when only a private task carries it, without its refs, minting task or an unnamed successor", () => {
  const source = {
    place: { site_id: "n9", status: "retired", replaced_by: ["n1", "n8"], minted_from_task_id: "task_p", created_at: 1 },
    refs: [{ ref: "task_p", ref_kind: "task" }, { ref: "house-church-record-9", ref_kind: "source_record" }],
  };
  const successor = { ...input("task_a"), retired_sources: [source] };
  const hidden = { ...input("task_p", { siteId: "n9", privacy: "restricted", refs: source.refs, ownRefs: source.refs }), place: source };
  const files = buildPlaceFiles([successor, hidden], YEARS);
  assert.deepEqual(files.place_registry.map((row) => [row.site_id, row.status, row.replaced_by, row.refs, row.minted_from_task_id]), [
    ["n1", "active", [], [{ ref: "task_a", ref_kind: "task" }], "task_a"],
    ["n9", "retired", ["n1"], [], null],
  ]);
  assert.ok(!JSON.stringify(files.place_registry).includes("task_p"));
  assert.ok(!JSON.stringify(files.place_registry).includes("house-church-record-9"));
});

test("a retired source's own site_id is listed only when already public or once cleared, whether its successor is written or withheld", () => {
  const retired = (siteId, extra = {}) => ({
    place: { site_id: siteId, status: "retired", replaced_by: ["n1"], minted_from_task_id: "task_s", created_at: 1 },
    refs: [],
    ...extra,
  });
  const sources = [
    retired("n9"),
    retired("pow:abcdefghijklmnopqrstuvwxyz"),
    retired("candidate:never_cleared"),
    retired("candidate:once_cleared", { id_cleared: true }),
    retired("house-church-record-9", { id_cleared: false }),
  ];
  for (const privacy of ["clear", "restricted"]) {
    const files = buildPlaceFiles([{ ...input("task_a", { privacy }), retired_sources: sources }], YEARS);
    assert.deepEqual(files.place_registry.filter((row) => row.status === "retired").map((row) => [row.site_id, row.replaced_by]), [
      ["candidate:once_cleared", privacy === "clear" ? ["n1"] : []],
      ["n9", privacy === "clear" ? ["n1"] : []],
      ["pow:abcdefghijklmnopqrstuvwxyz", privacy === "clear" ? ["n1"] : []],
    ], privacy);
    const text = JSON.stringify(files);
    assert.ok(!text.includes("never_cleared") && !text.includes("house-church-record-9"), privacy);
    // a withheld successor is named nowhere
    if (privacy === "restricted") assert.deepEqual(files.place_registry.filter((row) => row.status === "active"), []);
  }
});
