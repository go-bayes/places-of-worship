// holds apps/regions/nz/js/definition-rules.js equal to
// convex/lib/definitionRules.ts, keeps a proposed rule switched off until a
// ruled register entry turns it on, and checks the cited-ruling rules
// against the generated register
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

import {
  DECISION_DEFAULTS,
  MAX_RULINGS_CITED,
  PROPOSED_RULES,
  PROPOSED_RULE_RULINGS,
  PROPOSED_RULE_SOURCES,
  assertRulingsCited,
  currentDefinitionStamp,
  enabledProposedRules,
  isProposedRuleEnabled,
  rulingEntry,
} from "./definitionRules.ts";
import { DEFINITION_STAMP, RULINGS } from "./rulingRegister.generated.ts";
import { MAX_RULINGS_CITED as MODEL_MAX_RULINGS_CITED } from "../model.ts";

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, "..", "..");

function portal() {
  const context = { window: {} };
  vm.createContext(context);
  for (const file of ["ruling-register.generated.js", "definition-rules.js"]) {
    vm.runInContext(fs.readFileSync(path.join(repoRoot, "apps/regions/nz/js", file), "utf8"), context);
  }
  return context.window;
}

const plain = (value) => JSON.parse(JSON.stringify(value));

test("a switch is on exactly when ruled register entries turn it on: the line 33 roll-up order", () => {
  for (const [id, on] of Object.entries(PROPOSED_RULES)) assert.equal(on, PROPOSED_RULE_RULINGS[id].length > 0, id);
  assert.equal(PROPOSED_RULES.link_rollup_not_in_use_before_uncertain, true);
  assert.deepEqual(enabledProposedRules(), ["link_rollup_not_in_use_before_uncertain"]);
  assert.ok(Object.isFrozen(PROPOSED_RULES));
  assert.ok(Object.isFrozen(PROPOSED_RULE_RULINGS));
});

test("the enabled set is sorted and follows an override", () => {
  const off = { ...PROPOSED_RULES, link_rollup_not_in_use_before_uncertain: false };
  assert.deepEqual(enabledProposedRules(off), []);
  assert.equal(isProposedRuleEnabled("link_rollup_not_in_use_before_uncertain", off), false);
  assert.equal(isProposedRuleEnabled("link_rollup_not_in_use_before_uncertain"), true);
});

test("each switch names proposed entries of the ruling register, and an on switch the ruled entries for the same sentences", () => {
  assert.deepEqual(Object.keys(PROPOSED_RULE_SOURCES).sort(), Object.keys(PROPOSED_RULES).sort());
  assert.deepEqual(Object.keys(PROPOSED_RULE_RULINGS).sort(), Object.keys(PROPOSED_RULES).sort());
  for (const [rule, ids] of Object.entries(PROPOSED_RULE_SOURCES)) {
    const proposed = ids.map((id) => {
      const entry = rulingEntry(id);
      assert.ok(entry, `${id} is not in the register`);
      assert.equal(entry.status, "proposed", id);
      return entry;
    });
    const ruled = PROPOSED_RULE_RULINGS[rule];
    if (ruled.length === 0) continue;
    // one ruled entry for each proposed one, on the same sentence
    assert.equal(ruled.length, proposed.length, rule);
    ruled.forEach((id, i) => {
      const entry = rulingEntry(id);
      assert.ok(entry, `${id} is not in the register`);
      assert.equal(entry.status, "ruled", id);
      assert.equal(entry.section, proposed[i].section, id);
      assert.equal(entry.first_words, proposed[i].first_words, id);
    });
  }
});

test("the portal mirror holds the same switches, sources and defaults", () => {
  const window = portal();
  const mirror = window.PowDefinitionRules;
  assert.deepEqual(plain(mirror.PROPOSED_RULES), plain(PROPOSED_RULES));
  assert.deepEqual(plain(mirror.PROPOSED_RULE_SOURCES), plain(PROPOSED_RULE_SOURCES));
  assert.deepEqual(plain(mirror.PROPOSED_RULE_RULINGS), plain(PROPOSED_RULE_RULINGS));
  assert.deepEqual(plain(mirror.DECISION_DEFAULTS), plain(DECISION_DEFAULTS));
  assert.equal(mirror.MAX_RULINGS_CITED, MAX_RULINGS_CITED);
  assert.deepEqual(plain(mirror.enabledProposedRules()), enabledProposedRules());
  const off = { link_rollup_not_in_use_before_uncertain: false };
  assert.deepEqual(plain(mirror.enabledProposedRules(off)), enabledProposedRules(off));
  assert.equal(mirror.isProposedRuleEnabled("link_rollup_not_in_use_before_uncertain"), true);
});

test("the portal register copy holds the server's stamp and rulings", () => {
  const window = portal();
  assert.deepEqual(plain(window.PowRulingRegister.DEFINITION_STAMP), plain(DEFINITION_STAMP));
  assert.deepEqual(plain(window.PowRulingRegister.RULINGS), plain(RULINGS));
});

test("cited rulings: known ids pass, sorted and de-duplicated; proposed ids are kept", () => {
  const ruled = RULINGS.find((r) => r.status === "ruled").ruling_id;
  const proposed = RULINGS.find((r) => r.status === "proposed").ruling_id;
  assert.deepEqual(assertRulingsCited([proposed, ruled, proposed]), [ruled, proposed].sort());
  assert.deepEqual(assertRulingsCited(undefined), []);
  assert.equal(portal().PowDefinitionRules.rulingsCitedProblem([proposed, ruled]), "");
});

test("cited rulings: an unknown id is refused, by the server and the mirror alike", () => {
  assert.throws(() => assertRulingsCited(["R-1999-01-01-01"]), /Unknown ruling R-1999-01-01-01/);
  assert.match(portal().PowDefinitionRules.rulingsCitedProblem(["R-1999-01-01-01"]), /Unknown ruling R-1999-01-01-01/);
});

test("cited rulings: at most twenty", () => {
  assert.equal(MAX_RULINGS_CITED, MODEL_MAX_RULINGS_CITED);
  const many = RULINGS.slice(0, MAX_RULINGS_CITED + 1).map((r) => r.ruling_id);
  assert.throws(() => assertRulingsCited(many), /at most 20/);
  assert.doesNotThrow(() => assertRulingsCited(many.slice(0, MAX_RULINGS_CITED)));
});

test("the definition stamp names the register's version, revision and checksum", () => {
  const register = JSON.parse(fs.readFileSync(path.join(repoRoot, "docs/ruling-register.json"), "utf8"));
  assert.deepEqual(currentDefinitionStamp(), {
    definition_version: register.definition.version,
    definition_revision: register.definition.revision,
    definition_sha256: register.definition.sha256,
  });
  assert.match(DEFINITION_STAMP.definition_sha256, /^[0-9a-f]{64}$/);
});

// each open-decision default is read where its decision is made, so a
// ruling changes one value; the alternatives behave as their decisions say
test("decision defaults: the probability column, the v1 cut-over, each with its alternative", async () => {
  const { exportedWideEvidenceFields, wideEvidenceFields } = await import("./wideEvidenceFields.ts");
  const { v1WritesRefused } = await import("./definitionRules.ts");
  const { assertV1AcceptanceAllowed } = await import("./reviewDecisionV2.ts");
  const years = [2013, 2018];
  // keep_probability_column: kept by default; off, the frozen csv drops only the probability columns
  assert.equal(DECISION_DEFAULTS.keep_probability_column, true);
  assert.deepEqual(exportedWideEvidenceFields(years), wideEvidenceFields(years));
  const without = exportedWideEvidenceFields(years, false);
  assert.ok(!without.some((field) => field.endsWith("_probability")));
  assert.deepEqual(without, wideEvidenceFields(years).filter((field) => !field.endsWith("_probability")));
  // refuse_v1_writes_from: no cut-over by default; with one, both sides of the date
  assert.equal(DECISION_DEFAULTS.refuse_v1_writes_from, null);
  const before = Date.UTC(2027, 0, 31, 12);
  const on = Date.UTC(2027, 1, 1, 0, 30);
  assert.equal(v1WritesRefused(on), false);
  assert.equal(v1WritesRefused(before, "2027-02-01"), false);
  assert.equal(v1WritesRefused(on, "2027-02-01"), true);
  assert.doesNotThrow(() => assertV1AcceptanceAllowed(false, "accepted_for_export", on));
  assert.doesNotThrow(() => assertV1AcceptanceAllowed(false, "accepted_for_export", before, "2027-02-01"));
  assert.throws(() => assertV1AcceptanceAllowed(false, "accepted_for_export", on, "2027-02-01"), /old format/);
  // a v2 acceptance, and a v1 rejection, still record after the cut-over
  assert.doesNotThrow(() => assertV1AcceptanceAllowed(true, "accepted_for_export", on, "2027-02-01"));
  assert.doesNotThrow(() => assertV1AcceptanceAllowed(false, "rejected", on, "2027-02-01"));
});
