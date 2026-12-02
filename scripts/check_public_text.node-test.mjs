import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { inScope, loadMarkers, scanText, LFS_POINTER, MARKERS_FILE } from "./check_public_text.mjs";

const { scope, markers } = loadMarkers(readFileSync(MARKERS_FILE, "utf8"));
const rulesFired = (text) => scanText(text, markers).map((f) => f.rule);

// fixtures use invented dates, task numbers and country codes; phrases are assembled from parts
// so this file reads as test data rather than as published text
const join = (...parts) => parts.join(" ");

test("internal process wording is found", () => {
  const cases = [
    [join("ships under the", "build-then-ask", "posture"), "build-then-ask wording"],
    ["licence_needs_review_build_then_ask_xx_attribution", "build-then-ask wording"],
    [join("under the", "PI ruling", "of 2031-01-02"), "investigator reference"],
    ["flag_a;pi_ratified_2031_01_02;flag_b", "investigator token"],
    [join("published under the", "project-lead", "approval"), "project-lead reference"],
    [join("the", "conductor transcription", "is the build input"), "conductor reference"],
    [join("a reuse", "ask is outgoing"), "outstanding ask"],
    [join("the clean", "courtesy unblock"), "courtesy note"],
    [join("the boundary", "lane is held"), "agent lane"],
    [join("AA/BB/CC", "line"), "precedent family"],
    [join("approved on 2031-01-02", "(task 99)"), "internal task number"],
    [join("the page", "reverts in a single commit"), "revert promise"],
    [join("the map will be", "withdrawn if", "the office objects"), "revert promise"],
    [join("used with attribution", "pending confirmation"), "pending confirmation"],
    [join("scan", "received by email", "from a collaborator"), "private correspondence"],
    [join("see the", "private manifest"), "private manifest"],
    [join("transcribed", "by Claude"), "agent attribution"],
    [join("documented-discrepancy", "ruling"), "internal ruling"],
    [join("both", "ruled construct", "fields"), "internal ruling"],
    ["cache at " + "/" + "Users" + "/" + "someone/raw.pdf", "absolute local path"],
    ["flag_x_pi_ratified_2031", "investigator token"],
    ["licence_needs_review_pending_pi_task_99", "investigator token"],
    ["licence_needs_review_pending_pi_task_99", "internal task number"],
    ['"notes": "used with attribution, ' + 'pending\\nconfirmation"', "pending confirmation"],
    ['"notes": "approved (task\\n99)"', "internal task number"],
    ['"notes": "used with attribution, pending\\r\\nconfirmation"', "pending confirmation"],
    ['"notes": "used with attribution, pending\\n  confirmation"', "pending confirmation"],
    ["approved (task  99)", "internal task number"],
    ["approved (task\t99)", "internal task number"],
  ];
  for (const [text, rule] of cases) assert.ok(rulesFired(text).includes(rule), text + " -> " + rule);
});

test("a phrase wrapped after trailing spaces is found", () => {
  const rules = rulesFired(["used with attribution, pending  ", "confirmation from the office"].join("\n"));
  assert.ok(rules.includes("pending confirmation"), rules.join(","));
});

test("a phrase wrapped onto the next line is found", () => {
  const text = ["    // derived summaries ship with attribution (PI", "    // task 99, 2031-01-02); raw files stay local"].join("\n");
  const rules = rulesFired(text);
  assert.ok(rules.includes("internal task number"), rules.join(","));
});

test("published facts pass", () => {
  for (const text of [
    "No open-data licence is stated. The derived summaries are published with attribution to the National Statistics Office; reuse terms have not been confirmed.",
    "Statistics Iceland, Populations by religious and life stance organizations 1998-2026",
    "PI",
    "Piauí (PI) and Maranhão (MA)",
    "Teresina (PI, Brasil)",
    "Conductor Street, Wellington",
    "the bus conductor and the choir",
    "a Supreme Court ruling of 1974 on the community's status",
    "a Supreme Court ruling of 2031-01-02",
    "a court ruling of 2031-08-24",
    "Image courtesy of the National Library",
    "Square Lane, Petone",
    "Italy is the first attendance map in the practice lane",
    "Source: Pakistan Bureau of Statistics (PBS), Population and Housing Census 2023",
  ]) {
    assert.deepEqual(rulesFired(text), [], text);
  }
});

test("scope covers data products, region pages and data notes only", () => {
  for (const path of [
    "apps/regions/xx/data/area_summary_district.json",
    "apps/regions/xx/data/area_summary_district.csv",
    "apps/regions/xx/data/xx_district_2031.geojson",
    "apps/regions/xx/data/source/sources.csv",
    "apps/regions/xx/index.html",
    "apps/regions/xx/overview.html",
    "apps/regions/index.html",
    "apps/shared/data/region-catalog.json",
    "data/nz_places.geojson",
    "docs/using-the-census-religion-data.md",
    "docs/development/data-source-register-2026-08-14.md",
    "docs/development/data-source-register-round2-2026-08-14.md",
    "docs/development/layer-families-design-2026-08-29.md",
  ]) assert.ok(inScope(path, scope), path);
  for (const path of [
    "docs/operational-definition.md",
    "apps/regions/nz/js/ruling-register.generated.js",
    "apps/regions/nz/review.html",
    "CHANGELOG.md",
  ]) assert.ok(!inScope(path, scope), path);
  assert.ok(inScope("apps/regions/xx/index.html", scope, ["apps/regions/xx"]));
  assert.ok(!inScope("apps/regions/xx/index.html", scope, ["apps/regions/x"]));
});

test("a Git LFS pointer is recognised so it is reported as not checked", () => {
  assert.ok(LFS_POINTER.test("version https://git-lfs.github.com/spec/v1\noid sha256:" + "0".repeat(64) + "\nsize 1\n"));
  assert.ok(!LFS_POINTER.test('{"type": "FeatureCollection"}'));
});
