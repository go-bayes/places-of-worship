// lane a of the batch-review climb: the batch-review panel against a stub of
// the backend's batch-review functions, on synthetic batches only (no real
// name, place or coordinate). the batch list's counts (a1); the card, its
// evidence rule, tick boxes and settle guard (a2); the optimistic flow, a
// refused save and an offline save sent once after a reload (a3); Later and
// Hold batch, each undone in one action and both in History (a4); History
// newest first with the chain's mark (a5); the sample's refusals (a6); 375
// px, keyboard alone, axe, and the map omitted where coordinates are private
// or a location ground bars tiles (a7). each engine in POW_KIT_ENGINES; the
// page is the kit's own site, so nothing reaches a hosted backend or
// maptiler.
import assert from "node:assert/strict";
import test, { after, before } from "node:test";
import { createRequire } from "node:module";
import { mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { ENGINES, HOSTED, LAPTOP, PHONE, SITE, engineInstalled, launch } from "../lib/browser.mjs";
import { KEYS_PATH } from "../lib/backend.mjs";
import { loadOrCreateKeys, mintToken } from "../lib/issuer.mjs";
import { assertLocalBackend } from "../lib/local-switch.mjs";

const ROOT = process.env.POW_KIT_ROOT || process.cwd();
const OUT = join(ROOT, "tools/portal-kit/out");
mkdirSync(OUT, { recursive: true });
// whether the kit's backend holds the batch-review functions (asked before
// any test is registered: a top-level await between tests lets the run's
// after hook close the browsers early)
const FIXTURE_FILE = join(ROOT, "tools/portal-kit/fixture/batch-review/import.json");
const IMPORT_ENTRY = join(ROOT, "tools/batch-review/import.mjs");
async function backendHasBatchReview() {
  if (process.env.POW_KIT_NO_BACKEND === "1" || !process.env.POW_KIT_CLOUD) return false;
  try {
    const cloud = assertLocalBackend(process.env.POW_KIT_CLOUD);
    const res = await fetch(`${cloud}/api/query`, { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${mintToken(loadOrCreateKeys(KEYS_PATH), "kit-lead")}` }, body: JSON.stringify({ path: "batchReview:listBatches", args: {}, format: "json" }) });
    return (await res.json()).status === "success";
  } catch { return false; }
}
const onBackend = (await backendHasBatchReview()) && existsSync(FIXTURE_FILE) && existsSync(IMPORT_ENTRY) ? false : "needs the kit's backend with the batch-review functions, the import entry and the shared fixture";
let AXE = null;
try { AXE = createRequire(import.meta.url).resolve("axe-core/axe.min.js"); } catch {}
// ---- the panel's rules, without a browser ------------------------------------------
const br = await import(new URL("../../../apps/global/panel/batch-review.js", import.meta.url).href);
test("a2 and a6: the evidence rule, the map rule, the counts and the sign-off's refusals", () => {
  const base = { candidate_ref: "x:1", card_hash: "h", preview_card_digest: "d", group: "needs_you", holds: [], flags: [], card: { kind: "standard", name: "Synthetic", location: { lat: -41.1, lon: 174.1 }, tiles: "allowed", guides: { status: "draft", why: [], how: [], dont: [] }, details: [], links: [] } };
  const plain = br.cardView(base);
  assert.equal(br.evidenceRequired(plain, "yes"), false);
  assert.equal(br.evidenceRequired(plain, "no"), true);
  assert.equal(br.evidenceRequired(plain, "unsure"), true);
  assert.equal(br.evidenceRequired(br.cardView({ ...base, holds: ["uncertain"] }), "yes"), true);
  assert.equal(br.evidenceRequired(br.cardView({ ...base, flags: ["personal_data"] }), "yes"), true);
  assert.equal(br.evidenceRequired(br.cardView({ ...base, needs_evidence_on_yes: true }), "yes"), true, "the backend's rule wins");
  assert.equal(br.evidenceRequired(br.cardView({ ...base, flags: ["personal_data"], needs_evidence_on_yes: false }), "yes"), false);
  // tiles: barred by the location ground only; none where coordinates are private
  assert.equal(br.mapState(plain).tiles, true);
  assert.equal(br.mapState(br.cardView({ ...base, flags: ["personal_data"] })).tiles, true);
  assert.equal(br.mapState(br.cardView({ ...base, flags: ["precise_location_harm"] })).tiles, false);
  assert.equal(br.mapState(br.cardView({ ...base, card: { ...base.card, tiles: "barred" } })).tiles, false);
  const nameOnly = br.cardView({ ...base, card: { kind: "name_only", name: "Synthetic", municipality: "Synthetic Town", guides: base.card.guides, details: [], links: [] } });
  assert.equal(nameOnly.location, null);
  assert.equal(br.mapState(nameOnly).tiles, false);
  assert.equal(br.cardView(base, { policy: { coordinates_withheld: true } }).location, null, "a batch whose coordinates are withheld drops any location the row carries");
  assert.equal(br.cardView(base, { coordinates_withheld: true }).location, null);
  // a licence that needs review never releases
  assert.equal(br.cardView({ ...base, release_on_yes: true, licence: { status: "needs_review", line: "" } }).fullRelease, false);
  assert.equal(br.cardView({ ...base, release_on_yes: true, licence: { status: "accepted", line: "" } }).fullRelease, true);
  assert.deepEqual(br.groupCounts([{ group: "needs_you" }, { group: "ready" }, { group: "ready" }, { group: "other" }]), { needs_you: 1, ready: 2, other: 1 });
  const sample = ["a", "b", "c", "d"].map((r) => ({ candidate_ref: r }));
  const batch = { review_location: "preview", hold: null, licence: { status: "accepted" } };
  // option two for small samples: 4 cards allow none wrong; 20 allow 2
  assert.equal(br.signOffRefusal({ batch, sample, results: { a: "right", b: "right", c: "right", d: "right" } }), null, "none wrong of 4 signs off");
  assert.match(br.signOffRefusal({ batch, sample, results: { a: "right", b: "right", c: "right", d: "wrong" } }), /1 of the 4 sampled cards is wrong; a sample of 4 allows none wrong/);
  const three = ["a", "b", "c"].map((r) => ({ candidate_ref: r }));
  assert.match(br.signOffRefusal({ batch, sample: three, results: { a: "wrong", b: "right", c: "right" } }), /^1 of the 3 sampled cards is wrong;/, "one wrong reads in the singular");
  assert.match(br.signOffRefusal({ batch, sample: three, results: { a: "wrong", b: "wrong", c: "right" } }), /^2 of the 3 sampled cards are wrong;/);
  const twenty = Array.from({ length: 20 }, (_, i) => ({ candidate_ref: `s${i}` }));
  const marks = (wrong) => Object.fromEntries(twenty.map((c, i) => [c.candidate_ref, i < wrong ? "wrong" : "right"]));
  for (const wrong of [0, 1, 2]) assert.equal(br.signOffRefusal({ batch, sample: twenty, results: marks(wrong) }), null, `${wrong} wrong of 20 signs off`);
  assert.match(br.signOffRefusal({ batch, sample: twenty, results: marks(3) }), /3 of the 20 sampled cards are wrong; a sample of 20 allows at most 2 wrong/);
  assert.deepEqual([3, 10, 19, 20].map(br.wrongAllowed), [0, 1, 1, 2]);
  assert.match(br.signOffRefusal({ batch, sample, results: { a: "right" } }), /3 still to mark/);
  assert.match(br.signOffRefusal({ batch: { ...batch, hold: { reason: "a synthetic reason" } }, sample, results: {} }), /held/);
  assert.match(br.signOffRefusal({ batch: { ...batch, licence: { status: "needs_review" } }, sample, results: {} }), /never signed off together/);
  assert.match(br.signOffRefusal({ batch: { ...batch, review_location: "local" }, sample, results: {} }), /local screen/);
  // a11: Later on a Ready card moves it to Needs you until undone, and parked cards sort last there
  assert.equal(br.effectiveGroup({ group: "ready", later: true }), "needs_you");
  assert.equal(br.effectiveGroup({ group: "ready", later: false }), "ready");
  assert.equal(br.effectiveGroup({ group: "other", later: true }), "other");
  const order = br.sortCards([{ seq: 1, group: "needs_you", later: true }, { seq: 2, group: "needs_you" }, { seq: 3, group: "ready", later: true }, { seq: 4, group: "ready" }, { seq: 5, group: "needs_you" }, { seq: 6, group: "other" }]).map((c) => c.seq);
  assert.deepEqual(order, [2, 5, 1, 3, 4, 6]);
  assert.deepEqual(br.groupCounts([{ group: "ready", later: true }, { group: "ready" }]), { needs_you: 1, ready: 1, other: 0 });
  // a14: the settled answer a sample row shows
  const settled = (details, extra = {}) => br.settledText({ ...br.cardView({ ...base, card: { ...base.card, details } }), ...extra });
  assert.equal(settled([{ label: "State", value: "undecided" }, { label: "Worship use", value: "in use" }]), "Settled: in use");
  assert.equal(settled([{ label: "State", value: "unconfirmed" }]), "Settled state: unconfirmed");
  assert.equal(settled([], { decision: "disagreed" }), "Decided here: No");
  // a15: a later answer says what it replaced; hashed check ids never show
  const yes = { kind: "disposition", entry_hash: "h1", payload: { disposition: "agreed" } };
  const no = { kind: "disposition", entry_hash: "h2", payload: { disposition: "disagreed", replaces: "h1" } };
  assert.equal(br.entryWords(no, new Map([["h1", yes]])), "No (was Yes)");
  assert.equal(br.entryWords({ kind: "correction", payload: { by: "h2", supersedes: "h1" } }, new Map([["h1", yes], ["h2", no]])), "Correction: No replaces Yes (entry h2 supersedes entry h1)");
  assert.equal(br.checkWords("chk-0a1b2c3d4e", new Map()), "a check from the card's guide");
  assert.equal(br.checkWords("chk-0a1b2c3d4e", new Map([["chk-0a1b2c3d4e", "Search the name"]])), "Search the name");
  assert.equal(br.checkWords("street_view", new Map()), "street view");
  assert.equal(br.isTransient(new TypeError("Failed to fetch")), true);
  assert.equal(br.isTransient(new Error("backend error 502")), true);
  assert.equal(br.isTransient(new Error("The card hash does not match")), false);
});

const HARNESS = `${SITE}/apps/global/panel/__batch-review-harness.html`;
const HARNESS_HTML = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Batch review (kit)</title>
<link rel="stylesheet" href="../../shared/map-shell.min.css"><link rel="stylesheet" href="panel.css"></head>
<body><main class="map-chrome" style="position:fixed;inset:0"><h1 style="position:absolute;left:-9999px">Kit page</h1><button type="button" id="opener">Batch review</button></main>
<script type="module">
import { openBatchReview } from "./batch-review.js";
window.__open = () => openBatchReview({ call: window.__brCall, userKey: "kit-lead", opener: document.getElementById("opener") });
window.__ready = true;
</script></body></html>`;
const liveAttempts = [];
const browsers = {};
const absent = (engine) => (engineInstalled(engine) ? false : `${engine} is not installed on this machine`);
before(async () => { for (const e of ENGINES) if (!absent(e)) browsers[e] = await launch(e); });
after(async () => {
  for (const b of Object.values(browsers)) await b.close();
  assert.deepEqual(liveAttempts, [], "no request or socket may reach a hosted backend");
});

// ---- the synthetic batches, in lane b's shapes (docs/development/batch-review.md)
// guides as long as a real source's (three checks of two or three lines on a phone), synthetic text
const guides = (i) => ({ status: "draft", why: [`The synthetic source lists it (${i}) as in use at its last observation, with no later record.`, "A synthetic map entry lies 40 m away under a similar name."], how: [{ id: "web", text: "Search the name with the town. A current website or social page with service times from the last year confirms use." }, { id: "street", text: "Look at the street imagery at the point for signage, a noticeboard, or a building in use for worship." }, { id: "chk-0a1b2c3d4e", text: "Check the synthetic movement's own directory of congregations for this name and town." }], dont: ["Business listings alone: they keep closed places and mislabel venues.", "Social pages with no post in the last year, or event pages for a one-off service.", "Street imagery more than a few years old without another check."] });
const card = (i, extra = {}) => ({ kind: "standard", name: `Synthetic Chapel ${i}`, municipality: `Synthetic Town ${String.fromCharCode(64 + i)}`, location: { lat: -40 - i / 100, lon: 170 + i / 100 }, tiles: "allowed", guides: guides(i), details: [{ label: "State", value: "undecided" }, { label: "Worship use", value: i === 6 ? "not in use" : "in use" }, { label: "Built by", value: "the kit's fixture" }], links: [], ...extra });
const row = (seq, group, extra = {}) => ({ seq, group, holds: [], flags: [], needs_evidence_on_yes: false, release_on_yes: false, sample: group === "ready" ? "eligible" : null, decided: null, standing_hash: null, later: false, ...extra });
const FIXTURE = {
  batches: [
    { batch_id: "synth-a batch-01", source_id: "synth-a", label: "synthetic-a", review_location: "preview", hold: null, coordinates_withheld: false, policy: { coordinates_withheld: false, group_signoff_allowed: true, release_allowed: true, licence_status: "accepted" }, licence: { status: "accepted", line: "Synthetic licence, accepted for review" } },
    { batch_id: "synth-local batch-01", source_id: "synth-local", label: "synthetic-local", review_location: "local", hold: null, coordinates_withheld: false, policy: { coordinates_withheld: false, group_signoff_allowed: true, release_allowed: true, licence_status: "accepted" }, licence: { status: "accepted", line: "Synthetic licence" } },
    { batch_id: "synth-private batch-01", source_id: "synth-private", label: "synthetic-private", review_location: "preview", hold: null, coordinates_withheld: true, policy: { coordinates_withheld: true, group_signoff_allowed: true, release_allowed: false, licence_status: "accepted" }, licence: { status: "accepted", line: "Synthetic licence" } },
    { batch_id: "synth-review batch-01", source_id: "synth-review", label: "synthetic-review", review_location: "preview", hold: null, coordinates_withheld: false, policy: { coordinates_withheld: false, group_signoff_allowed: false, release_allowed: false, licence_status: "needs_review" }, licence: { status: "needs_review", line: "Synthetic licence, needs review" } },
  ],
  cards: {
    "synth-a batch-01": [
      { ...row(1, "needs_you", { holds: ["classification_uncertain"], flags: ["classification_uncertain"], needs_evidence_on_yes: true, release_on_yes: true }), card: card(1) },
      { ...row(2, "needs_you"), card: card(2) },
      { ...row(3, "needs_you", { flags: ["precise_location_harm"], needs_evidence_on_yes: true }), card: card(3, { tiles: "barred" }) },
      { ...row(4, "needs_you"), card: card(4) },
      { ...row(5, "ready"), card: card(5) },
      { ...row(6, "ready"), card: card(6) },
      { ...row(7, "other"), card: card(7) },
    ],
    "synth-local batch-01": [{ ...row(1, "needs_you"), card: card(8) }],
    "synth-private batch-01": [{ ...row(1, "needs_you"), card: { kind: "name_only", name: "Synthetic Hall 9", municipality: "Synthetic Municipality", guides: guides(9), details: [], links: [] } }],
    "synth-review batch-01": [{ ...row(1, "ready", { sample: "would_be" }), card: card(10) }, { ...row(2, "ready", { sample: "would_be" }), card: card(11) }],
  },
};
for (const [id, rows] of Object.entries(FIXTURE.cards)) rows.forEach((r) => { r.candidate_ref = `${id.split(" ")[0]}:c${r.seq}`; r.card_hash = `sha256:${"a".repeat(8)}${r.seq}`; r.preview_card_digest = `sha256:${"d".repeat(8)}${r.seq}`; });

// a stand-in for the backend's batch-review functions, answering the panel's
// call(kind, path, args) in the page. its record (calls, entries, holds) is
// kept in localStorage so it outlives a reload, as a backend would; a
// function named in __brRefuse throws that message; __brOffline (in
// localStorage) or the browser offline fails a write as a lost connection
function installStub(fixture) {
  const KEY = "__brStub";
  const load = () => { try { return JSON.parse(localStorage.getItem(KEY) || "null") || { calls: [], entries: [], holds: {} }; } catch { return { calls: [], entries: [], holds: {} }; } };
  const save = (s) => localStorage.setItem(KEY, JSON.stringify(s));
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  window.__brDelay = 400;
  window.__brRefuse = {};
  const rowsOf = (id) => fixture.cards[id];
  const counts = (id) => { const o = { needs_you: 0, ready: 0, other: 0, decided: 0, later: 0 }; rowsOf(id).forEach((r) => { o[r.group] += 1; }); return o; };
  const append = (s, args, kind, ref, payload) => {
    const mine = s.entries.filter((e) => e.batch_id === args.batch_id);
    const parent = mine.length ? mine[mine.length - 1].entry_hash : null;
    const seq = mine.length + 1;
    const hash = "sha256:" + String(s.entries.length + 1).padStart(12, "0");
    s.entries.push({ batch_id: args.batch_id, seq, candidate_ref: ref, kind, payload, parent_hash: parent, entry_hash: hash, actor: { user_key: "kit-lead", initials: "KL", role: "pi" }, at: Date.UTC(2026, 0, 1, 0, seq), client_key: args.client_key || null });
    return { entry_hash: hash, seq, duplicate: false };
  };
  const writes = {
    "batchReview:decide": (s, a) => {
      const out = append(s, a, "disposition", a.candidate_ref, { card_hash: a.card_hash, preview_card_digest: a.preview_card_digest, disposition: a.disposition, note: a.note, checks_ticked: a.checks_ticked, name_edit: a.name_edit || null, location_edit: a.location_edit || null, replaces: a.replaces || null });
      if (a.replaces) append(s, { batch_id: a.batch_id }, "correction", a.candidate_ref, { supersedes: a.replaces, by: out.entry_hash });
      return out;
    },
    "batchReview:later": (s, a) => append(s, a, a.undo ? "later_undone" : "later", a.candidate_ref, { card_hash: a.card_hash, preview_card_digest: a.preview_card_digest, note: a.note || "" }),
    "batchReview:holdBatch": (s, a) => { s.holds[a.batch_id] = a.undo ? null : { reason: a.reason }; return append(s, a, a.undo ? "hold_undone" : "hold", null, { reason: a.reason }); },
    "batchReview:signOff": (s, a) => append(s, a, "batch_signoff", null, { draw: a.draw, sample_results: a.sample_results, wrong: a.sample_results.filter((r) => r.wrong).length }),
  };
  const reads = {
    "batchReview:listBatches": () => fixture.batches.map((b) => ({ ...b, hold: load().holds[b.batch_id] || null, card_count: rowsOf(b.batch_id).length, counts: counts(b.batch_id), head_hash: null, entry_count: 0 })),
    // two cards a page, so the panel's paging is exercised
    "batchReview:batchCards": (a) => {
      const all = rowsOf(a.batch_id).filter((r) => r.seq > (a.after_seq || 0));
      const page = all.slice(0, 2);
      return { cards: page.map(({ card, ...slim }) => ({ ...slim, name: card.name, municipality: card.municipality, decided: null })), next_seq: all.length > 2 ? page[page.length - 1].seq : null };
    },
    "batchReview:card": async (a) => { await wait(window.__brCardDelay ?? 60); const b = fixture.batches.find((x) => x.batch_id === a.batch_id); return { ...rowsOf(a.batch_id).find((r) => r.candidate_ref === a.candidate_ref), licence: b.licence, review_location: b.review_location, standing: null, later_entry: null }; },
    "batchReview:cardHistory": (a) => load().entries.filter((e) => e.batch_id === a.batch_id && e.candidate_ref === a.candidate_ref).reverse(),
    "batchReview:batchHistory": (a) => ({ entries: load().entries.filter((e) => e.batch_id === a.batch_id).reverse(), next_before_seq: null }),
    "batchReview:verifyChain": (a) => { const mine = load().entries.filter((e) => e.batch_id === a.batch_id); if (window.__brBroken) return { ok: false, count: mine.length, first_break: window.__brBroken }; return { ok: true, count: mine.length, head_hash: mine.length ? mine[mine.length - 1].entry_hash : null }; },
    "batchReview:sampleDraw": (a) => { const pop = rowsOf(a.batch_id).filter((r) => r.sample === "eligible"); const use = pop.length ? pop : rowsOf(a.batch_id).filter((r) => r.sample === "would_be"); return { draw: 1, seed: "12345", population_kind: pop.length ? "eligible" : "would_be", population_size: use.length, refs: use.map((r) => r.candidate_ref).sort() }; },
  };
  window.__brStubState = load;
  window.__brCall = async (kind, path, args) => {
    if (kind === "query") return reads[path](args);
    if (!navigator.onLine || localStorage.getItem("__brOffline")) throw new TypeError("Failed to fetch");
    await wait(window.__brDelay);
    const name = path.split(":")[1];
    if (window.__brRefuse[name]) throw new Error(window.__brRefuse[name]);
    const s = load();
    s.calls.push({ name, args });
    const dup = args.client_key && s.entries.find((e) => e.client_key === args.client_key);
    const out = dup ? { entry_hash: dup.entry_hash, seq: dup.seq, duplicate: true } : writes[path](s, args);
    save(s);
    return out;
  };
}

async function open(engine, size = LAPTOP) {
  const opts = engine === "firefox" ? { ...size, isMobile: undefined } : size;
  const ctx = await browsers[engine].newContext(opts);
  const errors = [];
  await ctx.route((url) => HOSTED.test(url.hostname), (route) => { liveAttempts.push(route.request().url()); return route.abort(); });
  await ctx.route(HARNESS, (route) => route.fulfill({ status: 200, contentType: "text/html", body: HARNESS_HTML }));
  await ctx.addInitScript(installStub, FIXTURE);
  const page = await ctx.newPage();
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.goto(HARNESS);
  await page.waitForFunction(() => window.__ready === true);
  return { ctx, page, errors, phone: size === PHONE };
}
async function openPanel(page) {
  await page.evaluate(() => window.__open());
  await page.locator(".br-batch").first().waitFor();
}
async function openBatch(page, id) {
  await page.click(`.br-batch[data-batch-id="${id}"]`);
  await page.locator('.br-card[data-full="true"]').waitFor();
  await page.waitForTimeout(350); // the settle guard, from when the guide paints
}
// the next card, once its guide shows and the settle guard has passed
async function settled(page) {
  await page.locator('.br-card[data-full="true"]').waitFor();
  await page.waitForTimeout(350);
}
const calls = (page, name) => page.evaluate((n) => window.__brStubState().calls.filter((c) => c.name === n), name);
const title = (page) => page.locator("#br-card-title").innerText();

for (const engine of ENGINES) {
  test(`a1 and a2 (${engine}): the batch list's counts, and the card: one instruction, the question, the evidence rule, ticks saved with the decision, the settle guard`, { skip: absent(engine) }, async () => {
    const t = await open(engine);
    try {
      await openPanel(t.page);
      const a = t.page.locator('.br-batch[data-batch-id="synth-a batch-01"]');
      assert.equal(await a.locator('[data-count="needs_you"] strong').innerText(), "4");
      assert.equal(await a.locator('[data-count="ready"] strong').innerText(), "2");
      assert.match(await t.page.locator('.br-batch[data-batch-id="synth-local batch-01"]').innerText(), /local screen/);
      await t.page.click('.br-batch[data-batch-id="synth-a batch-01"]');
      await t.page.locator('.br-card[data-full="true"]').waitFor();
      // the settle guard: y at once does nothing
      await t.page.keyboard.press("y");
      await t.page.waitForTimeout(350);
      assert.equal(await title(t.page), "Synthetic Chapel 1");
      assert.equal((await calls(t.page, "decide")).length, 0);
      const text = await t.page.locator(".br-card").innerText();
      assert.match(text, /Read the card and check the place/);
      assert.match(text, /Is this a place of worship in use now\?/);
      assert.match(text, /Why you're seeing it/);
      assert.match(text, /Don't rely on/);
      assert.match(text, /draft, not yet approved/);
      assert.match(text, /released in full, marked provisional, when your decisions are returned/);
      assert.equal(await t.page.locator("#br-details").evaluate((d) => d.open), false, "Details is folded");
      // a yes on a held record needs evidence; nothing is sent without it
      await t.page.keyboard.press("y");
      await t.page.waitForTimeout(100);
      assert.match(await t.page.locator("#br-card-error").innerText(), /needs evidence/);
      assert.equal((await calls(t.page, "decide")).length, 0);
      await t.page.keyboard.type("https://example.org/synthetic-notice");
      await t.page.keyboard.press("Escape");
      await t.page.locator('input[name="br-tick"][value="street"]').check();
      await t.page.keyboard.press("y");
      // the next card paints before the backend answers, and the status says Saving
      await t.page.waitForFunction(() => document.querySelector("#br-card-title")?.textContent === "Synthetic Chapel 2", null, { timeout: 150 });
      assert.match(await t.page.locator("#br-status").innerText(), /Saving/);
      await t.page.waitForFunction(() => /Saved/.test(document.querySelector("#br-status")?.textContent || ""));
      const sent = await calls(t.page, "decide");
      assert.equal(sent.length, 1);
      assert.equal(sent[0].args.disposition, "agreed");
      assert.deepEqual(sent[0].args.checks_ticked, ["street"]);
      assert.equal(sent[0].args.card_hash, "sha256:aaaaaaaa1");
      assert.equal(sent[0].args.preview_card_digest, "sha256:dddddddd1");
      assert.ok(sent[0].args.client_key);
      // a no needs evidence too; Enter in the box completes it
      await t.page.waitForTimeout(350);
      await t.page.keyboard.press("n");
      await t.page.keyboard.type("Closed: synthetic sign seen");
      await t.page.keyboard.press("Enter");
      await t.page.waitForFunction(() => document.querySelector("#br-card-title")?.textContent === "Synthetic Chapel 3");
      // a location ground bars the map; no link to tiles
      assert.equal(await t.page.locator('[data-link="osm"]').count(), 0);
      assert.match(await t.page.locator("#br-map-why").innerText(), /ground about its location/);
      assert.deepEqual(t.errors, []);
    } finally { await t.ctx.close(); }
  });

  test(`a2 (${engine}): the name edit (e) is sent with a yes as name_edit, and not with a no`, { skip: absent(engine) }, async () => {
    const t = await open(engine);
    try {
      await openPanel(t.page);
      await openBatch(t.page, "synth-a batch-01");
      assert.equal(await title(t.page), "Synthetic Chapel 1");
      // e puts the focus in the name field; the card is held, so the yes needs evidence too
      await t.page.keyboard.press("e");
      assert.equal(await t.page.evaluate(() => document.activeElement?.id), "br-name-edit");
      await t.page.locator("#br-name-edit").fill("Synthetic Chapel One");
      await t.page.locator("#br-evidence").fill("https://example.org/synthetic-name-board");
      await t.page.locator("#br-evidence").focus();
      await t.page.keyboard.press("Escape");
      await t.page.keyboard.press("y");
      await t.page.waitForFunction(() => document.querySelector("#br-card-title")?.textContent === "Synthetic Chapel 2");
      await t.page.waitForFunction(() => /Saved/.test(document.querySelector("#br-status")?.textContent || ""));
      let sent = await calls(t.page, "decide");
      assert.equal(sent.length, 1);
      assert.equal(sent[0].args.disposition, "agreed");
      assert.equal(sent[0].args.name_edit, "Synthetic Chapel One");
      // an edited name on a no is refused with the reason: a correction goes with a yes
      await t.page.waitForTimeout(350);
      await t.page.locator("#br-name-edit").fill("Synthetic Chapel Two");
      await t.page.locator("#br-evidence").fill("Closed: synthetic sign seen");
      await t.page.locator("#br-evidence").focus();
      await t.page.keyboard.press("Escape");
      await t.page.keyboard.press("n");
      await t.page.waitForTimeout(150);
      assert.match(await t.page.locator("#br-card-error").innerText(), /correction goes with a yes/);
      assert.equal(await title(t.page), "Synthetic Chapel 2", "the card stays");
      assert.equal((await calls(t.page, "decide")).length, 1, "nothing is sent");
      // with the name put back, the no is sent without a name edit
      await t.page.locator("#br-name-edit").fill("Synthetic Chapel 2");
      await t.page.locator("#br-evidence").focus();
      await t.page.keyboard.press("Escape");
      await t.page.keyboard.press("n");
      await t.page.waitForFunction(() => document.querySelector("#br-card-title")?.textContent === "Synthetic Chapel 3");
      await t.page.waitForFunction(() => /Saved/.test(document.querySelector("#br-status")?.textContent || ""));
      sent = await calls(t.page, "decide");
      assert.equal(sent.length, 2);
      assert.equal(sent[1].args.disposition, "disagreed");
      assert.equal(sent[1].args.name_edit, undefined);
      assert.deepEqual(t.errors, []);
    } finally { await t.ctx.close(); }
  });

  test(`a3 (${engine}): a refused save puts the card back with its evidence and ticks; an offline save shows 1 unsent, survives a reload and is sent once`, { skip: absent(engine) }, async () => {
    const t = await open(engine);
    try {
      await openPanel(t.page);
      await openBatch(t.page, "synth-a batch-01");
      await t.page.evaluate(() => { window.__brRefuse.decide = "The card hash does not match the stored card"; });
      await t.page.fill("#br-evidence", "Refused synthetic evidence");
      await t.page.locator('input[name="br-tick"][value="web"]').check();
      await t.page.click('[data-answer="yes"]');
      await t.page.waitForFunction(() => /refused/.test(document.querySelector("#br-card-error")?.textContent || ""));
      assert.equal(await title(t.page), "Synthetic Chapel 1");
      assert.equal(await t.page.inputValue("#br-evidence"), "Refused synthetic evidence");
      assert.equal(await t.page.locator('input[name="br-tick"][value="web"]').isChecked(), true);
      assert.match(await t.page.locator("#br-card-error").innerText(), /card hash does not match/);
      await t.page.evaluate(() => { window.__brRefuse = {}; });
      // offline: the decision waits on the device
      await t.ctx.setOffline(true);
      await t.page.waitForTimeout(350);
      await t.page.click('[data-answer="yes"]');
      await t.page.waitForFunction(() => /1 unsent/.test(document.querySelector("#br-status")?.textContent || ""));
      // the page cannot load its own files offline, so the reload runs with the
      // stub still refusing every write as a dropped connection would
      await t.page.evaluate(() => localStorage.setItem("__brOffline", "1"));
      await t.ctx.setOffline(false);
      await t.page.reload();
      await t.page.waitForFunction(() => window.__ready === true);
      await openPanel(t.page);
      await t.page.waitForFunction(() => /1 unsent/.test(document.querySelector("#br-status")?.textContent || ""));
      assert.equal((await calls(t.page, "decide")).length, 0);
      await t.page.evaluate(() => { localStorage.removeItem("__brOffline"); window.dispatchEvent(new Event("online")); });
      await t.page.waitForFunction(() => /Saved/.test(document.querySelector("#br-status")?.textContent || ""), null, { timeout: 15000 });
      await t.page.waitForTimeout(800);
      const sent = await calls(t.page, "decide");
      assert.equal(sent.length, 1, "sent once");
      assert.equal(sent[0].args.note, "Refused synthetic evidence");
    } finally { await t.ctx.close(); }
  });

  test(`a4, a5 and a6 (${engine}): Later and Hold batch, each undone in one action and both in History, newest first with the chain's mark; the sample refuses three wrong and a hold`, { skip: absent(engine) }, async () => {
    const t = await open(engine);
    try {
      await t.page.evaluate(() => { window.__brDelay = 20; });
      await openPanel(t.page);
      await openBatch(t.page, "synth-a batch-01");
      await t.page.keyboard.press("j");
      await t.page.waitForTimeout(350);
      assert.equal(await title(t.page), "Synthetic Chapel 2");
      assert.match(await t.page.locator(".br-later-row").innerText(), /waits last in Needs you/);
      await t.page.keyboard.press("l");
      await t.page.waitForFunction(() => document.querySelector("#br-card-title")?.textContent === "Synthetic Chapel 3");
      // the parked card now waits last in Needs you: after cards 3 and 4
      await t.page.keyboard.press("j");
      await t.page.keyboard.press("j");
      await t.page.waitForTimeout(350);
      assert.equal(await title(t.page), "Synthetic Chapel 2");
      // one numbering everywhere: the card's own number (its seq), not its place in the session
      assert.match(await t.page.locator(".br-card").innerText(), /Card 2 of 7 · Needs you · Later/);
      await t.page.keyboard.press("h");
      await t.page.locator("#br-history-title").waitFor();
      assert.match(await t.page.locator("#br-history-title").innerText(), /\(card 2\b/, "History numbers the card as its header does");
      await t.page.keyboard.press("h");
      await t.page.locator("#br-card-title").waitFor();
      await t.page.click('[data-act="later"]');
      await t.page.waitForFunction(() => /Saved: Later undone/.test(document.querySelector("#br-status")?.textContent || ""));
      // hold the batch, then lift it: always visible, one line on what it does
      assert.match(await t.page.locator("#br-hold").innerText(), /Stops the group sign-off/);
      await t.page.click('[data-act="hold"]');
      await t.page.fill("#br-hold-reason", "Synthetic reason to hold");
      await t.page.click('.br-hold-form button[type="submit"]');
      await t.page.waitForFunction(() => /batch is held/.test(document.querySelector("#br-status")?.textContent || ""));
      await t.page.keyboard.press("b");
      await t.page.locator("#br-signoff-why").waitFor();
      assert.match(await t.page.locator("#br-signoff-why").innerText(), /held/);
      await t.page.click('[data-act="unhold"]');
      await t.page.waitForFunction(() => /hold is lifted/.test(document.querySelector("#br-status")?.textContent || ""));
      await t.page.locator("#br-signoff-why").waitFor();
      // two right is ready; marking them wrong refuses (fixture has two settled; three wrong rule tested in the unit test)
      for (const li of await t.page.locator("[data-sample]").all()) await li.locator('[data-mark="right"]').click();
      assert.match(await t.page.locator("#br-signoff-why").innerText(), /Ready/);
      // batch history: newest first, the chain verified, Later and Hold both there
      await t.page.click('[data-view="batch-history"]');
      await t.page.locator(".br-timeline").waitFor();
      assert.match(await t.page.locator(".br-chain").innerText(), /✓ Chain verified: 4 entries/);
      const kinds = await t.page.locator(".br-timeline li").evaluateAll((els) => els.map((e) => e.getAttribute("data-kind")));
      assert.deepEqual(kinds, ["hold_undone", "hold", "later_undone", "later"]);
      const first = await t.page.locator(".br-timeline li").first().innerText();
      assert.match(first, /parent 0000000000/);
      // a card's history
      await t.page.click('[data-view="card"]');
      await t.page.keyboard.press("h");
      await t.page.locator(".br-timeline").waitFor();
      assert.equal(await t.page.locator(".br-timeline li").count(), 2);
      assert.deepEqual(t.errors, []);
    } finally { await t.ctx.close(); }
  });

  test(`a2 (${engine}): the location correction (c) records a yes at the corrected point with its reason; a second answer on the same card names the first, and History shows the correction; typing a coordinate on a private-coordinate card is refused`, { skip: absent(engine) }, async () => {
    const t = await open(engine);
    try {
      await t.page.evaluate(() => { window.__brDelay = 20; });
      await openPanel(t.page);
      await openBatch(t.page, "synth-a batch-01");
      await t.page.keyboard.press("j");
      await t.page.waitForTimeout(350);
      // the time from the key to the next card's title, on this machine, unthrottled
      const ms = await t.page.evaluate(() => new Promise((resolve) => {
        const target = document.querySelector(".br-body");
        let t0 = 0;
        const obs = new MutationObserver(() => { if (document.querySelector("#br-card-title")?.textContent === "Synthetic Chapel 3") { obs.disconnect(); requestAnimationFrame(() => resolve(performance.now() - t0)); } });
        obs.observe(target, { childList: true, subtree: true });
        setTimeout(() => resolve(Infinity), 3000);
        t0 = performance.now();
        (document.activeElement || document.body).dispatchEvent(new KeyboardEvent("keydown", { key: "y", bubbles: true }));
      }));
      console.log(`decision to next card (${engine}): ${ms.toFixed(1)} ms`);
      assert.ok(ms < 100, `the next card painted in ${ms.toFixed(1)} ms`);
      await t.page.waitForFunction(() => /Saved/.test(document.querySelector("#br-status")?.textContent || ""));
      // back to card 2 and correct its location
      await t.page.keyboard.press("k");
      await t.page.waitForTimeout(350);
      await t.page.keyboard.press("c");
      await t.page.fill("#br-fix-lat", "-40.5");
      await t.page.fill("#br-fix-lon", "170.5");
      await t.page.click('[data-act="save-fix"]');
      assert.match(await t.page.locator("#br-card-error").innerText(), /needs a reason/);
      await t.page.fill("#br-evidence", "The synthetic notice gives the other corner");
      await t.page.click('[data-act="save-fix"]');
      await t.page.waitForFunction(() => /Saved: Location corrected/.test(document.querySelector("#br-status")?.textContent || ""));
      const sent = await calls(t.page, "decide");
      assert.equal(sent.length, 2);
      assert.equal(sent[1].args.disposition, "agreed");
      assert.deepEqual(sent[1].args.location_edit, { lat: -40.5, lon: 170.5 });
      assert.equal(sent[1].args.replaces, (await t.page.evaluate(() => window.__brStubState().entries[0].entry_hash)), "the second answer names the first");
      await t.page.keyboard.press("k");
      await t.page.waitForTimeout(350);
      await t.page.keyboard.press("h");
      await t.page.locator(".br-timeline").waitFor();
      const kinds = await t.page.locator(".br-timeline li").evaluateAll((els) => els.map((e) => e.getAttribute("data-kind")));
      assert.deepEqual(kinds, ["correction", "disposition", "disposition"]);
      assert.match(await t.page.locator(".br-timeline li").first().innerText(), /Correction: Yes replaces Yes \(entry 000000000002 supersedes entry 000000000001\)/);
      // a private-coordinate card: a coordinate in the evidence is refused before it is sent
      await t.page.click('[data-view="batches"]');
      await openBatch(t.page, "synth-private batch-01");
      await t.page.fill("#br-evidence", "Seen at -22.9068, -43.1729 on a synthetic map");
      await t.page.click('[data-answer="no"]');
      assert.match(await t.page.locator("#br-card-error").innerText(), /coordinates stay private/);
      assert.equal((await calls(t.page, "decide")).length, 2);
      assert.deepEqual(t.errors, []);
    } finally { await t.ctx.close(); }
  });

  test(`a7 (${engine}): private coordinates show the name and municipality and no map; a licence needing review is never signed off together; a local batch is read only`, { skip: absent(engine) }, async () => {
    const t = await open(engine);
    try {
      await openPanel(t.page);
      await openBatch(t.page, "synth-private batch-01");
      await t.page.waitForFunction(() => document.querySelector(".br-card")?.getAttribute("data-full") === "true");
      const text = await t.page.locator(".br-pane").innerText();
      assert.match(text, /Synthetic Hall 9/);
      assert.match(text, /Synthetic Municipality/);
      assert.match(text, /coordinates stay private/);
      assert.doesNotMatch(await t.page.locator(".br-pane").innerHTML(), /-?\d{1,3}\.\d{4,}/, "no coordinate on the card");
      assert.equal(await t.page.locator("#br-fix-lat").count(), 0, "no coordinate field");
      await t.page.click('[data-view="batches"]');
      await openBatch(t.page, "synth-review batch-01");
      assert.match(await t.page.locator(".br-licence").innerText(), /needs review/);
      await t.page.keyboard.press("b");
      await t.page.locator("#br-signoff-why").waitFor();
      for (const li of await t.page.locator("[data-sample]").all()) await li.locator('[data-mark="right"]').click();
      assert.match(await t.page.locator("#br-signoff-why").innerText(), /never signed off together/);
      await t.page.keyboard.press("g");
      await t.page.waitForTimeout(100);
      assert.match(await t.page.locator("#br-status").innerText(), /Not signed off/);
      assert.equal((await calls(t.page, "signOff")).length, 0);
      await t.page.click('[data-view="batches"]');
      await openBatch(t.page, "synth-local batch-01");
      assert.equal(await t.page.locator('[data-answer="yes"]').isDisabled(), true);
      assert.match(await t.page.locator(".br-readonly").innerText(), /local screen/);
    } finally { await t.ctx.close(); }
  });

  test(`a5 and a6 (${engine}): Esc closes the innermost view and returns focus; after a sign-off the batch shows as signed off, offers no second draw, and History holds it`, { skip: absent(engine) }, async () => {
    const t = await open(engine);
    try {
      await openPanel(t.page);
      await openBatch(t.page, "synth-a batch-01");
      const focused = () => t.page.evaluate(() => { const a = document.activeElement; return a ? `${a.tagName.toLowerCase()}${a.id ? "#" + a.id : ""}${a.getAttribute("data-batch-id") ? "@" + a.getAttribute("data-batch-id") : ""}` : ""; });
      // Details, then Esc: Details folds, focus on its summary, the panel stays
      await t.page.keyboard.press("i");
      assert.equal(await t.page.locator("#br-details").evaluate((d) => d.open), true);
      await t.page.keyboard.press("Escape");
      assert.equal(await t.page.locator("#br-details").evaluate((d) => d.open), false);
      assert.equal(await t.page.locator(".br-pane").count(), 1);
      assert.equal(await focused(), "summary");
      // History, then Esc: back to the card, its title focused
      await t.page.keyboard.press("h");
      await t.page.locator('[data-view="card-history"][aria-pressed="true"]').waitFor();
      await t.page.keyboard.press("Escape");
      await t.page.locator(".br-card").waitFor();
      assert.equal(await focused(), "h3#br-card-title");
      // the card, then Esc: the batch list, the batch focused; then Esc closes the panel
      await t.page.keyboard.press("Escape");
      await t.page.waitForFunction(() => document.activeElement?.getAttribute("data-batch-id") === "synth-a batch-01", null, { timeout: 5000 }).catch(async (e) => { throw new Error(`focus after Esc on the card: ${await focused()}; panes ${await t.page.locator(".br-pane").count()}; batch rows ${await t.page.locator(".br-batch").count()} (${String(e).split("\n")[0]})`); });
      assert.equal(await t.page.locator(".br-pane").count(), 1);
      await t.page.keyboard.press("Escape");
      assert.equal(await t.page.locator(".br-pane").count(), 0);
      // a sign-off: the view then says signed off, with no draw and no button
      await openPanel(t.page);
      await openBatch(t.page, "synth-a batch-01");
      await t.page.keyboard.press("b");
      await t.page.locator("#br-signoff-why").waitFor();
      for (const li of await t.page.locator("[data-sample]").all()) await li.locator('[data-mark="right"]').click();
      await t.page.click('[data-act="sign-off"]');
      await t.page.locator('.br-signed[data-signed="true"]').waitFor();
      assert.match(await t.page.locator(".br-signed").innerText(), /Signed off together/);
      assert.equal(await t.page.locator('[data-act="sign-off"]').count(), 0, "no second sign-off is offered");
      assert.equal(await t.page.locator("[data-sample]").count(), 0, "no second draw");
      assert.equal((await calls(t.page, "signOff")).length, 1);
      await t.page.click('[data-view="card"]');
      assert.match(await t.page.locator("#br-card-state").innerText(), /batch signed off together/);
      await t.page.click('[data-view="batch-history"]');
      await t.page.locator('.br-timeline li[data-kind="batch_signoff"]').waitFor();
      assert.match(await t.page.locator('.br-timeline li[data-kind="batch_signoff"]').innerText(), /Signed off together/);
      assert.deepEqual(t.errors, []);
    } finally { await t.ctx.close(); }
  });

  test(`a8 and a9 (${engine}): at 1280×800 and 375×812 the guides, every tick box, the answers and Later with its line are in view when a card opens; at 375 px the header is at most 120 px, Hold batch's line shows and the panel is opaque`, { skip: absent(engine) }, async () => {
    for (const size of [LAPTOP, PHONE]) {
      const t = await open(engine, size);
      try {
        await openPanel(t.page);
        await openBatch(t.page, "synth-a batch-01");
        // in view and on top: the box lies inside the viewport, and the
        // point at its centre is the element itself (nothing covers it)
        const seen = await t.page.evaluate(() => {
          const sel = ["#br-why h4", "#br-how legend", "#br-dont h4", "#br-dont li:last-child", ...Array.from(document.querySelectorAll('input[name="br-tick"]'), (_, i) => `.br-check:nth-of-type(${i + 1}) input`), '[data-answer="yes"]', '[data-answer="unsure"]', '[data-act="later"]', "#br-later-line"];
          const W = window.innerWidth;
          const H = window.innerHeight;
          return sel.map((s) => {
            const el = document.querySelector(s);
            if (!el) return `${s}: missing`;
            const r = el.getBoundingClientRect();
            if (!(r.top >= 0 && r.left >= 0 && r.bottom <= H && r.right <= W && r.height > 0)) return `${s}: outside (${Math.round(r.top)}..${Math.round(r.bottom)} of ${H})`;
            const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
            return hit && (hit === el || el.contains(hit) || hit.closest("label")?.contains(el)) ? "" : `${s}: covered by ${hit ? hit.className || hit.tagName : "nothing"}`;
          }).filter(Boolean);
        });
        await t.page.screenshot({ path: join(OUT, `batch-review-a8-${size.viewport.width}-${engine}.png`), fullPage: false });
        assert.deepEqual(seen, [], `${size.viewport.width}×${size.viewport.height}`);
        if (size === PHONE) {
          const head = await t.page.locator(".br-head").boundingBox();
          assert.ok(head.height <= 120, `the header is ${head.height} px tall`);
          const line = t.page.locator("#br-hold .br-hold-line");
          assert.equal(await line.isVisible(), true, "Hold batch's line shows");
          assert.match(await line.innerText(), /Stops the group sign-off/);
          const lineBox = await line.boundingBox();
          assert.ok(lineBox.bottom === undefined && lineBox.y + lineBox.height <= head.y + head.height + 1, "the line lies inside the header");
          // opaque: the panel's own colour has no transparency, and the point
          // where the map's bottom bar sits is the panel's
          const paint = await t.page.evaluate(() => {
            const bg = getComputedStyle(document.querySelector(".br-pane")).backgroundColor;
            const hit = document.elementFromPoint(window.innerWidth - 30, window.innerHeight - 20);
            return { bg, inPane: Boolean(hit && hit.closest(".br-pane")) };
          });
          assert.match(paint.bg, /^rgb\(/, `the panel's background is opaque (${paint.bg})`);
          assert.equal(paint.inPane, true);
        }
        assert.deepEqual(t.errors, []);
      } finally { await t.ctx.close(); }
    }
  });

  test(`a8 (${engine}, 375 px): a long guide scrolls fully into view above the pinned question box`, { skip: absent(engine) }, async () => {
    // the shared stub fixture with a guide longer than the phone's screen
    const long = structuredClone(FIXTURE);
    for (const rows of Object.values(long.cards)) for (const r of rows) if (r.card && r.card.guides) {
      const g = r.card.guides;
      r.card = { ...r.card, guides: { ...g, why: [...g.why, "A second synthetic reason, long enough to wrap over two lines on a phone screen."], dont: [...g.dont, "A synthetic source that repeats an old listing without a date.", "A synthetic photograph with no date or place given.", "Last item of the synthetic guide: nothing after this line."] } };
    }
    const ctx = await browsers[engine].newContext(PHONE);
    const errors = [];
    await ctx.route((url) => HOSTED.test(url.hostname), (route) => { liveAttempts.push(route.request().url()); return route.abort(); });
    await ctx.route(HARNESS, (route) => route.fulfill({ status: 200, contentType: "text/html", body: HARNESS_HTML }));
    await ctx.addInitScript(installStub, long);
    try {
      const page = await ctx.newPage();
      page.on("pageerror", (e) => errors.push(String(e)));
      await page.goto(HARNESS);
      await page.waitForFunction(() => window.__ready === true);
      await openPanel(page);
      await openBatch(page, "synth-a batch-01");
      assert.match(await page.locator("#br-dont li:last-child").innerText(), /Last item of the synthetic guide/);
      // the end of the guide, scrolled into view inside the card, stops above the box, uncovered
      const end = await page.evaluate(async () => {
        const el = document.querySelector("#br-dont li:last-child");
        el.scrollIntoView({ block: "nearest" });
        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
        const r = el.getBoundingClientRect();
        const ask = document.querySelector(".br-ask").getBoundingClientRect();
        const hit = document.elementFromPoint(r.left + 4, r.bottom - 3);
        return { bottom: r.bottom, askTop: ask.top, askBottom: ask.bottom, H: window.innerHeight, covered: !(hit && (hit === el || el.contains(hit))), by: hit ? hit.className || hit.tagName : "nothing" };
      });
      await page.screenshot({ path: join(OUT, `batch-review-a8-long-guide-375-${engine}.png`), fullPage: false });
      assert.equal(end.covered, false, `the guide's last line is covered by ${end.by}`);
      assert.ok(end.bottom <= end.askTop + 1, `the guide's last line (to ${Math.round(end.bottom)}) ends above the box (from ${Math.round(end.askTop)})`);
      assert.ok(end.askBottom <= end.H, "the question box stays in view");
      assert.deepEqual(errors, []);
    } finally { await ctx.close(); }
  });

  test(`a10 and a13 (${engine}): while the guide loads the card says so and y waits; yes with the corrected coordinates filled saves the point with its reason, or keeps the form open with an instruction`, { skip: absent(engine) }, async () => {
    const t = await open(engine);
    try {
      await t.page.evaluate(() => { window.__brDelay = 20; window.__brCardDelay = 1500; });
      await openPanel(t.page);
      await t.page.click('.br-batch[data-batch-id="synth-a batch-01"]');
      await t.page.locator(".br-card").waitFor();
      assert.equal(await t.page.locator("#br-guide-loading").innerText(), "Loading the guide…");
      await t.page.waitForTimeout(400);
      await t.page.keyboard.press("y");
      await t.page.waitForTimeout(100);
      assert.match(await t.page.locator("#br-status").innerText(), /guide is still loading/);
      assert.equal(await t.page.locator("#br-card-error").innerText(), "", "no evidence prompt before the guide");
      assert.equal(await title(t.page), "Synthetic Chapel 1");
      // the guide paints; the settle guard starts again from there, and the line asking to wait is gone
      await t.page.waitForFunction(() => document.querySelector(".br-card")?.getAttribute("data-full") === "true", null, { polling: "raf", timeout: 5000 });
      assert.doesNotMatch(await t.page.locator("#br-status").innerText(), /guide is still loading/, "the wait line is cleared when the guide arrives");
      await t.page.keyboard.press("y");
      await t.page.waitForTimeout(100);
      assert.equal(await t.page.locator("#br-card-error").innerText(), "", "y straight after the guide paints is held by the settle guard");
      await t.page.waitForTimeout(350);
      await t.page.keyboard.press("y");
      await t.page.waitForTimeout(100);
      assert.match(await t.page.locator("#br-card-error").innerText(), /needs evidence/);
      assert.equal((await calls(t.page, "decide")).length, 0);
      await t.page.evaluate(() => { window.__brCardDelay = 60; });
      // to card 2 (its guide prefetched) and fill the corrected point, then answer yes
      await t.page.locator("#br-card-title").focus();
      await t.page.keyboard.press("j");
      await settled(t.page);
      assert.equal(await title(t.page), "Synthetic Chapel 2");
      await t.page.keyboard.press("c");
      await t.page.fill("#br-fix-lat", "-40.25");
      await t.page.fill("#br-fix-lon", "170.25");
      await t.page.locator("#br-card-title").focus();
      await t.page.keyboard.press("y");
      await t.page.waitForTimeout(100);
      assert.match(await t.page.locator("#br-card-error").innerText(), /saves the corrected location, which needs a reason/);
      assert.equal(await t.page.locator("#br-fix").isVisible(), true, "the form stays open");
      assert.equal(await title(t.page), "Synthetic Chapel 2");
      assert.equal((await calls(t.page, "decide")).length, 0, "nothing is sent, nothing dropped");
      // a bad coordinate keeps the form open with the instruction
      await t.page.fill("#br-fix-lat", "-140.25");
      await t.page.fill("#br-evidence", "The synthetic notice gives the other corner");
      await t.page.click('[data-answer="yes"]');
      await t.page.waitForTimeout(100);
      assert.match(await t.page.locator("#br-card-error").innerText(), /give the latitude \(-90 to 90\)/);
      assert.equal(await t.page.locator("#br-fix").isVisible(), true);
      assert.equal((await calls(t.page, "decide")).length, 0);
      await t.page.fill("#br-fix-lat", "-40.25");
      await t.page.click('[data-answer="yes"]');
      await t.page.waitForFunction(() => /Saved: Location corrected/.test(document.querySelector("#br-status")?.textContent || ""));
      const sent = await calls(t.page, "decide");
      assert.equal(sent.length, 1);
      assert.equal(sent[0].args.disposition, "agreed");
      assert.deepEqual(sent[0].args.location_edit, { lat: -40.25, lon: 170.25 });
      assert.equal(sent[0].args.note, "The synthetic notice gives the other corner");
      assert.deepEqual(t.errors, []);
    } finally { await t.ctx.close(); }
  });

  // regression check (round 2, a13): n and u wait for the guide as y does; with
  // evidence typed, each would otherwise be sent at once
  test(`a13 (${engine}): while the guide loads, n and u wait as y does, with evidence typed; once it shows, n is sent`, { skip: absent(engine) }, async () => {
    const t = await open(engine);
    try {
      await t.page.evaluate(() => { window.__brDelay = 20; window.__brCardDelay = 1500; });
      await openPanel(t.page);
      await t.page.click('.br-batch[data-batch-id="synth-a batch-01"]');
      await t.page.locator(".br-card").waitFor();
      assert.equal(await t.page.locator("#br-guide-loading").innerText(), "Loading the guide…");
      await t.page.fill("#br-evidence", "The synthetic notice says the chapel closed in 2019");
      await t.page.locator("#br-card-title").focus();
      await t.page.waitForTimeout(400);
      for (const key of ["n", "u"]) {
        await t.page.keyboard.press(key);
        await t.page.waitForTimeout(100);
        assert.match(await t.page.locator("#br-status").innerText(), /guide is still loading/, `${key} while the guide loads`);
        assert.equal((await calls(t.page, "decide")).length, 0, `${key} sends nothing before the guide`);
        assert.equal(await title(t.page), "Synthetic Chapel 1", `${key} keeps the card`);
      }
      await t.page.waitForFunction(() => document.querySelector(".br-card")?.getAttribute("data-full") === "true", null, { polling: "raf", timeout: 5000 });
      await t.page.waitForTimeout(400);
      await t.page.locator("#br-card-title").focus();
      await t.page.keyboard.press("n");
      await t.page.waitForFunction(() => window.__brStubState().calls.some((c) => c.name === "decide"), null, { timeout: 5000 });
      const sent = await calls(t.page, "decide");
      assert.equal(sent.length, 1);
      assert.equal(sent[0].args.disposition, "disagreed");
      assert.deepEqual(t.errors, []);
    } finally { await t.ctx.close(); }
  });

  test(`a11 and a12 (${engine}): Later on a Ready card moves it to Needs you until undone; after the last Needs you card the panel says so and offers Sample and sign-off`, { skip: absent(engine) }, async () => {
    const t = await open(engine);
    try {
      await t.page.evaluate(() => { window.__brDelay = 20; });
      await openPanel(t.page);
      await openBatch(t.page, "synth-a batch-01");
      // to the first Ready card (card 5) and park it
      for (let i = 0; i < 4; i += 1) await t.page.keyboard.press("j");
      await settled(t.page);
      assert.equal(await title(t.page), "Synthetic Chapel 5");
      assert.match(await t.page.locator("#br-card-state").innerText(), /· Ready/);
      await t.page.keyboard.press("l");
      await t.page.waitForFunction(() => document.querySelector("#br-card-title")?.textContent === "Synthetic Chapel 6");
      await t.page.waitForFunction(() => /Saved: Later/.test(document.querySelector("#br-status")?.textContent || ""));
      await t.page.keyboard.press("k");
      await settled(t.page);
      assert.equal(await title(t.page), "Synthetic Chapel 5");
      assert.match(await t.page.locator("#br-card-state").innerText(), /Card 5 of 7 · Needs you · Later/, "a parked Ready card shows in Needs you, last");
      // undone, it returns to Ready
      await t.page.click('[data-act="later"]');
      await t.page.waitForFunction(() => /Saved: Later undone/.test(document.querySelector("#br-status")?.textContent || ""));
      assert.match(await t.page.locator("#br-card-state").innerText(), /Card 5 of 7 · Ready$/);
      // answer the four Needs you cards; after the fourth the panel says so
      for (let i = 0; i < 4; i += 1) await t.page.keyboard.press("k");
      await settled(t.page);
      assert.equal(await title(t.page), "Synthetic Chapel 1");
      for (const n of [1, 2, 3, 4]) {
        await t.page.fill("#br-evidence", `Synthetic evidence for card ${n}`);
        await t.page.locator("#br-card-title").focus();
        await t.page.keyboard.press("y");
        if (n < 4) { await t.page.waitForFunction((x) => document.querySelector("#br-card-title")?.textContent === `Synthetic Chapel ${x}`, n + 1); await settled(t.page); }
      }
      await t.page.locator("#br-done").waitFor();
      assert.match(await t.page.locator("#br-done").innerText(), /No more cards need you in this batch/);
      assert.match(await t.page.locator("#br-done").innerText(), /2 Ready cards are settled/);
      assert.equal(await t.page.locator("#br-card-title").count(), 0, "no Ready card opens by itself");
      await t.page.keyboard.press("y");
      await t.page.waitForFunction(() => /Saved/.test(document.querySelector("#br-status")?.textContent || ""));
      await t.page.waitForTimeout(200);
      assert.equal((await calls(t.page, "decide")).length, 4, "a key on the end view decides nothing");
      await t.page.click('#br-done [data-view-go="signoff"]');
      await t.page.locator("#br-signoff-why").waitFor();
      assert.deepEqual(t.errors, []);
    } finally { await t.ctx.close(); }
  });

  test(`a14 and a15 (${engine}): sample rows show the settled answer and keep their marks over a reload; batch history names each card by number and municipality, opens its history, reads No (was Yes), shows checks as words, and ✗ on a broken chain`, { skip: absent(engine) }, async () => {
    const t = await open(engine);
    try {
      await t.page.evaluate(() => { window.__brDelay = 20; });
      await openPanel(t.page);
      await openBatch(t.page, "synth-a batch-01");
      await t.page.keyboard.press("b");
      await t.page.locator("[data-sample] [data-settled]").first().waitFor();
      await t.page.waitForFunction(() => Array.from(document.querySelectorAll("[data-sample] [data-settled]")).every((e) => /^Settled: /.test(e.textContent || "")));
      const answers = await t.page.locator("[data-sample] [data-settled]").allInnerTexts();
      assert.deepEqual(answers, ["Settled: in use", "Settled: not in use"]);
      await t.page.locator('[data-sample="synth-a:c5"] [data-mark="right"]').click();
      await t.page.locator('[data-sample="synth-a:c6"] [data-mark="wrong"]').click();
      await t.page.reload();
      await t.page.waitForFunction(() => window.__ready === true);
      await t.page.evaluate(() => { window.__brDelay = 20; });
      await openPanel(t.page);
      await openBatch(t.page, "synth-a batch-01");
      await t.page.keyboard.press("b");
      await t.page.locator("[data-sample]").first().waitFor();
      assert.equal(await t.page.locator('[data-sample="synth-a:c5"] [data-mark="right"]').getAttribute("aria-pressed"), "true", "the marks survive a reload");
      assert.equal(await t.page.locator('[data-sample="synth-a:c6"] [data-mark="wrong"]').getAttribute("aria-pressed"), "true");
      assert.match(await t.page.locator("#br-signoff-why").innerText(), /^1 of the 2 sampled cards is wrong;/);
      // a yes on card 2 with a hashed check ticked, then a no that replaces it
      await t.page.click('[data-view="card"]');
      await t.page.keyboard.press("j");
      await settled(t.page);
      await t.page.locator('input[name="br-tick"][value="chk-0a1b2c3d4e"]').check();
      await t.page.locator("#br-card-title").focus();
      await t.page.keyboard.press("y");
      await t.page.waitForFunction(() => /Saved/.test(document.querySelector("#br-status")?.textContent || ""));
      await t.page.keyboard.press("k");
      await settled(t.page);
      await t.page.fill("#br-evidence", "Closed: synthetic sign seen");
      await t.page.locator("#br-card-title").focus();
      await t.page.keyboard.press("n");
      await t.page.waitForFunction(() => (window.__brStubState().calls.filter((c) => c.name === "decide").length === 2));
      // a fresh page, so no card's guide is held before the history opens
      await t.page.reload();
      await t.page.waitForFunction(() => window.__ready === true);
      await openPanel(t.page);
      await openBatch(t.page, "synth-a batch-01");
      await t.page.click('[data-view="batch-history"]');
      await t.page.locator(".br-timeline").waitFor();
      const text = await t.page.locator(".br-timeline").innerText();
      assert.match(text, /No \(was Yes\)/);
      assert.match(text, /Correction: No replaces Yes/);
      assert.match(text, /Checks ticked: Check the synthetic movement's own directory/);
      assert.doesNotMatch(text, /chk-/);
      const link = t.page.locator(".br-timeline .br-open-history").first();
      assert.equal(await link.innerText(), "Card 2: Synthetic Chapel 2, Synthetic Town B");
      await link.click();
      await t.page.locator('[data-view="card-history"][aria-pressed="true"]').waitFor();
      await t.page.locator(".br-timeline").waitFor();
      assert.match(await t.page.locator("#br-history-title").innerText(), /History: Synthetic Chapel 2 \(card 2, Synthetic Town B\)/);
      assert.match(await t.page.locator(".br-timeline").innerText(), /No \(was Yes\)/);
      // a broken chain shows ✗ and the first break
      await t.page.evaluate(() => { window.__brBroken = { seq: 2, reason: "the parent hash does not match" }; });
      await t.page.click('[data-view="batch-history"]');
      await t.page.locator('.br-chain[data-chain="broken"]').waitFor();
      assert.match(await t.page.locator(".br-chain").innerText(), /✗ Chain broken at entry 2: the parent hash does not match/);
      assert.deepEqual(t.errors, []);
    } finally { await t.ctx.close(); }
  });

  test(`a7 (${engine}, 375 px): keyboard alone through a decision, touch targets, no sideways scroll, axe clean on the card, the list, history and sign-off`, { skip: absent(engine) }, async () => {
    const t = await open(engine, PHONE);
    try {
      await t.page.evaluate(() => { window.__brDelay = 20; });
      await openPanel(t.page);
      // keyboard alone: tab to the batch, Enter, then keys
      await t.page.locator(".br-batch").first().focus();
      await t.page.keyboard.press("Enter");
      await t.page.locator(".br-card").waitFor();
      await t.page.waitForTimeout(350);
      await t.page.keyboard.press("j");
      await t.page.waitForTimeout(350);
      await t.page.keyboard.press("y");
      await t.page.waitForFunction(() => document.querySelector("#br-card-title")?.textContent === "Synthetic Chapel 3");
      // touch has no c: the button opens the correction
      await t.page.locator('[data-act="open-fix"]').tap();
      assert.equal(await t.page.locator("#br-fix").isVisible(), true);
      await t.page.locator('[data-act="cancel-fix"]').tap();
      const wide = await t.page.evaluate(() => document.querySelector(".br-pane").scrollWidth - document.querySelector(".br-pane").clientWidth);
      assert.ok(wide <= 1, `no sideways scroll at 375 px (${wide} px over)`);
      const small = await t.page.locator(".br-answer, .br-check").evaluateAll((els) => els.filter((e) => e.getBoundingClientRect().height < 44).length);
      assert.equal(small, 0, "answers and tick boxes are 44 px tall or more");
      await t.page.screenshot({ path: join(OUT, `batch-review-a-375-${engine}.png`), fullPage: false });
      if (AXE) {
        await t.page.addScriptTag({ content: readFileSync(AXE, "utf8") });
        const run = () => t.page.evaluate(async () => (await window.axe.run(".br-pane", { runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"] } })).violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`));
        const found = { card: await run() };
        await t.page.keyboard.press("k");
        await t.page.waitForTimeout(350);
        await t.page.keyboard.press("h");
        await t.page.locator(".br-timeline").waitFor();
        found.history = await run();
        await t.page.keyboard.press("b");
        await t.page.locator("#br-signoff-why").waitFor();
        found.signoff = await run();
        await t.page.click('[data-view="batches"]');
        await t.page.locator(".br-batch").first().waitFor();
        found.list = await run();
        assert.deepEqual(found, { card: [], history: [], signoff: [], list: [] });
      }
      assert.deepEqual(t.errors, []);
    } finally { await t.ctx.close(); }
  });
}

// a16: Sign out on the preview ends a workos session at workos too: the
// panel hands over to the sign-in page's sign_out route, which reads the
// session's id, clears the session and sends the browser to workos's logout.
// the preview host, its backend and workos are stood in by routes (no hosted
// backend, no workos, no basemap host is reached); synthetic account only
const ALIAS = "https://kit-preview.places-of-worship.pages.dev";
const MIME = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png", ".webmanifest": "application/manifest+json" };
const jwtPart = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
for (const engine of ENGINES) {
  test(`a16 (${engine}): Sign out on the preview ends the workos session at workos and clears it on this browser`, { skip: absent(engine), timeout: 120000 }, async () => {
    // no service worker: in webkit a worker's fetches pass the context's routes
    // and would reach the real host of the simulated alias
    const ctx = await browsers[engine].newContext({ ...LAPTOP, serviceWorkers: "block" });
    const seen = { logout: [], queries: [], other: new Set() };
    await ctx.route(() => true, async (route) => {
      const url = new URL(route.request().url());
      // the map's own worker scripts (blob urls) load as they are
      if (url.protocol === "blob:" || url.protocol === "data:") return route.continue();
      if (url.origin === ALIAS) {
        const path = decodeURIComponent(url.pathname);
        let file = join(ROOT, `.${path.endsWith("/") ? `${path}index.html` : path}`);
        // as cloudflare pages: a page is served at its extensionless address
        if (!existsSync(file) && !/\.[a-z0-9]+$/i.test(file) && existsSync(`${file}.html`)) file = `${file}.html`;
        if (!file.startsWith(ROOT) || !existsSync(file)) return route.fulfill({ status: 404, body: "not found" });
        return route.fulfill({ status: 200, contentType: MIME[(/\.[a-z0-9]+$/i.exec(file) || [""])[0]] || "application/octet-stream", body: readFileSync(file) });
      }
      const cors = { "access-control-allow-origin": ALIAS, "access-control-allow-headers": "content-type, authorization", "access-control-allow-methods": "POST, GET" };
      if (url.hostname === "bold-fly-61.convex.site" && url.pathname === "/preview/config") return route.fulfill({ status: 200, contentType: "application/json", headers: cors, body: JSON.stringify({ workos_client_id: "client_synthetic_kit", passphrase: false }) });
      if (url.hostname === "bold-fly-61.convex.cloud") {
        if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors });
        const body = JSON.parse(route.request().postData() || "{}");
        seen.queries.push(body.path);
        const value = body.path === "placeChanges:session" ? { user_key: "kit-reviewer", roles: ["reviewer"] } : body.path === "placeChanges:candidates" ? [] : null;
        return route.fulfill({ status: 200, contentType: "application/json", headers: cors, body: JSON.stringify({ status: "success", value }) });
      }
      if (url.origin === "https://api.workos.com" && url.pathname === "/user_management/sessions/logout") {
        seen.logout.push(Object.fromEntries(url.searchParams));
        return route.fulfill({ status: 200, contentType: "text/html", body: "<p>signed out</p>" });
      }
      if (url.origin === "https://api.workos.com") { seen.other.add(url.href); return route.abort(); }
      seen.other.add(url.origin);
      return route.abort();
    });
    if (typeof ctx.routeWebSocket === "function") await ctx.routeWebSocket(/./, (ws) => { seen.other.add(ws.url()); ws.close(); });
    try {
      const page = await ctx.newPage();
      const now = Math.floor(Date.now() / 1000);
      const token = `${jwtPart({ alg: "RS256", typ: "JWT" })}.${jwtPart({ iss: "https://api.workos.com/user_management/client_synthetic_kit", sub: "user_synthetic", sid: "session_synthetic", org_id: "org_synthetic", iat: now, exp: now + 3600 })}.c2lnbmF0dXJl`;
      await page.goto(`${ALIAS}/apps/global/sign-in`);
      await page.evaluate((t) => localStorage.setItem("powConvexAuth:preview:v1", JSON.stringify({ token: t, refresh_token: "refresh_synthetic", provider: "workos", client_id: "client_synthetic_kit", saved_at: Date.now() })), token);
      await page.goto(`${ALIAS}/apps/global/#map=16/-41.2780/174.7790`);
      await page.waitForFunction(() => document.body.classList.contains("pow-signed-in"), null, { timeout: 60000 });
      const note = page.locator("#onboard-dismiss");
      if (await note.isVisible().catch(() => false)) await note.click();
      await page.click("#contribute-toggle");
      await Promise.all([page.waitForURL((u) => u.origin === "https://api.workos.com", { timeout: 20000 }), page.click("#pow-sign-out")]);
      assert.deepEqual(seen.logout, [{ session_id: "session_synthetic", return_to: `${ALIAS}/apps/global/sign-in` }], "the workos session is ended at workos, returning to the preview's sign-in page");
      await page.goto(`${ALIAS}/apps/global/sign-in`);
      assert.equal(await page.evaluate(() => localStorage.getItem("powConvexAuth:preview:v1")), null, "the session is cleared on this browser");
      assert.ok(seen.queries.includes("placeChanges:session"));
      assert.deepEqual([...seen.other].filter((o) => /convex|workos/.test(o)), [], "nothing else reached a backend or workos");
    } finally { await ctx.close(); }
  });
}

// ---- the panel on the map, against the kit's own backend ----------------------------
// read only: the shared synthetic fixture (lane i's) is loaded into the kit's
// loopback backend (a second load changes nothing), and the panel on the map
// shows its batches with the counts the fixture's groups give (the local
// screen's), its cards and their history. nothing is decided here, so the
// fixture's round trip is left as it was. needs the kit's backend, the
// batch-review functions and the import entry
for (const engine of ENGINES) {
  test(`a1 on the map (${engine}): the lead opens Batch review from Contribute; each fixture batch shows the Needs you and Ready counts its cards' groups give; a card opens with its guide and History shows the chain`, { skip: onBackend || absent(engine) }, async () => {
    const loaded = spawnSync(process.execPath, [IMPORT_ENTRY, "--file", FIXTURE_FILE], { cwd: ROOT, encoding: "utf8", env: { ...process.env, CONVEX_DEPLOYMENT: "", CONVEX_DEPLOY_KEY: "", CONVEX_URL: "" } });
    assert.equal(loaded.status, 0, loaded.stdout + loaded.stderr);
    const fixture = JSON.parse(readFileSync(FIXTURE_FILE, "utf8"));
    const ctx = await browsers[engine].newContext(LAPTOP);
    await ctx.route((url) => HOSTED.test(url.hostname), (route) => { liveAttempts.push(route.request().url()); return route.abort(); });
    try {
      const page = await ctx.newPage();
      await page.goto(`${SITE}/apps/global/sign-in.html?return=${encodeURIComponent(`${SITE}/apps/global/#map=16/-41.2780/174.7790`)}`);
      await page.click('button[data-subject="kit-lead"]');
      await page.waitForURL(/\/apps\/global\//);
      await page.waitForFunction(() => window.__DATAMAP_FIRST_IDLE__ === true && document.body.classList.contains("pow-signed-in"), null, { timeout: 45000 });
      const note = page.locator("#onboard-dismiss");
      if (await note.isVisible().catch(() => false)) await note.click();
      await page.click("#contribute-toggle");
      await page.locator("#pow-batch-review-open").click();
      await page.locator(".br-batch").first().waitFor({ timeout: 15000 });
      for (const { batch, cards } of fixture.batches) {
        const row = page.locator(`.br-batch[data-batch-id="${batch.batch_id}"]`);
        // a batch the kit's other tests decided in may count fewer in Needs you; the fixture's own count is the most
        const needs = Number(await row.locator('[data-count="needs_you"] strong').innerText());
        const ready = Number(await row.locator('[data-count="ready"] strong').innerText());
        assert.ok(needs <= cards.filter((c) => c.group === "needs_you").length, `${batch.batch_id}: Needs you ${needs}`);
        assert.equal(ready, cards.filter((c) => c.group === "ready").length, `${batch.batch_id}: Ready`);
      }
      const first = fixture.batches[0];
      await page.click(`.br-batch[data-batch-id="${first.batch.batch_id}"]`);
      await page.waitForFunction(() => document.querySelector(".br-card")?.getAttribute("data-full") === "true", null, { timeout: 15000 });
      assert.match(await page.locator(".br-card").innerText(), /Is this a place of worship in use now\?/);
      assert.equal(await page.locator("#br-card-title").innerText(), first.cards.slice().sort((a, b) => a.seq - b.seq).find((c) => c.group === "needs_you")?.card.name ?? first.cards[0].card.name);
      await page.click('[data-view="batch-history"]');
      await page.locator(".br-chain").waitFor({ timeout: 15000 });
      assert.match(await page.locator(".br-chain").innerText(), /✓ Chain verified/);
    } finally { await ctx.close(); }
  });
}
