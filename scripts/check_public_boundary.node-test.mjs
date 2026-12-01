import { test } from "node:test";
import assert from "node:assert/strict";
import { BUILT_IN, allowedEmail, parsePatterns, scanBranch, scanText } from "./check_public_boundary.mjs";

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
