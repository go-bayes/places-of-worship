// place identifiers: the form is defined here and nowhere else, so a ruling
// that changes it changes this file and its shared test vectors
// (schemas/fixtures/place-identifier-vectors.json).
//
// form: CC-DD-DD-DDDDD, e.g. NZ-48-27-03914. CC is the country at
// registration (iso 3166-1 alpha-2, or ZZ where no country can be
// published); the nine digits are eight drawn at random and one damm check
// digit computed over the country as two-digit letter numbers (A=01 ... Z=26)
// followed by the eight digits. the digits mean nothing.

export const PLACE_ID_FORM = {
  countryLetters: 2,
  // digit groups after the country, in order; the last digit of the last
  // group is the check digit
  groups: [2, 2, 5] as const,
  randomDigits: 8,
  separator: "-",
  unknownCountry: "ZZ",
} as const;

const PATTERN = new RegExp(
  `^([A-Z]{${PLACE_ID_FORM.countryLetters}})${PLACE_ID_FORM.groups.map((n) => `${PLACE_ID_FORM.separator}(\\d{${n}})`).join("")}$`,
);

// damm's totally anti-symmetric quasigroup of order 10
const DAMM: readonly (readonly number[])[] = [
  [0, 3, 1, 7, 5, 9, 8, 6, 4, 2],
  [7, 0, 9, 2, 1, 5, 4, 8, 6, 3],
  [4, 2, 0, 6, 8, 7, 1, 3, 5, 9],
  [1, 7, 5, 0, 9, 8, 3, 4, 2, 6],
  [6, 1, 2, 3, 0, 4, 5, 9, 7, 8],
  [3, 6, 7, 4, 2, 0, 9, 5, 8, 1],
  [5, 8, 6, 9, 7, 2, 0, 1, 3, 4],
  [8, 9, 4, 5, 3, 6, 2, 0, 1, 7],
  [9, 4, 3, 8, 6, 1, 7, 2, 0, 5],
  [2, 5, 8, 1, 4, 3, 6, 7, 9, 0],
];

function dammInterim(digits: string): number {
  let interim = 0;
  for (const ch of digits) {
    const d = ch.charCodeAt(0) - 48;
    if (d < 0 || d > 9) throw new Error(`not a digit: ${ch}`);
    interim = DAMM[interim]![d]!;
  }
  return interim;
}

export function dammCheckDigit(digits: string): number {
  return dammInterim(digits);
}

// the country as the check digit reads it: A=01 ... Z=26 for each letter
export function countryDigits(country: string): string {
  if (!/^[A-Z]{2}$/.test(country)) throw new Error(`not a country code: ${country}`);
  return [...country].map((ch) => String(ch.charCodeAt(0) - 64).padStart(2, "0")).join("");
}

function format(country: string, nine: string): string {
  const parts: string[] = [];
  let at = 0;
  for (const n of PLACE_ID_FORM.groups) {
    parts.push(nine.slice(at, at + n));
    at += n;
  }
  return [country, ...parts].join(PLACE_ID_FORM.separator);
}

// an identifier from a country and the eight random digits. drawing the
// digits and refusing a collision are the registry's work
export function placeIdFrom(country: string, randomDigits: string): string {
  if (!new RegExp(`^\\d{${PLACE_ID_FORM.randomDigits}}$`).test(randomDigits)) {
    throw new Error(`expected ${PLACE_ID_FORM.randomDigits} digits`);
  }
  const check = dammCheckDigit(countryDigits(country) + randomDigits);
  return format(country, randomDigits + String(check));
}

export type PlaceIdCheck =
  | { ok: true; country: string; randomDigits: string; checkDigit: number }
  | { ok: false; reason: "form" | "check_digit" | "unknown_country" };

// checks the form, the country against a supplied code table when one is
// given, and the check digit. one decimal check digit cannot catch every
// wrong country letter; the code table and the registry's lookup guard it
export function checkPlaceId(value: string, knownCountries?: ReadonlySet<string>): PlaceIdCheck {
  const match = PATTERN.exec(value);
  if (!match) return { ok: false, reason: "form" };
  const country = match[1]!;
  const nine = match.slice(2).join("");
  if (knownCountries && country !== PLACE_ID_FORM.unknownCountry && !knownCountries.has(country)) {
    return { ok: false, reason: "unknown_country" };
  }
  if (dammInterim(countryDigits(country) + nine) !== 0) return { ok: false, reason: "check_digit" };
  return { ok: true, country, randomDigits: nine.slice(0, PLACE_ID_FORM.randomDigits), checkDigit: Number(nine.at(-1)) };
}
