// round 5, lane b: the name route (b1), release in pages (b2) and the
// withdrawal of a sign-off (b4), against the local backend. each test names
// the brief item it proves. needs the kit's backend (POW_KIT_CLOUD, loopback only).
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
const SUITE_STRIP = 3; // round 5 b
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

test("b1: a new place's clean label goes to lane 2, is confirmed as its own step before Accept, and only then is released and published", { skip }, async () => {
  const label = `Synthetic r5 Chapel ${tag()}`;
  const p = await propose("kit-ra", { placeKey: "new", placeLabel: label, countryCode: "NZ", location: here(), nearbyKnown: [], proposal: [entry("tradition", "christian")] });
  assert.equal(p.lane, 2, "a typed label is never lane 1");
  const card = async () => (await call("kit-reviewer", "query", "placeChanges:forPlace", { placeKey: p.place_key })).changes.find((c) => c.serial === p.serial);
  assert.deepEqual((await card()).name_to_confirm, [label]);
  await assert.rejects(call("kit-reviewer", "mutation", "placeChanges:decide", { serial: p.serial, outcome: "accepted", note: "" }), /Confirm the name first/);
  await assert.rejects(call("kit-reviewer", "mutation", "placeChanges:confirmName", { serial: p.serial, names: [`${label} (other)`] }), /names shown have changed/);
  await assert.rejects(call("kit-ra", "mutation", "placeChanges:confirmName", { serial: p.serial, names: [label] }), /./, "the author cannot confirm (nor can an ra)");
  const c = await call("kit-reviewer", "mutation", "placeChanges:confirmName", { serial: p.serial, names: [label] });
  assert.equal(c.confirmed, true);
  const after = await card();
  assert.equal(after.name_to_confirm, null);
  assert.ok(after.name_confirmed?.by);
  await call("kit-reviewer", "mutation", "placeChanges:decide", { serial: p.serial, outcome: "accepted", note: "" });
  const done = await call("kit-lead", "mutation", "placeChanges:release", { serial: p.serial, note: "" });
  const { bundle, rows } = await bundleOf(done.bundle_id);
  assert.equal(rows[0].place_label, label);
  assert.equal(rows[0].lane, 2);
  assert.equal(powExportVerify(materialiseBundle(bundle).dir).valid, true);
  assert.ok((await overlayText()).includes(label), "the overlay shows the confirmed name");
});

test("b1: a name edit on an existing place goes to lane 2 and needs the same confirmation", { skip }, async () => {
  const name = `St Synthetic r5 ${tag()}`;
  const p = await propose("kit-ra", { placeKey: osmKey(), placeLabel: "Shown label", proposal: [entry("name", name)] });
  assert.equal(p.lane, 2);
  await assert.rejects(call("kit-reviewer", "mutation", "placeChanges:decide", { serial: p.serial, outcome: "accepted", note: "" }), /Confirm the name first/);
  await call("kit-reviewer", "mutation", "placeChanges:confirmName", { serial: p.serial, names: [name] });
  await call("kit-reviewer", "mutation", "placeChanges:decide", { serial: p.serial, outcome: "accepted", note: "" });
  const done = await call("kit-lead", "mutation", "placeChanges:release", { serial: p.serial, note: "" });
  const { rows, text } = await bundleOf(done.bundle_id);
  assert.equal(rows[0].place_label, null, "an existing place's label is never published");
  assert.equal(text.includes("Shown label"), false);
  assert.deepEqual(rows[0].proposal.find((x) => x.facet === "name"), { facet: "name", value: name });
});

test("b1: the nine forms as a new place's label, a name edit or an import's label go to lane 3 and reach no bundle and no overlay by any route", { skip, timeout: 300000 }, async () => {
  assert.equal(NINE.length, 9);
  const source = `kit-r5n-${tag()}`;
  const claimOf = await signedOffSource(source);
  const serials = [];
  for (const [i, name] of NINE.entries()) {
    const a = await propose("kit-ra", { placeKey: "new", placeLabel: name, countryCode: "NZ", location: here(), nearbyKnown: [], proposal: [entry("tradition", "christian")] });
    const b = await propose("kit-ra", { placeKey: osmKey(), proposal: [entry("name", name)] });
    // the import's label is the source's own name field, and still screened
    const claim = { ...claimOf(`n${i}`), verbatim: { name } };
    const { results } = await call("kit-service", "mutation", "placeChanges:proposeFromImport", { importBatchId: `${source}-b`, rows: [{ clientRowId: `n${i}`, placeKey: "new", placeLabel: name, countryCode: "NZ", location: here(), nearbyKnown: [], proposal: [entry("tradition", "christian", "the source lists it")], sourceClaim: claim }] });
    for (const [s, placeKey] of [[a.serial, a.place_key], [b.serial, b.place_key], [results[0].serial, results[0].place_key]]) {
      serials.push(s);
      const card = (await call("kit-lead", "query", "placeChanges:forPlace", { placeKey })).changes.find((c) => c.serial === s);
      assert.equal(card.lane, 3, `${name}: change ${s} is in lane 3`);
      assert.equal(card.checklist.find((c) => c.check === "C8").result, "flag", name);
      await assert.rejects(call("kit-reviewer", "mutation", "placeChanges:confirmName", { serial: s, names: [name] }), /lane 3/);
      await assert.rejects(call("kit-reviewer", "mutation", "placeChanges:decide", { serial: s, outcome: "accepted", note: "" }), /./);
      await assert.rejects(call("kit-lead", "mutation", "placeChanges:release", { serial: s, note: "" }), /./);
      await assert.rejects(call("kit-lead", "mutation", "placeChanges:decideLane3", { serial: s, action: "release", precision: "10km", reason: "public" }), /personal detail/);
    }
  }
  // the lane-1 batch takes none of them
  const prepared = await call("kit-lead", "mutation", "placeChanges:prepareBatch", { lane: 1 }).catch(() => null);
  if (prepared) for (const s of serials) assert.equal(prepared.pinned.some((x) => x.serial === s), false, `change ${s} pinned in a lane-1 batch`);
  const overlay = await overlayText();
  for (const name of NINE) assert.equal(inBundle(overlay, name), false, `the overlay carries "${name}"`);
});

test("b1: a rules-only batch publishes an import's label only when it is the source's own name; another label goes to lane 2", { skip, timeout: 300000 }, async () => {
  const source = `kit-r5s-${tag()}`;
  const claimOf = await signedOffSource(source);
  const own = `Synthetic rh Own Chapel ${tag()}`;
  const typed = `Synthetic r5 Typed Chapel ${tag()}`;
  const { results } = await call("kit-service", "mutation", "placeChanges:proposeFromImport", { importBatchId: `${source}-b`, rows: [
    { clientRowId: "own", placeKey: "new", placeLabel: own, countryCode: "NZ", location: here(), nearbyKnown: [], proposal: [entry("tradition", "christian", "the source lists it")], sourceClaim: { ...claimOf("own"), verbatim: { name: own } } },
    { clientRowId: "typed", placeKey: "new", placeLabel: typed, countryCode: "NZ", location: here(), nearbyKnown: [], proposal: [entry("tradition", "christian", "the source lists it")], sourceClaim: { ...claimOf("typed"), verbatim: { name: "Something else" } } },
  ] });
  const [ownSerial, typedSerial] = results.map((r) => r.serial);
  const { prepared, result } = await releaseLane1();
  assert.ok(prepared.pinned.some((x) => x.serial === ownSerial), "the source's own name rides the rules");
  assert.equal(prepared.pinned.some((x) => x.serial === typedSerial), false, "a label that is not the source's goes to lane 2");
  const { bundle, text } = await bundleOf(result.bundle_id);
  assert.ok(text.includes(own));
  assert.equal(text.includes(typed), false);
  assert.equal(powExportVerify(materialiseBundle(bundle).dir).valid, true);
  const card = (await call("kit-reviewer", "query", "placeChanges:forPlace", { placeKey: `change:${typedSerial}` })).changes.find((c) => c.serial === typedSerial);
  assert.equal(card.lane, 2);
  assert.deepEqual(card.name_to_confirm, [typed]);
});

test("b1: a lane-3 place in the signed-in overlay carries its identifier as its label, never a typed name", { skip }, async () => {
  const label = `Synthetic r5 House Fellowship ${tag()}`;
  const p = await propose("kit-ra", { placeKey: "new", placeLabel: label, countryCode: "NZ", location: here(), nearbyKnown: [], proposal: [entry("worship_use", "in_use", "meets in a private residence on Sundays")] });
  assert.equal(p.lane, 3);
  const done = await call("kit-lead", "mutation", "placeChanges:decideLane3", { serial: p.serial, action: "release", precision: "10km", reason: "public gathering" });
  const places = (await call("kit-lead", "query", "placeChanges:releasedPlaces", {})).places;
  const mine = places.find((x) => x.place_id === done.place_id);
  assert.equal(mine.label, done.place_id);
  assert.equal(JSON.stringify(places).includes(label), false);
});

test("b4: the lead withdraws a source's sign-off; a pending batch of that source is refused with the reason, and nothing is released", { skip, timeout: 300000 }, async () => {
  const source = `kit-r5w-${tag()}`;
  const licence = "CC BY 4.0";
  const attribution = `Synthetic source ${source}`;
  await call("kit-lead", "mutation", "placeChanges:signOffSource", { source, licence, attribution, note: "synthetic" });
  const names = [0, 1].map((j) => `Synthetic rh Withdrawn Chapel ${tag()} ${"ab"[j]}`);
  const { results } = await call("kit-service", "mutation", "placeChanges:proposeFromImport", { importBatchId: `${source}-b`, rows: names.map((name, j) => ({ clientRowId: `w${j}`, placeKey: "new", placeLabel: name, countryCode: "NZ", location: here(), nearbyKnown: [], proposal: [entry("tradition", "christian", "the source lists it")], sourceClaim: { record_ref: `${source}:2026-12:w${j}`, release: "2026-12", licence, attribution, verbatim: { name } } })) });
  const serials = results.map((r) => r.serial);
  const prepared = await call("kit-lead", "mutation", "placeChanges:prepareBatch", { lane: 1 });
  for (const s of serials) assert.ok(prepared.pinned.some((p) => p.serial === s && p.on_rules), `change ${s} pinned on the rules`);
  // only the lead withdraws, with a reason
  await assert.rejects(call("kit-reviewer", "mutation", "placeChanges:withdrawSignOff", { source, licence, attribution, reason: "licence doubtful" }), /role does not permit/);
  await assert.rejects(call("kit-lead", "mutation", "placeChanges:withdrawSignOff", { source, licence, attribution, reason: "" }), /needs a reason/);
  const w = await call("kit-lead", "mutation", "placeChanges:withdrawSignOff", { source, licence, attribution, reason: "the licence does not cover reuse" });
  assert.equal(w.withdrawn.reason, "the licence does not cover reuse");
  assert.equal((await call("kit-lead", "mutation", "placeChanges:withdrawSignOff", { source, licence, attribution, reason: "again" })).repeated, true);
  await assert.rejects(
    call("kit-lead", "mutation", "placeChanges:releaseBatch", { batchId: prepared.batch_id, verdicts: prepared.sample.map((s) => ({ serial: s.serial, verdict: "right" })), note: "" }),
    new RegExp(`withdrew the sign-off of source ${source} \\(the licence does not cover reuse\\)\\. Nothing was released`),
  );
  for (const r of results) {
    const card = (await call("kit-lead", "query", "placeChanges:forPlace", { placeKey: r.place_key })).changes.find((c) => c.serial === r.serial);
    assert.equal(card.state, "open", "nothing was released or accepted");
  }
  const listed = (await call("kit-lead", "query", "placeChanges:importSources", {})).sources.find((x) => x.source === source);
  assert.equal(listed.signed_off, null);
  assert.equal(listed.withdrawn.reason, "the licence does not cover reuse");
  // a new batch no longer takes the source's imports on the rules
  const again = await call("kit-lead", "mutation", "placeChanges:prepareBatch", { lane: 1 }).catch(() => ({ pinned: [] }));
  for (const s of serials) assert.equal(again.pinned.some((p) => p.serial === s), false);
  // signing it off afresh makes a new sign-off, and the rules take the imports again
  const re = await call("kit-lead", "mutation", "placeChanges:signOffSource", { source, licence, attribution, note: "licence confirmed" });
  assert.equal(re.repeated, false);
  const third = await call("kit-lead", "mutation", "placeChanges:prepareBatch", { lane: 1 });
  for (const s of serials) assert.ok(third.pinned.some((p) => p.serial === s));
});

test("a1 (backend): a contributor reads their own page: counts with the denominator, today's calendar entry, the display choice, and no standing under twenty contributors", { skip }, async () => {
  const before = await call("kit-ra", "query", "placeChanges:contributorPage", {});
  const p = await propose("kit-ra", { placeKey: osmKey(), proposal: [entry("tradition", "christian")] });
  await call("kit-reviewer", "mutation", "placeChanges:decide", { serial: p.serial, outcome: "accepted", note: "" });
  const page = await call("kit-ra", "query", "placeChanges:contributorPage", {});
  assert.match(page.pseudonym, /^contributor-[0-9a-f]{6}$/);
  assert.equal(page.counts.proposed, before.counts.proposed + 1);
  assert.equal(page.counts.accepted, before.counts.accepted + 1);
  assert.equal(page.counts.decided, page.counts.accepted + page.counts.declined);
  const today = new Date().toISOString().slice(0, 10);
  const day = page.days.find((d) => d.day === today);
  assert.ok(day && day.proposed >= 1 && day.accepted >= 1, JSON.stringify(page.days.slice(-3)));
  assert.ok(page.contributors >= 1 && page.contributors < 20);
  assert.equal(page.standing, null, "standing waits for twenty contributors");
  assert.equal(JSON.stringify(page).includes("contributor-") && JSON.stringify(page).match(/contributor-[0-9a-f]{6}/g).every((x) => x === page.pseudonym), true, "no other person's pseudonym");
  // the display choice is the contributor's own
  assert.equal((await call("kit-ra", "mutation", "placeChanges:setContributorDisplay", { display: "hidden" })).display, "hidden");
  assert.equal((await call("kit-ra", "query", "placeChanges:contributorPage", {})).display, "hidden");
  await call("kit-ra", "mutation", "placeChanges:setContributorDisplay", { display: "shown" });
  await assert.rejects(call(null, "query", "placeChanges:contributorPage", {}), /./, "signed out: refused");
});

test("a1 (backend): a contributor turns sharing off, and back on: from then on another contributor sees their changes as by \"a contributor\", reviewers and the lead still see the pseudonym, the author sees their own, and no other account can change the choice", { skip }, async () => {
  // the author here is the reviewer account (a reviewer may propose), so the
  // kit's contributor account can read as another contributor; then the
  // contributor account is the author, read by the reviewer and the lead
  const rev = await key("kit-reviewer");
  const ra = await key("kit-ra");
  const placeKey = osmKey();
  const p = await propose("kit-reviewer", { placeKey, proposal: [entry("tradition", "christian")] });
  // released, so another contributor can read it
  await call("kit-lead", "mutation", "placeChanges:decide", { serial: p.serial, outcome: "accepted", note: "" });
  await call("kit-lead", "mutation", "placeChanges:release", { serial: p.serial, note: "" });
  const authorFor = async (who, key = placeKey, serial = p.serial) => (await call(who, "query", "placeChanges:forPlace", { placeKey: key })).changes.find((c) => c.serial === serial).author;
  const counted = async (who) => (await call(who, "query", "placeChanges:contributorCounts", {})).contributors.map((c) => c.pseudonym);
  try {
    // on
    assert.equal(await authorFor("kit-ra"), rev);
    // off: the owner's own call
    assert.equal((await call("kit-reviewer", "mutation", "placeChanges:setContributorDisplay", { display: "hidden" })).display, "hidden");
    assert.equal(await authorFor("kit-ra"), "a contributor", "another contributor sees \"a contributor\"");
    assert.equal(JSON.stringify(await call("kit-ra", "query", "placeChanges:forPlace", { placeKey })).includes(rev), false, "the pseudonym is nowhere in another contributor's read of the place");
    assert.equal(await authorFor("kit-lead"), rev, "the lead still sees who made the change");
    assert.equal(await authorFor("kit-reviewer"), rev, "the author still sees their own pseudonym");
    await assert.rejects(call(null, "query", "placeChanges:forPlace", { placeKey }), /./, "signed out: no read names the author");
    // no other account can change it, in either direction
    await assert.rejects(call("kit-ra", "mutation", "placeChanges:setContributorDisplay", { expectedUserKey: rev, display: "shown" }), /./, "a contributor cannot speak for another");
    await assert.rejects(call("kit-lead", "mutation", "placeChanges:setContributorDisplay", { expectedUserKey: rev, display: "shown" }), /./, "nor can the lead");
    await assert.rejects(call(null, "mutation", "placeChanges:setContributorDisplay", { expectedUserKey: rev, display: "shown" }), /./, "nor a signed-out caller");
    assert.equal((await call("kit-reviewer", "query", "placeChanges:contributorPage", {})).display, "hidden");
    // on again
    assert.equal((await call("kit-reviewer", "mutation", "placeChanges:setContributorDisplay", { display: "shown" })).display, "shown");
    assert.equal(await authorFor("kit-ra"), rev, "turned back on, the pseudonym shows again");
    // the contributor account hides: the reviewer and the lead still see it, on cards and in the counts
    const q = osmKey();
    const mine = await propose("kit-ra", { placeKey: q, proposal: [entry("tradition", "christian")] });
    assert.equal((await call("kit-ra", "mutation", "placeChanges:setContributorDisplay", { display: "hidden" })).display, "hidden");
    assert.equal(await authorFor("kit-reviewer", q, mine.serial), ra, "a reviewer still sees who made the change");
    assert.equal(await authorFor("kit-lead", q, mine.serial), ra, "so does the lead");
    assert.ok((await counted("kit-lead")).includes(ra), "and in the contributor counts");
    assert.equal(await authorFor("kit-ra", q, mine.serial), ra, "the author sees their own");
  } finally {
    await call("kit-reviewer", "mutation", "placeChanges:setContributorDisplay", { display: "shown" });
    await call("kit-ra", "mutation", "placeChanges:setContributorDisplay", { display: "shown" });
  }
});

test("a1 (backend): with sharing off, reviewers, the lead and the service account still see the author in a change's record and a place's history, another contributor sees \"a contributor\" in the history, portal work too, and a release bundle frozen from then on carries no pseudonym and verifies; a bundle frozen before keeps it", { skip, timeout: 300000 }, async () => {
  const ra = await key("kit-ra");
  const rev = await key("kit-reviewer");
  // released while sharing is on: its bundle is frozen with the pseudonym
  const before = await accepted();
  const early = await call("kit-lead", "mutation", "placeChanges:release", { serial: before, note: "" });
  const open = await accepted();
  try {
    assert.equal((await call("kit-ra", "mutation", "placeChanges:setContributorDisplay", { display: "hidden" })).display, "hidden");
    // the change's record, as reviewer, lead and service read it: the author is named
    for (const who of ["kit-reviewer", "kit-lead", "kit-service"]) {
      const record = await call(who, "query", "placeChanges:record", { serial: open });
      assert.equal(record.author.contributor_id, ra, who);
      assert.ok(record.events.some((e) => e.action === "opened" && e.actor === ra), who);
    }
    // a place's history with portal work by the author (the kit's portal task there was claimed and submitted by kit-ra)
    const portalOf = async (who) => (await call(who, "query", "placeChanges:history", { placeKey: "osm:w990000111" })).entries.find((e) => e.origin === "portal");
    for (const who of ["kit-reviewer", "kit-lead", "kit-ra"]) {
      assert.ok((await portalOf(who)).events.some((e) => e.kind === "submitted_for_review" && e.by === ra), who + " sees the author in the history");
    }
    // another contributor: the reviewer account as author of a released change, read by the contributor account
    const hidden = await propose("kit-reviewer", { placeKey: osmKey(), proposal: [entry("tradition", "christian")] });
    await call("kit-lead", "mutation", "placeChanges:decide", { serial: hidden.serial, outcome: "accepted", note: "" });
    assert.equal((await call("kit-reviewer", "mutation", "placeChanges:setContributorDisplay", { display: "hidden" })).display, "hidden");
    await call("kit-lead", "mutation", "placeChanges:release", { serial: hidden.serial, note: "" });
    const seen = await call("kit-ra", "query", "placeChanges:history", { placeKey: hidden.place_key });
    const entryOf = seen.entries.find((e) => e.serial === hidden.serial);
    assert.equal(entryOf.author, "a contributor", "another contributor sees \"a contributor\" in the history");
    assert.ok(entryOf.events.some((e) => e.kind === "opened" && e.by === "a contributor"));
    assert.equal(JSON.stringify(seen).includes(rev), false, "the pseudonym is nowhere in another contributor's history");
    assert.equal((await call("kit-lead", "query", "placeChanges:history", { placeKey: hidden.place_key })).entries.find((e) => e.serial === hidden.serial).author, rev, "the lead sees the author");
    // a bundle frozen now names "a contributor", as author and on the author's events, and verifies
    const late = await call("kit-lead", "mutation", "placeChanges:release", { serial: open, note: "" });
    const { bundle, rows, text } = await bundleOf(late.bundle_id);
    const row = rows.find((r) => r.change_serial === open);
    assert.equal(row.author, "a contributor");
    assert.ok(row.events.some((e) => e.kind === "opened" && e.by === "a contributor"));
    assert.ok(row.events.some((e) => e.kind === "accepted" && e.by !== "a contributor"), "the reviewer's decision keeps its name");
    assert.equal(text.includes(ra), false, "the pseudonym is nowhere in the new bundle");
    const verdict = powExportVerify(materialiseBundle(bundle).dir);
    assert.equal(verdict.valid, true, JSON.stringify(verdict.errors));
    // the bundle frozen before is unchanged
    const earlier = await bundleOf(early.bundle_id);
    assert.equal(earlier.rows.find((r) => r.change_serial === before).author, ra, "a bundle frozen before the choice keeps the pseudonym");
  } finally {
    await call("kit-ra", "mutation", "placeChanges:setContributorDisplay", { display: "shown" });
    await call("kit-reviewer", "mutation", "placeChanges:setContributorDisplay", { display: "shown" });
  }
});
