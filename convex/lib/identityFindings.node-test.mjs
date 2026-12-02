import assert from "node:assert/strict";
import test from "node:test";
import {
  CONTINUING_WORSHIP_REFUSAL,
  RESUMPTION_REFUSAL,
  assertIdentityFindings,
  listIdentityPassages,
  listIdentityPassagesFn,
  movedFromPassageKey,
  passageLabel,
  sortedFindings,
  worshipContinuesAcross,
} from "./identityFindings.ts";

// a stored period in the shape the passages are read from
let nextIndex = 0;
function seg({ id, link, start, startMode = "known", startBasis = "first_seen_only", end, endMode = end === undefined ? "still_active" : "known", endBasis = "last_seen_only", endReason, occurrence, asof = "2024" }) {
  nextIndex += 1;
  const row = { occupancy_id: id ?? `occ_${nextIndex}`, segment_index: nextIndex, start_mode: startMode, start_basis: startBasis, end_mode: endMode, end_basis: endBasis };
  if (startMode === "known") row.start_date = start;
  if (startMode === "between") { row.start_not_earlier_than = start[0]; row.start_not_later_than = start[1]; }
  if (startMode === "by") row.start_not_later_than = start;
  if (endMode === "known") row.end_date = end;
  if (endMode === "between") { row.end_not_earlier_than = end[0]; row.end_not_later_than = end[1]; }
  if (endMode === "after") row.end_not_earlier_than = end;
  if (endMode === "still_active") row.still_active_asof = asof;
  if (endReason !== undefined) row.end_reason = endReason;
  if (link !== undefined) { row.link_id = link; row.contract_version = "occupancy_v2"; row.occurrence = occurrence ?? "took_place"; }
  else if (occurrence !== undefined) row.occurrence = occurrence;
  return row;
}

const LINK_P = "link:pppppppppppppppp";
const LINK_S = "link:ssssssssssssssss";
const finding = (passage, extra = {}) => ({ passage_key: passage.passage_key, passage_date: passage.passage_date, relation: "continues", rejected_reading: "The later worship began a new place.", account_source: "Parish history", competing: false, ...extra });
const check = (passages, findings, extra = {}) => assertIdentityFindings({ passages, findings, accepting: true, identityDecision: "same_site", placeLinks: [], segments: [], ...extra });

test("a record with no passage needs no finding", () => {
  const segments = [seg({ start: "1900", startBasis: "founding_stated" })];
  assert.deepEqual(listIdentityPassages(segments, [], undefined), []);
  assert.doesNotThrow(() => check([], undefined));
});

test("two overlapping communities make no passage", () => {
  const segments = [
    seg({ link: LINK_P, start: "1888", startBasis: "founding_stated", end: "1975", endBasis: "departure_stated" }),
    seg({ link: LINK_S, start: "1960", end: "1990", endBasis: "closure_stated" }),
  ];
  assert.deepEqual(listIdentityPassages(segments, [], undefined), []);
});

test("a desacralisation and a stated reopening make one resumption", () => {
  const segments = [
    seg({ id: "a", start: "1900", startBasis: "founding_stated", end: "2001", endBasis: "closure_stated", endReason: "desacralised" }),
    seg({ id: "b", start: "2004", startBasis: "reopening_stated" }),
  ];
  const passages = listIdentityPassages(segments, [], undefined);
  assert.equal(passages.length, 1);
  assert.equal(passages[0].kind, "resumption");
  assert.deepEqual(passages[0].passage_date, { mode: "known", date: "2004" });
  assert.deepEqual(passages[0].occupancy_ids, ["b"]);
  assert.equal(passageLabel(passages[0]), "Worship resumed, 2004");
  // stable for the same segments, in any order
  assert.deepEqual(listIdentityPassages([...segments].reverse(), [], undefined), passages);
  assert.deepEqual(listIdentityPassagesFn(segments, [], undefined), passages);
});

test("a stated closure and reopening in adjacent years is a resumption; contiguous records are not", () => {
  const stated = [
    seg({ start: "1900", end: "2001", endBasis: "closure_stated" }),
    seg({ start: "2002", startBasis: "reopening_stated" }),
  ];
  assert.equal(listIdentityPassages(stated, [], undefined).length, 1);
  const contiguous = [seg({ start: "1900", end: "2001" }), seg({ start: "2002" })];
  assert.deepEqual(listIdentityPassages(contiguous, [], undefined), []);
});

test("two attestations of one community with years between are a resumption the reviewer answers", () => {
  const segments = [
    seg({ link: LINK_P, start: "1888", end: "1888", startBasis: "founding_stated" }),
    seg({ link: LINK_P, start: "2016", end: "2016" }),
  ];
  const passages = listIdentityPassages(segments, [], undefined);
  assert.equal(passages.length, 1);
  assert.equal(passages[0].passage_key, `resumption|2016|${LINK_P}`);
});

test("latimer: the reopening after the earthquake is one resumption, and the cathedral's arrival is not a second", () => {
  const segments = [
    seg({ link: LINK_P, start: "1865", startBasis: "founding_stated", end: "2011-02", endBasis: "closure_stated" }),
    seg({ link: LINK_P, start: "2013-08", startBasis: "reopening_stated", end: "2018", endBasis: "departure_stated" }),
    seg({ link: LINK_S, start: "2013-08", startBasis: "arrival_stated" }),
  ];
  const passages = listIdentityPassages(segments, [], undefined);
  assert.equal(passages.length, 1);
  assert.equal(passages[0].kind, "resumption");
  assert.equal(passageLabel(passages[0]), "Worship resumed, 2013-08");
  // a moved_from link given with the decision adds a move
  const withMove = listIdentityPassages(segments, [], undefined, [{ link_type: "moved_from", other_place_ref: " n42 ", start: { mode: "known", date: "2013-08" } }]);
  assert.equal(withMove.length, 2);
  assert.ok(withMove.some((passage) => passage.passage_key === movedFromPassageKey("n42") && passage.kind === "move"));
});

test("a period ending in a move to a different property is a move passage", () => {
  const segments = [seg({ start: "1900", end: ["1960", "1964"], endMode: "between", endReason: "relocated" })];
  const passages = listIdentityPassages(segments, [], undefined);
  assert.equal(passages.length, 1);
  assert.equal(passages[0].kind, "move");
  assert.deepEqual(passages[0].passage_date, { mode: "between", not_earlier_than: "1960", not_later_than: "1964" });
  assert.equal(passageLabel(passages[0]), "Moved, 1960–1964");
});

test("one community ending and another beginning across one date is a change of community", () => {
  const segments = [
    seg({ link: LINK_P, start: "1900", end: "1950", endBasis: "departure_stated" }),
    seg({ link: LINK_S, start: "1950", startBasis: "arrival_stated" }),
  ];
  const passages = listIdentityPassages(segments, [], undefined);
  assert.equal(passages.length, 1);
  assert.equal(passages[0].kind, "community_change");
  assert.deepEqual(passages[0].link_ids, [LINK_P, LINK_S]);
  // the next year also counts as across one date; a gap is a resumption instead
  const nextYear = [seg({ link: LINK_P, start: "1900", end: "1950" }), seg({ link: LINK_S, start: "1951" })];
  assert.equal(listIdentityPassages(nextYear, [], undefined)[0].kind, "community_change");
  const gap = [seg({ link: LINK_P, start: "1900", end: "1950" }), seg({ link: LINK_S, start: "1960" })];
  assert.deepEqual(listIdentityPassages(gap, [], undefined).map((p) => p.kind), ["resumption"]);
});

test("a denomination change in the function chain is a change of community", () => {
  const segments = [seg({ start: "1900", startBasis: "founding_stated" })];
  const chain = { contract_version: "function_chain_v1", start: { label: "Methodist", date: { mode: "known", date: "1900" } }, changes: [{ change: "denomination_changed", date: { mode: "known", date: "1950" }, label: "Uniting" }] };
  const passages = listIdentityPassages(segments, [], chain);
  assert.equal(passages.length, 1);
  assert.equal(passages[0].kind, "community_change");
  assert.ok(worshipContinuesAcross(segments, passages[0].passage_date));
});

test("periods whose source shows no worship do not end or begin worship", () => {
  const segments = [
    seg({ link: LINK_P, start: "1900", end: "1990", endBasis: "closure_stated" }),
    seg({ link: LINK_S, start: "1990", occurrence: "did_not_take_place" }),
  ];
  assert.deepEqual(listIdentityPassages(segments, [], undefined), []);
});

test("acceptance needs a finding for every passage, and refuses one for a passage the record no longer shows", () => {
  const segments = [seg({ start: "1900", end: "1950", endBasis: "closure_stated" }), seg({ start: "1960", startBasis: "reopening_stated" })];
  const passages = listIdentityPassages(segments, [], undefined);
  assert.throws(() => check(passages, []), /Record an identity finding for each passage before accepting: "Worship resumed, 1960"/);
  assert.doesNotThrow(() => check(passages, [finding(passages[0])]));
  assert.throws(() => check(passages, [finding({ passage_key: "resumption|1961|v1", passage_date: { mode: "known", date: "1961" } })]), /no longer shows/);
  // a decision that does not accept may leave passages unanswered
  assert.doesNotThrow(() => check(passages, [], { accepting: false }));
});

test("each relation carries what it needs", () => {
  const passage = { passage_key: "move|v1|1960", kind: "move", passage_date: { mode: "known", date: "1960" }, link_ids: [], occupancy_ids: [] };
  assert.throws(() => check([passage], [finding(passage, { rejected_reading: "short" })]), /reading you set aside/);
  assert.throws(() => check([passage], [finding(passage, { relation: "succeeds" })]), /how the place passed/);
  assert.doesNotThrow(() => check([passage], [finding(passage, { relation: "succeeds", manner_of_passage: "sale" })]));
  assert.throws(() => check([passage], [finding(passage, { relation: "neither" })]), /neither continues nor succeeds/);
  assert.throws(() => check([passage], [finding(passage, { neither_reason: "new_foundation_on_ground" })]), /only when the finding is neither/);
  assert.throws(() => check([passage], [finding(passage, { relation: "uncertain" })]), /evidence would settle/);
  // an uncertain finding links the earlier place as a possible continuation
  const uncertain = finding(passage, { relation: "uncertain", evidence_to_settle: "A deed of transfer for the hall." });
  assert.throws(() => check([passage], [uncertain]), /possible continuation/);
  assert.doesNotThrow(() => check([passage], [uncertain], { identityDecision: "uncertain", placeLinks: [{ link_type: "possible_continuation", other_place_ref: "n1" }] }));
  assert.throws(() => check([passage], [finding(passage, { move_distance_m: -1 })]), /distance moved/);
  assert.throws(() => check([passage], [finding(passage, { passage_date: { mode: "known", date: "19x0" } })]), /YYYY/);
  // a finding keeps the date check from before deep-time stage 1 until a
  // later step gives a reviewer's dates a floor and confirmations
  assert.throws(() => check([passage], [finding(passage, { passage_date: { mode: "known", date: "0920" } })]), /YYYY/);
  assert.throws(() => check([passage], [finding(passage, { passage_date: { mode: "known", date: "0000" } })]), /YYYY/);
  assert.throws(() => check([passage], [finding(passage, { passage_date: { mode: "known", date: "920" } })]), /YYYY/);
});

test("competing accounts are several findings on one passage, each competing and from its own source", () => {
  const passage = { passage_key: "community_change|a|b", kind: "community_change", passage_date: { mode: "known", date: "1949-12" }, link_ids: [], occupancy_ids: [] };
  const sale = finding(passage, { relation: "succeeds", manner_of_passage: "sale", account_source: "Deed register", competing: true });
  const seizure = finding(passage, { relation: "succeeds", manner_of_passage: "seizure", account_source: "Community account", competing: true });
  assert.doesNotThrow(() => check([passage], [sale, seizure]));
  assert.throws(() => check([passage], [sale, { ...seizure, competing: false }]), /mark each as a competing account/);
  assert.throws(() => check([passage], [sale]), /needs the other account/);
  assert.throws(() => check([passage], [sale, { ...seizure, account_source: " deed register " }]), /its own source/);
  // hashed order: by passage key, then source
  assert.deepEqual(sortedFindings([sale, seizure]).map((f) => f.account_source), ["Community account", "Deed register"]);
});

test("resumed worship found neither or uncertain is refused at acceptance with the remedy", () => {
  const segments = [seg({ start: "1900", end: "1950", endBasis: "closure_stated" }), seg({ start: "1980", startBasis: "reopening_stated" })];
  const passages = listIdentityPassages(segments, [], undefined);
  const neither = finding(passages[0], { relation: "neither", neither_reason: "inactive_site_taken_without_consent" });
  assert.throws(() => check(passages, [neither]), (error) => error.message === RESUMPTION_REFUSAL);
  const uncertain = finding(passages[0], { relation: "uncertain", evidence_to_settle: "Parish registers for 1950 to 1980." });
  const links = [{ link_type: "possible_continuation", other_place_ref: "n1" }];
  assert.throws(() => check(passages, [uncertain], { identityDecision: "uncertain", placeLinks: links }), (error) => error.message === RESUMPTION_REFUSAL);
  // a rejection or a request for changes records the same finding
  assert.doesNotThrow(() => check(passages, [neither], { accepting: false }));
  // a succession is accepted
  assert.doesNotThrow(() => check(passages, [finding(passages[0], { relation: "succeeds", manner_of_passage: "sale" })]));
});

test("a new-place basis is refused while worship continues across a passage", () => {
  const change = [seg({ link: LINK_P, start: "1900", end: "1950" }), seg({ link: LINK_S, start: "1950" })];
  const changePassages = listIdentityPassages(change, [], undefined);
  for (const basis of ["new_candidate", "end_and_new_foundation"]) {
    assert.throws(() => check(changePassages, [finding(changePassages[0])], { identityDecision: basis, segments: change }), (error) => error.message === CONTINUING_WORSHIP_REFUSAL);
  }
  const chain = { contract_version: "function_chain_v1", start: { label: "Methodist", date: { mode: "known", date: "1900" } }, changes: [{ change: "denomination_changed", date: { mode: "known", date: "1950" }, label: "Uniting" }] };
  const open = [seg({ start: "1900" })];
  const chainPassages = listIdentityPassages(open, [], chain);
  assert.throws(() => check(chainPassages, [finding(chainPassages[0])], { identityDecision: "end_and_new_foundation", segments: open, accepting: false }), (error) => error.message === CONTINUING_WORSHIP_REFUSAL);
  // after a real gap, a new foundation is not refused by this rule
  const gap = [seg({ start: "1900", end: "1950", endBasis: "closure_stated" }), seg({ start: "1980" })];
  const gapPassages = listIdentityPassages(gap, [], undefined);
  assert.doesNotThrow(() => check(gapPassages, [], { identityDecision: "end_and_new_foundation", segments: gap, accepting: false }));
  // new place, no predecessor, is a valid answer where there is no passage
  assert.doesNotThrow(() => check([], [], { identityDecision: "new_candidate" }));
});

test("a community that returns after another community's period is a change of community each time", () => {
  const T = "link:tttttttttttttttt";
  const segments = [
    seg({ link: LINK_P, start: "1900", end: "1950", endBasis: "departure_stated" }),
    seg({ link: T, start: "1950", startBasis: "arrival_stated", end: "1980", endBasis: "departure_stated" }),
    seg({ link: LINK_P, start: "1980", startBasis: "arrival_stated" }),
  ];
  const passages = listIdentityPassages(segments, [], undefined);
  assert.deepEqual(passages.map((p) => passageLabel(p)), ["Community changed, 1950", "Community changed, 1980"]);
  assert.equal(new Set(passages.map((p) => p.passage_key)).size, 2);
});

test("hagia sophia (dates shifted after 1600): every change of community, including a return, is a passage", () => {
  const O = "link:oooooooooooooooo", LA = "link:llllllllllllllll", M = "link:mmmmmmmmmmmmmmmm";
  const segments = [
    seg({ link: O, start: "1650", startBasis: "founding_stated", end: "1700", endBasis: "departure_stated" }),
    seg({ link: LA, start: "1700", startBasis: "arrival_stated", end: "1750", endBasis: "departure_stated" }),
    seg({ link: O, start: "1750", startBasis: "arrival_stated", end: "1800-05", endBasis: "departure_stated" }),
    seg({ link: M, start: "1800-05", startBasis: "arrival_stated", end: "1900", endBasis: "departure_stated" }),
  ];
  assert.deepEqual(listIdentityPassages(segments, [], undefined).map((p) => passageLabel(p)), ["Community changed, 1700", "Community changed, 1750", "Community changed, 1800-05"]);
});

test("a gap of months inside one year is no resumption: every year stays in use", () => {
  const within = [seg({ link: LINK_P, start: "1900", end: "1950-06" }), seg({ link: LINK_P, start: "1950-09" })];
  assert.deepEqual(listIdentityPassages(within, [], undefined), []);
  const adjacent = [seg({ link: LINK_P, start: "1900", end: "1950" }), seg({ link: LINK_P, start: "1951" })];
  assert.deepEqual(listIdentityPassages(adjacent, [], undefined), []);
  const wholeYear = [seg({ link: LINK_P, start: "1900", end: "1950" }), seg({ link: LINK_P, start: "1952" })];
  assert.deepEqual(listIdentityPassages(wholeYear, [], undefined).map((p) => p.kind), ["resumption"]);
});
