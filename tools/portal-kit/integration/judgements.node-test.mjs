// round 4, lane m: the model toggle on one place, against the local backend
// and the kit's stub model (lib/model-stub.mjs). each test names the brief
// item it proves. needs the kit's backend (POW_KIT_CLOUD, loopback only) and
// its stub (POW_KIT_MODEL_STUB).
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { KEYS_PATH, setBackendEnv } from "../lib/backend.mjs";
import { loadOrCreateKeys, mintToken } from "../lib/issuer.mjs";
import { assertLocalBackend } from "../lib/local-switch.mjs";
import { MESSAGES_REPLY_MODEL, STUB_MODEL, STUB_VERSION } from "../lib/model-stub.mjs";
import { createHash } from "node:crypto";
import { confirmingCall } from "../lib/names.mjs";

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith(".") && !/\.(ts|mjs|js|json)$/i.test(specifier)) {
      const candidate = new URL(`${specifier}.ts`, context.parentURL);
      if (existsSync(fileURLToPath(candidate))) return nextResolve(candidate.href, context);
    }
    return nextResolve(specifier, context);
  },
});
const { ANTHROPIC_VERSION, CLAUDE_INSTRUCTION_HASH, INSTRUCTION_HASH } = await import("../../../convex/lib/judgements.ts");
const { changeRecordRefusals } = await import("../../../convex/lib/changeRecord.ts");
const schema = JSON.parse(readFileSync(new URL("../../../schemas/change-record.v1.schema.json", import.meta.url), "utf8"));

const cloud = process.env.POW_KIT_CLOUD;
const stub = process.env.POW_KIT_MODEL_STUB;
const skip = !cloud ? "no local backend (POW_KIT_CLOUD unset)" : !stub ? "no stub model (POW_KIT_MODEL_STUB unset)" : false;
const keys = loadOrCreateKeys(KEYS_PATH);
const tokens = Object.fromEntries(["kit-ra", "kit-reviewer", "kit-lead"].map((s) => [s, mintToken(keys, s)]));
const userKeys = {};

async function raw(who, kind, path, args) {
  assertLocalBackend(cloud);
  const res = await fetch(`${cloud}/api/${kind}`, {
    method: "POST",
    headers: { "content-type": "application/json", ...(who ? { authorization: `Bearer ${tokens[who]}` } : {}) },
    body: JSON.stringify({ path, args, format: "json" }),
  });
  const text = await res.text();
  let body = null;
  try { body = JSON.parse(text); } catch {}
  if (body?.status === "success") return body.value;
  const message = body?.errorMessage ? /Uncaught Error: ([^\n]*)/.exec(body.errorMessage)?.[1] || body.errorMessage : `HTTP ${res.status}: ${text.slice(0, 300)}`;
  throw new Error(message);
}
async function key(who) {
  userKeys[who] ??= (await raw(who, "query", "placeChanges:session", {})).user_key;
  return userKeys[who];
}
const call = confirmingCall(callOnce);
async function callOnce(who, kind, path, args) {
  if (kind === "mutation" && !("expectedUserKey" in args)) args = { expectedUserKey: await key(who), ...args };
  return raw(who, kind, path, args);
}
const sid = () => `lm-${randomUUID().replace(/-/g, "")}`;
const osmKey = () => `osm:n${Math.floor(Math.random() * 1e12) + 1}`;
async function propose(placeKey, reason, basis = "visited the site") {
  return call("kit-ra", "mutation", "placeChanges:propose", { clientSubmissionId: sid(), placeKey, baseVersion: "v0", basis, proposal: [{ facet: "tradition", value: "christian", reason }] });
}
const toggle = (who, placeKey, on) => call(who, "mutation", "judgements:setJudging", { placeKey, on });
const judging = (placeKey) => call("kit-reviewer", "query", "judgements:forPlace", { placeKey });
const sent = async () => (await (await fetch(`${stub}/log`)).json()).map((e) => e.serial);
const changeOf = async (placeKey, serial) => (await call("kit-reviewer", "query", "placeChanges:forPlace", { placeKey })).changes.find((c) => c.serial === serial);
// a reading is on record as "sent" while the model answers, so only one with
// its answer counts
async function readingsFor(placeKey, n, ms = 20000) {
  const until = Date.now() + ms;
  for (;;) {
    const j = await judging(placeKey);
    if (j.readings.filter((r) => r.status !== "sent").length >= n || Date.now() > until) return j;
    await new Promise((r) => setTimeout(r, 250));
  }
}
// a scheduled reading that never comes: wait long enough for one to have run
const settle = () => new Promise((r) => setTimeout(r, 2500));

test("m1: a reviewer turns judging on for one place in one action and off again; the lead may; an ra cannot; the state reads back", { skip }, async () => {
  const place = osmKey();
  await assert.rejects(toggle("kit-ra", place, true), /role does not permit/i);
  assert.equal((await judging(place)).on, false);
  const on = await toggle("kit-reviewer", place, true);
  assert.equal(on.on, true);
  assert.equal(on.configured, true);
  const state = await judging(place);
  assert.equal(state.on, true);
  assert.match(state.by, /^contributor-[0-9a-f]{6}$/);
  assert.equal(state.model, STUB_MODEL);
  assert.equal(state.can_toggle, true);
  assert.equal((await toggle("kit-reviewer", place, false)).on, false);
  assert.equal((await judging(place)).on, false);
  assert.equal((await toggle("kit-lead", place, true)).on, true);
  // an ra reads the state but is offered no toggle
  const ra = await call("kit-ra", "query", "judgements:forPlace", { placeKey: place });
  assert.equal(ra.on, true);
  assert.equal(ra.can_toggle, false);
  assert.deepEqual(ra.readings, []);
  // a tab opened by another account cannot toggle
  await assert.rejects(call("kit-reviewer", "mutation", "judgements:setJudging", { expectedUserKey: await key("kit-lead"), placeKey: place, on: false }), /another account/);
});

test("m2, m3: with the toggle on, an open change is read once by the stub; a change of a place without the toggle is never sent", { skip }, async () => {
  const on = osmKey();
  const off = osmKey();
  const a = await propose(on, "a cross on the gable [stub:flag-C4]");
  const b = await propose(off, "a cross on the gable [stub:flag-C4]");
  assert.equal(a.lane, 1);
  // turning the toggle on reads the open change already there
  assert.equal((await toggle("kit-reviewer", on, true)).queued, 1);
  const j = await readingsFor(on, 1);
  assert.equal(j.readings.length, 1);
  const r = j.readings[0];
  assert.equal(r.serial, a.serial);
  assert.equal(r.status, "read");
  assert.equal(r.model, STUB_MODEL);
  assert.equal(r.version, STUB_VERSION);
  assert.equal(r.instruction_hash, INSTRUCTION_HASH);
  assert.ok(Number.isFinite(r.at));
  // the result sits in c4's entry; nine entries still; lane 1 moved to lane 2
  const ch = await changeOf(on, a.serial);
  assert.equal(ch.checklist.length, 9);
  const c4 = ch.checklist.find((c) => c.check === "C4");
  assert.equal(c4.result, "flag");
  assert.equal(c4.model.name, STUB_MODEL);
  assert.equal(c4.model.version, STUB_VERSION);
  assert.equal(c4.model.instruction_hash, INSTRUCTION_HASH);
  assert.equal(c4.model.rule_result, "pass");
  assert.equal(ch.lane, 2);
  // the change record names the model as what ran c4, and validates
  const rec = await call("kit-reviewer", "query", "placeChanges:record", { serial: a.serial });
  const ran = rec.checklist.find((c) => c.check === "C4").ran_by;
  assert.deepEqual(ran, { kind: "model", name: STUB_MODEL, version: STUB_VERSION, instruction_hash: `sha256:${INSTRUCTION_HASH}` });
  assert.equal(rec.checklist.length, schema.properties.checklist.maxItems);
  assert.deepEqual(changeRecordRefusals(rec), []);
  // the place without the toggle: nothing sent, no reading, lane unchanged
  await settle();
  const log = await sent();
  assert.ok(log.includes(a.serial));
  assert.ok(!log.includes(b.serial), "a change of a place without the toggle reached the model");
  assert.equal((await changeOf(off, b.serial)).checklist.find((c) => c.check === "C4").model, undefined);
  assert.equal((await changeOf(off, b.serial)).lane, 1);
  // read once: toggling off and on again sends nothing new
  await toggle("kit-reviewer", on, false);
  assert.equal((await toggle("kit-reviewer", on, true)).queued, 0);
  await settle();
  assert.equal((await sent()).filter((s) => s === a.serial).length, 1);
  // a change proposed while the toggle is on is read too
  const c = await propose(on, "a bell tower [stub:fail-C2]");
  await readingsFor(on, 2);
  const cc = await changeOf(on, c.serial);
  assert.equal(cc.checklist.find((x) => x.check === "C2").result, "fail");
  assert.equal(cc.lane, null, "a model's failure blocks acceptance as a rule's does");
  assert.ok(cc.blocked === null || /C2/.test(cc.blocked.reason));
  // and a change proposed after the toggle is off is not
  await toggle("kit-reviewer", on, false);
  const d = await propose(on, "a steeple [stub:flag-C4]", "visited again");
  await settle();
  assert.ok(!(await sent()).includes(d.serial), "a change proposed with the toggle off reached the model");
});

test("m2: turning the toggle on and proposing at the same moment still sends each change once", { skip }, async () => {
  const place = osmKey();
  const x = await propose(place, "a cross on the gable");
  await Promise.all([toggle("kit-reviewer", place, true), propose(place, "a bell tower", "seen from the road")]);
  const y = (await call("kit-reviewer", "query", "placeChanges:forPlace", { placeKey: place })).changes.find((c) => c.serial !== x.serial);
  await readingsFor(place, 2);
  await settle();
  const log = await sent();
  assert.equal(log.filter((s) => s === x.serial).length, 1);
  assert.equal(log.filter((s) => s === y.serial).length, 1);
  // pressing on again while it is on schedules nothing
  assert.equal((await toggle("kit-reviewer", place, true)).queued, 0);
});

test("m2: a model cannot pass a check a rule failed, and a reading naming a tenth check is refused whole", { skip }, async () => {
  const place = osmKey();
  const failing = await propose(place, "", "[stub:pass-C2] visited");
  const tenth = await propose(place, "a cross [stub:tenth]", "seen");
  await toggle("kit-reviewer", place, true);
  const j = await readingsFor(place, 2);
  const byS = Object.fromEntries(j.readings.map((r) => [r.serial, r]));
  assert.equal(byS[failing.serial].status, "read");
  const f = await changeOf(place, failing.serial);
  const c2 = f.checklist.find((c) => c.check === "C2");
  assert.equal(c2.result, "fail");
  assert.equal(c2.model.result, "pass");
  assert.equal(f.lane, null);
  assert.equal(byS[tenth.serial].status, "error");
  assert.match(byS[tenth.serial].error, /outside C1 to C9/);
  const t = await changeOf(place, tenth.serial);
  assert.equal(t.checklist.length, 9);
  assert.ok(t.checklist.every((c) => c.model === undefined));
  assert.equal(t.lane, 1);
});

test("m2: a change in lane 3 is never sent to a model; a model's c8 flag moves a change to lane 3", { skip }, async () => {
  const place = osmKey();
  const flagged = await propose(place, "the caretaker is at warden@example.org");
  assert.equal(flagged.lane, 3);
  const c8 = await propose(place, "a cross [stub:flag-C8]", "spoke to a neighbour");
  await toggle("kit-reviewer", place, true);
  await readingsFor(place, 1);
  await settle();
  const log = await sent();
  assert.ok(!log.includes(flagged.serial), "a lane-3 change reached the model");
  const m = await changeOf(place, c8.serial);
  assert.equal(m.checklist.find((c) => c.check === "C8").result, "flag");
  assert.equal(m.lane, 3);
});

test("m3: with no model configured, turning the toggle on reports it and reads nothing", { skip }, async () => {
  const place = osmKey();
  const a = await propose(place, "a cross on the gable");
  setBackendEnv("POW_MODEL_ENDPOINT", null);
  try {
    const before = await judging(place);
    assert.equal(before.configured, false);
    assert.equal(before.model, null);
    assert.match(before.message, /^No model is configured/);
    const res = await toggle("kit-reviewer", place, true);
    assert.equal(res.on, true);
    assert.equal(res.queued, 0);
    assert.match(res.message, /^No model is configured/);
    const b = await propose(place, "a bell");
    await settle();
    const log = await sent();
    assert.ok(!log.includes(a.serial) && !log.includes(b.serial));
    assert.deepEqual((await judging(place)).readings, []);
  } finally {
    setBackendEnv("POW_MODEL_ENDPOINT", `${stub}/judge`);
  }
});

// ---- round 5, lane m: the claude adapter against a loopback server that
// speaks the messages api (lib/model-stub.mjs, POST /v1/messages). the key is
// a throwaway made here; nothing leaves the machine

const entries = async () => (await (await fetch(`${stub}/log`)).json());
const CLAUDE_NAME = "claude-kit-config";
async function withClaude(key, fn) {
  setBackendEnv("POW_MODEL_NAME", CLAUDE_NAME);
  setBackendEnv("POW_MODEL_ENDPOINT", `${stub}/v1/messages`);
  if (key) setBackendEnv("POW_MODEL_KEY", key);
  try {
    return await fn();
  } finally {
    if (key) setBackendEnv("POW_MODEL_KEY", null);
    setBackendEnv("POW_MODEL_NAME", STUB_MODEL);
    setBackendEnv("POW_MODEL_ENDPOINT", `${stub}/judge`);
  }
}

test("m1, m2 (round 5): with a claude model and a key, the toggle reads through the messages api; the name and version come from the reply; the hash is of the instruction sent; lane 3 is never sent", { skip }, async () => {
  const key = `kit-throwaway-${randomUUID()}`;
  await withClaude(key, async () => {
    const place = osmKey();
    const a = await propose(place, "a cross on the gable [stub:flag-C4]");
    const hidden = await propose(place, "the caretaker is at warden@example.org");
    assert.equal(hidden.lane, 3);
    const state = await judging(place);
    assert.equal(state.configured, true);
    assert.equal(state.model, CLAUDE_NAME);
    assert.equal((await toggle("kit-reviewer", place, true)).queued, 1);
    const j = await readingsFor(place, 1);
    await settle();
    // the request: messages api format, the key in its header, the instruction hashed as sent
    const log = (await entries()).filter((e) => e.route === "messages");
    const sentA = log.filter((e) => e.serial === a.serial);
    assert.equal(sentA.length, 1);
    const e = sentA[0];
    assert.equal(e.model, CLAUDE_NAME);
    assert.equal(e.api_key_sha256, createHash("sha256").update(key).digest("hex"));
    assert.equal(e.anthropic_version, ANTHROPIC_VERSION);
    assert.deepEqual(e.keys, ["model", "max_tokens", "system", "tools", "tool_choice", "messages"]);
    assert.equal(e.instruction_hash, CLAUDE_INSTRUCTION_HASH);
    // the stub's log keeps the reason's hash, never its text (closure b3)
    assert.equal(e.change.proposal[0].reason_sha256, createHash("sha256").update("a cross on the gable [stub:flag-C4]").digest("hex"));
    assert.ok(!JSON.stringify(log).includes("a cross on the gable"), "the stub's log holds a change's text");
    assert.ok(!log.some((x) => x.serial === hidden.serial), "a lane-3 change reached the model");
    // the record: the reply's model, not the configured one
    const r = j.readings.find((x) => x.serial === a.serial);
    assert.equal(r.status, "read");
    assert.equal(r.model, MESSAGES_REPLY_MODEL);
    assert.equal(r.version, MESSAGES_REPLY_MODEL);
    assert.equal(r.instruction_hash, CLAUDE_INSTRUCTION_HASH);
    const ch = await changeOf(place, a.serial);
    const c4 = ch.checklist.find((c) => c.check === "C4");
    assert.equal(c4.result, "flag");
    assert.equal(c4.model.name, MESSAGES_REPLY_MODEL);
    assert.equal(c4.model.instruction_hash, CLAUDE_INSTRUCTION_HASH);
    assert.equal(ch.lane, 2);
    const rec = await call("kit-reviewer", "query", "placeChanges:record", { serial: a.serial });
    assert.deepEqual(rec.checklist.find((c) => c.check === "C4").ran_by, { kind: "model", name: MESSAGES_REPLY_MODEL, version: MESSAGES_REPLY_MODEL, instruction_hash: `sha256:${CLAUDE_INSTRUCTION_HASH}` });
    assert.deepEqual(changeRecordRefusals(rec), []);
    // the key is nowhere a reviewer reads
    assert.ok(!JSON.stringify(await judging(place)).includes(key));
    assert.ok(!JSON.stringify(rec).includes(key));
  });
});

test("m1 (round 5): a claude model named without a key is not configured, and nothing is called", { skip }, async () => {
  await withClaude(null, async () => {
    const place = osmKey();
    const a = await propose(place, "a cross on the gable");
    const state = await judging(place);
    assert.equal(state.configured, false);
    assert.match(state.message, /^No model is configured/);
    const res = await toggle("kit-reviewer", place, true);
    assert.equal(res.queued, 0);
    await settle();
    assert.ok(!(await entries()).some((x) => x.serial === a.serial), "a change was sent with no key");
    assert.deepEqual((await judging(place)).readings, []);
  });
});

test("m1 (round 5): a new place's typed location is sent as its country only; a known place's exactly", { skip }, async () => {
  const known = osmKey();
  const at = { lat: -41.28654, lon: 174.77623 };
  const k = await call("kit-ra", "mutation", "placeChanges:propose", { clientSubmissionId: sid(), placeKey: known, location: at, baseVersion: "v0", basis: "visited", proposal: [{ facet: "tradition", value: "christian", reason: "a cross on the gable" }] });
  await toggle("kit-reviewer", known, true);
  await readingsFor(known, 1);
  const sentKnown = (await entries()).filter((x) => x.serial === k.serial);
  assert.equal(sentKnown.length, 1);
  assert.deepEqual(sentKnown[0].change.location, at);
  assert.equal(sentKnown[0].change.location_sent, "exact");
  const lat = -41.2 - Math.random() * 0.05;
  const lon = 174.7 + Math.random() * 0.05;
  const made = await call("kit-ra", "mutation", "placeChanges:propose", { clientSubmissionId: sid(), placeKey: "new", placeLabel: `Lm5 Chapel ${randomUUID().replace(/[^a-f]/g, "").slice(0, 6)}`, location: { lat, lon }, nearbyKnown: [], baseVersion: "v0", basis: "visited", proposal: [{ facet: "tradition", value: "christian", reason: "a cross on the gable" }] });
  assert.notEqual(made.lane, 3);
  const newKey = `change:${made.serial}`;
  await toggle("kit-reviewer", newKey, true);
  await readingsFor(newKey, 1);
  await settle();
  const sentNew = (await entries()).filter((x) => x.serial === made.serial);
  assert.equal(sentNew.length, 1);
  assert.equal(sentNew[0].change.location, null);
  assert.equal(sentNew[0].change.location_sent, "country only");
  // the typed label is not sent until a reviewer confirms it
  assert.equal(sentNew[0].change.place_label_sha256, null);
  assert.ok(!JSON.stringify(sentNew[0].change).includes("Lm5 Chapel"), "a typed name reached the model");
  assert.ok(!JSON.stringify(sentNew[0].change).includes(String(lat).slice(0, 7)), "a typed location reached the model");
});
