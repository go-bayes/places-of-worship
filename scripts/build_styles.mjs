#!/usr/bin/env node
// write the minified copies of the three stylesheets the map pages load.
// the readable sources stay the files people edit (and the files the
// portal, review, overview and guide pages still load); this script emits
// a .min.css beside each one:
//
//   apps/shared/map-shell.css               -> apps/shared/map-shell.min.css
//   apps/global/styles/maplibre-flat.css    -> apps/global/styles/maplibre-flat.min.css
//   apps/regions/_shared/region-map.css     -> apps/regions/_shared/region-map.min.css
//
//   node scripts/build_styles.mjs           rewrite the minified files
//   node scripts/build_styles.mjs --check   exit 1 if any is stale or missing
//
// rerun after every edit to one of the sources, then bump that sheet's
// stamp on the pages.

import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { transformSync } from "esbuild";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
export const SOURCES = [
  "apps/shared/map-shell.css",
  "apps/global/styles/maplibre-flat.css",
  "apps/regions/_shared/region-map.css"
];

export function minifiedPath(source) {
  return source.replace(/\.css$/, ".min.css");
}

export function minifyCss(text, name) {
  // no target: every selector, unit and rule is kept as written, with no
  // lowering for older browsers
  const banner = `/* generated from ${name} by scripts/build_styles.mjs: edit the source and rerun */`;
  return `${banner}\n${transformSync(text, { loader: "css", minify: true, legalComments: "none", charset: "utf8" }).code}`;
}

export function outputs(read = (path) => readFileSync(join(ROOT, path), "utf8")) {
  const files = {};
  for (const source of SOURCES) files[minifiedPath(source)] = minifyCss(read(source), basename(source));
  return files;
}

function main() {
  const check = process.argv.includes("--check");
  const files = outputs();
  const stale = [];
  for (const [path, text] of Object.entries(files)) {
    const full = join(ROOT, path);
    const now = existsSync(full) ? readFileSync(full, "utf8") : null;
    if (now === text) continue;
    stale.push(path);
    if (!check) writeFileSync(full, text);
  }
  if (check && stale.length) {
    console.error(`minified stylesheets are stale; run node scripts/build_styles.mjs:\n  ${stale.join("\n  ")}`);
    process.exit(1);
  }
  console.log(check ? `minified stylesheets current (${Object.keys(files).length} files)` : `wrote ${stale.length} of ${Object.keys(files).length} files`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main();
