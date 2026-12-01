// definition 0.1.7 claim kinds: the value codes and their refusals, the
// legal standing in force in a year, and the in-use warning, in
// convex/lib/historicalClaims.ts and its portal mirror
// apps/regions/nz/js/historical-claim-contract.js, which must agree
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

import {
  CLAIM_IN_USE_WARNING,
  assertClaimValueCode,
  assertHistoricalClaim,
  claimsConflictingWithInUse,
  legalStandingForYear,
} from "./historicalClaims.ts";
import { LEGAL_STANDING_CODES, SITE_STATE_CODES, historicalClaimKind, historicalClaimSourceBasis } from "../model.ts";

const here = path.dirname(fileURLToPath(import.meta.url));
const mirror = (() => {
  const source = fs.readFileSync(path.resolve(here, "../../apps/regions/nz/js/historical-claim-contract.js"), "utf8");
  const context = { window: {} };
  vm.createContext(context);
  vm.runInContext(source, context);
  return context.window.PowHistoricalClaim;
})();

const server = (kind, code, authority) => {
  try { assertClaimValueCode(kind, code, authority); return ""; } catch (error) { return error.message; }
};

const CASES = [
  ["legal_standing", "tolerated", undefined],
  ["legal_standing", "not_stated", undefined],
  ["legal_standing", "", undefined],
  ["legal_standing", "banned", undefined],
  ["site_state", "ruined", undefined],
  ["site_state", "gone", undefined],
  ["other_use", "café", undefined],
  ["other_use", "x", undefined],
  ["other_use", "x".repeat(121), undefined],
  ["classification_legal", "Category 1 historic place", undefined],
  ["classification_legal", "Category 1 historic place", "Heritage New Zealand"],
  ["classification_local", "District plan schedule", "District council"],
  ["polity", "Kingdom of Tonga", undefined],
  ["polity", "Kingdom of Tonga", "Crown"],
  ["structure", undefined, undefined],
  ["structure", "standing", undefined],
  ["worship_function", undefined, "Diocese"],
];

test("a bad code is refused, and the portal refuses the same values with the same words", () => {
  for (const [kind, code, authority] of CASES) {
    assert.equal(mirror.claimValueCodeProblem(kind, code, authority), server(kind, code, authority), `${kind} ${code} ${authority}`);
  }
  assert.equal(server("legal_standing", "tolerated"), "");
  assert.match(server("legal_standing", "banned"), /Choose the legal standing/);
  assert.match(server("classification_legal", "Category 1"), /issuing authority|names the authority/);
  assert.deepEqual([...mirror.LEGAL_STANDING_CODES], [...LEGAL_STANDING_CODES]);
  assert.deepEqual([...mirror.SITE_STATE_CODES], [...SITE_STATE_CODES]);
  // every coded kind is a kind the backend stores
  const kinds = historicalClaimKind.members.map((member) => member.value);
  for (const kind of ["legal_standing", "site_state", "other_use", "classification_local", "classification_legal", "polity"]) assert.ok(kinds.includes(kind));
});

const claim = (extra) => ({
  claim_kind: "legal_standing", value_code: "tolerated", claim_timing: "state", claim_text: "Tolerated under the edict",
  earliest_supported_date: "1850", latest_supported_date: "1890", continues_through_observation: false,
  confidence: "moderate", confidence_basis: "A dated edict.", source_basis: "named_public_source", source_title: "Edict register",
  source_reference: "archive ref 12", source_account: "The edict tolerates the chapel.", privacy_flag: "clear", ...extra,
});

test("legal standing reads not_stated by default, and a tolerated claim gives tolerated", () => {
  const claims = [claim({}), claim({ value_code: "established", earliest_supported_date: "1880", latest_supported_date: "", continues_through_observation: true })];
  for (const [year, expected] of [[1840, "not_stated"], [1860, "tolerated"], [1885, "established"], [2020, "established"]]) {
    assert.equal(legalStandingForYear(claims, year), expected, String(year));
    assert.equal(mirror.legalStandingForYear(claims, year), expected, `mirror ${year}`);
  }
  assert.equal(legalStandingForYear([{ ...claims[0], claim_status: "superseded" }], 1860), "not_stated");
});

test("a state open through its evidence reference date ends there: no legal standing for the years after", () => {
  const claims = [claim({ value_code: "established", earliest_supported_date: "1880", latest_supported_date: "", continues_through_observation: true, reference_date: "1895-06-01" })];
  for (const [year, expected] of [[1879, "not_stated"], [1880, "established"], [1895, "established"], [1896, "not_stated"], [2020, "not_stated"]]) {
    assert.equal(legalStandingForYear(claims, year), expected, String(year));
    assert.equal(mirror.legalStandingForYear(claims, year), expected, `mirror ${year}`);
  }
});

test("the in-use warning names claims of ruin, destruction or other use covering a year in use", () => {
  const claims = [
    claim({ claim_kind: "site_state", value_code: "ruined", earliest_supported_date: "1900", latest_supported_date: "1910" }),
    claim({ claim_kind: "site_state", value_code: "restored", earliest_supported_date: "1920", latest_supported_date: "1920" }),
    claim({ claim_kind: "other_use", value_code: "café", earliest_supported_date: "1990", latest_supported_date: "", continues_through_observation: true }),
  ];
  const years = [1901, 1911, 1920, 1991, 2013];
  const found = claimsConflictingWithInUse(claims, years).map(({ claim: c, years: y }) => [c.value_code, y]);
  assert.deepEqual(found, [["ruined", [1901]], ["café", [1991, 2013]]]);
  assert.deepEqual(JSON.parse(JSON.stringify(mirror.claimsConflictingWithInUse(claims, years).map(({ claim: c, years: y }) => [c.value_code, y]))), found);
  assert.equal(mirror.CLAIM_IN_USE_WARNING, CLAIM_IN_USE_WARNING);
});

test("a community's own account is an accepted source basis", () => {
  assert.ok(historicalClaimSourceBasis.members.map((member) => member.value).includes("community_own_account"));
  assert.doesNotThrow(() => assertHistoricalClaim(claim({ claim_kind: "worship_function", value_code: undefined, source_basis: "community_own_account" }), "2024"));
  assert.throws(() => assertHistoricalClaim(claim({ value_code: "banned" }), "2024"), /Choose the legal standing/);
  const payload = mirror.historicalClaimPayload({ claimKind: "classification_legal", valueCode: " Category 1 ", issuingAuthority: " Heritage body ", claimTiming: "state", claimText: "Listed", confidenceBasis: "x", sourceTitle: "x", sourceAccount: "x" });
  assert.equal(payload.value_code, "Category 1");
  assert.equal(payload.issuing_authority, "Heritage body");
  assert.equal(mirror.historicalClaimPayload({ claimKind: "structure", claimTiming: "event", claimText: "Built", confidenceBasis: "x", sourceTitle: "x", sourceAccount: "x" }).value_code, undefined);
});
