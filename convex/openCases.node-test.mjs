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

// open-case import is enabled on the preview and the kit only; here, for the import tests
process.env.OPEN_CASE_IMPORT_ENABLED = "1";
delete process.env.OPEN_CASE_UNKNOWN_VENUE;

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
  // venue_unknown holds only under the hold policy (the shared screen table covers it); by default such a sentinel is public at area precision only
  for (const code of HOLD_CODES.filter((c) => c !== "venue_unknown")) assert.ok(codes.has(code), "no sentinel for " + code);
  assert.ok(SENTINELS.some((s) => s.id === "venue-unknown" && s.expect.public === "jittered"), "no unknown-venue sentinel");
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
      // a venue nobody classified, under the default policy: 5 km or more, never a pin
      if (!s.request) { assert.ok(p.radius_m >= 5000, s.id + " is finer than 5 km"); assert.ok(p.reasons.includes("venue_unknown"), s.id); }
    }
    // a point carries no radius; an area never draws as a pin
    if (p.draw === "point") assert.equal(p.radius_m, 0, s.id);
    if (c.location_precision === "area") assert.equal(p.draw, "area", s.id);
    // street places draw as hollow pins at their street's centroid
    if (c.location_precision === "street") assert.equal(p.draw, "hollow_pin", s.id);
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

// ---- the paths, through the backend's own functions --------------------------
const openCases = await import("./openCases.ts");
const { openCaseExportRows } = screen;
const BOUNDS = fixture.bounds;

async function openCaseWorld() {
  const w = world();
  for (const table of ["open_cases", "open_case_reports", "open_case_requests", "place_changes"]) w.rows[table] ??= [];
  w.service = await w.addUser("sentinel-service", ["service"]);
  w.reviewer = await w.addUser("sentinel-reviewer", ["reviewer"]);
  return w;
}
// a signed-in identity the project never invited: no account row
const stranger = (n) => ({ auth_subject: "sentinel-stranger-" + n });
const query = async (w) => (await openCases.inBounds._handler(w.anonymous(), BOUNDS)).cases;
const byName = (cases, name) => cases.find((c) => c.name === name);
const PLACED_BY = { exact: "source", area: "area_point", street: "street_centroid" };
const importRow = (s) => ({
  source_ref: "sentinel/" + s.id,
  name: s.record.name,
  ...(s.record.area_label ? { area_label: s.record.area_label } : {}),
  tradition: s.record.tradition,
  country_code: s.record.country_code,
  location: s.record.location,
  location_precision: s.record.location_precision,
  radius_m: s.record.radius_m,
  placement: { method: PLACED_BY[s.record.location_precision] ?? "area_point", by: "sentinel import", at: "2026-12-08", source: "synthetic sentinel source" },
  venue_type: s.record.venue_type,
  source_withholds: s.record.source_withholds,
  sensitivity_queue: s.record.sensitivity_queue,
  worship_prohibited: s.record.worship_prohibited,
  reasons: s.record.reasons,
  credit: { kind: "source", key: s.record.credit.key },
  status: s.record.status ?? "unverified",
  rating: "probably",
});
// the handler is called past the argument validator, so a value the
// validator would refuse (an unknown precision) reaches the screen, which
// must hold it as well
async function importSentinels(w, batch = "sentinel-batch-1") {
  const out = await openCases.importLeads._handler(w.as(w.service), { source_id: batch, cases: SENTINELS.map(importRow) });
  // a stored case screened under an older version
  const stale = SENTINELS.find((s) => s.stale_screen_version);
  const row = w.rows.open_cases.find((c) => c.source_ref === "sentinel/" + stale.id);
  row.screen = { ...row.screen, version: stale.stale_screen_version };
  return { out };
}
test("import: each sentinel is screened as the fixture says; the withheld are stored held and never served", async () => {
  const w = await openCaseWorld();
  const { out } = await importSentinels(w);
  for (const r of out.results) {
    const s = SENTINELS.find((x) => "sentinel/" + x.id === r.source_ref);
    assert.equal(r.outcome, s.expect.outcome, s.id);
    assert.deepEqual(r.codes, s.expect.codes, s.id);
  }
  for (const c of w.rows.open_cases) if (c.screen.outcome === "held") assert.equal(c.state, "held", c.name);
  const cases = await query(w);
  // the community sentinels are public until a reviewer applies their requests
  const requested = new Set(SENTINELS.filter((s) => s.request).map((s) => s.record.name));
  assert.equal(leaks(cases.filter((c) => !requested.has(c.name))), false);
  for (const s of SENTINELS.filter((x) => x.expect.public === "absent" && !x.request)) assert.equal(byName(cases, s.record.name), undefined, s.id + " is public");
  assert.ok(byName(cases, "Sentinel Marae"), "the marae is missing");
  assert.ok(byName(cases, "Te Whare Karakia o Sentinel"), "the whare karakia is missing");
  for (const c of cases) assert.deepEqual(Object.keys(c).sort(), [...OPEN_CASE_PUBLIC_KEYS].sort());
});

test("community requests: a reviewer applies mask, jitter and remove, and each holds on the query, a later import and the full export", async () => {
  const w = await openCaseWorld();
  await importSentinels(w);
  // queued requests change nothing until a reviewer applies them
  for (const s of SENTINELS.filter((x) => x.request)) {
    const c = w.rows.open_cases.find((x) => x.source_ref === "sentinel/" + s.id);
    await openCases.requestChange._handler(w.anonymous(), { caseId: "oc-" + c.case_serial, kind: s.request });
  }
  assert.ok(byName(await query(w), SENTINELS.find((s) => s.id === "community-removed").record.name), "a queued removal acted before review");
  for (const r of w.rows.open_case_requests) await openCases.applyRequest._handler(w.as(w.reviewer), { requestId: r._id, apply: true });
  const cases = await query(w);
  assert.equal(leaks(cases), false, "a removed or masked sentinel's name is public");
  for (const s of SENTINELS.filter((x) => x.request)) {
    const c = w.rows.open_cases.find((x) => x.source_ref === "sentinel/" + s.id);
    const p = cases.find((x) => x.case_id === "oc-" + c.case_serial);
    if (s.request === "remove") assert.equal(p, undefined, s.id);
    if (s.request === "mask") { assert.ok(p, s.id); assert.equal(p.name, null, s.id); }
    if (s.request === "jitter") {
      assert.ok(p, s.id);
      assert.notDeepEqual(p.centre, c.location, s.id);
      assert.equal(p.draw, "area", s.id);
    }
  }
  // the removed source comes back in a later import: held
  const removed = SENTINELS.find((s) => s.id === "community-removed");
  const again = await openCases.importLeads._handler(w.as(w.service), { source_id: "sentinel-batch-3", cases: [importRow(removed)] });
  assert.equal(again.results[0].outcome, "held");
  assert.equal(leaks(await query(w)), false);
  // the exports: analysis carries no open case; full carries the marae, marked, and no withheld or removed sentinel
  const analysis = await openCases.exportRows._handler(w.as(w.reviewer), {});
  assert.deepEqual(analysis.rows, []);
  assert.deepEqual((await openCases.exportRows._handler(w.as(w.reviewer), { scope: "analysis" })).rows, []);
  const full = (await openCases.exportRows._handler(w.as(w.reviewer), { scope: "full" })).rows;
  assert.equal(leaks(full), false, "a withheld sentinel is in the full export");
  assert.ok(full.some((r) => r.name === "Sentinel Marae"));
  for (const r of full) {
    assert.equal(r.state, "open_case");
    assert.ok(Array.isArray(r.reasons));
  }
  // and the library form of the same rule
  assert.deepEqual(openCaseExportRows(CASES.map(({ c }) => c), REQUESTS, "analysis"), []);
  assert.equal(leaks(openCaseExportRows(CASES.map(({ c }) => c), REQUESTS, "full")), false);
  // exports are not public
  await assert.rejects(() => openCases.exportRows._handler(w.anonymous(), { scope: "full" }));
});

test("nomination: a signed-in stranger's screened nomination is public at once; a withheld one is held and its author reads Waiting for a reviewer", async () => {
  const w = await openCaseWorld();
  const nominable = SENTINELS.filter((s) => !s.request && !s.stale_screen_version && ["exact", "street", "area"].includes(s.record.location_precision) && s.record.source_withholds === false && s.record.worship_prohibited === false && s.record.sensitivity_queue === "none");
  assert.ok(nominable.length >= 8);
  let n = 0;
  for (const s of nominable) {
    const who = stranger(++n);
    const out = await openCases.nominate._handler(w.as(who), {
      clientSubmissionId: "sentinel-" + s.id,
      name: s.record.name,
      tradition: s.record.tradition,
      countryCode: s.record.country_code,
      location: s.record.location,
      locationPrecision: s.record.location_precision,
      ...(s.record.area_label ? { areaLabel: s.record.area_label } : {}),
      venueType: s.record.venue_type,
      creditKind: "anonymous",
    });
    const cases = await query(w);
    if (s.expect.outcome === "public") {
      assert.ok(cases.some((c) => c.case_id === out.case_id), s.id + " is not public at once");
      // a nomination is never historic: it is published as unverified
      assert.equal(cases.find((c) => c.case_id === out.case_id).status, "unverified", s.id);
    } else {
      assert.equal(cases.some((c) => c.case_id === out.case_id), false, s.id + " is public");
      assert.equal(out.status, "Waiting for a reviewer", s.id);
      const mine = await openCases.mine._handler(w.as(who), {});
      assert.equal(mine.cases.find((c) => c.case_id === out.case_id).status, "Waiting for a reviewer", s.id);
    }
  }
  const cases = await query(w);
  assert.equal(leaks(cases), false);
  // an anonymous credit names no one
  for (const c of cases) assert.equal(c.credit.label, null);
  // signed out, no nomination
  await assert.rejects(() => openCases.nominate._handler(w.anonymous(), { clientSubmissionId: "sentinel-signed-out", name: "Sentinel Chapel", tradition: "christian", countryCode: "NZ", location: { lat: -41.278, lon: 174.779 }, locationPrecision: "exact", creditKind: "anonymous" }));
});

test("nomination: past the account cap a nomination is held, not public", async () => {
  const w = await openCaseWorld();
  const who = stranger("cap");
  const outs = [];
  for (let i = 0; i < openCases.OPEN_CASE_ACCOUNT_CAP + 1; i += 1) {
    outs.push(await openCases.nominate._handler(w.as(who), { clientSubmissionId: "sentinel-cap-" + i, name: "Sentinel Chapel " + trees(i), tradition: "christian", countryCode: "NZ", location: { lat: -41.278 + i * 0.0005, lon: 174.781 }, locationPrecision: "exact", venueType: "worship_building", creditKind: "contributor" }));
  }
  const ids = new Set((await query(w)).map((c) => c.case_id));
  assert.equal(outs.slice(0, -1).every((o) => ids.has(o.case_id)), true);
  assert.equal(ids.has(outs.at(-1).case_id), false);
  assert.equal(outs.at(-1).status, "Waiting for a reviewer");
});
const trees = (i) => ["Alder", "Birch", "Cedar", "Damson", "Elder", "Fir", "Gorse", "Hazel"][i];

test("report: signed in, a case is hidden at once; signed out, the report only queues", async () => {
  const w = await openCaseWorld();
  await importSentinels(w);
  const marae = (await query(w)).find((c) => c.name === "Sentinel Marae");
  const karakia = (await query(w)).find((c) => c.name === "Te Whare Karakia o Sentinel");
  const out = await openCases.report._handler(w.anonymous(), { caseId: karakia.case_id, reason: "wrong_place" });
  assert.equal(out.hidden, false);
  assert.ok((await query(w)).some((c) => c.case_id === karakia.case_id), "a signed-out report hid a case");
  const signed = await openCases.report._handler(w.as(stranger("reporter")), { caseId: marae.case_id, reason: "private_home" });
  assert.equal(signed.hidden, true);
  assert.equal((await query(w)).some((c) => c.case_id === marae.case_id), false, "a signed-in report left the case public");
  assert.equal(w.rows.open_case_reports.length, 2);
});

// ---- the repair pass: fail closed, requests across a revision, freshness, credit, import gate, rate limits ----
const intake = (await import("./lib/rateLimits.ts")).intakeRateLimiter;
const marae = SENTINELS.find((s) => s.id === "marae");

test("import: refused unless the deployment enables it, and a credit must be a key from the table (no free text or address)", async () => {
  const w = await openCaseWorld();
  delete process.env.OPEN_CASE_IMPORT_ENABLED;
  try {
    await assert.rejects(() => openCases.importLeads._handler(w.as(w.service), { source_id: "sentinel-off", cases: [importRow(marae)] }), /not enabled/);
  } finally {
    process.env.OPEN_CASE_IMPORT_ENABLED = "1";
  }
  assert.equal(w.rows.open_cases.length, 0);
  const url = "https://social.example/u/synthetic-person";
  await assert.rejects(() => openCases.importLeads._handler(w.as(w.service), { source_id: "sentinel-url", cases: [{ ...importRow(marae), credit: { kind: "source", key: url } }] }), /credit/);
  await assert.rejects(() => openCases.importLeads._handler(w.as(w.service), { source_id: "sentinel-text", cases: [{ ...importRow(marae), credit: { kind: "source", key: "Synthetic Person" } }] }), /credit/);
  assert.equal(w.rows.open_cases.length, 0);
  await openCases.importLeads._handler(w.as(w.service), { source_id: "sentinel-ok", cases: [importRow(marae)] });
  const [shown] = await query(w);
  assert.equal(shown.credit.label, "a synthetic test source");
  assert.equal(JSON.stringify(w.rows.open_cases).includes(url), false);
});

test("the screen on edit: an author's edit is screened again; a home name takes the case off the layer, and a held case stays held", async () => {
  const w = await openCaseWorld();
  const who = stranger("editor");
  const out = await openCases.nominate._handler(w.as(who), { clientSubmissionId: "sentinel-edit-1", name: "Sentinel Chapel Rowan", tradition: "christian", countryCode: "NZ", location: { lat: -41.278, lon: 174.781 }, locationPrecision: "exact", venueType: "worship_building", creditKind: "anonymous" });
  assert.ok((await query(w)).some((c) => c.case_id === out.case_id));
  const edited = await openCases.edit._handler(w.as(who), { caseId: out.case_id, name: "Tane family home church" });
  assert.equal(edited.status, "Waiting for a reviewer");
  assert.equal((await query(w)).some((c) => c.case_id === out.case_id), false);
  // back to an ordinary name: still held, until a reviewer restores it
  await openCases.edit._handler(w.as(who), { caseId: out.case_id, name: "Sentinel Chapel Rowan" });
  assert.equal((await query(w)).some((c) => c.case_id === out.case_id), false);
  // a venue edited to unknown: under the default policy the case stays, at area precision of 5 km or more only
  const second = await openCases.nominate._handler(w.as(stranger("editor-2")), { clientSubmissionId: "sentinel-edit-2", name: "Sentinel Chapel Holly", tradition: "christian", countryCode: "NZ", location: { lat: -41.279, lon: 174.781 }, locationPrecision: "exact", venueType: "worship_building", creditKind: "anonymous" });
  await openCases.edit._handler(w.as(stranger("editor-2")), { caseId: second.case_id, venueType: "unknown" });
  const generalised = (await query(w)).find((c) => c.case_id === second.case_id);
  assert.equal(generalised.location_precision, "area");
  assert.equal(generalised.draw, "area");
  assert.ok(generalised.radius_m >= 5000);
  // under the hold policy the same edit takes it off the layer
  process.env.OPEN_CASE_UNKNOWN_VENUE = "hold";
  try {
    await openCases.edit._handler(w.as(stranger("editor-2")), { caseId: second.case_id, venueType: "unknown" });
    assert.equal((await query(w)).some((c) => c.case_id === second.case_id), false);
  } finally {
    delete process.env.OPEN_CASE_UNKNOWN_VENUE;
  }
  // only the nominator edits
  await assert.rejects(() => openCases.edit._handler(w.as(stranger("someone-else")), { caseId: second.case_id, name: "Sentinel Chapel Ivy" }));
});

test("fail closed: a nomination with no venue is held; a linked change is held when its C8 or C9 check is not a pass", async () => {
  const w = await openCaseWorld();
  // by default a nomination with no venue is public at area precision only
  const open = await openCases.nominate._handler(w.as(stranger("no-venue-0")), { clientSubmissionId: "sentinel-no-venue-0", name: "Sentinel Chapel Aspen", tradition: "christian", countryCode: "NZ", location: { lat: -41.278, lon: 174.781 }, locationPrecision: "exact", creditKind: "anonymous" });
  assert.equal(open.status, "On the map as not yet checked");
  const shown = (await query(w)).find((c) => c.case_id === open.case_id);
  assert.deepEqual([shown.location_precision, shown.draw, shown.radius_m >= 5000], ["area", "area", true]);
  w.rows.open_cases.length = 0;
  // under the hold policy it waits for a reviewer
  process.env.OPEN_CASE_UNKNOWN_VENUE = "hold";
  const out = await openCases.nominate._handler(w.as(stranger("no-venue")), { clientSubmissionId: "sentinel-no-venue", name: "Sentinel Chapel Aspen", tradition: "christian", countryCode: "NZ", location: { lat: -41.278, lon: 174.781 }, locationPrecision: "exact", creditKind: "anonymous" });
  delete process.env.OPEN_CASE_UNKNOWN_VENUE;
  assert.equal(out.status, "Waiting for a reviewer");
  assert.equal(w.rows.open_cases.at(-1).screen.codes.includes("venue_unknown"), true);
  // a linked change under the area_only policy: public at area precision when C8 and C9 pass, held otherwise
  process.env.OPEN_CASE_UNKNOWN_VENUE = "area_only";
  try {
    const author = await w.addUser("sentinel-author", ["ra"]);
    const ctx = w.as(author);
    const pass = [{ check: "C8", result: "pass" }, { check: "C9", result: "pass" }];
    for (const [serial, checklist, expectPublic] of [[20001, pass, true], [20002, [{ check: "C8", result: "flag" }, { check: "C9", result: "pass" }], false], [20003, [{ check: "C8", result: "pass" }, { check: "C9", result: "flag" }], false], [20004, [{ check: "C8", result: "pass" }], false]]) {
      const row = changeRow(serial, checklist, { lat: -41.2785 + serial * 1e-6, lon: 174.7795 });
      w.rows.place_changes.push(row);
      await openCases.openCaseForChange(ctx, author, row);
      const c = w.rows.open_cases.find((x) => x.change_serial === serial);
      assert.equal(c.state === "open", expectPublic, "change " + serial);
      const shown = (await query(w)).find((x) => x.case_id === "oc-" + c.case_serial);
      assert.equal(!!shown, expectPublic, "change " + serial);
      if (shown) {
        assert.equal(shown.location_precision, "area");
        assert.ok(shown.reasons.includes("venue_unknown"));
        assert.notDeepEqual(shown.centre, row.location);
      }
    }
  } finally {
    delete process.env.OPEN_CASE_UNKNOWN_VENUE;
  }
  // under the hold policy every linked case waits for a reviewer (no venue)
  process.env.OPEN_CASE_UNKNOWN_VENUE = "hold";
  try {
    assert.equal((await query(w)).length, 0);
  } finally {
    delete process.env.OPEN_CASE_UNKNOWN_VENUE;
  }
});
function changeRow(serial, checklist, location, extra = {}) {
  return { _id: "place_changes:" + serial, change_serial: serial, place_key: "new:" + serial, place_label: "Sentinel Chapel " + trees(serial % 8), country_code: "NZ", location, proposal: [{ facet: "tradition", value: "christian" }], checklist, state: "open", ...extra };
}

test("community requests attach to the place: mask, jitter and remove hold across a revision on the query and the full export", async () => {
  process.env.OPEN_CASE_UNKNOWN_VENUE = "area_only";
  try {
    for (const kind of ["mask", "jitter", "remove"]) {
      const w = await openCaseWorld();
      const author = await w.addUser("sentinel-reviser-" + kind, ["ra"]);
      const pass = [{ check: "C8", result: "pass" }, { check: "C9", result: "pass" }];
      const first = changeRow(30001, pass, { lat: -41.2781, lon: 174.7791 });
      w.rows.place_changes.push(first);
      await openCases.openCaseForChange(w.as(author), author, first);
      const c = w.rows.open_cases.find((x) => x.change_serial === 30001);
      const id = "oc-" + c.case_serial;
      assert.ok((await query(w)).some((x) => x.case_id === id), kind + ": not public before the request");
      await openCases.requestChange._handler(w.anonymous(), { caseId: id, kind });
      for (const r of w.rows.open_case_requests) await openCases.applyRequest._handler(w.as(w.reviewer), { requestId: r._id, apply: true });
      // the author revises: the first change is withdrawn, the revision opens
      first.state = "withdrawn";
      const revision = changeRow(30002, pass, { lat: -41.2782, lon: 174.7792 }, { revises: 30001, place_label: "Sentinel Chapel Rowan" });
      w.rows.place_changes.push(revision);
      await openCases.openCaseForChange(w.as(author), author, revision);
      assert.equal(w.rows.open_cases.length, 1, kind + ": the revision made a second case");
      assert.equal(w.rows.open_cases[0].change_serial, 30002);
      const shown = (await query(w)).find((x) => x.case_id === id);
      const full = (await openCases.exportRows._handler(w.as(w.reviewer), { scope: "full" })).rows.find((x) => x.case_id === id);
      if (kind === "remove") { assert.equal(shown, undefined); assert.equal(full, undefined); }
      if (kind === "mask") { assert.equal(shown.name, null); assert.equal(full.name, null); assert.deepEqual(full.community_requests, ["mask"]); }
      if (kind === "jitter") {
        assert.equal(shown.location_precision, "area");
        assert.deepEqual(full.community_requests, ["jitter"]);
        assert.notDeepEqual(full.centre, revision.location);
      }
    }
  } finally {
    delete process.env.OPEN_CASE_UNKNOWN_VENUE;
  }
});

test("freshness: the epoch changes when an applied request, a withholding edit or a report changes what is public", async () => {
  const w = await openCaseWorld();
  await importSentinels(w);
  const e0 = (await openCases.epoch._handler(w.anonymous(), {})).epoch;
  assert.equal((await openCases.inBounds._handler(w.anonymous(), BOUNDS)).epoch, e0);
  assert.equal((await openCases.epoch._handler(w.anonymous(), {})).epoch, e0, "the epoch is stable while nothing changes");
  const masked = w.rows.open_cases.find((x) => x.source_ref === "sentinel/marae");
  await openCases.requestChange._handler(w.anonymous(), { caseId: "oc-" + masked.case_serial, kind: "mask" });
  assert.equal((await openCases.epoch._handler(w.anonymous(), {})).epoch, e0, "a queued request changes nothing public");
  await openCases.applyRequest._handler(w.as(w.reviewer), { requestId: w.rows.open_case_requests.at(-1)._id, apply: true });
  const e1 = (await openCases.epoch._handler(w.anonymous(), {})).epoch;
  assert.notEqual(e1, e0, "an applied request");
  // a withholding edit on the stored case
  const karakia = w.rows.open_cases.find((x) => x.source_ref === "sentinel/whare-karakia");
  karakia.source_withholds = true;
  const e2 = (await openCases.epoch._handler(w.anonymous(), {})).epoch;
  assert.notEqual(e2, e1, "a withholding edit");
  assert.ok(e2.startsWith("open-case-screen.v2:"), "the epoch names the screen version");
});

test("rate limits: nominations, reports and community requests are charged to their limits, and a refusal writes nothing", async () => {
  const w = await openCaseWorld();
  await importSentinels(w);
  const saved = intake.limit;
  const calls = [];
  let refuse = null;
  intake.limit = async (_ctx, name, opts = {}) => { calls.push([name, opts.key ? "keyed" : "global"]); if (name === refuse) throw new Error("rate limited: " + name); return { ok: true, retryAfter: 0 }; };
  try {
    const nomination = { clientSubmissionId: "sentinel-rate-1", name: "Sentinel Chapel Larch", tradition: "christian", countryCode: "NZ", location: { lat: -41.278, lon: 174.781 }, locationPrecision: "exact", venueType: "worship_building", creditKind: "anonymous" };
    await openCases.nominate._handler(w.as(stranger("rate")), nomination);
    const caseId = (await query(w))[0].case_id;
    await openCases.report._handler(w.as(stranger("rate")), { caseId, reason: "wrong_details" });
    await openCases.report._handler(w.anonymous(), { caseId, reason: "wrong_details" });
    await openCases.requestChange._handler(w.anonymous(), { caseId, kind: "mask" });
    assert.deepEqual(calls, [["nominationPerAccount", "keyed"], ["nominationGlobal", "global"], ["reportPerAccount", "keyed"], ["reportGlobal", "global"], ["reportGlobal", "global"], ["communityRequestGlobal", "global"]]);
    for (const [name, run, table] of [
      ["nominationPerAccount", () => openCases.nominate._handler(w.as(stranger("rate")), { ...nomination, clientSubmissionId: "sentinel-rate-2" }), "open_cases"],
      ["nominationGlobal", () => openCases.nominate._handler(w.as(stranger("rate-b")), { ...nomination, clientSubmissionId: "sentinel-rate-3" }), "open_cases"],
      ["reportGlobal", () => openCases.report._handler(w.anonymous(), { caseId, reason: "offensive" }), "open_case_reports"],
      ["communityRequestGlobal", () => openCases.requestChange._handler(w.anonymous(), { caseId, kind: "jitter" }), "open_case_requests"],
    ]) {
      refuse = name;
      const before = w.rows[table].length;
      await assert.rejects(run, /rate limited/);
      assert.equal(w.rows[table].length, before, name + " wrote a row");
    }
  } finally {
    intake.limit = saved;
  }
  const { readFileSync } = await import("node:fs");
  const config = readFileSync(new URL("./lib/rateLimits.ts", import.meta.url), "utf8");
  for (const name of ["nominationPerAccount", "nominationGlobal", "reportPerAccount", "reportGlobal", "communityRequestGlobal"]) assert.match(config, new RegExp("\\b" + name + ": \\{ kind: \"(fixed window|token bucket)\", rate: \\d"), name);
});

test("import: the status indicator is stored and published; a historic case at any precision but area is refused and the call writes nothing", async () => {
  const w = await openCaseWorld();
  const hist = SENTINELS.find((s) => s.id === "historic-area");
  const street = { ...importRow(hist), source_ref: "sentinel/historic-street", location_precision: "street", radius_m: 400, placement: { method: "street_centroid", by: "sentinel import", at: "2026-12-08", source: "synthetic sentinel source" } };
  await assert.rejects(() => openCases.importLeads._handler(w.as(w.service), { source_id: "sentinel-historic-street", cases: [importRow(marae), street] }), /historic case is at area precision only/);
  await assert.rejects(() => openCases.importLeads._handler(w.as(w.service), { source_id: "sentinel-historic-exact", cases: [{ ...street, location_precision: "exact", radius_m: 0, placement: { ...street.placement, method: "source" } }] }), /historic case is at area precision only/);
  assert.equal(w.rows.open_cases.length, 0);
  await openCases.importLeads._handler(w.as(w.service), { source_id: "sentinel-historic", cases: [importRow(marae), importRow(hist), { ...importRow(SENTINELS.find((s) => s.id === "area-lead")), status: "uncertain" }] });
  assert.deepEqual(w.rows.open_cases.map((c) => c.status).sort(), ["historic", "uncertain", "unverified"]);
  const shown = await query(w);
  assert.equal(byName(shown, hist.record.name).status, "historic");
  assert.equal(byName(shown, hist.record.name).location_precision, "area");
  assert.equal(byName(shown, hist.record.name).draw, "area");
  assert.equal(byName(shown, marae.record.name).status, "unverified");
  assert.equal(byName(shown, "Sentinel area lead").status, "uncertain");
  // a stored historic case finer than an area (written past the import) is kept off the layer and out of the export
  const row = w.rows.open_cases.find((c) => c.status === "historic");
  row.location_precision = "street";
  assert.equal(byName(await query(w), hist.record.name), undefined);
  const full = await openCases.exportRows._handler(w.as(w.reviewer), { scope: "full" });
  assert.equal(JSON.stringify(full).includes(hist.record.name), false);
  assert.ok(JSON.stringify(full).includes(marae.record.name));
});

// ---- the second withholding pass: each test reproduces a probe that published a withheld case ----
test("restore runs a linked change's C8 and C9 with the screen: a C9-flagged proposal is never published by a reviewer's restore, under either policy", async () => {
  for (const policy of ["area_only", null]) {
    if (policy) process.env.OPEN_CASE_UNKNOWN_VENUE = policy; else delete process.env.OPEN_CASE_UNKNOWN_VENUE;
    try {
      const w = await openCaseWorld();
      const author = await w.addUser("sentinel-restore-author", ["ra"]);
      const flagged = changeRow(40001, [{ check: "C8", result: "pass" }, { check: "C9", result: "flag" }], { lat: -41.2786, lon: 174.7796 });
      w.rows.place_changes.push(flagged);
      await openCases.openCaseForChange(w.as(author), author, flagged);
      const c = w.rows.open_cases.find((x) => x.change_serial === 40001);
      assert.equal(c.state, "held", String(policy));
      await openCases.settle._handler(w.as(w.reviewer), { caseId: "oc-" + c.case_serial, outcome: "restore" });
      assert.equal(c.state, "held", String(policy) + ": restore published a C9-flagged proposal");
      assert.ok(c.screen.codes.includes("sensitivity_private"));
      assert.equal((await query(w)).some((x) => x.case_id === "oc-" + c.case_serial), false);
      // a linked change that cannot be found holds as well
      flagged.checklist = [{ check: "C8", result: "pass" }, { check: "C9", result: "pass" }];
      flagged.change_serial = 49999;
      await openCases.settle._handler(w.as(w.reviewer), { caseId: "oc-" + c.case_serial, outcome: "restore" });
      assert.equal(c.state, "held", String(policy) + ": restored with its change missing");
    } finally {
      delete process.env.OPEN_CASE_UNKNOWN_VENUE;
    }
  }
});

test("requests follow the place through every revision, one without a location included: a removed case is never published again", async () => {
  process.env.OPEN_CASE_UNKNOWN_VENUE = "area_only";
  try {
    const w = await openCaseWorld();
    const author = await w.addUser("sentinel-chain-author", ["ra"]);
    const pass = [{ check: "C8", result: "pass" }, { check: "C9", result: "pass" }];
    const first = changeRow(50001, pass, { lat: -41.2783, lon: 174.7793 });
    w.rows.place_changes.push(first);
    await openCases.openCaseForChange(w.as(author), author, first);
    const c = w.rows.open_cases[0];
    const id = "oc-" + c.case_serial;
    await openCases.requestChange._handler(w.anonymous(), { caseId: id, kind: "remove" });
    for (const r of w.rows.open_case_requests) await openCases.applyRequest._handler(w.as(w.reviewer), { requestId: r._id, apply: true });
    // an intermediate revision with no location, then one with a location
    const middle = changeRow(50002, pass, undefined, { revises: 50001 });
    delete middle.location;
    w.rows.place_changes.push(middle);
    await openCases.openCaseForChange(w.as(author), author, middle);
    const last = changeRow(50003, pass, { lat: -41.2784, lon: 174.7794 }, { revises: 50002 });
    w.rows.place_changes.push(last);
    await openCases.openCaseForChange(w.as(author), author, last);
    assert.equal(w.rows.open_cases.length, 1, "a later revision opened a second case");
    assert.equal(w.rows.open_cases[0].change_serial, 50003);
    assert.equal((await query(w)).length, 0, "the removed case was published again");
    assert.equal((await openCases.exportRows._handler(w.as(w.reviewer), { scope: "full" })).rows.length, 0);
    // a chain whose middle change never re-pointed its case (written before
    // this rule) is still followed back to the place's case
    const w2 = await openCaseWorld();
    const author2 = await w2.addUser("sentinel-chain-author-2", ["ra"]);
    const a = changeRow(60001, pass, { lat: -41.2783, lon: 174.7793 });
    w2.rows.place_changes.push(a, changeRow(60002, pass, undefined, { revises: 60001 }));
    await openCases.openCaseForChange(w2.as(author2), author2, a);
    const later = changeRow(60003, pass, { lat: -41.2784, lon: 174.7794 }, { revises: 60002 });
    w2.rows.place_changes.push(later);
    await openCases.openCaseForChange(w2.as(author2), author2, later);
    assert.equal(w2.rows.open_cases.length, 1);
  } finally {
    delete process.env.OPEN_CASE_UNKNOWN_VENUE;
  }
});

test("import: a lead not rated yes or probably is refused by the backend itself, and the call writes nothing", async () => {
  const w = await openCaseWorld();
  for (const rating of [undefined, null, "unclear", "no", "maybe"]) {
    const row = { ...importRow(marae) };
    if (rating === undefined) delete row.rating; else row.rating = rating;
    await assert.rejects(() => openCases.importLeads._handler(w.as(w.service), { source_id: "sentinel-rating", cases: [importRow(marae), row] }), /rated neither yes nor probably/, String(rating));
  }
  assert.equal(w.rows.open_cases.length, 0);
  await openCases.importLeads._handler(w.as(w.service), { source_id: "sentinel-rating-ok", cases: [{ ...importRow(marae), rating: "yes" }] });
  assert.equal(w.rows.open_cases.length, 1);
});

test("nomination: Can you help? rides with the nomination (helpsCase), an unknown case is refused, and a held nomination tells its author what they can change without naming why it waits", async () => {
  const w = await openCaseWorld();
  const who = stranger("helper-1");
  const first = await openCases.nominate._handler(w.as(who), { clientSubmissionId: "sentinel-helped-1", name: "Sentinel Chapel Rowan", tradition: "christian", countryCode: "NZ", location: { lat: -41.278, lon: 174.781 }, locationPrecision: "exact", venueType: "worship_building", creditKind: "anonymous" });
  const helper = await openCases.nominate._handler(w.as(stranger("helper-2")), { clientSubmissionId: "sentinel-helper-2", name: "Sentinel Chapel Rowan", tradition: "christian", countryCode: "NZ", location: { lat: -41.2781, lon: 174.7811 }, locationPrecision: "exact", venueType: "worship_building", creditKind: "anonymous", helpsCase: first.case_id });
  const mine = await openCases.mine._handler(w.as(stranger("helper-2")), {});
  assert.equal(mine.cases.find((c) => c.case_id === helper.case_id).helps_case, first.case_id);
  await assert.rejects(() => openCases.nominate._handler(w.as(stranger("helper-3")), { clientSubmissionId: "sentinel-helper-3", name: "Sentinel Chapel Holly", tradition: "christian", countryCode: "NZ", location: { lat: -41.279, lon: 174.781 }, locationPrecision: "exact", venueType: "worship_building", creditKind: "anonymous", helpsCase: "oc-999999" }), /No open case oc-999999/);
  await assert.rejects(() => openCases.nominate._handler(w.as(stranger("helper-4")), { clientSubmissionId: "sentinel-helper-4", name: "Sentinel Chapel Holly", tradition: "christian", countryCode: "NZ", location: { lat: -41.279, lon: 174.781 }, locationPrecision: "exact", venueType: "worship_building", creditKind: "anonymous", helpsCase: "case 1" }), /malformed/);
  // under the hold policy a nomination that names no kind of place waits for a reviewer
  process.env.OPEN_CASE_UNKNOWN_VENUE = "hold";
  const held = await openCases.nominate._handler(w.as(stranger("helper-5")), { clientSubmissionId: "sentinel-helper-5", name: "Sentinel Chapel Holly", tradition: "christian", countryCode: "NZ", location: { lat: -41.279, lon: 174.781 }, locationPrecision: "exact", creditKind: "anonymous" });
  delete process.env.OPEN_CASE_UNKNOWN_VENUE;
  assert.equal(held.status, "Waiting for a reviewer");
  assert.match(held.next, /you can change its name, tradition, area or kind of place/);
  const heldMine = (await openCases.mine._handler(w.as(stranger("helper-5")), {})).cases.find((c) => c.case_id === held.case_id);
  assert.equal(heldMine.next, held.next);
  for (const words of [held.status, held.next]) assert.doesNotMatch(words, /venue|home|private|sensitive|personal|withheld|screen/i);
  // an open nomination has nothing to wait for
  assert.equal(first.next, undefined);
});
