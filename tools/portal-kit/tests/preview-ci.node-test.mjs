// the preview's browser tests in continuous integration (round 5, p1): the
// portal-kit job runs them in chromium and webkit on a fresh loopback backend
// with the preview route, and fails when one is skipped, missing or failed;
// every existing job and trigger stays
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import test from "node:test";
import { BATCH_REVIEW_CRITERIA, checkPass, criteriaOf, openCaseTests, readTap, requiredTests } from "../preview/ci-check.mjs";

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
  assert.equal(checkPass("webkit", tap("chromium")).filter((p) => p.includes("not run")).length, 11);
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
  assert.match(step, /set -o pipefail/, "a failing kit run is not hidden by the log's tee");
  assert.match(step, /--engines chromium,webkit/);
  assert.match(step, /preview\/ci-check\.mjs chromium=tools\/portal-kit\/out\/browser-chromium\.tap webkit=tools\/portal-kit\/out\/browser-webkit\.tap/);
  assert.doesNotMatch(job, /bold-fly-61|pastel-goshawk|preview\/deploy\.mjs|CONVEX_DEPLOY_KEY|secrets\./, "the job names no hosted deployment and reads no secret");
  assert.doesNotMatch(job, /upload-artifact/, "nothing is uploaded");
});

test("p1: every existing job, the main step and the push triggers stay", () => {
  assert.match(ci, /^on:\n  push:\n    branches: \[main\]\n  pull_request:\n/m);
  for (const job of ["checks", "portal-kit", "rust"]) assert.match(ci, new RegExp(`^  ${job}:\\n    runs-on: ubuntu-latest`, "m"), job);
  const main = ci.slice(ci.indexOf("- name: kit unit tests, sign-in on the local backend and browser tests"), ci.indexOf("- name: preview browser tests"));
  assert.match(main, /\n          node tools\/portal-kit\/run\.mjs --fresh --skip-existing --no-timings 2>&1 \| tee tools\/portal-kit\/out\/kit-main\.log\n/, "the kit's main step, on a fresh kit state");
  assert.match(main, /shell: bash\n        run: \|\n          set -o pipefail\n/, "the main step fails when the kit fails, its log kept");
  assert.match(boundary, /^on:\n  pull_request_target:\n  push:\n    branches: \[main\]\n/m, "the public boundary check still runs on push");
  assert.match(boundary, /^  scan:\n/m);
});

// the batch-review suite (round 1 of the batch-review climb, p4)
const brTap = (engine, extra = []) => ["TAP version 13", ...BATCH_REVIEW_CRITERIA.map((c, i) => `ok ${i + 1} - ${c} (${engine}): the criterion's test`), ...extra].join("\n");

test("p4: a batch-review pass with a test for each criterion, run and passed, is accepted in each engine", () => {
  for (const engine of ["chromium", "webkit"]) assert.deepEqual(checkPass(engine, brTap(engine), "batch-review"), []);
  // titles in capitals, and several tests for one criterion, are read alike
  const upper = brTap("webkit").replace("ok 1 - a1 (webkit)", "ok 1 - A1 (webkit, 375 px)") + "\nok 9 - a3 (webkit): a second test";
  assert.deepEqual(checkPass("webkit", upper, "batch-review"), []);
  assert.deepEqual(requiredTests("chromium", "batch-review").map((s) => s.trim()), ["a1", "a2", "a3", "a4", "a5", "a6", "a7", "a8", "a9", "a10", "a11", "a12", "a13", "a14", "a15", "a16", "c1", "c2", "c3", "c4", "c5", "c6", "c7", "c8", "c9"]);
});

test("p4: a batch-review test skipped, failed or missing fails the check; a10 does not stand in for a1", () => {
  const skipped = brTap("webkit").replace(/^(ok 2 - .*)$/m, "$1 # SKIP no backend");
  assert.match(checkPass("webkit", skipped, "batch-review").join("\n"), /skipped: a2 \(webkit\)/);
  const failed = brTap("chromium").replace(/^ok 5 - /m, "not ok 5 - ");
  assert.match(checkPass("chromium", failed, "batch-review").join("\n"), /failed: a5 \(chromium\)/);
  const missing = brTap("chromium").split("\n").filter((l) => !l.includes("a7 (")).join("\n");
  assert.deepEqual(checkPass("chromium", missing, "batch-review"), ["chromium: not run: a7"]);
  const wrong = brTap("chromium").replace("ok 1 - a1 (chromium)", "ok 1 - a10 (chromium)");
  assert.deepEqual(checkPass("chromium", wrong, "batch-review"), ["chromium: not run: a1"]);
  assert.equal(checkPass("webkit", "", "batch-review").length, BATCH_REVIEW_CRITERIA.length);
  assert.throws(() => requiredTests("webkit", "other"), /unknown suite/);
});

test("p4: the portal-kit job runs the batch-review tests in chromium and webkit and checks none was skipped", () => {
  const job = ci.slice(ci.indexOf("\n  portal-kit:"), ci.indexOf("\n  rust:"));
  const at = job.indexOf("- name: batch-review browser tests in chromium and webkit");
  assert.ok(at > 0, "the batch-review step is in the portal-kit job");
  const step = job.slice(at, job.indexOf("- name:", at + 10));
  assert.match(step, /if: \$\{\{ !cancelled\(\) \}\}/);
  assert.match(step, /set -o pipefail/);
  assert.match(step, /rm -rf tools\/portal-kit\/\.state\/backend/);
  assert.match(step, /POW_KIT_ONLY=batch-review node tools\/portal-kit\/run\.mjs --fresh --preview --engines chromium,webkit --no-timings/);
  assert.match(step, /preview\/ci-check\.mjs --suite batch-review chromium=tools\/portal-kit\/out\/browser-chromium\.tap webkit=tools\/portal-kit\/out\/browser-webkit\.tap/);
  assert.doesNotMatch(step, /bold-fly-61|pastel-goshawk|secrets\.|--real/, "synthetic only, no hosted deployment, no secret");
});

test("p3: the leak guard reads everything the kit wrote, last, whatever came before", () => {
  const job = ci.slice(ci.indexOf("\n  portal-kit:"), ci.indexOf("\n  rust:"));
  const at = job.indexOf("- name: leak guard over the kit's artefacts and logs");
  assert.ok(at > job.indexOf("- name: batch-review browser tests"), "the guard runs after every kit step");
  const step = job.slice(at);
  assert.match(step, /if: \$\{\{ !cancelled\(\) \}\}/);
  assert.match(step, /run: node tools\/portal-kit\/preview\/guard\.mjs scan tools\/portal-kit\/out\n/);
  for (const log of ["kit-main.log", "kit-preview.log", "kit-batch-review.log"]) assert.ok(job.includes(`tee tools/portal-kit/out/${log}`), `${log} is kept for the guard`);
});

test("p4: a title's criteria are read from its opening list", () => {
  assert.deepEqual(criteriaOf("a1 and a2 (chromium): the batch list's counts"), ["a1", "a2"]);
  assert.deepEqual(criteriaOf("a4, a5 and a6 (webkit): Later and Hold batch"), ["a4", "a5", "a6"]);
  assert.deepEqual(criteriaOf("A7 (webkit, 375 px): keyboard alone"), ["a7"]);
  assert.deepEqual(criteriaOf("a10 (chromium): later criterion"), ["a10"]);
  assert.deepEqual(criteriaOf("c7 and c2 (chromium): round 3's wording"), ["c7", "c2"]);
  assert.deepEqual(criteriaOf("the card, as in a2"), []);
  // a pass whose titles list the criteria together still covers each
  const listed = ["ok 1 - a1 and a2 (webkit): list and card", "ok 2 - a3 (webkit): optimistic", "ok 3 - a4, a5 and a6 (webkit): later, hold, history", "ok 4 - a7 (webkit, 375 px): access", "ok 5 - a8 and a9 (webkit): in view", "ok 6 - a10 and a13 (webkit): loading", "ok 7 - a11 and a12 (webkit): later on ready", "ok 8 - a14 and a15 (webkit): sample and history", "ok 9 - a16 (webkit): sign out", "ok 10 - c1 (webkit): first page", "ok 11 - c3 and c2 (webkit): the draw", "ok 12 - c4 (webkit): later", "ok 13 - c5 (webkit): in view", "ok 14 - c6 (webkit): axe", "ok 15 - c7 and c2 (webkit): wording", "ok 16 - c8 (webkit): release", "ok 17 - c9 (webkit): portal hints"].join("\n");
  assert.deepEqual(checkPass("webkit", listed, "batch-review"), []);
  assert.deepEqual(checkPass("webkit", listed.replace("a4, a5 and a6", "a4 and a6"), "batch-review"), ["webkit: not run: a5"]);
});

// the open-cases suite (round 1 repair of the open-cases climb): the layer's
// tests, k3 and the signed-out tests in each engine, none skipped
test("open cases: each engine's pass must run and pass the layer's, k3's and the signed-out tests; a skip fails it", () => {
  for (const engine of ["chromium", "webkit"]) {
    const tap = ["TAP version 13", ...openCaseTests(engine).map((t, i) => `ok ${i + 1} - ${t}the rest of the title`)].join("\n");
    assert.deepEqual(checkPass(engine, tap, "open-cases"), []);
    const skipped = tap.replace(/^(ok 9 - .*)$/m, "$1 # SKIP no local backend");
    assert.match(checkPass(engine, skipped, "open-cases").join("\n"), new RegExp(engine + ": skipped: " + engine + " laptop: freshness"));
    const missing = tap.split("\n").filter((l) => !l.includes("k3 (")).join("\n");
    assert.equal(checkPass(engine, missing, "open-cases").filter((p) => /not run: k3/.test(p)).length, 2);
  }
  assert.ok(openCaseTests("webkit").every((t) => t.includes("webkit")));
});

test("open cases: the portal-kit job runs the open-case, k3 and signed-out tests in chromium and webkit, and the checks job runs the mark table", () => {
  const job = ci.slice(ci.indexOf("\n  portal-kit:"), ci.indexOf("\n  rust:"));
  const at = job.indexOf("- name: open-case, committed-configuration and signed-out browser tests in chromium and webkit");
  assert.ok(at > 0, "the open-case step is in the portal-kit job");
  const step = job.slice(at, job.indexOf("- name:", at + 10));
  assert.match(step, /if: \$\{\{ !cancelled\(\) \}\}/);
  assert.match(step, /set -o pipefail/);
  assert.match(step, /rm -rf tools\/portal-kit\/\.state\/backend/);
  assert.match(step, /POW_KIT_ONLY=open-cases,committed-config,signed-out node tools\/portal-kit\/run\.mjs --fresh --engines chromium,webkit --no-timings/);
  assert.match(step, /preview\/ci-check\.mjs --suite open-cases chromium=tools\/portal-kit\/out\/browser-chromium\.tap webkit=tools\/portal-kit\/out\/browser-webkit\.tap/);
  assert.match(ci, /run: node scripts\/check_open_case_marks\.mjs\n/);
});
