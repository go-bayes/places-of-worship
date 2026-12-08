// the open-case import (tools/open-cases/import.mjs) on synthetic data only:
// only the preview backend may be named, in an argument or the environment;
// --apply needs every deployment indicator to name the preview and sends
// only there (tested with a stand-in fetch); a file inside the repository
// that is not the fixture is refused; a case's shape, rating, placement and
// reasons are checked before anything is planned; with the open-case screen
// present, each withheld category in the fixture is held, a marae and a whare
// karakia pass, the planned calls carry the contract's keys only (never the
// private block or the rating), the output is counts only and no network
// call is made
import assert from "node:assert/strict";
import test from "node:test";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { FIXTURE_DIR, REPO, SENT_KEYS, applyCalls, checkDeployment, checkImport, checkPath, loadScreen, main, planImport } from "./import.mjs";

const FIXTURE = join(FIXTURE_DIR, "leads.json");
const fixture = () => JSON.parse(readFileSync(FIXTURE, "utf8"));
const tmp = mkdtempSync(join(tmpdir(), "open-case-import-"));
const screen = await loadScreen();
const needsScreen = screen ? {} : { skip: "the open-case screen is not in this tree yet" };
const SCRIPT = join(REPO, "tools", "open-cases", "import.mjs");
const CLEAN_ENV = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^CONVEX_(DEPLOYMENT|DEPLOY_KEY|URL)$/.test(k)));

// a stand-in with the contract's vocabularies, for the shape checks
const stub = { LOCATION_PRECISIONS: ["exact", "street", "area", "reviewer_placed"], REASON_CODES: ["not_yet_checked", "location_coarse", "location_street", "evidence_thin", "name_unconfirmed"] };

function writeTmp(name, value) {
  const path = join(tmp, name);
  writeFileSync(path, JSON.stringify(value));
  return path;
}

test("only the preview backend may be named", () => {
  assert.equal(checkDeployment([], {}), null);
  assert.equal(checkDeployment(["--deployment", "bold-fly-61"], {}), "bold-fly-61");
  assert.equal(checkDeployment(["--deployment=https://bold-fly-61.convex.cloud"], {}), "bold-fly-61");
  for (const other of ["some-other-123", "bold-fly-610", "https://bold-fly-61.example.org", ""]) {
    assert.throws(() => checkDeployment(["--deployment", other], {}), /only deployment/);
  }
  assert.throws(() => checkDeployment(["--prod"], {}), /only the preview/);
});

test("a deployment in the environment other than the preview stops the run", () => {
  assert.throws(() => checkDeployment([], { CONVEX_URL: "https://some-other-123.convex.cloud" }), /CONVEX_URL/);
  assert.throws(() => checkDeployment([], { CONVEX_DEPLOYMENT: "prod:some-other-123" }), /CONVEX_DEPLOYMENT/);
  assert.throws(() => checkDeployment([], { CONVEX_DEPLOY_KEY: "prod:some-other-123|bold-fly-61" }), /CONVEX_DEPLOY_KEY/);
  assert.throws(() => checkDeployment([], { CONVEX_URL: "https://some-other-123.convex.cloud/?bold-fly-61" }), /CONVEX_URL/);
  assert.equal(checkDeployment([], { CONVEX_URL: "https://bold-fly-61.convex.cloud", CONVEX_DEPLOYMENT: "dev:bold-fly-61" }), "bold-fly-61");
  // every flag is read, not only the first
  assert.throws(() => checkDeployment(["--deployment", "bold-fly-61", "--deployment", "some-other-123"], {}), /only deployment/);
  assert.throws(() => checkDeployment(["--deployment", "bold-fly-61", "--url", "https://some-other-123.convex.cloud"], {}), /--url/);
});

const PREVIEW_ENV = { CONVEX_URL: "https://bold-fly-61.convex.cloud", CONVEX_DEPLOYMENT: "dev:bold-fly-61", OPEN_CASE_SERVICE_TOKEN: "synthetic-token" };
test("--apply: refused unless every deployment indicator is present and names the preview", async () => {
  const noSend = () => { throw new Error("sent"); };
  await assert.rejects(main(["--apply", "--file", FIXTURE], PREVIEW_ENV, () => {}, { fetchImpl: noSend }), /--apply needs --deployment/);
  await assert.rejects(main(["--apply", "--file", FIXTURE, "--deployment", "bold-fly-61"], { ...PREVIEW_ENV, CONVEX_URL: "" }, () => {}, { fetchImpl: noSend }), /--apply needs/);
  await assert.rejects(main(["--apply", "--file", FIXTURE, "--deployment", "bold-fly-61"], { ...PREVIEW_ENV, CONVEX_DEPLOYMENT: "" }, () => {}, { fetchImpl: noSend }), /--apply needs/);
  await assert.rejects(main(["--apply", "--file", FIXTURE, "--deployment", "bold-fly-61"], { ...PREVIEW_ENV, CONVEX_DEPLOYMENT: "dev:some-other-123" }, () => {}, { fetchImpl: noSend }), /CONVEX_DEPLOYMENT/);
  await assert.rejects(main(["--apply", "--file", FIXTURE, "--deployment", "bold-fly-61"], { ...PREVIEW_ENV, OPEN_CASE_SERVICE_TOKEN: "" }, () => {}, { fetchImpl: noSend }), /OPEN_CASE_SERVICE_TOKEN/);
  await assert.rejects(applyCalls([{ path: "openCases:importLeads", args: {} }], { url: "https://some-other-123.convex.cloud", token: "t", fetchImpl: noSend }), /preview backend only/);
});

test("--apply sends the planned calls to the preview only, as the service account, and reports counts", needsScreen, async () => {
  const sent = [];
  const fetchImpl = async (url, init) => {
    sent.push({ url, auth: init.headers.authorization, body: JSON.parse(init.body) });
    return { status: 200, json: async () => ({ status: "success", value: { results: init.body ? JSON.parse(init.body).args.cases.map((c) => ({ source_ref: c.source_ref, outcome: "public", repeated: false })) : [] } }) };
  };
  const lines = [];
  const out = await main(["--apply", "--file", FIXTURE, "--deployment", "bold-fly-61"], PREVIEW_ENV, (l) => lines.push(l), { fetchImpl });
  assert.equal(sent.length, out.calls.length);
  for (const s of sent) {
    assert.equal(s.url, "https://bold-fly-61.convex.cloud/api/mutation");
    assert.equal(s.auth, "Bearer synthetic-token");
    assert.equal(s.body.path, "openCases:importLeads");
  }
  assert.equal(out.sent.public, out.summary.public);
  assert.ok(!lines.join("\n").includes("synthetic-token"), "the token is printed");
});


test("a file inside the repository that is not the fixture is refused", () => {
  assert.throws(() => checkPath(join(REPO, "package.json")), /inside this repository/);
  assert.throws(() => checkPath(undefined), /--file/);
  assert.throws(() => checkPath(join(tmp, "missing.json")), /does not exist/);
  assert.deepEqual(checkPath(FIXTURE).synthetic, true);
  assert.deepEqual(checkPath(writeTmp("outside.json", fixture())).synthetic, false);
});

test("the shape checks refuse a malformed case, naming no value", () => {
  const ok = fixture();
  assert.deepEqual(checkImport(ok, stub, { synthetic: true }), []);
  const bad = fixture();
  bad.cases[0].rating = "unclear";
  bad.cases[1].placement.method = "geocoder";
  bad.cases[2].reasons = ["status_unknown"];
  bad.cases[3].extra_text = "free text";
  bad.cases[4].source_ref = bad.cases[5].source_ref;
  bad.cases[6].radius_m = 0;
  bad.cases[7].credit = { kind: "contributor", label: "someone" };
  delete bad.cases[8].location;
  bad.cases[9].source_withholds = "no";
  bad.cases[10].credit = { kind: "source", key: "https://social.example/u/synthetic-person" };
  bad.cases[11].status = "possible";
  const problems = checkImport(bad, stub, { synthetic: true });
  for (const want of [/case 1: rated neither yes nor probably/, /case 2: a street case placed/, /case 3: a reason the contract does not list/, /case 4: an unknown key/, /case 6: a source reference named twice/, /case 7: an area or street case without a radius/, /case 8: a lead's credit/, /case 9: lacks location/, /case 10: a withholding flag/, /case 11: a lead's credit/, /case 12: a status that is not/]) {
    assert.ok(problems.some((p) => want.test(p)), String(want));
  }
  assert.ok(!problems.join("\n").includes("Synthetic"), "a problem names a value");
  // a label beside the key, free text or an address: refused
  for (const credit of [{ kind: "source", key: "synthetic", label: "Synthetic Person" }, { kind: "source", label: "https://social.example/u/synthetic-person" }, { kind: "source", key: "Synthetic Person" }]) {
    const one = fixture();
    one.cases[0].credit = credit;
    assert.ok(checkImport(one, stub, { synthetic: true }).some((p) => /case 1: a lead's credit/.test(p)), JSON.stringify(credit));
  }
  const real = fixture();
  real.cases[0].source_ref = "web:abc";
  assert.ok(checkImport(real, stub, { synthetic: true }).some((p) => /not synthetic/.test(p)));
  assert.deepEqual(checkImport({ schema: "other" }, stub), ["not a open-case-import/1 file"]);
});

test("a historic case is area precision only, and an uncertain case carries evidence_thin", () => {
  const f = fixture();
  const h = f.cases.findIndex((c) => c.status === "historic");
  f.cases[h].location_precision = "street";
  const u = f.cases.findIndex((c) => c.status === "uncertain");
  f.cases[u].reasons = ["not_yet_checked", "location_coarse"];
  const problems = checkImport(f, stub, { synthetic: true });
  assert.ok(problems.some((p) => p === "case " + (h + 1) + ": a historic case at any precision but area"));
  assert.ok(problems.some((p) => p === "case " + (u + 1) + ": an uncertain case without evidence_thin"));
});

test("an area case placed by anything but its area's point is refused; a held street centroid passes", () => {
  const f = fixture();
  f.cases[0].placement.method = "street_centroid";
  f.cases[1].placement = { method: "street_centroid", by: "import", at: "2026-12-08", source: "synthetic street layer" };
  const problems = checkImport(f, stub, { synthetic: true });
  assert.ok(problems.some((p) => /case 1: an area case placed/.test(p)));
  assert.ok(!problems.some((p) => /case 2:/.test(p)));
});

test("with the screen, each withheld category is held and a marae and a whare karakia pass", needsScreen, async () => {
  const { calls, summary } = await planImport(FIXTURE, { screen });
  const sent = calls.flatMap((c) => c.args.cases);
  const refs = sent.map((c) => c.source_ref).sort();
  // a venue nobody classified is sent under the default policy (area_only): the backend publishes it at area precision only
  assert.deepEqual(refs, ["fx-area-01", "fx-historic-01", "fx-marae-01", "fx-street-01", "fx-venue-unknown-01", "fx-wharekarakia-01"]);
  assert.equal(summary.public, 6);
  assert.deepEqual(summary.status, { historic: 1, uncertain: 4, unverified: 1 });
  assert.equal(summary.held, 6);
  // each withheld sentinel is held for its own reason alone
  const expected = { "fx-home-01": ["private_home"], "fx-withheld-01": ["source_withholds"], "fx-sensitive-01": ["sensitivity_private"], "fx-concealed-01": ["worship_concealed"], "fx-jurisdiction-01": ["jurisdiction_not_cleared"], "fx-unclassifiable-01": ["unclassifiable"] };
  for (const c of fixture().cases) {
    const got = screen.screenOpenCase(c);
    assert.deepEqual(got.codes, expected[c.source_ref] ?? [], c.source_ref);
  }
  // under the hold policy (a deployment's choice) the unknown venue is held for that reason alone
  const unknown = fixture().cases.find((c) => c.source_ref === "fx-venue-unknown-01");
  assert.deepEqual(screen.screenOpenCase(unknown, { unknown_venue: "hold" }).codes, ["venue_unknown"]);
  assert.equal(screen.screenOpenCase(unknown).area_only, true);
  assert.deepEqual(summary.held_by_code, Object.fromEntries(Object.values(expected).map(([code]) => [code, 1]).sort()));
  for (const c of sent) assert.deepEqual(Object.keys(c).sort(), [...SENT_KEYS].sort());
  for (const call of calls) assert.equal(call.path, "openCases:importLeads");
});

test("the run prints counts only and makes no network call", needsScreen, async () => {
  const lines = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = () => { throw new Error("the import made a network call"); };
  try {
    await main(["--dry-run", "--file", FIXTURE], {}, (l) => lines.push(l));
  } finally {
    globalThis.fetch = realFetch;
  }
  const out = lines.join("\n");
  assert.match(out, /dry run: 1 call\(s\)/);
  assert.match(out, /none was sent/);
  for (const c of fixture().cases) {
    assert.ok(!out.includes(c.name) && !out.includes(c.source_ref), "the output names a case");
  }
  assert.ok(!/-41\.5|173\.25/.test(out), "the output carries a point");
});

test("the command line refuses another deployment in the environment before reading the file", () => {
  const run = spawnSync(process.execPath, [SCRIPT, "--dry-run", "--file", FIXTURE], { env: { ...CLEAN_ENV, CONVEX_URL: "https://some-other-123.convex.cloud" }, encoding: "utf8" });
  assert.equal(run.status, 1);
  assert.match(run.stderr, /CONVEX_URL names a deployment other than the preview backend/);
  assert.equal(run.stdout, "");
});

test("street_source is the street dataset's identifier, a string; an object or an unknown placement key is refused; the rating is sent", () => {
  const f = fixture();
  const s = f.cases.findIndex((c) => c.location_precision === "street");
  f.cases[s].placement = { method: "street_centroid", by: "import", at: "2026-12-08", source: "synthetic street layer", street_source: { dataset: "synthetic-streets", id: "1" } };
  f.cases[0].placement = { ...f.cases[0].placement, extra: "x" };
  const problems = checkImport(f, stub, { synthetic: true });
  assert.ok(problems.some((p) => p === "case " + (s + 1) + ": a street_source that is not a dataset identifier (a string)"));
  assert.ok(problems.some((p) => p === "case 1: an unknown placement key"));
  const ok = fixture();
  ok.cases[s].placement = { method: "street_centroid", by: "import", at: "2026-12-08", source: "synthetic street layer", street_source: "synthetic-streets-2026" };
  assert.deepEqual(checkImport(ok, stub, { synthetic: true }), []);
  assert.ok(SENT_KEYS.includes("rating"));
});
