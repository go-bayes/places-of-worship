import assert from "node:assert/strict";
import test from "node:test";
import { wideRowFromRecord, wideTargetYearStatuses } from "./exportEligibility.ts";

// every accepted place (definition 0.1.7): every accepted place forms a wide row, and a year
// no evidence assessed is written not_assessed rather than dropping the row
test("every accepted place: a year with no status, or an empty one, is written not_assessed; assessed years keep their status", () => {
  assert.deepEqual(
    wideTargetYearStatuses({ "2013": "present", "2018": "" }, [2013, 2018, 2023]),
    { "2013": "present", "2018": "not_assessed", "2023": "not_assessed" },
  );
  assert.deepEqual(wideTargetYearStatuses(undefined, [2023]), { "2023": "not_assessed" });
  assert.deepEqual(wideTargetYearStatuses({ "2023": "unknown" }, [2023]), { "2023": "unknown" });
});

test("every accepted place: a draft with no generated row is given the columns its task and its own fields record, and nothing else", () => {
  const row = wideRowFromRecord(
    {
      task_id: "t1",
      country_code: "NZ",
      name: "Test chapel",
      geometry: { type: "Point", coordinates: [174.5, -41.25] },
      matched_osm_id: "123",
      osm_object_type: "node",
      matched_current_site_id: "n123",
    },
    { evidence_draft_id: "t1:rapid", source_type: "field_observation", privacy_flag: "clear", locality_raw: "Island Bay" },
  );
  assert.deepEqual(row, {
    evidence_row_id: "t1:rapid",
    country_code: "NZ",
    source_type: "field_observation",
    name_raw: "Test chapel",
    locality_raw: "Island Bay",
    latitude: -41.25,
    longitude: 174.5,
    matched_osm_id: "123",
    osm_object_type: "node",
    matched_current_site_id: "n123",
    privacy_flag: "clear",
  });
  // a task with no point gives no coordinates, never a guessed one
  assert.equal(wideRowFromRecord({ task_id: "t2", country_code: "NZ", name: "x", geometry: null }, { evidence_draft_id: "d" }).latitude, undefined);
});

const { exportAuthorityDecision, authorityDraftIdsByTask } = await import("./exportEligibility.ts");
const decision = (id, task, draft, at, status = "accepted_for_export") => ({ review_decision_id: id, task_id: task, evidence_draft_id: draft, decision_status: status, created_at: at });
const acceptance = (id, task, decisionId, at, outcome = "accepted") => ({ acceptance_id: id, task_id: task, review_decision_id: decisionId, outcome, created_at: at });

test("no forks: the latest accepted acceptance names the authority, whatever the decision times", () => {
  const decisions = [decision("d1", "t1", "t1:a", 10), decision("d2", "t1", "t1:b", 20)];
  const named = exportAuthorityDecision(decisions, [acceptance("a1", "t1", "d2", 30), acceptance("a2", "t1", "d1", 40)]);
  assert.equal(named.authority.review_decision_id, "d1");
  // a later return does not displace the latest accepted acceptance
  const returned = exportAuthorityDecision(decisions, [acceptance("a1", "t1", "d2", 30), acceptance("a2", "t1", "d1", 40, "returned")]);
  assert.equal(returned.authority.review_decision_id, "d2");
});

test("no forks: with no acceptance the newest accepted decision is the authority, and ties fall to the id", () => {
  const decisions = [decision("d1", "t1", "t1:a", 10), decision("d3", "t1", "t1:c", 20), decision("d2", "t1", "t1:b", 20), decision("d9", "t1", "t1:z", 99, "rejected")];
  assert.equal(exportAuthorityDecision(decisions, []).authority.review_decision_id, "d3");
  assert.equal(exportAuthorityDecision([...decisions].reverse(), []).authority.review_decision_id, "d3");
});

test("no forks: an acceptance naming a decision not given leaves no authority", () => {
  const out = exportAuthorityDecision([decision("d1", "t1", "t1:a", 10)], [acceptance("a1", "t1", "d7", 30)]);
  assert.equal(out.authorityId, "d7");
  assert.equal(out.authority, null);
});

test("no forks: one draft per task across a batch", () => {
  const map = authorityDraftIdsByTask(
    [decision("d1", "t1", "t1:a", 10), decision("d2", "t1", "t1:b", 20), decision("d3", "t2", "t2:a", 5)],
    [acceptance("a1", "t1", "d1", 30), acceptance("a2", "t1", "d2", 40)],
  );
  assert.deepEqual([...map.entries()], [["t1", "t1:b"], ["t2", "t2:a"]]);
});
