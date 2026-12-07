// the map panel is javascript checked as strict typescript (// @ts-check):
// the kit fails on any type error in it
import assert from "node:assert/strict";
import test from "node:test";
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { REPO } from "../lib/backend.mjs";

const TSC = join(REPO, "node_modules/.bin/tsc");
test("apps/global/panel/panel.js type-checks under strict", { skip: existsSync(TSC) ? false : "the repository's typescript is not installed" }, () => {
  const r = spawnSync(TSC, ["--noEmit", "--allowJs", "--checkJs", "--strict", "--lib", "es2022,dom,dom.iterable", "--target", "es2022", "--module", "esnext", "--moduleResolution", "bundler", "apps/global/panel/panel.js"], { cwd: REPO, encoding: "utf8" });
  assert.equal(r.status, 0, r.stdout + r.stderr);
});
