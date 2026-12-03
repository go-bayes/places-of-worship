#!/usr/bin/env node
// write one small outline file per country from the border-handoff manifest
// (apps/regions/_shared/data/region-bboxes.json), so a country page can draw
// its home shade from its own outline without reading the whole manifest:
//
//   apps/regions/_shared/data/outlines/<code>.json
//
// each holds the manifest's own entry for that country, in the manifest's
// shape ({ note, regions: [entry] }), so the same reader serves both.
//
//   node scripts/build_country_outlines.mjs           rewrite the files
//   node scripts/build_country_outlines.mjs --check   exit 1 if any is stale
//
// rerun after scripts/build_region_bboxes.py.

import { readFileSync, writeFileSync, existsSync, mkdirSync, readdirSync, unlinkSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const MANIFEST = "apps/regions/_shared/data/region-bboxes.json";
const DIR = "apps/regions/_shared/data/outlines";
const NOTE = "one entry of region-bboxes.json, written by scripts/build_country_outlines.mjs";

export function outlineFiles(manifest) {
  const files = {};
  for (const region of manifest.regions || []) {
    if (!region || !/^[a-z][a-z0-9-]*$/.test(String(region.code || "")) || !Array.isArray(region.rings) || !region.rings.length) continue;
    files[`${DIR}/${region.code}.json`] = `${JSON.stringify({ note: NOTE, regions: [region] })}\n`;
  }
  return files;
}

function main() {
  const check = process.argv.includes("--check");
  const files = outlineFiles(JSON.parse(readFileSync(join(ROOT, MANIFEST), "utf8")));
  if (!check) mkdirSync(join(ROOT, DIR), { recursive: true });
  const stale = [];
  for (const [path, text] of Object.entries(files)) {
    const full = join(ROOT, path);
    if (existsSync(full) && readFileSync(full, "utf8") === text) continue;
    stale.push(path);
    if (!check) writeFileSync(full, text);
  }
  if (existsSync(join(ROOT, DIR))) {
    for (const name of readdirSync(join(ROOT, DIR))) {
      if (`${DIR}/${name}` in files) continue;
      stale.push(`${DIR}/${name} (not in the manifest)`);
      if (!check) unlinkSync(join(ROOT, DIR, name));
    }
  }
  if (check && stale.length) {
    console.error(`country outlines are stale; run node scripts/build_country_outlines.mjs:\n  ${stale.join("\n  ")}`);
    process.exit(1);
  }
  console.log(check ? `country outlines current (${Object.keys(files).length} files)` : `wrote ${stale.length} of ${Object.keys(files).length} outline files`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main();
