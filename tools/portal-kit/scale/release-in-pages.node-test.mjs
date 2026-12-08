// round 5, lane b (b2): a lane-1 batch of 502 and of 5,000 released by the
// lead in one action, in steps each under the backend's 1 s limit, as one
// frozen bundle that verifies. run by the kit after the browser tests, so the
// thousands of places it releases never meet another test. needs the kit's
// backend (POW_KIT_CLOUD, loopback only).
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { registerHooks } from "node:module";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { KEYS_PATH } from "../lib/backend.mjs";
import { materialiseBundle, powExportVerify } from "../lib/bundle.mjs";
import { loadOrCreateKeys, mintToken } from "../lib/issuer.mjs";
import { assertLocalBackend } from "../lib/local-switch.mjs";
import { awaitingRelease, untilReleased, noDigits } from "../lib/names.mjs";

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

// the local backend refuses writes beyond its rate for a moment after a large
// release; such a refusal wrote nothing, so the call is made again, up to five times
async function raw(who, kind, path, args) {
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await rawOnce(who, kind, path, args);
    } catch (error) {
      if (attempt >= 5 || !/Too many writes per second/.test(String(error?.message))) throw error;
      await new Promise((r) => setTimeout(r, 1500));
    }
  }
}
async function rawOnce(who, kind, path, args) {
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
const call = awaitingRelease(callOnce);
async function callOnce(who, kind, path, args) {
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
// cell (about 120 m by 310 m), so nothing lies within 50 m of it. the band
// -45.002 to -46.0 and 168.6 to 169.5 (apart from round 3's points) is split
// into five strips of 45 cell columns, one for each suite that draws points
// here (0 the scale release, 1 repair r5, 2 round 4, 3 round 5 b, 4 repair
// r4), so two suites never share a cell; within a strip a run starts at a
// random cell
const SUITE_STRIP = 0; // the scale release
const STRIP_CELLS = 900 * 45;
let cellSeq = 0;
const runBase = Math.floor(Math.random() * STRIP_CELLS);
function here() {
  cellSeq += 1;
  const cell = (runBase + cellSeq) % STRIP_CELLS;
  return { lat: -45.002 - (cell % 900) * 0.0011 - Math.random() * 0.0002, lon: 168.6 + (SUITE_STRIP * 45 + Math.floor(cell / 900)) * 0.004 + Math.random() * 0.0002 };
}
async function signedOffSource(source) {
  const licence = "CC BY 4.0";
  const attribution = `Synthetic source ${source}`;
  await call("kit-lead", "mutation", "placeChanges:signOffSource", { source, licence, attribution, note: "synthetic source for the kit" });
  // the label an import carries is the source's own name field (round 5, b1)
  return (row, name = noDigits(`Synthetic chapel ${row}`)) => ({ record_ref: `${source}:2026-12:${row}`, release: "2026-12", licence, attribution, verbatim: { name, kind: "chapel" } });
}
async function importRows(source, n, label = "Synthetic chapel") {
  const claim = await signedOffSource(source);
  const batch = `${source}-${randomUUID().slice(0, 8)}`;
  const serials = [];
  for (let i = 0; i < n; i += 100) {
    const rows = [];
    for (let j = i; j < Math.min(n, i + 100); j += 1) rows.push({ clientRowId: `row-${j}`, placeKey: "new", placeLabel: noDigits(`${label} ${j}`), countryCode: "NZ", location: here(), nearbyKnown: [], proposal: [entry("tradition", "christian", "the source lists a chapel")], sourceClaim: claim(`row-${j}`, noDigits(`${label} ${j}`)) });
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

const tag = () => randomUUID().replace(/[^a-f]/g, "").slice(0, 6).padEnd(6, "k");

// b2: n imports from a signed-off source, released by the lead in one action
// as one frozen bundle, in steps each under the backend's 1 s limit (a step
// over the limit fails, and the batch would never be released)
async function stepRelease(n) {
  const source = `kit-r5p-${tag()}`;
  const claimOf = await signedOffSource(source);
  const serials = [];
  for (let i = 0; i < n; i += 100) {
    const rows = [];
    for (let j = i; j < Math.min(n, i + 100); j += 1) {
      const name = `Synthetic rh paged chapel ${noDigits(j)}`;
      rows.push({ clientRowId: `p-${j}`, placeKey: "new", placeLabel: name, countryCode: "NZ", location: here(), nearbyKnown: [], proposal: [entry("tradition", "christian", "the source lists it")], sourceClaim: claimOf(`p-${j}`, name) });
    }
    const { results } = await call("kit-service", "mutation", "placeChanges:proposeFromImport", { importBatchId: `${source}-${i}`, rows });
    serials.push(...results.map((r) => r.serial));
  }
  const t0 = Date.now();
  const prepared = await call("kit-lead", "mutation", "placeChanges:prepareBatch", { lane: 1 });
  const prepareMs = Date.now() - t0;
  for (const s of serials) assert.ok(prepared.pinned.some((p) => p.serial === s), `change ${s} pinned`);
  // the batch pins every accepted lane-1 change, those other tests left among
  // them, and its sample is drawn from all of them: the change marked wrong
  // is one of this test's own, whose place (change:<serial>) is known here
  // (a sampled change of another test's, on an existing place, has another key)
  const own = new Set(serials);
  const wrong = prepared.sample.find((s) => own.has(s.serial))?.serial;
  assert.ok(wrong, `the sample of ${prepared.sample.length} holds one of this test's ${n} changes`);
  const verdicts = prepared.sample.map((s) => ({ serial: s.serial, verdict: s.serial === wrong ? "wrong" : "right" }));
  const first = await callOnce("kit-lead", "mutation", "placeChanges:releaseBatch", { batchId: prepared.batch_id, verdicts, note: "" });
  assert.equal(first.status, "releasing", "a batch of this size is released in steps");
  assert.match(first.message, /changes/);
  // a retry while it runs reads where it is, and starts nothing new
  const retry = await callOnce("kit-lead", "mutation", "placeChanges:releaseBatch", { batchId: prepared.batch_id, verdicts, note: "" });
  assert.equal(retry.repeated, true);
  const t1 = Date.now();
  const done = await call("kit-lead", "query", "placeChanges:batchRelease", { batchId: prepared.batch_id }).then((x) => untilReleased(callOnce, "kit-lead", { ...x, status: x.status === "released" ? "released" : "releasing", batch_id: prepared.batch_id }));
  const releaseMs = Date.now() - t1;
  assert.equal(done.status, "released");
  assert.equal(done.released, prepared.pinned.length - 1, "every pinned change but the one marked wrong");
  assert.deepEqual(done.returned_serials, [wrong], "the sample's verdict is kept: the wrong one returns to its lane");
  assert.equal(done.on_rules >= n - 1, true);
  const card = (await call("kit-lead", "query", "placeChanges:forPlace", { placeKey: `change:${wrong}` })).changes.find((c) => c.serial === wrong);
  assert.equal(card.state, "open");
  const again = await callOnce("kit-lead", "mutation", "placeChanges:releaseBatch", { batchId: prepared.batch_id, verdicts, note: "" });
  assert.equal(again.repeated, true);
  assert.equal(again.bundle_id, done.bundle_id, "a retry returns the first result");
  const { bundle, rows } = await bundleOf(done.bundle_id);
  assert.equal(rows.length, done.released, "one frozen bundle holds every released change");
  assert.deepEqual(rows.map((r) => r.change_serial), [...rows.map((r) => r.change_serial)].sort((a, b) => a - b));
  const report = powExportVerify(materialiseBundle(bundle).dir);
  assert.equal(report.valid, true, JSON.stringify(report.errors).slice(0, 2000));
  console.log(`b2: ${n} imports; prepareBatch ${prepareMs} ms; release in steps ${releaseMs} ms; ${done.released} released in one bundle`);
}

test("b2: a lane-1 batch of 502 is released in steps as one action and one frozen bundle that verifies", { skip, timeout: 600000 }, async () => {
  await stepRelease(502);
});

test("b2: a lane-1 batch of 5,000 is released in steps as one action and one frozen bundle that verifies", { skip, timeout: 1800000 }, async () => {
  await stepRelease(5000);
});
