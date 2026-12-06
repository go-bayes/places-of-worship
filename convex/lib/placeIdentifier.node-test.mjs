import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { PLACE_ID_FORM, checkPlaceId, countryDigits, dammCheckDigit, placeIdFrom } from "./placeIdentifier.ts";

const fixture = JSON.parse(readFileSync(new URL("../../schemas/fixtures/place-identifier-vectors.json", import.meta.url), "utf8"));
const known = new Set(fixture.known_countries);

test("damm digits match the published examples", () => {
  assert.equal(dammCheckDigit("572"), 4);
  assert.equal(dammCheckDigit("5724".slice(0, 3) + "4"), 0);
});

test("the country reads as two-digit letter numbers", () => {
  assert.equal(countryDigits("NZ"), "1426");
  assert.equal(countryDigits("AZ"), "0126");
  assert.throws(() => countryDigits("nz"));
});

test("the form's own example is a valid identifier", () => {
  assert.equal(placeIdFrom("NZ", "48270391"), "NZ-48-27-03914");
  assert.equal(PLACE_ID_FORM.groups.reduce((a, b) => a + b, 0), PLACE_ID_FORM.randomDigits + 1);
});

test("every shared vector gives its expected result", () => {
  for (const v of fixture.vectors) {
    const result = checkPlaceId(v.id, v.known_countries ? known : undefined);
    assert.equal(result.ok ? "valid" : result.reason, v.expect, `${v.case}: ${v.id}`);
  }
});

test("the vectors cover every case the brief names", () => {
  const cases = new Set(fixture.vectors.map((v) => v.case));
  for (const c of ["valid", "wrong_country", "single_digit_error", "adjacent_swap", "malformed"]) assert.ok(cases.has(c), c);
});

test("every single wrong digit and every adjacent swap is caught", () => {
  for (const id of fixture.vectors.filter((v) => v.case === "valid").map((v) => v.id)) {
    const chars = [...id];
    chars.forEach((ch, i) => {
      if (!/\d/.test(ch)) return;
      for (let d = 0; d < 10; d += 1) {
        if (String(d) === ch) continue;
        const wrong = [...chars];
        wrong[i] = String(d);
        assert.equal(checkPlaceId(wrong.join("")).ok, false, wrong.join(""));
      }
      if (i + 1 < chars.length && /\d/.test(chars[i + 1]) && chars[i + 1] !== ch) {
        const swapped = [...chars];
        [swapped[i], swapped[i + 1]] = [swapped[i + 1], swapped[i]];
        assert.equal(checkPlaceId(swapped.join("")).ok, false, swapped.join(""));
      }
    });
  }
});

test("a single wrong digit inside the country's letter numbers is caught", () => {
  // nz is 14 26; ny (14 25) differs in one digit of the check string
  const id = placeIdFrom("NZ", "12345678");
  assert.equal(checkPlaceId(`NY${id.slice(2)}`).ok, false);
});
