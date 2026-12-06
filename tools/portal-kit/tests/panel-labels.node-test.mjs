// a1 of round 3: no vocabulary code reaches the screen. the panels show
// every tradition, denomination, worship use, state and check result by
// its label from one table (apps/global/panel/labels.js), and the table
// holds every code of the project's denomination taxonomy
import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { REPO } from "../lib/backend.mjs";

const labels = await import(pathToFileURL(join(REPO, "apps/global/panel/labels.js")).href);
const taxonomy = JSON.parse(readFileSync(join(REPO, "schemas/denomination-taxonomy.json"), "utf8"));
const CODE = /^[a-z0-9]+([._][a-z0-9]+)+$/;

test("every denomination code of the taxonomy has a label in the one table", () => {
  const missing = taxonomy.denominations.map((d) => d.code).filter((code) => !labels.DENOMINATION_LABELS[code]);
  assert.deepEqual(missing, []);
});

test("codes are shown as words: christian.anglican, in_use, not_checked and the states", () => {
  assert.equal(labels.labelOf("denomination", "christian.anglican"), "Anglican");
  assert.equal(labels.labelOf("denomination", "roman_catholic"), "Catholic");
  assert.equal(labels.labelOf("worship_use", "in_use"), "In use");
  assert.equal(labels.labelOf("worship_use", "not_in_use"), "Not in use");
  assert.equal(labels.labelOf("tradition", "christian"), "Christian");
  assert.equal(labels.labelOf("result", "not_checked"), "not checked");
  assert.equal(labels.labelOf("state", "accepted"), "Accepted");
  // a code the table does not hold is still turned into words
  assert.equal(labels.labelOf("denomination", "christian.some_new_church"), "Some new church");
  assert.equal(labels.labelOf("state", "submitted_for_review"), "Submitted for review");
  // free text a person typed is shown as typed
  assert.equal(labels.labelOf("denomination", "St Mark's parish (Anglican)"), "St Mark's parish (Anglican)");
  assert.equal(labels.labelOf("name", "in_use"), "in_use");
});

test("no label in the table is itself a code", () => {
  const all = [labels.TRADITION_LABELS, labels.WORSHIP_USE_LABELS, labels.DENOMINATION_LABELS, labels.STATE_LABELS, labels.RESULT_LABELS].flatMap((t) => Object.values(t));
  assert.deepEqual(all.filter((l) => CODE.test(l)), []);
});

test("panel.js shows proposal values, states and results only through the table", () => {
  // data attributes carry codes for tests and styles; they are not shown
  const js = readFileSync(join(REPO, "apps/global/panel/panel.js"), "utf8").replace(/data-[a-z-]+="\$\{[^}]*\}"/g, "");
  assert.doesNotMatch(js, /esc\(p\.value\)/, "a proposal value printed raw");
  assert.doesNotMatch(js, /esc\((change|r|c)\.state\)/, "a state printed raw");
  assert.doesNotMatch(js, /esc\(c\.tradition\)/, "a tradition printed raw");
  assert.doesNotMatch(js, /\["in_use", "in use"\]/, "a second label table");
});
