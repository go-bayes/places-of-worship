#!/usr/bin/env node
// the preview's browser tests in continuous integration (round 5, p1): the
// tap file of each engine's pass must hold every preview test, each passed
// and none skipped. the tests skip themselves without the kit's --preview
// run, so a step that only counted failures would pass on a run that tested
// nothing; this check fails it instead.
//
//   node tools/portal-kit/preview/ci-check.mjs ENGINE=TAPFILE [ENGINE=TAPFILE ...]
import { existsSync, readFileSync } from "node:fs";

// the tests each engine's pass must run: no fallback to the portals' key on a
// preview host and no attempt on the live backend (q1, a2) at both sizes, the
// controls that see an attempt, the preview route's refusals, and the try-it
// steps and the hosted no-fallback check (with its control) on a simulated
// branch preview
export function requiredTests(engine) {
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
  ];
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
export function checkPass(engine, text) {
  const tests = readTap(text);
  const problems = [];
  for (const t of tests) {
    if (t.skipped) problems.push(`${engine}: skipped: ${t.name}`);
    else if (!t.ok) problems.push(`${engine}: failed: ${t.name}`);
  }
  for (const wanted of requiredTests(engine)) {
    const found = tests.filter((t) => t.name.startsWith(wanted));
    if (!found.length) problems.push(`${engine}: not run: ${wanted.trim()}`);
  }
  return problems;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const pairs = process.argv.slice(2).map((a) => a.split("="));
  if (!pairs.length || pairs.some((p) => p.length !== 2)) {
    console.error("usage: ci-check.mjs ENGINE=TAPFILE [ENGINE=TAPFILE ...]");
    process.exit(2);
  }
  const problems = [];
  for (const [engine, path] of pairs) {
    if (!existsSync(path)) problems.push(`${engine}: no tap file at ${path}`);
    else problems.push(...checkPass(engine, readFileSync(path, "utf8")));
  }
  for (const p of problems) console.error(`preview tests: ${p}`);
  if (problems.length) process.exit(1);
  console.log(`preview tests: every preview test ran and passed in ${pairs.map((p) => p[0]).join(" and ")}, none skipped`);
}
