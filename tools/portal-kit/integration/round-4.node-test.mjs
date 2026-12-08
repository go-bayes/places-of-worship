// round 4, lane b: lane 3 releases no personal detail, the scale of the first
// batch, c6 against the taxonomy and the "cannot be accepted yet" pages,
// against the local backend. each test names the brief item it proves. needs
// the kit's backend (POW_KIT_CLOUD, loopback only).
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
import { confirmingCall, noDigits } from "../lib/names.mjs";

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
// cell (about 120 m by 310 m), so nothing lies within 50 m of it. the band
// -45.002 to -46.0 and 168.6 to 169.5 (apart from round 3's points) is split
// into five strips of 45 cell columns, one for each suite that draws points
// here (0 the scale release, 1 repair r5, 2 round 4, 3 round 5 b, 4 repair
// r4), so two suites never share a cell; within a strip a run starts at a
// random cell
const SUITE_STRIP = 2; // round 4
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

test("b1: an email in a reason sends the change to lane 3, where the lead may only withhold it, with the reason and the author's remedy", { skip }, async () => {
  const email = `warden.${randomUUID().slice(0, 6)}@example.org`;
  const p = await propose("kit-ra", { placeKey: "new", placeLabel: "Synthetic b1 Email Chapel", countryCode: "NZ", location: here(), nearbyKnown: [], proposal: [entry("tradition", "christian", `the warden confirmed by email, ${email}`)] });
  assert.equal(p.lane, 3);
  const card = (await call("kit-lead", "query", "placeChanges:forPlace", { placeKey: p.place_key })).changes.find((c) => c.serial === p.serial);
  assert.ok(card.withhold_only, "the lead is told release is closed");
  assert.match(card.withhold_only.reason, /personal detail/);
  assert.match(card.withhold_only.remedy, /withdraw it and propose it again without the detail/);
  await assert.rejects(call("kit-lead", "mutation", "placeChanges:decideLane3", { serial: p.serial, action: "release", precision: "10km", reason: "the chapel is public" }), /personal detail[^]*never released/);
  // never in a batch, never through the one-change release
  const prepared = await call("kit-lead", "mutation", "placeChanges:prepareBatch", { lane: 1 }).catch(() => null);
  if (prepared) assert.equal(prepared.pinned.some((x) => x.serial === p.serial), false);
  await assert.rejects(call("kit-lead", "mutation", "placeChanges:release", { serial: p.serial, note: "" }));
  // still open and unreleased; withholding works
  const held = await call("kit-lead", "mutation", "placeChanges:decideLane3", { serial: p.serial, action: "withhold", reason: "a personal email in the reason" });
  assert.equal(held.state, "declined");
  assert.equal(held.bundle_id, null);
});

test("b1: a telephone number in the basis is never released, even when the change was accepted first", { skip }, async () => {
  const p = await propose("kit-ra", { placeKey: "new", placeLabel: "Synthetic b1 Phone Chapel", countryCode: "NZ", location: here(), nearbyKnown: [], basis: "rang the caretaker on +64 21 555 0199", proposal: [entry("tradition", "christian", "the caretaker said so")] });
  assert.equal(p.lane, 3);
  await assert.rejects(call("kit-lead", "mutation", "placeChanges:decideLane3", { serial: p.serial, action: "release", precision: "1km", reason: "public" }), /personal detail/);
  const after = (await call("kit-lead", "query", "placeChanges:forPlace", { placeKey: p.place_key })).changes.find((c) => c.serial === p.serial);
  assert.equal(after.state, "open", "a refused release leaves the change open, not accepted");
});

test("b1: a c9-only change released at a generalised location carries facet values and nothing typed, and the bundle verifies", { skip }, async () => {
  const location = { lat: -44.73214 - Math.random() * 0.01, lon: 169.63671 + Math.random() * 0.01 };
  const exact = `${location.lat.toFixed(5)},${location.lon.toFixed(5)}`;
  const reason = "worship ended; now a private residence";
  const p = await propose("kit-ra", { placeKey: "new", placeLabel: "Synthetic b1 Home Chapel", countryCode: "NZ", location, nearbyKnown: [], basis: "visited the hall and read the notice", proposal: [{ facet: "worship_use", value: "not_in_use", reason, evidence: [`https://www.openstreetmap.org/?mlat=${location.lat}&mlon=${location.lon}#map=19/${exact}`] }] });
  assert.equal(p.lane, 3);
  const card = (await call("kit-lead", "query", "placeChanges:forPlace", { placeKey: p.place_key })).changes.find((c) => c.serial === p.serial);
  assert.equal(card.withhold_only, null, "a c9-only change with a location may be released");
  const done = await call("kit-lead", "mutation", "placeChanges:decideLane3", { serial: p.serial, action: "release", precision: "10km", reason: "the gathering is public; the house is not shown" });
  const { bundle, rows, text } = await bundleOf(done.bundle_id);
  assert.equal(rows.length, 1);
  const row = rows[0];
  assert.deepEqual(row.proposal, [{ facet: "worship_use", value: "not_in_use" }]);
  assert.equal("basis" in row, false);
  // round 4 repair: each check carries its id and result only (and overridden, when overridden); a lane-3 row has no label
  for (const c of row.checklist) assert.deepEqual(Object.keys(c).filter((k) => k !== "overridden").sort(), ["check", "result"]);
  assert.equal(row.place_label, null);
  assert.equal(text.includes("Synthetic b1 Home Chapel"), false, "a lane-3 row carries no name");
  for (const typed of [reason, "visited the hall", String(location.lat), String(location.lon), exact, "the gathering is public"]) assert.equal(text.includes(typed), false, `the bundle carries "${typed}"`);
  const { dir } = materialiseBundle(bundle);
  const report = powExportVerify(dir);
  assert.equal(report.valid, true, JSON.stringify(report.errors));
});

test("b1: an import's verbatim claim and an exact point are absent from a lane-3 row", { skip }, async () => {
  const source = `kit-b1v-${randomUUID().slice(0, 6)}`;
  const location = here();
  const claim = { record_ref: `${source}:2026-12:r1`, release: "2026-12", licence: "CC BY 4.0", attribution: `Synthetic source ${source}`, verbatim: { name: "Synthetic b1 House Church", note: "do not publish; meets in a home", lat: location.lat, lon: location.lon } };
  const { results } = await call("kit-service", "mutation", "placeChanges:proposeFromImport", { importBatchId: `${source}-b`, rows: [{ clientRowId: "r1", placeKey: "new", placeLabel: "Synthetic b1 House Church", countryCode: "NZ", location, nearbyKnown: [], proposal: [entry("tradition", "christian", "the source lists it")], sourceClaim: claim }] });
  const serial = results[0].serial;
  const card = (await call("kit-lead", "query", "placeChanges:forPlace", { placeKey: `change:${serial}` })).changes.find((c) => c.serial === serial);
  assert.equal(card.lane, 3);
  const done = await call("kit-lead", "mutation", "placeChanges:decideLane3", { serial, action: "release", precision: "1km", reason: "public gathering" });
  const { rows, text } = await bundleOf(done.bundle_id);
  assert.deepEqual(Object.keys(rows[0].source_claim).sort(), ["attribution", "licence", "record_ref", "release"]);
  for (const typed of ["do not publish", "the source lists it", String(location.lat), String(location.lon)]) assert.equal(text.includes(typed), false, `the bundle carries "${typed}"`);
});

test("b1: pow export verify refuses a lane-3 row carrying typed text, and any row with a personal detail", async () => {
  const base = { change_serial: 9001, place_key: "change:9001", state: "released", lane: 3, location: { lat: -44.7, lon: 169.6 }, location_precision: "about 10 km (0.1 degree)", proposal: [{ facet: "tradition", value: "christian" }], checklist: [{ check: "C1", result: "pass" }], decision: { outcome: "accepted", by: "contributor-aaaaaa", at: 1, decision_hash: "x" }, release: { by: "contributor-aaaaaa", at: 2, place_version: "v9001", release_hash: "y" }, events: [{ kind: "opened", by: "contributor-bbbbbb", role: "ra", at: 0, event_hash: "a" }, { kind: "accepted", by: "contributor-aaaaaa", role: "pi", at: 1, event_hash: "b" }, { kind: "released", by: "contributor-aaaaaa", role: "pi", at: 2, event_hash: "c" }] };
  const verify = (row) => {
    const built = composePlaceChangeBundle({ bundleId: `kit-b1-verify-${randomUUID().slice(0, 8)}`, countryCode: "NZ", createdAt: 1, frozenAt: 1, rows: [row] });
    return powExportVerify(materialiseBundle({ bundle_id: built.manifest.export_batch_id, files: built.files }).dir);
  };
  const clean = verify(base);
  assert.equal(clean.valid, true, JSON.stringify(clean.errors));
  const cases = [
    ["an email in a reason", { proposal: [{ facet: "tradition", value: "christian", reason: "ring warden@example.org" }] }, /proposal\[\]\.reason/],
    ["a reason in lane 1 (round 4 repair: any lane)", { lane: 1, location_precision: undefined, proposal: [{ facet: "tradition", value: "christian", reason: "the warden said so" }] }, /proposal\[\]\.reason/],
    ["an override reason in lane 2", { lane: 2, location_precision: undefined, checklist: [{ check: "C1", result: "fail", override: { reason: "rang 0215550199" } }] }, /checklist\[\]\.override/],
    ["a label in lane 3", { place_label: "Home fellowship at 14 Kowhai Street" }, /place_label/],
    ["a telephone number in the basis", { basis: "rang +64 21 555 0199" }, /basis/],
    ["an exact coordinate in an evidence link", { proposal: [{ facet: "tradition", value: "christian", evidence: ["https://www.openstreetmap.org/#map=19/-44.73214/169.63671"] }] }, /evidence links/],
    ["the verbatim claim", { source_claim: { licence: "CC BY 4.0", verbatim: { name: "x" } } }, /verbatim/],
    ["a personal detail flagged", { checklist: [{ check: "C8", result: "flag" }] }, /personal detail/],
    ["a personal detail flagged in lane 2", { lane: 2, checklist: [{ check: "C8", result: "flag" }] }, /personal detail/],
  ];
  for (const [what, patch, words] of cases) {
    const report = verify({ ...base, ...patch });
    assert.equal(report.valid, false, `${what} was accepted`);
    assert.match(JSON.stringify(report.errors), words, what);
  }
});

test("b1: a reviewer's override reason holding a personal detail is refused, since lanes 1 and 2 release it", { skip }, async () => {
  const p = await propose("kit-ra", { placeKey: osmKey(), basis: "", proposal: [{ facet: "tradition", value: "christian", reason: "" }] });
  await assert.rejects(call("kit-reviewer", "mutation", "placeChanges:decide", { serial: p.serial, outcome: "accepted", note: "", overrides: [{ check: "C1", reason: "rang the vicar on 021 555 0199" }, { check: "C2", reason: "confirmed by phone" }] }), /override reason of C1 holds a personal detail/);
  const ok = await call("kit-reviewer", "mutation", "placeChanges:decide", { serial: p.serial, outcome: "accepted", note: "", overrides: [{ check: "C1", reason: "the reviewer visited" }, { check: "C2", reason: "the parish website lists it" }] });
  assert.equal(ok.lane ?? 2, 2);
});

test("g3 with b: a new place's card says before release which country its identifier takes, ZZ at sea", { skip }, async () => {
  const land = await propose("kit-ra", { placeKey: "new", placeLabel: "Synthetic g3 Chapel", location: here(), nearbyKnown: [], proposal: [entry("tradition", "christian")] });
  const sea = await propose("kit-ra", { placeKey: "new", placeLabel: "Synthetic g3 Ship Chapel", location: { lat: -30.5 - Math.random() * 0.01, lon: -140.5 }, nearbyKnown: [], proposal: [entry("tradition", "christian")] });
  const card = async (p) => (await call("kit-lead", "query", "placeChanges:forPlace", { placeKey: p.place_key })).changes.find((c) => c.serial === p.serial);
  const a = await card(land);
  assert.equal(a.registers_as.country, "NZ");
  assert.match(a.registers_as.words, /registered as NZ/);
  const b = await card(sea);
  assert.equal(b.registers_as.country, "ZZ");
  assert.match(b.registers_as.words, /registered as ZZ/);
  const edit = (await call("kit-lead", "query", "placeChanges:forPlace", { placeKey: osmKey() })).changes;
  assert.deepEqual(edit, []);
});

// ---- b3: the first batch's scale -------------------------------------------
const median = (xs) => { const s = [...xs].sort((a, b) => a - b); return s[Math.floor((s.length - 1) / 2)]; };
const p90 = (xs) => { const s = [...xs].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.ceil(0.9 * s.length) - 1)]; };
async function timed(n, fn) {
  const ms = [];
  let last;
  for (let i = 0; i < n; i += 1) {
    const t0 = performance.now();
    last = await fn(i);
    ms.push(performance.now() - t0);
  }
  return { median: Math.round(median(ms)), p90: Math.round(p90(ms)), runs: n, last };
}
async function allPages(fn) {
  const items = [];
  let cursor = null;
  let pages = 0;
  do {
    const page = await fn(cursor);
    items.push(...(page.items ?? page.places));
    cursor = page.continue_cursor ?? page.pages?.blocked?.continue_cursor ?? null;
    pages += 1;
    if (pages > 1000) throw new Error("more than 1000 pages");
  } while (cursor);
  return { items, pages };
}

const SCALE = Number(process.env.POW_KIT_SCALE || 5000);
test(`b3: about ${SCALE} open changes across lanes and 3 sources read by index or page, with no fixed cap, each timed`, { skip, timeout: 900000 }, async () => {
  const tag = randomUUID().slice(0, 6);
  const sources = [`kit-b3a-${tag}`, `kit-b3b-${tag}`, `kit-b3c-${tag}`];
  const claims = [];
  for (const [i, source] of sources.entries()) {
    const licence = "CC BY 4.0";
    const attribution = `Synthetic source ${source}`;
    // the first two sources are signed off, so their clean rows ride the rules into lane 1's batch
    if (i < 2) await call("kit-lead", "mutation", "placeChanges:signOffSource", { source, licence, attribution, note: "synthetic scale source" });
    // the label is the source's own name field (round 5, b1)
    claims.push((row, name) => ({ record_ref: `${source}:2026-12:${row}`, release: "2026-12", licence, attribution, verbatim: { name } }));
  }
  const perSource = Math.ceil(SCALE / 3);
  const lanes = { 1: 0, 2: 0, 3: 0 };
  const batches = [];
  const t0 = Date.now();
  for (const [s, claim] of claims.entries()) {
    for (let i = 0; i < perSource; i += 100) {
      const rows = [];
      for (let j = i; j < Math.min(perSource, i + 100); j += 1) {
        // one in ten flagged for a duplicate (lane 2), one in ten sensitive (lane 3)
        const kind = j % 10 === 3 ? 2 : j % 10 === 7 ? 3 : 1;
        // the row number in letters: five digits in a name read as a number pattern (round 5, b1)
        const name = `Synthetic bf chapel ${"abc"[s]}-${noDigits(j)}`;
        rows.push({ clientRowId: `r-${j}`, placeKey: "new", placeLabel: name, countryCode: "NZ", location: here(), nearbyKnown: kind === 2 ? [`osm:n${900000000 + j}`] : [], proposal: [entry("tradition", "christian", kind === 3 ? "the source says do not publish" : "the source lists a chapel")], sourceClaim: claim(`r-${j}`, name) });
        lanes[kind] += 1;
      }
      const batch = `${sources[s]}-${i}`;
      batches.push(batch);
      await call("kit-service", "mutation", "placeChanges:proposeFromImport", { importBatchId: batch, rows });
    }
  }
  const total = perSource * 3;
  const proposeMs = Date.now() - t0;
  const timings = {};
  try {
    // the candidate layer pages through every open new place with no cap
    timings.candidates = await timed(5, () => allPages((cursor) => call("kit-reviewer", "query", "placeChanges:candidates", { cursor, pageSize: 500 })));
    const mine = timings.candidates.last.items.filter((c) => c.kind === "change" && /^Synthetic bf chapel /.test(c.label) && c.label.includes(``));
    assert.ok(mine.length >= total, `the candidate layer lists ${mine.length} of ${total}`);
    timings.candidates_first_page = await timed(10, () => call("kit-reviewer", "query", "placeChanges:candidates", { cursor: null, pageSize: 200 }));
    // the sources list: each source's open count exact, from the counter rows
    timings.importSources = await timed(10, () => call("kit-lead", "query", "placeChanges:importSources", {}));
    const listed = timings.importSources.last.sources.filter((x) => sources.includes(x.source));
    assert.equal(listed.length, 3);
    for (const x of listed) assert.equal(x.open, perSource, x.source);
    assert.equal(listed.filter((x) => x.signed_off).length, 2);
    // the queue and its counts, and the "cannot be accepted yet" list
    timings.queue = await timed(10, () => call("kit-lead", "query", "placeChanges:queue", { pageSize: 50 }));
    const counts = timings.queue.last.counts;
    assert.ok(counts.open[1] >= lanes[1] && counts.open[2] >= lanes[2] && counts.open[3] >= lanes[3], JSON.stringify({ counts, lanes }));
    timings.queue_lane1_page = await timed(10, () => call("kit-lead", "query", "placeChanges:queue", { lane: 1, state: "open", pageSize: 50 }));
    timings.queue_blocked_page = await timed(10, () => call("kit-lead", "query", "placeChanges:queue", { blocked: true, pageSize: 50 }));
    timings.releasedPlaces = await timed(10, () => allPages((cursor) => call("kit-ra", "query", "placeChanges:releasedPlaces", { cursor, pageSize: 500 })));
    timings.contributorCounts = await timed(10, () => call("kit-reviewer", "query", "placeChanges:contributorCounts", {}));
    const service = timings.contributorCounts.last.contributors.find((c) => c.author_kind === "import");
    assert.ok(service.proposed >= total && service.open >= total, JSON.stringify(service));
    // the lead's batch pins every rule-clean import of the signed-off sources
    timings.prepareBatch = await timed(5, () => call("kit-lead", "mutation", "placeChanges:prepareBatch", { lane: 1 }));
    const pinnedMine = timings.prepareBatch.last.pinned.filter((p) => p.on_rules).length;
    const expected = Math.round((perSource * 2 * 8) / 10);
    assert.ok(pinnedMine >= expected - 2, `pinned ${pinnedMine} on the rules, expected about ${expected}`);
    // round 5 repair (s5): under 500 ms at the 90th centile on the kit, so a ci
    // runner about twice as slow stays under the backend's 1 s limit
    if (!process.env.CI) assert.ok(timings.prepareBatch.p90 < 500, `prepareBatch p90 ${timings.prepareBatch.p90} ms at ${total} open changes (kit limit 500 ms)`);
  } finally {
    // withdraw the scale rows so the later tests' batches stay small
    for (const batch of batches) await call("kit-service", "mutation", "placeChanges:withdrawImport", { importBatchId: batch });
    const table = Object.entries(timings).map(([k, v]) => `${k.padEnd(24)} median ${String(v.median).padStart(6)} ms   p90 ${String(v.p90).padStart(6)} ms   (${v.runs} runs)`);
    const header = `backend at scale: ${total} open changes (lane 1 ${lanes[1]}, lane 2 ${lanes[2]}, lane 3 ${lanes[3]}) from 3 sources, proposed in ${proposeMs} ms`;
    mkdirSync(new URL("../out/", import.meta.url), { recursive: true });
    writeFileSync(new URL("../out/scale-timings.txt", import.meta.url), [header, ...table, ""].join("\n"));
    writeFileSync(new URL("../out/scale-timings.json", import.meta.url), JSON.stringify({ total, lanes, propose_ms: proposeMs, timings: Object.fromEntries(Object.entries(timings).map(([k, v]) => [k, { median_ms: v.median, p90_ms: v.p90, runs: v.runs }])) }, null, 2));
    console.log([header, ...table].join("\n"));
  }
});

test("b3: releasedPlaces pages its registry to the same places as the unpaged read", { skip }, async () => {
  const whole = await call("kit-ra", "query", "placeChanges:releasedPlaces", {});
  const { items, pages } = await allPages((cursor) => call("kit-ra", "query", "placeChanges:releasedPlaces", { cursor, pageSize: 2 }));
  assert.deepEqual(items.map((p) => p.place_id).sort(), whole.places.map((p) => p.place_id).sort());
  if (whole.places.length > 2) assert.ok(pages > 1);
});

test("b3: the candidate layer pages a contributor's own new places and no one else's", { skip }, async () => {
  const p = await propose("kit-ra", { placeKey: "new", placeLabel: `Synthetic b3 own ${randomUUID().slice(0, 6)}`, countryCode: "NZ", location: here(), nearbyKnown: [], proposal: [entry("tradition", "christian")] });
  const other = await propose("kit-reviewer", { placeKey: "new", placeLabel: `Synthetic b3 other ${randomUUID().slice(0, 6)}`, countryCode: "NZ", location: here(), nearbyKnown: [], proposal: [entry("tradition", "christian")] });
  const { items } = await allPages((cursor) => call("kit-ra", "query", "placeChanges:candidates", { cursor, pageSize: 3 }));
  assert.ok(items.some((c) => c.place_key === p.place_key));
  assert.equal(items.some((c) => c.place_key === other.place_key), false);
  const whole = await call("kit-ra", "query", "placeChanges:candidates", {});
  assert.deepEqual(items.map((c) => c.place_key).sort(), whole.map((c) => c.place_key).sort());
});

// ---- b5: "cannot be accepted yet" pages like the queue --------------------
test("b5: the cannot-be-accepted-yet list pages to exactly its count, each item with its reason", { skip }, async () => {
  // a failed check (no reason, no evidence) and a reviewer's own change
  for (let i = 0; i < 3; i += 1) await propose("kit-ra", { placeKey: osmKey(), basis: "", proposal: [{ facet: "tradition", value: "christian", reason: "" }] });
  await propose("kit-reviewer", { placeKey: osmKey(), proposal: [entry("tradition", "hindu")] });
  for (const who of ["kit-lead", "kit-reviewer"]) {
    const { items, pages } = await allPages((cursor) => call(who, "query", "placeChanges:queue", { blocked: true, cursor, pageSize: 2 }));
    const head = await call(who, "query", "placeChanges:queue", { blocked: true, pageSize: 2 });
    assert.equal(items.length, head.counts.open.blocked, `${who}: listed ${items.length}, counted ${head.counts.open.blocked}`);
    assert.equal(new Set(items.map((x) => x.serial)).size, items.length, "no change listed twice");
    assert.ok(pages > 1);
    for (const x of items) assert.ok(x.blocked && x.blocked.reason && x.blocked.remedy, `change ${x.serial} has no reason`);
  }
  await assert.rejects(call("kit-lead", "query", "placeChanges:queue", { blocked: true, lane: 1 }), /name no lane or state/);
});
