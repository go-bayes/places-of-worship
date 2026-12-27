// round 4 of the batch-review climb (design): the map follows the card (d1),
// streets at card zoom, Satellite and a Street View link out (d2), and the
// sign-in page (d5). the panel runs on the stub harness with a stand-in map
// and the site's backdrop menu, so no tile is fetched; the sign-in page runs
// on a simulated preview host whose backend and workos are stood in by
// routes. synthetic data only; nothing reaches a hosted backend or maptiler.
import assert from "node:assert/strict";
import test, { after, before } from "node:test";
import { createRequire } from "node:module";
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { KEYS_PATH } from "../lib/backend.mjs";
import { loadOrCreateKeys, mintToken } from "../lib/issuer.mjs";
import { assertLocalBackend } from "../lib/local-switch.mjs";
import { ENGINES, HOSTED, LAPTOP, PHONE, SITE, engineInstalled, launch } from "../lib/browser.mjs";
import { FIXTURE, HARNESS_HTML, HARNESS_PATH, installStub } from "../lib/batch-review-stub.mjs";

const ROOT = process.env.POW_KIT_ROOT || process.cwd();
// the card on screen's marker on the big map: its emphasised mark among the
// batch's marks, or its own marker where it has no mark (a flagged card)
const HERE_MARKER = '.br-marker, .br-mark[data-current="true"]';
const OUT = join(ROOT, "tools/portal-kit/out");
mkdirSync(OUT, { recursive: true });
let AXE = null;
try { AXE = createRequire(import.meta.url).resolve("axe-core/axe.min.js"); } catch {}
const HARNESS = SITE + HARNESS_PATH;
// whether the kit's backend holds the batch-review functions (asked before any
// test is registered, as in batch-review-a)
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
const liveAttempts = [];
const browsers = {};
const absent = (engine) => (engineInstalled(engine) ? false : `${engine} is not installed on this machine`);
before(async () => { for (const e of ENGINES) if (!absent(e)) browsers[e] = await launch(e); });
after(async () => {
  for (const b of Object.values(browsers)) await b.close();
  assert.deepEqual(liveAttempts, [], "no request or socket may reach a hosted backend");
});

// the harness, with the site's backdrop menu and a stand-in for the map
const OPEN_CALL = 'openBatchReview({ call: window.__brCall, userKey: "kit-lead", opener: document.getElementById("opener") })';
assert.ok(HARNESS_HTML.includes(OPEN_CALL), "the harness opens the panel as this test expects");
const MAP_HARNESS = HARNESS_HTML
  .replace(OPEN_CALL, () => 'openBatchReview({ call: window.__brCall, userKey: "kit-lead", opener: document.getElementById("opener"), map: window.__fakeMap, maplibregl: window.__fakeGl })')
  .replace('<button type="button" id="opener">', () => '<label style="position:absolute;left:8px;bottom:8px">Backdrop <select id="basemapSelect" class="shell-pill-select"><option value="carto">Carto</option><option value="backdrop" selected>Backdrop</option><option value="streets">Streets</option><option value="satellite">Satellite</option></select></label><button type="button" id="opener">');
function fakeMap() {
  const calls = [];
  window.__mapCalls = calls;
  window.__backdrops = [];
  document.addEventListener("change", (e) => { if (e.target && e.target.id === "basemapSelect") window.__backdrops.push(e.target.value); }, true);
  const plain = (o) => JSON.parse(JSON.stringify(o));
  const m = {
    c: { lng: 174.78, lat: -41.28 }, z: 5,
    getCenter() { return { ...this.c }; },
    getZoom() { return this.z; },
    getBearing() { return 0; },
    getPitch() { return 0; },
    getPadding() { return { top: 0, bottom: 0, left: 0, right: 0 }; },
    getMaxZoom() { return 22; },
    jumpTo(o) { calls.push({ kind: "jumpTo", ...plain(o) }); if (o.center) this.c = Array.isArray(o.center) ? { lng: o.center[0], lat: o.center[1] } : { ...o.center }; if (o.zoom != null) this.z = o.zoom; },
    fitBounds(b, o) { calls.push({ kind: "fitBounds", bounds: plain(b), ...plain(o || {}) }); },
  };
  window.__fakeMap = m;
  class Marker {
    constructor(o) { this.el = o.element; }
    setLngLat(at) { this.at = at; this.el.dataset.at = at.join(","); return this; }
    addTo() { document.body.appendChild(this.el); return this; }
    remove() { this.el.remove(); }
  }
  window.__fakeGl = { Marker };
}
// a synthetic batch with a card whose place has no point: card 4 has no
// location, in card 2's municipality
function noPointFixture() {
  const fx = structuredClone(FIXTURE);
  const rows = fx.cards["synth-a batch-01"];
  const r4 = rows.find((r) => r.seq === 4);
  r4.card = { ...r4.card, location: null, municipality: rows.find((r) => r.seq === 2).card.municipality };
  return fx;
}
// the guides the kit's import fixture carries (with their short labels), on the stand-in's cards
function kitGuidesFixture() {
  const kit = JSON.parse(readFileSync(join(ROOT, "tools/portal-kit/fixture/batch-review/import.json"), "utf8"));
  const seen = new Set();
  const rows = [];
  for (const b of kit.batches) for (const c of b.cards) {
    const key = JSON.stringify([c.card.guides, c.flags, c.holds, c.card.kind]);
    if (!seen.has(key)) { seen.add(key); rows.push(c); }
  }
  const fx = structuredClone(FIXTURE);
  fx.cards["synth-a batch-01"] = rows.map((c, k) => ({ ...c, seq: k + 1, group: "needs_you", sample: null, decided: null, standing_hash: null, later: false }));
  fx.batches[0] = { ...fx.batches[0], card_count: rows.length };
  return fx;
}
// a control's contrast against what lies under it (its own fill over its
// ancestors', down to the first opaque one)
function contrastOf(locator) {
  return locator.evaluate((el) => {
    const parse = (c) => { const p = (c.match(/rgba?\(([^)]+)\)/) || [, "0 0 0 0"])[1].split(/[\s,/]+/).filter(Boolean).map(Number); return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 }; };
    const over = (top, under) => ({ r: top.r * top.a + under.r * (1 - top.a), g: top.g * top.a + under.g * (1 - top.a), b: top.b * top.a + under.b * (1 - top.a), a: 1 });
    const layers = [];
    for (let e = el; e; e = e.parentElement) { const c = parse(getComputedStyle(e).backgroundColor); if (c.a > 0) layers.push(c); if (c.a >= 1) break; }
    let bg = { r: 255, g: 255, b: 255, a: 1 };
    for (const c of layers.reverse()) bg = over(c, bg);
    const fg = over(parse(getComputedStyle(el).color), bg);
    const lum = (c) => { const f = (v) => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b); };
    const [hi, lo] = [lum(fg), lum(bg)].sort((x, y) => y - x);
    return (hi + 0.05) / (lo + 0.05);
  });
}
async function open(engine, size = LAPTOP, fixture = FIXTURE) {
  const ctx = await browsers[engine].newContext(size);
  const errors = [];
  await ctx.route((url) => HOSTED.test(url.hostname), (route) => { liveAttempts.push(route.request().url()); return route.abort(); });
  await ctx.route(HARNESS, (route) => route.fulfill({ status: 200, contentType: "text/html", body: MAP_HARNESS }));
  await ctx.addInitScript(installStub, fixture);
  await ctx.addInitScript(fakeMap);
  // these tests read the layout with Focus off (a phone's default is on; batch-review-r5 tests Focus)
  await ctx.addInitScript(() => { try { localStorage.setItem("powBatchFocus:v1", "off"); } catch {} });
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
async function openBatch(page, id) {
  await page.click(`.br-batch[data-batch-id="${id}"]`);
  await settled(page);
}
const mapCalls = (page) => page.evaluate(() => window.__mapCalls.slice());
// the batch view: the last map call fits the batch's located cards (cards 1
// and 2 of synth-a at least) at zoom 14 or wider, never a card's street
function assertBatchView(calls, what) {
  const last = calls.at(-1);
  assert.equal(last.kind, "fitBounds", `${what}: the map shows the batch view (${JSON.stringify(last)})`);
  assert.ok(last.maxZoom <= 14, `${what}: zoom 14 or wider`);
  const [[w, s], [e, n]] = last.bounds;
  for (const [lon, lat] of [[170.01, -40.01], [170.02, -40.02]]) assert.ok(w <= lon && e >= lon && s <= lat && n >= lat, `${what}: the batch view holds ${lon}, ${lat}`);
}
const backdrop = (page) => page.locator("#basemapSelect").inputValue();
const title = (page) => page.locator("#br-card-title").innerText();

for (const engine of ENGINES) {
  for (const [label, size] of [["1280×800", LAPTOP], ["375×812", PHONE]]) {
    test(`d1 and d2 (${engine}, ${label})` + ": a card with a point moves the map to it at street zoom with a marker, padded clear of the panel, on the satellite backdrop; Satellite and Street View; a flagged or private card leaves the map; Batches and closing put the map and its backdrop back", { skip: absent(engine) }, async () => {
      const t = await open(engine, size);
      try {
        await openPanel(t.page);
        assert.deepEqual(await mapCalls(t.page), [], "the batch list leaves the map");
        await openBatch(t.page, "synth-a batch-01");
        // card 1: centred at street zoom, padded for the panel
        const calls = await mapCalls(t.page);
        const jump = calls.filter((c) => c.kind === "jumpTo").at(-1);
        assert.ok(jump, "the map moved to the card");
        assert.deepEqual(jump.center, [170.01, -40.01]);
        assert.equal(jump.zoom, 17);
        const pane = await t.page.locator(".br-pane").boundingBox();
        const W = size.viewport.width;
        const H = size.viewport.height;
        if (size === LAPTOP) {
          assert.ok(jump.padding.right >= W - pane.x, `the right padding (${jump.padding.right}) clears the panel (from ${Math.round(pane.x)})`);
        } else {
          assert.ok(pane.y >= 120, `a strip of map shows above the panel (${Math.round(pane.y)} px)`);
          assert.ok(jump.padding.bottom >= H - pane.y, `the bottom padding (${jump.padding.bottom}) clears the panel (from ${Math.round(pane.y)})`);
          // the point's place on the screen: the centre of the unpadded part, which lies above the panel
          const y = jump.padding.top + (H - jump.padding.top - jump.padding.bottom) / 2;
          assert.ok(y < pane.y, `the point (at ${Math.round(y)} px) is above the panel`);
        }
        assert.equal(await t.page.locator('.br-marker[data-ref="synth-a:c1"], .br-mark[data-current="true"][data-ref="synth-a:c1"]').count(), 1, "a marker at the card");
        assert.equal(await backdrop(t.page), "satellite", "Satellite at card zoom");
        // the Street View link out, built from the point
        const sv = t.page.locator('[data-link="streetview"]');
        assert.equal(await sv.getAttribute("href"), "https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=-40.010000,170.010000");
        assert.equal(await sv.getAttribute("target"), "_blank");
        assert.match(await sv.getAttribute("rel"), /noopener/);
        assert.match(await sv.getAttribute("rel"), /noreferrer/);
        // Satellite on and off, on the site's own backdrop menu
        const sat = t.page.locator('[data-act="satellite"]');
        assert.equal(await sat.getAttribute("aria-pressed"), "true");
        await sat.click();
        assert.equal(await backdrop(t.page), "streets");
        assert.equal(await sat.getAttribute("aria-pressed"), "false");
        await sat.click();
        assert.equal(await backdrop(t.page), "satellite");
        // the next card moves the map and the marker with it
        await t.page.locator("#br-card-title").focus();
        await t.page.keyboard.press("j");
        await settled(t.page);
        assert.deepEqual((await mapCalls(t.page)).filter((c) => c.kind === "jumpTo").at(-1).center, [170.02, -40.02]);
        assert.equal(await t.page.locator(HERE_MARKER).count(), 1);
        assert.equal(await t.page.locator('.br-marker[data-ref="synth-a:c2"], .br-mark[data-current="true"][data-ref="synth-a:c2"]').count(), 1);
        // card 3's location is flagged: no marker, no Street View, and the map
        // leaves card 2's street for the batch view (its located cards, zoom 14 or wider)
        await t.page.keyboard.press("j");
        await settled(t.page);
        assert.equal(await title(t.page), "Synthetic Chapel 3");
        assertBatchView(await mapCalls(t.page), "a card whose point may not be shown");
        assert.equal(await t.page.locator(HERE_MARKER).count(), 0);
        assert.equal(await t.page.locator('[data-link="streetview"]').count(), 0);
        await t.page.screenshot({ path: join(OUT, `batch-review-r4-map-${size.viewport.width}-${engine}.png`) });
        // History and Sign-off show the batch view, not the last card's street
        await t.page.keyboard.press("k");
        await settled(t.page);
        assert.equal((await mapCalls(t.page)).at(-1).zoom, 17, "card 2 at street zoom");
        await t.page.keyboard.press("h");
        await t.page.waitForTimeout(300);
        assertBatchView(await mapCalls(t.page), "History");
        assert.equal(await t.page.locator(HERE_MARKER).count(), 0);
        await t.page.keyboard.press("r");
        await settled(t.page);
        assert.equal((await mapCalls(t.page)).at(-1).zoom, 17, "back on card 2's street");
        await t.page.keyboard.press("b");
        await t.page.locator("#br-signoff-why").waitFor();
        assertBatchView(await mapCalls(t.page), "Sign-off");
        assert.equal(await t.page.locator(HERE_MARKER).count(), 0);
        // Batches: the map and the backdrop as they were
        await t.page.click('[data-view="batches"]');
        await t.page.locator(".br-batch").first().waitFor();
        const back = (await mapCalls(t.page)).at(-1);
        assert.equal(back.kind, "jumpTo");
        assert.deepEqual(back.center, { lng: 174.78, lat: -41.28 });
        assert.equal(back.zoom, 5);
        assert.equal(await backdrop(t.page), "backdrop");
        assert.equal(await t.page.locator(HERE_MARKER).count(), 0);
        // a private batch: the card never moves the map
        const beforePrivate = (await mapCalls(t.page)).length;
        await openBatch(t.page, "synth-private batch-01");
        assert.equal((await mapCalls(t.page)).length, beforePrivate, "private coordinates never move the map");
        assert.equal(await t.page.locator('[data-act="satellite"]').count(), 0, "no Satellite without a point");
        // closing from a card: the map back too
        await t.page.click('[data-view="batches"]');
        await openBatch(t.page, "synth-a batch-01");
        assert.equal(await backdrop(t.page), "satellite");
        await t.page.click('.br-head [data-act="close"]');
        assert.equal(await t.page.locator(".br-pane").count(), 0);
        const closed = (await mapCalls(t.page)).at(-1);
        assert.deepEqual(closed.center, { lng: 174.78, lat: -41.28 });
        assert.equal(closed.zoom, 5);
        assert.equal(await backdrop(t.page), "backdrop");
        assert.equal(await t.page.locator(HERE_MARKER).count(), 0);
        assert.deepEqual(t.errors, []);
      } finally { await t.ctx.close(); }
    });
  }

  test(`late cards (${engine}): a repeated reference in another batch cannot supply a location`, { skip: absent(engine) }, async () => {
    const fx = structuredClone(FIXTURE);
    const first = fx.cards["synth-a batch-01"][0];
    const next = fx.cards["synth-review batch-01"][0];
    next.candidate_ref = first.candidate_ref;
    next.card.tiles = "barred";
    delete next.card.location;
    const t = await open(engine, LAPTOP, fx);
    try {
      await t.page.evaluate(() => {
        const call = window.__brCall;
        const wait = new Promise((resolve) => { window.releaseOldCard = resolve; });
        window.__brCall = async (kind, path, args) => {
          const row = await call(kind, path, args);
          if (path === "batchReview:card" && args.candidate_ref === "synth-a:c1" && args.batch_id === "synth-a batch-01") {
            window.oldCardReady = true;
            await wait;
          }
          return row;
        };
      });
      await openPanel(t.page);
      await t.page.click('.br-batch[data-batch-id="synth-a batch-01"]');
      await t.page.waitForFunction(() => window.oldCardReady);
      await t.page.click('[data-view="batches"]');
      await openBatch(t.page, "synth-review batch-01");
      assert.equal(await title(t.page), next.card.name);
      await t.page.evaluate(() => {
        window.releaseOldCard();
        return new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true))));
      });
      assert.equal(await title(t.page), next.card.name);
      assert.equal(await t.page.locator('[data-link="streetview"], #br-sv-host iframe, [data-act="satellite"]').count(), 0);
      assert.deepEqual(t.errors, []);
    } finally { await t.ctx.close(); }
  });

  test(`d1 (${engine}): a card with no point says "No exact location" and fits the map to its municipality's located cards, with no marker and no Street View`, { skip: absent(engine) }, async () => {
    const t = await open(engine, LAPTOP, noPointFixture());
    try {
      await openPanel(t.page);
      await openBatch(t.page, "synth-a batch-01");
      for (let i = 0; i < 3; i += 1) { await t.page.locator("#br-card-title").focus(); await t.page.keyboard.press("j"); await settled(t.page); }
      assert.equal(await title(t.page), "Synthetic Chapel 4");
      assert.match(await t.page.locator("#br-place").innerText(), /No exact location/);
      const fit = (await mapCalls(t.page)).at(-1);
      assert.equal(fit.kind, "fitBounds", "the map fits the municipality's located cards");
      assert.ok(fit.maxZoom <= 14);
      const [[w, s], [e, n]] = fit.bounds;
      assert.ok(w <= 170.02 && e >= 170.02 && s <= -40.02 && n >= -40.02, "the bounds hold card 2, in the same municipality");
      assert.equal(await t.page.locator(HERE_MARKER).count(), 0);
      assert.equal(await t.page.locator('[data-link="streetview"]').count(), 0);
      assert.deepEqual(t.errors, []);
    } finally { await t.ctx.close(); }
  });

  test(`d1 (${engine}): a card with no point and no located card in its municipality shows the batch view, never the last card's street`, { skip: absent(engine) }, async () => {
    const fx = structuredClone(FIXTURE);
    const r4 = fx.cards["synth-a batch-01"].find((r) => r.seq === 4);
    r4.card = { ...r4.card, location: null, municipality: "Synthetic Town Nowhere" };
    const t = await open(engine, LAPTOP, fx);
    try {
      await openPanel(t.page);
      await openBatch(t.page, "synth-a batch-01");
      for (let i = 0; i < 3; i += 1) { await t.page.locator("#br-card-title").focus(); await t.page.keyboard.press("j"); await settled(t.page); }
      assert.equal(await title(t.page), "Synthetic Chapel 4");
      assert.match(await t.page.locator("#br-place").innerText(), /No exact location/);
      assertBatchView(await mapCalls(t.page), "a card with no point and no located neighbour");
      assert.equal(await t.page.locator(HERE_MARKER).count(), 0);
      assert.deepEqual(t.errors, []);
    } finally { await t.ctx.close(); }
  });

  test(`r4 repair (${engine}): every disabled button in the panel, "Sign off together" among them, keeps 4.5:1 contrast against what lies under it`, { skip: absent(engine) }, async () => {
    const t = await open(engine, LAPTOP);
    try {
      await openPanel(t.page);
      await openBatch(t.page, "synth-a batch-01");
      await t.page.click('[data-view="signoff"]');
      await t.page.locator("#br-signoff-why").waitFor();
      const signOff = t.page.locator('[data-act="sign-off"]');
      assert.equal(await signOff.getAttribute("aria-disabled"), "true", "Sign off together waits for the sample");
      const ratio = await contrastOf(signOff);
      assert.ok(ratio >= 4.5, `Sign off together, disabled: ${ratio.toFixed(2)}:1`);
      // the read-only batch's answers are disabled too
      await t.page.click('[data-view="batches"]');
      await openBatch(t.page, "synth-local batch-01");
      const ratios = [];
      for (const b of await t.page.locator('.br-pane button:disabled, .br-pane button[aria-disabled="true"]').all()) if (await b.isVisible()) ratios.push([await b.innerText(), await contrastOf(b)]);
      assert.ok(ratios.length >= 3, "the read-only card's answers are disabled");
      for (const [name, r] of ratios) assert.ok(r >= 4.5, `${name}, disabled: ${r.toFixed(2)}:1`);
      assert.deepEqual(t.errors, []);
    } finally { await t.ctx.close(); }
  });

  test(`r4 repair (${engine}): a card opened by a pointer focuses its name with no drawn ring; one opened from the keyboard draws the ring`, { skip: absent(engine) }, async () => {
    const t = await open(engine, LAPTOP);
    try {
      await openPanel(t.page);
      await t.page.click('.br-batch[data-batch-id="synth-a batch-01"]');
      await settled(t.page);
      const ring = () => t.page.evaluate(() => { const el = document.activeElement; return { id: el && el.id, outline: el ? getComputedStyle(el).outlineStyle : "" }; });
      assert.deepEqual(await ring(), { id: "br-card-title", outline: "none" }, "focus on the name, no ring, after a click");
      await t.page.click('.br-answers [data-answer="unsure"]');
      await t.page.fill("#br-evidence", "Synthetic evidence line for a pointer");
      await t.page.click('.br-answers [data-answer="unsure"]');
      await t.page.waitForFunction(() => document.querySelector("#br-card-title")?.textContent === "Synthetic Chapel 2", null, { timeout: 10000 });
      await settled(t.page);
      assert.deepEqual(await ring(), { id: "br-card-title", outline: "none" }, "the next card opened by a tap: no ring");
      await t.page.keyboard.press("j");
      await settled(t.page);
      assert.deepEqual(await ring(), { id: "br-card-title", outline: "solid" }, "a card opened from the keyboard: the ring");
      assert.deepEqual(t.errors, []);
    } finally { await t.ctx.close(); }
  });

  test(`r4 repair (${engine}): at 375×812 the kit fixture's ticks and why lines each take one line or two, from the guide's short labels; the whole wording stays under More`, { skip: absent(engine) }, async () => {
    const t = await open(engine, PHONE, kitGuidesFixture());
    try {
      await openPanel(t.page);
      await openBatch(t.page, "synth-a batch-01");
      const total = Number((await t.page.locator("#br-card-state").innerText()).match(/of (\d+)/)[1]);
      let ticks = 0;
      for (let i = 0; i < total; i += 1) {
        if (i) { await t.page.locator("#br-card-title").focus(); await t.page.keyboard.press("j"); await settled(t.page); }
        const lines = await t.page.evaluate(() => [...document.querySelectorAll(".br-check > span, #br-why li")].map((el) => { const r = el.getBoundingClientRect(); const lh = parseFloat(getComputedStyle(el).lineHeight); return [el.textContent, Math.round(r.height / lh)]; }));
        for (const [text, n] of lines) assert.ok(n <= 2, `"${text}" takes ${n} lines at 375 px`);
        ticks += await t.page.locator(".br-check").count();
        // each label is its guide's, and the whole check is under More
        if (await t.page.locator(".br-check").count()) assert.equal(await t.page.locator("#br-how-full li").count(), await t.page.locator(".br-check").count());
      }
      assert.ok(ticks > 0);
      await t.page.screenshot({ path: join(OUT, `batch-review-r4-short-labels-375-${engine}.png`) });
      assert.deepEqual(t.errors, []);
    } finally { await t.ctx.close(); }
  });

  test(`d3 and d4 (${engine}): no button shows a key; the views are one segmented control; Hold batch is in the Sign-off view and the header says Held; axe finds nothing on the card, Sign-off and the list with the map's controls`, { skip: absent(engine) }, async () => {
    const t = await open(engine, LAPTOP);
    try {
      await openPanel(t.page);
      await openBatch(t.page, "synth-a batch-01");
      const keys = await t.page.locator(".br-pane button kbd").evaluateAll((els) => els.filter((e) => e.getBoundingClientRect().width > 0).length);
      assert.equal(keys, 0, "no key letters on buttons");
      const views = await t.page.locator(".br-views .br-seg > button").evaluateAll((els) => els.map((e) => [e.dataset.view, e.getAttribute("aria-pressed")]));
      assert.deepEqual(views, [["card", "true"], ["history", "false"], ["signoff", "false"]]);
      assert.match(await t.page.locator("#br-card-state").innerText(), /^1 of 7 · 4 need you$/);
      assert.equal(await t.page.locator("#br-hold").isVisible(), false);
      await t.page.click('[data-view="signoff"]');
      await t.page.locator("#br-signoff-why").waitFor();
      assert.equal(await t.page.locator("#br-hold").isVisible(), true, "Hold batch in the batch's own view");
      await t.page.click('[data-act="hold"]');
      await t.page.fill("#br-hold-reason", "Synthetic reason to hold");
      await t.page.click('.br-hold-form button[type="submit"]');
      await t.page.waitForFunction(() => /batch is held/.test(document.querySelector("#br-status")?.textContent || ""));
      assert.match(await t.page.locator("#br-sub").innerText(), /Held/);
      await t.page.click('[data-view="card"]');
      await t.page.locator(".br-card").waitFor();
      assert.match(await t.page.locator("#br-sub").innerText(), /Held/, "Held shows from the card too");
      if (AXE) {
        await t.page.addScriptTag({ content: readFileSync(AXE, "utf8") });
        const run = () => t.page.evaluate(async () => (await window.axe.run(".br-pane", { runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"] } })).violations.filter((v) => v.impact === "serious" || v.impact === "critical").map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`));
        const found = { card: await run() };
        await t.page.locator("#br-details > summary").click();
        found.more = await run();
        await t.page.click('[data-view="signoff"]');
        await t.page.locator("#br-signoff-why").waitFor();
        found.signoff = await run();
        await t.page.click('[data-view="batches"]');
        await t.page.locator(".br-batch").first().waitFor();
        found.list = await run();
        assert.deepEqual(found, { card: [], more: [], signoff: [], list: [] });
      }
      assert.deepEqual(t.errors, []);
    } finally { await t.ctx.close(); }
  });
}

// ---- d5: the sign-in page ---------------------------------------------------------
// a preview host whose backend says whether WorkOS and the passphrase are on;
// the page is served from this tree, the backend and workos are stood in
const ALIAS = "https://kit-preview.places-of-worship.pages.dev";
const MIME = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png", ".woff2": "font/woff2" };
async function previewSignIn(engine, size, config) {
  // the page's own policy would refuse axe's inline script, so axe runs with it set aside
  const ctx = await browsers[engine].newContext({ ...size, serviceWorkers: "block", bypassCSP: true });
  const errors = [];
  const other = new Set();
  await ctx.route(() => true, async (route) => {
    const url = new URL(route.request().url());
    if (url.protocol === "blob:" || url.protocol === "data:") return route.continue();
    if (url.origin === ALIAS) {
      const path = decodeURIComponent(url.pathname);
      let file = join(ROOT, `.${path.endsWith("/") ? `${path}index.html` : path}`);
      if (!existsSync(file) && !/\.[a-z0-9]+$/i.test(file) && existsSync(`${file}.html`)) file = `${file}.html`;
      if (!file.startsWith(ROOT) || !existsSync(file)) return route.fulfill({ status: 404, body: "not found" });
      return route.fulfill({ status: 200, contentType: MIME[(/\.[a-z0-9]+$/i.exec(file) || [""])[0]] || "application/octet-stream", body: readFileSync(file) });
    }
    const cors = { "access-control-allow-origin": ALIAS, "access-control-allow-headers": "content-type, authorization", "access-control-allow-methods": "POST, GET" };
    if (url.hostname === "bold-fly-61.convex.site" && url.pathname === "/preview/config") {
      if (config === null) return route.abort();
      return route.fulfill({ status: 200, contentType: "application/json", headers: cors, body: JSON.stringify(config) });
    }
    if (url.hostname === "bold-fly-61.convex.site" || url.hostname === "bold-fly-61.convex.cloud") {
      if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors });
      return route.fulfill({ status: 200, contentType: "application/json", headers: cors, body: JSON.stringify({ status: "success", value: null }) });
    }
    other.add(url.origin);
    return route.abort();
  });
  if (typeof ctx.routeWebSocket === "function") await ctx.routeWebSocket(/./, (ws) => { other.add(ws.url()); ws.close(); });
  const page = await ctx.newPage();
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.goto(`${ALIAS}/apps/global/sign-in`);
  await page.waitForFunction(() => document.querySelector("#sign-in-state")?.textContent !== undefined);
  await page.waitForTimeout(300);
  return { ctx, page, errors, other };
}
const visibleGo = (page) => page.locator(".pow-sign-in-go").evaluateAll((els) => els.filter((e) => e.getClientRects().length > 0 && getComputedStyle(e).visibility !== "hidden").map((e) => e.textContent.trim()));
const shown = (page, sel) => page.locator(sel).isVisible();

for (const engine of ENGINES) {
  test(`d5 (${engine}): on a preview with WorkOS on, the page shows one Sign in and one sentence; the passphrase shows beside it only while the passphrase switch is on, and the kit's test accounts never`, { skip: absent(engine), timeout: 120000 }, async () => {
    for (const config of [{ workos_client_id: "client_synthetic_kit", passphrase: false }, { workos_client_id: "client_synthetic_kit", passphrase: true }]) {
      for (const size of [LAPTOP, PHONE]) {
        const t = await previewSignIn(engine, size, config);
        try {
          await t.page.locator("#sign-in-workos").waitFor();
          assert.deepEqual(await visibleGo(t.page), ["Sign in"], "one Sign in");
          assert.equal(await t.page.locator("h1").innerText(), "Sign in");
          assert.equal(await shown(t.page, "#sign-in-preview"), config.passphrase, "the passphrase only while its switch is on");
          assert.equal(await shown(t.page, "#sign-in-test"), false, "no kit test accounts on a preview");
          const lede = (await t.page.locator("#sign-in-lede").innerText()).trim();
          assert.equal(lede.split(/(?<=[.!?])\s+/).length, 1, `one sentence (${lede})`);
          if (size === LAPTOP && config.passphrase === false) {
            await t.page.screenshot({ path: join(OUT, `batch-review-r4-sign-in-workos-${engine}.png`) });
            if (AXE) {
              await t.page.addScriptTag({ content: readFileSync(AXE, "utf8") });
              const v = await t.page.evaluate(async () => (await window.axe.run(document, { runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"] } })).violations.filter((x) => x.impact === "serious" || x.impact === "critical").map((x) => x.id));
              assert.deepEqual(v, [], "axe on the sign-in page");
            }
          }
          assert.deepEqual(t.errors, []);
          assert.deepEqual([...t.other].filter((o) => /convex|workos/.test(o)), []);
        } finally { await t.ctx.close(); }
      }
    }
  });

  test(`d5 (${engine}): on a preview with WorkOS off, the passphrase shows only while its switch is on; a backend that does not answer says so and offers no passphrase`, { skip: absent(engine), timeout: 120000 }, async () => {
    {
      const t = await previewSignIn(engine, LAPTOP, { workos_client_id: null, passphrase: true });
      try {
        await t.page.locator("#sign-in-preview").waitFor();
        assert.equal(await shown(t.page, "#sign-in-preview"), true, "the passphrase when the backend allows it");
        assert.equal(await shown(t.page, "#sign-in-workos"), false);
        if (AXE) {
          await t.page.addScriptTag({ content: readFileSync(AXE, "utf8") });
          const v = await t.page.evaluate(async () => (await window.axe.run(document, { runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"] } })).violations.filter((x) => x.impact === "serious" || x.impact === "critical").map((x) => x.id));
          assert.deepEqual(v, [], "axe on the passphrase page");
        }
        assert.deepEqual(t.errors, []);
      } finally { await t.ctx.close(); }
    }
    {
      const t = await previewSignIn(engine, LAPTOP, { workos_client_id: null, passphrase: false });
      try {
        await t.page.waitForFunction(() => /switched off/.test(document.querySelector("#sign-in-state")?.textContent || ""));
        assert.equal(await shown(t.page, "#sign-in-preview"), false);
        assert.equal(await shown(t.page, "#sign-in-workos"), false);
        assert.deepEqual(t.errors, []);
      } finally { await t.ctx.close(); }
    }
    {
      const t = await previewSignIn(engine, LAPTOP, null);
      try {
        await t.page.waitForFunction(() => /did not answer/.test(document.querySelector("#sign-in-state")?.textContent || ""));
        assert.equal(await shown(t.page, "#sign-in-preview"), false, "no passphrase when the backend does not answer");
        assert.equal(await shown(t.page, "#sign-in-workos"), false);
        assert.deepEqual(t.errors, []);
      } finally { await t.ctx.close(); }
    }
  });

  test(`d5 (${engine}): off a preview the page keeps its one Sign in link to the portal, under one heading`, { skip: absent(engine) }, async () => {
    const ctx = await browsers[engine].newContext(PHONE);
    await ctx.route((url) => HOSTED.test(url.hostname), (route) => { liveAttempts.push(route.request().url()); return route.abort(); });
    try {
      const page = await ctx.newPage();
      const errors = [];
      page.on("pageerror", (e) => errors.push(String(e)));
      await page.goto(`${SITE}/apps/global/sign-in.html`);
      await page.locator("#sign-in-portal").waitFor();
      assert.equal(await page.locator("h1").count(), 1);
      assert.equal(await page.locator("h1").innerText(), "Sign in");
      assert.equal(await page.locator("#sign-in-portal").innerText(), "Sign in");
      assert.equal(await shown(page, "#sign-in-workos"), false);
      assert.equal(await shown(page, "#sign-in-preview"), false);
      const wide = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      assert.ok(wide <= 1, "no sideways scroll at 375 px");
      assert.deepEqual(errors, []);
    } finally { await ctx.close(); }
  });
}

// ---- d1 on the real map, against the kit's own backend ---------------------------
// the global map signed in as the kit's lead: a card with a point centres the
// map on it at street zoom (the page's own #map= address says where the map
// is), its marker lies clear of the panel, and closing the panel puts the map
// back. read only: nothing is decided. tiles are the kit's basemap stand-in
for (const engine of ENGINES) {
  for (const [label, size] of [["1280×800", LAPTOP], ["375×812", PHONE]]) {
  test(`d1 on the map (${engine}, ${label}): on the global map a card with a point centres the map on it at zoom 17, its marker clear of the panel; the panel leaves the top bar, the bottom bar and the map's controls uncovered; closing the panel puts the map back`, { skip: onBackend || absent(engine), timeout: 120000 }, async () => {
    const loaded = spawnSync(process.execPath, [IMPORT_ENTRY, "--file", FIXTURE_FILE], { cwd: ROOT, encoding: "utf8", env: { ...process.env, CONVEX_DEPLOYMENT: "", CONVEX_DEPLOY_KEY: "", CONVEX_URL: "" } });
    assert.equal(loaded.status, 0, loaded.stdout + loaded.stderr);
    const fixture = JSON.parse(readFileSync(FIXTURE_FILE, "utf8"));
    const located = new Map(fixture.batches.flatMap((b) => b.cards).filter((c) => c.card && c.card.location && c.card.tiles === "allowed" && !(c.flags || []).length).map((c) => [c.candidate_ref, c.card.location]));
    const ctx = await browsers[engine].newContext(size);
    await ctx.route((url) => HOSTED.test(url.hostname), (route) => { liveAttempts.push(route.request().url()); return route.abort(); });
    // the layout with Focus off (a phone's default is on; batch-review-r5 tests Focus)
    await ctx.addInitScript(() => { try { localStorage.setItem("powBatchFocus:v1", "off"); } catch {} });
    try {
      const page = await ctx.newPage();
      const start = "16/-41.2780/174.7790";
      await page.goto(`${SITE}/apps/global/sign-in.html?return=${encodeURIComponent(`${SITE}/apps/global/#map=${start}`)}`);
      await page.click('button[data-subject="kit-lead"]');
      await page.waitForURL(/\/apps\/global\//);
      await page.waitForFunction(() => window.__DATAMAP_FIRST_IDLE__ === true && document.body.classList.contains("pow-signed-in"), null, { timeout: 45000 });
      const note = page.locator("#onboard-dismiss");
      if (await note.isVisible().catch(() => false)) await note.click();
      const where = () => page.evaluate(() => { const m = /map=([\d.]+)\/(-?[\d.]+)\/(-?[\d.]+)/.exec(location.hash); return m ? { z: Number(m[1]), lat: Number(m[2]), lon: Number(m[3]) } : null; });
      const before = await where();
      await page.click(size === PHONE ? "#contribute-go" : "#contribute-toggle");
      await page.locator("#pow-batch-review-open").click();
      await page.locator(".br-batch").first().waitFor({ timeout: 15000 });
      // the batch whose cards include one the map may show
      const batch = fixture.batches.find((b) => b.cards.some((c) => located.has(c.candidate_ref)));
      assert.ok(batch, "the fixture holds a card with a point the map may show");
      await page.click(`.br-batch[data-batch-id="${batch.batch.batch_id}"]`);
      await page.waitForFunction(() => document.querySelector(".br-card")?.getAttribute("data-full") === "true", null, { timeout: 15000 });
      for (let i = 0; i < batch.cards.length && !(await page.locator(HERE_MARKER).count()); i += 1) {
        await page.locator("#br-card-title").focus();
        await page.keyboard.press("j");
        await page.waitForTimeout(400);
      }
      const marker = page.locator(HERE_MARKER);
      await marker.waitFor({ timeout: 10000 });
      const ref = await marker.getAttribute("data-ref");
      const at = located.get(ref);
      assert.ok(at, `the marked card (${ref}) has a point`);
      await page.waitForFunction(({ lat, lon }) => { const m = /map=([\d.]+)\/(-?[\d.]+)\/(-?[\d.]+)/.exec(location.hash); return m && Math.abs(Number(m[2]) - lat) < 0.001 && Math.abs(Number(m[3]) - lon) < 0.001; }, at, { timeout: 10000 });
      const now = await where();
      assert.ok(Math.abs(now.z - 17) < 0.5, `street zoom (${now.z})`);
      const m = await marker.boundingBox();
      const pane = await page.locator(".br-pane").boundingBox();
      if (size === LAPTOP) assert.ok(m && m.x + m.width <= pane.x, `the marker (to ${m && Math.round(m.x + m.width)} px) is left of the panel (from ${Math.round(pane.x)} px)`);
      else assert.ok(m && m.y + m.height <= pane.y, `the marker (to ${m && Math.round(m.y + m.height)} px) is above the panel (from ${Math.round(pane.y)} px)`);
      assert.ok(m.y >= 0 && m.y + m.height <= size.viewport.height, "the marker is on the screen");
      // the site's top bar, its bottom bar and the map's controls are each the element at their points
      const checked = await uncoveredChrome(page);
      for (const [what, ok] of checked) assert.ok(ok, `${what} is covered by the panel`);
      assert.ok(checked.some(([w]) => w.startsWith("bottom bar")), "the bottom bar shows");
      // on a phone the count pill leaves the strip of map while the panel is open (batch-review-r5, e4)
      if (size === LAPTOP) assert.ok(checked.some(([w]) => w.startsWith("top bar")), "the top bar shows");
      if (size === LAPTOP) assert.ok(checked.some(([w]) => w.startsWith("map controls")), "the zoom controls show");
      await page.screenshot({ path: join(OUT, `batch-review-r4-on-map-${size.viewport.width}-${engine}.png`) });
      await page.click('.br-head [data-act="close"]');
      await page.waitForFunction((b) => { const m = /map=([\d.]+)\/(-?[\d.]+)\/(-?[\d.]+)/.exec(location.hash); return m && Math.abs(Number(m[1]) - b.z) < 0.05 && Math.abs(Number(m[2]) - b.lat) < 0.001 && Math.abs(Number(m[3]) - b.lon) < 0.001; }, before, { timeout: 10000 });
      assert.equal(await page.locator(HERE_MARKER).count(), 0);
    } finally { await ctx.close(); }
  });
  }
}

// the site's chrome a sheet must leave clear (the Places panel's rule): each
// visible piece of the top bar, the bottom bar and the map's controls is the
// element at its centre and near both its ends
function uncoveredChrome(page) {
  return page.evaluate(() => {
    const out = [];
    const targets = [...document.querySelectorAll("#top-center-controls > *, #counts-bar, #basemapSelect, #bottom-actions > *, .maplibregl-ctrl-bottom-right .maplibregl-ctrl-zoom-in, .maplibregl-ctrl-bottom-right .maplibregl-ctrl-zoom-out")];
    for (const el of targets) {
      const r = el.getBoundingClientRect();
      const cs = getComputedStyle(el);
      if (r.width < 8 || r.height < 8 || cs.visibility === "hidden" || cs.display === "none" || r.bottom <= 0 || r.top >= innerHeight || r.right <= 0 || r.left >= innerWidth) continue;
      const group = el.closest("#bottom-actions") ? "bottom bar" : el.closest(".maplibregl-ctrl-bottom-right") ? "map controls" : "top bar";
      const name = `${group}: ${el.id ? `#${el.id}` : el.className ? `.${String(el.className).split(" ")[0]}` : el.tagName.toLowerCase()}`;
      const y = r.top + r.height / 2;
      const ok = [r.left + 4, r.left + r.width / 2, r.right - 4].every((x) => { const at = document.elementFromPoint(Math.min(innerWidth - 1, Math.max(0, x)), y); return Boolean(at && (at === el || el.contains(at) || at.contains(el))); });
      out.push([name, ok]);
    }
    return out;
  });
}

// ---- sign-out in another tab closes the batch review (panel.js leave) --------------
for (const engine of ENGINES) {
  test(`r4 repair (${engine}): sign-out in another tab closes the batch review at once: its sheet, its marker and its keys go`, { skip: onBackend || absent(engine), timeout: 120000 }, async () => {
    const loaded = spawnSync(process.execPath, [IMPORT_ENTRY, "--file", FIXTURE_FILE], { cwd: ROOT, encoding: "utf8", env: { ...process.env, CONVEX_DEPLOYMENT: "", CONVEX_DEPLOY_KEY: "", CONVEX_URL: "" } });
    assert.equal(loaded.status, 0, loaded.stdout + loaded.stderr);
    const fixture = JSON.parse(readFileSync(FIXTURE_FILE, "utf8"));
    const ctx = await browsers[engine].newContext(LAPTOP);
    await ctx.route((url) => HOSTED.test(url.hostname), (route) => { liveAttempts.push(route.request().url()); return route.abort(); });
    try {
      const page = await ctx.newPage();
      const errors = [];
      page.on("pageerror", (e) => errors.push(String(e)));
      await page.goto(`${SITE}/apps/global/sign-in.html?return=${encodeURIComponent(`${SITE}/apps/global/#map=16/-41.2780/174.7790`)}`);
      await page.click('button[data-subject="kit-lead"]');
      await page.waitForURL(/\/apps\/global\//);
      await page.waitForFunction(() => window.__DATAMAP_FIRST_IDLE__ === true && document.body.classList.contains("pow-signed-in"), null, { timeout: 45000 });
      const note = page.locator("#onboard-dismiss");
      if (await note.isVisible().catch(() => false)) await note.click();
      await page.click("#contribute-toggle");
      await page.locator("#pow-batch-review-open").click();
      await page.locator(".br-batch").first().waitFor({ timeout: 15000 });
      const batch = fixture.batches.find((b) => b.cards.some((c) => c.card && c.card.location && c.card.tiles === "allowed" && !(c.flags || []).length));
      await page.click(`.br-batch[data-batch-id="${batch.batch.batch_id}"]`);
      await page.waitForFunction(() => document.querySelector(".br-card")?.getAttribute("data-full") === "true", null, { timeout: 15000 });
      for (let i = 0; i < batch.cards.length && !(await page.locator(HERE_MARKER).count()); i += 1) {
        await page.locator("#br-card-title").focus();
        await page.keyboard.press("j");
        await page.waitForTimeout(400);
      }
      await page.locator(HERE_MARKER).waitFor({ timeout: 10000 });
      await page.evaluate(() => { window.__brKeysAfter = 0; document.addEventListener("keydown", () => { window.__brKeysAfter += 1; }); });
      const second = await ctx.newPage();
      await second.goto(`${SITE}/apps/global/sign-in.html`);
      await second.evaluate(() => localStorage.removeItem("powConvexAuth:v1"));
      await page.waitForFunction(() => !document.querySelector(".br-pane") && !document.querySelector(".br-marker, .br-mark") && !document.body.classList.contains("br-open"), null, { timeout: 1500, polling: "raf" });
      // a key after the sheet has gone reaches no batch-review handler (none
      // throws, none acts on the removed card)
      await page.keyboard.press("j");
      assert.equal(await page.evaluate(() => window.__brKeysAfter), 1, "the signed-out page received the key");
      assert.deepEqual(errors, []);
      // let the context close both tabs together. a routed webkit tab can stall on close.
    } finally { await ctx.close(); }
  });
}
