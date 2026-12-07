// closure repairs against the local backend: a released lane-3 change as
// another contributor reads it (b5), a change on a place released at a
// generalised location stays in lane 3 (b6), the overlay leaves out tasks in
// a draft batch (b7), a contact detail in an import's source claim sends it
// to lane 3 (b3), and the revision of an unreleased nomination (n1). needs
// the kit's backend (POW_KIT_CLOUD, loopback only).
import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { KEYS_PATH, runKitFunction } from "../lib/backend.mjs";
import { loadOrCreateKeys, mintToken } from "../lib/issuer.mjs";
import { assertLocalBackend } from "../lib/local-switch.mjs";
import { confirmingCall } from "../lib/names.mjs";

const cloud = process.env.POW_KIT_CLOUD;
const skip = !cloud ? "no local backend (POW_KIT_CLOUD unset)" : false;
const keys = loadOrCreateKeys(KEYS_PATH);
const tokens = Object.fromEntries(["kit-ra", "kit-reviewer", "kit-lead", "kit-service"].map((s) => [s, mintToken(keys, s)]));
const userKeys = {};

async function raw(who, kind, path, args) {
  assertLocalBackend(cloud);
  const res = await fetch(`${cloud}/api/${kind}`, { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${tokens[who]}` }, body: JSON.stringify({ path, args, format: "json" }) });
  const text = await res.text();
  let body;
  try { body = JSON.parse(text); } catch { throw new Error(`backend answered ${res.status} with ${text.slice(0, 500)}`); }
  if (body.status === "success") return body.value;
  const message = String(body.errorMessage ?? body.message ?? "");
  throw new Error(/Uncaught Error: ([^\n]+)/.exec(message)?.[1] || message);
}
async function key(who) {
  userKeys[who] ??= (await raw(who, "query", "placeChanges:session", {})).user_key;
  return userKeys[who];
}
const call = confirmingCall(async (who, kind, path, args) => {
  if (kind === "mutation" && !("expectedUserKey" in args)) args = { expectedUserKey: await key(who), ...args };
  return raw(who, kind, path, args);
});
const sid = () => `cl-${randomUUID().replace(/-/g, "")}`;
// inland canterbury, away from the other tests' points
const here = () => ({ lat: -43.4 - Math.random() * 0.3, lon: 171.6 + Math.random() * 0.3 });
const entry = (facet, value, reason = "the noticeboard says so") => ({ facet, value, reason });

async function releasedRestricted() {
  // a reviewer's new place on a sacred site (c9): lane 3, released by the lead at 1 km
  const at = here();
  const made = await call("kit-reviewer", "mutation", "placeChanges:propose", { clientSubmissionId: sid(), placeKey: "new", placeLabel: "Closure chapel", location: at, nearbyKnown: [], baseVersion: "v0", basis: "the hall stands on a sacred site, the kaumatua told us", proposal: [entry("tradition", "christian", "a cross on the gable, says the kaumatua")] });
  assert.equal(made.lane, 3);
  const done = await call("kit-lead", "mutation", "placeChanges:decideLane3", { serial: made.serial, action: "release", precision: "1km", reason: "a public chapel" });
  assert.equal(done.state, "released");
  return { serial: made.serial, placeKey: `change:${made.serial}`, at };
}

test("closure b5: another contributor reads a released lane-3 change as its bundle shows it; a reviewer reads it whole", { skip }, async () => {
  const r = await releasedRestricted();
  const asRa = (await call("kit-ra", "query", "placeChanges:forPlace", { placeKey: r.placeKey })).changes.find((c) => c.serial === r.serial);
  assert.equal(asRa.place_label, null);
  assert.equal(asRa.basis, null);
  assert.equal(asRa.location, null);
  assert.ok(asRa.proposal.every((p) => p.reason === undefined));
  assert.equal(asRa.decision.note, null);
  assert.ok(!JSON.stringify(asRa).includes("kaumatua"), JSON.stringify(asRa));
  assert.ok(!JSON.stringify(asRa).includes("Closure chapel"));
  const hist = (await call("kit-ra", "query", "placeChanges:history", { placeKey: r.placeKey })).entries.find((e) => e.serial === r.serial);
  assert.ok(!JSON.stringify(hist).includes("kaumatua") && !JSON.stringify(hist).includes("Closure chapel"), JSON.stringify(hist));
  const asReviewer = (await call("kit-reviewer", "query", "placeChanges:forPlace", { placeKey: r.placeKey })).changes.find((c) => c.serial === r.serial);
  assert.equal(asReviewer.place_label, "Closure chapel");
  assert.match(asReviewer.basis, /kaumatua/);
});

test("closure b6: a correction of a place released at a generalised location stays in lane 3", { skip }, async () => {
  const r = await releasedRestricted();
  const fixed = await call("kit-ra", "mutation", "placeChanges:correct", { clientSubmissionId: sid(), serial: r.serial, basis: "visited the chapel", proposal: [entry("tradition", "christian", "the board reads Anglican")] });
  const row = (await call("kit-reviewer", "query", "placeChanges:forPlace", { placeKey: r.placeKey })).changes.find((c) => c.serial === fixed.serial);
  assert.equal(row.lane, 3);
  assert.equal(row.checklist.find((c) => c.check === "C9").result, "flag");
  // so it is never pinned in a lane-1 or lane-2 batch, and only the lead releases it, generalised
  await assert.rejects(call("kit-reviewer", "mutation", "placeChanges:decide", { serial: fixed.serial, outcome: "accepted", note: "" }), /lane 3/);
});

test("closure r1: a contributor's correction of a generalised place carries the generalised location, no label and no restored values", { skip }, async () => {
  const r = await releasedRestricted();
  const fixed = await call("kit-ra", "mutation", "placeChanges:correct", { clientSubmissionId: sid(), serial: r.serial, basis: "visited the chapel", proposal: [entry("tradition", "christian", "the board reads Anglican")] });
  const mine = (await call("kit-ra", "query", "placeChanges:forPlace", { placeKey: r.placeKey })).changes.find((c) => c.serial === fixed.serial);
  assert.equal(mine.mine, true);
  assert.equal(mine.place_label, null);
  assert.deepEqual(mine.location, { lat: Math.round(r.at.lat * 100) / 100, lon: Math.round(r.at.lon * 100) / 100 });
  assert.ok(!JSON.stringify(mine).includes("Closure chapel"), JSON.stringify(mine));
  assert.ok(!JSON.stringify(mine).includes(String(r.at.lat)), JSON.stringify(mine));
  // restoring the withheld values is refused, before any other reason
  await assert.rejects(call("kit-ra", "mutation", "placeChanges:correct", { clientSubmissionId: sid(), serial: r.serial, basis: "the old values were right" }), /generalised location/);
});

test("closure b7: a task in a draft batch is in no contributor's overlay; a reviewer still sees it", { skip }, async () => {
  const at = here();
  const taskId = `kit-draft-${randomUUID().slice(0, 8)}`;
  runKitFunction("draftTask", { taskId, lat: at.lat, lon: at.lon });
  const keyOf = `task:${taskId}`;
  const ra = await call("kit-ra", "query", "placeChanges:candidates", {});
  assert.ok(!ra.some((c) => c.place_key === keyOf), "a draft batch's task reached a contributor");
  const reviewer = await call("kit-reviewer", "query", "placeChanges:candidates", {});
  assert.ok(reviewer.some((c) => c.place_key === keyOf));
});

test("closure b3: an email address in an import's attribution sends it to lane 3", { skip }, async () => {
  const claim = { record_ref: `closure-src:2026-12:${randomUUID().slice(0, 6)}`, release: "2026-12", licence: "CC BY 4.0", attribution: "Compiled by warden@example.org", verbatim: { name: "Closure import chapel", kind: "chapel" } };
  const { results } = await call("kit-service", "mutation", "placeChanges:proposeFromImport", { importBatchId: `closure-${randomUUID().slice(0, 8)}`, rows: [{ clientRowId: "row-0", placeKey: "new", placeLabel: "Closure import chapel", countryCode: "NZ", location: here(), nearbyKnown: [], proposal: [entry("tradition", "christian", "the source lists a chapel")], sourceClaim: claim }] });
  const row = (await call("kit-reviewer", "query", "placeChanges:forPlace", { placeKey: `change:${results[0].serial}` })).changes[0];
  assert.equal(row.checklist.find((c) => c.check === "C8").result, "flag");
  assert.equal(row.lane, 3);
});

test("closure n1: a contributor revises their own nomination before it is released", { skip }, async () => {
  const first = await call("kit-ra", "mutation", "placeChanges:propose", { clientSubmissionId: sid(), placeKey: "new", placeLabel: "Closure nomination", location: here(), nearbyKnown: [], baseVersion: "v0", basis: "visited", proposal: [entry("tradition", "christian")] });
  const again = await call("kit-ra", "mutation", "placeChanges:propose", { clientSubmissionId: sid(), placeKey: `change:${first.serial}`, placeLabel: "Closure nomination", location: here(), nearbyKnown: [], baseVersion: "v0", basis: "visited again", proposal: [entry("tradition", "christian", "the sign reads chapel")], revises: first.serial });
  assert.equal(again.withdrawn, first.serial);
  assert.equal(again.place_key, `change:${again.serial}`);
  const old = (await call("kit-ra", "query", "placeChanges:forPlace", { placeKey: `change:${first.serial}` })).changes.find((c) => c.serial === first.serial);
  assert.equal(old.state, "withdrawn");
});
