#!/usr/bin/env node
// the preview's browser tests in continuous integration (round 5, p1): the
// tap file of each engine's pass must hold every preview test, each passed
// and none skipped. the tests skip themselves without the kit's --preview
// run, so a step that only counted failures would pass on a run that tested
// nothing; this check fails it instead.
//
//   node tools/portal-kit/preview/ci-check.mjs [--suite preview|batch-review|open-cases] ENGINE=TAPFILE [ENGINE=TAPFILE ...]
//
// the batch-review suite (round 1 of the batch-review climb, p4): the panel's
// browser tests, titled by their acceptance criterion (a1 to a7), each run
// and passed in every engine named, none skipped
import { existsSync, readFileSync } from "node:fs";

// the tests each engine's pass must run: no fallback to the portals' key on a
// preview host and no attempt on the live backend (q1, a2) at both sizes, the
// controls that see an attempt, the preview route's refusals, and the try-it
// steps and the hosted no-fallback check (with its control) on a simulated
// branch preview, and the batch review's queued save (p7, round 2 of the
// batch-review climb)
export function requiredTests(engine, suite = "preview") {
  if (suite === "batch-review") return BATCH_REVIEW_CRITERIA.map((c) => `${c} `);
  if (suite === "open-cases") return openCaseTests(engine);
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

// the open-case layer's browser tests, the committed configuration (k3) and
// the signed-out tests, each run and passed in every engine named (round 1
// repair of the open-cases climb): a webkit pass that could not reach the
// kit's backend would skip them, and this check fails it instead
export function openCaseTests(engine) {
  const sized = (words) => ["laptop", "phone"].map((size) => `${engine} ${size}: ${words}`);
  return [
    ...sized("off on a first visit"),
    ...sized("switched on, the marae shows"),
    ...sized("a case's card opens"),
    ...sized("on religionmap.org the map is inert"),
    `${engine} laptop: freshness: `,
    `${engine} laptop: signed in, Can you help? hands the case`,
    `${engine} laptop: an uninvited signed-in account is offered Nominate missing PoW`,
    `k3 (${engine}): on the committed configuration a signed-out visitor`,
    `k3 (${engine}): on the committed configuration a portal user`,
    ...sized("signed-out first load"),
    ...sized("no page or console error"),
  ];
}

// the batch-review panel's criteria: each engine's pass holds at least one
// test whose title opens with the criterion, alone or in a list, as
// "a3 (chromium): ...", "a1 and a2 (webkit): ..." or "a4, a5 and a6 ...",
// case aside
// round 3 added c1 to c9 (batch-review-r3.node-test.mjs)
export const BATCH_REVIEW_CRITERIA = Object.freeze(["a1", "a2", "a3", "a4", "a5", "a6", "a7", "a8", "a9", "a10", "a11", "a12", "a13", "a14", "a15", "a16", "c1", "c2", "c3", "c4", "c5", "c6", "c7", "c8", "c9"]);
export function criteriaOf(title) {
  const lead = /^\s*([ac]\d+(?:\s*(?:,|and|&)\s*[ac]\d+)*)(?![0-9])\b/i.exec(title);
  return lead ? lead[1].toLowerCase().split(/\s*(?:,|and|&)\s*/) : [];
}

// reads one pass's tap text: each test's outcome by name
export function readTap(text) {
  const tests = [];
  for (const line of text.split("\n")) {
    const m = /^\s*(not ok|ok) \d+ - (.*?)(?:\s+#\s+(SKIP|TODO)\b(.*))?$/.exec(line);
    if (!m) continue;
    tests.push({ name: m[2].trim(), ok: m[1] === "ok", skipped: m[3] === "SKIP", todo: m[3] === "TODO" });
  }
  return tests;
}

// the problems with one engine's pass; none means it passes
export function checkPass(engine, text, suite = "preview") {
  const tests = readTap(text);
  const problems = [];
  for (const t of tests) {
    if (t.skipped) problems.push(`${engine}: skipped: ${t.name}`);
    else if (!t.ok) problems.push(`${engine}: failed: ${t.name}`);
  }
  for (const wanted of requiredTests(engine, suite)) {
    const found = suite === "batch-review" ? tests.filter((t) => criteriaOf(t.name).includes(wanted.trim())) : tests.filter((t) => t.name.startsWith(wanted));
    if (!found.length) problems.push(`${engine}: not run: ${wanted.trim()}`);
  }
  return problems;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const args = process.argv.slice(2);
  const at = args.indexOf("--suite");
  const suite = at >= 0 ? args[at + 1] : "preview";
  const pairs = args.filter((a, i) => at < 0 || (i !== at && i !== at + 1)).map((a) => a.split("="));
  if (!pairs.length || pairs.some((p) => p.length !== 2) || !["preview", "batch-review", "open-cases"].includes(suite)) {
    console.error("usage: ci-check.mjs [--suite preview|batch-review|open-cases] ENGINE=TAPFILE [ENGINE=TAPFILE ...]");
    process.exit(2);
  }
  const problems = [];
  for (const [engine, path] of pairs) {
    if (!existsSync(path)) problems.push(`${engine}: no tap file at ${path}`);
    else problems.push(...checkPass(engine, readFileSync(path, "utf8"), suite));
  }
  for (const p of problems) console.error(`${suite} tests: ${p}`);
  if (problems.length) process.exit(1);
  console.log(`${suite} tests: every ${suite} test ran and passed in ${pairs.map((p) => p[0]).join(" and ")}, none skipped`);
}
