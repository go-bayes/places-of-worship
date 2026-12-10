// round 5 repair (s1), against the local backend: an import's label goes out
// on the rules (the lead's lane-1 batch, no reviewer) only when it is the
// source's own published name and passes the rules-label screen. the round-5
// verifier's ten forms never leave without a reviewer's Confirm; ordinary
// church names, a saint's possessive included, still ride the rules. needs the kit's backend (POW_KIT_CLOUD, loopback only).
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
const SUITE_STRIP = 1; // repair r5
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

// the round-4 verifier's five forms and the fable seat's four names (as in convex/lib/placeNames.node-test.mjs)
const NINE = [
  "oh two one, five five five, oh one nine nine",
  "Prayer group at the Tane family's house, 23 Rimu Road, Karori",
  "https://example.org/contact/warden@example.org",
  "rang Mrs Tane at home on 021-555-0188, she lives at 23 Rimu Road",
  "Rev. J. Tane, mob. oh two seven 555 0123, 31 Rimu Rd",
  "Tane family home church, 23 Rimu Road",
  "St Mary (ring Hemi 021 5550 199)",
  "Mrs Tane's garage chapel, 5 Kowhai St",
  "Gospel Hall c/- J. Smith",
];
// letters only: five digits in a name read as a number pattern
const tag = () => randomUUID().replace(/[^a-f]/g, "").slice(0, 6).padEnd(6, "k");
const inBundle = (text, name) => text.includes(name) || text.includes(JSON.stringify(name).slice(1, -1));
async function overlayText() {
  return JSON.stringify(await call("kit-lead", "query", "placeChanges:releasedPlaces", {}));
}

const TEN = [
  "Bible study with Aroha Ngata",
  "Worship at the Ngata residence on Rimu Road, Karori",
  "Prayer meeting at twenty-three Rimu Road",
  "Hope Chapel ０２１ ５５５ ０１９９",
  "Grace Fellowship facebook.com/hemi.tane.5",
  "Sunday worship in the Tanes' sitting room",
  "Hope Chapel, hemi dot tane at gmail dot com",
  "Masjid room ٠٢١٥٥٥٠١٩٩",
  "Karakia at the Tane whānau whare, Rural Delivery 2 Mosgiel",
  "Cell group -45.33260 169.03500",
];
const ORDINARY = ["St Mary's Anglican Church", "Te Hāhi Ratana", "Hope Chapel", "Église Saint-Pierre", "Iglesia de San José", "Mesquita Central"];

test("repair r5 s1: the verifier's ten forms as an import's own source name leave in no lane-1 batch, bundle or overlay without a reviewer's Confirm; six ordinary church names ride the rules", { skip, timeout: 300000 }, async () => {
  assert.equal(TEN.length, 10);
  const source = `kit-rrf-${tag()}`;
  const claimOf = await signedOffSource(source);
  // the ordinary names carry a letter tag, so each run's are new
  const suffix = tag();
  const ordinary = ORDINARY.map((n) => `${n} ${suffix}`);
  const names = [...TEN, ...ordinary];
  const { results } = await call("kit-service", "mutation", "placeChanges:proposeFromImport", { importBatchId: `${source}-b`, rows: names.map((name, j) => ({ clientRowId: `s${j}`, placeKey: "new", placeLabel: name, countryCode: "NZ", location: here(), nearbyKnown: [], proposal: [entry("tradition", "christian", "the source lists it")], sourceClaim: claimOf(`s${j}`, name) })) });
  assert.equal(results.length, names.length);
  const forms = results.slice(0, TEN.length);
  const plain = results.slice(TEN.length);
  for (const [i, r] of forms.entries()) {
    const card = (await call("kit-lead", "query", "placeChanges:forPlace", { placeKey: r.place_key })).changes.find((c) => c.serial === r.serial);
    assert.notEqual(card.lane, 1, `${TEN[i]}: never lane 1`);
    if (card.lane === 2) {
      assert.deepEqual(card.name_to_confirm, [TEN[i]], `${TEN[i]}: the reviewer confirms the name`);
      await assert.rejects(call("kit-reviewer", "mutation", "placeChanges:decide", { serial: r.serial, outcome: "accepted", note: "" }), /Confirm the name first/, TEN[i]);
    }
  }
  for (const [i, r] of plain.entries()) {
    const card = (await call("kit-lead", "query", "placeChanges:forPlace", { placeKey: r.place_key })).changes.find((c) => c.serial === r.serial);
    assert.equal(card.lane, 1, `${ordinary[i]} rides the rules`);
  }
  const { prepared, result } = await releaseLane1();
  for (const r of forms) assert.equal(prepared.pinned.some((p) => p.serial === r.serial), false, `change ${r.serial} pinned in the lane-1 batch`);
  for (const r of plain) assert.ok(prepared.pinned.some((p) => p.serial === r.serial && p.on_rules), `change ${r.serial} pinned on the rules`);
  const { bundle, text } = await bundleOf(result.bundle_id);
  for (const name of TEN) assert.equal(inBundle(text, name), false, `the bundle carries "${name}"`);
  for (const name of ordinary) assert.ok(inBundle(text, name), `the bundle carries "${name}"`);
  assert.equal(powExportVerify(materialiseBundle(bundle).dir).valid, true);
  const overlay = await overlayText();
  for (const name of TEN) assert.equal(inBundle(overlay, name), false, `the overlay carries "${name}"`);
});
