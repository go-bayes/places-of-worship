// the open-case screen (docs/development/open-cases.md): one fail-closed
// screen, the shared fixture rows, the public key set and community requests
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import test from "node:test";
import { fileURLToPath } from "node:url";

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith(".") && !existsSync(fileURLToPath(new URL(specifier, context.parentURL)))) {
      const candidate = new URL(`${specifier}.ts`, context.parentURL);
      if (existsSync(fileURLToPath(candidate))) return nextResolve(candidate.href, context);
    }
    return nextResolve(specifier, context);
  },
});
const { openCaseExportRows, screenOpenCase, publicCase, OPEN_CASE_PUBLIC_KEYS, OPEN_CASE_SCREEN_VERSION, OPEN_CASE_EXPORT_KEYS, SOURCE_CREDIT_LABELS, drawFor, jitteredCentre } = await import("./openCaseScreen.ts");
const fixture = JSON.parse(readFileSync(new URL("../../schemas/fixtures/open-case-screen.v2.json", import.meta.url), "utf8"));

// the deployment choice that keeps a venue nobody classified for a reviewer
const HOLD = { unknown_venue: "hold" };
test("every shared fixture row gets its outcome and codes", () => {
  assert.equal(fixture.version, OPEN_CASE_SCREEN_VERSION);
  for (const row of fixture.rows) {
    const out = screenOpenCase(row.input, row.policy);
    assert.equal(out.outcome, row.outcome, row.label);
    assert.deepEqual(out.codes, row.codes, row.label);
    if (row.area_only !== undefined) assert.equal(out.area_only, row.area_only, row.label);
  }
});

test("the screen fails closed on a missing or malformed input", () => {
  assert.equal(screenOpenCase({}).outcome, "held");
  assert.equal(screenOpenCase({ name: "Synthetic Church", tradition: "christian", country_code: "NZ" }).outcome, "held");
  assert.equal(screenOpenCase({ name: "Synthetic Church", tradition: "christian", country_code: "NZ", location_precision: "exact", venue_type: "worship_building", sensitivity_queue: 7 }).outcome, "held");
});

const record = (over = {}) => ({
  case_serial: 7, origin: "nomination", name: "Synthetic Fellowship", area_label: "Kahurangi Valley", tradition: "christian", country_code: "NZ",
  location: { lat: -41.2345678, lon: 174.7654321 }, location_precision: "exact", radius_m: 0, venue_type: "worship_building",
  source_withholds: false, sensitivity_queue: "none", worship_prohibited: false, source_ref: "synthetic:1",
  reasons: ["not_yet_checked"], credit: { kind: "contributor" },
  screen: { version: OPEN_CASE_SCREEN_VERSION, outcome: "public", codes: [], at: 0 }, state: "open", created_at: Date.UTC(2026, 11, 8),
  nominator_key: "secret-key", author_user_id: "users:1", ...over,
});

test("the public case carries exactly the allowed keys", () => {
  const out = publicCase(record(), []);
  assert.deepEqual(Object.keys(out).sort(), [...OPEN_CASE_PUBLIC_KEYS].sort());
  assert.equal(out.case_id, "oc-7");
  assert.equal(out.opened, "2026-12-08");
  assert.equal(out.draw, "point");
});

test("a case screened under an older version, held, hidden or settled stays out", () => {
  assert.equal(publicCase(record({ screen: { version: "open-case-screen.v0", outcome: "public", codes: [], at: 0 } }), []), null);
  assert.equal(publicCase(record({ screen: { version: OPEN_CASE_SCREEN_VERSION, outcome: "held", codes: ["private_home"], at: 0 } }), []), null);
  assert.equal(publicCase(record({ state: "hidden" }), []), null);
  assert.equal(publicCase(record({ state: "settled" }), []), null);
  // a stored "public" is screened again: a home name never leaves
  assert.equal(publicCase(record({ name: "Tane family home church" }), []), null);
});

test("community requests hold on the public case: mask, jitter, remove", () => {
  assert.equal(publicCase(record(), [{ kind: "remove", case_serial: 7 }]), null);
  assert.equal(publicCase(record(), [{ kind: "remove", source_ref: "synthetic:1" }]), null);
  assert.equal(publicCase(record(), [{ kind: "mask", case_serial: 7 }]).name, null);
  const j = publicCase(record(), [{ kind: "jitter", case_serial: 7 }]);
  assert.equal(j.location_precision, "area");
  assert.equal(j.draw, "area");
  assert.ok(j.radius_m >= 5000);
  assert.deepEqual(j.centre, jitteredCentre({ lat: -41.2345678, lon: 174.7654321 }));
  assert.notDeepEqual(j.centre, { lat: -41.2345678, lon: 174.7654321 });
  // a request for another case changes nothing
  assert.equal(publicCase(record(), [{ kind: "remove", case_serial: 8 }]).name, "Synthetic Fellowship");
});

test("street places are drawn as hollow pins, area places as areas; anonymous credit carries no label", () => {
  assert.equal(drawFor("street"), "hollow_pin");
  assert.equal(publicCase(record({ location_precision: "street", radius_m: 400 }), []).draw, "hollow_pin");
  assert.equal(publicCase(record({ location_precision: "street", radius_m: 400 }), []).radius_m, 400);
  assert.equal(publicCase(record({ location_precision: "area", radius_m: 4000 }), []).draw, "area");
  assert.equal(drawFor("area"), "area");
  assert.equal(drawFor("reviewer_placed"), "point");
  assert.equal(publicCase(record({ credit: { kind: "anonymous", label: "x" } }), []).credit.label, null);
});

test("exports: the analysis scope carries no open case; the full scope marks each one open_case, with requests applied", () => {
  const cases = [record(), record({ case_serial: 8, source_ref: "synthetic:2" }), record({ case_serial: 9, venue_type: "home" }), record({ case_serial: 10, state: "held" })];
  assert.deepEqual(openCaseExportRows(cases, []), []);
  assert.deepEqual(openCaseExportRows(cases, [], "analysis"), []);
  const full = openCaseExportRows(cases, [{ kind: "remove", case_serial: 8 }, { kind: "mask", case_serial: 7 }], "full");
  assert.deepEqual(full.map((r) => r.case_id), ["oc-7"]);
  assert.equal(full[0].state, "open_case");
  assert.equal(full[0].name, null);
  assert.deepEqual(full[0].reasons, ["not_yet_checked"]);
});

test("fail closed: a missing or null venue, missing withholding flags and a missing sensitivity queue each hold", () => {
  const ok = { name: "Synthetic Church", tradition: "christian", country_code: "NZ", location_precision: "exact", venue_type: "worship_building", source_withholds: false, sensitivity_queue: "none", worship_prohibited: false };
  assert.equal(screenOpenCase(ok).outcome, "public");
  for (const [field, code] of [["venue_type", "venue_unknown"], ["source_withholds", "source_withholds"], ["worship_prohibited", "worship_concealed"], ["sensitivity_queue", "sensitivity_private"]]) {
    const { [field]: _gone, ...rest } = ok;
    // a venue nobody classified holds under the hold policy; the default lets it out at area precision only
    const policy = field === "venue_type" ? HOLD : undefined;
    assert.deepEqual(screenOpenCase(rest, policy).codes, [code], "without " + field);
    assert.deepEqual(screenOpenCase({ ...ok, [field]: null }, policy).codes, [code], field + " null");
  }
  assert.deepEqual(screenOpenCase({ ...ok, venue_type: "unknown" }, HOLD).codes, ["venue_unknown"]);
  assert.deepEqual(screenOpenCase({ ...ok, venue_type: "unknown" }).codes, [], "the default policy is area_only");
  assert.equal(screenOpenCase({ ...ok, venue_type: "unknown" }).area_only, true);
  // a stored case with no venue is never served under the hold policy
  assert.equal(publicCase(record({ venue_type: undefined }), [], HOLD), null);
  assert.equal(publicCase(record({ venue_type: undefined }), []).location_precision, "area", "the default serves it at area precision only");
  assert.equal(publicCase(record({ source_withholds: undefined }), []), null);
  assert.equal(publicCase(record({ sensitivity_queue: undefined }), []), null);
});

test("the area_only policy publishes an unclassified venue at area precision only, never a point or a street pin, with reason venue_unknown", () => {
  const policy = { unknown_venue: "area_only" };
  for (const precision of ["exact", "street", "area"]) {
    const c = record({ venue_type: "unknown", location_precision: precision, radius_m: precision === "exact" ? 0 : 400 });
    assert.equal(publicCase(c, [], HOLD), null, precision + " is public under the hold policy");
    assert.deepEqual(publicCase(c, []), publicCase(c, [], policy), precision + ": the default policy is area_only");
    const p = publicCase(c, [], policy);
    assert.ok(p, precision);
    assert.equal(p.location_precision, "area", precision);
    assert.equal(p.draw, "area", precision);
    assert.ok(p.reasons.includes("venue_unknown"), precision);
    if (precision !== "area") {
      assert.deepEqual(p.centre, jitteredCentre(c.location), precision + " at its point");
      assert.ok(p.radius_m >= 5000, precision);
    }
    const [row] = openCaseExportRows([c], [], "full", policy);
    assert.equal(row.location_precision, "area", precision);
    assert.ok(row.reasons.includes("venue_unknown"), precision);
    assert.deepEqual(openCaseExportRows([c], [], "full", HOLD), [], precision + " exported under the hold policy");
    assert.deepEqual(openCaseExportRows([c], [], "full"), [row], precision + ": the default policy exports it as area_only does");
  }
  // a home is held under either policy
  assert.equal(publicCase(record({ venue_type: "home" }), [], policy), null);
});

test("credit is structured: a key from the table, its label from the table, never a stored string or an address", () => {
  const url = "https://social.example/u/synthetic-person";
  assert.equal(publicCase(record({ credit: { kind: "source", key: "synthetic", label: url } }), []).credit.label, SOURCE_CREDIT_LABELS.synthetic);
  assert.equal(publicCase(record({ credit: { kind: "source", label: url } }), []).credit.label, null);
  assert.equal(publicCase(record({ credit: { kind: "source", key: url } }), []).credit.label, null);
  assert.equal(publicCase(record({ credit: { kind: "contributor", label: url } }), []).credit.label, "a contributor");
  const rows = openCaseExportRows([record({ credit: { kind: "source", key: "synthetic", label: url } })], [], "full");
  assert.equal(JSON.stringify(rows).includes(url), false);
  for (const label of Object.values(SOURCE_CREDIT_LABELS)) assert.doesNotMatch(label, /https?:|www\.|@/);
});

test("the full export is built from the stored case: its withholding fields and applied requests, a masked case with name null", () => {
  const [row] = openCaseExportRows([record()], [{ kind: "mask", case_serial: 7 }, { kind: "jitter", case_serial: 7 }], "full");
  assert.deepEqual(Object.keys(row).sort(), [...OPEN_CASE_EXPORT_KEYS].sort());
  assert.equal(row.name, null);
  assert.deepEqual(row.community_requests, ["jitter", "mask"]);
  assert.equal(row.location_precision, "area");
  assert.equal(row.source_withholds, false);
  assert.equal(row.worship_prohibited, false);
  assert.equal(row.sensitivity_queue, "none");
  assert.equal(row.venue_type, "worship_building");
  // a stored withholding flag that is not plainly clear keeps the case out, whatever its stored screen says
  assert.deepEqual(openCaseExportRows([record({ source_withholds: true })], [], "full"), []);
  assert.deepEqual(openCaseExportRows([record({ sensitivity_queue: "private" })], [], "full"), []);
  assert.deepEqual(openCaseExportRows([record({ country_code: "XX" })], [], "full"), []);
});

test("the shared export rows: these records export exactly these rows (pow-cli accepts each, in crates/pow-cli/src/export.rs)", () => {
  const shared = JSON.parse(readFileSync(new URL("../../schemas/fixtures/open-case-export-rows.v2.json", import.meta.url), "utf8"));
  assert.equal(shared.version, OPEN_CASE_SCREEN_VERSION);
  assert.deepEqual(openCaseExportRows(shared.records, shared.requests, "full", shared.policy), shared.rows);
});

test("status: the public case and the full export carry it; none stored reads unverified; a historic case finer than an area, or a status off the list, is kept out", () => {
  assert.equal(publicCase(record(), []).status, "unverified");
  assert.equal(publicCase(record({ status: "uncertain" }), []).status, "uncertain");
  const hist = record({ status: "historic", location_precision: "area", radius_m: 3000 });
  assert.equal(publicCase(hist, []).status, "historic");
  assert.equal(publicCase(hist, []).draw, "area");
  assert.equal(openCaseExportRows([hist], [], "full")[0].status, "historic");
  for (const p of ["exact", "street", "reviewer_placed"]) {
    const finer = record({ status: "historic", location_precision: p, radius_m: p === "exact" ? 0 : 400 });
    assert.equal(publicCase(finer, []), null, p);
    assert.deepEqual(openCaseExportRows([finer], [], "full"), [], p);
  }
  assert.equal(publicCase(record({ status: "possible" }), []), null);
  assert.deepEqual(openCaseExportRows([record({ status: "possible" })], [], "full"), []);
});

test("area_only: an unclassified venue already at area precision is generalised too: centre snapped and radius at least 5 km", () => {
  const policy = { unknown_venue: "area_only" };
  const c = record({ venue_type: "unknown", location_precision: "area", radius_m: 2500 });
  const shown = publicCase(c, [], policy);
  assert.equal(shown.location_precision, "area");
  assert.ok(shown.radius_m >= 5000, String(shown.radius_m));
  assert.deepEqual(shown.centre, jitteredCentre(c.location));
  assert.notDeepEqual(shown.centre, { lat: c.location.lat, lon: c.location.lon });
  const [row] = openCaseExportRows([c], [], "full", policy);
  assert.ok(row.radius_m >= 5000);
  assert.deepEqual(row.centre, jitteredCentre(c.location));
});

test("the full export screens each case's text again: a stored clearance alone is not trusted", () => {
  // stored as public, but its name now reads as a private home
  const c = record({ name: "Synthetic family home", screen: { version: OPEN_CASE_SCREEN_VERSION, outcome: "public", codes: [], at: 0 } });
  assert.equal(screenOpenCase(c).outcome, "held");
  assert.deepEqual(openCaseExportRows([c], [], "full"), []);
});

test("worship names: number words, digits, possessives and \"house\" in a name with a worship term pass; an address, a dwelling phrase, a telephone number or a person by title still holds (the shared table, run in pow-cli too)", () => {
  const table = JSON.parse(readFileSync(new URL("../../tools/portal-kit/fixture/open-cases/sentinels.json", import.meta.url), "utf8")).worship_names;
  assert.ok(table.pass.length + table.held.length >= 30);
  const screen = (name) => screenOpenCase({ name, tradition: "christian", country_code: "NZ", location_precision: "area", venue_type: "worship_building", source_withholds: false, sensitivity_queue: "none", worship_prohibited: false });
  for (const name of table.pass) assert.deepEqual(screen(name).codes, [], name);
  for (const name of table.held) assert.ok(screen(name).codes.includes("private_home"), name);
});
