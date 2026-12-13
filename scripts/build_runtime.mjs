#!/usr/bin/env node
// write the minified copy of the shared map runtime that every map page
// loads. the readable source, apps/regions/_shared/region-map.js, stays the
// file people edit and still runs on its own; this script emits from it:
//
//   apps/regions/_shared/region-map.min.js          the runtime every page loads
//   apps/regions/_shared/region-map.<part>.min.js   one per block marked
//                                                   // @lazy-begin <part> ... // @lazy-end <part>
//
// a marked block is left out of region-map.min.js and loaded on first use
// (loadRuntimePart in the source). each marked block ends by calling
// runtimePartReady("<part>"), so the readable source, run whole, finds every
// part already present.
//
// and, for the global map, apps/shared/map-boot-home.js: the time-zone table
// (apps/shared/data/tz-home.js) and map-boot.js in one plain script, so the
// page waits on one small script before the opening view's requests start.
//
//   node scripts/build_runtime.mjs           rewrite the minified files
//   node scripts/build_runtime.mjs --check   exit 1 if any is stale or missing
//
// rerun after every edit to region-map.js, then bump the region-map.min.js
// stamp on the pages (the parts carry the runtime's own stamp).

import { readFileSync, writeFileSync, existsSync, readdirSync, unlinkSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { transformSync } from "esbuild";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const DIR = "apps/regions/_shared";
const SOURCE = `${DIR}/region-map.js`;
const BANNER = "/* generated from region-map.js by scripts/build_runtime.mjs: edit the source and rerun */";

// the source cut at its lazy markers: the core text with every marked block
// removed, and each block's own text by part name
export function splitRuntime(source) {
  const marker = /^[ \t]*\/\/ @lazy-(begin|end) ([a-z][a-z0-9-]*)[ \t]*$/gm;
  const parts = {};
  let core = "";
  let at = 0;
  let open = null;
  for (const m of source.matchAll(marker)) {
    const [line, kind, name] = m;
    if (kind === "begin") {
      if (open) throw new Error(`${SOURCE}: part ${name} begins inside part ${open.name}`);
      core += source.slice(at, m.index);
      open = { name, from: m.index + line.length };
    } else {
      if (!open || open.name !== name) throw new Error(`${SOURCE}: part ${name} ends without its begin`);
      const body = source.slice(open.from, m.index);
      if (!new RegExp(`runtimePartReady\\("${name}"\\);\\s*$`).test(body)) {
        throw new Error(`${SOURCE}: part ${name} must end with runtimePartReady("${name}");`);
      }
      parts[name] = (parts[name] || "") + body;
      at = m.index + line.length;
      open = null;
    }
  }
  if (open) throw new Error(`${SOURCE}: part ${open.name} never ends`);
  core += source.slice(at);
  return { core, parts };
}

export function minify(text, { scoped = false } = {}) {
  // no target: the syntax is kept as written. with parts, no format either:
  // top-level names stay global so the parts and the core can see each
  // other. a core with no parts is scoped (an iife), so its top-level names
  // are shortened and those it never uses are dropped; what other scripts
  // need it hands to window itself
  const options = { minify: true, legalComments: "none", charset: "utf8", ...(scoped ? { format: "iife" } : {}) };
  return `${BANNER}\n${transformSync(text, options).code}`;
}

export function outputs(source) {
  const { core, parts } = splitRuntime(source);
  const files = { [`${DIR}/region-map.min.js`]: minify(core, { scoped: !Object.keys(parts).length }) };
  for (const [name, body] of Object.entries(parts)) files[`${DIR}/region-map.${name}.min.js`] = minify(body);
  return files;
}

// the global map's boot script: the time-zone table, then map-boot.js, each
// as written
export const BOOT_HOME = "apps/shared/map-boot-home.js";
export function bootHome(table, boot) {
  // Group zone names by country in the download. Recreate the same two
  // lookup tables before the boot script chooses the opening camera.
  const { zones, cameras } = JSON.parse(table.split("window.POW_TZ_HOME = ")[1].trim().replace(/;$/, ""));
  const countries = new Map(Object.entries(cameras).map(([code, camera]) => [code, [code, ...camera]]));
  for (const [name, code] of Object.entries(zones)) {
    if (/\s/.test(name)) throw new Error("unexpected space in time zone");
    countries.get(code).push(name);
  }
  const rows = Array.from(countries.values(), (row) => row.join(" "));
  const data = `
    const zones = {}, cameras = {};
    for (const row of ${JSON.stringify(rows)}) {
      const [code, lng, lat, zoom, ...names] = row.split(" ");
      cameras[code] = [+lng, +lat, +zoom];
      for (const name of names) zones[name] = code;
    }
    window.POW_TZ_HOME = { zones, cameras };
  `;
  return transformSync(data + boot, { minify: true, format: "iife", charset: "utf8" }).code;
}

function main() {
  const check = process.argv.includes("--check");
  const files = outputs(readFileSync(join(ROOT, SOURCE), "utf8"));
  files[BOOT_HOME] = bootHome(readFileSync(join(ROOT, "apps/shared/data/tz-home.js"), "utf8"), readFileSync(join(ROOT, "apps/shared/map-boot.js"), "utf8"));
  const stale = [];
  for (const [path, text] of Object.entries(files)) {
    const full = join(ROOT, path);
    const now = existsSync(full) ? readFileSync(full, "utf8") : null;
    if (now === text) continue;
    stale.push(path);
    if (!check) writeFileSync(full, text);
  }
  // a part no longer marked in the source leaves no file behind
  const orphans = readdirSync(join(ROOT, DIR))
    .filter((name) => /^region-map\.[a-z][a-z0-9-]*\.min\.js$/.test(name) && !(`${DIR}/${name}` in files));
  for (const name of orphans) {
    stale.push(`${DIR}/${name} (no longer marked)`);
    if (!check) unlinkSync(join(ROOT, DIR, name));
  }
  if (check && stale.length) {
    console.error(`minified runtime is stale; run node scripts/build_runtime.mjs:\n  ${stale.join("\n  ")}`);
    process.exit(1);
  }
  console.log(check ? `minified runtime current (${Object.keys(files).length} files)` : `wrote ${stale.length} of ${Object.keys(files).length} files`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main();
