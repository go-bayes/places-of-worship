// regression check, round 4 of the portal climb (row 9 and lane b's report of
// m1/m4 failing in webkit at 375 px in the full run only). the browser test
// proposes the same change as kit-ra on the cathedral each time, with its
// denomination drawn from five by the clock; a person's identical open
// proposal returns the first change (convex/placeChanges.ts, the content
// hash), so a later engine or size can be handed a change an earlier test had
// already had read with the toggle on. this file shows the backend's side:
// the repeat is the first change, and nothing new is sent with the toggle off.
// needs the kit's backend (POW_KIT_CLOUD, loopback only) and its stub model.
import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { KEYS_PATH } from "../lib/backend.mjs";
import { loadOrCreateKeys, mintToken } from "../lib/issuer.mjs";
import { assertLocalBackend } from "../lib/local-switch.mjs";
import { confirmingCall } from "../lib/names.mjs";

const cloud = process.env.POW_KIT_CLOUD;
const stub = process.env.POW_KIT_MODEL_STUB;
const skip = !cloud ? "no local backend (POW_KIT_CLOUD unset)" : !stub ? "no stub model (POW_KIT_MODEL_STUB unset)" : false;
const keys = loadOrCreateKeys(KEYS_PATH);
const userKeys = {};
async function raw(who, kind, path, args) {
  assertLocalBackend(cloud);
  const res = await fetch(`${cloud}/api/${kind}`, { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${mintToken(keys, who)}` }, body: JSON.stringify({ path, args, format: "json" }) });
  const body = await res.json();
  if (body.status !== "success") throw new Error(body.errorMessage);
  return body.value;
}
const call = confirmingCall(callOnce);
async function callOnce(who, kind, path, args) {
  if (kind === "mutation") args = { expectedUserKey: (userKeys[who] ??= (await raw(who, "query", "placeChanges:session", {})).user_key), ...args };
  return raw(who, kind, path, args);
}
const sent = async () => (await (await fetch(`${stub}/log`)).json()).map((e) => e.serial);
const settle = () => new Promise((r) => setTimeout(r, 2500));
const propose = (placeKey, value) => call("kit-ra", "mutation", "placeChanges:propose", { clientSubmissionId: `rg-${randomUUID().replace(/-/g, "")}`, placeKey, placeLabel: "Regression chapel", baseVersion: "v0", basis: "https://example.org/m", proposal: [{ facet: "denomination", value, reason: "parish notice [stub:flag-C4]" }] });

test("row 9 (round 4): with the toggle off a fresh change is never sent; an identical open proposal returns the first change, already read while the toggle was on", { skip }, async () => {
  const place = `osm:n${Math.floor(Math.random() * 1e12) + 1}`;
  await call("kit-reviewer", "mutation", "judgements:setJudging", { placeKey: place, on: true });
  const first = await propose(place, "Methodist");
  for (let i = 0; i < 40 && !(await sent()).includes(first.serial); i++) await new Promise((r) => setTimeout(r, 250));
  assert.equal((await sent()).filter((s) => s === first.serial).length, 1, "read once with the toggle on");
  await call("kit-reviewer", "mutation", "judgements:setJudging", { placeKey: place, on: false });
  // what m1/m4 meets when its clock draws a value an earlier engine or size drew
  const again = await propose(place, "Methodist");
  assert.equal(again.serial, first.serial);
  assert.equal(again.repeated, true);
  // a fresh change with the toggle off is never sent
  const fresh = await propose(place, "Presbyterian");
  assert.notEqual(fresh.serial, first.serial);
  await settle();
  const log = await sent();
  assert.equal(log.filter((s) => s === fresh.serial).length, 0, "nothing is sent with the toggle off");
  assert.equal(log.filter((s) => s === first.serial).length, 1, "the first change is not read again");
});
