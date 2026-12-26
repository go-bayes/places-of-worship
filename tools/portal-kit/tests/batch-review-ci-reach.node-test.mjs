// regression check of the batch-review climb (round 1): a test the builders
// count as passed must be reached by a step of continuous integration. the
// kit's run.mjs registers some integration tests only when the run carries a
// setting (the b6 passphrase switch needs --preview, which sets
// POW_KIT_PREVIEW_PASSPHRASE); a test never registered is neither failed nor
// skipped, so no tap check sees it go. this file reads ci.yml and the test
// files only: no backend, no browser, no data
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import test from "node:test";

const repo = new URL("../../../", import.meta.url);
const ci = readFileSync(new URL(".github/workflows/ci.yml", repo), "utf8");
const job = ci.slice(ci.indexOf("\n  portal-kit:"), ci.indexOf("\n  rust:"));

// the kit runs of the portal-kit jobs: each step's run.mjs command, with the
// words of its POW_KIT_ONLY and POW_KIT_EXCEPT and its flags; an engine taken
// from the job's matrix is read as every engine the matrix names
function kitRuns() {
  const steps = job.split(/\n  (?=portal-kit[a-z-]*:\n)/).flatMap((text) => {
    const matrix = (/^        engine: \[(.*)\]$/m.exec(text) || [, ""])[1].replace(/\s/g, "");
    return text.split(/\n      - name: /).slice(1).map((step) => step.replaceAll("${{ matrix.engine }}", matrix));
  });
  const runs = [];
  for (const step of steps) {
    const name = step.split("\n")[0];
    const except = (/^\s*POW_KIT_EXCEPT: (\S+)$/m.exec(step) || [, ""])[1].split(",").filter(Boolean);
    for (const line of step.split("\n")) {
      const m = /^\s*(?:POW_KIT_ONLY=(\S+)\s+)?node tools\/portal-kit\/run\.mjs\b(.*)$/.exec(line);
      if (!m) continue;
      const only = (m[1] || "").split(",").map((s) => s.trim()).filter(Boolean);
      const engines = (/--engines\s+(\S+)/.exec(m[2]) || [, "chromium"])[1].split(",");
      runs.push({ name, only, except, preview: /--preview\b/.test(m[2]), noBackend: /--no-backend\b/.test(m[2]), engines });
    }
  }
  return runs;
}

// run.mjs: an integration or browser file runs in a step with no POW_KIT_ONLY,
// or in one whose words name it (matched on the file's own name), unless the
// step's POW_KIT_EXCEPT names it
const runsFile = (run, file) => !run.noBackend && !run.except.some((w) => file.includes(w)) && (!run.only.length || run.only.some((w) => file.includes(w)));

test("regression: the kit's runs in ci are read (main, preview and batch-review steps)", () => {
  const runs = kitRuns();
  assert.ok(runs.length >= 3, `kit runs found: ${runs.map((r) => r.name).join("; ")}`);
  assert.ok(runs.some((r) => !r.only.length), "the main step runs every file its POW_KIT_EXCEPT does not name");
});

test("regression: every integration and browser file is run by some step of the portal-kit jobs, in chromium at least", () => {
  const runs = kitRuns();
  for (const dir of ["integration", "browser"]) {
    const files = readdirSync(new URL(`tools/portal-kit/${dir}/`, repo)).filter((f) => f.endsWith(".node-test.mjs"));
    for (const f of files) assert.ok(runs.some((r) => runsFile(r, f) && r.engines.includes("chromium")), `${f} is run by no step`);
  }
});

test("regression: a file the main step leaves out is run with --preview, in chromium and webkit", () => {
  const runs = kitRuns();
  const main = runs.find((r) => !r.only.length);
  assert.ok(main.except.length, "the main step names what it leaves out");
  for (const dir of ["integration", "browser"]) {
    for (const f of readdirSync(new URL(`tools/portal-kit/${dir}/`, repo)).filter((n) => main.except.some((w) => n.includes(w)))) {
      const engines = runs.filter((r) => r.preview && runsFile(r, f)).flatMap((r) => r.engines);
      for (const e of ["chromium", "webkit"]) assert.ok(engines.includes(e), `${f} is left out of the main step and not run in ${e}`);
    }
  }
});

test("regression (b6): the lead's passphrase switch (off means 403) is reached by a step of ci", () => {
  const file = "batch-review.node-test.mjs";
  const src = readFileSync(new URL(`tools/portal-kit/integration/${file}`, repo), "utf8");
  assert.match(src, /b6: the lead's switch turns the passphrase stand-in off \(403\)/, "the b6 switch test is still defined");
  // when the test is registered only with the kit's preview passphrase, a
  // step that runs the file must pass --preview
  const gated = /const passphrase = process\.env\.POW_KIT_PREVIEW_PASSPHRASE;[\s\S]*?if \(passphrase\) \{\s*test\("b6: the lead's switch/.test(src);
  if (!gated) return;
  const reaching = kitRuns().filter((r) => runsFile(r, file));
  assert.ok(reaching.length, `no step runs ${file}`);
  assert.ok(
    reaching.some((r) => r.preview),
    `the b6 switch test is registered only under --preview, and no step that runs ${file} passes it (steps: ${reaching.map((r) => r.name).join("; ")})`,
  );
});

test("regression (b6): the workos browser tests run in chromium and webkit in ci", () => {
  const file = "batch-review.node-test.mjs";
  const reaching = kitRuns().filter((r) => runsFile(r, file));
  const engines = new Set(reaching.flatMap((r) => r.engines));
  for (const e of ["chromium", "webkit"]) assert.ok(engines.has(e), `no step runs ${file} with ${e}`);
  assert.equal(job.split("uses: ./.github/actions/setup-portal-kit\n        with:\n          engine: ${{ matrix.engine }}\n").length - 1, 2, "each job installs the engine it runs, so none is dropped as absent");
});

test("regression: the batch-review tool tests run in the checks job and in the batch-review step", () => {
  const checks = ci.slice(ci.indexOf("\n  checks:"), ci.indexOf("\n  portal-kit:"));
  assert.match(checks, /node --test [^\n]*tools\/batch-review\/\*\.node-test\.mjs/);
  assert.ok(kitRuns().some((r) => r.only.includes("batch-review")), "the batch-review step names tools/batch-review by its word");
});
