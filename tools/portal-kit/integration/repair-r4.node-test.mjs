// round 4 repair of the portal climb, through the kit's loopback backend.
// r1: the verifier's personal details, typed by an ra into a reason, the
// basis or an evidence link, by every release route (one change, a lane-1
// batch with a signed-off import, lane 3 at a generalised location, override
// reasons, c6's note): none reaches a bundle, and every bundle that is
// written passes pow export verify. r3: turning judging off cancels readings
// not yet sent and discards one in flight, with no second call. r5: a stated
// uk is gb. r6: the country a new place would take, before it is saved.
// needs POW_KIT_CLOUD (loopback only); r3 needs the stub model.
import assert from "node:assert/strict";
import test, { after } from "node:test";
import { randomUUID } from "node:crypto";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { KEYS_PATH } from "../lib/backend.mjs";
import { loadOrCreateKeys, mintToken } from "../lib/issuer.mjs";
import { assertLocalBackend } from "../lib/local-switch.mjs";
import { materialiseBundle, powExportVerify } from "../lib/bundle.mjs";
import { confirmingCall, noDigits } from "../lib/names.mjs";

const cloud = process.env.POW_KIT_CLOUD;
const stub = process.env.POW_KIT_MODEL_STUB;
const skip = !cloud ? "no local backend (POW_KIT_CLOUD unset)" : false;
const keys = loadOrCreateKeys(KEYS_PATH);
const userKeys = {};
async function rawOnce(who, kind, path, args) {
  assertLocalBackend(cloud);
  const res = await fetch(`${cloud}/api/${kind}`, { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${mintToken(keys, who)}` }, body: JSON.stringify({ path, args, format: "json" }) });
  const body = await res.json();
  if (body.status !== "success") throw new Error(/Uncaught Error: ([^\n]+)/.exec(String(body.errorMessage))?.[1] || String(body.errorMessage));
  return body.value;
}
async function raw(who, kind, path, args) {
  for (let i = 0; ; i++) {
    try { return await rawOnce(who, kind, path, args); } catch (e) { if (i >= 5 || !/Too many writes/.test(String(e.message))) throw e; await new Promise((r) => setTimeout(r, 1500)); }
  }
}
const call = confirmingCall(callOnce);
async function callOnce(who, kind, path, args) {
  if (kind === "mutation") args = { expectedUserKey: (userKeys[who] ??= (await raw(who, "query", "placeChanges:session", {})).user_key), ...args };
  return raw(who, kind, path, args);
}
const attempt = async (fn) => { try { return { ok: true, v: await fn() }; } catch (e) { return { ok: false, err: String(e.message) }; } };
const sid = () => `rr4-${randomUUID().replace(/-/g, "")}`;
const osmKey = () => `osm:n${Math.floor(Math.random() * 1e12) + 1}`;
// a point in New Zealand far from every other test's points: each call a new
// cell (about 120 m by 310 m), so nothing lies within 50 m of it. the band
// -45.002 to -46.0 and 168.6 to 169.5 (apart from round 3's points) is split
// into five strips of 45 cell columns, one for each suite that draws points
// here (0 the scale release, 1 repair r5, 2 round 4, 3 round 5 b, 4 repair
// r4), so two suites never share a cell; within a strip a run starts at a
// random cell
const SUITE_STRIP = 4; // repair r4
const STRIP_CELLS = 900 * 45;
let cellSeq = 0;
const runBase = Math.floor(Math.random() * STRIP_CELLS);
function here() {
  cellSeq += 1;
  const cell = (runBase + cellSeq) % STRIP_CELLS;
  return { lat: -45.002 - (cell % 900) * 0.0011 - Math.random() * 0.0002, lon: 168.6 + (SUITE_STRIP * 45 + Math.floor(cell / 900)) * 0.004 + Math.random() * 0.0002 };
}
// every change these tests leave open is withdrawn at the end, so the other
// files' queues read the kit's state as they expect it
const mine = [];
const importBatches = [];
const propose = async (who, a) => {
  const p = await call(who, "mutation", "placeChanges:propose", { clientSubmissionId: sid(), baseVersion: "v0", basis: "visited the site", ...a });
  mine.push({ who, serial: p.serial });
  return p;
};
after(async () => {
  if (skip) return;
  for (const { who, serial } of mine) await attempt(() => call(who, "mutation", "placeChanges:withdraw", { serial }));
  for (const importBatchId of importBatches) await attempt(() => call("kit-service", "mutation", "placeChanges:withdrawImport", { importBatchId }));
});

// every file of a released bundle, as text, and pow export verify's report
async function bundleText(bundleId) {
  const bundle = await call("kit-lead", "query", "placeChanges:releaseBundle", { bundleId });
  const { dir } = materialiseBundle(bundle);
  let text = "";
  const walk = (d) => { for (const f of readdirSync(d)) { const p = join(d, f); if (statSync(p).isDirectory()) walk(p); else text += readFileSync(p, "utf8"); } };
  walk(dir);
  return { text, report: powExportVerify(dir) };
}
const leaks = (text, det) => [det, encodeURIComponent(det), JSON.stringify(det).slice(1, -1)].filter((n) => text.includes(n));

// the verifier's twelve kinds of detail (round 4), and the two of its import route
const DETAILS = [
  "warden.rr4@example.org", "warden at example dot org", "warden[at]example.org",
  "+64 21 555 0199", "0215550199", "021 5550199", "(04) 499 1234", "021 555 019", "04 499 1234", "(555) 123-4567", "021.555.0199",
  "the vicar lives in the house at 12 Rata Street",
];
const released = [];

test("r1: the verifier's 36 forms (12 details in a reason, the basis or a link): none reaches a bundle, and every bundle verifies", { skip, timeout: 600000 }, async () => {
  const rows = [];
  for (const det of DETAILS) for (const where of ["reason", "basis", "evidence"]) {
    const p = await propose("kit-ra", {
      placeKey: osmKey(),
      basis: where === "basis" ? `rang the caretaker, ${det}` : "read the noticeboard",
      proposal: [{ facet: "tradition", value: "christian", reason: where === "reason" ? `confirmed with the warden, ${det}` : "noticeboard lists services", ...(where === "evidence" ? { evidence: [`https://example.org/contact?who=${encodeURIComponent(det)}`, "https://www.openstreetmap.org/node/1234567890"] } : {}) }],
    });
    const row = { det, where, lane: p.lane };
    if (p.lane !== 3) row.accept = (await attempt(() => call("kit-reviewer", "mutation", "placeChanges:decide", { serial: p.serial, outcome: "accepted", note: "" }))).ok;
    const r = p.lane === 3
      ? await attempt(async () => (await call("kit-lead", "mutation", "placeChanges:decideLane3", { serial: p.serial, action: "release", precision: "10km", reason: "public gathering" })).bundle_id)
      : await attempt(async () => (await call("kit-lead", "mutation", "placeChanges:release", { serial: p.serial, note: "" })).bundle_id);
    row.released = r.ok;
    if (r.ok) {
      const { text, report } = await bundleText(r.v);
      row.leaked = leaks(text, det);
      row.verify = report.valid;
      released.push(r.v);
    }
    rows.push(row);
  }
  assert.equal(rows.length, 36);
  for (const row of rows) {
    if (row.released) {
      assert.deepEqual(row.leaked, [], `${row.det} in the ${row.where} reached a bundle`);
      assert.equal(row.verify, true, `the bundle of ${row.det} in the ${row.where} failed pow export verify`);
    }
  }
  // the detail in a reason or the basis stays on the backend: the reviewer reads it
  const c = rows.filter((r) => r.released).length;
  console.log(`r1: ${c} of 36 released (the rest held in lane 3 by c8); none carries its detail`);
});

test("r1: typed text c8 passes is not released either: reasons, the basis, notes, override reasons, earlier values and the verbatim claim (structural)", { skip, timeout: 120000 }, async () => {
  // letters only: five digits in a name read as a number pattern (round 5)
  const m = `marker${randomUUID().replace(/[^a-f]/g, "").slice(0, 8)}`;
  const p = await propose("kit-ra", { placeKey: osmKey(), basis: `basis ${m} visited`, proposal: [{ facet: "tradition", value: "christian", reason: `reason ${m} board`, was: `was ${m}`, evidence: ["https://www.openstreetmap.org/node/1234567890"] }, { facet: "name", value: `St ${m}`, reason: `name reason ${m}` }] });
  // a typed name goes to lane 2, and is confirmed before acceptance (round 5, b1)
  assert.equal(p.lane, 2);
  await call("kit-reviewer", "mutation", "placeChanges:decide", { serial: p.serial, outcome: "accepted", note: `decision note ${m}` });
  const r = await call("kit-lead", "mutation", "placeChanges:release", { serial: p.serial, note: `release note ${m}` });
  const { text, report } = await bundleText(r.bundle_id);
  const found = (text.match(new RegExp(`[^"]*${m}[^"]*`, "g")) ?? []);
  // the place's name is the one typed value published, in lanes 1 and 2, once confirmed
  assert.deepEqual([...new Set(found)], [`St ${m}`]);
  assert.ok(text.includes("https://www.openstreetmap.org/node/1234567890"), "a plain link is kept");
  assert.equal(report.valid, true, JSON.stringify(report.errors));
});

test("r1: a lane-3 release at a generalised location carries no label, no name, no link and no reason", { skip, timeout: 120000 }, async () => {
  for (const where of ["evidence", "label", "name", "reason"]) {
    const loc = here();
    const exact = `${loc.lat.toFixed(5)}, ${loc.lon.toFixed(5)}`;
    const addr = "14 Kowhai Street";
    const det = where === "label" || where === "name" ? `Home fellowship at ${addr} (${exact})` : exact;
    const p = await propose("kit-ra", {
      placeKey: "new", placeLabel: where === "label" ? det : `Rr4 Home Fellowship ${cellSeq}`, location: loc, nearbyKnown: [], basis: "visited",
      proposal: [
        { facet: "worship_use", value: "in_use", reason: where === "reason" ? `meets in a private residence at ${exact}` : "meets in a private residence", ...(where === "evidence" ? { evidence: [`https://www.openstreetmap.org/?mlat=${loc.lat.toFixed(6)}&mlon=${loc.lon.toFixed(6)}#map=19/${loc.lat.toFixed(5)}/${loc.lon.toFixed(5)}`] } : {}) },
        ...(where === "name" ? [{ facet: "name", value: det, reason: "sign" }] : []),
      ],
    });
    assert.equal(p.lane, 3, where);
    // round 5 (b1): an address in a label or a name is a personal detail, so the change is never released
    if (where === "label" || where === "name") {
      await assert.rejects(call("kit-lead", "mutation", "placeChanges:decideLane3", { serial: p.serial, action: "release", precision: "10km", reason: "public gathering" }), /personal detail/);
      continue;
    }
    const done = await call("kit-lead", "mutation", "placeChanges:decideLane3", { serial: p.serial, action: "release", precision: "10km", reason: "public gathering" });
    const { text, report } = await bundleText(done.bundle_id);
    for (const needle of [loc.lat.toFixed(5), loc.lon.toFixed(5), addr, "Rr4 Home Fellowship", "private residence"]) assert.equal(text.includes(needle), false, `${where}: the bundle carries "${needle}"`);
    assert.equal(report.valid, true, JSON.stringify(report.errors));
  }
});

test("r1: a lane-1 batch with a signed-off import releases neither the verbatim claim nor a reason", { skip, timeout: 120000 }, async () => {
  const source = `rr4src-${randomUUID().replace(/[^a-f]/g, "").slice(0, 6)}`;
  const licence = "CC BY 4.0";
  const attribution = `Synthetic source ${source}`;
  await call("kit-lead", "mutation", "placeChanges:signOffSource", { source, licence, attribution, note: "repair test" });
  const det = "(03) 477 1234";
  const det2 = "0275550123";
  const rows = [0, 1, 2].map((j) => ({ clientRowId: `r${j}`, placeKey: "new", placeLabel: `Rr4 Import Chapel ${j} ${source}`, countryCode: "NZ", location: here(), nearbyKnown: [], proposal: [{ facet: "tradition", value: "christian", reason: `office ${det2}` }], sourceClaim: { record_ref: `${source}:r${j}`, release: "2026-12", licence, attribution, verbatim: { name: `Rr4 Import Chapel ${j}`, contact: det } } }));
  importBatches.push(`${source}-b`, `${source}-c`);
  const { results } = await call("kit-service", "mutation", "placeChanges:proposeFromImport", { importBatchId: `${source}-b`, rows });
  assert.equal(results.length, 3);
  // c8 now reads the claim's telephone number and the reason's: the imports wait in lane 3, outside any batch
  for (const r of results) {
    const card = (await call("kit-lead", "query", "placeChanges:forPlace", { placeKey: r.place_key })).changes.find((c) => c.serial === r.serial);
    assert.equal(card.lane, 3);
  }
  // a clean import from the same source goes through the batch, carrying its licence and attribution only
  const clean = { clientRowId: "clean", placeKey: "new", placeLabel: noDigits(`Rr4 Clean Chapel ${source}`), countryCode: "NZ", location: here(), nearbyKnown: [], proposal: [{ facet: "tradition", value: "christian", reason: "the directory lists it (row 41)" }], sourceClaim: { record_ref: `${source}:clean`, release: "2026-12", licence, attribution, verbatim: { name: noDigits(`Rr4 Clean Chapel ${source}`), note: "listed under the 1960 parish" } } };
  const out = await call("kit-service", "mutation", "placeChanges:proposeFromImport", { importBatchId: `${source}-c`, rows: [clean] });
  let bundleId = null;
  for (let a = 0; a < 4 && !bundleId; a++) {
    const prep = await call("kit-lead", "mutation", "placeChanges:prepareBatch", { lane: 1 });
    const r = await attempt(() => call("kit-lead", "mutation", "placeChanges:releaseBatch", { batchId: prep.batch_id, verdicts: prep.sample.map((s) => ({ serial: s.serial, verdict: "right" })), note: "" }));
    if (r.ok) bundleId = r.v.bundle_id;
    else if (!/changed after/.test(r.err)) throw new Error(r.err);
  }
  assert.ok(bundleId, "the batch was released");
  const { text, report } = await bundleText(bundleId);
  assert.ok(text.includes(`"change_serial":${out.results[0].serial}`), "the clean import is in the batch");
  for (const needle of [det, det2, "the directory lists it", "listed under the 1960 parish", "verbatim"]) assert.equal(text.includes(needle), false, `the batch carries "${needle}"`);
  assert.ok(text.includes(attribution));
  assert.equal(report.valid, true, JSON.stringify(report.errors));
});

test("r1: override reasons and c6's note are not released", { skip, timeout: 120000 }, async () => {
  for (const det of ["0215550199", "(04) 499 1234", "the reviewer visited on Sunday"]) {
    const p = await propose("kit-ra", { placeKey: osmKey(), basis: "", proposal: [{ facet: "tradition", value: "christian", reason: "" }] });
    const d = await attempt(() => call("kit-reviewer", "mutation", "placeChanges:decide", { serial: p.serial, outcome: "accepted", note: "", overrides: [{ check: "C1", reason: `confirmed: ${det}` }, { check: "C2", reason: `confirmed: ${det}` }] }));
    if (!d.ok) { assert.match(d.err, /personal detail/); continue; }
    const r = await call("kit-lead", "mutation", "placeChanges:release", { serial: p.serial, note: "" });
    const { text, report } = await bundleText(r.bundle_id);
    assert.deepEqual(leaks(text, det), [], det);
    assert.ok(text.includes('"overridden":true'));
    assert.equal(report.valid, true, JSON.stringify(report.errors));
  }
  const typed = "Anglican, by the hall";
  const p = await propose("kit-ra", { placeKey: osmKey(), proposal: [{ facet: "denomination", value: typed, reason: "noticeboard https://example.org/n" }] });
  await call("kit-reviewer", "mutation", "placeChanges:decide", { serial: p.serial, outcome: "accepted", note: "", overrides: [{ check: "C6", reason: "the board says so" }] });
  const r = await call("kit-lead", "mutation", "placeChanges:release", { serial: p.serial, note: "" });
  const { text, report } = await bundleText(r.bundle_id);
  assert.equal(text.includes(typed), false, "the typed denomination is published as its hash");
  assert.ok(text.includes('"value_hash"'));
  assert.equal(report.valid, true, JSON.stringify(report.errors));
});

const sent = async () => (await (await fetch(`${stub}/log`)).json()).map((e) => e.serial);
const until = async (fn, ms = 10000) => { const end = Date.now() + ms; while (Date.now() < end) { if (await fn()) return true; await new Promise((r) => setTimeout(r, 150)); } return false; };
const readingOf = async (placeKey, serial) => (await call("kit-reviewer", "query", "judgements:forPlace", { placeKey })).readings.filter((r) => r.serial === serial);
const slow = (place, n) => propose("kit-ra", { placeKey: place, proposal: [{ facet: "tradition", value: "christian", reason: `board ${n} [stub:slow]` }] });

test("r3: turning judging off cancels the readings not yet sent", { skip: skip || (!stub && "no stub model"), timeout: 60000 }, async () => {
  const place = osmKey();
  const changes = [await slow(place, 1), await slow(place, 2), await slow(place, 3)];
  await new Promise((r) => setTimeout(r, 1500));
  for (const c of changes) assert.equal((await sent()).includes(c.serial), false, "nothing is sent before the toggle is on");
  await call("kit-reviewer", "mutation", "judgements:setJudging", { placeKey: place, on: true });
  // the first reading goes out and waits 2.5 s for its answer; turn judging off then
  assert.ok(await until(async () => (await sent()).some((s) => changes.some((c) => c.serial === s))), "a reading was sent");
  await call("kit-reviewer", "mutation", "judgements:setJudging", { placeKey: place, on: false });
  await new Promise((r) => setTimeout(r, 5000));
  const log = await sent();
  const count = changes.map((c) => log.filter((s) => s === c.serial).length);
  assert.equal(count.reduce((a, b) => a + b, 0), 1, `one reading in flight, the others cancelled: ${count}`);
  const inFlight = changes[count.indexOf(1)];
  const readings = await readingOf(place, inFlight.serial);
  assert.deepEqual(readings.map((r) => r.status), ["discarded"]);
  const card = (await call("kit-reviewer", "query", "placeChanges:forPlace", { placeKey: place })).changes.find((c) => c.serial === inFlight.serial);
  assert.equal((card.checklist ?? []).some((c) => c.model), false, "nothing of the discarded answer is applied");
});

test("r3: a reading in flight when judging goes off and on again is discarded, with no second call", { skip: skip || (!stub && "no stub model"), timeout: 60000 }, async () => {
  const place = osmKey();
  await call("kit-reviewer", "mutation", "judgements:setJudging", { placeKey: place, on: true });
  const c = await slow(place, "flip");
  assert.ok(await until(async () => (await sent()).includes(c.serial)), "the reading was sent");
  await call("kit-reviewer", "mutation", "judgements:setJudging", { placeKey: place, on: false });
  await call("kit-reviewer", "mutation", "judgements:setJudging", { placeKey: place, on: true });
  await new Promise((r) => setTimeout(r, 5000));
  assert.equal((await sent()).filter((s) => s === c.serial).length, 1, "sent once");
  assert.deepEqual((await readingOf(place, c.serial)).map((r) => r.status), ["discarded"]);
  // a later change on the place is read as usual
  const later = await propose("kit-ra", { placeKey: place, proposal: [{ facet: "worship_use", value: "in_use", reason: "board later" }] });
  assert.ok(await until(async () => (await readingOf(place, later.serial)).some((r) => r.status === "read")), "a later change is read");
  await call("kit-reviewer", "mutation", "judgements:setJudging", { placeKey: place, on: false });
});

test("r5: a change stating UK is stored as GB and tested against the outline", { skip }, async () => {
  const p = await propose("kit-ra", { placeKey: "new", placeLabel: `Rr4 London Chapel ${randomUUID().replace(/[^a-f]/g, "").slice(0, 4)}`, countryCode: "uk", location: { lat: 51.5007 + Math.random() * 0.001, lon: -0.1246 }, nearbyKnown: [], proposal: [{ facet: "tradition", value: "christian", reason: "the sign" }] });
  const card = (await call("kit-lead", "query", "placeChanges:forPlace", { placeKey: p.place_key })).changes.find((c) => c.serial === p.serial);
  const c3 = card.checklist.find((c) => c.check === "C3");
  assert.equal(c3.result, "pass");
  assert.match(c3.note ?? "", /outline/);
  assert.equal(card.registers_as.country, "GB");
  await call("kit-reviewer", "mutation", "placeChanges:decide", { serial: p.serial, outcome: "accepted", note: "" });
  const done = await call("kit-lead", "mutation", "placeChanges:release", { serial: p.serial, note: "" });
  assert.match(done.place_id, /^GB-/);
  const { text, report } = await bundleText(done.bundle_id);
  assert.match(text, /"country_code":"GB"/);
  assert.doesNotMatch(text, /"UK"/);
  assert.equal(report.valid, true, JSON.stringify(report.errors));
});

test("r6: before saving, the backend says which country a new place's identifier takes", { skip }, async () => {
  const at = (lat, lon) => call("kit-ra", "query", "placeChanges:registration", { location: { lat, lon } });
  assert.equal((await at(-45.87, 170.5)).country, "NZ");
  assert.equal((await at(51.5007, -0.1246)).country, "GB");
  assert.equal((await at(48.8566, 2.3522)).country, "FR");
  const sea = await at(-30.5, -140.5);
  assert.equal(sea.country, "ZZ");
  assert.match(sea.words, /ZZ/);
});
