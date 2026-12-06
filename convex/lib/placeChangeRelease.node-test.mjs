import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { registerHooks } from "node:module";
import test from "node:test";
import { fileURLToPath } from "node:url";

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith(".") && !/\.(ts|mjs|js|json)$/i.test(specifier)) {
      const candidate = new URL(`${specifier}.ts`, context.parentURL);
      if (existsSync(fileURLToPath(candidate))) return nextResolve(candidate.href, context);
    }
    return nextResolve(specifier, context);
  },
});
const { drawSample, seededOrder, generalise, mintPlaceId, registrationCountry } = await import("./placeChangeRelease.ts");
const { checkPlaceId } = await import("./placeIdentifier.ts");
const { runChecks, countryAtPoint } = await import("./placeChangeChecks.ts");

test("b2: the sample is a strict subset drawn again from its recorded seed", () => {
  const serials = Array.from({ length: 500 }, (_, i) => 10001 + i);
  const a = drawSample(serials, "seed-1", 20);
  assert.equal(a.length, 20);
  assert.equal(new Set(a).size, 20);
  assert.ok(a.every((s) => serials.includes(s)));
  assert.deepEqual(drawSample(serials, "seed-1", 20), a, "the same seed draws the same sample");
  assert.notDeepEqual(drawSample(serials, "seed-2", 20), a, "another seed draws another sample");
  assert.deepEqual([...seededOrder(serials, "x")].sort((p, q) => p - q), serials, "the order is a permutation");
  assert.deepEqual(drawSample([1, 2, 3], "s", 20), [1, 2, 3]);
});

test("b5: a generalised location is rounded to the stated precision", () => {
  assert.deepEqual(generalise({ lat: -43.53214, lon: 172.63671 }, "1km"), { lat: -43.53, lon: 172.64 });
  assert.deepEqual(generalise({ lat: -43.53214, lon: 172.63671 }, "10km"), { lat: -43.5, lon: 172.6 });
});

test("b3: a minted identifier has the adopted form, passes its check digit and is never a taken one", async () => {
  const taken = new Set();
  let calls = 0;
  const seq = [0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8];
  const random = () => seq[calls++ % seq.length];
  const first = await mintPlaceId("nz", async (id) => taken.has(id), random);
  assert.match(first, /^NZ-\d{2}-\d{2}-\d{5}$/);
  assert.equal(checkPlaceId(first).ok, true);
  taken.add(first);
  const second = await mintPlaceId("NZ", async (id) => taken.has(id));
  assert.notEqual(second, first);
  assert.equal(registrationCountry(null), "ZZ");
  await assert.rejects(mintPlaceId("NZ", async () => true), /No free place identifier/);
});

const c9 = (input) => runChecks({ authorKind: "ra", basis: "visited", isNewPlace: false, nearbyOpen: 0, proposal: [], ...input }, Date.UTC(2026, 11, 6)).find((c) => c.check === "C9").result;

test("b4: c9 does not send a place to lane 3 for a word in a church's name", () => {
  assert.equal(c9({ placeLabel: "Te Hāhi o te Wairua Tapu", proposal: [{ facet: "tradition", value: "christian", reason: "the church's sign" }] }), "pass");
  assert.equal(c9({ proposal: [{ facet: "name", value: "Te Hāhi o te Wairua Tapu", reason: "the sign at the gate" }] }), "pass");
  assert.equal(c9({ authorKind: "import", sourceClaim: { release: "r", licence: "l", attribution: "a", verbatim: { name: "Te Hāhi o te Wairua Tapu", kind: "church" } }, proposal: [{ facet: "tradition", value: "christian", reason: "source" }] }), "pass");
});

test("b4: c9 still flags a private residence and a wāhi tapu", () => {
  assert.equal(c9({ proposal: [{ facet: "worship_use", value: "not_in_use", reason: "now a private residence" }] }), "flag");
  assert.equal(c9({ basis: "the owners asked: do not publish", proposal: [{ facet: "tradition", value: "christian", reason: "sign" }] }), "flag");
  assert.equal(c9({ proposal: [{ facet: "tradition", value: "other", reason: "a wāhi tapu beside the marae" }] }), "flag");
  assert.equal(c9({ authorKind: "import", sourceClaim: { release: "r", licence: "l", attribution: "a", verbatim: { name: "Hall", note: "private residence since 1980" } }, proposal: [{ facet: "tradition", value: "christian", reason: "source" }] }), "flag");
});

test("q2: the country of a new place is read from its point, not from the browser", () => {
  assert.equal(countryAtPoint({ lat: -41.2865, lon: 174.7762 }, null), "NZ", "Wellington");
  assert.equal(countryAtPoint({ lat: -43.5321, lon: 172.6362 }, undefined), "NZ", "Christchurch, Canterbury");
  assert.equal(countryAtPoint({ lat: -43.5321, lon: 172.6362 }, "AU"), "NZ", "a stated country the point is not in is ignored");
  assert.equal(countryAtPoint({ lat: -30.5, lon: -140.5 }, "NZ"), null, "open sea: no country, so ZZ");
  assert.equal(registrationCountry(countryAtPoint({ lat: -30.5, lon: -140.5 }, null)), "ZZ");
  assert.equal(countryAtPoint({ lat: 95, lon: 0 }, null), null);
});
