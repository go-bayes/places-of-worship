import assert from "node:assert/strict";
import test from "node:test";
import {
  CRITERIA_REJECTION_CAVEAT,
  assertAcceptanceCriteria,
  assertCriteriaAssessment,
  assertRejection,
  assertRulingsCited,
  currentDefinitionStamp,
  decisionHashV2Envelope,
  proposedRulingsCited,
  rejectionPillText,
  sortedPlaceLinks,
} from "./reviewDecisionV2.ts";
import { DEFINITION_STAMP, RULINGS } from "./rulingRegister.generated.ts";
import { canonicalJson, sha256 } from "./sha256.ts";

const met = { finding: "met" };
const criteria = (c1 = met, c2 = met, c3 = met) => ({ c1, c2, c3 });

test("a criterion not met names its reason; a reason belongs to its criterion", () => {
  assert.doesNotThrow(() => assertCriteriaAssessment(criteria()));
  assert.throws(() => assertCriteriaAssessment(criteria(met, { finding: "not_met" })), /Criterion 2 is not met: choose the reason/);
  assert.throws(() => assertCriteriaAssessment(criteria(met, { finding: "not_met", reason: "single_household" })), /not a reason for this criterion/);
  assert.throws(() => assertCriteriaAssessment(criteria(met, met, { finding: "uncertain", reason: "single_household" })), /only when the criterion is not met/);
  assert.throws(() => assertCriteriaAssessment(criteria({ finding: "not_met", reason: "other" })), /describe the other reason/);
  assert.doesNotThrow(() => assertCriteriaAssessment(criteria({ finding: "not_met", reason: "other", reason_note: "The point lies at sea." })));
});

test("acceptance needs an assessment with no criterion not met; uncertain is accepted", () => {
  assert.throws(() => assertAcceptanceCriteria(undefined), /Assess criteria 1 to 3/);
  assert.throws(() => assertAcceptanceCriteria(criteria(met, { finding: "not_met", reason: "not_worship_addressee" })), /does not meet criterion 2 cannot be accepted/);
  assert.doesNotThrow(() => assertAcceptanceCriteria(criteria(met, { finding: "uncertain" })));
});

test("a rejection names its kind, and each kind carries what it needs", () => {
  const base = { decisionStatus: "rejected", criteria: undefined, placeLinks: [] };
  assert.throws(() => assertRejection({ ...base, rejectionKind: undefined }), /Choose why the record is rejected/);
  assert.throws(() => assertRejection({ ...base, rejectionKind: "criteria_not_met" }), /at least one criterion marked not met/);
  const household = criteria(met, met, { finding: "not_met", reason: "single_household" });
  assert.doesNotThrow(() => assertRejection({ ...base, rejectionKind: "criteria_not_met", criteria: household }));
  assert.doesNotThrow(() => assertRejection({ ...base, rejectionKind: "civic_observance" }));
  assert.throws(() => assertRejection({ ...base, rejectionKind: "component_of_other_place" }), /"part of" link/);
  assert.doesNotThrow(() => assertRejection({ ...base, rejectionKind: "component_of_other_place", placeLinks: [{ link_type: "component_of", other_place_ref: "w9" }] }));
  assert.throws(() => assertRejection({ ...base, decisionStatus: "accepted_for_export", rejectionKind: "system_test" }), /only to a rejected decision/);
  assert.doesNotThrow(() => assertRejection({ ...base, decisionStatus: "deferred", rejectionKind: undefined }));
});

test("the criteria pill names the criterion and the reason, and the caveat says what it does not judge", () => {
  const graduation = criteria(met, { finding: "not_met", reason: "held_once_only" });
  assert.equal(rejectionPillText("criteria_not_met", graduation), "Does not meet the project's criteria (criterion 2: held once only)");
  assert.equal(rejectionPillText("civic_observance", undefined), "Civic observance");
  assert.equal(rejectionPillText(undefined, undefined), "Rejected");
  assert.match(CRITERIA_REJECTION_CAVEAT, /does not judge whether the site is sacred/);
});

test("cited rulings must be in the register; proposed ids are kept and reported", () => {
  const ruled = RULINGS.find((entry) => entry.status === "ruled").ruling_id;
  const proposed = RULINGS.find((entry) => entry.status === "proposed").ruling_id;
  assert.deepEqual(assertRulingsCited([proposed, ruled]), [proposed, ruled].sort());
  assert.deepEqual(proposedRulingsCited([proposed, ruled]), [proposed]);
  assert.throws(() => assertRulingsCited(["R-1999-01-01-01"]), /Unknown ruling "R-1999-01-01-01"/);
  assert.throws(() => assertRulingsCited([ruled, ` ${ruled}`]), /Cite each ruling once/);
  assert.throws(() => assertRulingsCited(Array.from({ length: 21 }, () => ruled)), /at most 20/);
  assert.equal(assertRulingsCited([]), undefined);
});

test("the definition stamp is the register's", () => {
  assert.deepEqual(currentDefinitionStamp(), { ...DEFINITION_STAMP });
  assert.equal(currentDefinitionStamp().definition_version, "0.1.7");
});

test("the version 2 envelope sorts its set-like arrays, so input order does not change the hash", () => {
  const a = { link_type: "predecessor", to_ref: "n2" };
  const b = { link_type: "by_location", to_ref: "n2" };
  const f1 = { passage_key: "b", passage_date: { mode: "known", date: "1950" }, relation: "continues", rejected_reading: "Read as new.", account_source: "Y", competing: false };
  const f2 = { ...f1, passage_key: "a" };
  const base = { v1Fields: { task_id: "t", decision_status: "accepted_for_export" }, criteriaAssessment: criteria(), rejectionKind: undefined, definitionSha256: "abc", reviewSnapshotHash: undefined };
  const one = decisionHashV2Envelope({ ...base, identityFindings: [f1, f2], placeLinks: [a, b], rulingsCited: ["R-2", "R-1"] });
  const two = decisionHashV2Envelope({ ...base, identityFindings: [f2, f1], placeLinks: [b, a], rulingsCited: ["R-1", "R-2"] });
  assert.equal(canonicalJson(one), canonicalJson(two));
  assert.equal(one.schema_version, "review-decision.v2");
  assert.deepEqual(one.decision.rulings_cited, ["R-1", "R-2"]);
  assert.deepEqual(one.decision.identity_findings.map((f) => f.passage_key), ["a", "b"]);
  assert.deepEqual(sortedPlaceLinks([a, b]), [b, a]);
  // absent keys drop out of the canonical bytes
  assert.ok(!canonicalJson(one).includes("review_snapshot_hash"));
  assert.ok(!canonicalJson(one).includes("rejection_kind"));
});

test("the version 2 envelope binds the place a duplicate names: changing only the target changes the hash", () => {
  const base = {
    v1Fields: { task_id: "t", decision_status: "accepted_for_export", identity_decision: "duplicate" },
    identityFindings: undefined, placeLinks: [], criteriaAssessment: criteria(), rejectionKind: undefined, rulingsCited: undefined,
    definitionSha256: "abc", reviewSnapshotHash: undefined,
  };
  const one = canonicalJson(decisionHashV2Envelope({ ...base, linkedSiteIds: ["n1"] }));
  const two = canonicalJson(decisionHashV2Envelope({ ...base, linkedSiteIds: ["n2"] }));
  assert.notEqual(one, two);
  assert.equal(canonicalJson(decisionHashV2Envelope({ ...base, linkedSiteIds: ["n2", "n1"] })), canonicalJson(decisionHashV2Envelope({ ...base, linkedSiteIds: ["n1", "n2"] })));
  // no target: the key drops out, as before
  assert.equal(canonicalJson(decisionHashV2Envelope({ ...base, linkedSiteIds: undefined })), canonicalJson(decisionHashV2Envelope(base)));
});

// a frozen vector: two competing findings, unsorted place links and cited
// rulings. any change to the envelope, to sortedFindings or to
// sortedPlaceLinks changes this hash and must come with a new hash version
test("the version 2 decision hash of a fixed decision is frozen", () => {
  const envelope = decisionHashV2Envelope({
    v1Fields: {
      review_decision_id: "task_1:review:1789000000000:users_2",
      task_id: "task_1",
      evidence_draft_id: "task_1:draft",
      reviewer_user_id: "users_2",
      decision_status: "accepted_for_export",
      decision_note: "Checked the record and its sources.",
      identity_decision: "conversion",
      target_year_affects: [],
      created_at: 1789000000000,
      updated_at: 1789000000000,
    },
    identityFindings: [
      { passage_key: "resumption|2015|link:bbbbbbbbbbbbbbbb", passage_date: { mode: "known", date: "2015" }, relation: "succeeds", manner_of_passage: "sale", rejected_reading: "The retreat began a new place.", account_source: "Diocesan sale record", competing: true },
      { passage_key: "resumption|2015|link:bbbbbbbbbbbbbbbb", passage_date: { mode: "known", date: "2015" }, relation: "continues", rejected_reading: "The sale ended the place.", account_source: "Parish history", competing: true },
    ],
    placeLinks: [
      { link_type: "shares_precinct", to_ref: "n2", start: { mode: "known", date: "2000" } },
      { link_type: "by_location", to_ref: "n1" },
    ],
    criteriaAssessment: { c1: { finding: "met" }, c2: { finding: "met" }, c3: { finding: "uncertain" } },
    rejectionKind: undefined,
    rulingsCited: ["R-B", "R-A"],
    definitionSha256: "a".repeat(64),
    reviewSnapshotHash: "b".repeat(64),
  });
  assert.equal(sha256(canonicalJson(envelope)), "2f633d62bc03dd11d0846b99693ea1c7ce767546ef954bfb5c93600526aa8255");
});
