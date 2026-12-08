// round 4, lane g: c3 against the country outlines and the identifier's
// country taken from the outline (g2, g3), against the local backend. needs
// the kit's backend (POW_KIT_CLOUD, loopback only).
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { registerHooks } from "node:module";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { KEYS_PATH } from "../lib/backend.mjs";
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
const { checkPlaceId } = await import("../../../convex/lib/placeIdentifier.ts");

const cloud = process.env.POW_KIT_CLOUD;
const skip = !cloud ? "no local backend (POW_KIT_CLOUD unset)" : false;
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
  let body;
  try {
    body = JSON.parse(text);
  } catch {
    throw new Error(`${res.status} ${text.slice(0, 300)}`);
  }
  if (body.status === "success") return body.value;
  throw new Error(/Uncaught Error: ([^\n]*)/.exec(body.errorMessage || "")?.[1] || body.errorMessage || `${res.status} ${text.slice(0, 300)}`);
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
const sid = () => `lg-${randomUUID().replace(/-/g, "")}`;
const entry = (facet, value, reason = "the sign at the gate") => ({ facet, value, reason });
// a few metres of jitter, so a rerun on the same backend is not within 50 m of the last
const jitter = () => (Math.random() - 0.5) * 0.004;
const at = (p) => ({ lat: p.lat + jitter(), lon: p.lon + jitter() });
async function proposeNew(label, location, countryCode) {
  return call("kit-ra", "mutation", "placeChanges:propose", { clientSubmissionId: sid(), placeKey: "new", placeLabel: label, location, ...(countryCode ? { countryCode } : {}), nearbyKnown: [], baseVersion: "v0", basis: "visited", proposal: [entry("tradition", "christian")] });
}
// the reviewer's view of the change, which carries each check's note
async function c3Of(serial) {
  const place = await call("kit-reviewer", "query", "placeChanges:forPlace", { placeKey: `change:${serial}` });
  const change = place.changes.find((c) => c.serial === serial);
  assert.ok(change, `change ${serial} is on its place`);
  return change.checklist.find((c) => c.check === "C3");
}
async function acceptAndRelease(serial, overrides) {
  await call("kit-reviewer", "mutation", "placeChanges:decide", { serial, outcome: "accepted", note: "", ...(overrides ? { overrides } : {}) });
  return call("kit-lead", "mutation", "placeChanges:release", { serial, note: "" });
}

// one point in each pilot country, each sent with no country, as a nomination is
const PILOT = [
  ["NZ", "Christchurch", { lat: -43.5309, lon: 172.6365 }],
  ["FR", "Paris", { lat: 48.853, lon: 2.3499 }],
  ["FR", "Strasbourg", { lat: 48.5819, lon: 7.751 }],
  ["MX", "Monterrey", { lat: 25.6866, lon: -100.3161 }],
  ["MX", "Tijuana", { lat: 32.5149, lon: -117.0382 }],
  ["BR", "Rio de Janeiro", { lat: -22.901, lon: -43.1773 }],
  ["BS", "Nassau", { lat: 25.0778, lon: -77.3431 }],
  ["VU", "Port Vila", { lat: -17.7404, lon: 168.321 }],
];

test("g3: a new place in each pilot country is minted with the outline's country, sent with no country", { skip }, async () => {
  for (const [code, where, p] of PILOT) {
    const change = await proposeNew(`Synthetic Chapel in ${where}`, at(p));
    const c3 = await c3Of(change.serial);
    assert.equal(c3.result, "pass", `${where}: ${c3.note}`);
    assert.match(c3.note, new RegExp(`registered as ${code}`), where);
    const rel = await acceptAndRelease(change.serial);
    assert.match(rel.place_id, new RegExp(`^${code}-\\d{2}-\\d{2}-\\d{5}$`), `${where}: ${rel.place_id}`);
    assert.equal(checkPlaceId(rel.place_id).ok, true);
  }
});

test("g2 and g3: a stated country across a border fails c3, and an overridden change is still minted with the outline's country", { skip }, async () => {
  const kehl = await proposeNew("Synthetic Chapel in Kehl", at({ lat: 48.5733, lon: 7.8155 }), "FR");
  const c3 = await c3Of(kehl.serial);
  assert.equal(c3.result, "fail");
  assert.match(c3.note, /outside France, in Germany/);
  await assert.rejects(call("kit-reviewer", "mutation", "placeChanges:decide", { serial: kehl.serial, outcome: "accepted", note: "" }), /C3/);
  const rel = await acceptAndRelease(kehl.serial, [{ check: "C3", reason: "the contributor chose the wrong country" }]);
  assert.match(rel.place_id, /^DE-/, "the browser's France is never the identifier's country");
});

test("g3: a point in open sea says before release that it will be registered as ZZ, and only then mints ZZ", { skip }, async () => {
  const sea = await proposeNew("Synthetic Ship Chapel", { lat: -30.5 + jitter(), lon: -140.5 + jitter() });
  const c3 = await c3Of(sea.serial);
  assert.equal(c3.result, "fail");
  assert.match(c3.note, /will be registered as ZZ/);
  await assert.rejects(call("kit-reviewer", "mutation", "placeChanges:decide", { serial: sea.serial, outcome: "accepted", note: "" }), /C3/);
  const rel = await acceptAndRelease(sea.serial, [{ check: "C3", reason: "a chapel aboard a ship at sea" }]);
  assert.match(rel.place_id, /^ZZ-\d{2}-\d{2}-\d{5}$/);
});
