// holds the portal's presence-rule mirror (apps/regions/nz/js/occupancy-contract.js,
// derivePresence) equal to the server's (convex/lib/occupancies.ts, derivation
// v4) row for row on a fixture set of v1 and v2 cards that fires every rule,
// with and without bridges and with the proposed switch on; and the v2
// validation mirror equal to the server's refusals
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import { assertOccupancySet, bridgeableGaps, derivePresence, resolveLocation } from "./occupancies.ts";
import { PROPOSED_RULES } from "./definitionRules.ts";

const here = path.dirname(fileURLToPath(import.meta.url));
const mirrorPath = path.join(here, "..", "..", "apps", "regions", "nz", "js", "occupancy-contract.js");
globalThis.window = { crypto: globalThis.crypto };
new Function(fs.readFileSync(mirrorPath, "utf8"))();
// the mirror reads the switch and decision defaults from the rules mirror
new Function(fs.readFileSync(path.join(here, "..", "..", "apps", "regions", "nz", "js", "definition-rules.js"), "utf8"))();
const mirror = globalThis.window.PowOccupancy;


const FIXTURES = {
  "founding stated, closure stated (rules 1, 2, 4)": [
    { startMode: "known", startDate: "1995", startBasis: "founding_stated", endMode: "known", endDate: "2012", endBasis: "closure_stated", endReason: "closed" },
  ],
  "first seen, last seen (rules 3, 5)": [
    { startMode: "known", startDate: "1995", startBasis: "first_seen_only", endMode: "known", endDate: "2012", endBasis: "last_seen_only", endReason: "unknown" },
  ],
  "start window (rule 6)": [
    { startMode: "between", startNotEarlierThan: "1985", startNotLaterThan: "1992", startBasis: "first_seen_only", endMode: "still_active", stillActiveAsof: "2026-09-02" },
  ],
  "still active anchor (rule 8)": [
    { startMode: "known", startDate: "1950", startBasis: "founding_stated", endMode: "still_active", stillActiveAsof: "2000-06-01" },
  ],
  "end window (rule 7)": [
    { startMode: "known", startDate: "1950", startBasis: "founding_stated", endMode: "after", endNotEarlierThan: "1995", endBasis: "last_seen_only", endReason: "unknown" },
  ],
  "start unknown (rule 9)": [
    { startMode: "unknown", endMode: "known", endDate: "2005", endBasis: "closure_stated", endReason: "closed" },
  ],
  "end unknown (rule 10)": [
    { startMode: "known", startDate: "1990", startBasis: "founding_stated", endMode: "unknown" },
  ],
  "gap: demolished then rebuilt (absent, absent, present)": [
    { startMode: "known", startDate: "1905", startBasis: "founding_stated", endMode: "known", endDate: "2011", endBasis: "closure_stated", endReason: "demolished" },
    { startMode: "known", startDate: "2019", startBasis: "reopening_stated", endMode: "still_active", stillActiveAsof: "2026-09-02" },
  ],
  "gap: rebuilt, reopening dated only by dedication (uncertain, uncertain, present)": [
    { startMode: "known", startDate: "1905", startBasis: "founding_stated", endMode: "known", endDate: "2011", endBasis: "closure_stated", endReason: "demolished" },
    { startMode: "known", startDate: "2019", startBasis: "building_dedication", endMode: "still_active", stillActiveAsof: "2026-09-02" },
  ],
  "closed, never reopened (absent, absent, absent)": [
    { startMode: "known", startDate: "1905", startBasis: "founding_stated", endMode: "known", endDate: "2011", endBasis: "closure_stated", endReason: "closed" },
  ],
  "gap: not established (bounds, ruling r-e4)": [
    { startMode: "known", startDate: "1905", startBasis: "founding_stated", endMode: "between", endNotEarlierThan: "2011", endNotLaterThan: "2011", endBasis: "last_seen_only", endReason: "unknown" },
    { startMode: "by", startNotLaterThan: "2016", startBasis: "first_seen_only", endMode: "still_active", stillActiveAsof: "2026-09-02" },
  ],
  "intermittent use after desacralisation (rule 11, pr-f)": [
    { startMode: "between", startNotEarlierThan: "1887", startNotLaterThan: "1889", startBasis: "founding_stated", endMode: "known", endDate: "2014", endBasis: "closure_stated", endReason: "desacralised", useFrequency: "regular" },
    { startMode: "known", startDate: "2014", startBasis: "first_seen_only", endMode: "still_active", stillActiveAsof: "2024-05", useFrequency: "annual" },
  ],
  "uncertain frequency of use (rule 11, r-f1')": [
    { startMode: "known", startDate: "2014", startBasis: "first_seen_only", endMode: "still_active", stillActiveAsof: "2024-05", useFrequency: "uncertain" },
  ],
  "around a year (between)": [
    { startMode: "known", startDate: "1999", startAround: true, startBasis: "founding_stated", endMode: "still_active", stillActiveAsof: "2026-09-02" },
  ],
};


const A = "link:aaaaaaaaaaaaaaaa";
const B = "link:bbbbbbbbbbbbbbbb";
const PIN = { latitude: -43.531, longitude: 172.637 };
const PROVENANCE = { confidence: "moderate", confidenceBasis: "Read directly.", sourceBasis: "named_public_source", sourceTitle: "Parish history", sourceReference: "https://example.org/history", sourceAccount: "The history dates the worship here.", privacyFlag: "clear" };
const v2 = (over) => ({ contractVersion: "occupancy_v2", linkId: A, cardKind: "period", occurrence: "took_place", establishedBasis: ["named_as_functioning"], coverage: "throughout", ...PROVENANCE, ...over });
const LINKS = [
  { link_id: A, community_label: "Parish" },
  { link_id: B, community_label: "Second congregation", grouping_basis: "same_body", organising_body_label: "The parish" },
];
const V2_FIXTURES = {
  "an uncertain community beside other use only (the line 33 order)": [
    v2({ establishedBasis: [], startMode: "known", startDate: "2010", startBasis: "first_seen_only", endMode: "known", endDate: "2020", endBasis: "last_seen_only", endReason: "unknown" }),
    v2({ linkId: B, occurrence: "did_not_take_place", establishedBasis: [], coverage: undefined, startMode: "known", startDate: "2015", startBasis: "first_seen_only", endMode: "known", endDate: "2022", endBasis: "last_seen_only", endReason: "unknown", sourceTitle: "Council register", sourceReference: "https://example.org/register" }),
  ],
  "two communities, a departure and a last sighting": [
    v2({ startMode: "known", startDate: "1888", startBasis: "founding_stated", endMode: "known", endDate: "1975", endBasis: "departure_stated", endReason: "unknown", useFrequency: "regular" }),
    v2({ linkId: B, startMode: "known", startDate: "1960", startBasis: "first_seen_only", endMode: "known", endDate: "1990", endBasis: "last_seen_only", endReason: "unknown", useFrequency: "monthly" }),
  ],
  "latimer, a closure, a reopening and an arrival": [
    v2({ startMode: "known", startDate: "1865", startBasis: "founding_stated", endMode: "known", endDate: "2011-02", endBasis: "closure_stated", endReason: "closed" }),
    v2({ startMode: "known", startDate: "2013-08", startBasis: "reopening_stated", endMode: "known", endDate: "2018", endBasis: "departure_stated", endReason: "unknown" }),
    v2({ linkId: B, startMode: "known", startDate: "2013-08", startBasis: "arrival_stated", endMode: "still_active", stillActiveAsof: "2024" }),
  ],
  "worship somewhere within a decade": [
    v2({ coverage: "somewhere_within", startMode: "known", startDate: "1920", startBasis: "first_seen_only", endMode: "known", endDate: "1929", endBasis: "last_seen_only", endReason: "unknown", useFrequency: "annual" }),
  ],
  "one dated rite, not shown established": [
    v2({ cardKind: "attestation", establishedBasis: [], startMode: "known", startDate: "1888-05-01", startBasis: "first_seen_only" }),
  ],
  "worship, then other purposes only": [
    v2({ startMode: "known", startDate: "1900", startBasis: "founding_stated", endMode: "known", endDate: "1990", endBasis: "closure_stated", endReason: "use_changed" }),
    v2({ occurrence: "did_not_take_place", startMode: "known", startDate: "1990", startBasis: "first_seen_only", endMode: "still_active", stillActiveAsof: "2024" }),
  ],
  "two records from different sources": [
    v2({ cardKind: "attestation", startMode: "known", startDate: "1888", startBasis: "founding_stated", sourceTitle: "Founding record", sourceReference: "archive:founding-1888" }),
    v2({ cardKind: "attestation", startMode: "known", startDate: "2016", startBasis: "first_seen_only", sourceTitle: "Directory", sourceReference: "https://example.org/directory" }),
  ],
  "one record cited with and without a trailing slash": [
    v2({ cardKind: "attestation", startMode: "known", startDate: "2009", startBasis: "first_seen_only", sourceTitle: "Register", sourceReference: "https://example.org/register" }),
    v2({ cardKind: "attestation", startMode: "known", startDate: "2019", startBasis: "first_seen_only", sourceTitle: "Register", sourceReference: "https://example.org/register/" }),
  ],
  "a silent card and a reopening after a last sighting": [
    v2({ startMode: "known", startDate: "1900", startBasis: "first_seen_only", endMode: "known", endDate: "1950", endBasis: "last_seen_only", endReason: "unknown", useFrequency: "on_occasion_of_need" }),
    v2({ occurrence: "not_stated", startMode: "known", startDate: "1955", startBasis: "first_seen_only", endMode: "known", endDate: "1958", endBasis: "last_seen_only", endReason: "unknown" }),
    v2({ startMode: "known", startDate: "1965", startBasis: "reopening_stated", endMode: "still_active", stillActiveAsof: "2024" }),
  ],
  "worship shown, not established, with an unknown end": [
    v2({ establishedBasis: [], startMode: "known", startDate: "1950", startBasis: "first_seen_only", endMode: "unknown" }),
  ],
  "another community's stated closure inside a gap: no bridge": [
    v2({ cardKind: "attestation", startMode: "known", startDate: "1888", startBasis: "first_seen_only", sourceTitle: "Founding record", sourceReference: "archive:1888" }),
    v2({ cardKind: "attestation", startMode: "known", startDate: "2016", startBasis: "first_seen_only", sourceTitle: "Directory", sourceReference: "https://example.org/directory" }),
    v2({ linkId: B, startMode: "known", startDate: "1900", startBasis: "first_seen_only", endMode: "known", endDate: "1950", endBasis: "closure_stated", endReason: "closed" }),
  ],
  "still active as of a month: that year is in use": [
    v2({ startMode: "known", startDate: "1950", startBasis: "founding_stated", endMode: "still_active", stillActiveAsof: "2016-06" }),
  ],
  "two communities' gaps overlap": [
    v2({ cardKind: "attestation", startMode: "known", startDate: "2004", startBasis: "first_seen_only", sourceTitle: "Register", sourceReference: "archive:2004" }),
    v2({ linkId: B, cardKind: "attestation", startMode: "known", startDate: "2008", startBasis: "first_seen_only", sourceTitle: "Booking sheet", sourceReference: "archive:2008" }),
    v2({ cardKind: "attestation", startMode: "known", startDate: "2014", startBasis: "first_seen_only", sourceTitle: "Directory", sourceReference: "https://example.org/2014" }),
    v2({ linkId: B, cardKind: "attestation", startMode: "known", startDate: "2014", startBasis: "first_seen_only", sourceTitle: "Grant record", sourceReference: "archive:grant-2014" }),
  ],
  "one community's cards out of date order": [
    v2({ startMode: "known", startDate: "1990", startBasis: "first_seen_only", endMode: "unknown" }),
    v2({ startMode: "known", startDate: "1900", startBasis: "first_seen_only", endMode: "known", endDate: "1950", endBasis: "closure_stated", endReason: "closed" }),
  ],
};
const ALL_YEARS = [1864, 1880, 1888, 1900, 1920, 1925, 1929, 1950, 1952, 1957, 1960, 1962, 1965, 1970, 1980, 1989, 1990, 1995, 1999, 2009, 2012, 2014, 2016, 2018, 2020, 2023, 2026];

// the stored segments the server derives from, built from the mirror's own
// payload exactly as submitOccupancies stores them
function storedFromCards(cards) {
  return cards.map((card, i) => {
    const p = mirror.payload({ ...card, segmentIndex: i });
    return { ...p, segment_index: i, occupancy_id: `s${i}`, ...resolveLocation(p, PIN) };
  });
}

// rows compared in full; firings name the segment by position on both
// sides, and the mirror's extra use_frequency (preview wording) is dropped
function comparable(rows, side) {
  return JSON.stringify(rows.map((r) => ({
    ...r,
    segment_rules: r.segment_rules.map((f) => {
      const { occupancy_id, segment_index, use_frequency, ...rest } = f;
      return { i: side === "server" ? Number(occupancy_id.slice(1)) : segment_index, ...rest };
    }),
  })));
}

const ON = { ...PROPOSED_RULES, link_rollup_not_in_use_before_uncertain: true };
const OFF = { ...PROPOSED_RULES, link_rollup_not_in_use_before_uncertain: false };

for (const [name, cards] of [...Object.entries(FIXTURES), ...Object.entries(V2_FIXTURES)]) {
  test(`mirror equals server row for row: ${name}`, () => {
    const segments = storedFromCards(cards);
    const gaps = bridgeableGaps(segments).map((g) => ({ ...g, status: "active" }));
    assert.deepEqual(mirror.bridgeableGaps(cards), bridgeableGaps(segments));
    for (const options of [{ links: LINKS }, { links: LINKS, bridges: gaps }, { links: [], rules: ON }, { links: LINKS, rules: OFF }]) {
      const fromServer = derivePresence(segments, ALL_YEARS, options);
      const fromMirror = mirror.derivePresence(cards, ALL_YEARS, options);
      assert.equal(comparable(fromMirror, "mirror"), comparable(fromServer, "server"));
    }
  });
}

test("the roll-up order: browser and server give not in use with the switch on (the default) and uncertain with it off", () => {
  const cards = V2_FIXTURES["an uncertain community beside other use only (the line 33 order)"];
  const segments = storedFromCards(cards);
  const status = (rows) => rows.map((r) => `${r.target_year}:${r.derived_status}:${r.rule_id}`);
  // the browser's own default, with no rules passed, is the ruled order
  assert.deepEqual(status(mirror.derivePresence(cards, [2018], { links: LINKS })), ["2018:absent:other_purposes_only"]);
  assert.deepEqual(status(derivePresence(segments, [2018], { links: LINKS })), ["2018:absent:other_purposes_only"]);
  assert.deepEqual(status(mirror.derivePresence(cards, [2018], { links: LINKS, rules: OFF })), ["2018:uncertain:occurrence_without_establishment"]);
  assert.deepEqual(status(derivePresence(segments, [2018], { links: LINKS, rules: OFF })), ["2018:uncertain:occurrence_without_establishment"]);
});

test("overlapping gaps: both are offered, and a bridge on the later-sorting link sets the year's gap on both sides", () => {
  const cards = V2_FIXTURES["two communities' gaps overlap"];
  const segments = storedFromCards(cards);
  const gaps = bridgeableGaps(segments);
  const onB = gaps.filter((g) => g.link_id === B).map((g) => ({ ...g, status: "active" }));
  const fromServer = derivePresence(segments, [2012], { links: LINKS, bridges: onB });
  const fromMirror = mirror.derivePresence(cards, [2012], { links: LINKS, bridges: onB });
  assert.equal(comparable(fromMirror, "mirror"), comparable(fromServer, "server"));
  assert.equal(fromServer[0].rule_id, "bridged");
  assert.deepEqual(fromServer[0].bridgeable, { link_id: B, from_year: 2009, to_year: 2013, gap_years: 5 });
  assert.equal(fromServer[0].gap_years, 5);
  assert.deepEqual(fromServer[0].bridgeable_gaps.map((g) => [g.link_id, g.gap_years]), [[A, 9], [B, 5]]);
});

test("a gap before the year 1000 meets the other use inside it, on both sides", () => {
  const cards = [
    v2({ cardKind: "attestation", startMode: "known", startDate: "0920", startBasis: "first_seen_only", sourceTitle: "Annals", sourceReference: "archive:0920" }),
    v2({ cardKind: "attestation", startMode: "known", startDate: "0930", startBasis: "first_seen_only", sourceTitle: "Charter", sourceReference: "archive:0930" }),
    v2({ occurrence: "did_not_take_place", startMode: "known", startDate: "0925", startBasis: "first_seen_only", endMode: "known", endDate: "0925", endBasis: "last_seen_only", endReason: "unknown", sourceTitle: "Survey", sourceReference: "archive:0925" }),
  ];
  const segments = storedFromCards(cards);
  // without the other use, the gap 921 to 929 is offered
  assert.deepEqual(bridgeableGaps(segments.slice(0, 2)).map((g) => [g.from_year, g.to_year]), [[921, 929]]);
  assert.deepEqual(mirror.bridgeableGaps(cards.slice(0, 2)), bridgeableGaps(segments.slice(0, 2)));
  // with it, no bridge crosses the documented other use
  assert.deepEqual(bridgeableGaps(segments), []);
  assert.deepEqual(mirror.bridgeableGaps(cards), []);
  const years = [920, 925, 930];
  assert.equal(comparable(mirror.derivePresence(cards, years, { links: LINKS }), "mirror"), comparable(derivePresence(segments, years, { links: LINKS }), "server"));
  const rows = derivePresence(segments, years, { links: LINKS });
  assert.deepEqual(rows.map((row) => row.segment_rules.length > 0), [true, true, true]);
});

test("every presence rule fires at least once across the fixtures", () => {
  const fired = new Set();
  for (const cards of [...Object.values(FIXTURES), ...Object.values(V2_FIXTURES)]) {
    const bridges = mirror.bridgeableGaps(cards).map((g) => ({ ...g, status: "active" }));
    for (const options of [{}, { bridges }]) {
      for (const row of mirror.derivePresence(cards, ALL_YEARS, options)) {
        fired.add(row.rule_id);
        for (const f of row.segment_rules) fired.add(f.rule_id);
      }
    }
  }
  for (const rule of Object.keys(mirror.PRESENCE_RULE_WORDS)) assert.ok(fired.has(rule), `rule ${rule} never fired`);
});

// the v2 validation mirror refuses what the server refuses
const V2_SETS = {
  "accepted: two communities at one point": [V2_FIXTURES["latimer, a closure, a reopening and an arrival"], LINKS],
  "refused: closure while another community continues": [[
    v2({ startMode: "known", startDate: "1888", startBasis: "founding_stated", endMode: "known", endDate: "1975", endBasis: "closure_stated", endReason: "closed" }),
    v2({ linkId: B, startMode: "known", startDate: "1960", startBasis: "first_seen_only", endMode: "known", endDate: "1990", endBasis: "last_seen_only", endReason: "unknown" }),
  ], LINKS],
  "refused: one community's periods overlap": [[
    v2({ startMode: "known", startDate: "1900", startBasis: "first_seen_only", endMode: "known", endDate: "1990", endBasis: "last_seen_only", endReason: "unknown" }),
    v2({ startMode: "known", startDate: "1950", startBasis: "first_seen_only", endMode: "known", endDate: "1960", endBasis: "last_seen_only", endReason: "unknown" }),
  ], []],
  "refused: far apart without a grouping note": [[
    v2({ startMode: "known", startDate: "1950", startBasis: "first_seen_only", endMode: "still_active", stillActiveAsof: "2024" }),
    v2({ linkId: B, startMode: "known", startDate: "1960", startBasis: "arrival_stated", endMode: "still_active", stillActiveAsof: "2024", sameAsPin: false, location: { contract_version: "location_assertion_v1", mode: "building_identified", basis: "map_placement", latitude: PIN.latitude + 0.0036, longitude: PIN.longitude, confidence: "high", contributor_confirmed: true } }),
  ], LINKS],
  "refused: a second community with no grouping basis": [V2_FIXTURES["two communities, a departure and a last sighting"], [{ link_id: B, community_label: "Second" }]],
  "refused: no coverage on a multi-year period": [[v2({ coverage: "", startMode: "known", startDate: "1950", startBasis: "first_seen_only", endMode: "still_active", stillActiveAsof: "2024" })], []],
  "refused: an osm record alone above low": [[v2({ sourceKind: "osm_record", startMode: "known", startDate: "1950", startBasis: "first_seen_only", endMode: "still_active", stillActiveAsof: "2024" })], []],
  "refused: high without a second source": [[v2({ confidence: "high", startMode: "known", startDate: "1950", startBasis: "first_seen_only", endMode: "still_active", stillActiveAsof: "2024" })], []],
  "refused: an osm record whose second source repeats the first": [[v2({ sourceKind: "osm_record", confidence: "high", sourceReference: "https://www.openstreetmap.org/node/1", secondSourceReference: "openstreetmap.org/node/1/", startMode: "known", startDate: "1950", startBasis: "first_seen_only", endMode: "still_active", stillActiveAsof: "2024" })], []],
  "refused: a named public source with no reference": [[v2({ confidence: "low", sourceReference: "", startMode: "known", startDate: "1950", startBasis: "first_seen_only", endMode: "still_active", stillActiveAsof: "2024" })], []],
  "refused: separately without why it counts": [V2_FIXTURES["worship somewhere within a decade"], [{ link_id: A, participation_mode: "separately" }]],
  "accepted: one dated rite": [V2_FIXTURES["one dated rite, not shown established"], []],
  "accepted: other purposes after worship": [V2_FIXTURES["worship, then other purposes only"], []],
};

for (const [name, [cards, links]] of Object.entries(V2_SETS)) {
  test(`v2 validation mirror: ${name}`, () => {
    const payloads = cards.map((card, i) => mirror.payload({ ...card, segmentIndex: i }));
    let server = "";
    try { assertOccupancySet(payloads, "2024-06", PIN, 1600, links.map((l) => mirror.linkPayload(l))); } catch (error) { server = error.message; }
    const fromMirror = mirror.validateSet(cards, "2024-06", PIN, links);
    if (server === "") assert.equal(fromMirror, "", fromMirror);
    else assert.ok(fromMirror.toLowerCase().includes(server.toLowerCase().replace(/\.$/, "")), `server: ${server}; mirror: ${fromMirror}`);
    assert.equal(name.startsWith("accepted"), server === "", server);
  });
}

test("segmentClass and temporalRelation read raw cards", () => {
  assert.equal(mirror.segmentClass({ contractVersion: "occupancy_v2", occurrence: "took_place" }), "OCC");
  assert.equal(mirror.segmentClass({ startMode: "known", startDate: "1950" }), "EST");
  assert.equal(mirror.temporalRelation({ startMode: "known", startDate: "1950", endMode: "still_active", stillActiveAsof: "2024" }, 1950), "START_YEAR");
});

test("one record cited twice, the second time with a trailing slash, leaves no bridgeable gap on either side", () => {
  const cards = V2_FIXTURES["one record cited with and without a trailing slash"];
  const year = mirror.derivePresence(cards, [2013])[0];
  assert.equal(year.bridgeable, undefined);
  assert.deepEqual(year.bridgeable_gaps ?? [], []);
});

test("mintLinkId makes link ids the server accepts", () => {
  const ids = new Set(Array.from({ length: 50 }, () => mirror.mintLinkId()));
  assert.equal(ids.size, 50);
  for (const id of ids) assert.match(id, mirror.LINK_ID_PATTERN);
});

test("a v2 card round-trips through payload and segmentFromRow", () => {
  const card = V2_FIXTURES["two records from different sources"][0];
  const p = mirror.payload(card);
  assert.equal(p.contract_version, "occupancy_v2");
  assert.equal(p.end_date, "1888");
  assert.equal(p.coverage, undefined);
  const back = mirror.segmentFromRow({ ...p, latitude: PIN.latitude, longitude: PIN.longitude });
  assert.deepEqual([back.contractVersion, back.linkId, back.cardKind, back.occurrence, back.establishedBasis], ["occupancy_v2", A, "attestation", "took_place", ["named_as_functioning"]]);
  assert.deepEqual(mirror.payload({ ...back, ...mirror.provenanceFromRow(p) }), { ...p });
});

// the worked cases of the pr-e brief, section 4, asserted year by year
// under derivation v4
const NZ = [2013, 2018, 2023];
const statuses = (cards) => mirror.derivePresence(cards, NZ).map((r) => `${r.target_year}:${r.derived_status}:${r.rule_id}`);

test("worked case: demolished 2011, reopening stated 2019", () => {
  assert.deepEqual(statuses(FIXTURES["gap: demolished then rebuilt (absent, absent, present)"]), [
    "2013:absent:after_stated_closure",
    "2018:absent:after_stated_closure",
    "2023:present:inside_interval",
  ]);
  // both records govern the gap year
  assert.deepEqual(mirror.derivePresence(FIXTURES["gap: demolished then rebuilt (absent, absent, present)"], [2015])[0].segment_rules.map((f) => f.segment_index), [0, 1]);
});

test("worked case: a closure governs the years before the next record of worship", () => {
  // derivation v4: the stated closure stands until later worship is
  // recorded; the dedication in 2019 is that record (v3 read the gap as uncertain)
  assert.deepEqual(statuses(FIXTURES["gap: rebuilt, reopening dated only by dedication (uncertain, uncertain, present)"]), [
    "2013:absent:after_stated_closure",
    "2018:absent:after_stated_closure",
    "2023:present:inside_interval",
  ]);
});

test("worked case: closed 2011, never reopened", () => {
  assert.deepEqual(statuses(FIXTURES["closed, never reopened (absent, absent, absent)"]), [
    "2013:absent:after_stated_closure",
    "2018:absent:after_stated_closure",
    "2023:absent:after_stated_closure",
  ]);
});

test("worked case: gap not established (bounds) derives uncertain, present, present", () => {
  assert.deepEqual(statuses(FIXTURES["gap: not established (bounds, ruling r-e4)"]), [
    "2013:uncertain:within_start_window",
    "2018:present:inside_interval",
    "2023:present:inside_interval",
  ]);
});

test("worked case: still in use as of the evidence date, not today", () => {
  const cards = [{ startMode: "known", startDate: "1905", startBasis: "founding_stated", endMode: "still_active", stillActiveAsof: "2016-05" }];
  assert.deepEqual(statuses(cards), [
    "2013:present:inside_interval",
    "2018:unknown:beyond_active_anchor",
    "2023:unknown:beyond_active_anchor",
  ]);
});

test("describePresence names years, rules, and conflicts", () => {
  const derived = mirror.derivePresence(FIXTURES["gap: demolished then rebuilt (absent, absent, present)"], [2013, 2018, 2023]);
  const out = mirror.describePresence(derived, [2013, 2018, 2023], { 2013: "present", 2018: "not_assessed" });
  assert.match(out.sentence, /^From your periods: 2013 not in use \(after the stated closure\); 2018 not in use \(after the stated closure\); 2023 in use \(inside the period\)\.$/);
  assert.deepEqual(out.conflicts, ["2013: your status, in use, differs from the periods (not in use)"]);
  const none = mirror.describePresence([], [2013], {});
  assert.equal(none.sentence, "From your periods: 2013 not assessed.");
  // unknown names its rule once, and uncertain against unknown is no conflict
  const anchor = mirror.derivePresence([{ startMode: "known", startDate: "1905", startBasis: "founding_stated", endMode: "still_active", stillActiveAsof: "2016-05" }], [2018]);
  const unknown = mirror.describePresence(anchor, [2018], { 2018: "uncertain" });
  assert.match(unknown.sentence, /2018 unknown \([a-z]/);
  assert.doesNotMatch(unknown.sentence, /\) \(/, "one bracket per year");
  assert.deepEqual(unknown.conflicts, []);
});

test("gapBounds puts the doubt into bounds, never a date", () => {
  const both = mirror.gapBounds({ earliest: "2011", latest: "2012" }, { by: "2016" });
  assert.equal(both.first.endMode, "between");
  assert.equal(both.first.endBasis, "last_seen_only");
  assert.equal(both.first.endReason, "unknown");
  assert.equal(both.second.startMode, "by");
  assert.equal(both.second.startBasis, "first_seen_only");
  const latestOnly = mirror.gapBounds({ latest: "2012" }, { by: "2016" });
  assert.match(latestOnly.problem, /both the earliest and latest/);
  const none = mirror.gapBounds({}, {});
  assert.equal(none.first.endMode, "unknown");
  assert.equal(none.second.startMode, "unknown");
  assert.equal(none.second.startBasis, "");
  const dated = mirror.gapBounds({ date: "2011-02" }, { date: "2016" });
  assert.equal(dated.first.endMode, "known");
  assert.equal(dated.second.startMode, "known");
  const onlyEarliest = mirror.gapBounds({ earliest: "2011" }, {});
  assert.equal(onlyEarliest.first.endMode, "after");
});

test("worked case (pr-f, kohekohe fictional continuation, r-f1'): desacralised 2014 with an annual service after derives present regular, present intermittent, present intermittent", () => {
  const rows = mirror.derivePresence(FIXTURES["intermittent use after desacralisation (rule 11, pr-f)"], NZ);
  assert.deepEqual(rows.map((r) => `${r.target_year}:${r.derived_status}:${r.rule_id}:${r.use_level}`), [
    "2013:present:inside_interval:regular",
    "2018:present:inside_interval:intermittent",
    "2023:present:inside_interval:intermittent",
  ]);
  const { sentence } = mirror.describePresence(rows, NZ, {});
  assert.ok(sentence.includes("2018 in use, intermittent (inside the period, annual use)"), sentence);
  assert.deepEqual(statuses(FIXTURES["uncertain frequency of use (rule 11, r-f1')"]), [
    "2013:unknown:before_first_record",
    "2018:uncertain:legacy_uncertain_frequency",
    "2023:uncertain:legacy_uncertain_frequency",
  ]);
});
