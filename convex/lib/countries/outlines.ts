// country outlines for c3 and for minting a place's identifier (portal climb,
// round 4). the outlines are natural earth's admin-0 countries, simplified and
// encoded in outlines.generated.ts (source, version and hash in README.md).
// a point inside one country's outline takes that country; a point inside
// none takes the nearest country whose outline lies within NEAR_KM of it;
// otherwise no country can be published and the identifier takes ZZ.
import { OUTLINE_QUANTUM, OUTLINE_ROWS } from "./outlines.generated";

export const NEAR_KM = 2;
export const OUTLINE_SOURCE = "Natural Earth admin-0 countries";

interface Ring {
  // interleaved longitude, latitude
  pts: Float64Array;
  west: number;
  south: number;
  east: number;
  north: number;
}
interface Outline {
  code: string;
  name: string;
  rings: Ring[];
}

let table: Map<string, Outline> | null = null;

function decodeRing(str: string): Ring {
  const out: number[] = [];
  let i = 0;
  let lat = 0;
  let lon = 0;
  const next = (): number => {
    let shift = 0;
    let result = 0;
    let b: number;
    do {
      b = str.charCodeAt(i++) - 63;
      result |= (b & 0x1f) << shift;
      shift += 5;
    } while (b >= 0x20);
    return result & 1 ? ~(result >> 1) : result >> 1;
  };
  let west = 180;
  let south = 90;
  let east = -180;
  let north = -90;
  while (i < str.length) {
    lat += next();
    lon += next();
    const x = lon * OUTLINE_QUANTUM;
    const y = lat * OUTLINE_QUANTUM;
    out.push(x, y);
    if (x < west) west = x;
    if (x > east) east = x;
    if (y < south) south = y;
    if (y > north) north = y;
  }
  return { pts: Float64Array.from(out), west, south, east, north };
}

// decoded once per process, on first use
function outlines(): Map<string, Outline> {
  if (table) return table;
  table = new Map();
  for (const [code, name, , , , , encoded] of OUTLINE_ROWS) {
    table.set(code, { code, name, rings: encoded.split(" ").map(decodeRing) });
  }
  return table;
}

export function hasOutline(code: string | null | undefined): boolean {
  return !!code && outlines().has(code.toUpperCase());
}

export function outlineName(code: string): string | null {
  return outlines().get(code.toUpperCase())?.name ?? null;
}

function validPoint(p: { lat: number; lon: number }): boolean {
  return Number.isFinite(p.lat) && Number.isFinite(p.lon) && Math.abs(p.lat) <= 90 && Math.abs(p.lon) <= 180;
}

// even-odd over every ring of the country: holes and separate polygons alike
function inside(p: { lat: number; lon: number }, o: Outline): boolean {
  let hit = false;
  for (const r of o.rings) {
    if (p.lon < r.west || p.lon > r.east || p.lat < r.south || p.lat > r.north) continue;
    const a = r.pts;
    const n = a.length / 2;
    for (let i = 0, j = n - 1; i < n; j = i++) {
      const xi = a[2 * i]!;
      const yi = a[2 * i + 1]!;
      const xj = a[2 * j]!;
      const yj = a[2 * j + 1]!;
      if (yi > p.lat !== yj > p.lat && p.lon < ((xj - xi) * (p.lat - yi)) / (yj - yi) + xi) hit = !hit;
    }
  }
  return hit;
}

// the distance in km from the point to the country's outline, when it is
// within `limit` km; otherwise Infinity. a local flat projection is enough
// at this range
function kmTo(p: { lat: number; lon: number }, o: Outline, limit: number): number {
  const ky = 110.574;
  const kx = 111.32 * Math.cos((p.lat * Math.PI) / 180);
  const dLat = limit / ky;
  const dLon = kx > 1e-6 ? limit / kx : 360;
  let best = Infinity;
  for (const r of o.rings) {
    if (p.lon < r.west - dLon || p.lon > r.east + dLon || p.lat < r.south - dLat || p.lat > r.north + dLat) continue;
    const a = r.pts;
    const n = a.length / 2;
    for (let i = 0, j = n - 1; i < n; j = i++) {
      const ax = (a[2 * j]! - p.lon) * kx;
      const ay = (a[2 * j + 1]! - p.lat) * ky;
      const bx = (a[2 * i]! - p.lon) * kx;
      const by = (a[2 * i + 1]! - p.lat) * ky;
      const dx = bx - ax;
      const dy = by - ay;
      const len = dx * dx + dy * dy;
      let t = len > 0 ? -(ax * dx + ay * dy) / len : 0;
      t = t < 0 ? 0 : t > 1 ? 1 : t;
      const d = Math.hypot(ax + t * dx, ay + t * dy);
      if (d < best) best = d;
    }
  }
  return best <= limit ? best : Infinity;
}

export type OutlineTest = { result: "inside" | "near" | "outside"; km?: number } | null;

// the point against one country's outline: inside, within NEAR_KM, or
// outside; null when no outline is held for the code
export function testOutline(p: { lat: number; lon: number }, code: string): OutlineTest {
  const o = outlines().get(code.toUpperCase());
  if (!o || !validPoint(p)) return null;
  if (inside(p, o)) return { result: "inside" };
  const km = kmTo(p, o, NEAR_KM);
  return Number.isFinite(km) ? { result: "near", km: Math.round(km * 100) / 100 } : { result: "outside" };
}

export interface CountryAt {
  code: string | null;
  how: "inside" | "near" | "none";
  km?: number;
}

// the country of a point from the outlines alone (never from what a browser
// stated): the country whose outline holds it; else the nearest outline within
// NEAR_KM; else none
export function countryAtOutline(p: { lat: number; lon: number }): CountryAt {
  if (!validPoint(p)) return { code: null, how: "none" };
  const near: { code: string; km: number }[] = [];
  for (const o of outlines().values()) {
    if (inside(p, o)) return { code: o.code, how: "inside" };
  }
  for (const o of outlines().values()) {
    const km = kmTo(p, o, NEAR_KM);
    if (Number.isFinite(km)) near.push({ code: o.code, km });
  }
  if (!near.length) return { code: null, how: "none" };
  near.sort((a, b) => a.km - b.km);
  return { code: near[0]!.code, how: "near", km: Math.round(near[0]!.km * 100) / 100 };
}
