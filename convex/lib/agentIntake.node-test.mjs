import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import { assertNoDuplicateJsonKeys, hasPersonalDetails, hostAllowed, ruleNormalForm, recurrenceSkeleton, honorificNameMatches, explicitTitleHits, parsedNames, maskDeclaredSpans, quoteContainsName, validateAgentReviewBundle } from "./agentIntake.ts";
import { sha256 } from "./sha256.ts";
const fixturePath = new URL("../../scripts/agent_research/fixtures/internal-review-bundle.json", import.meta.url);
const fixture = JSON.parse(fs.readFileSync(fixturePath, "utf8"));
const bundle = () => structuredClone(fixture);

test("cited-name normal form and clergy honorific", () => {
  assert.equal(ruleNormalForm(" REV’D\u00a0PAT\t EXAMPLE "), "rev'd pat example");
  assert.equal(ruleNormalForm("ÄABC"), "Äabc");
  for (const [honorific, clergy] of [["Rev.", false], ["Fr.", true], ["Dr", false]])
    assert.equal(honorificNameMatches(`${honorific} Pat Example`)[0].clergy, clergy);
  for (const value of ["Rev'd Pat Example.", "(Rev'd Pat Example)"])
    assert.equal(honorificNameMatches(value)[0].clergy, true);
  for (const value of ["Rev'd\u0085Pat Example", "Rev'd\ufeffPat Example", "Rev'd  Pat Example", "Rev'd Pat Example\u0085", "Rev'd Pat Example/"])
    assert.equal(honorificNameMatches(value).some(hit => hit.clergy), false);
  assert.deepEqual(honorificNameMatches("😀 Rev'd Pat Example.")[0], { start: 2, end: 19, text: "Rev'd Pat Example", clergy: true });
});

test("explicit cited-name parser, detector, mask and quote", () => {
  assert.deepEqual(parsedNames("Rev'd Pat Example Dr Jo Sample").map(n => [n.start, n.end]), []);
  assert.deepEqual(parsedNames("Rev'd Pat Example Bishop Jo Sample").map(n => [n.start, n.end]), [[18, 34]]);
  assert.deepEqual(parsedNames("Rev'd Pat Example, Bishop Jo Sample").map(n => [n.start, n.end]), [[0, 17], [19, 35]]);
  assert.deepEqual(parsedNames("éRev'd Pat Example"), []);
  assert.deepEqual(parsedNames("Rev'd\u0085Pat Example"), []);
  assert.deepEqual(parsedNames("Rev'd Pat Jo Lee Example"), []);
  assert.deepEqual(explicitTitleHits("éRev'd Pat Example").map(n => n.text), ["Rev'd Pat"]);
  assert.deepEqual(explicitTitleHits("Rev'd\u0085Pat Example").map(n => n.text), ["Rev'd\u0085Pat"]);
  assert.deepEqual(explicitTitleHits("xRev'd Pat"), []);
  const admission = { admitted: new Set(["rev'd pat example"]), spans: new Map([["claims[0].value", [[0, 17]]]]) };
  assert.equal(maskDeclaredSpans("Rev'd Pat Example Dr Jo Sample", "dossier.claims[0].value", admission), " ".repeat(17) + " Dr Jo Sample");
  assert.equal(maskDeclaredSpans("Rev'd Pat Example", "dossier.claims[1].value", admission), "Rev'd Pat Example");
  assert.deepEqual(parsedNames("Rev'd Jo"), []);
  assert.equal(recurrenceSkeleton("Ｐａｔ\u3000Ｅｘａｍｐｌｅ"), "patexample");
  assert.equal(recurrenceSkeleton("ＲＥＶ’Ｄ\tＰＡＴ"), "revdpat");
  assert.equal(recurrenceSkeleton("Pat Smith" + String.fromCodePoint(0x2011) + "Jones"), "patsmithjones");
  assert.equal(recurrenceSkeleton("P" + String.fromCodePoint(0xe1) + "t " + String.fromCodePoint(0xc9) + "xample"), "patexample");
  // unicode case folding to ascii from the policy table, as lib.py case_fold
  assert.equal(recurrenceSkeleton("PASTOR GRO" + String.fromCodePoint(0x1e9e)), "pastorgross");
  assert.equal(recurrenceSkeleton("Gro" + String.fromCodePoint(0xdf)), "gross");
  assert.equal(recurrenceSkeleton("AL" + String.fromCodePoint(0x130)), "ali");
  // a whole name or nothing: no prefix before a tab, line break, repeated space, initial or joined word
  const cp = (code) => String.fromCodePoint(code);
  for (const text of ["Pastor Pat Example\tSmith", "Pastor Pat Example\nSmith", "Pastor Pat Example  Smith", "Pastor Pat Example J. Smith", "Pastor Pat Example.Smith", "Pastor Pat Example" + cp(0x85) + "Smith", "Pastor Pat Example\t", "Pastor Pat Example is here", "Pastor Pat Example Dr Jo", "Pastor Pat Example ", "Pastor Pat Bishop", "Pastor Pat de Silva", "Pastor Pat van Dijk", "Pastor Pat " + cp(0xc9) + "vrard", "Pastor Pat " + cp(0x100) + "poro", "Pastor Pat Smith" + cp(0x2011) + "Jones", "Pastor Pat Example,Smith", "Pastor Pat Example. Then", "Pastor Pat Jones, Jr.", "Pastor Pat St. Example", "Pastor Pat Example, " + cp(0xc9) + "vrard"]) {
    assert.deepEqual(parsedNames(text).filter(n => n.start === 0), [], JSON.stringify(text));
  }
  for (const text of ["Pastor Pat Example", "Pastor Pat Example, the vicar", "Pastor Pat Example, Bishop Jo Sample", "Pastor Pat Example, 1891", "Pastor Pat Example).", "Pastor Pat Example;\nnext"]) {
    assert.equal(parsedNames(text)[0]?.end, 18, JSON.stringify(text));
  }
  assert.equal(quoteContainsName("Pastor Pat Example", "pastor pat"), false);
  assert.equal(quoteContainsName("REV'D PAT EXAMPLE", "rev'd pat example"), false);
  assert.equal(maskDeclaredSpans("Rev'd Pat Example Rev'd Pat Example", "dossier.claims[0].value", admission), " ".repeat(17) + " Rev'd Pat Example");
  assert.equal(maskDeclaredSpans("Rev'd Pat Example", "dossier.claims[0].quoted_support", admission), "Rev'd Pat Example");
  assert.equal(quoteContainsName("(Rev'd Pat Example)", "rev'd pat example"), true);
  assert.equal(quoteContainsName("Rev'd Pat Examples", "rev'd pat example"), false);
});

// records without cited-name rule items validate exactly as on main: the explicit title search
// and the raw-bytes float check apply only to records that carry rule items (D22: additive only)
test("records without rule items keep main's intake behaviour", () => {
  const nel = bundle();
  nel.dossier.claims[0].value = "opened 1891 under Rev'd\u0085Pat Example";
  assert.doesNotThrow(() => validateAgentReviewBundle(nel, JSON.stringify(nel)));
  const plain = bundle();
  const raw = JSON.stringify(plain).replace('"item_count":0', '"item_count":0.0');
  assert.notEqual(raw, JSON.stringify(plain));
  assert.doesNotThrow(() => validateAgentReviewBundle(JSON.parse(raw), raw));
  const accented = bundle();
  accented.dossier.status_assessment.basis = "Built by éRev'd Pat Example.";
  assert.throws(() => validateAgentReviewBundle(accented, JSON.stringify(accented)), /personal details/);
  assert.equal(hasPersonalDetails("Rev'd\u0085Pat Example"), false);
});

test("float-written cited-name span is refused from raw JSON", () => {
  const b = bundle();
  b.dossier.claims[0].value = "opened 1891 under Rev'd Pat Example";
  b.dossier.claims[0].quoted_support = "built in 1891 under Rev'd Pat Example";
  b.dossier.personal_details_quarantine.items = [{ kind: "person_name", context_claim_id: b.dossier.claims[0].claim_id,
    admitted_by_rule: "public_source_cited.v1", field: "value", start: 18, end: 35 },
    { kind: "person_name", context_claim_id: b.dossier.claims[0].claim_id,
      admitted_by_rule: "public_source_cited.v1", field: "quoted_support", start: 20, end: 37 }];
  b.dossier.personal_details_quarantine.item_count = 2;
  const raw = JSON.stringify(b).replace('"start":18,', '"start":18.0,');
  assert.notEqual(raw, JSON.stringify(b));
  assert.doesNotThrow(() => validateAgentReviewBundle(b, JSON.stringify(b)));
  assert.throws(() => validateAgentReviewBundle(JSON.parse(raw), raw));
});

test("valid bundle validates and hashes", () => {
  const json = JSON.stringify(bundle());
  const result = validateAgentReviewBundle(JSON.parse(json), json);
  assert.match(result.bundleHash, /^[0-9a-f]{64}$/);
});

test("unknown root fields, duplicate coverage, and same backend are rejected", () => {
  const value = bundle(); value.extra = true;
  assert.throws(() => validateAgentReviewBundle(value, JSON.stringify(value)), /unknown field/);
  const duplicate = bundle(); duplicate.review.claim_checks.push({ ...duplicate.review.claim_checks[0] });
  assert.throws(() => validateAgentReviewBundle(duplicate, JSON.stringify(duplicate)), /cover every/);
  const same = bundle(); same.review_run.backend = "codex";
  assert.throws(() => validateAgentReviewBundle(same, JSON.stringify(same)), /backends must differ/);
});

test("personal details, private URLs, and invalid dates are refused", () => {
  const privateUrl = bundle(); privateUrl.review.claim_checks[0].source_url = "https://localhost/private";
  assert.throws(() => validateAgentReviewBundle(privateUrl, JSON.stringify(privateUrl)), /public HTTPS URL|source_url/);
  const personal = bundle(); personal.dossier.personal_details_quarantine.item_count = 1;
  assert.throws(() => validateAgentReviewBundle(personal, JSON.stringify(personal)), /personal_details/);
  const invalidDate = bundle(); invalidDate.dossier.claims[0].date_start = "2026-02-30";
  assert.throws(() => validateAgentReviewBundle(invalidDate, JSON.stringify(invalidDate)), /calendar date/);
});

test("oversized bundles are rejected before semantic processing", () => {
  const value = bundle(); value.review.reasoning = "x".repeat(8000);
  const json = JSON.stringify(value) + " ".repeat(60_000);
  assert.throws(() => validateAgentReviewBundle(value, json), /64 KB/);
});

test("duplicate JSON keys are rejected before JSON.parse can collapse them", () => {
  assert.throws(() => assertNoDuplicateJsonKeys('{"a":1,"a":2}'), /duplicate JSON object key/);
  assert.doesNotThrow(() => assertNoDuplicateJsonKeys('{"a":{"b":1},"c":[{"b":2}]}'));
});

test("claim extras and missing required dossier fields are refused", () => {
  const extra = bundle(); extra.dossier.claims[0].hostile = true;
  assert.throws(() => validateAgentReviewBundle(extra, JSON.stringify(extra)), (error) => /unknown field <key#\d+>/.test(error.message) && !error.message.includes("hostile"));
  const missing = bundle(); delete missing.dossier.claims[0].reader;
  assert.throws(() => validateAgentReviewBundle(missing, JSON.stringify(missing)), /reader/);
});


test("schema and semantic gates cover hostile and incomplete inputs", () => {
  const mutations = [
    b => { b.review.claim_checks[0].outcome = "whatever"; },
    b => { b.review.recommendation = "accept"; },
    b => { b.research_run.model_requested = "sonnet"; },
    b => { b.dossier.claims[0].claim_type = "execute"; },
    b => { b.dossier.claims[0].source.locator = "file:///etc/passwd"; },
    b => { b.dossier.claims[0].date_start = "2000"; b.dossier.claims[0].date_end = "1900"; },
    b => { b.dossier.claims[0].reader.model_id = "other"; },
    b => { b.research_run.ended_at = "2026-02-30T00:00:00Z"; },
    b => { b.dossier.status_assessment.supporting_claim_ids = ["missing"]; },
    b => { b.review.cultural_sensitivity.flagged = true; },
    b => { b.review_run.usage = {constructor: "bad"}; },
  ];
  for (const mutate of mutations) {
    const b = bundle(); mutate(b);
    assert.throws(() => validateAgentReviewBundle(b, JSON.stringify(b)));
  }
  for (const url of ["https://10.0.0.1/", "https://2130706433/", "https://0x7f000001/", "https://[::1]/", "https://user:pass@example.org/", "https://example.local/"]) {
    const b = bundle(); b.dossier.claims[0].source.locator = url; b.review.claim_checks[0].source_url = url;
    assert.throws(() => validateAgentReviewBundle(b, JSON.stringify(b)));
  }
});

test("duplicate-key scanner distinguishes array strings from keys", () => {
  assert.doesNotThrow(() => assertNoDuplicateJsonKeys('{"x":["same","same"],"y":{"x":"same"}}'));
  assert.throws(() => assertNoDuplicateJsonKeys('{"x":1,"\\u0078":2}'));
});

const regressions = JSON.parse(fs.readFileSync(new URL("../../scripts/agent_research/fixtures/intake-regressions.json", import.meta.url), "utf8"));
for (const row of regressions) {
  test(`shared review regression: ${row.name}`, () => {
    const value = bundle();
    for (const [pointer, replacement] of row.changes) {
      const keys = pointer.slice(1).split("/");
      const parent = keys.slice(0, -1).reduce((obj, key) => obj[key], value);
      parent[keys.at(-1)] = replacement;
    }
    const validate = () => validateAgentReviewBundle(value, JSON.stringify(value));
    if (row.valid) assert.doesNotThrow(validate);
    else assert.throws(validate);
  });
}

test("claim hosts must fall inside the pinned allowlist's domains", () => {
  const domains = ["anglicanlife.org.nz", "nzhistory.govt.nz"];
  assert.equal(hostAllowed("https://WWW.AnglicanLife.org.nz./parish", domains), true);
  for (const url of ["https://notanglicanlife.org.nz/", "https://anglicanlife.org.nz.example.org/", "https://www.example-parish.nz/", "not a url"]) {
    assert.equal(hostAllowed(url, domains), false, url);
  }
  const offList = bundle(); offList.dossier.claims[1].source.locator = "https://www.example-parish.nz/pages/about";
  offList.review.claim_checks[1].source_url = offList.dossier.claims[1].source.locator;
  assert.throws(() => validateAgentReviewBundle(offList, JSON.stringify(offList)), /not on allowlist nz-v1/);
  const unreported = bundle(); unreported.dossier.run_manifest.model_id_reported = null;
  assert.throws(() => validateAgentReviewBundle(unreported, JSON.stringify(unreported)), /reported/);
});

test("diagnostics name undeclared keys by position and designated hashes are recomputed", () => {
  const keyed = bundle(); keyed.review_run.usage = { tokens: 1, "office@example.org": 2 };
  assert.throws(() => validateAgentReviewBundle(keyed, JSON.stringify(keyed)), (error) => error.message === "potential personal details in review_run.usage.<key#0> (key) require human handling");
  const extra = bundle(); extra.dossier.claims[0]["hostile office@example.org"] = true;
  assert.throws(() => validateAgentReviewBundle(extra, JSON.stringify(extra)), (error) => /<key#\d+>/.test(error.message) && !error.message.includes("example.org"));
  const forged = bundle(); forged.submission_key = sha256("office@example.org");
  assert.throws(() => validateAgentReviewBundle(forged, JSON.stringify(forged)), /submission_key does not match the dossier id/);
  const idem = bundle(); idem.dossier.run_manifest.idempotency_key = sha256("office@example.org");
  assert.throws(() => validateAgentReviewBundle(idem, JSON.stringify(idem)), /idempotency_key does not match its inputs/);
});
