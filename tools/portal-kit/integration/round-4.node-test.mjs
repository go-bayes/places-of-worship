// round 4, lane b: lane 3 releases no personal detail, the scale of the first
// batch, c6 against the taxonomy and the "cannot be accepted yet" pages,
// against the local backend. each test names the brief item it proves. needs
// the kit's backend (POW_KIT_CLOUD, loopback only).
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { KEYS_PATH } from "../lib/backend.mjs";
import { materialiseBundle, powExportVerify } from "../lib/bundle.mjs";
import { loadOrCreateKeys, mintToken } from "../lib/issuer.mjs";
import { assertLocalBackend } from "../lib/local-switch.mjs";

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith(".") && !/\.[a-z]+$/i.test(specifier)) {
      const candidate = new URL(`${specifier}.ts`, context.parentURL);
      if (existsSync(fileURLToPath(candidate))) return nextResolve(candidate.href, context);
    }
    return nextResolve(specifier, context);
  },
});
const { composePlaceChangeBundle } = await import("../../../convex/lib/placeChangeBundle.ts");

const cloud = process.env.POW_KIT_CLOUD;
const skip = !cloud ? "no local backend (POW_KIT_CLOUD unset)" : false;
const keys = loadOrCreateKeys(KEYS_PATH);
const tokens = Object.fromEntries(["kit-ra", "kit-reviewer", "kit-lead", "kit-service"].map((s) => [s, mintToken(keys, s)]));
const userKeys = {};

async function raw(who, kind, path, args) {
  assertLocalBackend(cloud);
  const res = await fetch(`${cloud}/api/${kind}`, {
    method: "POST",
    headers: { "content-type": "application/json", ...(who ? { authorization: `Bearer ${tokens[who]}` } : {}) },
    body: JSON.stringify({ path, args, format: "json" }),
  });
  // the backend's own message, whatever shape the failure takes: a function's
  // error, an http error with a json body, or a body that is not json
  const text = await res.text();
  let body;
  try { body = JSON.parse(text); } catch { throw new Error(`backend answered ${res.status} with ${text.slice(0, 500) || "an empty body"}`); }
  if (body.status === "success") return body.value;
  const message = String(body.errorMessage ?? body.message ?? "");
  throw new Error(/Uncaught Error: ([^\n]+)/.exec(message)?.[1] || message || `backend answered ${res.status} with ${text.slice(0, 500)}`);
}
async function key(who) {
  userKeys[who] ??= (await raw(who, "query", "placeChanges:session", {})).user_key;
  return userKeys[who];
}
// a mutation names the account that opened it, unless the test says otherwise
async function call(who, kind, path, args) {
  if (kind === "mutation" && !("expectedUserKey" in args)) args = { expectedUserKey: await key(who), ...args };
  return raw(who, kind, path, args);
}
const sid = () => `lb-${randomUUID().replace(/-/g, "")}`;
const osmKey = () => `osm:n${Math.floor(Math.random() * 1e12) + 1}`;
const entry = (facet, value, reason = "Signboard and parish notice read so") => ({ facet, value, reason });
async function propose(who, args) {
  return call(who, "mutation", "placeChanges:propose", { clientSubmissionId: sid(), baseVersion: "v0", basis: "visited the site", ...args });
}
async function accepted(args = {}) {
  const { serial } = await propose("kit-ra", { placeKey: osmKey(), proposal: [entry("tradition", "christian")], ...args });
  await call("kit-reviewer", "mutation", "placeChanges:decide", { serial, outcome: "accepted", note: "" });
  return serial;
}

// a point in New Zealand far from every other test's points: each call a new
// 0.01-degree cell, so nothing lies within 50 m of it
let cellSeq = 0;
const runBase = Math.floor(Math.random() * 200);
function here() {
  cellSeq += 1;
  // inland southland and otago, -45.0 to -46.0 and 168.6 to 169.5, apart from round 3's points
  return { lat: -45.0 - ((runBase * 1000 + cellSeq) % 900) * 0.0011 - Math.random() * 0.0002, lon: 168.6 + (Math.floor((runBase * 1000 + cellSeq) / 900) % 225) * 0.004 + Math.random() * 0.0002 };
}
async function signedOffSource(source) {
  const licence = "CC BY 4.0";
  const attribution = `Synthetic source ${source}`;
  await call("kit-lead", "mutation", "placeChanges:signOffSource", { source, licence, attribution, note: "synthetic source for the kit" });
  return (row) => ({ record_ref: `${source}:2026-12:${row}`, release: "2026-12", licence, attribution, verbatim: { name: `Synthetic chapel ${row}`, kind: "chapel" } });
}
async function importRows(source, n, label = "Synthetic chapel") {
  const claim = await signedOffSource(source);
  const batch = `${source}-${randomUUID().slice(0, 8)}`;
  const serials = [];
  for (let i = 0; i < n; i += 100) {
    const rows = [];
    for (let j = i; j < Math.min(n, i + 100); j += 1) rows.push({ clientRowId: `row-${j}`, placeKey: "new", placeLabel: `${label} ${j}`, countryCode: "NZ", location: here(), nearbyKnown: [], proposal: [entry("tradition", "christian", "the source lists a chapel")], sourceClaim: claim(`row-${j}`) });
    const { results } = await call("kit-service", "mutation", "placeChanges:proposeFromImport", { importBatchId: batch, rows });
    serials.push(...results.map((r) => r.serial));
  }
  return { batch, serials };
}
// prepares and releases a lane-1 batch, retrying when another test moved a pinned change
async function releaseLane1(verdictFor = () => "right", sampleSize) {
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const prepared = await call("kit-lead", "mutation", "placeChanges:prepareBatch", { lane: 1, ...(sampleSize ? { sampleSize } : {}) });
    try {
      const result = await call("kit-lead", "mutation", "placeChanges:releaseBatch", { batchId: prepared.batch_id, verdicts: prepared.sample.map((s, i) => ({ serial: s.serial, verdict: verdictFor(s, i) })), note: "" });
      return { prepared, result };
    } catch (error) {
      if (!/changed after it was shown/.test(String(error))) throw error;
    }
  }
  throw new Error("no batch released in four attempts");
}


// the bundle a release wrote, as text and as its place_changes rows
async function bundleOf(bundleId) {
  const bundle = await call("kit-lead", "query", "placeChanges:releaseBundle", { bundleId });
  const rows = bundle.files.find((f) => f.filename === "place_changes.jsonl").text.trim().split("\n").map((l) => JSON.parse(l));
  return { bundle, rows, text: JSON.stringify(bundle) };
}

test("b1: an email in a reason sends the change to lane 3, where the lead may only withhold it, with the reason and the author's remedy", { skip }, async () => {
  const email = `warden.${randomUUID().slice(0, 6)}@example.org`;
  const p = await propose("kit-ra", { placeKey: "new", placeLabel: "Synthetic b1 Email Chapel", countryCode: "NZ", location: here(), nearbyKnown: [], proposal: [entry("tradition", "christian", `the warden confirmed by email, ${email}`)] });
  assert.equal(p.lane, 3);
  const card = (await call("kit-lead", "query", "placeChanges:forPlace", { placeKey: p.place_key })).changes.find((c) => c.serial === p.serial);
  assert.ok(card.withhold_only, "the lead is told release is closed");
  assert.match(card.withhold_only.reason, /personal detail/);
  assert.match(card.withhold_only.remedy, /withdraw it and propose it again without the detail/);
  await assert.rejects(call("kit-lead", "mutation", "placeChanges:decideLane3", { serial: p.serial, action: "release", precision: "10km", reason: "the chapel is public" }), /personal detail[^]*never released/);
  // never in a batch, never through the one-change release
  const prepared = await call("kit-lead", "mutation", "placeChanges:prepareBatch", { lane: 1 }).catch(() => null);
  if (prepared) assert.equal(prepared.pinned.some((x) => x.serial === p.serial), false);
  await assert.rejects(call("kit-lead", "mutation", "placeChanges:release", { serial: p.serial, note: "" }));
  // still open and unreleased; withholding works
  const held = await call("kit-lead", "mutation", "placeChanges:decideLane3", { serial: p.serial, action: "withhold", reason: "a personal email in the reason" });
  assert.equal(held.state, "declined");
  assert.equal(held.bundle_id, null);
});

test("b1: a telephone number in the basis is never released, even when the change was accepted first", { skip }, async () => {
  const p = await propose("kit-ra", { placeKey: "new", placeLabel: "Synthetic b1 Phone Chapel", countryCode: "NZ", location: here(), nearbyKnown: [], basis: "rang the caretaker on +64 21 555 0199", proposal: [entry("tradition", "christian", "the caretaker said so")] });
  assert.equal(p.lane, 3);
  await assert.rejects(call("kit-lead", "mutation", "placeChanges:decideLane3", { serial: p.serial, action: "release", precision: "1km", reason: "public" }), /personal detail/);
  const after = (await call("kit-lead", "query", "placeChanges:forPlace", { placeKey: p.place_key })).changes.find((c) => c.serial === p.serial);
  assert.equal(after.state, "open", "a refused release leaves the change open, not accepted");
});

test("b1: a c9-only change released at a generalised location carries facet values and nothing typed, and the bundle verifies", { skip }, async () => {
  const location = { lat: -44.73214 - Math.random() * 0.01, lon: 169.63671 + Math.random() * 0.01 };
  const exact = `${location.lat.toFixed(5)},${location.lon.toFixed(5)}`;
  const reason = "worship ended; now a private residence";
  const p = await propose("kit-ra", { placeKey: "new", placeLabel: "Synthetic b1 Home Chapel", countryCode: "NZ", location, nearbyKnown: [], basis: "visited the hall and read the notice", proposal: [{ facet: "worship_use", value: "not_in_use", reason, evidence: [`https://www.openstreetmap.org/?mlat=${location.lat}&mlon=${location.lon}#map=19/${exact}`] }] });
  assert.equal(p.lane, 3);
  const card = (await call("kit-lead", "query", "placeChanges:forPlace", { placeKey: p.place_key })).changes.find((c) => c.serial === p.serial);
  assert.equal(card.withhold_only, null, "a c9-only change with a location may be released");
  const done = await call("kit-lead", "mutation", "placeChanges:decideLane3", { serial: p.serial, action: "release", precision: "10km", reason: "the gathering is public; the house is not shown" });
  const { bundle, rows, text } = await bundleOf(done.bundle_id);
  assert.equal(rows.length, 1);
  const row = rows[0];
  assert.deepEqual(row.proposal, [{ facet: "worship_use", value: "not_in_use" }]);
  assert.equal("basis" in row, false);
  for (const c of row.checklist) assert.deepEqual(Object.keys(c).sort(), ["at", "by", "check", "result"]);
  for (const typed of [reason, "visited the hall", String(location.lat), String(location.lon), exact, "the gathering is public"]) assert.equal(text.includes(typed), false, `the bundle carries "${typed}"`);
  const { dir } = materialiseBundle(bundle);
  const report = powExportVerify(dir);
  assert.equal(report.valid, true, JSON.stringify(report.errors));
});

test("b1: an import's verbatim claim and an exact point are absent from a lane-3 row", { skip }, async () => {
  const source = `kit-b1v-${randomUUID().slice(0, 6)}`;
  const location = here();
  const claim = { record_ref: `${source}:2026-12:r1`, release: "2026-12", licence: "CC BY 4.0", attribution: `Synthetic source ${source}`, verbatim: { name: "Synthetic b1 House Church", note: "do not publish; meets in a home", lat: location.lat, lon: location.lon } };
  const { results } = await call("kit-service", "mutation", "placeChanges:proposeFromImport", { importBatchId: `${source}-b`, rows: [{ clientRowId: "r1", placeKey: "new", placeLabel: "Synthetic b1 House Church", countryCode: "NZ", location, nearbyKnown: [], proposal: [entry("tradition", "christian", "the source lists it")], sourceClaim: claim }] });
  const serial = results[0].serial;
  const card = (await call("kit-lead", "query", "placeChanges:forPlace", { placeKey: `change:${serial}` })).changes.find((c) => c.serial === serial);
  assert.equal(card.lane, 3);
  const done = await call("kit-lead", "mutation", "placeChanges:decideLane3", { serial, action: "release", precision: "1km", reason: "public gathering" });
  const { rows, text } = await bundleOf(done.bundle_id);
  assert.deepEqual(Object.keys(rows[0].source_claim).sort(), ["attribution", "licence", "record_ref", "release"]);
  for (const typed of ["do not publish", "the source lists it", String(location.lat), String(location.lon)]) assert.equal(text.includes(typed), false, `the bundle carries "${typed}"`);
});

test("b1: pow export verify refuses a lane-3 row carrying typed text, and any row with a personal detail", async () => {
  const base = { change_serial: 9001, place_key: "change:9001", state: "released", lane: 3, location_precision: "about 10 km (0.1 degree)", proposal: [{ facet: "tradition", value: "christian" }], checklist: [{ check: "C1", result: "pass", by: "rules", at: 1 }], decision: { outcome: "accepted", by: "contributor-aaaaaa", at: 1, decision_hash: "x" }, release: { by: "contributor-aaaaaa", at: 2, place_version: "v9001", release_hash: "y" }, events: [{ kind: "opened", by: "contributor-bbbbbb", role: "ra", at: 0, event_hash: "a" }, { kind: "accepted", by: "contributor-aaaaaa", role: "pi", at: 1, event_hash: "b" }, { kind: "released", by: "contributor-aaaaaa", role: "pi", at: 2, event_hash: "c" }] };
  const verify = (row) => {
    const built = composePlaceChangeBundle({ bundleId: `kit-b1-verify-${randomUUID().slice(0, 8)}`, countryCode: "NZ", createdAt: 1, frozenAt: 1, rows: [row] });
    return powExportVerify(materialiseBundle({ bundle_id: built.manifest.export_batch_id, files: built.files }).dir);
  };
  const clean = verify(base);
  assert.equal(clean.valid, true, JSON.stringify(clean.errors));
  const cases = [
    ["an email in a reason", { proposal: [{ facet: "tradition", value: "christian", reason: "ring warden@example.org" }] }, /reasons/],
    ["a telephone number in the basis", { basis: "rang +64 21 555 0199" }, /a basis/],
    ["an exact coordinate in an evidence link", { proposal: [{ facet: "tradition", value: "christian", evidence: ["https://www.openstreetmap.org/#map=19/-44.73214/169.63671"] }] }, /evidence links/],
    ["the verbatim claim", { source_claim: { licence: "CC BY 4.0", verbatim: { name: "x" } } }, /verbatim/],
    ["a personal detail flagged", { checklist: [{ check: "C8", result: "flag", by: "rules", at: 1 }] }, /personal detail/],
    ["a personal detail flagged in lane 2", { lane: 2, checklist: [{ check: "C8", result: "flag", by: "rules", at: 1 }] }, /personal detail/],
  ];
  for (const [what, patch, words] of cases) {
    const report = verify({ ...base, ...patch });
    assert.equal(report.valid, false, `${what} was accepted`);
    assert.match(JSON.stringify(report.errors), words, what);
  }
});
