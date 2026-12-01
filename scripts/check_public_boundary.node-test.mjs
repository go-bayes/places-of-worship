import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  BUILT_IN, allowedEmail, describe, parsePatterns, readReviewed, scanBranch, scanCommits, scanRepository,
  scanRevision, scanText, summarise,
} from "./check_public_boundary.mjs";

function repo() {
  const dir = mkdtempSync(join(tmpdir(), "boundary-"));
  const git = (...args) => execFileSync("git", args, { cwd: dir, encoding: "utf8" });
  git("init", "--quiet");
  git("config", "user.email", "test" + "@" + "example.org");
  git("config", "user.name", "test");
  return { dir, git };
}

// fixture strings are assembled from parts so this file does not trip the check itself
const home = "/" + "Users" + "/";
const tilde = "~" + "/";

test("built-in rules find home paths, buckets, emails and key headers", () => {
  const text = [
    "cache at " + home + "alice/work/out.pmtiles",
    "see " + tilde + "work/notes.md",
    "mirror gs" + "://team-bucket/raw/",
    "write to alice" + "@" + "gmail.com",
    "-----BEGIN OPENSSH " + "PRIVATE KEY-----",
  ].join("\n");
  const rules = scanText(text, BUILT_IN).map((f) => [f.line, f.rule]);
  assert.deepEqual(rules, [
    [1, "absolute home path"], [2, "home-relative path"], [3, "bucket URL"], [4, "email address"], [5, "private key"],
  ]);
});

test("placeholders, URLs, example buckets and public addresses pass", () => {
  const text = [
    "fixture /home/someone/in.geojson and /home/runner/work",
    "https://example.org/home/page/ and https://example.org/~/x",
    "gs" + "://example-private-bucket/private/ and gs://<project-bucket>/raw/",
    "office" + "@" + "example.org, nhgis" + "@" + "umn.edu, intake" + "@" + "service.local",
  ].join("\n");
  assert.deepEqual(scanText(text, BUILT_IN), []);
});

test("third-party data files may carry contact addresses", () => {
  assert.equal(allowedEmail("parish" + "@" + "xtra.co.nz", "data/nz_places.geojson"), true);
  assert.equal(allowedEmail("parish" + "@" + "xtra.co.nz", "docs/notes.md"), false);
});

test("private patterns come from the environment value, case-insensitive on request", () => {
  const rules = parsePatterns("# comment\n\n(?i)secret-host\nexact-name\n");
  assert.equal(rules.length, 2);
  const found = scanText("ran on Secret-Host\nan Exact-Name\nexact-name", rules);
  assert.deepEqual(found.map((f) => [f.line, f.rule]), [[1, "private pattern on line 3"], [3, "private pattern on line 4"]]);
});

test("findings do not depend on a match being printed", () => {
  const [f] = scanText("x " + home + "alice/y/", BUILT_IN);
  assert.equal(f.rule, "absolute home path");
  assert.equal(f.column, 3);
});

test("agent branch names are refused, descriptive ones pass", () => {
  assert.equal(scanBranch("codex" + "/portal-fix", []).length, 1);
  assert.equal(scanBranch("claude" + "-session-2", []).length, 1);
  assert.deepEqual(scanBranch("chore/public-boundary-2026-12-02", []), []);
});

test("commit messages are read whole, whatever separators they contain", () => {
  const { dir, git } = repo();
  writeFileSync(join(dir, "a.txt"), "plain\n");
  git("add", "a.txt");
  // a unit separator and a record separator inside the message must not hide what follows them
  git("commit", "--quiet", "-m", "subject\n\nbody \x1f\x1e then " + "secret" + "-host here");
  const found = scanCommits(dir, "HEAD", parsePatterns("secret-host"));
  assert.equal(found.length, 1);
  assert.equal(found[0].area, "commit messages");
});

test("opaque files fail until their exact object is reviewed; submodule-free trees scan every path", () => {
  const { dir, git } = repo();
  writeFileSync(join(dir, "pic.bin"), Buffer.from([0, 1, 2, 3, 0, 255]));
  writeFileSync(join(dir, "notes.md"), "fine\n");
  git("add", ".");
  git("commit", "--quiet", "-m", "add");
  const oid = git("rev-parse", "HEAD:pic.bin").trim();
  let found = scanRevision(dir, "HEAD", BUILT_IN, readReviewed(""));
  assert.deepEqual(found.map((f) => f.rule), ["opaque file not reviewed"]);
  found = scanRevision(dir, "HEAD", BUILT_IN, readReviewed("# reviewed\n" + oid + " pic.bin\n"));
  assert.deepEqual(found, []);
  // the working-tree scan agrees, and a changed binary needs a fresh review
  assert.deepEqual(scanRepository(dir, BUILT_IN, readReviewed(oid + " pic.bin")), []);
  writeFileSync(join(dir, "pic.bin"), Buffer.from([0, 9, 9, 9]));
  assert.equal(scanRepository(dir, BUILT_IN, readReviewed(oid + " pic.bin")).length, 1);
});

test("ci output is fixed text and counts; local output escapes control characters", () => {
  const f = { area: "tree", part: "content", path: "evil\n::error::x", line: 3, rule: "private pattern on line 2", match: "m" };
  const summary = summarise([f, { area: "branch name", line: 1, rule: "agent branch name", match: "b" }]);
  assert.match(summary, /^public boundary: 2 finding\(s\) \(tracked files 1, commit messages 0, branch name 1\)/);
  for (const leaked of ["evil", "pattern on line", "agent branch", "line 3"]) assert.ok(!summary.includes(leaked));
  const local = describe(f, false);
  assert.ok(!local.includes("\n"));
  assert.ok(!local.includes(" \"m\""));
});
