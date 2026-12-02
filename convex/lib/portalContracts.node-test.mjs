// the counting unit of the export contract (docs/development/frozen-exports.md,
// "Counting unit"): counts are recovered from place identifiers. the place
// registry's site_id is the unit; place_year_states has exactly one row per
// site_id per target year, and counting distinct site_id values gives the
// number of places, which differs from the number of osm objects, tasks or
// communities on the same records
import assert from "node:assert/strict";
import test from "node:test";

import {
  LEGACY_LINK_KEY,
  MINTED_SITE_ID_PATTERN,
  PLACE_COUNT_UNIT,
  assertOneRowPerPlace,
  assertPlaceYearGrid,
  countPlacesByYear,
  linkKeyOf,
} from "./portalContracts.ts";

const YEARS = [2013, 2018, 2023];

// four places on five tasks, three osm objects and five community links:
// - two chapels at one hospital point: two places that share one osm ref
// - one church recorded twice (two tasks resolve to one place)
// - one church shared by two communities (one place, two links)
// plus one place merged into the second church and retired
const REGISTRY = [
  { site_id: "pow:aaaaaaaaaaaaaaaaaaaaaaaaaa", status: "active", replaced_by: [], refs: [{ ref: "osm:node/1", ref_kind: "osm" }, { ref: "t1", ref_kind: "task" }] },
  { site_id: "pow:bbbbbbbbbbbbbbbbbbbbbbbbbb", status: "active", replaced_by: [], refs: [{ ref: "osm:node/1", ref_kind: "osm" }, { ref: "t2", ref_kind: "task" }] },
  { site_id: "n2", status: "active", replaced_by: [], refs: [{ ref: "osm:node/2", ref_kind: "osm" }, { ref: "t3", ref_kind: "task" }, { ref: "t4", ref_kind: "task" }] },
  { site_id: "w3", status: "active", replaced_by: [], refs: [{ ref: "osm:way/3", ref_kind: "osm" }, { ref: "t5", ref_kind: "task" }] },
  { site_id: "candidate:old", status: "retired", replaced_by: ["n2"], refs: [{ ref: "candidate:old", ref_kind: "candidate" }] },
];
const COMMUNITY_LINKS = [
  { site_id: "pow:aaaaaaaaaaaaaaaaaaaaaaaaaa", link_id: "link:aaaaaaaaaaaaaaaa", status_2013: "in_use" },
  { site_id: "pow:bbbbbbbbbbbbbbbbbbbbbbbbbb", link_id: "link:bbbbbbbbbbbbbbbb", status_2013: "in_use" },
  { site_id: "n2", link_id: "link:cccccccccccccccc", status_2013: "in_use" },
  { site_id: "w3", link_id: "link:dddddddddddddddd", status_2013: "in_use" },
  { site_id: "w3", link_id: "link:eeeeeeeeeeeeeeee", status_2013: "in_use" },
];
const STATUS = {
  "pow:aaaaaaaaaaaaaaaaaaaaaaaaaa": { 2013: "present", 2018: "present", 2023: "unknown" },
  "pow:bbbbbbbbbbbbbbbbbbbbbbbbbb": { 2013: "present", 2018: "absent", 2023: "not_assessed" },
  n2: { 2013: "present", 2018: "present", 2023: "present" },
  w3: { 2013: "present", 2018: "uncertain", 2023: "present" },
};

function placeYearRows() {
  return REGISTRY.filter((p) => p.status === "active").flatMap((p) => YEARS.map((year) => ({
    site_id: p.site_id,
    target_year: year,
    status: STATUS[p.site_id][year],
  })));
}

test("the counting unit is site_id", () => {
  assert.equal(PLACE_COUNT_UNIT, "site_id");
});

test("counting distinct site_id reproduces the place counts", () => {
  const rows = placeYearRows();
  assertPlaceYearGrid(rows, REGISTRY, YEARS);
  assert.deepEqual([...countPlacesByYear(rows)], [[2013, 4], [2018, 2], [2023, 2]]);
  assert.deepEqual([...countPlacesByYear(rows, "not_assessed")], [[2023, 1]]);
  // every active place has a row in every year, so the places in the
  // export per year are the distinct site_id values per year
  for (const year of YEARS) {
    assert.equal(new Set(rows.filter((r) => r.target_year === year).map((r) => r.site_id)).size, 4);
  }
});

test("place counts differ from counts of osm objects, tasks and communities", () => {
  const inUse2013 = countPlacesByYear(placeYearRows()).get(2013);
  const active = REGISTRY.filter((p) => p.status === "active");
  const osmObjects = new Set(active.flatMap((p) => p.refs.filter((r) => r.ref_kind === "osm").map((r) => r.ref))).size;
  const tasks = new Set(active.flatMap((p) => p.refs.filter((r) => r.ref_kind === "task").map((r) => r.ref))).size;
  const communities = COMMUNITY_LINKS.filter((l) => l.status_2013 === "in_use").length;
  assert.equal(inUse2013, 4);
  assert.equal(osmObjects, 3);
  assert.equal(tasks, 5);
  assert.equal(communities, 5);
  assert.notEqual(inUse2013, osmObjects);
  assert.notEqual(inUse2013, tasks);
  assert.notEqual(inUse2013, communities);
});

test("a second row for one place and year is refused, so a place cannot be counted twice", () => {
  const rows = placeYearRows();
  rows.push({ site_id: "n2", target_year: 2013, status: "present" });
  assert.throws(() => assertPlaceYearGrid(rows, REGISTRY, YEARS), /n2 has more than one row for 2013/);
});

test("a missing year is refused: the file is a full grid", () => {
  const rows = placeYearRows().filter((r) => !(r.site_id === "w3" && r.target_year === 2018));
  assert.throws(() => assertPlaceYearGrid(rows, REGISTRY, YEARS), /w3 has no row for 2018/);
});

test("a retired site_id, an unregistered one or a year outside the target years is refused", () => {
  const retired = [...placeYearRows(), { site_id: "candidate:old", target_year: 2013, status: "present" }];
  assert.throws(() => assertPlaceYearGrid(retired, REGISTRY, YEARS), /candidate:old is retired/);
  const stray = [...placeYearRows(), { site_id: "n99", target_year: 2013, status: "present" }];
  assert.throws(() => assertPlaceYearGrid(stray, REGISTRY, YEARS), /n99 is not in the place registry/);
  const offYear = [...placeYearRows(), { site_id: "n2", target_year: 2000, status: "present" }];
  assert.throws(() => assertPlaceYearGrid(offYear, REGISTRY, YEARS), /2000, which is not a target year/);
});

test("a place-level file has one row per site_id", () => {
  assert.doesNotThrow(() => assertOneRowPerPlace(REGISTRY));
  assert.throws(() => assertOneRowPerPlace([{ site_id: "n2" }, { site_id: "w3" }, { site_id: "n2" }]), /more than one row for site_id n2/);
});

test("v1 segments share one unnamed link key; minted ids have the registry form", () => {
  assert.equal(linkKeyOf({}), LEGACY_LINK_KEY);
  assert.equal(linkKeyOf({ link_id: "link:abcdefghijklmnop" }), "link:abcdefghijklmnop");
  assert.match("pow:abcdefghijklmnopqrstuvwxyz", MINTED_SITE_ID_PATTERN);
  assert.doesNotMatch("pow:ABCDEFGHIJKLMNOPQRSTUVWXYZ", MINTED_SITE_ID_PATTERN);
});
