#!/usr/bin/env node
// write the display copy of a census boundary file: the same areas and
// properties with coordinates rounded to five decimal places (about a metre)
// and the points that rounding makes repeat dropped. the map draws and
// tests points against the copy; the source file stays as published.
//
//   node scripts/build_display_boundaries.mjs           rewrite the copies
//   node scripts/build_display_boundaries.mjs --check   exit 1 if any is stale
//
// rerun after replacing a source boundary file.

import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
// [source, display copy]
export const COPIES = [
  ["apps/regions/nz/data/territorial_authorities.geojson", "apps/regions/nz/data/territorial_authorities.display.geojson"]
];
const PLACES = 1e5;

const round = (value) => Math.round(value * PLACES) / PLACES;

// a ring rounded, without the repeats rounding makes; a ring that falls to
// fewer than four points keeps its rounded points as they are
export function roundRing(ring) {
  const out = [];
  for (const point of ring) {
    const next = [round(point[0]), round(point[1])];
    const last = out[out.length - 1];
    if (last && last[0] === next[0] && last[1] === next[1]) continue;
    out.push(next);
  }
  if (out.length >= 4) return out;
  return ring.map((point) => [round(point[0]), round(point[1])]);
}

export function roundGeometry(geometry) {
  if (!geometry) return geometry;
  if (geometry.type === "Polygon") return { ...geometry, coordinates: geometry.coordinates.map(roundRing) };
  if (geometry.type === "MultiPolygon") return { ...geometry, coordinates: geometry.coordinates.map((polygon) => polygon.map(roundRing)) };
  throw new Error(`unexpected geometry ${geometry.type}`);
}

export function displayCopy(collection) {
  return `${JSON.stringify({ ...collection, features: collection.features.map((f) => ({ ...f, geometry: roundGeometry(f.geometry) })) })}\n`;
}

function main() {
  const check = process.argv.includes("--check");
  const stale = [];
  for (const [source, target] of COPIES) {
    const text = displayCopy(JSON.parse(readFileSync(join(ROOT, source), "utf8")));
    const full = join(ROOT, target);
    if (existsSync(full) && readFileSync(full, "utf8") === text) continue;
    stale.push(target);
    if (!check) writeFileSync(full, text);
  }
  if (check && stale.length) {
    console.error(`display boundaries are stale; run node scripts/build_display_boundaries.mjs:\n  ${stale.join("\n  ")}`);
    process.exit(1);
  }
  console.log(check ? `display boundaries current (${COPIES.length})` : `wrote ${stale.length} of ${COPIES.length} display boundaries`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main();
