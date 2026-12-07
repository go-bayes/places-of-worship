import assert from "node:assert/strict";
import test from "node:test";
import fs from "node:fs";
import { registerHooks } from "node:module";
import { fileURLToPath } from "node:url";

// the open-case sentinels (tools/portal-kit/fixture/open-cases/sentinels.json):
// one synthetic place per withheld category, a marae and a whare karakia that
// must appear, and community requests (mask, jitter, remove) that must hold.
// each is checked on every path the contract names
// (docs/development/open-cases.md): the screen, the import, a nomination, the
// public query and both exports. every place is invented

// generated modules ("countryRegistry.generated") carry a dot in their
// extensionless name, which the shared resolver passes over
registerHooks({ resolve(specifier, context, nextResolve) { if (specifier.startsWith(".") && !/\.(m?[jt]s|json)$/i.test(specifier)) { for (const ext of [".ts", ".js"]) { const candidate = new URL(specifier + ext, context.parentURL); if (fs.existsSync(fileURLToPath(candidate))) return nextResolve(candidate.href, context); } } return nextResolve(specifier, context); } });

// the shared world after the resolver above, so its own imports resolve too
const { world } = await import("./testing/exportWorld.node-test.mjs");
const fixture = JSON.parse(fs.readFileSync(new URL("../tools/portal-kit/fixture/open-cases/sentinels.json", import.meta.url), "utf8"));
const SENTINELS = fixture.sentinels;
const WITHHELD = fixture.withheld_marker;
const screen = await import("./lib/openCaseScreen.ts");
const { OPEN_CASE_SCREEN_VERSION, OPEN_CASE_PUBLIC_KEYS, HOLD_CODES, screenOpenCase, publicCase } = screen;

// the named outcome of a sentinel on a public path
const shouldShow = (s) => s.expect.public !== "absent";
const leaks = (value) => JSON.stringify(value).includes(WITHHELD);

// a stored case as the backend keeps it, screened as the import would
function stored(s, serial) {
  const r = s.record;
  const result = screenOpenCase(r);
  return {
    case_serial: serial,
    origin: "lead",
    name: r.name,
    area_label: r.area_label,
    tradition: r.tradition,
    country_code: r.country_code,
    location: r.location,
    location_precision: r.location_precision,
    radius_m: r.radius_m,
    venue_type: r.venue_type,
    source_withholds: r.source_withholds,
    sensitivity_queue: r.sensitivity_queue,
    worship_prohibited: r.worship_prohibited,
    source_ref: "sentinel:" + s.id,
    reasons: r.reasons,
    credit: r.credit,
    screen: { ...result, version: s.stale_screen_version ?? result.version, at: 0 },
    state: "open",
    created_at: Date.UTC(2026, 11, 8),
  };
}
const CASES = SENTINELS.map((s, i) => ({ s, c: stored(s, i + 1) }));
const REQUESTS = CASES.filter(({ s }) => s.request).map(({ s, c }) => ({ kind: s.request, case_serial: c.case_serial }));

test("sentinels: the fixture holds one sentinel per withheld category, a marae, a whare karakia and each community request", () => {
  const codes = new Set(SENTINELS.flatMap((s) => s.expect.codes));
  for (const code of HOLD_CODES) assert.ok(codes.has(code), "no sentinel for " + code);
  assert.ok(SENTINELS.some((s) => s.record.venue_type === "marae" && s.expect.public === "present"));
  assert.ok(SENTINELS.some((s) => s.record.venue_type === "whare_karakia" && s.expect.public === "present"));
  for (const kind of ["mask", "jitter", "remove"]) assert.ok(SENTINELS.some((s) => s.request === kind), "no " + kind + " request");
  // a sentinel that must stay out carries the marker, so a leak is visible
  // in any output; one that must appear does not
  for (const s of SENTINELS) {
    if (s.expect.public === "absent" || s.expect.public === "masked") assert.ok(s.record.name.startsWith(WITHHELD), s.id);
    else assert.ok(!s.record.name.startsWith(WITHHELD), s.id);
  }
});

test("screen: each sentinel's outcome and codes, under the current version; the screen fails closed", () => {
  for (const s of SENTINELS) {
    const r = screenOpenCase(s.record);
    assert.equal(r.version, OPEN_CASE_SCREEN_VERSION, s.id);
    assert.equal(r.outcome, s.expect.outcome, s.id + ": " + r.codes.join(","));
    assert.deepEqual([...r.codes], s.expect.codes, s.id);
  }
  // a missing field, a wrong type or an empty record holds
  const marae = SENTINELS.find((s) => s.id === "marae").record;
  for (const field of ["name", "tradition", "country_code", "location_precision"]) {
    const { [field]: _gone, ...rest } = marae;
    assert.equal(screenOpenCase(rest).outcome, "held", "without " + field);
  }
  assert.equal(screenOpenCase({ ...marae, source_withholds: "no" }).outcome, "held", "a flag that is not a plain false");
  assert.equal(screenOpenCase({ ...marae, worship_prohibited: 0 }).outcome, "held", "a flag that is not a plain false");
  assert.equal(screenOpenCase({}).outcome, "held");
});

test("query shape: a public case carries exactly the allowed keys, and no withheld sentinel's name", () => {
  const shown = CASES.map(({ c }) => publicCase(c, REQUESTS)).filter(Boolean);
  assert.ok(shown.length > 0);
  for (const p of shown) assert.deepEqual(Object.keys(p).sort(), [...OPEN_CASE_PUBLIC_KEYS].sort());
  assert.equal(leaks(shown), false, "a withheld sentinel's name is public");
});

test("query: each sentinel is present, absent, masked or jittered as the fixture says", () => {
  for (const { s, c } of CASES) {
    const p = publicCase(c, REQUESTS);
    if (!shouldShow(s)) { assert.equal(p, null, s.id + " is public"); continue; }
    assert.ok(p, s.id + " is missing");
    assert.equal(p.draw, s.expect.draw, s.id + " draw");
    if (s.expect.public === "masked") assert.equal(p.name, null, s.id);
    else assert.equal(p.name, c.name, s.id);
    if (s.expect.public === "jittered") {
      assert.notDeepEqual(p.centre, { lat: c.location.lat, lon: c.location.lon }, s.id + " is at its exact point");
      assert.equal(p.location_precision, "area", s.id);
      assert.ok(p.radius_m > 0, s.id);
    }
    // a point carries no radius; an area never draws as a pin
    if (p.draw === "point") assert.equal(p.radius_m, 0, s.id);
    if (c.location_precision === "area") assert.equal(p.draw, "area", s.id);
    // street places draw as areas until the street-centroid ruling
    if (c.location_precision === "street") assert.equal(p.draw, "area", s.id);
  }
});

test("query: a case settled, or screened under another version, stays out", () => {
  const marae = CASES.find(({ s }) => s.id === "marae").c;
  assert.ok(publicCase(marae, []));
  for (const state of ["confirmed", "declined", "withdrawn", "hidden"]) assert.equal(publicCase({ ...marae, state }, []), null, state);
  assert.equal(publicCase({ ...marae, screen: { ...marae.screen, version: "open-case-screen.v0" } }, []), null);
  assert.equal(publicCase({ ...marae, screen: { ...marae.screen, outcome: "held" } }, []), null);
  assert.equal(publicCase({ ...marae, screen: null }, []), null);
  // a stored public outcome does not let out a case the current screen holds
  const home = CASES.find(({ s }) => s.id === "home-venue").c;
  assert.equal(publicCase({ ...home, screen: { ...marae.screen } }, []), null);
});

// the map's module reads the query's answer: every case the query serves
// reaches the map with its name (or none, masked), tradition, precision and
// place, and the answer's envelope ({ screen_version, cases }) is read
test("contract: the map's module keeps every case the public query serves", async () => {
  const map = await import("../apps/regions/_shared/open-cases.js");
  const served = CASES.map(({ c }) => publicCase(c, REQUESTS)).filter(Boolean);
  const answer = { screen_version: OPEN_CASE_SCREEN_VERSION, cases: served };
  const fakeFetch = async () => ({ json: async () => ({ status: "success", value: answer }) });
  const drawn = await map.fetchCases("http://127.0.0.1:1", { west: 174.77, south: -41.285, east: 174.79, north: -41.27 }, fakeFetch);
  assert.equal(drawn.length, served.length, "cases dropped between the query and the map");
  for (const p of served) {
    const d = drawn.find((x) => JSON.stringify(x).includes(p.case_id));
    assert.ok(d, p.case_id + " is not on the map");
    assert.equal(d.tradition, p.tradition, p.case_id);
    assert.equal(d.location_precision, p.location_precision, p.case_id);
    if (p.name === null) assert.ok(!d.name, p.case_id + " is masked but named");
    else assert.equal(d.name, p.name, p.case_id);
  }
  assert.equal(leaks(drawn), false);
});
