// the change record against the local backend: every write checks the role,
// a repeated proposal returns the first change, a change drafted on an
// earlier version is refused at acceptance, only the lead releases.
// needs the kit's backend: POW_KIT_CLOUD names it (loopback only).
import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { KEYS_PATH } from "../lib/backend.mjs";
import { materialiseBundle, powExportVerify } from "../lib/bundle.mjs";
import { loadOrCreateKeys, mintToken } from "../lib/issuer.mjs";
import { assertLocalBackend } from "../lib/local-switch.mjs";
import { confirmingCall } from "../lib/names.mjs";

const cloud = process.env.POW_KIT_CLOUD;
const skip = !cloud ? "no local backend (POW_KIT_CLOUD unset)" : false;
const keys = loadOrCreateKeys(KEYS_PATH);
const tokens = Object.fromEntries(["kit-ra", "kit-reviewer", "kit-lead", "kit-unlinked"].map((s) => [s, mintToken(keys, s)]));

const userKeys = {};
const call = confirmingCall(callOnce);
async function callOnce(who, kind, path, args) {
  assertLocalBackend(cloud);
  // every proposal and decision names the account that opened it
  if (kind === "mutation" && !("expectedUserKey" in args)) {
    // a caller with no account, or one the backend refuses, names a key it cannot hold
    if (who && who !== "kit-unlinked") userKeys[who] ??= (await raw(who, "query", "placeChanges:session", {})).user_key;
    args = { expectedUserKey: who && userKeys[who] ? userKeys[who] : "contributor-000000", ...args };
  }
  return raw(who, kind, path, args);
}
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
  const res = await fetch(`${cloud}/api/${kind}`, {
    method: "POST",
    headers: { "content-type": "application/json", ...(who ? { authorization: `Bearer ${tokens[who]}` } : {}) },
    body: JSON.stringify({ path, args, format: "json" }),
  });
  // the backend's own message, whatever shape the failure takes
  const text = await res.text();
  let body;
  try { body = JSON.parse(text); } catch { throw new Error(`backend answered ${res.status} with ${text.slice(0, 500) || "an empty body"}`); }
  if (body.status === "success") return body.value;
  const message = String(body.errorMessage ?? body.message ?? "");
  throw new Error(/Uncaught Error: ([^\n]+)/.exec(message)?.[1] || message || `backend answered ${res.status} with ${text.slice(0, 500)}`);
}
const sid = () => `it-${randomUUID().replace(/-/g, "")}`;
const placeKey = () => `osm:n${Math.floor(Math.random() * 1e12) + 1}`;
const tradition = (value) => [{ facet: "tradition", value, reason: "Signboard reads Baptist church" }];

test("a proposal runs the nine rules and records them on the change", { skip }, async () => {
  const key = placeKey();
  const { serial } = await call("kit-ra", "mutation", "placeChanges:propose", { clientSubmissionId: sid(), placeKey: key, baseVersion: "v0", basis: "visited the site", proposal: tradition("christian") });
  const { changes } = await call("kit-reviewer", "query", "placeChanges:forPlace", { placeKey: key });
  const change = changes.find((c) => c.serial === serial);
  assert.deepEqual(change.checklist.map((c) => c.check), ["C1", "C2", "C3", "C4", "C5", "C6", "C7", "C8", "C9"]);
  assert.ok(change.checklist.every((c) => c.result === "pass"));
  assert.equal(change.state, "open");
});

test("every write checks the role on the backend", { skip }, async () => {
  const key = placeKey();
  await assert.rejects(call(null, "mutation", "placeChanges:propose", { clientSubmissionId: sid(), placeKey: key, baseVersion: "v0", basis: "x y z", proposal: tradition("christian") }), /Authentication required/);
  await assert.rejects(call("kit-unlinked", "mutation", "placeChanges:propose", { clientSubmissionId: sid(), placeKey: key, baseVersion: "v0", basis: "x y z", proposal: tradition("christian") }), /not active/);
  const { serial } = await call("kit-ra", "mutation", "placeChanges:propose", { clientSubmissionId: sid(), placeKey: key, baseVersion: "v0", basis: "visited", proposal: tradition("christian") });
  await assert.rejects(call("kit-ra", "mutation", "placeChanges:decide", { serial, outcome: "accepted", note: "" }), /role does not permit/);
  await call("kit-reviewer", "mutation", "placeChanges:decide", { serial, outcome: "accepted", note: "" });
  await assert.rejects(call("kit-ra", "mutation", "placeChanges:release", { serial, note: "" }), /role does not permit/);
  await assert.rejects(call("kit-reviewer", "mutation", "placeChanges:release", { serial, note: "" }), /role does not permit/);
  const released = await call("kit-lead", "mutation", "placeChanges:release", { serial, note: "" });
  assert.equal(released.state, "released");
});

test("a release by the lead ends in a frozen bundle that pow export verify passes", { skip }, async () => {
  const key = placeKey();
  const { serial } = await call("kit-ra", "mutation", "placeChanges:propose", { clientSubmissionId: sid(), placeKey: key, baseVersion: "v0", basis: "visited the site", proposal: tradition("christian") });
  await call("kit-reviewer", "mutation", "placeChanges:decide", { serial, outcome: "accepted", note: "" });
  const released = await call("kit-lead", "mutation", "placeChanges:release", { serial, note: "" });
  assert.match(released.bundle_id, /^place-change-release-/);
  await assert.rejects(call("kit-reviewer", "query", "placeChanges:releaseBundle", { bundleId: released.bundle_id }), /role does not permit/);
  const bundle = await call("kit-lead", "query", "placeChanges:releaseBundle", { bundleId: released.bundle_id });
  assert.equal(bundle.manifest_hash, released.manifest_hash);
  const { dir, manifest } = materialiseBundle(bundle);
  assert.deepEqual(manifest.included_place_change_serials, [serial]);
  const rows = bundle.files.find((f) => f.filename === "place_changes.jsonl").text.trim().split("\n").map((l) => JSON.parse(l));
  assert.equal(rows[0].state, "released");
  assert.equal(JSON.stringify(rows).includes("kit-"), false, "no account subject or user id in the bundle");
  const report = powExportVerify(dir);
  assert.equal(report.valid, true, JSON.stringify(report.errors));
  assert.equal(report.manifest_hash, released.manifest_hash);
});

test("a repeated proposal returns the first change", { skip }, async () => {
  const key = placeKey();
  const args = { clientSubmissionId: sid(), placeKey: key, baseVersion: "v0", basis: "visited", proposal: tradition("muslim") };
  const first = await call("kit-ra", "mutation", "placeChanges:propose", args);
  const again = await call("kit-ra", "mutation", "placeChanges:propose", args);
  const sameContent = await call("kit-ra", "mutation", "placeChanges:propose", { ...args, clientSubmissionId: sid() });
  assert.equal(again.serial, first.serial);
  assert.equal(again.repeated, true);
  assert.equal(sameContent.serial, first.serial);
});

test("a change drafted against an earlier version is refused at acceptance", { skip }, async () => {
  const key = placeKey();
  const a = await call("kit-ra", "mutation", "placeChanges:propose", { clientSubmissionId: sid(), placeKey: key, baseVersion: "v0", basis: "visited", proposal: tradition("christian") });
  const b = await call("kit-lead", "mutation", "placeChanges:propose", { clientSubmissionId: sid(), placeKey: key, baseVersion: "v0", basis: "read the parish site", proposal: tradition("hindu") });
  await call("kit-reviewer", "mutation", "placeChanges:decide", { serial: a.serial, outcome: "accepted", note: "" });
  await call("kit-lead", "mutation", "placeChanges:release", { serial: a.serial, note: "" });
  await assert.rejects(call("kit-reviewer", "mutation", "placeChanges:decide", { serial: b.serial, outcome: "accepted", note: "" }), /drafted against v0, but a later release \(the place is now at v\d+\) changed the tradition it proposes/);
});

test("a failed check blocks acceptance and a lane-3 flag is never released", { skip }, async () => {
  const bad = await call("kit-ra", "mutation", "placeChanges:propose", { clientSubmissionId: sid(), placeKey: placeKey(), baseVersion: "v0", basis: "", proposal: [{ facet: "tradition", value: "christian", reason: "" }] });
  await assert.rejects(call("kit-reviewer", "mutation", "placeChanges:decide", { serial: bad.serial, outcome: "accepted", note: "" }), /failed check/);
  const flagged = await call("kit-ra", "mutation", "placeChanges:propose", { clientSubmissionId: sid(), placeKey: placeKey(), baseVersion: "v0", basis: "the caretaker, email someone@example.org", proposal: tradition("christian") });
  await assert.rejects(call("kit-reviewer", "mutation", "placeChanges:decide", { serial: flagged.serial, outcome: "accepted", note: "" }), /lane 3 \(restricted\)/);
  await assert.rejects(call("kit-lead", "mutation", "placeChanges:release", { serial: flagged.serial, note: "" }), /is open; only an accepted change is released/);
});

test("a contributor sees no other contributor's open change", { skip }, async () => {
  const key = placeKey();
  const { serial } = await call("kit-lead", "mutation", "placeChanges:propose", { clientSubmissionId: sid(), placeKey: key, baseVersion: "v0", basis: "visited", proposal: tradition("sikh") });
  const ra = await call("kit-ra", "query", "placeChanges:forPlace", { placeKey: key });
  assert.equal(ra.changes.some((c) => c.serial === serial), false);
});

test("the candidate list holds the fixture's candidate absent from the tiles and the case with no location", { skip }, async () => {
  const rows = await call("kit-ra", "query", "placeChanges:candidates", {});
  assert.ok(rows.some((r) => r.place_key.startsWith("task:") && r.location));
  assert.ok(rows.some((r) => !r.location));
});
