import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { inScope, loadMarkers, scanText, MARKERS_FILE } from "./check_public_text.mjs";

const { scope, markers } = loadMarkers(readFileSync(MARKERS_FILE, "utf8"));
const rulesFired = (text) => scanText(text, markers).map((f) => f.rule);

// fixture phrases are assembled from parts so this file reads as plain test data
const join = (...parts) => parts.join(" ");

test("internal process wording is found", () => {
  assert.ok(rulesFired(join("ships under the", "build-then-ask", "posture")).includes("build-then-ask wording"));
  assert.ok(rulesFired("licence_needs_review_build_then_ask_sib_attribution").includes("build-then-ask wording"));
  assert.ok(rulesFired(join("under the", "PI ruling", "of 2026-07-11")).includes("investigator reference"));
  assert.ok(rulesFired(join("a reuse", "ask is outgoing")).includes("outstanding ask"));
  assert.ok(rulesFired(join("the clean", "courtesy unblock")).includes("courtesy note"));
  assert.ok(rulesFired(join("the boundary", "lane is held")).includes("agent lane"));
  assert.ok(rulesFired(join("RO/SK/CI/MONSTAT", "line")).includes("precedent family"));
  assert.ok(rulesFired(join("approved on 2026-07-11", "(task 12)")).includes("internal task number"));
  assert.ok(rulesFired(join("reverts in a", "single commit")).includes("single-commit revert"));
});

test("published facts pass", () => {
  for (const text of [
    "No open-data licence is stated. The derived summaries are published with attribution to the National Statistics Office; reuse terms have not been confirmed.",
    "Statistics Iceland, Populations by religious and life stance organizations 1998-2026",
    "PI",
    "Piauí (PI) and Maranhão (MA)",
    "Image courtesy of the National Library",
    "Square Lane, Petone",
  ]) {
    assert.deepEqual(rulesFired(text), [], text);
  }
});

test("scope covers data products and region pages only", () => {
  assert.ok(inScope("apps/regions/sc/data/area_summary_district.json", scope));
  assert.ok(inScope("apps/regions/sc/data/area_summary_district.csv", scope));
  assert.ok(inScope("apps/regions/sc/index.html", scope));
  assert.ok(inScope("apps/regions/sc/overview.html", scope));
  assert.ok(inScope("apps/shared/data/region-catalog.json", scope));
  assert.ok(!inScope("docs/operational-definition.md", scope));
  assert.ok(!inScope("apps/regions/nz/js/ruling-register.generated.js", scope));
  assert.ok(inScope("apps/regions/sc/index.html", scope, ["apps/regions/sc"]));
  assert.ok(!inScope("apps/regions/sc/index.html", scope, ["apps/regions/s"]));
});
