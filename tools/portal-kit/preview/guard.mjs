#!/usr/bin/env node
// the leak guard of the batch-review preview (round 1, p3): nothing from an
// excluded source and no withheld coordinate may reach a preview
// response, an artefact or a log. the same scan runs in three places: over
// an import's planned calls before any is sent (preview/import.mjs), over
// the kit's artefacts and logs in continuous integration (synthetic
// sentinels), and over the preview's own tables and logs after the real
// import (preview/scan.mjs).
//
//   node tools/portal-kit/preview/guard.mjs scan PATH [PATH ...]
//
// a finding names the kind and where it was found (file and line, or the
// field's path) and never the matched text, so the guard's own output
// cannot carry what it looks for.
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

// no real source id is written in this repository. the excluded sources are
// named at run time by the lead (POW_BATCH_REVIEW_DENY, source or batch ids
// separated by commas or white space); the synthetic sentinel below is always
// refused, so the tests and continuous integration exercise the same check
export const EXCLUDED_SENTINEL = "syn-excluded-source";
export const excludedIds = (env = process.env) => [EXCLUDED_SENTINEL, ...String(env.POW_BATCH_REVIEW_DENY || "").split(/[\s,]+/).map((s) => s.trim()).filter(Boolean)];
const hasExcluded = (s) => excludedIds().some((id) => s.includes(id));

// the box that holds Brazil, a little widened; no other source of the first
// batch (New Zealand, Vanuatu, the Bahamas, France, Mexico) has a place in it
export const BRAZIL_BOX = Object.freeze({ latMin: -34.5, latMax: 5.6, lonMin: -74.5, lonMax: -28.5 });
export const inBrazil = (lat, lon) => Number.isFinite(lat) && Number.isFinite(lon) && lat >= BRAZIL_BOX.latMin && lat <= BRAZIL_BOX.latMax && lon >= BRAZIL_BOX.lonMin && lon <= BRAZIL_BOX.lonMax;

// keys that hold a position, and keys that hold a map or street link
const POSITION_KEY = /^(lat|lng|lon|long|latitude|longitude|location|point|geometry|geom|coordinates|coords|coord|position|centroid|bbox|x|y|easting|northing|geo|geohash|plus_code)$/i;
const LINK_KEY = /(map|street_?view|osm|tile)s?(_?(url|link|href))?$/i;

// map and street links: any of these on a Brazilian card is a leak, whatever
// numbers it holds
const MAP_LINK = /(google\.[a-z.]+\/maps|maps\.google\.|goo\.gl\/maps|maps\.app\.goo\.gl|openstreetmap\.org|osm\.org|maps\.apple\.com|bing\.com\/maps|waze\.com|here\.com\/|mapillary|\bcbll=|\bll=|\bmlat=|#map=|\bgeo:-?\d|what3words|plus\.codes)/i;
// a decimal number with at least two places, as a coordinate is written
const DECIMAL = "[-+−]?\\d{1,3}\\.\\d{2,}";
// two of them a few characters apart: "lat, lon", "lat lon", "lat/lon",
// "lat&mlon=lon", '"lat":lat,"lon":lon'
const PAIR = new RegExp(`(${DECIMAL})[^0-9+\\-−.]{1,12}?(${DECIMAL})`, "g");
// degrees, minutes and seconds south and west
const DMS = /\b\d{1,2}\s*[°º]\s*\d{1,2}\s*['′]\s*(?:\d{1,2}(?:[.,]\d+)?\s*["″]\s*)?[S]\b[\s,;]*\d{1,2}\s*[°º]\s*\d{1,2}\s*['′]\s*(?:\d{1,2}(?:[.,]\d+)?\s*["″]\s*)?[WO]\b/i;
const num = (s) => Number(String(s).replace("−", "-").replace("+", ""));

// the decimal pairs in a text that fall in the box, either way round
export function brazilPairs(text) {
  const found = [];
  for (const m of String(text).matchAll(PAIR)) {
    const a = num(m[1]);
    const b = num(m[2]);
    if (inBrazil(a, b) || inBrazil(b, a)) found.push(m.index);
  }
  return found;
}

// the leaks in one piece of text; `brazilian` is true for text on a
// Brazilian card, where any pair of decimals and any map link is a leak
export function scanText(text, { brazilian = false } = {}) {
  const s = String(text);
  const kinds = [];
  if (hasExcluded(s)) kinds.push("excluded source");
  if (brazilPairs(s).length) kinds.push("coordinate in the Brazil box");
  if (DMS.test(s)) kinds.push("coordinate in degrees south and west");
  if (brazilian) {
    if (MAP_LINK.test(s)) kinds.push("map or street link on a Brazilian card");
    else if ([...s.matchAll(PAIR)].length && !kinds.includes("coordinate in the Brazil box")) kinds.push("decimal pair on a Brazilian card");
  }
  return kinds;
}

// an object whose coordinates are withheld (the import's policy flag, on a
// batch, a card or a call's batch) puts everything under it in the withheld
// context
const isBrazilian = (o) => o.coordinates_withheld === true || (o.policy && typeof o.policy === "object" && o.policy.coordinates_withheld === true);
const isNumberPair = (v) => Array.isArray(v) && v.length >= 2 && typeof v[0] === "number" && typeof v[1] === "number";
const present = (v) => v !== null && v !== undefined && v !== "" && !(Array.isArray(v) && !v.length) && !(typeof v === "object" && !Array.isArray(v) && !Object.keys(v).length);

function collector() {
  const findings = [];
  const seen = new Set();
  const add = (kind, where) => {
    const k = `${kind} @ ${where}`;
    if (seen.has(k)) return;
    seen.add(k);
    findings.push({ kind, where });
  };
  return { findings, add };
}

// the leaks in a value (a response, a planned call, a stored document): a
// list of { kind, where }, where is the field's path and never its value.
// an object whose source or batch is Brazilian puts everything under it in
// the Brazilian context, where a position field of any value is a leak
export function scanValue(value, { where = "$", brazilian = false } = {}) {
  const { findings, add } = collector();
  const walk = (v, at, br) => {
    if (typeof v === "string") {
      for (const kind of scanText(v, { brazilian: br })) add(kind, at);
      return;
    }
    if (v === null || typeof v !== "object") return;
    if (Array.isArray(v)) {
      if (isNumberPair(v) && (inBrazil(v[1], v[0]) || inBrazil(v[0], v[1])) && (!Number.isInteger(v[0]) || !Number.isInteger(v[1]))) add("coordinate in the Brazil box", at);
      v.forEach((x, i) => walk(x, `${at}[${i}]`, br));
      return;
    }
    const here = br || isBrazilian(v);
    const lat = v.lat ?? v.latitude ?? v.y;
    const lon = v.lon ?? v.lng ?? v.long ?? v.longitude ?? v.x;
    if (typeof lat === "number" && typeof lon === "number" && inBrazil(lat, lon)) add("coordinate in the Brazil box", at);
    for (const [k, x] of Object.entries(v)) {
      const path = `${at}.${k}`;
      if (hasExcluded(k)) add("excluded source", path);
      if (here && present(x) && (POSITION_KEY.test(k) || (LINK_KEY.test(k) && typeof x === "string"))) add("position or map field on a Brazilian card", path);
      walk(x, path, here);
    }
  };
  walk(value, where, brazilian);
  return findings;
}

// the leaks in a file: json and json lines are read as values, so the
// Brazilian context applies; other text line by line; a binary file (a local
// backend's store) only for the source id and the synthetic sentinels
export function scanFile(path, { sentinels = [] } = {}) {
  const buf = readFileSync(path);
  const { findings, add } = collector();
  if (buf.includes(0)) {
    const text = buf.toString("latin1");
    if (hasExcluded(text)) add("excluded source", path);
    if (sentinels.some((s) => text.includes(s))) add("synthetic sentinel", path);
    return findings;
  }
  const text = buf.toString("utf8");
  text.split("\n").forEach((line, i) => {
    const at = `${path}:${i + 1}`;
    let parsed;
    if (/^\s*[{[]/.test(line)) {
      try { parsed = JSON.parse(line); } catch {}
    }
    const found = parsed === undefined ? scanText(line).map((kind) => ({ kind, where: at })) : scanValue(parsed, { where: at });
    for (const f of found) add(f.kind, f.where);
    if (sentinels.some((s) => line.includes(s))) add("synthetic sentinel", at);
  });
  if (/\.json$/.test(path)) {
    let whole;
    try { whole = JSON.parse(text); } catch {}
    if (whole !== undefined) for (const f of scanValue(whole, { where: path })) add(f.kind, f.where);
  }
  return findings;
}

// every file under the paths given
export function scanPaths(paths, options = {}) {
  const findings = [];
  let files = 0;
  const visit = (p) => {
    if (!existsSync(p)) return;
    const st = statSync(p);
    if (st.isDirectory()) {
      for (const name of readdirSync(p)) if (name !== "node_modules") visit(join(p, name));
      return;
    }
    if (!st.isFile()) return;
    files += 1;
    findings.push(...scanFile(p, options));
  };
  for (const p of paths) visit(resolve(p));
  return { files, findings };
}

// the report of a scan: counts and places, never a value
export function report(findings) {
  const byKind = {};
  for (const f of findings) byKind[f.kind] = (byKind[f.kind] || 0) + 1;
  return [
    ...Object.entries(byKind).map(([kind, n]) => `  ${kind}: ${n}`),
    ...findings.slice(0, 50).map((f) => `  at ${f.where}: ${f.kind}`),
    ...(findings.length > 50 ? [`  and ${findings.length - 50} more`] : []),
  ];
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const [mode, ...paths] = process.argv.slice(2);
  if (mode !== "scan" || !paths.length) {
    console.error("usage: guard.mjs scan PATH [PATH ...]");
    process.exit(2);
  }
  const { SENTINEL_STRINGS } = await import("./sentinels.mjs");
  const { files, findings } = scanPaths(paths, { sentinels: SENTINEL_STRINGS });
  if (findings.length) {
    console.error(`leak guard: ${findings.length} finding(s) in ${files} file(s); values withheld`);
    for (const line of report(findings)) console.error(line);
    process.exit(1);
  }
  console.log(`leak guard: ${files} file(s) scanned; no excluded source, no withheld coordinate, no sentinel`);
}
