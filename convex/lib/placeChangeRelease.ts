// helpers of the lead's release (portal climb, round 3): the seeded draw of a
// batch's sample, the generalised location of a lane-3 release, and the
// identifier minted for a new place at its first release.
import { placeIdFrom, PLACE_ID_FORM } from "./placeIdentifier";
import { sha256 } from "./sha256";

// a shuffle drawn from a recorded seed: the same seed and the same list give
// the same order, so a batch's sample can be drawn again from its record
export function seededOrder(serials: readonly number[], seed: string): number[] {
  const order = [...serials];
  for (let i = order.length - 1; i > 0; i -= 1) {
    const j = parseInt(sha256(`${seed}:${i}`).slice(0, 12), 16) % (i + 1);
    [order[i], order[j]] = [order[j]!, order[i]!];
  }
  return order;
}

// the sample: the first `size` of the seeded order, in serial order
export function drawSample(serials: readonly number[], seed: string, size: number): number[] {
  return seededOrder(serials, seed).slice(0, Math.max(0, Math.min(size, serials.length))).sort((a, b) => a - b);
}

// a lane-3 release's stated precision: rounded to 0.01 degree (about 1 km)
// or 0.1 degree (about 10 km)
export const PRECISIONS = { "1km": { decimals: 2, words: "about 1 km (0.01 degree)" }, "10km": { decimals: 1, words: "about 10 km (0.1 degree)" } } as const;
export type Precision = keyof typeof PRECISIONS;

export function generalise(location: { lat: number; lon: number }, precision: Precision): { lat: number; lon: number } {
  const f = 10 ** PRECISIONS[precision].decimals;
  return { lat: Math.round(location.lat * f) / f, lon: Math.round(location.lon * f) / f };
}

// the country an identifier carries: the place's country at registration, or
// ZZ where none can be published
export function registrationCountry(code: string | null | undefined): string {
  const c = (code ?? "").toUpperCase();
  return /^[A-Z]{2}$/.test(c) ? c : PLACE_ID_FORM.unknownCountry;
}

// eight random digits from a source of numbers in [0, 1)
export function randomDigits(random: () => number = Math.random): string {
  let out = "";
  for (let i = 0; i < PLACE_ID_FORM.randomDigits; i += 1) out += String(Math.floor(random() * 10) % 10);
  return out;
}

// a fresh identifier: drawn until `taken` refuses none, at most twenty draws
export async function mintPlaceId(country: string, taken: (id: string) => Promise<boolean>, random: () => number = Math.random): Promise<string> {
  for (let i = 0; i < 20; i += 1) {
    const id = placeIdFrom(registrationCountry(country), randomDigits(random));
    if (!(await taken(id))) return id;
  }
  throw new Error("No free place identifier was drawn in twenty tries.");
}
