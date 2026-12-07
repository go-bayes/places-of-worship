// regression check of the batch-review climb (round 2, b10 and decision 13):
// the batch review's public text names no person and carries no ruling or
// review finding of the project's private record; it says "the project's
// rule" instead. this file reads the batch review's committed files only: no
// backend, no browser, no data
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import test from "node:test";

const repo = new URL("../../../", import.meta.url);
const tracked = execFileSync("git", ["ls-files"], { cwd: repo, encoding: "utf8" }).split("\n").filter(Boolean);
// the batch review's surface: the panel, the backend, its contract and docs,
// the import and preview tools, and the tests that describe them
const SURFACE = /(^|\/)(batch-?review|batchReview)[^/]*$|^tools\/batch-review\/|^tools\/portal-kit\/preview\/|^tools\/portal-kit\/fixture\/batch-review\/|^convex\/lib\/pyRandom/i;
// this file holds the patterns' own examples, so it is left out of the scan
const SELF = "tools/portal-kit/tests/batch-review-public-wording.node-test.mjs";
const files = tracked.filter((f) => SURFACE.test(f) && !f.endsWith(".png") && f !== SELF);

// the lead's initials, spelt by character code so that this file does not
// carry them either
const INITIALS = String.fromCharCode(74, 66);
const RULES = [
  ["a person's initials as a word", new RegExp(`(^|[^A-Za-z0-9_])${INITIALS}([^A-Za-z0-9_]|$)`)],
  ["a private review finding's identifier", /\b[A-Z]-[A-Z]{2}-\d+\b/],
  ["a ruling credited to the lead", /\blead's\s+(ruling|reading|decision)s?\b|\bas the lead (reads|read|rules|ruled|decided)\b|\bthe lead (ruled|decided that)\b/i],
  ["a decision recorded for a person", /\brecorded for [A-Z]{2}\b/],
];

function findings(text) {
  const found = [];
  for (const [what, re] of RULES) if (re.test(text)) found.push(what);
  return found;
}

test("regression (b10): the rules catch each form, and pass the project's own wording", () => {
  assert.deepEqual(findings(`Signed off (recorded for ${INITIALS})`), ["a person's initials as a word", "a decision recorded for a person"]);
  assert.deepEqual(findings("Two wrong allowed at 20 or more (X-AB-38)"), ["a private review finding's identifier"]);
  assert.deepEqual(findings("as the lead's ruling sets it"), ["a ruling credited to the lead"]);
  assert.deepEqual(findings("option two as the lead reads it for small samples"), ["a ruling credited to the lead"]);
  for (const ok of ["the project's rule allows two wrong at 20 or more", "the lead is recorded as the lead", "a reviewer or the lead reads the cards", "sha256:4a42", "JBOD", "a JBX label"]) {
    assert.deepEqual(findings(ok), [], ok);
  }
});

test("regression (b10): no file of the batch review names a person or a private ruling", () => {
  assert.ok(files.length >= 20, `the batch review's files are found (${files.length})`);
  for (const must of ["apps/global/panel/batch-review.js", "convex/batchReview.ts", "docs/development/batch-review.md"]) assert.ok(files.includes(must), must);
  const bad = [];
  for (const f of files) {
    const lines = readFileSync(new URL(f, repo), "utf8").split("\n");
    lines.forEach((line, i) => { for (const what of findings(line)) bad.push(`${f}:${i + 1}: ${what}`); });
  }
  assert.deepEqual(bad, []);
});
