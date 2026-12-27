// round 3 of the batch-review climb: the panel's repairs, each run in every
// engine named. c1 the first card paints after the first page of cards; c2
// after a sign-off the open session regroups, the cards marked wrong in
// Needs you; c3 a stale draw never blocks a sign-off; c4 a decision clears
// Later; c5 nothing on the card is hidden when it opens; c6 axe on the list,
// the card, History and the sign-off at both sizes; c7 the wording of the
// chain line, the sign-off on each card and the cards left; c8 the release
// fixture's held card and municipality, operated; c9 the portal pages on a
// preview host carry no early connection to the live backend. synthetic
// batches only; the stub tests use the shared stand-in
// (lib/batch-review-stub.mjs) and the kit tests the kit's loopback backend
// with a fresh copy of a kit fixture for each engine
import assert from "node:assert/strict";
import test, { after, before } from "node:test";
import { createRequire } from "node:module";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { ENGINES, HOSTED, LAPTOP, PHONE, SITE, engineInstalled, launch } from "../lib/browser.mjs";
import { KEYS_PATH } from "../lib/backend.mjs";
import { loadOrCreateKeys, mintToken } from "../lib/issuer.mjs";
import { assertLocalBackend } from "../lib/local-switch.mjs";
import { FIXTURE, HARNESS_HTML, HARNESS_PATH, card as stubCard, installStub, row as stubRow } from "../lib/batch-review-stub.mjs";

const ROOT = process.env.POW_KIT_ROOT || process.cwd();
const OUT = join(ROOT, "tools/portal-kit/out");
mkdirSync(OUT, { recursive: true });
const FIXTURE_DIR = join(ROOT, "tools/portal-kit/fixture/batch-review");
const IMPORT_ENTRY = join(ROOT, "tools/batch-review/import.mjs");
const HARNESS = `${SITE}${HARNESS_PATH}`;
const RUN = `${process.pid.toString(36)}${Date.now().toString(36)}`;
const SIZES = [["1280×800", LAPTOP], ["375×812", PHONE]];

async function call(kind, path, args, subject) {
  const cloud = assertLocalBackend(process.env.POW_KIT_CLOUD);
  const res = await fetch(`${cloud}/api/${kind}`, { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${mintToken(loadOrCreateKeys(KEYS_PATH), subject)}` }, body: JSON.stringify({ path, args, format: "json" }) });
  const out = await res.json();
  if (out.status !== "success") throw new Error(out.errorMessage);
  return out.value;
}
// whether the kit's backend holds the batch-review functions (asked before
// any test is registered)
async function backendHasBatchReview() {
  if (process.env.POW_KIT_NO_BACKEND === "1" || !process.env.POW_KIT_CLOUD) return false;
  try { await call("query", "batchReview:listBatches", {}, "kit-lead"); return true; } catch { return false; }
}
const onBackend = (await backendHasBatchReview()) && existsSync(IMPORT_ENTRY) ? false : "needs the kit's backend with the batch-review functions and the import entry";
let AXE = null;
try { AXE = createRequire(import.meta.url).resolve("axe-core/axe.min.js"); } catch {}

const liveAttempts = [];
const browsers = {};
const absent = (engine) => (engineInstalled(engine) ? false : `${engine} is not installed on this machine`);
before(async () => { for (const e of ENGINES) if (!absent(e)) browsers[e] = await launch(e); });
after(async () => {
  for (const b of Object.values(browsers)) await b.close();
  assert.deepEqual(liveAttempts, [], "no request or socket may reach a hosted backend");
});

// ---- the stand-in's harness -------------------------------------------------
async function openStub(engine, size = LAPTOP, fixture = FIXTURE) {
  const opts = engine === "firefox" ? { ...size, isMobile: undefined } : size;
  const ctx = await browsers[engine].newContext(opts);
  const errors = [];
  await ctx.route((url) => HOSTED.test(url.hostname), (route) => { liveAttempts.push(route.request().url()); return route.abort(); });
  await ctx.route(HARNESS, (route) => route.fulfill({ status: 200, contentType: "text/html", body: HARNESS_HTML }));
  await ctx.addInitScript(installStub, fixture);
  const page = await ctx.newPage();
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.goto(HARNESS);
  await page.waitForFunction(() => window.__ready === true);
  return { ctx, page, errors };
}
async function openPanel(page) {
  await page.evaluate(() => window.__open());
  await page.locator(".br-batch").first().waitFor();
}
async function settled(page) {
  await page.locator('.br-card[data-full="true"]').waitFor();
  await page.waitForTimeout(350);
}
const title = (page) => page.locator("#br-card-title").innerText();

// History is one view with a switch for the card and the batch
async function batchHistory(page) {
  if (!(await page.locator('.br-seg-sub [data-view="batch-history"]').count())) await page.click('[data-view="history"]');
  await page.click('.br-seg-sub [data-view="batch-history"]');
}
const state = (page) => page.locator("#br-card-state").innerText();
const status = (page) => page.locator("#br-status").innerText();

// a stand-in batch of 22: two Needs you, twenty Ready and eligible, so a
// sample of 20 may hold up to two wrong
function bigFixture() {
  const f = structuredClone(FIXTURE);
  const id = "synth-big batch-01";
  f.batches.push({ ...structuredClone(f.batches[0]), batch_id: id, source_id: "synth-big", label: "synthetic-big" });
  f.cards[id] = Array.from({ length: 22 }, (_, k) => {
    const seq = k + 1;
    const r = { ...stubRow(seq, seq <= 2 ? "needs_you" : "ready"), card: stubCard(seq) };
    r.candidate_ref = `synth-big:c${seq}`;
    r.card_hash = `sha256:${"b".repeat(8)}${seq}`;
    r.preview_card_digest = `sha256:${"e".repeat(8)}${seq}`;
    return r;
  });
  return f;
}

// a stand-in batch of every distinct card the kit's fixtures hold (their
// guides, flags and holds as imported), so c5 opens the longest guides the
// preview is given, not the stand-in's short ones
function fixtureCards() {
  const seen = new Set();
  const rows = [];
  for (const name of ["import.json", "release.json", "signoff-25.json"]) {
    for (const b of JSON.parse(readFileSync(join(FIXTURE_DIR, name), "utf8")).batches) {
      for (const c of b.cards) {
        const key = JSON.stringify([c.card.guides, c.flags, c.holds, c.needs_evidence_on_yes, c.release_on_yes, c.card.kind]);
        if (!seen.has(key)) { seen.add(key); rows.push(c); }
      }
    }
  }
  const f = structuredClone(FIXTURE);
  const id = "synth-a batch-01";
  f.cards[id] = rows.map((c, k) => ({ ...c, seq: k + 1, group: "needs_you", sample: null, decided: null, standing_hash: null, later: false }));
  f.batches[0] = { ...f.batches[0], card_count: rows.length };
  return f;
}

// ---- the kit's backend ----------------------------------------------------------
// a copy of a kit fixture under batch ids of its own, loaded through the
// import entry (each engine's pass decides in its own batches)
function importCopy(name, tag) {
  const data = JSON.parse(readFileSync(join(FIXTURE_DIR, name), "utf8"));
  // a batch id names its source before the first colon
  // a batch id names its source before the first colon, and each card's ref its source after the first
  for (const b of data.batches) {
    const was = b.batch.source_id;
    b.batch.source_id = `fx-r3${tag}-${RUN}-${was.replace(/^fx-/, "")}`;
    b.batch.batch_id = `${b.batch.source_id}:${b.batch.batch_id.split(":").slice(1).join(":")}`;
    for (const c of b.cards) c.candidate_ref = c.candidate_ref.replace(`:${was}:`, `:${b.batch.source_id}:`);
  }
  const dir = mkdtempSync(join(tmpdir(), "br-r3-"));
  const file = join(dir, "import.json");
  writeFileSync(file, JSON.stringify(data));
  const r = spawnSync(process.execPath, [IMPORT_ENTRY, "--file", file], { cwd: ROOT, encoding: "utf8", env: { ...process.env, CONVEX_DEPLOYMENT: "", CONVEX_DEPLOY_KEY: "", CONVEX_URL: "" } });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  return data;
}
async function signedIn(engine, subject, size = LAPTOP) {
  const ctx = await browsers[engine].newContext(size);
  await ctx.route((url) => HOSTED.test(url.hostname), (route) => { liveAttempts.push(route.request().url()); return route.abort(); });
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.goto(`${SITE}/apps/global/sign-in.html?return=${encodeURIComponent(`${SITE}/apps/global/#map=16/-41.2780/174.7790`)}`);
  await page.click(`button[data-subject="${subject}"]`);
  await page.waitForURL(/\/apps\/global\//);
  await page.waitForFunction(() => window.__DATAMAP_FIRST_IDLE__ === true && document.body.classList.contains("pow-signed-in"), null, { timeout: 45000 });
  const note = page.locator("#onboard-dismiss");
  if (await note.isVisible().catch(() => false)) await note.click();
  await page.click("#contribute-toggle");
  await page.locator("#pow-batch-review-open").click();
  await page.locator(".br-batch").first().waitFor({ timeout: 15000 });
  return { ctx, page, errors };
}
async function openKitBatch(page, id) {
  await page.click(`.br-batch[data-batch-id="${id}"]`);
  await page.waitForFunction(() => document.querySelector(".br-card")?.getAttribute("data-full") === "true", null, { timeout: 15000 });
  await page.waitForTimeout(350);
}
// a yes, with evidence typed whatever the card needs
async function yes(page, text = "https://example.org/fixture-evidence line") {
  await page.fill("#br-evidence", text);
  await page.keyboard.press("Escape");
  await page.keyboard.press("y");
}
const savedCount = (page) => page.evaluate(() => Number(document.querySelector(".br-pane")?.dataset.saved || 0));
async function untilSaved(page, n) {
  await page.waitForFunction((k) => Number(document.querySelector(".br-pane")?.dataset.saved || 0) >= k, n, { timeout: 15000 });
}
async function backToBatches(page) {
  await page.click('[data-view="batches"]');
  await page.locator(".br-batch").first().waitFor();
}

for (const engine of ENGINES) {
  test(`c1 (${engine}): the first card paints after the first page of cards; the later pages load behind it, in the panel's order, and no card is skipped while they load`, { skip: absent(engine) }, async () => {
    const t = await openStub(engine);
    try {
      // every page after the first answers 3 s late
      await t.page.evaluate(() => { window.__brPageDelay = 3000; window.__brDone = false; new MutationObserver(() => { if (document.querySelector("#br-done")) window.__brDone = true; }).observe(document.body, { childList: true, subtree: true }); });
      await openPanel(t.page);
      await t.page.click('.br-batch[data-batch-id="synth-a batch-01"]');
      await t.page.locator(".br-card").waitFor();
      assert.equal(await t.page.evaluate(() => window.__brPagesAnswered), 1, "the card painted on the first page alone");
      assert.equal(await title(t.page), "Synthetic Chapel 1");
      assert.match(await state(t.page), /^1 of 7 · \d+ need you/);
      // the last Needs you card of the first page decided while the rest load:
      // the panel waits for them, and opens the next Needs you card, not the end
      await settled(t.page);
      await t.page.keyboard.press("j");
      await settled(t.page);
      assert.equal(await title(t.page), "Synthetic Chapel 2");
      await t.page.keyboard.press("y");
      await t.page.waitForFunction(() => document.querySelector("#br-card-title")?.textContent === "Synthetic Chapel 3", null, { timeout: 15000 });
      assert.equal(await t.page.evaluate(() => window.__brDone), false, "the end of Needs you never showed while cards were loading");
      assert.equal(await t.page.evaluate(() => window.__brPagesAnswered), 4, "every page loaded");
      // the panel's order once every page is in: Needs you, then Ready, then the rest
      const seen = [await title(t.page)];
      for (let i = 0; i < 4; i += 1) { await t.page.keyboard.press("j"); seen.push(await title(t.page)); }
      assert.deepEqual(seen, ["Synthetic Chapel 3", "Synthetic Chapel 4", "Synthetic Chapel 5", "Synthetic Chapel 6", "Synthetic Chapel 7"]);
      assert.deepEqual(t.errors, []);
    } finally { await t.ctx.close(); }
  });

  test(`c10 (${engine}): while later pages load, Later on the last loaded Needs you card opens the cards that arrive, then the parked card; the end of Needs you never shows early`, { skip: absent(engine) }, async () => {
    const t = await openStub(engine);
    try {
      await t.page.evaluate(() => { window.__brPageDelay = 3000; window.__brDone = false; new MutationObserver(() => { if (document.querySelector("#br-done")) window.__brDone = true; }).observe(document.body, { childList: true, subtree: true }); });
      await openPanel(t.page);
      await t.page.click('.br-batch[data-batch-id="synth-a batch-01"]');
      await settled(t.page);
      await t.page.keyboard.press("j");
      await settled(t.page);
      assert.equal(await title(t.page), "Synthetic Chapel 2");
      assert.equal(await t.page.evaluate(() => window.__brPagesAnswered), 1, "Later is pressed on the last card of the first page");
      await t.page.keyboard.press("l");
      await t.page.waitForFunction(() => document.querySelector("#br-card-title")?.textContent === "Synthetic Chapel 3", null, { timeout: 15000 });
      await settled(t.page);
      await yes(t.page);
      await t.page.waitForFunction(() => document.querySelector("#br-card-title")?.textContent === "Synthetic Chapel 4", null, { timeout: 15000 });
      await settled(t.page);
      await t.page.keyboard.press("y");
      // the parked card waits behind the cards that arrived, still in Needs you
      await t.page.waitForFunction(() => document.querySelector("#br-card-title")?.textContent === "Synthetic Chapel 2", null, { timeout: 15000 });
      assert.match(await state(t.page), / of \d+ · Later · /);
      assert.equal(await t.page.evaluate(() => window.__brDone), false, "the end of Needs you never showed while a card needed a reviewer");
      assert.deepEqual(t.errors, []);
    } finally { await t.ctx.close(); }
  });

  test(`c10 (${engine}): while later pages load, a decision on a parked Ready card opens the Needs you cards that arrive, not the end of Needs you`, { skip: absent(engine) }, async () => {
    const fx = structuredClone(FIXTURE);
    const rows = fx.cards["synth-a batch-01"];
    rows[0] = { ...rows[0], holds: [], flags: [], needs_evidence_on_yes: false, release_on_yes: false };
    rows[1] = { ...rows[1], group: "ready", sample: "eligible", later: true };
    const t = await openStub(engine, LAPTOP, fx);
    try {
      await t.page.evaluate(() => { window.__brPageDelay = 3000; window.__brDone = false; new MutationObserver(() => { if (document.querySelector("#br-done")) window.__brDone = true; }).observe(document.body, { childList: true, subtree: true }); });
      await openPanel(t.page);
      await t.page.click('.br-batch[data-batch-id="synth-a batch-01"]');
      await settled(t.page);
      await t.page.keyboard.press("j");
      await settled(t.page);
      assert.equal(await title(t.page), "Synthetic Chapel 2");
      assert.match(await state(t.page), /Later/);
      assert.equal(await t.page.evaluate(() => window.__brPagesAnswered), 1, "the parked Ready card is decided before the later pages arrive");
      await t.page.keyboard.press("y");
      await t.page.waitForFunction(() => document.querySelector("#br-card-title")?.textContent === "Synthetic Chapel 3", null, { timeout: 15000 });
      assert.equal(await t.page.evaluate(() => window.__brDone), false, "the end of Needs you never showed while cards were loading");
      assert.deepEqual(t.errors, []);
    } finally { await t.ctx.close(); }
  });

  test(`c10 (${engine}): while later pages load, Later on the last loaded Needs you card opens an arriving Needs you card that already says Can't tell, not the end of Needs you`, { skip: absent(engine) }, async () => {
    const fx = structuredClone(FIXTURE);
    const rows = fx.cards["synth-a batch-01"];
    // cards 3 and 4 arrive on the later pages, each in Needs you with a Can't tell on it
    for (const k of [2, 3]) rows[k] = { ...rows[k], decided: "not_considered" };
    const t = await openStub(engine, LAPTOP, fx);
    try {
      await t.page.evaluate(() => { window.__brPageDelay = 3000; window.__brDone = false; new MutationObserver(() => { if (document.querySelector("#br-done")) window.__brDone = true; }).observe(document.body, { childList: true, subtree: true }); });
      await openPanel(t.page);
      await t.page.click('.br-batch[data-batch-id="synth-a batch-01"]');
      await settled(t.page);
      await t.page.keyboard.press("j");
      await settled(t.page);
      assert.equal(await title(t.page), "Synthetic Chapel 2");
      assert.equal(await t.page.evaluate(() => window.__brPagesAnswered), 1, "Later is pressed on the last Needs you card of the first page");
      await t.page.keyboard.press("l");
      await t.page.waitForFunction(() => document.querySelector("#br-card-title")?.textContent === "Synthetic Chapel 3", null, { timeout: 15000 });
      assert.match(await state(t.page), /Decided: Can't tell/);
      assert.equal(await t.page.evaluate(() => window.__brDone), false, "the end of Needs you never showed while a Can't tell card was left");
      assert.deepEqual(t.errors, []);
    } finally { await t.ctx.close(); }
  });

  test(`c5 (${engine}): at 1280×800 and 375×812, when each card of the kit's fixtures opens, the card's name, its place line and its state (at their centres and edges), each tick, the guide's draft line and the guide's last line are each the element at their point (nothing covers them)`, { skip: absent(engine), timeout: 180000 }, async () => {
    const fx = fixtureCards();
    const n = fx.cards["synth-a batch-01"].length;
    for (const [label, size] of SIZES) {
      const t = await openStub(engine, size, fx);
      try {
        await openPanel(t.page);
        await t.page.click('.br-batch[data-batch-id="synth-a batch-01"]');
        const problems = [];
        let beneath = 0;
        for (let i = 0; i < n; i += 1) {
          if (i) await t.page.keyboard.press("j");
          await settled(t.page);
          const name = await title(t.page);
          const seen = await t.page.evaluate(() => {
            const out = [];
            const H = window.innerHeight;
            const W = window.innerWidth;
            const top = document.querySelector(".br-card-top");
            /** the element at a point is el, inside it, or the label that holds it */
            const probe = (el, name, x, y) => {
              if (!(y >= 0 && y < H && x >= 0 && x < W)) { out.push({ name, why: `outside the screen at ${Math.round(x)},${Math.round(y)}` }); return; }
              const hit = document.elementFromPoint(x, y);
              if (!(hit && (hit === el || el.contains(hit) || hit.closest("label")?.contains(el)))) out.push({ name, why: `covered at ${Math.round(x)},${Math.round(y)} by ${hit ? hit.id || hit.className || hit.tagName : "nothing"}`, pinned: Boolean(hit && top && top.contains(hit)) });
            };
            // the lines of a piece of text as drawn (a block's box can reach
            // past its text, to where a scroll bar is hit-tested)
            const lines = (el) => { const r = document.createRange(); r.selectNodeContents(el); return Array.from(r.getClientRects()).filter((x) => x.width > 0); };
            const lastLine = (el) => { const rects = lines(el); return rects[rects.length - 1] || el.getBoundingClientRect(); };
            // the whole of it: its centre and its four edges, 2 px in
            const whole = (sel, name) => {
              const el = document.querySelector(sel);
              if (!el) { out.push({ name, why: "missing" }); return; }
              const rects = lines(el);
              const r = rects.length ? { left: Math.min(...rects.map((x) => x.left)), right: Math.max(...rects.map((x) => x.right)), top: Math.min(...rects.map((x) => x.top)), bottom: Math.max(...rects.map((x) => x.bottom)) } : el.getBoundingClientRect();
              const cx = (r.left + r.right) / 2;
              const cy = (r.top + r.bottom) / 2;
              probe(el, `${name} (centre)`, cx, cy);
              probe(el, `${name} (top edge)`, cx, r.top + 2);
              probe(el, `${name} (bottom edge)`, cx, r.bottom - 2);
              probe(el, `${name} (left edge)`, r.left + 2, cy);
              probe(el, `${name} (right edge)`, r.right - 2, cy);
            };
            // the place line shows when the card has a municipality or a location note
            if (document.querySelector("#br-place")) whole("#br-place", "the place's line");
            whole("#br-card-title", "the card's name");
            whole("#br-card-state", "the card's state");
            document.querySelectorAll('input[name="br-tick"]').forEach((el, i) => { const r = el.getBoundingClientRect(); probe(el, `tick ${i + 1}`, r.left + r.width / 2, r.top + r.height / 2); });
            const draft = document.querySelector("#br-guide-draft");
            if (!draft) out.push({ name: "the draft line", why: "missing" });
            else { const r = lastLine(draft); probe(draft, "the draft line", r.left + Math.min(8, r.width / 2), r.top + r.height / 2); }
            const last = document.querySelector("#br-how .br-check:last-of-type span") || document.querySelector("#br-why li:last-child");
            if (!last) out.push({ name: "the guide's last line", why: "missing" });
            else { const r = lastLine(last); probe(last, "the guide's last line", r.left + Math.min(8, r.width / 2), r.top + r.height / 2); probe(last, "the guide's last line (its end)", r.right - 2, r.top + r.height / 2); }
            return out;
          });
          for (const p of seen) {
            // at 375 px a guide too tall for the screen scrolls beneath the
            // pinned name and state, its draft line with it, so its last line
            // clears the question box; at 1280 px nothing may
            if (size === SIZES[1][1] && p.name === "the draft line" && p.pinned) { beneath += 1; continue; }
            problems.push(`${name}: ${p.name}: ${p.why}`);
          }
          if (i === 0) await t.page.screenshot({ path: join(OUT, `batch-review-c5-${size.viewport.width}-${engine}.png`) });
        }
        assert.ok(n >= 10, "the kit's fixtures give at least ten distinct cards");
        assert.deepEqual(problems, [], label);
        if (beneath) console.log(`c5 (${engine}, ${label}): on ${beneath} of ${n} cards the draft line lies beneath the pinned name and state`);
        assert.deepEqual(t.errors, []);
      } finally { await t.ctx.close(); }
    }
  });

  test(`c6 (${engine}): axe finds no serious or critical violation on the batch list, the card, card and batch history and the sign-off, at 1280×800 and 375×812`, { skip: absent(engine) }, async () => {
    assert.ok(AXE, "axe-core is installed for the kit");
    for (const [label, size] of SIZES) {
      const t = await openStub(engine, size);
      try {
        await t.page.addInitScript({ content: readFileSync(AXE, "utf8") });
        await t.page.reload();
        await t.page.waitForFunction(() => window.__ready === true && Boolean(window.axe));
        const run = () => t.page.evaluate(async () => (await window.axe.run(".br-pane", { runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"] } })).violations.filter((v) => v.impact === "serious" || v.impact === "critical").map((v) => `${v.id} (${v.impact}): ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`));
        await openPanel(t.page);
        const found = { list: await run() };
        await t.page.click('.br-batch[data-batch-id="synth-a batch-01"]');
        await settled(t.page);
        found.card = await run();
        await t.page.keyboard.press("h");
        await t.page.locator("#br-history-title").waitFor();
        found.cardHistory = await run();
        await batchHistory(t.page);
        await t.page.locator("#br-history-title").waitFor();
        found.batchHistory = await run();
        await t.page.click('[data-view="signoff"]');
        await t.page.locator("#br-signoff-why").waitFor();
        found.signoff = await run();
        assert.deepEqual(found, { list: [], card: [], cardHistory: [], batchHistory: [], signoff: [] }, label);
        assert.deepEqual(t.errors, []);
      } finally { await t.ctx.close(); }
    }
  });

  test(`c7 and c2 (${engine}): the card says how many Needs you cards are left; card history's chain line says its count is the batch's; after a sign-off with one wrong, without reopening, the wrong card is in Needs you, unsigned, says so, and the panel counts it`, { skip: absent(engine) }, async () => {
    const t = await openStub(engine, LAPTOP, bigFixture());
    try {
      await t.page.evaluate(() => { window.__brDelay = 20; });
      await openPanel(t.page);
      await t.page.click('.br-batch[data-batch-id="synth-big batch-01"]');
      await settled(t.page);
      await t.page.waitForFunction(() => document.querySelector("#br-remaining")?.getAttribute("data-remaining") === "2");
      assert.match(await state(t.page), /^1 of 22 · 2 need you$/);
      // a decision: one left, and the card's history names the batch's chain
      await t.page.fill("#br-evidence", "https://example.org/stub-evidence line");
      await t.page.keyboard.press("Escape");
      await t.page.keyboard.press("y");
      await t.page.waitForFunction(() => document.querySelector("#br-card-title")?.textContent === "Synthetic Chapel 2");
      assert.match(await state(t.page), / 1 need you$/);
      await t.page.waitForFunction(() => Number(document.querySelector(".br-pane")?.dataset.saved || 0) >= 1);
      await t.page.keyboard.press("k");
      await t.page.keyboard.press("h");
      await t.page.locator(".br-chain").waitFor();
      assert.match(await t.page.locator(".br-chain").innerText(), /Batch chain verified: 1 entry across the whole batch \(1 of them this card's\)/);
      // the sample: 20 drawn, one marked wrong, signed off
      await t.page.keyboard.press("b");
      await t.page.locator("[data-sample]").first().waitFor();
      const refs = await t.page.locator("[data-sample]").evaluateAll((els) => els.map((e) => e.getAttribute("data-sample")));
      assert.equal(refs.length, 20);
      for (const ref of refs) await t.page.locator(`[data-sample="${ref}"] [data-mark="${ref === refs[3] ? "wrong" : "right"}"]`).click();
      await t.page.click('[data-act="sign-off"]');
      await t.page.locator('.br-signed[data-signed="true"]').waitFor();
      assert.match(await status(t.page), /1 card marked wrong in the sample now needs you, unsigned\./);
      assert.equal(await t.page.locator("#br-wrong-back").getAttribute("data-wrong-back"), "1");
      assert.match(await t.page.locator("#br-wrong-back").innerText(), /1 card marked wrong in the sample is not in the sign-off: it is back in Needs you/);
      // without reopening: the wrong card opens from the sign-off view, in Needs you
      await t.page.click('[data-act="decide-wrong"]');
      await t.page.locator(".br-card").waitFor();
      assert.equal(await t.page.locator(".br-card").getAttribute("data-ref"), refs[3]);
      const wrongState = await state(t.page);
      assert.doesNotMatch(wrongState, /· (Ready|Decided or signed off) ·/, "in Needs you");
      assert.match(wrongState, /marked wrong in the sample, so not in the sign-off/);
      assert.doesNotMatch(wrongState, /signed off together/);
      assert.match(wrongState, / 2 need you$/, "the card that came back is counted");
      // a Needs you card the sample never held is not in the sign-off either
      await t.page.keyboard.press("k");
      assert.equal(await title(t.page), "Synthetic Chapel 2");
      assert.match(await state(t.page), /^\d+ of 22 · not in the sign-off/);
      assert.doesNotMatch(await state(t.page), /signed off together/);
      // a signed Ready card says it is signed (once the backend's groups are in)
      await t.page.waitForFunction(() => Number(document.querySelector(".br-pane")?.dataset.regrouped || 0) >= 1);
      const signedRef = refs.find((r) => r !== refs[3]);
      for (let i = 0; i < 25 && (await t.page.locator(".br-card").getAttribute("data-ref")) !== signedRef; i += 1) await t.page.keyboard.press("j");
      assert.match(await state(t.page), /· Decided or signed off · signed off together/);
      assert.deepEqual(t.errors, []);
    } finally { await t.ctx.close(); }
  });

  test(`c9 (${engine}): on a preview host the portal pages (verification and review) carry no early connection to the live backend, and nothing reaches it`, { skip: absent(engine) }, async () => {
    const ALIAS = "https://kit-preview.places-of-worship.pages.dev";
    const MIME = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png", ".webmanifest": "application/manifest+json" };
    const ctx = await browsers[engine].newContext({ ...LAPTOP, serviceWorkers: "block" });
    const other = new Set();
    const hosted = [];
    await ctx.route(() => true, async (route) => {
      const url = new URL(route.request().url());
      if (url.protocol === "blob:" || url.protocol === "data:") return route.continue();
      if (url.origin === ALIAS) {
        const path = decodeURIComponent(url.pathname);
        const file = join(ROOT, `.${path}`);
        if (!file.startsWith(ROOT) || !existsSync(file)) return route.fulfill({ status: 404, body: "not found" });
        return route.fulfill({ status: 200, contentType: MIME[(/\.[a-z0-9]+$/i.exec(file) || [""])[0]] || "application/octet-stream", body: readFileSync(file) });
      }
      if (HOSTED.test(url.hostname)) hosted.push(url.href);
      other.add(url.origin);
      return route.abort();
    });
    if (typeof ctx.routeWebSocket === "function") await ctx.routeWebSocket(/./, (ws) => { if (HOSTED.test(ws.url())) hosted.push(ws.url()); ws.close(); });
    try {
      // webkit can stall on page.close() after the first routed portal.
      // navigate the same tab and let the context close after both checks.
      const page = await ctx.newPage();
      for (const pagePath of ["/apps/regions/nz/verification.html", "/apps/regions/nz/review.html"]) {
        await page.goto(`${ALIAS}${pagePath}`, { waitUntil: "domcontentloaded" });
        await page.waitForFunction(() => Boolean(window.POW_CONVEX_CONFIG));
        await page.waitForTimeout(500);
        const seen = await page.evaluate(() => ({
          hints: Array.from(document.querySelectorAll('link[rel~="preconnect"], link[rel~="dns-prefetch"], link[rel~="preload"], link[rel~="prefetch"]'), (l) => l.href),
          enabled: window.POW_CONVEX_CONFIG.enabled,
          url: window.POW_CONVEX_CONFIG.url,
        }));
        assert.deepEqual(seen.hints.filter((h) => /\.convex\.(cloud|site)/.test(h)), [], `${pagePath}: no hint names a backend`);
        assert.equal(seen.enabled, false, `${pagePath}: the live backend is off on a preview host`);
        assert.equal(seen.url, "");
      }
      assert.deepEqual(hosted, [], "no request or socket reached a hosted backend");
    } finally { await ctx.close(); }
  });

  // ---- on the kit's backend -------------------------------------------------------
  test(`c3 and c2 (${engine}): a sampled Ready card decided through Open the card leaves the draw, the updated draw is signed off without a reload, and the two cards marked wrong join Needs you, unsigned, in the open session`, { skip: onBackend || absent(engine), timeout: 180000 }, async () => {
    const data = importCopy("signoff-25.json", `c3${engine.slice(0, 2)}`);
    const id = data.batches[0].batch.batch_id;
    const needs = data.batches[0].cards.filter((c) => c.group === "needs_you").length;
    const t = await signedIn(engine, "kit-reviewer");
    try {
      await openKitBatch(t.page, id);
      await t.page.keyboard.press("b");
      await t.page.locator("[data-sample]").first().waitFor({ timeout: 15000 });
      assert.match(await t.page.locator(".br-pane").innerText(), /Draw \d+ from 25 settled cards/);
      const first = await t.page.locator("[data-sample]").first().getAttribute("data-sample");
      // decide it one by one, from the sample
      await t.page.locator(`[data-sample="${first}"] [data-open-card]`).click();
      await t.page.waitForFunction((ref) => document.querySelector(".br-card")?.getAttribute("data-ref") === ref && document.querySelector(".br-card")?.getAttribute("data-full") === "true", first, { timeout: 15000 });
      await t.page.waitForTimeout(350);
      await yes(t.page);
      // straight to the sample: the decision is saved first, and the draw is taken again
      await t.page.keyboard.press("b");
      await t.page.waitForFunction(() => /from 24 settled cards/.test(document.querySelector(".br-pane")?.innerText || ""), null, { timeout: 15000 });
      const refs = await t.page.locator("[data-sample]").evaluateAll((els) => els.map((e) => e.getAttribute("data-sample")));
      assert.equal(refs.length, 20);
      assert.equal(refs.includes(first), false, "the card decided one by one left the draw");
      const wrong = [refs[0], refs[1]];
      for (const ref of refs) await t.page.locator(`[data-sample="${ref}"] [data-mark="${wrong.includes(ref) ? "wrong" : "right"}"]`).click();
      await t.page.click('[data-act="sign-off"]');
      await t.page.locator('.br-signed[data-signed="true"]').waitFor({ timeout: 15000 });
      assert.match(await status(t.page), /Saved: the batch is signed off together \(2 wrong of 20\)\. 2 cards marked wrong in the sample now need you, unsigned\./);
      assert.equal(await t.page.locator("#br-wrong-back").getAttribute("data-wrong-back"), "2");
      // without reopening: the wrong cards are in Needs you, unsigned, counted
      await t.page.click('[data-act="decide-wrong"]');
      await t.page.waitForFunction(() => document.querySelector(".br-card")?.getAttribute("data-full") === "true", null, { timeout: 15000 });
      assert.ok(wrong.includes(await t.page.locator(".br-card").getAttribute("data-ref")));
      const s = await state(t.page);
      assert.doesNotMatch(s, /· (Ready|Decided or signed off) ·/, "in Needs you");
      assert.match(s, /marked wrong in the sample, so not in the sign-off/);
      assert.match(s, new RegExp(` ${needs + 2} need you$`));
      // the backend agrees: Needs you holds the batch's own and the two sent back
      const listed = (await call("query", "batchReview:listBatches", {}, "kit-reviewer")).find((b) => b.batch_id === id);
      assert.equal(listed.counts.needs_you, needs + 2);
      assert.equal(listed.counts.ready, 0);
      // reopened (a new session of the batch): every card's full row still
      // says whether the sign-off covers it
      await backToBatches(t.page);
      await openKitBatch(t.page, id);
      const said = {};
      for (let i = 0; i < data.batches[0].cards.length; i += 1) {
        if (i) await t.page.keyboard.press("j");
        await t.page.waitForFunction(() => document.querySelector(".br-card")?.getAttribute("data-full") === "true", null, { timeout: 15000 });
        said[await t.page.locator(".br-card").getAttribute("data-ref")] = await state(t.page);
      }
      for (const ref of wrong) assert.match(said[ref] || "", /marked wrong in the sample, so not in the sign-off/, `${ref} after reopening`);
      for (const ref of refs.slice(2)) assert.match(said[ref] || "", /· signed off together/, `${ref} after reopening`);
      assert.match(said[first] || "", /· not in the sign-off/, "the card decided one by one is not in the sign-off");
      // the full card says so itself, so a card that loads after its slim row keeps it
      const full = (ref) => call("query", "batchReview:card", { batch_id: id, candidate_ref: ref }, "kit-reviewer");
      assert.deepEqual([(await full(wrong[0])).signed, (await full(wrong[0])).sample_wrong], [false, true]);
      assert.deepEqual([(await full(refs[2])).signed, (await full(refs[2])).sample_wrong], [true, false]);
      assert.deepEqual(t.errors, []);
    } finally { await t.ctx.close(); }
  });

  test(`c4 (${engine}): a decision on a card parked with Later clears the park: the batch list drops its parked count and the backend's card is no longer parked`, { skip: onBackend || absent(engine), timeout: 180000 }, async () => {
    const data = importCopy("import.json", `c4${engine.slice(0, 2)}`);
    const b = data.batches.find((x) => x.batch.batch_id.includes("firstpass"));
    const id = b.batch.batch_id;
    const firstCard = b.cards.slice().sort((x, y) => x.seq - y.seq)[0];
    const t = await signedIn(engine, "kit-reviewer");
    try {
      await openKitBatch(t.page, id);
      assert.equal(await title(t.page), firstCard.card.name);
      await t.page.keyboard.press("l");
      await t.page.waitForFunction(() => /Saved: Later/.test(document.querySelector("#br-status")?.textContent || ""), null, { timeout: 15000 });
      await backToBatches(t.page);
      assert.match(await t.page.locator(`.br-batch[data-batch-id="${id}"]`).innerText(), /1 card parked with Later/);
      // the parked card waits last in Needs you; decide it there
      await openKitBatch(t.page, id);
      const needs = b.cards.filter((c) => c.group === "needs_you").length;
      for (let i = 0; i < needs - 1; i += 1) await t.page.keyboard.press("j");
      await t.page.waitForFunction((name) => document.querySelector("#br-card-title")?.textContent === name && document.querySelector(".br-card")?.getAttribute("data-full") === "true", firstCard.card.name, { timeout: 15000 });
      assert.match(await state(t.page), /· Later/);
      await t.page.waitForTimeout(350);
      const before = await savedCount(t.page);
      await yes(t.page);
      await untilSaved(t.page, before + 1);
      await backToBatches(t.page);
      assert.doesNotMatch(await t.page.locator(`.br-batch[data-batch-id="${id}"]`).innerText(), /parked with Later/);
      const listed = (await call("query", "batchReview:listBatches", {}, "kit-reviewer")).find((x) => x.batch_id === id);
      assert.equal(listed.counts.later, 0);
      const row = await call("query", "batchReview:card", { batch_id: id, candidate_ref: firstCard.candidate_ref }, "kit-reviewer");
      assert.equal(row.later, false);
      assert.equal(row.later_entry, null, "a decided card carries no park entry");
      assert.equal(row.decided, "agreed");
      assert.deepEqual(t.errors, []);
    } finally { await t.ctx.close(); }
  });

  test(`c8 (${engine}): the release fixture: a held-for-classification card says a yes releases it in full, marked provisional, and its evidenced yes is recorded for release; batch history names each card by number and municipality`, { skip: onBackend || absent(engine), timeout: 180000 }, async () => {
    const data = importCopy("release.json", `c8${engine.slice(0, 2)}`);
    const b = data.batches[0];
    const id = b.batch.batch_id;
    const [held, plain] = b.cards;
    const t = await signedIn(engine, "kit-reviewer");
    try {
      await openKitBatch(t.page, id);
      assert.equal(await title(t.page), held.card.name);
      // what a yes does sits behind More
      assert.match(await t.page.locator("#br-yes-outcome").textContent(), /released in full, marked provisional, when your decisions are returned/);
      // a yes needs evidence on a held card
      await t.page.keyboard.press("y");
      assert.match(await t.page.locator("#br-card-error").innerText(), /needs evidence/);
      let before = await savedCount(t.page);
      await yes(t.page);
      await untilSaved(t.page, before + 1);
      await t.page.waitForFunction((name) => document.querySelector("#br-card-title")?.textContent === name && document.querySelector(".br-card")?.getAttribute("data-full") === "true", plain.card.name, { timeout: 15000 });
      await t.page.waitForTimeout(350);
      before = await savedCount(t.page);
      await t.page.keyboard.press("y");
      await untilSaved(t.page, before + 1);
      await batchHistory(t.page);
      await t.page.locator(".br-open-history").first().waitFor({ timeout: 15000 });
      const rows = await t.page.locator(".br-open-history").allInnerTexts();
      assert.ok(rows.includes(`Card 1: ${held.card.name}, ${held.card.municipality}`), rows.join(" | "));
      assert.ok(rows.includes(`Card 2: ${plain.card.name}, ${plain.card.municipality}`), rows.join(" | "));
      await t.page.locator(".br-open-history", { hasText: "Card 1:" }).click();
      await t.page.locator("#br-history-title").waitFor();
      assert.match(await t.page.locator("#br-history-title").innerText(), new RegExp(`card 1, ${held.card.municipality.replace(/[()]/g, "\\$&")}`));
      // the backend recorded the evidenced yes for release on return, and the plain yes not
      const entries = async (ref) => (await call("query", "batchReview:cardHistory", { batch_id: id, candidate_ref: ref }, "kit-reviewer")).filter((e) => e.kind === "disposition");
      const [heldYes] = await entries(held.candidate_ref);
      const [plainYes] = await entries(plain.candidate_ref);
      assert.equal(heldYes.payload.disposition, "agreed");
      assert.equal(heldYes.payload.release_on_return, true);
      assert.equal(heldYes.actor.role, "reviewer", "a reviewer's yes keeps its actor");
      assert.equal(plainYes.payload.release_on_return, false);
      assert.deepEqual(t.errors, []);
    } finally { await t.ctx.close(); }
  });
  // regression checker, round 3: c3's two other clearings of the cached draw,
  // which no test reached: a refused sign-off draws again on the next view,
  // and reopening the batch draws again. the stand-in numbers each draw it
  // answers, so a reused draw shows its old number
  test(`c3 (${engine}): a refused sign-off and a reopened batch each clear the cached draw: the next sign-off view draws again, and the new draw is signed off without a reload`, { skip: absent(engine) }, async () => {
    const t = await openStub(engine);
    try {
      await t.page.evaluate(() => {
        window.__brDelay = 20;
        window.__brDraws = 0;
        const answer = window.__brCall;
        window.__brCall = async (kind, path, args) => {
          const out = await answer(kind, path, args);
          if (path !== "batchReview:sampleDraw") return out;
          window.__brDraws += 1;
          return { ...out, draw: window.__brDraws };
        };
      });
      const drawShown = (n) => t.page.waitForFunction((k) => new RegExp(`Draw ${k} from`).test(document.querySelector(".br-pane")?.innerText || ""), n, { timeout: 15000 });
      await openPanel(t.page);
      await t.page.click('.br-batch[data-batch-id="synth-a batch-01"]');
      await settled(t.page);
      await t.page.click('[data-view="signoff"]');
      await drawShown(1);
      // reopened, the batch draws again
      await backToBatches(t.page);
      await t.page.click('.br-batch[data-batch-id="synth-a batch-01"]');
      await settled(t.page);
      await t.page.click('[data-view="signoff"]');
      await drawShown(2);
      for (const li of await t.page.locator("[data-sample]").all()) await li.locator('[data-mark="right"]').click();
      assert.match(await t.page.locator("#br-signoff-why").innerText(), /Ready/);
      // the backend refuses the sign-off once: the draw it was taken on is dropped
      await t.page.evaluate(() => { window.__brRefuse = { signOff: "Synthetic refusal: the batch changed under the draw" }; });
      await t.page.click('[data-act="sign-off"]');
      await t.page.waitForFunction(() => /Not signed off: Synthetic refusal/.test(document.querySelector("#br-status")?.textContent || ""), null, { timeout: 15000 });
      await t.page.evaluate(() => { window.__brRefuse = {}; });
      // the old draw's button, pressed again at once (by click and by key),
      // throws nothing and sends nothing; the view draws again in place
      await t.page.locator('[data-act="sign-off"]').click({ timeout: 2000 }).catch(() => {});
      await t.page.keyboard.press("g");
      await drawShown(3);
      assert.deepEqual(t.errors, [], "no press on the refused draw's controls throws");
      assert.equal(await t.page.evaluate(() => window.__brStubState().calls.filter((c) => c.name === "signOff").length), 0, "nothing was signed off on the refused draw");
      await t.page.click('[data-view="card"]');
      await t.page.locator(".br-card").waitFor();
      await t.page.click('[data-view="signoff"]');
      await drawShown(3);
      assert.equal(await t.page.evaluate(() => window.__brDraws), 3);
      // the new draw is signed off in the same session
      for (const li of await t.page.locator("[data-sample]").all()) await li.locator('[data-mark="right"]').click();
      await t.page.click('[data-act="sign-off"]');
      await t.page.locator('.br-signed[data-signed="true"]').waitFor({ timeout: 15000 });
      assert.match(await status(t.page), /Saved: the batch is signed off together/);
      const signed = await t.page.evaluate(() => window.__brStubState().calls.filter((c) => c.name === "signOff").map((c) => c.args.draw));
      assert.deepEqual(signed, [3], "one sign-off recorded, on the draw taken after the refusal");
      assert.deepEqual(t.errors, []);
    } finally { await t.ctx.close(); }
  });
}
