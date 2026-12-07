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
const { openCaseExportRows, screenOpenCase, publicCase, OPEN_CASE_PUBLIC_KEYS, OPEN_CASE_SCREEN_VERSION, drawFor, jitteredCentre } = await import("./openCaseScreen.ts");
const fixture = JSON.parse(readFileSync(new URL("../../schemas/fixtures/open-case-screen.v1.json", import.meta.url), "utf8"));

test("every shared fixture row gets its outcome and codes", () => {
  assert.equal(fixture.version, OPEN_CASE_SCREEN_VERSION);
  for (const row of fixture.rows) {
    const out = screenOpenCase(row.input);
    assert.equal(out.outcome, row.outcome, row.label);
    assert.deepEqual(out.codes, row.codes, row.label);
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
  reasons: ["not_yet_checked"], credit: { kind: "contributor", label: "a contributor" },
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
