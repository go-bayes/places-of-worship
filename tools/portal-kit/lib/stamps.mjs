// the stamp record: every script and style a page or the runtime loads with a
// "?v=" stamp, with the stamp it is loaded under and the hash of its content,
// and the service worker's version. the service worker reads a stamped file
// cache-first, so a file whose content changes under an unchanged stamp is
// never fetched again by a phone that holds it.
//
//   node tools/portal-kit/lib/stamps.mjs           report changed files and what they need
//   node tools/portal-kit/lib/stamps.mjs --write   record the current stamps; refused while a
//                                                  changed file keeps its stamp or SW_VERSION
//                                                  is unchanged
//
// the record is tools/portal-kit/runtime-stamps.json; tests/stamps.node-test.mjs
// fails while it differs from the tree.
import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const REPO = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
export const RECORD = join(REPO, "tools/portal-kit/runtime-stamps.json");
const SKIP = new Set(["node_modules", "vendor", "data"]);
const REF = /["'(]([^"'()\s]+\.(?:js|css))\?v=([A-Za-z0-9]+)/g;

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    if (SKIP.has(name) || name.startsWith(".")) continue;
    const path = join(dir, name);
    const st = statSync(path);
    if (st.isDirectory()) walk(path, out);
    else if (/\.(html|js)$/.test(name) && !/\.min\.js$/.test(name)) out.push(path);
  }
  return out;
}

// every stamped reference in apps/: the file it names (repository path) and its stamps
export function stampedFiles(root = REPO) {
  const files = {};
  for (const from of walk(join(root, "apps"))) {
    const text = readFileSync(from, "utf8");
    for (const [, ref, stamp] of text.matchAll(REF)) {
      if (/^(https?:)?\/\//.test(ref) || ref.includes("${")) continue;
      // a reference the runtime builds from its shared base (apps/shared/)
      // rather than from its own folder
      const target = [resolve(dirname(from), ref), resolve(root, "apps/shared", ref)].find((t) => t.startsWith(join(root, "apps")) && existsSync(t));
      if (!target) continue;
      const key = relative(root, target);
      (files[key] ||= new Set()).add(stamp);
    }
  }
  return files;
}

export function swVersion(root = REPO) {
  const m = readFileSync(join(root, "apps/map-sw.js"), "utf8").match(/const SW_VERSION = "([^"]+)"/);
  return m ? m[1] : null;
}

export function current(root = REPO) {
  const files = {};
  for (const [path, stamps] of Object.entries(stampedFiles(root)).sort()) {
    files[path] = { stamps: [...stamps].sort(), sha256: createHash("sha256").update(readFileSync(join(root, path))).digest("hex") };
  }
  return { sw_version: swVersion(root), files };
}

// what differs between the record and the tree: files whose content changed
// under a stamp the record already holds (the fault), files changed with a
// new stamp, and whether the service worker's version moved with them
export function compare(record, now) {
  const stale = [];
  const restamped = [];
  const added = [];
  for (const [path, f] of Object.entries(now.files)) {
    const was = record.files[path];
    if (!was) { added.push(path); continue; }
    if (was.sha256 === f.sha256) {
      if (was.stamps.join() !== f.stamps.join()) restamped.push(path);
      continue;
    }
    if (f.stamps.some((s) => was.stamps.includes(s))) stale.push(path);
    else restamped.push(path);
  }
  const changed = stale.length + restamped.length > 0;
  const swUnmoved = changed && record.sw_version === now.sw_version;
  return { stale, restamped, added, swUnmoved };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const now = current();
  const record = existsSync(RECORD) ? JSON.parse(readFileSync(RECORD, "utf8")) : { sw_version: null, files: {} };
  const diff = compare(record, now);
  for (const p of diff.stale) console.log(`changed under its old stamp: ${p} (bump its ?v= stamp wherever it is loaded)`);
  if (diff.swUnmoved) console.log("runtime files changed and SW_VERSION in apps/map-sw.js did not: bump it");
  for (const p of diff.restamped) console.log(`restamped: ${p}`);
  if (process.argv.includes("--write")) {
    if (diff.stale.length || diff.swUnmoved) { console.log("not written"); process.exit(1); }
    writeFileSync(RECORD, `${JSON.stringify(now, null, 2)}\n`);
    console.log(`written: ${Object.keys(now.files).length} files, SW_VERSION ${now.sw_version}`);
  }
}
