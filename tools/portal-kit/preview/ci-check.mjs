#!/usr/bin/env node
// the preview's browser tests in continuous integration (round 5, p1): the
// tap file of each engine's pass must hold every preview test, each passed
// and none skipped. the tests skip themselves without the kit's --preview
// run, so a step that only counted failures would pass on a run that tested
// nothing; this check fails it instead.
//
//   node tools/portal-kit/preview/ci-check.mjs [--suite preview|batch-review] [--shard K/N] ENGINE=TAPFILE [ENGINE=TAPFILE ...]
//
// with --shard, a pass must hold the required tests of the browser files that
// shard was dealt (lib/shards.mjs, the same deal run.mjs makes); the shards together hold them all (tests/shards.node-test.mjs)
//
// the batch-review suite (round 1 of the batch-review climb, p4): the panel's
// browser tests, titled by their acceptance criteria and engine, each run
// and passed in every engine named, none skipped
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { dealItems, kitItems, parseShard, titleOpenings } from "../lib/shards.mjs";

const KIT = join(dirname(fileURLToPath(import.meta.url)), "..");

// the tests each engine's pass must run: no fallback to the portals' key on a
// preview host and no attempt on the live backend (q1, a2) at both sizes, the
// controls that see an attempt, the preview route's refusals, and the try-it
// steps and the hosted no-fallback check (with its control) on a simulated
// branch preview, and the batch review's queued save (p7, round 2 of the
// batch-review climb)
export function requiredTests(engine, suite = "preview") {
  if (suite === "batch-review") return BATCH_REVIEW_CRITERIA.map((c) => `${c} `);
  if (suite !== "preview") throw new Error(`unknown suite: ${suite}`);
  return [
    `q1 (${engine}, laptop): `,
    `q1 (${engine}, 375 px): `,
    `q1 control (${engine}, laptop): `,
    `a2 (${engine}, laptop): `,
    `a2 (${engine}, 375 px): `,
    `a2 control (${engine}, laptop): `,
    "p2: the preview route refuses a wrong passphrase",
    "p2: a preview token reaches the seeded account",
    `p5: the try-it steps at 375 px on a simulated branch preview (${engine})`,
    `p5 (a4): the try-it steps find their change on a card already holding three open changes (${engine})`,
    `p6: the hosted no-fallback check at laptop and 375 px on a simulated branch preview (${engine})`,
    `p6 control (${engine}, laptop): `,
    `p7: two decisions, the second made while the first's save is held 800 ms, both reach History once without further input (${engine})`,
  ];
}

// the batch-review panel's criteria: each engine's pass holds at least one
// test whose title opens with the criterion, alone or in a list, as
// "a3 (chromium): ...", "a1 and a2 (webkit): ..." or "a4, a5 and a6 ...",
// case aside
// round 3 added c1 to c10 (batch-review-r3.node-test.mjs), round 4 d1 to d5
// (batch-review-r4.node-test.mjs), round 5 e1 to e7, the Focus switch
// (batch-review-r5.node-test.mjs), and s1 to s4 the backdrop at sign-in
// (batch-review-satellite-sign-in.node-test.mjs)
export const BATCH_REVIEW_CRITERIA = Object.freeze(["a1", "a2", "a3", "a4", "a5", "a6", "a7", "a8", "a9", "a10", "a11", "a12", "a13", "a14", "a15", "a16", "c1", "c2", "c3", "c4", "c5", "c6", "c7", "c8", "c9", "c10", "d1", "d2", "d3", "d4", "d5", "e1", "e2", "e3", "e4", "e5", "e6", "e7", "e8", "e9", "e10", "e11", "e12", "e13", "e14", "s1", "s2", "s3", "s4"]);
export function criteriaOf(title) {
  const lead = /^\s*([acdes]\d+(?:\s*(?:,|and|&)\s*[acdes]\d+)*)(?![0-9])\b/i.exec(title);
  return lead ? lead[1].toLowerCase().split(/\s*(?:,|and|&)\s*/) : [];
}

// reads one pass's tap text: each test's outcome by name
export function readTap(text) {
  const tests = [];
  for (const line of text.split(/\r?\n/)) {
    const m = /^\s*(not ok|ok) \d+ - (.*?)(?:\s+#\s*(SKIP|TODO)\b(.*))?$/i.exec(line);
    if (!m) continue;
    const directive = m[3]?.toUpperCase();
    tests.push({ name: m[2].trim(), ok: m[1] === "ok", skipped: directive === "SKIP", todo: directive === "TODO" });
  }
  return tests;
}

// the browser files a shard of a suite's run was dealt
export function shardFiles(suite, shard) {
  const items = kitItems({ kit: KIT, repo: join(KIT, "..", ".."), only: [suite] });
  return dealItems(items, shard.n)[shard.k - 1].items.filter((i) => i.startsWith("browser/"));
}

// the required tests that these files hold, read from their own titles
export function requiredIn(files, engine, suite) {
  const openings = files.flatMap((f) => titleOpenings(join(KIT, f)));
  const wanted = requiredTests(engine, suite);
  if (suite === "batch-review") return wanted.filter((w) => openings.some((o) => criteriaOf(`${o} `).includes(w.trim())));
  return wanted.filter((w) => openings.some((o) => w.startsWith(o) || o.startsWith(w)));
}

// the problems with one engine's pass; none means it passes
export function checkPass(engine, text, suite = "preview", required = requiredTests(engine, suite)) {
  const tests = readTap(text);
  const problems = [];
  for (const t of tests) {
    if (t.skipped) problems.push(`${engine}: skipped: ${t.name}`);
    else if (t.todo) problems.push(`${engine}: pending: ${t.name}`);
    else if (!t.ok) problems.push(`${engine}: failed: ${t.name}`);
  }
  // engine-neutral unit tests can share criterion names with the browser tests.
  // only the engine in the heading counts, including headings with a viewport.
  const covered = new Set();
  if (suite === "batch-review") {
    for (const { name } of tests) {
      const label = /^[^:]*?\(([^,)]+)(?:,[^)]*)?\):/.exec(name);
      if (label?.[1] === engine) for (const id of criteriaOf(name)) covered.add(id);
    }
  }
  for (const wanted of required) {
    const found = suite === "batch-review" ? covered.has(wanted.trim()) : tests.some((t) => t.name.startsWith(wanted));
    if (!found) problems.push(`${engine}: not run: ${wanted.trim()}`);
  }
  return problems;
}

// the cli reads finished node test reports. the outer plan counts top-level
// rows only. the node test totals can also include nested tests.
function complete(text) {
  const lines = text.replaceAll("\r\n", "\n");
  if (/^\s*Bail out!/im.test(lines)) return false;
  const plans = [...lines.matchAll(/^1\.\.(\d+)[ \t]*$/gm)];
  const rows = [...lines.matchAll(/^(?:not )?ok (\d+) - /gm)];
  if (plans.length !== 1 || Number(plans[0][1]) !== rows.length || !rows.length) return false;
  if (rows.some((m, i) => Number(m[1]) !== i + 1)) return false;
  const seen = new Set();
  const tests = readTap(lines);
  const expected = { tests: tests.length, pass: 0, fail: 0, skipped: 0, todo: 0, cancelled: 0 };
  for (const test of tests) {
    if (test.todo) expected.todo++;
    else if (test.skipped) expected.skipped++;
    else if (test.ok) expected.pass++;
    else expected.fail++;
  }
  for (const [, key, n] of lines.matchAll(/^# (tests|pass|fail|skipped|cancelled|todo) (\d+)[ \t]*$/gm)) {
    if (seen.has(key)) return false;
    seen.add(key);
    if (Number(n) !== expected[key]) return false;
  }
  return seen.size === Object.keys(expected).length;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const args = process.argv.slice(2);
  const take = (name) => {
    const at = args.indexOf(name);
    return at >= 0 ? args.splice(at, 2)[1] || "missing" : undefined;
  };
  const suite = take("--suite") ?? "preview";
  const shard = parseShard(take("--shard"));
  const pairs = args.map((a) => a.split("="));
  if (!shard || !pairs.length || pairs.some((p) => p.length !== 2) || !["preview", "batch-review"].includes(suite)) {
    console.error("usage: ci-check.mjs [--suite preview|batch-review] [--shard K/N] ENGINE=TAPFILE [ENGINE=TAPFILE ...]");
    process.exit(2);
  }
  const problems = [];
  let checked = 0;
  for (const [engine, path] of pairs) {
    const required = shard.n === 1 ? requiredTests(engine, suite) : requiredIn(shardFiles(suite, shard), engine, suite);
    checked += required.length;
    if (!existsSync(path)) problems.push(`${engine}: no tap file at ${path}`);
    else {
      const report = readFileSync(path, "utf8");
      if (!complete(report)) problems.push(engine + ": incomplete or inconsistent browser report");
      problems.push(...checkPass(engine, report, suite, required));
    }
  }
  for (const p of problems) console.error(`${suite} tests: ${p}`);
  if (problems.length) process.exit(1);
  const part = shard.n === 1 ? "" : ` of shard ${shard.k} of ${shard.n}`;
  console.log(`${suite} tests: every ${suite} test${part} ran and passed in ${pairs.map((p) => p[0]).join(" and ")}, none skipped (${checked} required)`);
}
