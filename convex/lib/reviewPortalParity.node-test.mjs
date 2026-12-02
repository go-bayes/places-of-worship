// the review form's copies of the review_v2 rules and wording, held equal
// to the server's: apps/regions/nz/js/review-portal.js against
// convex/lib/identityLinks.ts, convex/lib/identityFindings.ts and
// convex/lib/reviewDecisionV2.ts, and both against the label table
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

import { PLACE_LINK_RULES, ANY_BASIS_PLACE_LINKS } from "./identityLinks.ts";
import { CONTINUING_WORSHIP_REFUSAL, RESUMPTION_REFUSAL, MIN_REJECTED_READING } from "./identityFindings.ts";
import { CRITERIA_REJECTION_CAVEAT, CRITERION_REASON_TEXT, IDENTITY_CODING_RULE_NOTE, REJECTION_KIND_TEXT, UNCERTAIN_GROUPING_REFUSAL } from "./reviewDecisionV2.ts";
import { CRITERION_REASONS, MIN_REJECTED_READING as MODEL_MIN_REJECTED_READING, identityDecision } from "../model.ts";

const here = path.dirname(fileURLToPath(import.meta.url));
const portalSource = fs.readFileSync(path.resolve(here, "../../apps/regions/nz/js/review-portal.js"), "utf8");
const vocab = (() => {
  const context = { window: {} };
  vm.createContext(context);
  vm.runInContext(fs.readFileSync(path.resolve(here, "../../apps/regions/nz/js/status-vocabulary.js"), "utf8"), context);
  return context.window.PowStatusVocabulary;
})();

// a const the portal declares, evaluated on its own
function portalConst(name) {
  const match = portalSource.match(new RegExp(`const ${name} = ([\\s\\S]*?);\\n`));
  assert.ok(match, `review-portal.js declares ${name}`);
  return JSON.parse(JSON.stringify(new Function(`return (${match[1]});`)()));
}

test("the form's place-link rules are the server's", () => {
  assert.deepEqual(portalConst("PLACE_LINK_RULES"), JSON.parse(JSON.stringify(PLACE_LINK_RULES)));
  assert.deepEqual(portalConst("ANY_BASIS_PLACE_LINKS"), [...ANY_BASIS_PLACE_LINKS]);
  // every basis a new decision may choose has a rule
  for (const basis of identityDecision.members.map((m) => m.value).filter((v) => v !== "relocation")) {
    assert.ok(PLACE_LINK_RULES[basis], basis);
  }
});

test("the refusals and fixed wording are the same words in both places", () => {
  assert.equal(portalConst("RESUMPTION_REFUSAL"), RESUMPTION_REFUSAL);
  assert.equal(portalConst("CONTINUING_WORSHIP_REFUSAL"), CONTINUING_WORSHIP_REFUSAL);
  assert.equal(portalConst("IDENTITY_CODING_RULE_NOTE"), IDENTITY_CODING_RULE_NOTE);
  assert.equal(portalConst("CRITERIA_REJECTION_CAVEAT"), CRITERIA_REJECTION_CAVEAT);
  assert.equal(portalConst("MIN_REJECTED_READING"), MIN_REJECTED_READING);
  assert.equal(portalConst("UNCERTAIN_GROUPING_REFUSAL"), UNCERTAIN_GROUPING_REFUSAL);
  assert.equal(MIN_REJECTED_READING, MODEL_MIN_REJECTED_READING);
});

test("the server's criterion and rejection wording follows the label table", () => {
  for (const reasons of Object.values(CRITERION_REASONS)) {
    for (const reason of reasons) assert.equal(CRITERION_REASON_TEXT[reason], vocab.label("CRITERION_REASON", reason), reason);
  }
  for (const [kind, text] of Object.entries(REJECTION_KIND_TEXT)) assert.equal(text, vocab.label("REJECTION_KIND", kind), kind);
  assert.equal(vocab.gloss("REJECTION_KIND", "criteria_not_met"), CRITERIA_REJECTION_CAVEAT);
});
