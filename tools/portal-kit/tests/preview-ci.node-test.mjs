// the preview's browser tests in continuous integration (round 5, p1): the
// portal-kit job runs them in chromium and webkit on a fresh loopback backend
// with the preview route, and fails when one is skipped, missing or failed;
// every existing job and trigger stays
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { BATCH_REVIEW_CRITERIA, checkPass, criteriaOf, readTap, requiredTests } from "../preview/ci-check.mjs";

const repo = new URL("../../../", import.meta.url);
const ci = readFileSync(new URL(".github/workflows/ci.yml", repo), "utf8");
const setup = readFileSync(new URL(".github/actions/setup-portal-kit/action.yml", repo), "utf8");
const boundary = readFileSync(new URL(".github/workflows/public-boundary.yml", repo), "utf8");

// the kit's run and the check that follows it name the matrix's engine and the
// same share, and the matrix holds every share from 1 to N
function assertSharded(own, step, check) {
  const shares = /\n        shard: \[([\d, ]+)\]\n/.exec(own)[1].split(",").map(Number);
  const n = shares.length;
  assert.deepEqual(shares, Array.from({ length: n }, (_, i) => i + 1), "every share is in the matrix");
  assert.ok(step.includes(`--engines \${{ matrix.engine }} --shard \${{ matrix.shard }}/${n} --no-timings`), "the run takes its engine and share");
  assert.ok(step.includes(`${check} \${{ matrix.shard }}/${n} \${{ matrix.engine }}=tools/portal-kit/out/browser-\${{ matrix.engine }}.tap`), "the check reads the same engine and share");
}

// the tap of a pass in which every required test ran and passed
const tap = (engine, extra = []) => {
  const cases = requiredTests(engine).map((name, i) => `ok ${i + 1} - ${name}rest of the title`).concat(extra);
  return [
    "TAP version 13", ...cases, `1..${cases.length}`, `# tests ${cases.length}`,
    `# pass ${cases.length}`, "# fail 0", "# cancelled 0", "# skipped 0", "# todo 0",
  ].join("\n");
};

// a child can print the last test name, then hang before node closes its report.
function runReport(t, body) {
  const dir = mkdtempSync(join(tmpdir(), "kit-report-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const path = join(dir, "browser-webkit.tap");
  writeFileSync(path, body);
  const check = fileURLToPath(new URL("../preview/ci-check.mjs", import.meta.url));
  const result = spawnSync(process.execPath, [check, "webkit=" + path], { encoding: "utf8", timeout: 8000 });
  assert.ifError(result.error);
  return result;
}

test("an interrupted browser report cannot pass on titles alone", (t) => {
  const report = tap("webkit");
  assert.equal(runReport(t, report).status, 0);
  const cut = report.slice(0, report.indexOf("1.."));
  assert.equal(runReport(t, cut).status, 1);
  assert.equal(runReport(t, report.slice(0, report.indexOf("# skipped"))).status, 1);
  assert.equal(runReport(t, report + "\nBail out! interrupted").status, 1);
});

test("the browser report must match its plan and the result totals", (t) => {
  const report = tap("webkit");
  assert.equal(runReport(t, report.replace(/^1\.\.\d+/m, "1..99")).status, 1);
  assert.equal(runReport(t, report.replace("ok 2 - ", "ok 1 - ")).status, 1);
  assert.equal(runReport(t, report + "\n# fail 1").status, 1);
  assert.equal(runReport(t, report + "\n# pass 0").status, 1);
  assert.equal(runReport(t, report.replaceAll("\n", "\r\n")).status, 0);
  // a finished, failing test is different from a broken or interrupted report.
  const oneFailure = report.replace("ok 2 - ", "not ok 2 - ")
    .replace("# fail 0", "# fail 1")
    .replace(/^# pass \d+$/m, "# pass " + (requiredTests("webkit").length - 1));
  const failed = runReport(t, oneFailure);
  assert.equal(failed.status, 1);
  assert.match(failed.stderr, /failed: q1/);
  assert.doesNotMatch(failed.stderr, /incomplete|inconsistent/);
});

test("mixed case skip and todo directives cannot pass a browser check", () => {
  for (const [mark, reason] of [["ToDo", "pending"], ["skip", "skipped"]]) {
    const body = tap("webkit").replace(/^(ok 1 - .*)$/m, "$1 # " + mark + " waiting");
    assert.ok(checkPass("webkit", body).some(issue => issue.includes(reason)));
  }
});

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
  const own = job.slice(job.indexOf("\n  portal-kit-preview:"), job.indexOf("\n  portal-kit-batch-review:"));
  assert.match(own, /\n        engine: \[chromium, webkit\]\n/);
  assert.match(own, /uses: \.\/\.github\/actions\/setup-portal-kit\n        with:\n          engine: \$\{\{ matrix\.engine \}\}\n/);
  assert.match(setup, /playwright install --with-deps "\$ENGINE"/, "webkit comes with its system libraries");
  assert.doesNotMatch(setup, /CONVEX_DEPLOY_KEY|secrets\.|upload-artifact/, "the set-up reads no secret and uploads nothing");
  const step = own.slice(own.indexOf("- name: preview browser tests"));
  assert.ok(step.length > 0 && job.includes("- name: preview browser tests"), "the preview step is in the portal-kit job");
  assert.match(step, /if: \$\{\{ !cancelled\(\) \}\}/, "the step runs even after the main step fails");
  assert.match(step, /rm -rf tools\/portal-kit\/\.state\/backend/, "a fresh loopback backend");
  assert.match(step, /POW_KIT_ONLY=preview node tools\/portal-kit\/run\.mjs [^\n]*--preview/);
  assert.match(step, /set -o pipefail/, "a failing kit run is not hidden by the log's tee");
  assertSharded(own, step, "preview/ci-check.mjs --shard");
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

test("a pending test cannot certify a browser pass, even when tap says ok", () => {
  for (const [suite, sample] of [["preview", tap], ["batch-review", brTap]]) {
    const pending = sample("webkit").replace(/^(ok 1 - .*)$/m, "$1 # TODO investigate");
    assert.match(checkPass("webkit", pending, suite).join("\n"), /webkit: pending:/);
  }
});

test("p4: batch coverage requires the named engine in the test heading", () => {
  const issues = checkPass("webkit", brTap("chromium"), "batch-review");
  assert.equal(issues.length, BATCH_REVIEW_CRITERIA.length);
  const mixed = brTap("webkit").replace("a6 (webkit):", "a6 (chromium): compare (webkit)");
  const neutral = "ok 80 - a2 and a6: the evidence rule, counts and refusals";
  assert.deepEqual(checkPass("webkit", mixed + "\n" + neutral, "batch-review"), ["webkit: not run: a6"]);
});

test("p4: actual batch-review headings cover each engine's criteria", () => {
  const dir = new URL("tools/portal-kit/browser/", repo);
  // inspect declarations only. this checks naming, not browser behaviour.
  const declarations = readdirSync(dir).filter(f => f.startsWith("batch-review-"))
    .flatMap(f => readFileSync(new URL(f, dir), "utf8").split("\n"))
    .map(line => /^\s*test\([`"]([acdes]\d+.*?\))[`" +]*:/i.exec(line)?.[1])
    .filter(Boolean);
  for (const engine of ["chromium", "webkit"]) {
    const lines = declarations.map((title, i) => {
      const heading = title.replace("${engine}", engine).replace('" + engine + "', engine);
      return `ok ${i + 1} - ${heading}: example`;
    });
    assert.deepEqual(checkPass(engine, lines.join("\n"), "batch-review"), []);
  }
});

test("p4: a batch-review pass with a test for each criterion, run and passed, is accepted in each engine", () => {
  for (const engine of ["chromium", "webkit"]) assert.deepEqual(checkPass(engine, brTap(engine), "batch-review"), []);
  // titles in capitals, and several tests for one criterion, are read alike
  const upper = brTap("webkit").replace("ok 1 - a1 (webkit)", "ok 1 - A1 (webkit, 375 px)") + "\nok 9 - a3 (webkit): a second test";
  assert.deepEqual(checkPass("webkit", upper, "batch-review"), []);
  assert.deepEqual(requiredTests("chromium", "batch-review").map((s) => s.trim()), ["a1", "a2", "a3", "a4", "a5", "a6", "a7", "a8", "a9", "a10", "a11", "a12", "a13", "a14", "a15", "a16", "c1", "c2", "c3", "c4", "c5", "c6", "c7", "c8", "c9", "c10", "d1", "d2", "d3", "d4", "d5", "e1", "e2", "e3", "e4", "e5", "e6", "e7", "e8", "e9", "e10", "e11", "e12", "e13", "e14", "s1", "s2", "s3", "s4"]);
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
  assert.match(step, /POW_KIT_ONLY=batch-review node tools\/portal-kit\/run\.mjs --fresh --preview /);
  const own = job.slice(job.indexOf("\n  portal-kit-batch-review:"));
  assert.match(own, /\n        engine: \[chromium, webkit\]\n/);
  assertSharded(own, step, "preview/ci-check.mjs --suite batch-review --shard");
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
  assert.deepEqual(criteriaOf("d1 and d2 (webkit, 375×812): round 4's map"), ["d1", "d2"]);
  assert.deepEqual(criteriaOf("e2, e3, e6 and e7 on the map (webkit, 375×812): Focus"), ["e2", "e3", "e6", "e7"]);
  assert.deepEqual(criteriaOf("s1 and s4 (chromium): the backdrop at sign-in"), ["s1", "s4"]);
  assert.deepEqual(criteriaOf("the card, as in a2"), []);
  // a pass whose titles list the criteria together still covers each
  const listed = ["ok 1 - a1 and a2 (webkit): list and card", "ok 2 - a3 (webkit): optimistic", "ok 3 - a4, a5 and a6 (webkit): later, hold, history", "ok 4 - a7 (webkit, 375 px): access", "ok 5 - a8 and a9 (webkit): in view", "ok 6 - a10 and a13 (webkit): loading", "ok 7 - a11 and a12 (webkit): later on ready", "ok 8 - a14 and a15 (webkit): sample and history", "ok 9 - a16 (webkit): sign out", "ok 10 - c1 (webkit): first page", "ok 11 - c3 and c2 (webkit): the draw", "ok 12 - c4 (webkit): later", "ok 13 - c5 (webkit): in view", "ok 14 - c6 (webkit): axe", "ok 15 - c7 and c2 (webkit): wording", "ok 16 - c8 (webkit): release", "ok 17 - c9 (webkit): portal hints", "ok 18 - c10 (webkit): paging and Later", "ok 19 - d1 and d2 (webkit, 375×812): the map follows the card", "ok 20 - d3 and d4 (webkit): one look", "ok 21 - d5 (webkit): sign-in", "ok 22 - e1 (webkit): the Focus switch", "ok 23 - e2, e3, e6 and e7 on the map (webkit, 375×812): Focus on and off", "ok 24 - e4 (webkit, 375×812): the strip", "ok 25 - e5 (webkit): the small map goes", "ok 26 - e8 (webkit): the first view", "ok 27 - e9 (webkit): Satellite on sign-in", "ok 28 - e10 (webkit): a chosen backdrop holds", "ok 29 - e11 (webkit, 375×812): the phone's first lines", "ok 30 - e12 (webkit): the small map on Satellite", "ok 31 - e13 (webkit): closed while loading", "ok 32 - e14 (webkit, 375×812): the card's Satellite is a choice", "ok 33 - s1 and s4 (webkit): Satellite at sign-in", "ok 34 - s2 (webkit): the places stay clickable", "ok 35 - s3 (webkit): a chosen backdrop holds", "ok 36 - s4 (webkit): signed out unchanged"].join("\n");
  assert.deepEqual(checkPass("webkit", listed, "batch-review"), []);
  assert.deepEqual(checkPass("webkit", listed.replace("a4, a5 and a6", "a4 and a6"), "batch-review"), ["webkit: not run: a5"]);
});
