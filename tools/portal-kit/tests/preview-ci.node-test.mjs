// the preview's browser tests in continuous integration (round 5, p1): the
// portal-kit job runs them in chromium and webkit on a fresh loopback backend
// with the preview route, and fails when one is skipped, missing or failed;
// every existing job and trigger stays
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import test from "node:test";
import { checkPass, readTap, requiredTests } from "../preview/ci-check.mjs";

const repo = new URL("../../../", import.meta.url);
const ci = readFileSync(new URL(".github/workflows/ci.yml", repo), "utf8");
const boundary = readFileSync(new URL(".github/workflows/public-boundary.yml", repo), "utf8");

// the tap of a pass in which every required test ran and passed
const tap = (engine, extra = []) => ["TAP version 13", ...requiredTests(engine).map((name, i) => `ok ${i + 1} - ${name}rest of the title`), ...extra, "1..12", "# pass 12"].join("\n");

test("p1: a pass with every preview test run and passed is accepted, in each engine", () => {
  for (const engine of ["chromium", "webkit"]) assert.deepEqual(checkPass(engine, tap(engine)), []);
});

test("p1: a skipped, failed or missing preview test fails the check", () => {
  const skipped = tap("webkit").replace(/^ok 1 - (.*)$/m, "ok 1 - $1 # SKIP needs node tools/portal-kit/run.mjs --preview");
  assert.match(checkPass("webkit", skipped).join("\n"), /skipped: q1 \(webkit, laptop\)/);
  const failed = tap("chromium").replace(/^ok 3 - /m, "not ok 3 - ");
  assert.match(checkPass("chromium", failed).join("\n"), /failed: q1 control \(chromium, laptop\)/);
  const missing = tap("chromium").split("\n").filter((l) => !l.includes("a2 (chromium, 375 px)")).join("\n");
  assert.deepEqual(checkPass("chromium", missing), ["chromium: not run: a2 (chromium, 375 px):"]);
  // a pass in the other engine does not stand in for this one
  assert.equal(checkPass("webkit", tap("chromium")).filter((p) => p.includes("not run")).length, 10);
  assert.equal(checkPass("webkit", "").length, requiredTests("webkit").length);
});

test("p1: the tap reader takes nested subtests and skip and todo marks", () => {
  const got = readTap("    ok 2 - inner # SKIP why\nnot ok 3 - outer\nok 4 - plain # TODO later");
  assert.deepEqual(got, [
    { name: "inner", ok: true, skipped: true, todo: false },
    { name: "outer", ok: false, skipped: false, todo: false },
    { name: "plain", ok: true, skipped: false, todo: true },
  ]);
});

test("p1: every required title is a test the kit's browser files define", () => {
  const dir = new URL("tools/portal-kit/browser/", repo);
  const source = readdirSync(dir).filter((f) => f.startsWith("preview-")).map((f) => readFileSync(new URL(f, dir), "utf8")).join("\n");
  for (const engine of ["chromium", "webkit"]) {
    for (const wanted of requiredTests(engine)) {
      // the files build their titles from ${engine} and ${label}
      const pattern = wanted.replace(engine, "${engine}").replace(/\((\$\{engine\}), (laptop|375 px)\)/, (m, e, size) => (/control/.test(wanted) ? m : `(${e}, ${"${label}"})`));
      assert.ok(source.includes(pattern.trim()) || source.includes(wanted.trim()), `no browser test is titled like "${wanted.trim()}" (looked for "${pattern.trim()}")`);
    }
  }
});

test("p1: the portal-kit job runs the preview tests in chromium and webkit, and checks none was skipped", () => {
  const job = ci.slice(ci.indexOf("\n  portal-kit:"), ci.indexOf("\n  rust:"));
  assert.match(job, /playwright install --with-deps chromium webkit/);
  const step = job.slice(job.indexOf("- name: preview browser tests"));
  assert.ok(step.length > 0 && job.includes("- name: preview browser tests"), "the preview step is in the portal-kit job");
  assert.match(step, /if: \$\{\{ !cancelled\(\) \}\}/, "the step runs even after the main step fails");
  assert.match(step, /rm -rf tools\/portal-kit\/\.state\/backend/, "a fresh loopback backend");
  assert.match(step, /POW_KIT_ONLY=preview node tools\/portal-kit\/run\.mjs [^\n]*--preview/);
  assert.match(step, /--engines chromium,webkit/);
  assert.match(step, /preview\/ci-check\.mjs chromium=tools\/portal-kit\/out\/browser-chromium\.tap webkit=tools\/portal-kit\/out\/browser-webkit\.tap/);
  assert.doesNotMatch(job, /bold-fly-61|pastel-goshawk|preview\/deploy\.mjs|CONVEX_DEPLOY_KEY|secrets\./, "the job names no hosted deployment and reads no secret");
  assert.doesNotMatch(job, /upload-artifact/, "nothing is uploaded");
});

test("p1: every existing job, the main step and the push triggers stay", () => {
  assert.match(ci, /^on:\n  push:\n    branches: \[main\]\n  pull_request:\n/m);
  for (const job of ["checks", "portal-kit", "rust"]) assert.match(ci, new RegExp(`^  ${job}:\\n    runs-on: ubuntu-latest`, "m"), job);
  assert.match(ci, /run: node tools\/portal-kit\/run\.mjs --fresh --skip-existing --no-timings\n/, "the kit's main step, on a fresh kit state");
  assert.match(boundary, /^on:\n  pull_request_target:\n  push:\n    branches: \[main\]\n/m, "the public boundary check still runs on push");
  assert.match(boundary, /^  scan:\n/m);
});
