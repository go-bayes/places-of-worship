// round 4, lane g: country outlines for c3 and for minting (g1 to g3)
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, statSync } from "node:fs";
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
const { countryAtOutline, testOutline, NEAR_KM } = await import("./countries/outlines.ts");
const { runChecks, countryAtPoint, registrationWords, hasFailure } = await import("./placeChangeChecks.ts");
const { mintPlaceId, registrationCountry } = await import("./placeChangeRelease.ts");
const { checkPlaceId } = await import("./placeIdentifier.ts");

const at = Date.UTC(2026, 11, 7);
const c3 = (location, countryCode) =>
  runChecks({ authorKind: "ra", basis: "visited", isNewPlace: true, nearbyOpen: 0, nearbyKnown: [], proposal: [{ facet: "tradition", value: "christian", reason: "the sign at the gate" }], location, countryCode }, at).find((c) => c.check === "C3");

// the brief's named points, each with the country its outline must give
const POINTS = [
  ["Wellington's waterfront (Queens Wharf)", { lat: -41.2849, lon: 174.7787 }, "NZ"],
  ["the Chatham Islands (Waitangi)", { lat: -43.9535, lon: -176.5597 }, "NZ"],
  ["Strasbourg (the cathedral)", { lat: 48.5819, lon: 7.751 }, "FR"],
  ["Kehl (the town hall, about 1 km from the Rhine)", { lat: 48.5733, lon: 7.8155 }, "DE"],
  ["Tijuana (the centre)", { lat: 32.5149, lon: -117.0382 }, "MX"],
  ["San Diego (downtown)", { lat: 32.7157, lon: -117.1611 }, "US"],
  ["San Ysidro (beside the crossing)", { lat: 32.5552, lon: -117.0444 }, "US"],
  ["Nassau (Christ Church Cathedral)", { lat: 25.0778, lon: -77.3431 }, "BS"],
  ["Port Vila", { lat: -17.7404, lon: 168.321 }, "VU"],
  ["Rio de Janeiro (Candelária)", { lat: -22.901, lon: -43.1773 }, "BR"],
  ["Rio de Janeiro (Copacabana's beach)", { lat: -22.9711, lon: -43.1822 }, "BR"],
];
const SEA = { lat: -30.5, lon: -140.5 };

test("g2: each named point takes its own country from the outlines", () => {
  for (const [where, p, code] of POINTS) {
    assert.equal(countryAtPoint(p), code, where);
    assert.equal(countryAtPoint(p, "ZZ"), code, `${where}: a stated country does not change the answer`);
    const stated = c3(p, code);
    assert.equal(stated.result, "pass", `${where} stated as ${code}: ${stated.note}`);
    const derived = c3(p, null);
    assert.equal(derived.result, "pass", `${where} with no country stated: ${derived.note}`);
    assert.match(derived.note, new RegExp(`registered as ${code}`));
  }
});

test("g2: each side of a border fails when stated as its neighbour", () => {
  const pairs = [
    ["Strasbourg stated as Germany", { lat: 48.5819, lon: 7.751 }, "DE", /outside Germany, in France|more than 2 km outside Germany/],
    ["Kehl stated as France", { lat: 48.5733, lon: 7.8155 }, "FR", /outside France, in Germany/],
    ["Tijuana stated as the United States", { lat: 32.5149, lon: -117.0382 }, "US", /Mexico/],
    ["San Diego stated as Mexico", { lat: 32.7157, lon: -117.1611 }, "MX", /United States/],
    ["Wellington stated as Australia", { lat: -41.2849, lon: 174.7787 }, "AU", /outside Australia, in New Zealand/],
  ];
  for (const [where, p, code, note] of pairs) {
    const r = c3(p, code);
    assert.equal(r.result, "fail", where);
    assert.match(r.note, note, where);
    assert.match(r.note, /move the pin or correct the country/, `${where}: the remedy is given`);
  }
});

test("g2: a point within 2 km of an outline takes that country; beyond it, none", () => {
  assert.equal(NEAR_KM, 2);
  const offshore = { lat: -41.275, lon: 174.795 }; // in Wellington harbour, about 0.75 km from the shore
  const near = countryAtOutline(offshore);
  assert.equal(near.code, "NZ");
  assert.equal(near.how, "near");
  assert.ok(near.km > 0 && near.km <= 2, String(near.km));
  assert.equal(testOutline(offshore, "NZ").result, "near");
  assert.equal(c3(offshore, "NZ").result, "pass");
  // kehl is within 2 km of france's outline, but inside germany's, so it is german
  assert.equal(testOutline({ lat: 48.5733, lon: 7.8155 }, "FR").result, "near");
  assert.equal(countryAtPoint({ lat: 48.5733, lon: 7.8155 }), "DE");
});

test("g2 and g3: a point in open sea fails c3, says it will be registered as ZZ, and mints ZZ", async () => {
  assert.equal(countryAtOutline(SEA).how, "none");
  assert.equal(countryAtPoint(SEA, "NZ"), null);
  const derived = c3(SEA, null);
  assert.equal(derived.result, "fail");
  assert.match(derived.note, /registered as ZZ/);
  assert.match(derived.note, /a reviewer may override/);
  assert.equal(c3(SEA, "NZ").result, "fail");
  assert.equal(registrationWords(SEA).country, "ZZ");
  const id = await mintPlaceId(registrationCountry(countryAtPoint(SEA)), async () => false);
  assert.match(id, /^ZZ-\d{2}-\d{2}-\d{5}$/);
  // no c3 failure is left once a reviewer overrides it
  const list = runChecks({ authorKind: "ra", basis: "visited", isNewPlace: true, nearbyOpen: 0, nearbyKnown: [], proposal: [{ facet: "tradition", value: "christian", reason: "the ship's chaplain" }], location: SEA }, at);
  assert.equal(hasFailure(list), true);
  assert.equal(hasFailure(list.map((c) => (c.check === "C3" ? { ...c, override: { reason: "a chapel at sea", by: "r", at } } : c))), false);
});

test("g3: each pilot country mints its own code from the point, whatever the browser stated", async () => {
  const PILOT = [
    ["NZ", { lat: -43.5309, lon: 172.6365 }],
    ["FR", { lat: 48.853, lon: 2.3499 }],
    ["FR", { lat: 43.2965, lon: 5.3698 }],
    ["MX", { lat: 25.6866, lon: -100.3161 }],
    ["MX", { lat: 19.4326, lon: -99.1332 }],
    ["BR", { lat: -15.7939, lon: -47.8828 }],
    ["BS", { lat: 25.0778, lon: -77.3431 }],
    ["VU", { lat: -17.7404, lon: 168.321 }],
  ];
  for (const [code, p] of PILOT) {
    for (const stated of [null, code, "US", "ZZ"]) {
      const country = registrationCountry(countryAtPoint(p, stated));
      assert.equal(country, code, `${code} at ${p.lat},${p.lon} stated ${stated}`);
    }
    const id = await mintPlaceId(registrationCountry(countryAtPoint(p)), async () => false);
    assert.match(id, new RegExp(`^${code}-\\d{2}-\\d{2}-\\d{5}$`));
    assert.equal(checkPlaceId(id).ok, true);
    assert.equal(registrationWords(p).country, code);
  }
});

test("g1: the outlines' module is the recorded one and stays small", () => {
  const here = fileURLToPath(new URL("./countries/", import.meta.url));
  const generated = readFileSync(here + "outlines.generated.ts");
  const readme = readFileSync(here + "README.md", "utf8");
  const hash = createHash("sha256").update(generated).digest("hex");
  assert.ok(readme.includes(hash), "README.md records the generated module's SHA-256");
  assert.match(readme, /Natural Earth/);
  assert.match(readme, /5\.1\.1/);
  assert.match(readme, /public domain/i);
  assert.ok(statSync(here + "outlines.generated.ts").size < 800_000, "the outlines stay under 800 KB");
});
