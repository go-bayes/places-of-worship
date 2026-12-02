import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  BUILT_IN, allowedEmail, classify, describe, describeReview, parsePatterns, readReviewed, scanBranch, scanCommits,
  scanRange, scanRepository, scanRevision, scanText,
} from "./check_public_boundary.mjs";

const SCRIPT = fileURLToPath(new URL("./check_public_boundary.mjs", import.meta.url));

// run the script in dir; returns its exit status and combined output
function run(dir, args, env = {}) {
  try {
    const out = execFileSync("node", [SCRIPT, ...args], { cwd: dir, encoding: "utf8", env: { ...process.env, PUBLIC_BOUNDARY_PATTERNS_FILE: "", ...env }, stdio: ["ignore", "pipe", "pipe"] });
    return { status: 0, out };
  } catch (e) {
    return { status: e.status, out: String(e.stdout) + String(e.stderr) };
  }
}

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

test("project-specific patterns are read one per line, case-insensitive on request", () => {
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

test("text is UTF-8 without NUL; binaries, other encodings and LFS pointers go to review", () => {
  assert.equal(classify(Buffer.from("plain text\n")), "text");
  assert.equal(classify(Buffer.from([0x70, 0, 0x71])), "binary");
  assert.equal(classify(Buffer.from([0x63, 0x61, 0x66, 0xe9, 0x0a])), "binary"); // latin-1, not UTF-8
  const pointer = "version https://git-lfs.github.com/spec/v1\noid sha256:" + "a".repeat(64) + "\nsize 12\n";
  assert.equal(classify(Buffer.from(pointer)), "Git LFS pointer");
  assert.equal(classify(null), "submodule link");
});

test("opaque files are listed for review until their exact object is reviewed", () => {
  const { dir, git } = repo();
  writeFileSync(join(dir, "pic.bin"), Buffer.from([0, 1, 2, 3, 0, 255]));
  writeFileSync(join(dir, "notes.md"), "fine\n");
  git("add", ".");
  git("commit", "--quiet", "-m", "add");
  const oid = git("rev-parse", "HEAD:pic.bin").trim();
  let res = scanRevision(dir, "HEAD", BUILT_IN, readReviewed(""));
  assert.deepEqual(res.findings, []);
  assert.deepEqual(res.review.map((r) => [r.path, r.kind]), [["pic.bin", "binary"]]);
  res = scanRevision(dir, "HEAD", BUILT_IN, readReviewed("# reviewed\n" + oid + " pic.bin\n"));
  assert.deepEqual(res.review, []);
  // the working-tree scan agrees, and a changed binary needs a fresh review
  assert.deepEqual(scanRepository(dir, BUILT_IN, readReviewed(oid + " pic.bin")).review, []);
  writeFileSync(join(dir, "pic.bin"), Buffer.from([0, 9, 9, 9]));
  assert.equal(scanRepository(dir, BUILT_IN, readReviewed(oid + " pic.bin")).review.length, 1);
  // advisory: an unreviewed binary does not fail the check
  const cli = run(dir, []);
  assert.equal(cli.status, 0);
  assert.match(cli.out, /review \(advisory\): 1 opaque file/);
});

test("the range scan finds a file added and removed within the range, once", () => {
  const { dir, git } = repo();
  writeFileSync(join(dir, "a.txt"), "base\n");
  git("add", ".");
  git("commit", "--quiet", "-m", "base");
  const base = git("rev-parse", "HEAD").trim();
  const leak = "cache at " + home + "alice/work/\n";
  writeFileSync(join(dir, "tmp.md"), leak);
  writeFileSync(join(dir, "copy.md"), leak); // the same blob at a second path
  git("add", ".");
  git("commit", "--quiet", "-m", "add");
  git("rm", "--quiet", "tmp.md", "copy.md");
  git("commit", "--quiet", "-m", "remove");
  const tip = scanRevision(dir, "HEAD", BUILT_IN, readReviewed(""));
  assert.deepEqual(tip.findings, []);
  const range = scanRange(dir, base + "..HEAD", BUILT_IN, readReviewed(""), tip.entries);
  assert.equal(range.findings.length, 1); // one blob, scanned once
  assert.equal(range.findings[0].area, "range");
  // nothing before the range is scanned again
  assert.deepEqual(scanRange(dir, "HEAD~1..HEAD", BUILT_IN, readReviewed(""), tip.entries).findings, []);
  const cli = run(dir, ["--ci", "--rev", "HEAD", "--commits", base + "..HEAD"]);
  assert.equal(cli.status, 1);
  assert.match(cli.out, /introduced in the range, "(tmp|copy)\.md" line 1: absolute home path/);
  assert.ok(!cli.out.includes("alice"));
});

test("ci refuses project-specific patterns; locally they come from the file the environment names", () => {
  const { dir, git } = repo();
  writeFileSync(join(dir, "a.txt"), "ran on secret" + "-host\n");
  git("add", ".");
  git("commit", "--quiet", "-m", "add");
  const patterns = join(mkdtempSync(join(tmpdir(), "patterns-")), "patterns.txt");
  writeFileSync(patterns, "secret-host\n");
  assert.equal(run(dir, ["--ci"], { PUBLIC_BOUNDARY_PATTERNS_FILE: patterns }).status, 2);
  assert.equal(run(dir, ["--ci", "--patterns-file", patterns]).status, 2);
  assert.equal(run(dir, ["--ci"]).status, 0);
  assert.equal(run(dir, ["--require-private"]).status, 2);
  const local = run(dir, ["--require-private"], { PUBLIC_BOUNDARY_PATTERNS_FILE: patterns });
  assert.equal(local.status, 1);
  assert.match(local.out, /"a\.txt" line 1: private pattern on line 1/);
});

test("output never shows a match without --show, and escapes control characters", () => {
  const f = { area: "tree", part: "content", path: "evil\n::error::x", file: 4, line: 3, rule: "absolute home path", match: "m" };
  const local = describe(f);
  assert.ok(!local.includes("\n"));
  assert.ok(!local.includes(" \"m\""));
  assert.ok(describe(f, { show: true }).endsWith(" \"m\""));
  const hidden = new Set([f.path]);
  assert.equal(describe({ ...f, part: "path" }, { hidden }), "path of tracked file #4: absolute home path");
  assert.ok(!describeReview({ ...f, kind: "binary", oid: "0".repeat(40) }, hidden).includes("evil"));
});
