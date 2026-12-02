// the contributor form enters the definition 0.1.7 coded claim kinds: the
// kind selector offers them, the value and issuing-authority fields follow
// the kind, and what the form reads validates and reaches the payload
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const values = new Map();
const localStorage = {
  get length() { return values.size; },
  getItem(key) { return values.has(key) ? values.get(key) : null; },
  setItem(key, value) { values.set(key, String(value)); },
  removeItem(key) { values.delete(key); },
  key(index) { return [...values.keys()][index] ?? null; },
};
const elements = new Map();
const element = (id, extra = {}) => {
  const item = { id, value: "", hidden: false, checked: false, textContent: "", innerHTML: "", dataset: {}, ...extra };
  elements.set(id, item);
  return item;
};
const document = { getElementById(id) { return elements.get(id) || null; } };
const window = {
  __POW_TEST_NO_BOOTSTRAP__: true,
  location: { search: "", pathname: "/apps/regions/nz/verification.html" },
  localStorage,
  sessionStorage: localStorage,
  PowRapidEntry: { secureSubmissionId: () => "11111111-1111-4111-8111-111111111111", localIsoDate: () => "2026-12-02" },
};
const context = vm.createContext({
  window, document, localStorage, sessionStorage: localStorage,
  URLSearchParams, Map, Set, Date, Number, String, Boolean, Object, Array, Math, JSON, RegExp, Intl, console, setTimeout, clearTimeout,
});
for (const file of ["status-vocabulary.js", "historical-claim-contract.js", "occupancy-contract.js", "function-chain-contract.js", "task-presentation.js", "verification-map.js"]) {
  vm.runInContext(fs.readFileSync(path.join(__dirname, file), "utf8"), context, { filename: file });
}
const app = Object.create(window.NzVerificationMap.prototype);
const claims = window.PowHistoricalClaim;

// the selector offers every coded kind the contract accepts
const html = app.historicalClaimFormHtml({ taskId: "task_1" });
for (const kind of ["legal_standing", "site_state", "other_use", "classification_local", "classification_legal", "polity"]) {
  assert.ok(html.includes(`value="${kind}"`), `the kind selector offers ${kind}`);
}
assert.ok(html.includes('id="historicalValueCodeSelect"') && html.includes('id="historicalIssuingAuthority"'));

const form = {
  historicalClaimKind: "", historicalClaimTiming: "state", historicalClaimText: "The register lists the church as tolerated from 1890.",
  historicalEarliestDate: "1890", historicalLatestDate: "", historicalConfidence: "moderate", historicalConfidenceBasis: "A register entry.",
  historicalSourceBasis: "named_public_source", historicalSourceTitle: "Register of religious buildings", historicalSourceReference: "https://example.org/register",
  historicalSourceAccount: "The register lists the church as tolerated from 1890.", historicalUncertainty: "", historicalPrivacyFlag: "clear",
};
for (const [id, value] of Object.entries(form)) element(id, { value });
element("historicalContinues", { checked: true });
const row = element("historicalValueCodeRow", { hidden: true });
const select = element("historicalValueCodeSelect");
const text = element("historicalValueCodeText");
const authorityRow = element("historicalIssuingAuthorityRow", { hidden: true });
element("historicalIssuingAuthority");
element("historicalValueCodePrompt");

// legal standing: a code chosen from the list
elements.get("historicalClaimKind").value = "legal_standing";
app.updateHistoricalKindControls();
assert.equal(row.hidden, false);
assert.equal(select.hidden, false);
assert.equal(text.hidden, true);
assert.equal(authorityRow.hidden, true);
assert.ok(select.innerHTML.includes('value="tolerated"'));
select.value = "tolerated";
const standing = app.historicalClaimValues();
assert.equal(standing.valueCode, "tolerated");
assert.equal(claims.validateHistoricalClaim(standing, "2026-12"), "");
const standingPayload = claims.historicalClaimPayload(standing);
assert.equal(standingPayload.claim_kind, "legal_standing");
assert.equal(standingPayload.value_code, "tolerated");
assert.equal(standingPayload.issuing_authority, undefined);

// a legal classification: a typed value and its issuing authority
elements.get("historicalClaimKind").value = "classification_legal";
app.updateHistoricalKindControls();
assert.equal(select.hidden, true);
assert.equal(text.hidden, false);
assert.equal(authorityRow.hidden, false);
text.value = "Category I historic place";
assert.match(claims.validateHistoricalClaim(app.historicalClaimValues(), "2026-12"), /names the authority/);
elements.get("historicalIssuingAuthority").value = "Heritage New Zealand";
const classified = app.historicalClaimValues();
assert.equal(claims.validateHistoricalClaim(classified, "2026-12"), "");
const classifiedPayload = claims.historicalClaimPayload(classified);
assert.equal(classifiedPayload.value_code, "Category I historic place");
assert.equal(classifiedPayload.issuing_authority, "Heritage New Zealand");

// a kind with no coded value hides both fields and sends neither
elements.get("historicalClaimKind").value = "structure";
app.updateHistoricalKindControls();
assert.equal(row.hidden, true);
assert.equal(authorityRow.hidden, true);
const plain = claims.historicalClaimPayload(app.historicalClaimValues());
assert.equal(plain.value_code, undefined);
assert.equal(plain.issuing_authority, undefined);

console.log("historical claim form: ok");
