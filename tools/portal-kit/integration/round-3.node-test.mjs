// round 3, lane b: wrong stays out, scale, new places, the c9 screen, lane 3
// and a contributor's own counts, against the local backend. each test names
// the brief item it proves. needs the kit's backend (POW_KIT_CLOUD, loopback only).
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
import { confirmingCall, noDigits } from "../lib/names.mjs";

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith(".") && !/\.(m?[jt]s|json)$/i.test(specifier)) {
      const candidate = new URL(`${specifier}.ts`, context.parentURL);
      if (existsSync(fileURLToPath(candidate))) return nextResolve(candidate.href, context);
    }
    return nextResolve(specifier, context);
  },
});
const { changeRecordRefusals } = await import("../../../convex/lib/changeRecord.ts");
const { drawSample } = await import("../../../convex/lib/placeChangeRelease.ts");
const { checkPlaceId } = await import("../../../convex/lib/placeIdentifier.ts");
const schema = JSON.parse(readFileSync(new URL("../../../schemas/change-record.v1.schema.json", import.meta.url), "utf8"));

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
const call = confirmingCall(callOnce);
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
// 0.01-degree cell, so nothing lies within 50 m of it
let cellSeq = 0;
const runBase = Math.floor(Math.random() * 200);
function here() {
  cellSeq += 1;
  // inland otago, -44.0 to -45.0 and 169.0 to 169.9: on land for an outline check
  return { lat: -44.0 - ((runBase * 1000 + cellSeq) % 900) * 0.0011 - Math.random() * 0.0002, lon: 169.0 + (Math.floor((runBase * 1000 + cellSeq) / 900) % 225) * 0.004 + Math.random() * 0.0002 };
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

test("b1: a change marked wrong in the sample is not released; it returns to its lane as open, and the message counts it", { skip }, async () => {
  const { serials } = await importRows(`kit-b1-${randomUUID().slice(0, 6)}`, 4, "Synthetic b1 chapel");
  const { prepared, result } = await releaseLane1((s) => (s.serial === serials[0] ? "wrong" : "right"), 400);
  assert.ok(prepared.sample.some((s) => s.serial === serials[0]), "the import is in the sample");
  assert.equal(result.returned, 1);
  assert.deepEqual(result.returned_serials, [serials[0]]);
  assert.equal(result.released, prepared.count - 1);
  assert.match(result.message, new RegExp(`^Released ${prepared.count - 1} changes?; 1 marked wrong returned to the queue$`));
  assert.equal(result.serials.includes(serials[0]), false);
  for (const s of serials.slice(1)) assert.ok(result.serials.includes(s));
  // open again in lane 1, with the lead's verdict as its decision
  const back = (await call("kit-lead", "query", "placeChanges:forPlace", { placeKey: `change:${serials[0]}` })).changes.find((c) => c.serial === serials[0]);
  assert.equal(back.state, "open");
  assert.equal(back.lane, 1);
  assert.equal(back.decision.outcome, "returned");
  assert.match(back.decision.note, /marked wrong in the sample of batch/);
  // it does not ride the rules into the next batch: a reviewer decides it
  await call("kit-ra", "mutation", "placeChanges:propose", { clientSubmissionId: sid(), placeKey: osmKey(), baseVersion: "v0", basis: "visited", proposal: [entry("tradition", "christian")] }).then((r) => call("kit-reviewer", "mutation", "placeChanges:decide", { serial: r.serial, outcome: "accepted", note: "" }));
  const next = await call("kit-lead", "mutation", "placeChanges:prepareBatch", { lane: 1 });
  assert.equal(next.pinned.some((p) => p.serial === serials[0]), false);
  await call("kit-reviewer", "mutation", "placeChanges:decide", { serial: serials[0], outcome: "accepted", note: "checked against the source" });
  const after = await call("kit-lead", "mutation", "placeChanges:prepareBatch", { lane: 1 });
  assert.ok(after.pinned.some((p) => p.serial === serials[0] && !p.on_rules));
  // three or more wrong still refuses the whole batch
  const three = await call("kit-lead", "mutation", "placeChanges:prepareBatch", { lane: 1, sampleSize: 3 });
  if (three.sample.length === 3) await assert.rejects(call("kit-lead", "mutation", "placeChanges:releaseBatch", { batchId: three.batch_id, verdicts: three.sample.map((s) => ({ serial: s.serial, verdict: "wrong" })), note: "" }), /3 of the 3 sampled changes are wrong/);
});

test("b2: 500 imports from a signed-off source page through the queue with exact counts, release after a seeded sample of 20, and the bundle verifies", { skip, timeout: 600000 }, async () => {
  const t0 = Date.now();
  const { serials } = await importRows(`kit-b2-${randomUUID().slice(0, 6)}`, 500, "Synthetic b2 chapel");
  assert.equal(new Set(serials).size, 500);
  const proposeMs = Date.now() - t0;
  // the queue pages lane 1 with no fixed cap, and its count is exact
  const first = await call("kit-lead", "query", "placeChanges:queue", { lane: 1, state: "open", pageSize: 200 });
  assert.ok(first.counts.open[1] >= 500, `open lane-1 count ${first.counts.open[1]}`);
  let seen = first.items.length;
  let cursor = first.pages["open:1"].continue_cursor;
  const ids = new Set(first.items.map((i) => i.serial));
  while (cursor) {
    const page = await call("kit-lead", "query", "placeChanges:queue", { lane: 1, state: "open", pageSize: 200, cursor });
    for (const i of page.items) {
      assert.equal(ids.has(i.serial), false, "pages do not overlap");
      ids.add(i.serial);
    }
    seen += page.items.length;
    cursor = page.pages["open:1"].continue_cursor;
  }
  assert.equal(seen, first.counts.open[1], "walking every page finds exactly the counted changes");
  assert.ok(serials.every((s) => ids.has(s)));
  // a seeded random sample of 20, a strict subset, drawn again from its seed
  const t1 = Date.now();
  const { prepared, result } = await releaseLane1();
  const releaseMs = Date.now() - t1;
  assert.equal(prepared.sample.length, 20);
  assert.ok(prepared.count > 20);
  const pinned = prepared.pinned.map((p) => p.serial);
  assert.ok(serials.every((s) => pinned.includes(s)));
  assert.deepEqual(prepared.sample.map((s) => s.serial), drawSample(pinned, prepared.sample_seed, 20));
  assert.equal(result.released, prepared.count);
  assert.equal(result.message, `Released ${prepared.count} changes`);
  // the bundle is stored in chunks and verifies
  const bundle = await call("kit-lead", "query", "placeChanges:releaseBundle", { bundleId: result.bundle_id });
  const rows = bundle.files.find((f) => f.filename === "place_changes.jsonl").text.trim().split("\n");
  assert.equal(rows.length, prepared.count);
  const { dir } = materialiseBundle(bundle);
  const report = powExportVerify(dir);
  assert.equal(report.valid, true, JSON.stringify(report.errors));
  // every new place got its own identifier, none repeated
  const placeIds = rows.map((r) => JSON.parse(r).place_id).filter(Boolean);
  assert.ok(placeIds.length >= 500);
  assert.equal(new Set(placeIds).size, placeIds.length);
  assert.ok(placeIds.every((id) => checkPlaceId(id).ok));
  console.log(`b2 timings: 500 proposed in ${proposeMs} ms; batch of ${prepared.count} prepared and released in ${releaseMs} ms; place_changes.jsonl ${bundle.files.find((f) => f.filename === "place_changes.jsonl").text.length} characters`);
});

test("b3: a new place has its own key from proposal on, gets an identifier at release, and reaches the signed-in overlay", { skip }, async () => {
  // a fixed point on land near Twizel, apart from every here() point
  const location = { lat: -44.2581, lon: 170.0992 };
  const p = await call("kit-ra", "mutation", "placeChanges:propose", { clientSubmissionId: sid(), placeKey: "new", placeLabel: "Synthetic Hall of b3", countryCode: "NZ", location, nearbyKnown: [], baseVersion: "v0", basis: "visited", proposal: [entry("tradition", "buddhist")] });
  assert.equal(p.place_key, `change:${p.serial}`);
  const cands = await call("kit-ra", "query", "placeChanges:candidates", {});
  const cand = cands.find((c) => c.place_key === p.place_key);
  assert.ok(cand, "the candidate entry carries the change's own key");
  const card = await call("kit-ra", "query", "placeChanges:forPlace", { placeKey: cand.place_key });
  assert.equal(card.changes[0].serial, p.serial);
  // an open candidate is not edited by another through its key
  await assert.rejects(call("kit-reviewer", "mutation", "placeChanges:propose", { clientSubmissionId: sid(), placeKey: p.place_key, baseVersion: "v0", basis: "read", proposal: [entry("tradition", "hindu")] }), /not released yet/);
  await call("kit-reviewer", "mutation", "placeChanges:decide", { serial: p.serial, outcome: "accepted", note: "" });
  const rel = await call("kit-lead", "mutation", "placeChanges:release", { serial: p.serial, note: "" });
  assert.match(rel.place_id, /^NZ-\d{2}-\d{2}-\d{5}$/);
  assert.equal(checkPlaceId(rel.place_id).ok, true);
  const byId = await call("kit-ra", "query", "placeChanges:forPlace", { placeKey: rel.place_id });
  assert.equal(byId.place_key, p.place_key);
  assert.equal(byId.place_id, rel.place_id);
  const overlay = (await call("kit-ra", "query", "placeChanges:releasedPlaces", {})).places.find((x) => x.place_id === rel.place_id);
  assert.equal(overlay.tradition, "buddhist");
  assert.deepEqual(overlay.location, location);
  assert.equal(overlay.review_state, "reviewed");
  // a later edit through the identifier lands on the same place
  const edit = await call("kit-ra", "mutation", "placeChanges:propose", { clientSubmissionId: sid(), placeKey: rel.place_id, baseVersion: `v${p.serial}`, basis: "visited again", proposal: [entry("name", "Synthetic Dharma Hall", "new sign", "Synthetic Hall of b3")] });
  assert.equal(edit.place_key, p.place_key);
  const history = await call("kit-ra", "query", "placeChanges:history", { placeKey: rel.place_id });
  assert.ok(history.entries.some((e) => e.serial === p.serial));
  const record = await call("kit-lead", "query", "placeChanges:record", { serial: p.serial });
  assert.equal(record.place.site_id, rel.place_id);
  assert.deepEqual(changeRecordRefusals(record), []);
  await assert.rejects(call("kit-ra", "query", "placeChanges:forPlace", { placeKey: "NZ-00-00-00000" }), /not a valid place identifier|No place has the identifier/);
});

test("b4: c9 lets a church's name through and still flags a private residence", { skip }, async () => {
  const name = await call("kit-ra", "mutation", "placeChanges:propose", { clientSubmissionId: sid(), placeKey: "new", placeLabel: "Te Hāhi o te Wairua Tapu", countryCode: "NZ", location: here(), nearbyKnown: [], baseVersion: "v0", basis: "visited", proposal: [entry("name", "Te Hāhi o te Wairua Tapu", "the sign at the gate"), entry("tradition", "christian")] });
  // a typed name goes to lane 2 for its confirmation (round 5, b1); c9 still lets it through
  assert.equal(name.lane, 2);
  const home = await call("kit-ra", "mutation", "placeChanges:propose", { clientSubmissionId: sid(), placeKey: osmKey(), baseVersion: "v0", basis: "visited", proposal: [entry("worship_use", "not_in_use", "it is now a private residence")] });
  assert.equal(home.lane, 3);
});

test("b5: the lead releases a lane-3 change one by one at a generalised location, or withholds it with a reason", { skip }, async () => {
  const location = { lat: -44.73214, lon: 169.63671 + Math.random() * 0.001 };
  const before = (await call("kit-ra", "query", "placeChanges:contributorCounts", {})).contributors[0];
  const three = await call("kit-ra", "mutation", "placeChanges:propose", { clientSubmissionId: sid(), placeKey: "new", placeLabel: "Synthetic Annual Chapel", countryCode: "NZ", location, nearbyKnown: [], baseVersion: "v0", basis: "visited", proposal: [entry("worship_use", "not_in_use", "worship ended; now a private residence")] });
  assert.equal(three.lane, 3);
  // never in a batch
  const prepared = await call("kit-lead", "mutation", "placeChanges:prepareBatch", { lane: 1 }).catch(() => null);
  if (prepared) assert.equal(prepared.pinned.some((p) => p.serial === three.serial), false);
  await assert.rejects(call("kit-reviewer", "mutation", "placeChanges:decideLane3", { serial: three.serial, action: "release", precision: "1km", reason: "public chapel" }), /role does not permit/);
  await assert.rejects(call("kit-lead", "mutation", "placeChanges:decideLane3", { serial: three.serial, action: "release", reason: "public chapel" }), /needs its precision/);
  const done = await call("kit-lead", "mutation", "placeChanges:decideLane3", { serial: three.serial, action: "release", precision: "1km", reason: "the chapel is public; the house beside it is not" });
  assert.equal(done.released, 1);
  assert.deepEqual(done.generalised.location, { lat: Math.round(location.lat * 100) / 100, lon: Math.round(location.lon * 100) / 100 });
  const bundle = await call("kit-lead", "query", "placeChanges:releaseBundle", { bundleId: done.bundle_id });
  const row = JSON.parse(bundle.files.find((f) => f.filename === "place_changes.jsonl").text);
  assert.deepEqual(row.location, done.generalised.location);
  assert.equal(JSON.stringify(bundle).includes(String(location.lon)), false, "the exact location leaves nowhere in the bundle");
  const { dir } = materialiseBundle(bundle);
  assert.equal(powExportVerify(dir).valid, true);
  const ra = (await call("kit-ra", "query", "placeChanges:forPlace", { placeKey: three.place_key })).changes[0];
  assert.equal(ra.location, null);
  assert.deepEqual(ra.generalised.location, done.generalised.location);
  const overlay = (await call("kit-ra", "query", "placeChanges:releasedPlaces", {})).places.find((x) => x.place_key === three.place_key);
  assert.deepEqual(overlay.location, done.generalised.location);
  assert.match(overlay.precision, /1 km/);
  // withheld, with a reason: declined, marked withheld, not counted as declined
  const other = await call("kit-ra", "mutation", "placeChanges:propose", { clientSubmissionId: sid(), placeKey: osmKey(), baseVersion: "v0", basis: "visited", proposal: [entry("name", "Hall", "the owners asked: do not publish", "Old Hall")] });
  await assert.rejects(call("kit-lead", "mutation", "placeChanges:decideLane3", { serial: other.serial, action: "withhold", reason: "" }), /needs a reason/);
  const held = await call("kit-lead", "mutation", "placeChanges:decideLane3", { serial: other.serial, action: "withhold", reason: "the owners asked us not to publish" });
  assert.equal(held.state, "declined");
  const after = (await call("kit-ra", "query", "placeChanges:contributorCounts", {})).contributors[0];
  assert.equal(after.withheld, before.withheld + 1);
  assert.equal(after.declined, before.declined);
  assert.equal(after.accepted, before.accepted + 1);
});

// repair of round 3 (q2): the country of a new place's identifier is read by
// the backend from the point, never taken from the browser
test("q2: a new place is minted with the country of its point, sent with no country, near Wellington, in Canterbury and in lane 3", { skip }, async () => {
  const jitter = () => Math.random() * 0.02;
  const points = [
    ["Wellington", { lat: -41.215 - jitter(), lon: 174.905 + jitter() }],
    ["Canterbury", { lat: -43.62 - jitter(), lon: 171.75 + jitter() }],
  ];
  for (const [where, location] of points) {
    const p = await call("kit-ra", "mutation", "placeChanges:propose", { clientSubmissionId: sid(), placeKey: "new", placeLabel: `Synthetic Chapel near ${where}`, location, nearbyKnown: [], baseVersion: "v0", basis: "visited", proposal: [entry("tradition", "christian")] });
    await call("kit-reviewer", "mutation", "placeChanges:decide", { serial: p.serial, outcome: "accepted", note: "" });
    const rel = await call("kit-lead", "mutation", "placeChanges:release", { serial: p.serial, note: "" });
    assert.match(rel.place_id, /^NZ-\d{2}-\d{2}-\d{5}$/, `${where}: ${rel.place_id}`);
    assert.equal(checkPlaceId(rel.place_id).ok, true);
    const bundle = await call("kit-lead", "query", "placeChanges:releaseBundle", { bundleId: rel.bundle_id });
    const row = JSON.parse(bundle.files.find((f) => f.filename === "place_changes.jsonl").text);
    assert.equal(row.country_code, "NZ", "the bundle's row carries the country too");
  }
  // lane 3, released one by one at a generalised location
  const three = await call("kit-ra", "mutation", "placeChanges:propose", { clientSubmissionId: sid(), placeKey: "new", placeLabel: "Synthetic Home Chapel", location: { lat: -43.71 - jitter(), lon: 172.02 + jitter() }, nearbyKnown: [], baseVersion: "v0", basis: "visited", proposal: [entry("worship_use", "in_use", "meets in a private residence")] });
  assert.equal(three.lane, 3);
  const done = await call("kit-lead", "mutation", "placeChanges:decideLane3", { serial: three.serial, action: "release", precision: "10km", reason: "the gathering is public; the house is not shown" });
  const overlay = (await call("kit-ra", "query", "placeChanges:releasedPlaces", {})).places.find((x) => x.place_key === three.place_key);
  assert.match(overlay.place_id ?? done.place_id ?? "", /^NZ-\d{2}-\d{2}-\d{5}$/);
  // a point in no country's box gets ZZ, as the ruled form says
  const sea = await call("kit-ra", "mutation", "placeChanges:propose", { clientSubmissionId: sid(), placeKey: "new", placeLabel: "Synthetic Ship Chapel", location: { lat: -30.5 - jitter(), lon: -140.5 }, nearbyKnown: [], baseVersion: "v0", basis: "visited", proposal: [entry("tradition", "christian")] });
  await call("kit-reviewer", "mutation", "placeChanges:decide", { serial: sea.serial, outcome: "accepted", note: "", overrides: [{ check: "C3", reason: "a chapel aboard a ship at sea" }] });
  const rel = await call("kit-lead", "mutation", "placeChanges:release", { serial: sea.serial, note: "" });
  assert.match(rel.place_id, /^ZZ-/);
});

test("round 3's new functions refuse a caller who is not signed in", { skip }, async () => {
  await assert.rejects(raw(null, "query", "placeChanges:releasedPlaces", {}));
  await assert.rejects(raw(null, "mutation", "placeChanges:decideLane3", { expectedUserKey: "x", serial: 1, action: "withhold", reason: "none given" }));
  await assert.rejects(raw(null, "query", "placeChanges:contributorCounts", {}));
});

test("b6: a contributor reads their own counts and only their own", { skip }, async () => {
  const mine = await key("kit-ra");
  const ra = await call("kit-ra", "query", "placeChanges:contributorCounts", {});
  assert.equal(ra.contributors.length, 1);
  assert.equal(ra.contributors[0].pseudonym, mine);
  assert.equal(ra.contributors[0].decided, ra.contributors[0].accepted + ra.contributors[0].declined);
  const asked = await call("kit-ra", "query", "placeChanges:contributorCounts", { mine: false });
  assert.deepEqual(asked.contributors.map((c) => c.pseudonym), [mine]);
  const all = await call("kit-reviewer", "query", "placeChanges:contributorCounts", {});
  assert.ok(all.contributors.length > 1);
  const own = await call("kit-reviewer", "query", "placeChanges:contributorCounts", { mine: true });
  assert.ok(own.contributors.every((c) => c.pseudonym === (userKeys["kit-reviewer"] ?? c.pseudonym)));
  assert.ok(own.contributors.length <= 1);
});

test("b2: the queue's counters equal a full recount of every lane", { skip }, async () => {
  const q = await call("kit-lead", "query", "placeChanges:queue", { pageSize: 200 });
  for (const state of ["open", "accepted"]) {
    for (const lane of [1, 2, 3]) {
      let n = 0;
      let cursor = null;
      do {
        const page = await call("kit-lead", "query", "placeChanges:queue", { lane, state, pageSize: 200, ...(cursor ? { cursor } : {}) });
        n += page.items.length;
        cursor = page.pages[`${state}:${lane}`].continue_cursor;
      } while (cursor);
      assert.equal(n, q.counts[state][lane], `${state} lane ${lane}`);
    }
  }
});
