// a1: the runtime's stamp moves with its content. every script and style
// loaded with a "?v=" stamp is recorded with its content's hash
// (tools/portal-kit/runtime-stamps.json); a file whose content changes
// under a stamp the record holds, or a change with SW_VERSION unmoved,
// fails here, and the record cannot be rewritten until both move
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { compare, current, RECORD, REPO } from "../lib/stamps.mjs";

test("a1: the stamp record matches the tree (rerun lib/stamps.mjs --write after a bump)", () => {
  const record = JSON.parse(readFileSync(RECORD, "utf8"));
  const now = current();
  const diff = compare(record, now);
  assert.deepEqual(diff.stale, [], "a file changed under a stamp the record holds: bump its ?v= stamp wherever it is loaded");
  assert.equal(diff.swUnmoved, false, "runtime files changed and SW_VERSION in apps/map-sw.js did not");
  assert.deepEqual(now, record, "the record is behind the tree: node tools/portal-kit/lib/stamps.mjs --write");
  assert.ok(now.files["apps/regions/_shared/region-map.min.js"], "the runtime is among the stamped files");
  assert.ok(now.files["apps/global/panel/panel.js"], "the panel is loaded under a stamp");
});

test("a1: a changed runtime under its old stamp fails, and so does a new stamp with SW_VERSION unmoved", () => {
  const root = mkdtempSync(join(tmpdir(), "pow-stamps-"));
  mkdirSync(join(root, "apps/shared"), { recursive: true });
  const page = (v) => writeFileSync(join(root, "apps/index.html"), `<script src="shared/run.js?v=${v}"></script>`);
  const sw = (v) => writeFileSync(join(root, "apps/map-sw.js"), `const SW_VERSION = "${v}";\n`);
  page("1a"); sw("w1");
  writeFileSync(join(root, "apps/shared/run.js"), "one();\n");
  const record = current(root);
  writeFileSync(join(root, "apps/shared/run.js"), "two();\n");
  assert.deepEqual(compare(record, current(root)).stale, ["apps/shared/run.js"]);
  page("1b");
  const moved = compare(record, current(root));
  assert.deepEqual(moved.stale, []);
  assert.equal(moved.swUnmoved, true);
  sw("w2");
  assert.deepEqual(compare(record, current(root)), { stale: [], restamped: ["apps/shared/run.js"], added: [], swUnmoved: false });
});

test("a1: the panel and its own files are loaded under a stamp", () => {
  const runtime = readFileSync(join(REPO, "apps/regions/_shared/region-map.js"), "utf8");
  assert.match(runtime, /import\(new URL\("\.\.\/global\/panel\/panel\.js\?v=[A-Za-z0-9]+"/);
  const panel = readFileSync(join(REPO, "apps/global/panel/panel.js"), "utf8");
  // a static import is resolved by path for the type check; the map's worker
  // revalidates it (isPanelFile in apps/map-sw.js)
  for (const [, ref] of panel.matchAll(/new URL\("(\.\/[^"]+)"/g)) assert.match(ref, /\?v=[A-Za-z0-9]+$/, `${ref} in panel.js carries a stamp`);
  assert.match(readFileSync(join(REPO, "apps/map-sw.js"), "utf8"), /function isPanelFile[\s\S]*cache: "no-cache"/, "the worker revalidates the panel's files");
  const signIn = readFileSync(join(REPO, "apps/global/sign-in.html"), "utf8");
  for (const [, ref] of signIn.matchAll(/(?:src|href)="(panel\/[^"]+)"/g)) assert.match(ref, /\?v=[A-Za-z0-9]+$/, `${ref} in sign-in.html carries a stamp`);
});
