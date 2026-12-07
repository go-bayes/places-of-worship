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
import { ENGINES, HOSTED, LAPTOP, PHONE, SITE, engineInstalled, launch } from "../lib/browser.mjs";

const ROOT = process.env.POW_KIT_ROOT || process.cwd();
const OUT = join(ROOT, "tools/portal-kit/out");
mkdirSync(OUT, { recursive: true });
let AXE = null;
try { AXE = createRequire(import.meta.url).resolve("axe-core/axe.min.js"); } catch {}
// ---- the panel's rules, without a browser ------------------------------------------
const br = await import(new URL("../../../apps/global/panel/batch-review.js", import.meta.url).href);
test("a2 and a6: the evidence rule, the map rule, the counts and the sign-off's refusals", () => {
  const base = { candidate_ref: "x:1", card_hash: "h", preview_card_digest: "d", group: "needs_you", holds: [], flags: [], card: { name: "Synthetic", location: { latitude: -41.1, longitude: 174.1 } } };
  const plain = br.cardView(base);
  assert.equal(br.evidenceRequired(plain, "yes"), false);
  assert.equal(br.evidenceRequired(plain, "no"), true);
  assert.equal(br.evidenceRequired(plain, "unsure"), true);
  assert.equal(br.evidenceRequired(br.cardView({ ...base, holds: ["uncertain"] }), "yes"), true);
  assert.equal(br.evidenceRequired(br.cardView({ ...base, flags: ["personal_data"] }), "yes"), true);
  assert.equal(br.evidenceRequired(br.cardView({ ...base, card: { ...base.card, no_fresh_judgment: true } }), "yes"), true);
  // tiles: barred by the location ground only; none where coordinates are private
  assert.equal(br.mapState(plain).tiles, true);
  assert.equal(br.mapState(br.cardView({ ...base, flags: ["personal_data"] })).tiles, true);
  assert.equal(br.mapState(br.cardView({ ...base, flags: ["precise_location_harm"] })).tiles, false);
  assert.equal(br.mapState(br.cardView({ ...base, coordinates_private: true })).tiles, false);
  // a licence that needs review never releases
  assert.equal(br.cardView({ ...base, licence: { status: "needs_review", line: "" }, card: { ...base.card, full_release_allowed: true } }).fullRelease, false);
  assert.deepEqual(br.groupCounts([{ group: "needs_you" }, { group: "ready" }, { group: "ready" }, { group: "other" }]), { needs_you: 1, ready: 2, other: 1 });
  const sample = ["a", "b", "c", "d"].map((r) => ({ candidate_ref: r }));
  const batch = { review_location: "preview", hold: null, licence: { status: "accepted" } };
  assert.equal(br.signOffRefusal({ batch, sample, results: { a: "right", b: "right", c: "wrong", d: "wrong" } }), null, "two wrong signs off");
  assert.match(br.signOffRefusal({ batch, sample, results: { a: "right", b: "wrong", c: "wrong", d: "wrong" } }), /3 of the 4 sampled cards are wrong/);
  assert.match(br.signOffRefusal({ batch, sample, results: { a: "right" } }), /3 still to mark/);
  assert.match(br.signOffRefusal({ batch: { ...batch, hold: { reason: "a synthetic reason" } }, sample, results: {} }), /held/);
  assert.match(br.signOffRefusal({ batch: { ...batch, licence: { status: "needs_review" } }, sample, results: {} }), /never signed off together/);
  assert.match(br.signOffRefusal({ batch: { ...batch, review_location: "local" }, sample, results: {} }), /local screen/);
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
window.__open = () => openBatchReview({ api: window.__brApi, userKey: "kit-lead", opener: document.getElementById("opener") });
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

// ---- the synthetic batches ------------------------------------------------------
const guide = { status: "draft", source_label: "Synthetic source", how_to_check: [{ id: "web", text: "Search the name with the town." }, { id: "street", text: "Look at the street imagery for signage." }], do_not_rely_on: ["A listing with no date."] };
const card = (i, extra = {}) => ({ name: `Synthetic Chapel ${i}`, municipality: "Synthetic Town", location: { latitude: -40 - i / 100, longitude: 170 + i / 100 }, check_guide: guide, why: [`The synthetic source lists it (${i}).`], first_pass: { built_by: "fixture" }, ...extra });
const FIXTURE = {
  batches: [
    { batch_id: "synth-a-batch-01", source_id: "synth-a", name: "synthetic-a", review_location: "preview", hold: null, licence: { status: "accepted", line: "Synthetic licence, accepted for review" } },
    { batch_id: "synth-local-batch-01", source_id: "synth-local", name: "synthetic-local", review_location: "local", hold: null, licence: { status: "accepted", line: "Synthetic licence" } },
    { batch_id: "synth-private-batch-01", source_id: "synth-private", name: "synthetic-private", review_location: "preview", hold: null, coordinates_private: true, licence: { status: "accepted", line: "Synthetic licence" } },
    { batch_id: "synth-review-batch-01", source_id: "synth-review", name: "synthetic-review", review_location: "preview", hold: null, licence: { status: "needs_review", line: "Synthetic licence, needs review" } },
  ],
  cards: {
    "synth-a-batch-01": [
      { seq: 1, group: "needs_you", holds: ["classification_uncertain"], flags: ["classification_uncertain"], card: card(1, { full_release_allowed: true }) },
      { seq: 2, group: "needs_you", holds: [], flags: [], card: card(2) },
      { seq: 3, group: "needs_you", holds: [], flags: ["precise_location_harm"], card: card(3) },
      { seq: 4, group: "needs_you", holds: [], flags: [], card: card(4) },
      { seq: 5, group: "ready", holds: [], flags: [], card: card(5) },
      { seq: 6, group: "ready", holds: [], flags: [], card: card(6) },
      { seq: 7, group: "other", holds: [], flags: [], card: card(7) },
    ],
    "synth-local-batch-01": [{ seq: 1, group: "needs_you", holds: [], flags: [], card: card(8) }],
    "synth-private-batch-01": [{ seq: 1, group: "needs_you", holds: [], flags: [], coordinates_private: true, card: { name: "Synthetic Hall 9", municipality: "Synthetic Municipality", check_guide: guide, why: ["The synthetic source lists it."] } }],
    "synth-review-batch-01": [{ seq: 1, group: "ready", holds: [], flags: [], card: card(10) }, { seq: 2, group: "ready", holds: [], flags: [], card: card(11) }],
  },
};
for (const [id, rows] of Object.entries(FIXTURE.cards)) rows.forEach((r) => { r.candidate_ref = `${id}:c${r.seq}`; r.card_hash = `sha256:${"a".repeat(8)}${r.seq}`; r.preview_card_digest = `sha256:${"d".repeat(8)}${r.seq}`; });

// the stub of the backend's functions, in the page. its record (calls,
// entries, holds) is kept in localStorage so it outlives a reload, as a
// backend would; a function named in __brRefuse throws that message
function installStub(fixture) {
  const KEY = "__brStub";
  const load = () => { try { return JSON.parse(localStorage.getItem(KEY) || "null") || { calls: [], entries: [], holds: {} }; } catch { return { calls: [], entries: [], holds: {} }; } };
  const save = (s) => localStorage.setItem(KEY, JSON.stringify(s));
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  window.__brDelay = 400;
  window.__brRefuse = {};
  const counts = (rows) => { const o = { needs_you: 0, ready: 0, other: 0 }; rows.forEach((r) => { o[r.group] = (o[r.group] || 0) + 1; }); return o; };
  const write = async (name, args, kind, ref, payload) => {
    if (!navigator.onLine || localStorage.getItem("__brOffline")) throw new TypeError("Failed to fetch");
    await wait(window.__brDelay);
    if (window.__brRefuse[name]) throw new Error(window.__brRefuse[name]);
    const s = load();
    s.calls.push({ name, args });
    if (args.client_key && s.entries.some((e) => e.client_key === args.client_key)) { save(s); return { ok: true, duplicate: true }; }
    const parent = s.entries.length ? s.entries[s.entries.length - 1].entry_hash : null;
    const n = s.entries.length + 1;
    const at = new Date(Date.UTC(2026, 0, 1, 0, n)).toISOString();
    s.entries.push({ batch_id: args.batch_id, candidate_ref: ref, kind, payload, parent_hash: parent, entry_hash: "sha256:" + String(n).padStart(12, "0"), actor: "kit-lead", at, client_key: args.client_key || null });
    if (name === "holdBatch") s.holds[args.batch_id] = args.undo ? null : { reason: args.reason };
    save(s);
    return { ok: true };
  };
  const batchOf = (id) => fixture.batches.find((b) => b.batch_id === id);
  window.__brStubState = load;
  window.__brApi = {
    listBatches: async () => fixture.batches.map((b) => ({ ...b, hold: load().holds[b.batch_id] || null, card_count: fixture.cards[b.batch_id].length, counts: counts(fixture.cards[b.batch_id]) })),
    batchCards: async (id) => fixture.cards[id].map(({ card, ...slim }) => ({ ...slim, name: card.name })),
    card: async (id, ref) => { await wait(60); return fixture.cards[id].find((r) => r.candidate_ref === ref); },
    cardHistory: async (id, ref) => load().entries.filter((e) => e.batch_id === id && e.candidate_ref === ref).reverse(),
    batchHistory: async (id) => ({ entries: load().entries.filter((e) => e.batch_id === id).reverse(), cursor: null }),
    verifyChain: async (id) => ({ ok: true, count: load().entries.filter((e) => e.batch_id === id).length }),
    sampleDraw: async (id) => { const settled = fixture.cards[id].filter((r) => r.group === "ready"); return { draw: 1, population: settled.length, cards: settled.map((r) => ({ candidate_ref: r.candidate_ref, name: r.card.name })) }; },
    decide: (a) => write("decide", a, a.disposition === "corrected" ? "correction" : "disposition", a.candidate_ref, { disposition: a.disposition, note: a.note, checks_ticked: a.checks_ticked, name_edit: a.name_edit, location_edit: a.location_edit, replaces: a.replaces }),
    later: (a) => write("later", a, a.undo ? "later_undone" : "later", a.candidate_ref, { note: a.note }),
    holdBatch: (a) => write("holdBatch", a, a.undo ? "hold_undone" : "hold", null, { reason: a.reason }),
    signOff: (a) => write("signOff", a, "batch_signoff", null, { draw: a.draw, sample_results: a.sample_results }),
  };
  void batchOf;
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
  await page.locator(".br-card").waitFor();
  await page.waitForTimeout(350); // the settle guard
}
const calls = (page, name) => page.evaluate((n) => window.__brStubState().calls.filter((c) => c.name === n), name);
const title = (page) => page.locator("#br-card-title").innerText();

for (const engine of ENGINES) {
  test(`a1 and a2 (${engine}): the batch list's counts, and the card: one instruction, the question, the evidence rule, ticks saved with the decision, the settle guard`, { skip: absent(engine) }, async () => {
    const t = await open(engine);
    try {
      await openPanel(t.page);
      const a = t.page.locator('.br-batch[data-batch-id="synth-a-batch-01"]');
      assert.equal(await a.locator('[data-count="needs_you"] strong').innerText(), "4");
      assert.equal(await a.locator('[data-count="ready"] strong').innerText(), "2");
      assert.match(await t.page.locator('.br-batch[data-batch-id="synth-local-batch-01"]').innerText(), /local screen/);
      await t.page.click('.br-batch[data-batch-id="synth-a-batch-01"]');
      await t.page.locator(".br-card").waitFor();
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

  test(`a3 (${engine}): a refused save puts the card back with its evidence and ticks; an offline save shows 1 unsent, survives a reload and is sent once`, { skip: absent(engine) }, async () => {
    const t = await open(engine);
    try {
      await openPanel(t.page);
      await openBatch(t.page, "synth-a-batch-01");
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
      await openBatch(t.page, "synth-a-batch-01");
      await t.page.keyboard.press("j");
      await t.page.waitForTimeout(350);
      assert.equal(await title(t.page), "Synthetic Chapel 2");
      assert.match(await t.page.locator(".br-later-row").innerText(), /stays in Needs you/);
      await t.page.keyboard.press("l");
      await t.page.waitForFunction(() => document.querySelector("#br-card-title")?.textContent === "Synthetic Chapel 3");
      await t.page.keyboard.press("k");
      await t.page.waitForTimeout(350);
      assert.match(await t.page.locator(".br-card").innerText(), /Needs you · Later/);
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

  test(`a7 (${engine}): private coordinates show the name and municipality and no map; a licence needing review is never signed off together; a local batch is read only`, { skip: absent(engine) }, async () => {
    const t = await open(engine);
    try {
      await openPanel(t.page);
      await openBatch(t.page, "synth-private-batch-01");
      await t.page.waitForFunction(() => document.querySelector(".br-card")?.getAttribute("data-full") === "true");
      const text = await t.page.locator(".br-pane").innerText();
      assert.match(text, /Synthetic Hall 9/);
      assert.match(text, /Synthetic Municipality/);
      assert.match(text, /coordinates stay private/);
      assert.doesNotMatch(await t.page.locator(".br-pane").innerHTML(), /-?\d{1,3}\.\d{4,}/, "no coordinate on the card");
      assert.equal(await t.page.locator("#br-fix-lat").count(), 0, "no coordinate field");
      await t.page.click('[data-view="batches"]');
      await openBatch(t.page, "synth-review-batch-01");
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
      await openBatch(t.page, "synth-local-batch-01");
      assert.equal(await t.page.locator('[data-answer="yes"]').isDisabled(), true);
      assert.match(await t.page.locator(".br-readonly").innerText(), /local screen/);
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
