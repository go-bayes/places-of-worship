// the deploy's check at this checkout's head (round 5, p2): the preview's
// overlay of convex/ (the preview route and issuer, the kit's seed) is
// prepared and typechecks, and the check runs no convex command, reads no
// passphrase and deploys nothing
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";
import { fileURLToPath } from "node:url";

const repo = fileURLToPath(new URL("../../../", import.meta.url));
const deploy = fileURLToPath(new URL("../preview/deploy.mjs", import.meta.url));
const overlay = new URL("../.state/preview/", import.meta.url);

test("p2: deploy.mjs --check stops before any convex command, passphrase or network call", () => {
  const source = readFileSync(deploy, "utf8");
  const body = source.indexOf("export async function runDeploy(");
  const check = source.indexOf('argv.includes("--check")', body);
  assert.ok(body > 0 && check > body);
  const exit = source.indexOf('return { mode: "check", head };', check);
  assert.ok(exit > check);
  for (const later of ["workosSettings(env)", "readOrCreatePassphrase(", "cli([", "fetchImpl("]) {
    assert.ok(source.indexOf(later, body) > exit, `${later} comes after the check's return`);
  }
});

test("p2: the preview overlay at this head is prepared, names only the preview, and typechecks", { skip: existsSync(new URL("node_modules/.bin/tsc", `file://${repo}`)) ? false : "needs npm ci at the repository root", timeout: 120000 }, () => {
  const env = { ...process.env };
  for (const name of ["CONVEX_DEPLOYMENT", "CONVEX_DEPLOY_KEY", "CONVEX_URL", "POW_PREVIEW_PASSPHRASE_FILE"]) delete env[name];
  const run = spawnSync(process.execPath, [deploy, "--check", "--root", repo], { cwd: repo, env, encoding: "utf8" });
  const out = `${run.stdout}${run.stderr}`;
  assert.equal(run.status, 0, out.slice(-3000));
  assert.match(out, /typechecks; no convex command was run and nothing was deployed/);
  assert.doesNotMatch(out, /pastel-goshawk/);
  assert.equal(readFileSync(new URL(".env.preview", overlay), "utf8"), "CONVEX_DEPLOYMENT=dev:bold-fly-61\n");
  assert.equal(existsSync(new URL(".env.local", overlay)), false, "no cli ran in the overlay");
  const http = readFileSync(new URL("convex/http.ts", overlay), "utf8");
  assert.match(http, /preview sign-in: copied by the portal kit/);
  const auth = readFileSync(new URL("convex/auth.config.ts", overlay), "utf8");
  assert.ok(auth.includes("https://bold-fly-61.convex.site/preview-issuer"));
  assert.doesNotMatch(auth, /portal-kit-test-issuer|127\.0\.0\.1|localhost/, "the kit's loopback issuer is not pushed to the preview");
  assert.ok(existsSync(new URL("convex/kitSeed.ts", overlay)));
});
