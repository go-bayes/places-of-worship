// derivation v4 (definition 0.1.7):
// the acceptance tests built from the worked examples that fall to the
// derivation, the relation-by-class table, the
// v1 differential against the frozen v3 rules, invariance, the conflict
// check and the golden v3 hashes the migration guard relies on
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import {
  assertOccupancySet,
  bridgeableGaps,
  derivePresence,
  derivePresenceV3,
  deriveLinkYear,
  inSegmentFiring,
  occupancyAdvisories,
  occupancyInputsHash,
  occupancyInputsHashV3,
  OCCUPANCY_DERIVATION_VERSION,
  presenceConflicts,
  PRESENCE_RULE_TEXT,
  resolveLocation,
  rollUpPlaceYear,
  segmentClass,
  temporalRelation,
  deriveLocations,
} from "./occupancies.ts";
import { PROPOSED_RULES } from "./definitionRules.ts";

const here = path.dirname(fileURLToPath(import.meta.url));
const PIN = { latitude: -43.531, longitude: 172.637 };
const REF = "2024-06";
const L = {
  a: "link:aaaaaaaaaaaaaaaa",
  b: "link:bbbbbbbbbbbbbbbb",
  c: "link:cccccccccccccccc",
};
const ON = { ...PROPOSED_RULES, link_rollup_not_in_use_before_uncertain: true };
// the order v4 used, before line 33 was ruled
const OFF = { ...PROPOSED_RULES, link_rollup_not_in_use_before_uncertain: false };

// one v2 period as the form sends it
function card(over) {
  const out = {
    contract_version: "occupancy_v2",
    link_id: L.a,
    card_kind: "period",
    occurrence: "took_place",
    established_basis: ["named_as_functioning"],
    coverage: "throughout",
    location_relation: "same_as_task_point",
    confidence: "moderate",
    confidence_basis: "Read directly from the source.",
    source_basis: "named_public_source",
    source_title: "Parish history",
    source_reference: "https://example.org/history",
    source_account: "The history dates the worship at this place.",
    privacy_flag: "clear",
    end_basis: "unknown",
    ...over,
  };
  for (const key of Object.keys(out)) if (out[key] === undefined) delete out[key];
  return out;
}
const known = (date) => ({ start_mode: "known", start_date: date });
const ends = (date, basis, reason = "unknown") => ({ end_mode: "known", end_date: date, end_basis: basis, end_reason: reason });
const open = (asof) => ({ end_mode: "still_active", still_active_asof: asof, end_basis: "unknown" });
const index = (cards) => cards.map((c, i) => ({ ...c, segment_index: i }));
// stored segments, as the server builds them from the inputs
function stored(cards) {
  return index(cards).map((c) => ({ ...c, occupancy_id: `o${c.segment_index}`, ...resolveLocation(c, PIN) }));
}
const pick = (rows, year) => rows.find((r) => r.target_year === year);
const brief = (rows) => rows.map((r) => `${r.target_year}:${r.derived_status}`);

test("line 33: a place is in use when any community's link is", () => {
  const p = card({ link_id: L.a, ...known("1888"), start_basis: "founding_stated", ...ends("1975", "departure_stated"), use_frequency: "regular" });
  const s = (endBasis) => card({ link_id: L.b, ...known("1960"), start_basis: "first_seen_only", ...ends("1990", endBasis, endBasis === "closure_stated" ? "closed" : "unknown"), use_frequency: "monthly" });
  const links = [{ link_id: L.a, community_label: "Presbyterian parish" }, { link_id: L.b, community_label: "Samoan congregation", grouping_basis: "same_body", organising_body_label: "The parish" }];
  const seen = derivePresence(stored([p, s("last_seen_only")]), [1970, 1980, 1995], { links });
  assert.deepEqual(brief(seen), ["1970:present", "1980:present", "1995:unknown"]);
  assert.equal(pick(seen, 1970).use_level, "regular");
  assert.equal(pick(seen, 1970).communities_in_use, 2);
  assert.equal(pick(seen, 1980).communities_in_use, 1);
  assert.deepEqual(pick(seen, 1980).link_statuses.map((l) => `${l.link_id}:${l.link_status}`), [`${L.a}:not_in_use`, `${L.b}:in_use`]);
  const closed = derivePresence(stored([p, s("closure_stated")]), [1995], { links });
  assert.deepEqual(brief(closed), ["1995:absent"]);
  // the set validates; p ending with a stated closure while s continues is refused
  assert.doesNotThrow(() => assertOccupancySet(index([p, s("last_seen_only")]), REF, PIN, 1600, links));
  const pClosed = { ...p, end_basis: "closure_stated", end_reason: "closed" };
  assert.throws(() => assertOccupancySet(index([pClosed, s("last_seen_only")]), REF, PIN, 1600, links), /another community's period continues/);
});

test("latimer: a closure, a reopening and an arriving community", () => {
  const links = [
    { link_id: L.a, community_label: "St John's parish" },
    { link_id: L.b, community_label: "Cathedral congregation", grouping_basis: "same_body", organising_body_label: "The diocese" },
  ];
  const cards = [
    card({ link_id: L.a, ...known("1865"), start_basis: "founding_stated", ...ends("2011-02", "closure_stated", "closed") }),
    card({ link_id: L.a, ...known("2013-08"), start_basis: "reopening_stated", ...ends("2018", "departure_stated") }),
    card({ link_id: L.b, ...known("2013-08"), start_basis: "arrival_stated", ...open("2024") }),
  ];
  assert.doesNotThrow(() => assertOccupancySet(index(cards), REF, PIN, 1600, links));
  const rows = derivePresence(stored(cards), [1864, 2012, 2014, 2020, 2026], { links });
  assert.deepEqual(brief(rows), ["1864:absent", "2012:absent", "2014:present", "2020:present", "2026:unknown"]);
  assert.equal(pick(rows, 2014).communities_in_use, 2);
  assert.equal(pick(rows, 2020).communities_in_use, 1);
  assert.equal(pick(rows, 2026).rule_id, "beyond_active_anchor");
  // the cathedral's former site in the square closed for good
  const square = [card({ ...known("1864"), start_basis: "founding_stated", ...ends("2011-02", "closure_stated", "closed") })];
  assert.deepEqual(brief(derivePresence(stored(square), [2012, 2018, 2023])), ["2012:absent", "2018:absent", "2023:absent"]);
});

test("a closure stops counting once later worship is recorded", () => {
  const cards = [
    card({ ...known("1900"), start_basis: "founding_stated", ...ends("1975", "closure_stated", "closed") }),
    card({ ...known("1990"), start_basis: "first_seen_only", ...ends("2010", "last_seen_only") }),
  ];
  assert.deepEqual(brief(derivePresence(stored(cards), [1980, 2013])), ["1980:absent", "2013:unknown"]);
  // a still-active record seen after the closure overrides it too
  const reseen = [
    cards[0],
    card({ ...known("1990"), start_basis: "first_seen_only", ...open("2010") }),
  ];
  assert.deepEqual(brief(derivePresence(stored(reseen), [1980, 2013])), ["1980:absent", "2013:unknown"]);
});

test("a joining community does not close earlier years", () => {
  const joining = [card({ ...known("1960"), start_basis: "arrival_stated", ...open("2024") })];
  assert.deepEqual(brief(derivePresence(stored(joining), [1950])), ["1950:unknown"]);
  assert.deepEqual(brief(derivePresence(stored(joining), [1950], { rules: ON })), ["1950:unknown"]);
  const founded = [card({ ...known("1960"), start_basis: "founding_stated", ...open("2024") })];
  assert.deepEqual(brief(derivePresence(stored(founded), [1950])), ["1950:absent"]);
  assert.deepEqual(brief(derivePresence(stored(founded), [1950], { rules: ON })), ["1950:absent"]);
});

test("decade rule: coverage decides the boundary and inner years", () => {
  const decade = (coverage) => [card({ ...known("1920"), start_basis: "first_seen_only", ...ends("1929", "last_seen_only"), use_frequency: "annual", coverage })];
  const throughout = derivePresence(stored(decade("throughout")), [1920, 1921, 1926, 1929]);
  assert.deepEqual(throughout.map((r) => `${r.target_year}:${r.derived_status}:${r.use_level}`), ["1920:present:intermittent", "1921:present:intermittent", "1926:present:intermittent", "1929:present:intermittent"]);
  const within = derivePresence(stored(decade("somewhere_within")), [1920, 1921, 1926, 1929]);
  assert.deepEqual(brief(within), ["1920:uncertain", "1921:uncertain", "1926:uncertain", "1929:uncertain"]);
  assert.ok(within.every((r) => r.rule_id === "somewhere_within"));
});

test("known boundary years of established worship are in use", () => {
  const cards = [card({ ...known("1950"), start_basis: "founding_stated", ...ends("2000", "closure_stated", "closed") })];
  const rows = derivePresence(stored(cards), [1949, 1950, 2000, 2001]);
  assert.deepEqual(brief(rows), ["1949:absent", "1950:present", "2000:present", "2001:absent"]);
  assert.equal(pick(rows, 1950).rule_id, "boundary_year_attested");
  const around = [card({ start_mode: "between", start_not_earlier_than: "1949", start_not_later_than: "1951", start_basis: "founding_stated", ...ends("2000", "closure_stated", "closed") })];
  assert.deepEqual(brief(derivePresence(stored(around), [1950])), ["1950:uncertain"]);
});

test("one dated rite without established practice is uncertain", () => {
  const rite = (basis) => [card({ card_kind: "attestation", coverage: undefined, established_basis: basis, ...known("1888-05-01"), start_basis: "first_seen_only", ...ends("1888-05-01", "last_seen_only") })];
  const occ = derivePresence(stored(rite([])), [1888]);
  assert.deepEqual(occ.map((r) => `${r.derived_status}:${r.rule_id}`), ["uncertain:occurrence_without_establishment"]);
  const est = derivePresence(stored(rite(["named_as_functioning"])), [1888]);
  assert.deepEqual(est.map((r) => `${r.derived_status}:${r.rule_id}`), ["present:boundary_year_attested"]);
  assert.doesNotThrow(() => assertOccupancySet(index(rite([])), REF, PIN));
});

test("cafe: a site used only for other purposes is not in use", () => {
  const cards = [
    card({ ...known("1900"), start_basis: "founding_stated", ...ends("1990", "closure_stated", "use_changed") }),
    card({ occurrence: "did_not_take_place", established_basis: [], coverage: undefined, ...known("1990"), start_basis: "first_seen_only", ...open("2024") }),
  ];
  assert.doesNotThrow(() => assertOccupancySet(index(cards), REF, PIN));
  const rows = derivePresence(stored(cards), [1991, 2020]);
  assert.deepEqual(brief(rows), ["1991:absent", "2020:absent"]);
  assert.equal(pick(rows, 2020).rule_id, "other_purposes_only");
});

const founding1888 = card({ card_kind: "attestation", coverage: undefined, ...known("1888"), start_basis: "founding_stated", ...ends("1888", "last_seen_only"), source_title: "Founding record", source_reference: "archive:founding-1888" });
const directory2016 = card({ card_kind: "attestation", coverage: undefined, ...known("2016"), start_basis: "first_seen_only", ...ends("2016", "last_seen_only"), source_title: "Church directory", source_reference: "https://example.org/directory-2016" });

test("two records of one community leave a gap a reviewer may bridge", () => {
  const segments = stored([founding1888, directory2016]);
  const gap = { link_id: L.a, from_year: 1889, to_year: 2015, gap_years: 127 };
  assert.deepEqual(bridgeableGaps(segments), [gap]);
  const rows = derivePresence(segments, [1901, 1951, 2013]);
  assert.deepEqual(brief(rows), ["1901:unknown", "1951:unknown", "2013:unknown"]);
  assert.ok(rows.every((r) => r.rule_id === "between_attestations"));
  assert.deepEqual(pick(rows, 1951).bridgeable, gap);
  const bridge = { ...gap, status: "active" };
  const bridged = derivePresence(segments, [1901, 1951, 2013], { bridges: [bridge] });
  assert.deepEqual(bridged.map((r) => `${r.derived_status}:${r.rule_id}:${r.basis}:${r.gap_years}`), Array(3).fill("present:bridged:bridged:127"));
  // a stale bridge is not applied
  assert.deepEqual(brief(derivePresence(segments, [1951], { bridges: [{ ...bridge, status: "stale" }] })), ["1951:unknown"]);
  // a closure at the first record, or another use in the gap, is not bridgeable
  const closedFirst = { ...founding1888, end_basis: "closure_stated", end_reason: "closed" };
  assert.deepEqual(bridgeableGaps(stored([closedFirst, directory2016])), []);
  assert.deepEqual(brief(derivePresence(stored([closedFirst, directory2016]), [1951], { bridges: [bridge] })), ["1951:absent"]);
  const otherUse = card({ link_id: L.b, occurrence: "did_not_take_place", established_basis: [], coverage: undefined, ...known("1950"), start_basis: "first_seen_only", ...ends("1960", "last_seen_only") });
  assert.deepEqual(bridgeableGaps(stored([founding1888, directory2016, otherUse])), []);
  // one source on both cards cannot bridge
  assert.deepEqual(bridgeableGaps(stored([founding1888, { ...directory2016, source_reference: founding1888.source_reference }])), []);
  // an unrelated edit keeps the gap, so the bridge still applies; moving a
  // record changes the gap, so the bridge no longer matches
  const edited = stored([{ ...founding1888, source_account: "The founding record names the minister and the opening service." }, directory2016]);
  assert.deepEqual(bridgeableGaps(edited), [gap]);
  assert.equal(occupancyInputsHash(edited, { bridges: [bridge] }), occupancyInputsHash(segments, { bridges: [bridge] }));
  const moved = stored([founding1888, { ...directory2016, start_date: "2017", end_date: "2017" }]);
  assert.notDeepEqual(bridgeableGaps(moved), [gap]);
  assert.deepEqual(brief(derivePresence(moved, [1951], { bridges: [bridge] })), ["1951:unknown"]);
  // the bridge enters the hash
  assert.notEqual(occupancyInputsHash(segments, { bridges: [bridge] }), occupancyInputsHash(segments));
});

test("years between a stated closure and a stated reopening are not in use", () => {
  const cards = [
    card({ ...known("1900"), start_basis: "founding_stated", ...ends("2001", "closure_stated", "desacralised") }),
    card({ ...known("2004"), start_basis: "reopening_stated", ...open("2024") }),
  ];
  assert.deepEqual(brief(derivePresence(stored(cards), [2002, 2003, 2005])), ["2002:absent", "2003:absent", "2005:present"]);
});

test("a community's own account is an accepted source basis", () => {
  const cards = [card({ source_basis: "community_own_account", ...known("1950"), start_basis: "founding_stated", ...open("2024") })];
  assert.doesNotThrow(() => assertOccupancySet(index(cards), REF, PIN));
});

test("two communities at one place", () => {
  const first = card({ link_id: L.a, ...known("1950"), start_basis: "founding_stated", ...open("2024") });
  const second = card({ link_id: L.b, ...known("1980"), start_basis: "arrival_stated", ...open("2024") });
  const linkB = { link_id: L.b, community_label: "Tongan congregation", grouping_basis: "same_body", organising_body_label: "The parish" };
  assert.doesNotThrow(() => assertOccupancySet(index([first, second]), REF, PIN, 1600, [linkB]));
  // the second community needs its grouping basis, and same_body its body
  assert.throws(() => assertOccupancySet(index([first, second]), REF, PIN, 1600, []), /why each further community belongs/);
  assert.throws(() => assertOccupancySet(index([first, second]), REF, PIN, 1600, [{ ...linkB, organising_body_label: "" }]), /Name the body/);
  // 400 m apart: a grouping note is required
  const far = { ...second, location_relation: "distinct", location: { contract_version: "location_assertion_v1", mode: "building_identified", basis: "map_placement", latitude: PIN.latitude + 0.0036, longitude: PIN.longitude, confidence: "high", contributor_confirmed: true } };
  assert.throws(() => assertOccupancySet(index([first, far]), REF, PIN, 1600, [linkB]), /over 50 m apart/);
  assert.doesNotThrow(() => assertOccupancySet(index([first, far]), REF, PIN, 1600, [{ ...linkB, grouping_note: "One parish hall serves both congregations." }]));
  // one community's periods may not overlap
  const overlapping = card({ link_id: L.a, ...known("1960"), start_basis: "first_seen_only", ...ends("1970", "last_seen_only") });
  assert.throws(() => assertOccupancySet(index([{ ...first, ...ends("1990", "last_seen_only"), still_active_asof: undefined }, overlapping]), REF, PIN), /same community overlap/);
  // two links in one church stay located
  const rows = derivePresence(stored([first, second]), [2013], { links: [linkB] });
  const locations = deriveLocations(stored([first, second]), rows, [2013]);
  assert.deepEqual(locations.map((l) => `${l.rule_id}:${l.location_status}`), ["occupancy_covers_year:located"]);
});

test("the ruled switch, on by default, reads site evidence before an uncertain link; off gives the v4 order and another hash", () => {
  const cards = [
    card({ link_id: L.a, established_basis: [], ...known("1950"), start_basis: "first_seen_only", ...ends("1970", "last_seen_only") }),
    card({ link_id: L.b, occurrence: "did_not_take_place", established_basis: [], coverage: undefined, ...known("1960"), start_basis: "first_seen_only", ...ends("1980", "last_seen_only") }),
  ];
  const segments = stored(cards);
  assert.deepEqual(brief(derivePresence(segments, [1965])), ["1965:absent"]);
  assert.deepEqual(brief(derivePresence(segments, [1965], { rules: ON })), ["1965:absent"]);
  assert.deepEqual(brief(derivePresence(segments, [1965], { rules: OFF })), ["1965:uncertain"]);
  assert.equal(occupancyInputsHash(segments, { rules: ON }), occupancyInputsHash(segments));
  assert.notEqual(occupancyInputsHash(segments, { rules: OFF }), occupancyInputsHash(segments));
  // the hash v4 stored: its version and its switches, distinct from v5's
  const v4 = occupancyInputsHash(segments, { rules: OFF, version: "occupancy_derivation_v4" });
  assert.notEqual(v4, occupancyInputsHash(segments));
  assert.notEqual(v4, occupancyInputsHash(segments, { rules: OFF }));
});

test("confidence rules on v2, and v1 unchanged", () => {
  const base = { ...known("1950"), start_basis: "founding_stated", ...open("2024") };
  assert.throws(() => assertOccupancySet(index([card({ ...base, source_kind: "osm_record", confidence: "high" })]), REF, PIN), /second, independent source/);
  assert.throws(() => assertOccupancySet(index([card({ ...base, source_kind: "osm_record", confidence: "moderate" })]), REF, PIN), /OpenStreetMap record alone/);
  assert.doesNotThrow(() => assertOccupancySet(index([card({ ...base, source_kind: "osm_record", confidence: "low" })]), REF, PIN));
  assert.doesNotThrow(() => assertOccupancySet(index([card({ ...base, source_kind: "osm_record", confidence: "moderate", second_source_reference: "https://example.org/b" })]), REF, PIN));
  assert.throws(() => assertOccupancySet(index([card({ ...base, confidence: "high" })]), REF, PIN), /second, independent source/);
  assert.throws(() => assertOccupancySet(index([card({ ...base, confidence: "uncertain" })]), REF, PIN), /high, moderate or low/);
  // street imagery alone is advisory
  const imagery = index([card({ ...base, source_kind: "street_imagery", confidence: "moderate" })]);
  assert.doesNotThrow(() => assertOccupancySet(imagery, REF, PIN));
  assert.deepEqual(occupancyAdvisories(imagery), ["Imagery shows the building, not worship."]);
  // a v1 payload with an uncertain confidence and frequency is still accepted
  const v1 = { contract_version: "occupancy_v1", segment_index: 0, ...base, use_frequency: "uncertain", location_relation: "same_as_task_point", confidence: "uncertain", confidence_basis: "Read.", source_basis: "other", source_title: "Notes", source_account: "Elders recall the church here.", privacy_flag: "clear" };
  assert.doesNotThrow(() => assertOccupancySet([v1], REF, PIN));
  assert.throws(() => assertOccupancySet([{ ...v1, link_id: L.a }], REF, PIN), /cannot carry link_id/);
  assert.throws(() => assertOccupancySet([{ ...v1, start_basis: "arrival_stated" }], REF, PIN), /occupancy_v2 start basis/);
  // v2 refuses the uncertain frequency and wants coverage on a multi-year period
  assert.throws(() => assertOccupancySet(index([card({ ...base, use_frequency: "uncertain" })]), REF, PIN), /on occasion of need, or not stated/);
  assert.throws(() => assertOccupancySet(index([card({ ...base, coverage: undefined })]), REF, PIN), /across all these years/);
  assert.throws(() => assertOccupancySet([...index([card(base)]), { ...v1, segment_index: 1 }], REF, PIN), /same contract version/);
});

// ---- systematic tests ----

const CLASSES = {
  "EST throughout": { occurrence: "took_place", established_basis: ["officiant_named"], coverage: "throughout" },
  "EST somewhere_within": { occurrence: "took_place", established_basis: ["officiant_named"], coverage: "somewhere_within" },
  OCC: { occurrence: "took_place", established_basis: [], coverage: "throughout" },
  OTHER: { occurrence: "did_not_take_place", established_basis: [], coverage: undefined },
  SILENT: { occurrence: "not_stated", established_basis: [], coverage: undefined },
};
// a segment and a year for each relation
const RELATIONS = {
  START_YEAR: [{ ...known("1950"), start_basis: "first_seen_only", ...ends("1990", "last_seen_only") }, 1950],
  END_YEAR: [{ ...known("1950"), start_basis: "first_seen_only", ...ends("1990", "last_seen_only") }, 1990],
  START_WINDOW: [{ start_mode: "between", start_not_earlier_than: "1948", start_not_later_than: "1952", start_basis: "first_seen_only", ...ends("1990", "last_seen_only") }, 1950],
  END_WINDOW: [{ ...known("1950"), start_basis: "first_seen_only", end_mode: "between", end_not_earlier_than: "1988", end_not_later_than: "1992", end_basis: "last_seen_only", end_reason: "unknown" }, 1990],
  START_UNBOUNDED: [{ start_mode: "unknown", start_basis: "unknown", ...ends("1990", "last_seen_only"), uncertainty_note: "No start date is recorded anywhere." }, 1960],
  END_UNBOUNDED: [{ ...known("1950"), start_basis: "first_seen_only", end_mode: "unknown", end_basis: "unknown" }, 1970],
  CORE: [{ ...known("1950"), start_basis: "first_seen_only", ...ends("1990", "last_seen_only") }, 1970],
};
const TABLE = {
  START_YEAR: { "EST throughout": "in_use:boundary_year_attested", "EST somewhere_within": "uncertain:somewhere_within", OCC: "uncertain:occurrence_without_establishment", OTHER: "site:other_purposes_only", SILENT: "unknown:worship_not_stated" },
  END_YEAR: { "EST throughout": "in_use:boundary_year_attested", "EST somewhere_within": "uncertain:somewhere_within", OCC: "uncertain:occurrence_without_establishment", OTHER: "site:other_purposes_only", SILENT: "unknown:worship_not_stated" },
  START_WINDOW: { "EST throughout": "uncertain:within_start_window", "EST somewhere_within": "uncertain:somewhere_within", OCC: "uncertain:occurrence_without_establishment", OTHER: "none", SILENT: "unknown:worship_not_stated" },
  END_WINDOW: { "EST throughout": "uncertain:within_end_window", "EST somewhere_within": "uncertain:somewhere_within", OCC: "uncertain:occurrence_without_establishment", OTHER: "none", SILENT: "unknown:worship_not_stated" },
  CORE: { "EST throughout": "in_use:inside_interval", "EST somewhere_within": "uncertain:somewhere_within", OCC: "uncertain:occurrence_without_establishment", OTHER: "site:other_purposes_only", SILENT: "unknown:worship_not_stated" },
  START_UNBOUNDED: { "EST throughout": "uncertain:start_unknown", "EST somewhere_within": "uncertain:somewhere_within", OCC: "uncertain:occurrence_without_establishment", OTHER: "none", SILENT: "unknown:worship_not_stated" },
  END_UNBOUNDED: { "EST throughout": "uncertain:end_unknown", "EST somewhere_within": "uncertain:somewhere_within", OCC: "uncertain:occurrence_without_establishment", OTHER: "none", SILENT: "unknown:worship_not_stated" },
};

test("two-way table: every relation by every class", () => {
  for (const [relation, [dates, year]] of Object.entries(RELATIONS)) {
    for (const [cls, fields] of Object.entries(CLASSES)) {
      const [segment] = stored([card({ ...dates, ...fields })]);
      assert.equal(temporalRelation(segment, year), relation, `${relation} for ${cls}`);
      const firing = inSegmentFiring(segment, relation);
      const got = firing === null ? "none" : firing.site_other ? `site:${firing.rule_id}` : `${firing.status}:${firing.rule_id}`;
      assert.equal(got, TABLE[relation][cls], `${relation} × ${cls}`);
    }
  }
  // the claim classes, and every v1 segment is EST
  assert.equal(segmentClass({ contract_version: "occupancy_v1" }), "EST");
  assert.equal(segmentClass({ contract_version: "occupancy_v2", occurrence: "took_place", established_basis: [] }), "OCC");
  // the legacy uncertain frequency gives uncertain in every in-segment relation
  for (const [relation, [dates]] of Object.entries(RELATIONS)) {
    const [segment] = stored([{ ...card(dates), contract_version: "occupancy_v1", link_id: undefined, use_frequency: "uncertain" }]);
    assert.deepEqual(inSegmentFiring(segment, relation), { status: "uncertain", rule_id: "legacy_uncertain_frequency" });
  }
});

test("use levels: frequency to level, and the place takes the best link level", () => {
  const level = (use_frequency) => derivePresence(stored([card({ ...known("1950"), start_basis: "founding_stated", ...open("2024"), use_frequency })]), [1970])[0].use_level;
  assert.deepEqual(["regular", "monthly", "several_times_a_year", "annual", "occasional", "on_occasion_of_need", "not_stated", undefined].map(level),
    ["regular", "regular", "regular", "intermittent", "intermittent", "on_occasion_of_need", "not_stated", "not_stated"]);
  const two = stored([
    card({ link_id: L.a, ...known("1950"), start_basis: "founding_stated", ...open("2024"), use_frequency: "annual" }),
    card({ link_id: L.b, ...known("1960"), start_basis: "arrival_stated", ...open("2024"), use_frequency: "on_occasion_of_need" }),
  ]);
  assert.equal(derivePresence(two, [1970])[0].use_level, "intermittent");
});

test("roll-up order with the switch on (the default) and off", () => {
  const links = [{ link_id: "x", link_status: "uncertain", rule_id: "somewhere_within", occupancy_ids: [] }];
  const input = { year: 2000, links, siteNotInUse: "other_purposes_only", hasAnySegment: true, namedLinks: new Set() };
  assert.equal(rollUpPlaceYear(input).derived_status, "absent");
  assert.equal(rollUpPlaceYear(input).rule_id, "other_purposes_only");
  assert.equal(rollUpPlaceYear({ ...input, rules: ON }).derived_status, "absent");
  assert.equal(rollUpPlaceYear({ ...input, rules: OFF }).derived_status, "uncertain");
  // with no site evidence an uncertain link still gives uncertain, either way
  assert.equal(rollUpPlaceYear({ ...input, siteNotInUse: null }).derived_status, "uncertain");
  assert.equal(rollUpPlaceYear({ ...input, siteNotInUse: null, rules: OFF }).derived_status, "uncertain");
  assert.equal(rollUpPlaceYear({ ...input, hasAnySegment: false }), null);
  const unnamed = { ...input, links: [{ link_id: "x", link_status: "in_use", rule_id: "inside_interval", occupancy_ids: [] }] };
  assert.equal(rollUpPlaceYear(unnamed).communities_in_use, null);
  assert.equal(rollUpPlaceYear({ ...unnamed, namedLinks: new Set(["x"]) }).communities_in_use, 1);
  // a not-in-use link alone does not make the place not in use
  const left = deriveLinkYear({ link_id: L.a, linkSegments: stored([card({ ...known("1950"), start_basis: "first_seen_only", ...ends("1960", "departure_stated") })]), allSegments: [], year: 1970, bridges: [] });
  assert.equal(left.link_status, "not_in_use");
  assert.equal(rollUpPlaceYear({ ...input, links: [left], siteNotInUse: null }).derived_status, "unknown");
});

// a seeded generator of valid v1 period sets
function generator(seed) {
  let state = seed >>> 0;
  const next = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const choose = (list) => list[Math.floor(next() * list.length)];
  const int = (lo, hi) => lo + Math.floor(next() * (hi - lo + 1));
  return { choose, int };
}
function randomV1Set(g) {
  const count = g.int(1, 3);
  const out = [];
  let cursor = g.int(1880, 1950);
  for (let i = 0; i < count; i += 1) {
    const start = cursor;
    const length = g.int(0, 40);
    const startMode = g.choose(["known", "known", "between", "by", ...(i === 0 ? ["unknown"] : [])]);
    const startFields = startMode === "known" ? { start_mode: "known", start_date: String(start) }
      : startMode === "between" ? { start_mode: "between", start_not_earlier_than: String(start), start_not_later_than: String(start + g.int(0, 4)) }
      : startMode === "by" ? { start_mode: "by", start_not_later_than: String(start + g.int(0, 4)) }
      : { start_mode: "unknown" };
    const startBasis = startMode === "unknown" ? "unknown" : g.choose(["founding_stated", "reopening_stated", "first_seen_only", "building_dedication"]);
    const endYear = start + 5 + length;
    const last = i === count - 1;
    const endMode = g.choose(["known", "known", "between", "after", ...(last ? ["still_active", "unknown"] : [])]);
    const endFields = endMode === "known" ? { end_mode: "known", end_date: String(endYear) }
      : endMode === "between" ? { end_mode: "between", end_not_earlier_than: String(endYear), end_not_later_than: String(endYear + g.int(0, 4)) }
      : endMode === "after" ? { end_mode: "after", end_not_earlier_than: String(endYear) }
      : endMode === "still_active" ? { end_mode: "still_active", still_active_asof: String(Math.min(2024, endYear + g.int(0, 30))) }
      : { end_mode: "unknown" };
    const dated = endMode === "known" || endMode === "between" || endMode === "after";
    out.push({
      contract_version: "occupancy_v1",
      segment_index: i,
      ...startFields,
      start_basis: startBasis,
      ...endFields,
      end_basis: dated ? g.choose(["closure_stated", "last_seen_only"]) : "unknown",
      ...(dated ? { end_reason: "unknown" } : {}),
      use_frequency: g.choose([undefined, "regular", "annual", "occasional", "uncertain"]),
      location_relation: "same_as_task_point",
      confidence: "moderate", confidence_basis: "Read.", source_basis: "other", source_title: "Notes", source_account: "The notes give these dates.", privacy_flag: "clear",
      uncertainty_note: "Dates as the notes give them.",
    });
    cursor = endYear + g.int(1, 25);
  }
  return out.map((s) => { for (const k of Object.keys(s)) if (s[k] === undefined) delete s[k]; return s; });
}

test("differential: on v1 input, v4 differs from v3 only through four named rules", () => {
  const g = generator(20261202);
  const allowedV3 = new Set(["before_first_record", "after_last_record", "beyond_active_anchor"]);
  const years = [];
  for (let y = 1870; y <= 2030; y += 3) years.push(y);
  let sets = 0;
  let differences = 0;
  for (let n = 0; sets < 300 && n < 5000; n += 1) {
    const inputs = randomV1Set(g);
    try { assertOccupancySet(inputs, "2024-12-31", PIN); } catch { continue; }
    sets += 1;
    const segments = inputs.map((c) => ({ ...c, occupancy_id: `o${c.segment_index}`, ...resolveLocation(c, PIN) }));
    const v3 = new Map(derivePresenceV3(segments, years).map((r) => [r.target_year, r]));
    for (const row of derivePresence(segments, years)) {
      const old = v3.get(row.target_year);
      assert.ok(old !== undefined, "v4 derives a year v3 left out");
      if (old.derived_status === row.derived_status) continue;
      differences += 1;
      assert.ok(allowedV3.has(old.rule_id) || row.rule_id === "boundary_year_attested",
        `${JSON.stringify(inputs)} ${row.target_year}: v3 ${old.derived_status} (${old.rule_id}) against v4 ${row.derived_status} (${row.rule_id})`);
    }
  }
  assert.ok(sets >= 300, "the generator produced too few valid sets");
  assert.ok(differences > 0, "the differential never exercised a difference");
});

test("invariance: segment order, interleaved indices and community matching leave statuses unchanged", () => {
  const cards = [
    card({ link_id: L.a, ...known("1888"), start_basis: "founding_stated", ...ends("1975", "departure_stated") }),
    card({ link_id: L.b, ...known("1960"), start_basis: "arrival_stated", ...ends("1990", "last_seen_only") }),
    card({ link_id: L.a, ...known("1980"), start_basis: "first_seen_only", ...open("2024") }),
  ];
  const years = [1880, 1950, 1970, 1978, 1985, 1995, 2020, 2026];
  const segments = stored(cards);
  const statuses = (rows) => rows.map((r) => `${r.target_year}:${r.derived_status}:${r.rule_id}:${r.use_level}`);
  const reference = statuses(derivePresence(segments, years));
  assert.deepEqual(statuses(derivePresence([...segments].reverse(), years)), reference);
  // the same links with the b period numbered first
  const reindexed = stored([cards[1], cards[0], cards[2]]);
  assert.deepEqual(statuses(derivePresence(reindexed, years)), reference);
  // matching a community changes only the count
  const named = derivePresence(segments, years, { links: [{ link_id: L.a, community_id: "community:one" }, { link_id: L.b, community_label: "Fijian congregation" }] });
  assert.deepEqual(statuses(named), reference);
  assert.equal(occupancyInputsHash(segments), occupancyInputsHash([...segments].reverse()));
});

test("conflict check: uncertain against unknown is not a conflict", () => {
  assert.equal(presenceConflicts("uncertain", "unknown"), false);
  assert.equal(presenceConflicts("unknown", "uncertain"), false);
  assert.equal(presenceConflicts("not_assessed", "absent"), false);
  assert.equal(presenceConflicts("present", "unknown"), true);
  assert.equal(presenceConflicts("absent", "uncertain"), true);
});

test("golden v3 hashes: the guard reproduces the hashes v3 stored, a missing frequency included", () => {
  const golden = JSON.parse(fs.readFileSync(path.join(here, "occupancyHashV3.golden.json"), "utf8"));
  assert.ok(golden.vectors.length >= 4);
  for (const vector of golden.vectors) {
    assert.equal(occupancyInputsHashV3(vector.segments), vector.hash, vector.name);
    // the v4 hash differs, so a version-only change is detectable
    assert.notEqual(occupancyInputsHash(vector.segments), vector.hash, vector.name);
  }
  assert.equal(OCCUPANCY_DERIVATION_VERSION, "occupancy_derivation_v5");
});

test("every v4 rule has reviewer text", () => {
  for (const rule of ["boundary_year_attested", "somewhere_within", "occurrence_without_establishment", "worship_not_stated", "legacy_uncertain_frequency", "other_purposes_only", "before_stated_arrival", "after_stated_departure", "between_attestations", "bridged"]) {
    assert.ok(PRESENCE_RULE_TEXT[rule], rule);
  }
  assert.doesNotMatch(Object.values(PRESENCE_RULE_TEXT).join(" "), /does not establish a place of worship in use/);
});

test("a bridge needs no evidence of a break: another community's stated closure inside the gap refuses it", () => {
  const a1 = card({ card_kind: "attestation", ...known("1888"), start_basis: "first_seen_only", ...ends("1888", "last_seen_only"), source_reference: "archive:1888", coverage: undefined });
  const a2 = card({ card_kind: "attestation", ...known("2016"), start_basis: "first_seen_only", ...ends("2016", "last_seen_only"), source_reference: "https://example.org/directory", coverage: undefined });
  const b = card({ link_id: L.b, ...known("1900"), start_basis: "first_seen_only", ...ends("1950", "closure_stated", "closed") });
  assert.deepEqual(bridgeableGaps(stored([a1, a2])).map((g) => [g.from_year, g.to_year]), [[1889, 2015]]);
  assert.deepEqual(bridgeableGaps(stored([a1, a2, b])), []);
  assert.deepEqual(brief(derivePresence(stored([a1, a2, b]), [1955, 2000])), ["1955:absent", "2000:absent"]);
});

test("a still-active record attests the year that holds its as-of date, whatever the date's precision", () => {
  for (const asof of ["2024", "2024-06", "2024-12-30"]) {
    const rows = derivePresence(stored([card({ ...known("1950"), start_basis: "founding_stated", ...open(asof) })]), [2023, 2024, 2025]);
    assert.deepEqual(rows.map((r) => `${r.target_year}:${r.derived_status}:${r.rule_id}`), ["2023:present:inside_interval", "2024:present:inside_interval", "2025:unknown:beyond_active_anchor"], asof);
  }
});

test("a link's segments are read in date order, whatever their index", () => {
  const late = card({ ...known("1990"), start_basis: "first_seen_only", end_mode: "unknown", end_basis: "unknown" });
  const early = card({ ...known("1900"), start_basis: "first_seen_only", ...ends("1950", "closure_stated", "closed") });
  const outOfOrder = derivePresence(stored([late, early]), [1960, 1980]);
  const inOrder = derivePresence(stored([early, late]), [1960, 1980]);
  const linkStatus = (rows) => rows.map((r) => r.link_statuses.map((l) => `${l.link_status}/${l.rule_id}`).join(","));
  assert.deepEqual(linkStatus(outOfOrder), linkStatus(inOrder));
  assert.deepEqual(linkStatus(inOrder), ["not_in_use/after_stated_closure", "not_in_use/after_stated_closure"]);
});
