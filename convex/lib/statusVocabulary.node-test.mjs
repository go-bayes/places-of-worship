// holds apps/regions/nz/js/status-vocabulary.js, the portal's one label
// table, equal to the validators in convex/model.ts: every stored value has
// a label and no label names a value the backend refuses
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

import * as model from "../model.ts";

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, "..", "..");

function vocabulary() {
  const source = fs.readFileSync(path.join(repoRoot, "apps/regions/nz/js/status-vocabulary.js"), "utf8");
  const context = { window: {} };
  vm.createContext(context);
  vm.runInContext(source, context);
  return context.window.PowStatusVocabulary;
}

// the literal values of a union of literals, or of one literal
function literals(validator) {
  if (validator.kind === "literal") return [validator.value];
  assert.equal(validator.kind, "union", "expected a union of literals");
  return validator.members.flatMap((m) => literals(m));
}

const sorted = (values) => [...values].sort();

const PAIRS = {
  TARGET_YEAR_STATUS: model.targetYearStatus,
  LINK_YEAR_STATUS: model.linkYearStatus,
  USE_LEVEL: model.derivedUseLevel,
  USE_FREQUENCY: model.occupancyUseFrequency,
  START_BASIS: model.occupancyStartBasis,
  END_BASIS: model.occupancyEndBasis,
  END_REASON: model.occupancyEndReason,
  TARGET_YEAR_BASIS: model.targetYearBasis,
  CARD_KIND: model.occupancyCardKind,
  OCCURRENCE: model.occupancyOccurrence,
  ESTABLISHED_BASIS: model.establishedBasis,
  COVERAGE: model.occupancyCoverage,
  SOURCE_KIND: model.occupancySourceKind,
  SOURCE_BASIS: model.historicalClaimSourceBasis,
  CONFIDENCE: model.historicalClaimConfidence,
  CHANGE_CLASS: model.changeClass,
  COMMUNITY_ROLE: model.communityRole,
  PARTICIPATION_MODE: model.participationMode,
  ASYNC_BASIS: model.asyncBasis,
  GROUPING_BASIS: model.groupingBasis,
  COMMUNITY_TYPE: model.communityType,
  CRITERION_FINDING: model.criterionFinding,
  CRITERION_REASON: model.criterionReason,
  REJECTION_KIND: model.rejectionKind,
  IDENTITY_RELATION: model.identityRelation,
  MANNER_OF_PASSAGE: model.mannerOfPassage,
  NEITHER_REASON: model.neitherReason,
  PLACE_LINK_TYPE: model.placeLinkType,
};

test("every label table holds exactly the values its validator accepts", () => {
  const vocab = vocabulary();
  for (const [name, validator] of Object.entries(PAIRS)) {
    const values = vocab[name].map((row) => row.value);
    assert.equal(new Set(values).size, values.length, `${name} repeats a value`);
    assert.deepEqual(sorted(values), sorted(literals(validator)), `${name} differs from convex/model.ts`);
    for (const row of vocab[name]) assert.ok(row.label.trim().length > 0, `${name}.${row.value} has no label`);
  }
});

test("the claim value codes match the lists the backend checks", () => {
  const vocab = vocabulary();
  // the tables come from another realm, so compare plain copies
  const values = (rows) => JSON.parse(JSON.stringify(rows.map((r) => r.value)));
  assert.deepEqual(values(vocab.LEGAL_STANDING), [model.LEGAL_STANDING_NOT_STATED, ...model.LEGAL_STANDING_CODES]);
  assert.deepEqual(values(vocab.SITE_STATE), [...model.SITE_STATE_CODES]);
});

test("every derived status is a target-year status with a label", () => {
  const targets = new Set(literals(model.targetYearStatus));
  for (const status of literals(model.derivedPresenceStatus)) assert.ok(targets.has(status), status);
});

test("stored present and absent read as in use and not in use, and unknown keeps its gloss", () => {
  const vocab = vocabulary();
  assert.equal(vocab.label("TARGET_YEAR_STATUS", "present"), "In use");
  assert.equal(vocab.label("TARGET_YEAR_STATUS", "absent"), "Not in use");
  assert.equal(vocab.gloss("TARGET_YEAR_STATUS", "unknown"), "no source covers this year");
  assert.equal(vocab.gloss("TARGET_YEAR_STATUS", "not_assessed"), "not yet reviewed");
});

test("the card choices set a valid card kind and occurrence, each pair once", () => {
  const vocab = vocabulary();
  const kinds = new Set(literals(model.occupancyCardKind));
  const occurrences = new Set(literals(model.occupancyOccurrence));
  const pairs = new Set();
  for (const choice of vocab.CARD_CHOICE) {
    assert.ok(kinds.has(choice.card_kind), choice.value);
    assert.ok(occurrences.has(choice.occurrence), choice.value);
    pairs.add(`${choice.card_kind}/${choice.occurrence}`);
  }
  assert.equal(pairs.size, vocab.CARD_CHOICE.length);
});

test("each criterion's reasons are criterion reasons", () => {
  const reasons = new Set(literals(model.criterionReason));
  const all = new Set();
  for (const list of Object.values(model.CRITERION_REASONS)) {
    for (const reason of list) {
      assert.ok(reasons.has(reason), reason);
      all.add(reason);
    }
  }
  assert.deepEqual(sorted(all), sorted(reasons));
});

test("options leave out values no longer offered", () => {
  const vocab = vocabulary();
  const offered = vocab.options("USE_FREQUENCY", ["uncertain"]).map(([value]) => value);
  assert.ok(!offered.includes("uncertain"));
  assert.equal(offered.length, vocab.USE_FREQUENCY.length - 1);
  assert.equal(vocab.label("USE_FREQUENCY", "no_such_value"), "no_such_value");
});
