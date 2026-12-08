// round 2, lane b: the review and release path against the local backend.
// each test names the brief item it proves. needs the kit's backend
// (POW_KIT_CLOUD, loopback only).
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
import { confirmingCall } from "../lib/names.mjs";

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
const checkOf = (change, id) => change.checklist.find((c) => c.check === id);
async function changeOf(serial, placeKey) {
  const { changes } = await call("kit-reviewer", "query", "placeChanges:forPlace", { placeKey });
  return changes.find((c) => c.serial === serial);
}
// the subset of json schema 2020-12 the contract uses (as in changeRecord.node-test.mjs)
function errors(value, node, path = "$") {
  if (node.$ref) node = schema.$defs[node.$ref.split("/").pop()];
  const out = [];
  const types = node.type === undefined ? null : [].concat(node.type);
  const typeOf = (v) => (v === null ? "null" : Array.isArray(v) ? "array" : Number.isInteger(v) ? "integer" : typeof v);
  if (types && !types.some((t) => t === typeOf(value) || (t === "number" && typeof value === "number"))) return [`${path}: type`];
  if ("const" in node && value !== node.const) out.push(`${path}: const`);
  if (node.enum && !node.enum.includes(value)) out.push(`${path}: enum`);
  if (node.pattern && !new RegExp(node.pattern).test(value)) out.push(`${path}: pattern`);
  if (node.minLength !== undefined && value.length < node.minLength) out.push(`${path}: minLength`);
  if (node.minimum !== undefined && value < node.minimum) out.push(`${path}: minimum`);
  if (node.minItems !== undefined && value.length < node.minItems) out.push(`${path}: minItems`);
  if (node.maxItems !== undefined && value.length > node.maxItems) out.push(`${path}: maxItems`);
  if (node.items) value.forEach((item, i) => out.push(...errors(item, node.items, `${path}[${i}]`)));
  if (node.properties) {
    for (const k of node.required ?? []) if (!(k in value)) out.push(`${path}.${k}: required`);
    for (const [k, v] of Object.entries(value)) {
      if (node.properties[k]) out.push(...errors(v, node.properties[k], `${path}.${k}`));
      else if (node.additionalProperties === false) out.push(`${path}.${k}: not allowed`);
    }
  }
  return out;
}

test("hard gate: every proposal and decision is refused under an account other than the one that opened it", { skip }, async () => {
  const placeKey = osmKey();
  const reviewerKey = await key("kit-reviewer");
  await assert.rejects(propose("kit-ra", { placeKey, proposal: [entry("tradition", "christian")], expectedUserKey: reviewerKey }), /opened by another account/);
  const { serial } = await propose("kit-ra", { placeKey, proposal: [entry("tradition", "christian")] });
  await assert.rejects(call("kit-reviewer", "mutation", "placeChanges:decide", { expectedUserKey: await key("kit-ra"), serial, outcome: "accepted", note: "" }), /opened by another account/);
  await assert.rejects(call("kit-ra", "mutation", "placeChanges:withdraw", { expectedUserKey: reviewerKey, serial }), /opened by another account/);
  await call("kit-reviewer", "mutation", "placeChanges:decide", { serial, outcome: "accepted", note: "" });
  await assert.rejects(call("kit-lead", "mutation", "placeChanges:release", { expectedUserKey: reviewerKey, serial, note: "" }), /opened by another account/);
  await assert.rejects(call("kit-lead", "mutation", "placeChanges:prepareBatch", { expectedUserKey: reviewerKey, lane: 1 }), /opened by another account/);
  // a missing key is refused by the argument validator
  await assert.rejects(raw("kit-ra", "mutation", "placeChanges:propose", { clientSubmissionId: sid(), placeKey: osmKey(), baseVersion: "v0", basis: "visited", proposal: [entry("tradition", "christian")] }), /expectedUserKey/);
});

test("b2: a failed c1 to c7 is accepted only with an override and its reason, which sends it to lane 2; c8 and c9 cannot be overridden", { skip }, async () => {
  const placeKey = osmKey();
  const { serial, blocked, lane } = await propose("kit-ra", { placeKey, basis: "", proposal: [entry("tradition", "christian")] });
  assert.equal(lane, null);
  assert.match(blocked.reason, /C1 Source/);
  assert.match(blocked.remedy, /Withdraw it/);
  const forReviewer = await changeOf(serial, placeKey);
  assert.match(forReviewer.blocked.reason, /failed check blocks acceptance/);
  assert.match(forReviewer.blocked.remedy, /Override each failed check with a reason/);
  await assert.rejects(call("kit-reviewer", "mutation", "placeChanges:decide", { serial, outcome: "accepted", note: "" }), /C1 Source/);
  await assert.rejects(call("kit-reviewer", "mutation", "placeChanges:decide", { serial, outcome: "accepted", note: "", overrides: [{ check: "C1", reason: "" }] }), /needs a reason/);
  await assert.rejects(call("kit-reviewer", "mutation", "placeChanges:decide", { serial, outcome: "accepted", note: "", overrides: [{ check: "C1", reason: "I visited it last week" }, { check: "C2", reason: "nothing failed" }] }), /did not fail/);
  const done = await call("kit-reviewer", "mutation", "placeChanges:decide", { serial, outcome: "accepted", note: "", overrides: [{ check: "C1", reason: "I visited it last week" }] });
  assert.equal(done.lane, 2);
  const after = await changeOf(serial, placeKey);
  assert.equal(checkOf(after, "C1").override.reason, "I visited it last week");
  assert.match(checkOf(after, "C1").override.by, /^contributor-/);
  // a phone number flags c8: lane 3, and c8 is beyond override
  const flagged = await propose("kit-ra", { placeKey: osmKey(), proposal: [entry("name", "Hall", "call the caretaker on +64 21 555 0199")] });
  assert.equal(flagged.lane, 3);
  await assert.rejects(call("kit-reviewer", "mutation", "placeChanges:decide", { serial: flagged.serial, outcome: "accepted", note: "", overrides: [{ check: "C8", reason: "fine" }] }), /cannot be overridden/);
});

test("b3: one queue by lane for reviewers and the lead, with blocked changes apart and their remedy; contributors are refused", { skip }, async () => {
  const blockedKey = osmKey();
  const cleanKey = osmKey();
  const blockedOne = { ...(await propose("kit-ra", { placeKey: blockedKey, basis: "", proposal: [entry("tradition", "hindu")] })), placeKey: blockedKey };
  const clean = { ...(await propose("kit-ra", { placeKey: cleanKey, proposal: [entry("tradition", "sikh")] })), placeKey: cleanKey };
  await assert.rejects(call("kit-ra", "query", "placeChanges:queue", {}), /role does not permit/);
  const q = await call("kit-reviewer", "query", "placeChanges:queue", { state: "open" });
  // the queue lists the oldest 500 of each lane, which a long-lived kit state
  // outgrows; the two changes are read through their places, and the order
  // through what the queue returns
  const a = (await call("kit-reviewer", "query", "placeChanges:forPlace", { placeKey: clean.placeKey })).changes.find((i) => i.serial === clean.serial);
  const b = (await call("kit-reviewer", "query", "placeChanges:forPlace", { placeKey: blockedOne.placeKey })).changes.find((i) => i.serial === blockedOne.serial);
  assert.equal(a.lane, 1);
  assert.equal(b.lane, null);
  assert.ok(b.blocked.remedy.length > 10);
  const firstBlocked = q.items.findIndex((i) => i.lane === null);
  assert.ok(firstBlocked === -1 || q.items.slice(firstBlocked).every((i) => i.lane === null), "lane 1 before blocked");
  assert.ok(q.counts.open[1] >= 1 && q.counts.open.blocked >= 1);
  const lane1 = await call("kit-lead", "query", "placeChanges:queue", { lane: 1, state: "open" });
  assert.ok(lane1.items.every((i) => i.lane === 1));
});

test("b2: c4 compares an edit only with open changes on that place; a new place with what lies within 50 m and the caller's edition", { skip }, async () => {
  // inland of christchurch, so every point below stays on land for c3's outline check
  const base = { lat: -43.53 + Math.random() * 0.1, lon: 172.3 + Math.random() * 0.1 };
  const near = { lat: base.lat + 0.0001, lon: base.lon };
  // two neighbouring released places edited apart: no flag (a chapel beside a cathedral)
  const one = await propose("kit-ra", { placeKey: osmKey(), location: base, countryCode: "NZ", proposal: [entry("tradition", "christian")] });
  const two = await propose("kit-reviewer", { placeKey: osmKey(), location: near, countryCode: "NZ", proposal: [entry("tradition", "christian")] });
  assert.equal(two.lane, 1);
  // another open change on the same place is a flag
  const placeKey = osmKey();
  await propose("kit-ra", { placeKey, proposal: [entry("tradition", "buddhist")] });
  const same = await propose("kit-reviewer", { placeKey, proposal: [entry("tradition", "hindu")] });
  assert.equal(same.lane, 2);
  // a new place: within 50 m of another author's open new place is a flag
  await propose("kit-ra", { placeKey: "new", placeLabel: "Fixture new hall", location: base, countryCode: "NZ", nearbyKnown: [], proposal: [entry("tradition", "christian")] });
  const dup = await propose("kit-reviewer", { placeKey: "new", placeLabel: "Fixture new hall again", location: near, countryCode: "NZ", nearbyKnown: [], proposal: [entry("tradition", "christian")] });
  assert.equal(dup.lane, 2);
  const far = { lat: base.lat - 0.2, lon: base.lon - 0.2 };
  const known = await propose("kit-ra", { placeKey: "new", location: far, countryCode: "NZ", nearbyKnown: ["osm:w123"], proposal: [entry("tradition", "christian")] });
  assert.equal(known.lane, 2);
  const farther = { lat: base.lat - 0.3, lon: base.lon - 0.3 };
  const clean = await propose("kit-ra", { placeKey: "new", location: farther, countryCode: "NZ", nearbyKnown: [], proposal: [entry("tradition", "christian")] });
  assert.equal(clean.lane, 1);
  const unc = await propose("kit-ra", { placeKey: "new", location: { lat: farther.lat - 0.1, lon: farther.lon }, countryCode: "NZ", proposal: [entry("tradition", "christian")] });
  const c4 = checkOf(await changeOf(unc.serial, `change:${unc.serial}`), "C4");
  assert.equal(c4.result, "not_checked");
  assert.match(c4.note, /not compared/);
  void one;
});

test("b2: c3 tests the point against the stated country at the precision of its box", { skip }, async () => {
  const wrong = await propose("kit-ra", { placeKey: "new", location: { lat: 33.75, lon: -84.39 }, countryCode: "NZ", nearbyKnown: [], proposal: [entry("tradition", "christian")] });
  const c3 = checkOf(await changeOf(wrong.serial, `change:${wrong.serial}`), "C3");
  assert.equal(c3.result, "fail");
  assert.match(c3.note, /outside New Zealand/);
  const chatham = await propose("kit-ra", { placeKey: "new", location: { lat: -43.95, lon: -176.56 }, countryCode: "NZ", nearbyKnown: [], proposal: [entry("tradition", "christian")] });
  assert.equal(checkOf(await changeOf(chatham.serial, `change:${chatham.serial}`), "C3").result, "pass");
});

test("b1: one place holds several periods of use under one identifier, and its history reads them back", { skip }, async () => {
  // shaped like a church whose worship ended, resumed once a year for some years, and ended again
  const placeKey = osmKey();
  const proposal = [
    entry("worship_use", "not_in_use", "no services since the last annual one; now a private dwelling"),
    entry("period", "1867/1975", "parish history gives the last regular service"),
    entry("period", "2016/2021", "one annual service each Easter in these years"),
  ];
  const { serial, lane } = await propose("kit-ra", { placeKey, proposal });
  assert.equal(lane, 1);
  const change = await changeOf(serial, placeKey);
  assert.equal(checkOf(change, "C7").result, "pass");
  await call("kit-reviewer", "mutation", "placeChanges:decide", { serial, outcome: "accepted", note: "" });
  await call("kit-lead", "mutation", "placeChanges:release", { serial, note: "" });
  const { entries } = await call("kit-ra", "query", "placeChanges:history", { placeKey });
  assert.deepEqual(entries[0].proposal.filter((p) => p.facet === "period").map((p) => p.value), ["1867/1975", "2016/2021"]);
  const bad = await propose("kit-ra", { placeKey: osmKey(), proposal: [entry("period", "2021/2016")] });
  assert.equal(bad.lane, null);
  assert.match(bad.blocked.reason, /C7 Dates/);
});

test("b1: every change reads back as change-record.v1 and breaks none of its rules, in each state", { skip }, async () => {
  const open = await propose("kit-ra", { placeKey: osmKey(), proposal: [entry("tradition", "jewish")] });
  const acc = await accepted();
  const rel = await accepted();
  await call("kit-lead", "mutation", "placeChanges:release", { serial: rel, note: "" });
  const over = await propose("kit-ra", { placeKey: osmKey(), basis: "", proposal: [entry("tradition", "christian")] });
  await call("kit-reviewer", "mutation", "placeChanges:decide", { serial: over.serial, outcome: "accepted", note: "", overrides: [{ check: "C1", reason: "reviewer visited" }] });
  for (const serial of [open.serial, acc, rel, over.serial]) {
    const record = await call("kit-reviewer", "query", "placeChanges:record", { serial });
    assert.deepEqual(errors(record, schema), [], `change ${serial}`);
    assert.deepEqual(changeRecordRefusals(record), [], `change ${serial}`);
  }
  const others = await propose("kit-reviewer", { placeKey: osmKey(), proposal: [entry("tradition", "jewish")] });
  await assert.rejects(call("kit-ra", "query", "placeChanges:record", { serial: others.serial }), /role does not permit/);
});

test("b1: a place's history reads the portal's accepted work and its released changes in one order", { skip }, async () => {
  const placeKey = "osm:w990000111";
  const { version } = await call("kit-ra", "query", "placeChanges:forPlace", { placeKey });
  const { serial } = await propose("kit-ra", { placeKey, baseVersion: version, proposal: [entry("denomination", "anglican")] });
  await call("kit-reviewer", "mutation", "placeChanges:decide", { serial, outcome: "accepted", note: "" });
  await call("kit-lead", "mutation", "placeChanges:release", { serial, note: "" });
  const { entries } = await call("kit-ra", "query", "placeChanges:history", { placeKey });
  const portal = entries.findIndex((e) => e.origin === "portal");
  const mine = entries.findIndex((e) => e.origin === "change" && e.serial === serial);
  assert.ok(portal >= 0, "the portal's accepted work is in the history");
  assert.ok(mine > portal, "in time order");
  assert.match(entries[portal].summary, /portal work accepted/);
  assert.ok(entries.every((e, i) => i === 0 || entries[i - 1].at <= e.at));
});

test("b4: the lead releases lane 1 in one action after reading a random sample; the batch pins what was shown and a retry returns the first result", { skip }, async () => {
  const mine = [await accepted(), await accepted(), await accepted()];
  await assert.rejects(call("kit-reviewer", "mutation", "placeChanges:prepareBatch", { lane: 1 }), /role does not permit/);
  // three wrong in the sample: not released together
  const refused = await call("kit-lead", "mutation", "placeChanges:prepareBatch", { lane: 1, sampleSize: 3 });
  assert.equal(refused.sample.length, 3);
  await assert.rejects(call("kit-lead", "mutation", "placeChanges:releaseBatch", { batchId: refused.batch_id, verdicts: refused.sample.slice(0, 2).map((s) => ({ serial: s.serial, verdict: "right" })), note: "" }), /Read every sampled change first/);
  await assert.rejects(call("kit-lead", "mutation", "placeChanges:releaseBatch", { batchId: refused.batch_id, verdicts: refused.sample.map((s) => ({ serial: s.serial, verdict: "wrong" })), note: "" }), /3 of the 3 sampled changes are wrong/);
  // a pinned change that moves after the batch was shown refuses the whole batch
  const moved = await call("kit-lead", "mutation", "placeChanges:prepareBatch", { lane: 1 });
  assert.ok(moved.sample.length === Math.min(20, moved.count));
  await call("kit-lead", "mutation", "placeChanges:release", { serial: mine[0], note: "" });
  await assert.rejects(call("kit-lead", "mutation", "placeChanges:releaseBatch", { batchId: moved.batch_id, verdicts: moved.sample.map((s) => ({ serial: s.serial, verdict: "right" })), note: "" }), /changed after it was shown/);
  // a clean batch: released in one action, counted in changes, one bundle that pow verifies
  let result;
  let prepared;
  for (let attempt = 0; attempt < 4 && !result; attempt += 1) {
    prepared = await call("kit-lead", "mutation", "placeChanges:prepareBatch", { lane: 1 });
    try {
      result = await call("kit-lead", "mutation", "placeChanges:releaseBatch", { batchId: prepared.batch_id, verdicts: prepared.sample.map((s, i) => ({ serial: s.serial, verdict: i === 0 ? "wrong" : "right" })), note: "" });
    } catch (error) {
      if (!/changed after it was shown/.test(String(error))) throw error;
    }
  }
  assert.ok(result, "a batch released");
  // the change marked wrong is not released: it returns to its lane as open,
  // with the lead's verdict recorded, and the message counts it (round 3, b1)
  const wrongSerial = prepared.sample[0].serial;
  assert.equal(result.released, prepared.count - 1);
  assert.equal(result.returned, 1);
  assert.deepEqual(result.returned_serials, [wrongSerial]);
  assert.equal(result.message, `Released ${prepared.count - 1} change${prepared.count - 1 === 1 ? "" : "s"}; 1 marked wrong returned to the queue`);
  assert.deepEqual([...result.serials].sort(), prepared.pinned.map((p) => p.serial).filter((s) => s !== wrongSerial).sort());
  assert.ok(mine.slice(1).filter((s) => s !== wrongSerial).every((s) => result.serials.includes(s)));
  const returned = await call("kit-lead", "query", "placeChanges:record", { serial: wrongSerial });
  assert.equal(returned.events.at(-1).action, "returned");
  assert.match(returned.events.at(-1).note, /marked wrong in the sample/);
  assert.deepEqual(changeRecordRefusals(returned), []);
  const again = await call("kit-lead", "mutation", "placeChanges:releaseBatch", { batchId: prepared.batch_id, verdicts: [], note: "" });
  assert.equal(again.repeated, true);
  assert.equal(again.bundle_id, result.bundle_id);
  const bundle = await call("kit-lead", "query", "placeChanges:releaseBundle", { bundleId: result.bundle_id });
  const { dir } = materialiseBundle(bundle);
  const report = powExportVerify(dir);
  assert.equal(report.valid, true, JSON.stringify(report.errors));
  const record = await call("kit-lead", "query", "placeChanges:record", { serial: result.serials[0] });
  assert.equal(record.events.at(-1).batch.batch_id, prepared.batch_id);
  assert.deepEqual(changeRecordRefusals(record), []);
});

test("b4: lane 2 is released one by one and lane 3 waits for the lead's one-by-one decision", { skip }, async () => {
  const placeKey = osmKey();
  await propose("kit-ra", { placeKey, proposal: [entry("tradition", "buddhist")] });
  const two = await propose("kit-reviewer", { placeKey, proposal: [entry("tradition", "hindu")] });
  await call("kit-lead", "mutation", "placeChanges:decide", { serial: two.serial, outcome: "accepted", note: "" });
  const done = await call("kit-lead", "mutation", "placeChanges:release", { serial: two.serial, note: "" });
  assert.equal(done.released, 1);
  const three = await propose("kit-ra", { placeKey: osmKey(), proposal: [entry("name", "Hall", "kept as a sacred site, do not publish")] });
  assert.equal(three.lane, 3);
  await assert.rejects(call("kit-reviewer", "mutation", "placeChanges:decide", { serial: three.serial, outcome: "accepted", note: "" }), /lane 3 \(restricted\)/);
  await assert.rejects(call("kit-lead", "mutation", "placeChanges:release", { serial: three.serial, note: "" }), /only an accepted change is released/);
  const q = await call("kit-reviewer", "query", "placeChanges:queue", { lane: 3, state: "open" });
  const item = q.items.find((i) => i.serial === three.serial);
  assert.match(item.blocked.reason, /decided by the lead one by one/);
  const lead = await call("kit-lead", "query", "placeChanges:queue", { lane: 3, state: "open" });
  assert.equal(lead.items.find((i) => i.serial === three.serial).blocked, null);
});

test("b5: one action corrects a released change by restoring the values it replaced", { skip }, async () => {
  const placeKey = osmKey();
  const { serial } = await propose("kit-ra", { placeKey, proposal: [{ ...entry("tradition", "muslim"), was: "unknown" }] });
  await call("kit-reviewer", "mutation", "placeChanges:decide", { serial, outcome: "accepted", note: "" });
  await call("kit-lead", "mutation", "placeChanges:release", { serial, note: "" });
  const fix = await call("kit-reviewer", "mutation", "placeChanges:correct", { clientSubmissionId: sid(), serial, basis: "the released value was a mistake" });
  assert.equal(fix.corrects, serial);
  const change = await changeOf(fix.serial, placeKey);
  assert.equal(change.state, "open");
  assert.equal(change.corrects, serial);
  assert.equal(change.base_version, `v${serial}`);
  assert.deepEqual(change.proposal.map((p) => [p.facet, p.value]), [["tradition", "unknown"]]);
  const open = await propose("kit-ra", { placeKey: osmKey(), proposal: [entry("tradition", "christian")] });
  await assert.rejects(call("kit-ra", "mutation", "placeChanges:correct", { clientSubmissionId: sid(), serial: open.serial, basis: "x y z" }), /only a released change is corrected/);
});

test("lane c's contract: the import proposes open changes only, as the service role, repeat-safe, with status and withdrawal", { skip }, async () => {
  const batch = `kit-import-${randomUUID().slice(0, 8)}`;
  const claim = { record_ref: `synthetic:${batch}:row-1`, release: "synthetic-2026-12", licence: "CC BY 4.0", attribution: "Synthetic source for tests", verbatim: { name: "Fixture Import Chapel", denomination: "Methodist" } };
  const rows = [
    { clientRowId: "r1", placeKey: "new", placeLabel: "Fixture Import Chapel", countryCode: "NZ", location: { lat: -45.1 - Math.random() * 0.1, lon: 170.2 }, nearbyKnown: [], proposal: [entry("tradition", "christian", "source lists it as Methodist")], sourceClaim: claim },
    { clientRowId: "r2", placeKey: "new", placeLabel: "Fixture Import Temple", countryCode: "NZ", proposal: [entry("tradition", "hindu", "source lists it as a mandir")], sourceClaim: { ...claim, record_ref: `synthetic:${batch}:row-2`, licence: "" } },
  ];
  await assert.rejects(call("kit-ra", "mutation", "placeChanges:proposeFromImport", { importBatchId: batch, rows }), /role does not permit/);
  const first = await call("kit-service", "mutation", "placeChanges:proposeFromImport", { importBatchId: batch, rows });
  assert.equal(first.results.length, 2);
  assert.ok(first.results.every((r) => r.repeated === false));
  const again = await call("kit-service", "mutation", "placeChanges:proposeFromImport", { importBatchId: batch, rows });
  assert.deepEqual(again.results.map((r) => r.serial), first.results.map((r) => r.serial));
  assert.ok(again.results.every((r) => r.repeated));
  const record = await call("kit-service", "query", "placeChanges:record", { serial: first.results[0].serial });
  assert.equal(record.author.kind, "import");
  assert.deepEqual(record.source_claim.verbatim, claim.verbatim);
  assert.equal(record.source_claim.source_record.licence, "CC BY 4.0");
  assert.deepEqual(errors(record, schema), []);
  assert.equal(record.checklist.find((c) => c.check === "C1").result, "pass");
  const noLicence = await call("kit-service", "query", "placeChanges:record", { serial: first.results[1].serial });
  assert.equal(noLicence.checklist.find((c) => c.check === "C1").result, "fail");
  // the service cannot decide or release
  await assert.rejects(call("kit-service", "mutation", "placeChanges:decide", { serial: first.results[0].serial, outcome: "accepted", note: "" }), /role does not permit/);
  await assert.rejects(call("kit-service", "mutation", "placeChanges:release", { serial: first.results[0].serial, note: "" }), /role does not permit/);
  const status = await call("kit-service", "query", "placeChanges:importStatus", { importBatchId: batch });
  assert.equal(status.total, 2);
  assert.equal(status.by_state.open, 2);
  const w = await call("kit-service", "mutation", "placeChanges:withdrawImport", { importBatchId: batch });
  assert.equal(w.withdrawn, 2);
  assert.equal((await call("kit-service", "query", "placeChanges:importStatus", { importBatchId: batch })).by_state.withdrawn, 2);
});

test("lane c's counts: each contributor's proposed, accepted and declined, from the change records; a contributor reads only their own row", { skip }, async () => {
  const before = (await call("kit-ra", "query", "placeChanges:contributorCounts", {})).contributors;
  assert.equal(before.length, 1);
  const raKey = await key("kit-ra");
  assert.equal(before[0].pseudonym, raKey);
  const acc = await accepted();
  const dec = await propose("kit-ra", { placeKey: osmKey(), proposal: [entry("tradition", "taoist")] });
  await call("kit-reviewer", "mutation", "placeChanges:decide", { serial: dec.serial, outcome: "declined", note: "the sign reads otherwise" });
  const after = (await call("kit-ra", "query", "placeChanges:contributorCounts", {})).contributors[0];
  // other test files propose as the same account in parallel, so at least
  assert.ok(after.proposed >= before[0].proposed + 2);
  assert.ok(after.accepted >= before[0].accepted + 1);
  assert.ok(after.declined >= before[0].declined + 1);
  const all = (await call("kit-reviewer", "query", "placeChanges:contributorCounts", {})).contributors;
  assert.ok(all.length >= 2);
  assert.ok(all.every((c) => /^contributor-[0-9a-f]{6}$/.test(c.pseudonym)), "pseudonyms only");
  void acc;
});

test("b2: c8 and c9 also screen the place label and the source's verbatim claim, imports included", { skip }, async () => {
  const labelled = await propose("kit-ra", { placeKey: "new", placeLabel: "Hall, call +64 21 555 0199", location: { lat: -45.9 - Math.random() * 0.1, lon: 170.3 }, countryCode: "NZ", nearbyKnown: [], proposal: [entry("tradition", "christian")] });
  assert.equal(labelled.lane, 3);
  const batch = `kit-screen-${randomUUID().slice(0, 8)}`;
  const claim = { record_ref: `synthetic:${batch}`, release: "synthetic-2026-12", licence: "CC BY 4.0", attribution: "Synthetic source for tests", verbatim: { name: "Fixture Chapel", note: "a private residence now; do not publish" } };
  const { results } = await call("kit-service", "mutation", "placeChanges:proposeFromImport", { importBatchId: batch, rows: [{ clientRowId: "r1", placeKey: "new", placeLabel: "Fixture Chapel", countryCode: "NZ", proposal: [entry("tradition", "christian", "source lists a chapel")], sourceClaim: claim }] });
  const record = await call("kit-service", "query", "placeChanges:record", { serial: results[0].serial });
  assert.equal(record.checklist.find((c) => c.check === "C9").result, "flag");
  const status = await call("kit-service", "query", "placeChanges:importStatus", { importBatchId: batch });
  assert.equal(status.changes[0].lane, 3);
});

test("b3: the candidate layer gives a contributor no restricted task, and a reviewer sees it marked", { skip }, async () => {
  const ra = await call("kit-ra", "query", "placeChanges:candidates", {});
  const rv = await call("kit-reviewer", "query", "placeChanges:candidates", {});
  assert.equal(ra.some((c) => c.place_key === "task:kit-fx-nz-105"), false);
  const seen = rv.find((c) => c.place_key === "task:kit-fx-nz-105");
  assert.ok(seen);
  assert.equal(seen.restricted, true);
  assert.ok(ra.some((c) => c.place_key === "task:kit-fx-us-004"));
});


// ---- round 2 repairs ---------------------------------------------------------

test("p1: an import from a source the lead signed off, every check passing, enters the lead's lane-1 batch without a reviewer, through the sample, and is released as not yet reviewed; an ra change still needs a reviewer; a flagged import stays out", { skip }, async () => {
  const source = `kit-signed-${randomUUID().slice(0, 8)}`;
  const batch = `kit-import-${source}`;
  // each label is the source's own name field (round 5, b1)
  const claim = (row, name = `Fixture ${row}`) => ({ record_ref: `${source}:2026-12:${row}`, release: "synthetic-2026-12", licence: "CC BY 4.0 https://creativecommons.org/licenses/by/4.0/", attribution: "Synthetic Survey (fixture)", verbatim: { name } });
  const here = () => ({ lat: -44.5 - Math.random() * 0.3, lon: 169.5 + Math.random() * 0.3 });
  const rows = [
    { clientRowId: "clean", placeKey: "new", placeLabel: "Fixture Signed Chapel", countryCode: "NZ", location: here(), nearbyKnown: [], proposal: [entry("tradition", "christian", "the source lists a chapel")], sourceClaim: claim("clean", "Fixture Signed Chapel") },
    // a plausible duplicate (an openstreetmap object within 50 m): flagged, so lane 2
    { clientRowId: "flagged", placeKey: "new", placeLabel: "Fixture Signed Hall", countryCode: "NZ", location: here(), nearbyKnown: ["osm:n4242"], proposal: [entry("tradition", "christian", "the source lists a hall")], sourceClaim: claim("flagged", "Fixture Signed Hall") },
    // c4 not checked (no edition compared): not every check passes, so not on the rules
    { clientRowId: "unchecked", placeKey: "new", placeLabel: "Fixture Signed Room", countryCode: "NZ", location: here(), proposal: [entry("tradition", "christian", "the source lists a room")], sourceClaim: claim("unchecked", "Fixture Signed Room") },
  ];
  const { results } = await call("kit-service", "mutation", "placeChanges:proposeFromImport", { importBatchId: batch, rows });
  const serialOf = Object.fromEntries(results.map((r) => [r.clientRowId, r.serial]));
  // before the sign-off the import waits for a reviewer, as every change does
  let q = await call("kit-lead", "query", "placeChanges:queue", { state: "accepted" });
  const before = q.counts.batch;
  assert.equal(typeof before.waiting, "number");
  const listed = (await call("kit-lead", "query", "placeChanges:importSources", {})).sources.find((s) => s.source === source);
  assert.equal(listed.open, 3);
  assert.equal(listed.clean, 1);
  assert.equal(listed.signed_off, null);
  // only the lead signs off, once, naming the licence and attribution
  await assert.rejects(call("kit-reviewer", "mutation", "placeChanges:signOffSource", { source, licence: listed.licence, attribution: listed.attribution, note: "" }), /role does not permit/);
  const signed = await call("kit-lead", "mutation", "placeChanges:signOffSource", { source, licence: listed.licence, attribution: listed.attribution, note: "licence read" });
  assert.equal(signed.repeated, false);
  assert.equal((await call("kit-lead", "mutation", "placeChanges:signOffSource", { source, licence: listed.licence, attribution: listed.attribution, note: "" })).repeated, true);
  assert.ok((await call("kit-lead", "query", "placeChanges:importSources", {})).sources.find((s) => s.source === source).signed_off);
  // an ra change in lane 1 is not taken until a reviewer accepts it
  const ra = await propose("kit-ra", { placeKey: osmKey(), proposal: [entry("tradition", "sikh")] });
  q = await call("kit-lead", "query", "placeChanges:queue", { state: "accepted" });
  assert.ok(q.counts.batch.on_rules >= 1, "the clean import is counted for the batch");
  // the batch takes the clean import on the rules; never the flagged or the unchecked one, nor the unaccepted ra change
  let result;
  let prepared;
  for (let attempt = 0; attempt < 4 && !result; attempt += 1) {
    prepared = await call("kit-lead", "mutation", "placeChanges:prepareBatch", { lane: 1 });
    const pinned = prepared.pinned.map((p) => p.serial);
    if (!pinned.includes(serialOf.clean)) break;
    assert.equal(prepared.pinned.find((p) => p.serial === serialOf.clean).on_rules, true);
    assert.ok(!pinned.includes(serialOf.flagged) && !pinned.includes(serialOf.unchecked) && !pinned.includes(ra.serial));
    assert.equal(prepared.sample.length, Math.min(20, prepared.count), "the same random sample of about twenty");
    try {
      result = await call("kit-lead", "mutation", "placeChanges:releaseBatch", { batchId: prepared.batch_id, verdicts: prepared.sample.map((s) => ({ serial: s.serial, verdict: "right" })), note: "" });
    } catch (error) {
      if (!/changed after it was shown/.test(String(error))) throw error;
    }
  }
  // another test file's batch may release it first; either way it is released on the rules
  const record = await call("kit-lead", "query", "placeChanges:record", { serial: serialOf.clean });
  assert.equal(record.events.map((e) => e.action).join(" "), "opened accepted released", "released by the lead's batch with no reviewer's acceptance");
  assert.ok(record.events.every((e) => e.actor_role !== "reviewer"));
  assert.match(record.events[1].note, /accepted on the rules in batch .*signed off by the lead/);
  assert.deepEqual(changeRecordRefusals(record), []);
  assert.deepEqual(errors(record, schema), []);
  // read through the import's status, not the queue, which lists the oldest 500 of a lane
  const status = (await call("kit-lead", "query", "placeChanges:importStatus", { importBatchId: batch })).changes;
  const stateOf = (row) => status.find((c) => c.client_row_id === row);
  assert.deepEqual([stateOf("flagged").state, stateOf("flagged").lane], ["open", 2], "the flagged import stays in lane 2, open");
  assert.equal(stateOf("unchecked").state, "open", "the unchecked import stays open for a reviewer");
  if (result) assert.ok(result.on_rules >= 1);
  // whichever batch released it, its bundle carries it as not yet reviewed and pow export verify passes
  const bundle = await call("kit-lead", "query", "placeChanges:releaseBundle", { bundleId: record.links.export_batch_id });
  const row = bundle.files.find((f) => f.filename === "place_changes.jsonl").text.trim().split("\n").map((l) => JSON.parse(l)).find((r) => r.change_serial === serialOf.clean);
  assert.equal(row.review_state, "not yet reviewed");
  assert.equal(row.decision.outcome, "accepted");
  const { dir } = materialiseBundle(bundle);
  const report = powExportVerify(dir);
  assert.equal(report.valid, true, JSON.stringify(report.errors));
  // a change a reviewer accepted one by one is released as reviewed
  const acc = await accepted();
  await call("kit-lead", "mutation", "placeChanges:release", { serial: acc, note: "" });
  const reviewed = (await call("kit-lead", "query", "placeChanges:history", { placeKey: (await call("kit-lead", "query", "placeChanges:record", { serial: acc })).place.site_id })).entries.find((e) => e.serial === acc);
  assert.equal(reviewed.review_state, "reviewed");
});

test("p3: releasing one change leaves another open change on the same place acceptable when it proposes another facet; one on the same facet is not", { skip }, async () => {
  const placeKey = osmKey();
  const tradition = await propose("kit-ra", { placeKey, proposal: [entry("tradition", "buddhist")] });
  const use = await propose("kit-lead", { placeKey, proposal: [entry("worship_use", "in_use", "services listed on the noticeboard")] });
  const again = await propose("kit-reviewer", { placeKey, proposal: [entry("tradition", "hindu", "the sign reads mandir")] });
  await call("kit-reviewer", "mutation", "placeChanges:decide", { serial: tradition.serial, outcome: "accepted", note: "" });
  await call("kit-lead", "mutation", "placeChanges:release", { serial: tradition.serial, note: "" });
  // the worship-use change was drafted on v0, but the release changed only the tradition
  const useNow = await changeOf(use.serial, placeKey);
  assert.equal(useNow.blocked, null);
  await call("kit-reviewer", "mutation", "placeChanges:decide", { serial: use.serial, outcome: "accepted", note: "" });
  const done = await call("kit-lead", "mutation", "placeChanges:release", { serial: use.serial, note: "" });
  assert.equal(done.released, 1);
  // the second tradition change met a release of the same facet: not acceptable, and says why
  const { changes } = await call("kit-lead", "query", "placeChanges:forPlace", { placeKey });
  const stale = changes.find((c) => c.serial === again.serial);
  assert.match(stale.blocked.reason, /later release .* changed the tradition it proposes/);
  await assert.rejects(call("kit-lead", "mutation", "placeChanges:decide", { serial: again.serial, outcome: "accepted", note: "" }), /changed the tradition/);
});

test("p4: a proposed value identical to the current value is refused before it is saved, with the reason", { skip }, async () => {
  const placeKey = osmKey();
  await assert.rejects(propose("kit-ra", { placeKey, proposal: [{ ...entry("tradition", "christian"), was: "christian" }] }), /proposed tradition is the same as the current value \(christian\)/);
  await assert.rejects(propose("kit-ra", { placeKey, proposal: [{ ...entry("name", "St Mary's "), was: "st mary's" }] }), /same as the current value/);
  const fine = await propose("kit-ra", { placeKey, proposal: [{ ...entry("tradition", "muslim"), was: "christian" }] });
  assert.equal(fine.lane, 1);
});

test("p7: a change accepted after its author revised it counts as accepted after revision; the revision links to the change it replaces", { skip }, async () => {
  const before = (await call("kit-ra", "query", "placeChanges:contributorCounts", {})).contributors[0];
  const placeKey = osmKey();
  const first = await propose("kit-ra", { placeKey, basis: "", proposal: [entry("tradition", "jewish")] });
  assert.equal(first.lane, null);
  const revised = await propose("kit-ra", { placeKey, revises: first.serial, proposal: [entry("tradition", "jewish", "the synagogue's own page")] });
  assert.equal(revised.revises, first.serial);
  assert.equal(revised.withdrawn, first.serial);
  const old = await call("kit-ra", "query", "placeChanges:record", { serial: first.serial });
  assert.equal(old.events.at(-1).action, "withdrawn");
  assert.match(old.events.at(-1).note, new RegExp(`revised as change ${revised.serial}`));
  await assert.rejects(propose("kit-reviewer", { placeKey, revises: revised.serial, proposal: [entry("tradition", "jewish", "x y z")] }), /not your open change/);
  await call("kit-reviewer", "mutation", "placeChanges:decide", { serial: revised.serial, outcome: "accepted", note: "" });
  const after = (await call("kit-ra", "query", "placeChanges:contributorCounts", {})).contributors[0];
  assert.ok(after.accepted_after_revision >= before.accepted_after_revision + 1);
});
