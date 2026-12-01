import assert from "node:assert/strict";
import test from "node:test";
import { isWideEvidenceExportEligible } from "./exportEligibility.ts";

test("a present-day field observation with no assessed target year remains JSONL-only", () => {
  assert.equal(isWideEvidenceExportEligible({
    source_type: "field_observation",
    target_year_statuses: { "2013": "not_assessed", "2018": "not_assessed", "2023": "not_assessed" },
  }), false);
});

test("a field observation may form a wide row when its capture year is a target year", () => {
  assert.equal(isWideEvidenceExportEligible({
    source_type: "field_observation",
    target_year_statuses: { "2023": "present" },
  }), true);
});

test("raw-label denomination evidence with no assessed target year remains JSONL-only", () => {
  assert.equal(isWideEvidenceExportEligible({
    action: "denomination_or_shared_use",
    source_type: "other",
    target_year_statuses: { "2023": "not_assessed" },
  }), false);
});

test("denomination evidence may form a wide row when independent evidence assesses a target year", () => {
  assert.equal(isWideEvidenceExportEligible({
    action: "denomination_or_shared_use",
    source_type: "other",
    target_year_statuses: { "2023": "present" },
  }), true);
});

test("no source forms a wide row without an assessed target year", () => {
  assert.equal(isWideEvidenceExportEligible({
    source_type: "street_imagery",
    target_year_statuses: { "2023": "not_assessed" },
  }), false);
});

test("a non-field source forms a wide row when it assesses a target year", () => {
  assert.equal(isWideEvidenceExportEligible({
    source_type: "street_imagery",
    target_year_statuses: { "2023": "uncertain" },
  }), true);
});


const { exportAuthorityDecision, authorityDraftIdsByTask } = await import("./exportEligibility.ts");
const decision = (id, task, draft, at, status = "accepted_for_export") => ({ review_decision_id: id, task_id: task, evidence_draft_id: draft, decision_status: status, created_at: at });
const acceptance = (id, task, decisionId, at, outcome = "accepted") => ({ acceptance_id: id, task_id: task, review_decision_id: decisionId, outcome, created_at: at });

test("X01: the latest accepted acceptance names the authority, whatever the decision times", () => {
  const decisions = [decision("d1", "t1", "t1:a", 10), decision("d2", "t1", "t1:b", 20)];
  const named = exportAuthorityDecision(decisions, [acceptance("a1", "t1", "d2", 30), acceptance("a2", "t1", "d1", 40)]);
  assert.equal(named.authority.review_decision_id, "d1");
  // a later return does not displace the latest accepted acceptance
  const returned = exportAuthorityDecision(decisions, [acceptance("a1", "t1", "d2", 30), acceptance("a2", "t1", "d1", 40, "returned")]);
  assert.equal(returned.authority.review_decision_id, "d2");
});

test("X01: with no acceptance the newest accepted decision is the authority, and ties fall to the id", () => {
  const decisions = [decision("d1", "t1", "t1:a", 10), decision("d3", "t1", "t1:c", 20), decision("d2", "t1", "t1:b", 20), decision("d9", "t1", "t1:z", 99, "rejected")];
  assert.equal(exportAuthorityDecision(decisions, []).authority.review_decision_id, "d3");
  assert.equal(exportAuthorityDecision([...decisions].reverse(), []).authority.review_decision_id, "d3");
});

test("X01: an acceptance naming a decision not given leaves no authority", () => {
  const out = exportAuthorityDecision([decision("d1", "t1", "t1:a", 10)], [acceptance("a1", "t1", "d7", 30)]);
  assert.equal(out.authorityId, "d7");
  assert.equal(out.authority, null);
});

test("X01: one draft per task across a batch", () => {
  const map = authorityDraftIdsByTask(
    [decision("d1", "t1", "t1:a", 10), decision("d2", "t1", "t1:b", 20), decision("d3", "t2", "t2:a", 5)],
    [acceptance("a1", "t1", "d1", 30), acceptance("a2", "t1", "d2", 40)],
  );
  assert.deepEqual([...map.entries()], [["t1", "t1:b"], ["t2", "t2:a"]]);
});
