// round 5 of the batch-review climb: the Focus switch. a switch in the
// panel's header (e1) gives the card the whole screen between the site's top
// bar and its bottom bar, with a small map of the place at the card's top
// (e2); a tap on the small map returns to the big map on the place (e3); with
// Focus off on a phone, the count pill and the load notice leave the strip of
// map above the panel and the panel carries Retry (e4); closing and a
// sign-out in another tab remove the small map (e5); no request reaches the
// basemap host (e6); screenshots of Focus on and off (e7). round 5's repair:
// on a phone the card has more room with Focus on, and its first lines show
// (e11); the small map is made on the card's new backdrop (e12); a panel
// closed while a batch loads makes nothing later (e13); the card's Satellite
// button is the person's choice (e14). the panel runs on
// the stub harness with stand-ins for the map and the map library, and on the
// global map against the kit's own backend. synthetic data only
import assert from "node:assert/strict";
import test, { after, before } from "node:test";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { KEYS_PATH } from "../lib/backend.mjs";
import { loadOrCreateKeys, mintToken } from "../lib/issuer.mjs";
import { assertLocalBackend } from "../lib/local-switch.mjs";
import { ENGINES, HOSTED, LAPTOP, PHONE, SITE, engineInstalled, launch } from "../lib/browser.mjs";
import { STAND_IN_HEADER, isMaptilerUrl, maptilerStats, servedByStub } from "../lib/maptiler-stub.mjs";
import { FIXTURE, HARNESS_HTML, HARNESS_PATH, card, installStub, row } from "../lib/batch-review-stub.mjs";

const ROOT = process.env.POW_KIT_ROOT || process.cwd();
// the card on screen's marker on the big map: its emphasised mark among the
// batch's marks, or its own marker where it has no mark (a flagged card)
const HERE_MARKER = '.br-marker, .br-mark[data-current="true"]';
const OUT = join(ROOT, "tools/portal-kit/out");
mkdirSync(OUT, { recursive: true });
const HARNESS = SITE + HARNESS_PATH;
const FOCUS_KEY = "powBatchFocus:v1";
const FIXTURE_FILE = join(ROOT, "tools/portal-kit/fixture/batch-review/import.json");
const IMPORT_ENTRY = join(ROOT, "tools/batch-review/import.mjs");
async function backendHasBatchReview() {
  if (process.env.POW_KIT_NO_BACKEND === "1" || !process.env.POW_KIT_CLOUD) return false;
  try {
    const cloud = assertLocalBackend(process.env.POW_KIT_CLOUD);
    const res = await fetch(cloud + "/api/query", { method: "POST", headers: { "content-type": "application/json", authorization: "Bearer " + mintToken(loadOrCreateKeys(KEYS_PATH), "kit-lead") }, body: JSON.stringify({ path: "batchReview:listBatches", args: {}, format: "json" }) });
    return (await res.json()).status === "success";
  } catch { return false; }
}
const onBackend = (await backendHasBatchReview()) && existsSync(FIXTURE_FILE) && existsSync(IMPORT_ENTRY) ? false : "needs the kit's backend with the batch-review functions, the import entry and the shared fixture";
const liveAttempts = [];
const basemapHits = [];
const basemapPending = [];
const browsers = {};
const absent = (engine) => (engineInstalled(engine) ? false : engine + " is not installed on this machine");
before(async () => { for (const e of ENGINES) if (!absent(e)) browsers[e] = await launch(e); });
after(async () => {
  await Promise.all(basemapPending);
  for (const b of Object.values(browsers)) await b.close();
  assert.deepEqual(liveAttempts, [], "no request or socket may reach a hosted backend");
  // e6: every request for the basemap host was answered by the kit's stand-in
  // a page's request the site's service worker answered: the worker's own
  // request went through the stand-in (chromium's route, or the proxy each
  // context of another engine uses), which refuses anything else
  assert.deepEqual(basemapHits.filter((h) => !h.stub && !h.fromWorker).map((h) => h.url + (h.how ? " " + h.how : "")), [], "no request reaches the basemap host");
  assert.deepEqual(maptilerStats().refused, [], "no request tried to leave for the basemap host");
});
// every request to the basemap host is recorded with whether the stand-in
// answered it (by route, or through the kit's proxy, which marks its answers)
function watchBasemap(ctx) {
  ctx.on("requestfinished", (r) => {
    if (!isMaptilerUrl(r.url())) return;
    const url = r.url().split("?")[0];
    basemapPending.push(r.response().then((res) => {
      const stub = servedByStub(r) || Boolean(res && res.headers()[STAND_IN_HEADER]);
      // a page's request the site's service worker answered from what the stand-in gave it
      basemapHits.push({ url, stub, fromWorker: Boolean(res && res.fromServiceWorker()) });
    }).catch(() => { basemapHits.push({ url, stub: false, how: "no response" }); }));
  });
  // a request the page itself cancelled (a style replaced while it loads) is not one that left
  ctx.on("requestfailed", (r) => { if (isMaptilerUrl(r.url()) && !/ABORTED|cancelled/i.test((r.failure() && r.failure().errorText) || "")) basemapHits.push({ url: r.url().split("?")[0], stub: false, how: "failed " + (r.failure() && r.failure().errorText) }); });
}

// ---- the harness: the site's top bar (the count pill), its load notice, a
// stand-in for the big map, and a stand-in map library whose Map records
// what the inset asks of it
const OPEN_CALL = 'openBatchReview({ call: window.__brCall, userKey: "kit-lead", opener: document.getElementById("opener") })';
assert.ok(HARNESS_HTML.includes(OPEN_CALL), "the harness opens the panel as this test expects");
const CHROME = '<div id="counts-wrap" class="shell-top-centre"><div id="counts-bar"><span class="shell-pill" style="display:inline-flex;min-height:44px;align-items:center;padding:0 14px">Counts unavailable</span></div></div>'
  + '<div id="map-banner" class="shell-banner" role="alert"><p id="map-banner-text" style="margin:0">Some or all places could not load here. This is not an absence of places.</p><button type="button" id="map-banner-retry">Retry</button></div>';
const MAP_HARNESS = HARNESS_HTML
  .replace(OPEN_CALL, () => 'openBatchReview({ call: window.__brCall, userKey: "kit-lead", opener: document.getElementById("opener"), map: window.__fakeMap, maplibregl: window.__fakeGl })')
  .replace('<button type="button" id="opener">', () => CHROME + '<button type="button" id="opener">');
function fakeMap(opts) {
  window.__mapCalls = [];
  window.__insets = [];
  window.__retries = 0;
  document.addEventListener("click", (e) => { if (e.target && e.target.id === "map-banner-retry") window.__retries += 1; }, true);
  const plain = (o) => JSON.parse(JSON.stringify(o));
  window.__fakeMap = {
    c: { lng: 174.78, lat: -41.28 }, z: 5,
    getCenter() { return { ...this.c }; },
    getZoom() { return this.z; },
    getBearing() { return 0; },
    getPitch() { return 0; },
    getPadding() { return { top: 0, bottom: 0, left: 0, right: 0 }; },
    getMaxZoom() { return 22; },
    getStyle() {
      return { version: 8, sources: { base: { type: "vector", tiles: ["https://tiles.invalid/{z}/{x}/{y}.pbf"], attribution: '<a href="https://example.invalid">© Synthetic tiles</a>' }, drawn: { type: "geojson", data: { type: "FeatureCollection", features: [] } } }, layers: [{ id: "bg", type: "background" }, { id: "land", type: "fill", source: "base", "source-layer": "land" }, { id: "dots", type: "circle", source: "drawn" }] };
    },
    jumpTo(o) { window.__mapCalls.push({ kind: "jumpTo", ...plain(o) }); if (o.center) this.c = Array.isArray(o.center) ? { lng: o.center[0], lat: o.center[1] } : { ...o.center }; if (o.zoom != null) this.z = o.zoom; },
    fitBounds(b, o) { window.__mapCalls.push({ kind: "fitBounds", bounds: plain(b), ...plain(o || {}) }); },
  };
  // opts.backdrop: a backdrop menu (streets, satellite) whose change makes
  // the big map load a new style, as the site's does: no style until it has
  // loaded, then style.load
  if (opts && opts.backdrop) {
    const big = window.__fakeMap;
    const base = big.getStyle;
    big.h = {};
    big.loading = false;
    big.backdrop = "streets";
    big.on = function (ev, f) { (this.h[ev] ||= []).push(f); return this; };
    big.once = big.on;
    big.off = function (ev, f) { this.h[ev] = (this.h[ev] || []).filter((x) => x !== f); return this; };
    big.isStyleLoaded = function () { return !this.loading; };
    big.getStyle = function () { if (this.loading) return undefined; const s = base.call(this); s.sources.base.tiles = ["https://tiles.invalid/" + this.backdrop + "/{z}/{x}/{y}.pbf"]; return s; };
    window.__styleSwitches = [];
    document.addEventListener("DOMContentLoaded", () => {
      const sel = document.createElement("select");
      sel.id = "basemapSelect";
      sel.innerHTML = '<option value="streets">Streets</option><option value="satellite">Satellite</option>';
      sel.addEventListener("change", (e) => {
        window.__styleSwitches.push({ to: sel.value, auto: Boolean(e.powAuto) });
        big.loading = true;
        setTimeout(() => { big.loading = false; big.backdrop = sel.value; for (const f of big.h["style.load"] || []) f({}); }, 80);
      });
      document.body.appendChild(sel);
    });
  }
  class Marker {
    constructor(o) { this.el = o.element; }
    setLngLat(at) { this.at = at; this.el.dataset.at = at.join(","); return this; }
    addTo() { document.body.appendChild(this.el); return this; }
    remove() { this.el.remove(); }
  }
  // the map library's Map, as the inset uses it; opts.styleFails fires a
  // style error before the map loads
  class Map {
    constructor(o) {
      this.o = o; this.center = o.center; this.zoom = o.zoom; this.removed = false; this.h = {};
      this.style = plain(o.style);
      this.canvas = document.createElement("canvas");
      this.canvas.className = "fake-inset-canvas";
      o.container.appendChild(this.canvas);
      window.__insets.push(this);
      setTimeout(() => (opts && opts.styleFails ? this.fire("error", { error: new Error("style") }) : this.fire("load", {})), 0);
    }
    on(ev, f) { (this.h[ev] ||= []).push(f); return this; }
    once(ev, f) { return this.on(ev, f); }
    fire(ev, e) { for (const f of this.h[ev] || []) f(e); }
    resize() {}
    setStyle(s) { this.restyled = (this.restyled || 0) + 1; this.style = plain(s); }
    jumpTo(o) { this.center = o.center; this.zoom = o.zoom; }
    remove() { this.removed = true; this.canvas.remove(); }
  }
  window.__fakeGl = opts && opts.noMap ? { Marker } : { Marker, Map };
}
async function open(engine, size = LAPTOP, { focus = null, opts = {}, fixture = FIXTURE } = {}) {
  const ctx = await browsers[engine].newContext(size);
  const errors = [];
  watchBasemap(ctx);
  await ctx.route((url) => HOSTED.test(url.hostname), (route) => { liveAttempts.push(route.request().url()); return route.abort(); });
  await ctx.route(HARNESS, (route) => route.fulfill({ status: 200, contentType: "text/html", body: MAP_HARNESS }));
  await ctx.addInitScript(installStub, fixture);
  await ctx.addInitScript(fakeMap, opts);
  if (focus !== null) await ctx.addInitScript(([k, v]) => { try { localStorage.setItem(k, v); } catch {} }, [FOCUS_KEY, focus ? "on" : "off"]);
  const page = await ctx.newPage();
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.goto(HARNESS);
  await page.waitForFunction(() => window.__ready === true);
  return { ctx, page, errors };
}
// a synthetic batch of n located, unflagged cards (the stand-in pages it two cards at a time)
function bigBatchFixture(n) {
  const fx = structuredClone(FIXTURE);
  fx.cards["synth-a batch-01"] = Array.from({ length: n }, (_, k) => ({ ...row(k + 1, "needs_you"), card: card(k + 1, { municipality: "Synthetic Town " + (k + 1) }), candidate_ref: "synth-a:c" + (k + 1), card_hash: "sha256:" + "a".repeat(8) + (k + 1), preview_card_digest: "sha256:" + "d".repeat(8) + (k + 1) }));
  return fx;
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
  await page.click('.br-batch[data-batch-id="' + id + '"]');
  await settled(page);
}
const pressed = (page) => page.locator('.br-head [data-act="focus"]').getAttribute("aria-pressed");
const lastInset = (page) => page.evaluate(() => { const m = window.__insets.at(-1); return m ? { center: m.center, zoom: m.zoom, removed: m.removed, style: m.style, interactive: m.o.interactive } : null; });
// the panel's box against the space between the site's bars: the top bar's
// foot (the top of the panel today on a laptop) and the bottom bar's clearance
function between(page) {
  return page.evaluate(() => {
    const r = document.querySelector(".br-pane").getBoundingClientRect();
    const probe = document.createElement("div");
    probe.style.cssText = "position:fixed;top:calc(var(--safe-top) + 60px);left:var(--safe-left);right:var(--safe-right);bottom:calc(var(--bar-clear, 64px) + " + (innerWidth <= 700 ? 4 : 8) + "px)";
    document.querySelector(".map-chrome").appendChild(probe);
    const p = probe.getBoundingClientRect();
    probe.remove();
    return { pane: { top: r.top, bottom: r.bottom, left: r.left, right: r.right }, room: { top: p.top, bottom: p.bottom, left: p.left, right: p.right }, W: innerWidth, H: innerHeight };
  });
}
// points over the panel's box (inside its rounded corners): each must hit the panel itself
function coveredPoints(page) {
  return page.evaluate(() => {
    const pane = document.querySelector(".br-pane");
    const r = pane.getBoundingClientRect();
    const bad = [];
    for (let i = 0; i <= 8; i += 1) for (let j = 0; j <= 8; j += 1) {
      const x = r.left + 8 + ((r.width - 16) * i) / 8;
      const y = r.top + 8 + ((r.height - 16) * j) / 8;
      const at = document.elementFromPoint(x, y);
      if (!at || !pane.contains(at)) bad.push(Math.round(x) + "," + Math.round(y) + ": " + (at ? at.id || at.className || at.tagName : "nothing"));
    }
    return bad;
  });
}
// whether an element shows inside a band of the screen
function intersects(page, sel, top, bottom) {
  return page.evaluate(([s, t, b]) => {
    const el = document.querySelector(s);
    if (!el) return false;
    const cs = getComputedStyle(el);
    if (el.hidden || cs.display === "none" || cs.visibility === "hidden") return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0 && r.bottom > t && r.top < b;
  }, [sel, top, bottom]);
}

for (const engine of ENGINES) {
  test("e1 (" + engine + "): the Focus switch is in the header, in the tab order after the title; off by default at 1280 px and on at 375 px; it toggles, aria-pressed follows, and the state survives a reload", { skip: absent(engine) }, async () => {
    for (const [size, def] of [[LAPTOP, "false"], [PHONE, "true"]]) {
      const t = await open(engine, size);
      try {
        await openPanel(t.page);
        assert.equal(await pressed(t.page), def, size.viewport.width + " px default");
        assert.equal(await t.page.locator('.br-head [data-act="focus"]').innerText(), "Focus");
        assert.equal(await t.page.evaluate(() => document.body.classList.contains("br-focus")), def === "true");
        // from the title, Tab reaches the switch next
        await t.page.locator("#br-title").focus();
        await t.page.keyboard.press("Tab");
        assert.equal(await t.page.evaluate(() => document.activeElement && document.activeElement.getAttribute("data-act")), "focus", "Tab from the title reaches the switch");
        await t.page.keyboard.press("Enter");
        const flipped = def === "true" ? "false" : "true";
        assert.equal(await pressed(t.page), flipped, "the switch toggles from the keyboard");
        assert.equal(await t.page.evaluate(() => document.body.classList.contains("br-focus")), flipped === "true");
        await t.page.reload();
        await t.page.waitForFunction(() => window.__ready === true);
        await openPanel(t.page);
        assert.equal(await pressed(t.page), flipped, "the state survives a reload");
        await t.page.click('.br-head [data-act="focus"]');
        assert.equal(await pressed(t.page), def);
        assert.deepEqual(t.errors, []);
      } finally { await t.ctx.close(); }
    }
  });

  for (const [label, size] of [["1280×800", LAPTOP], ["375×812", PHONE]]) {
    test("e2 (" + engine + ", " + label + "): Focus on, the panel fills the space between the site's top bar and its bottom bar and nothing covers it; the small map shows the card's place with its marker at street zoom, from the big map's style less its drawn data, and follows the next card; a card the map may not show has none", { skip: absent(engine) }, async () => {
      const t = await open(engine, size, { focus: true });
      try {
        await openPanel(t.page);
        await openBatch(t.page, "synth-a batch-01");
        const box = await between(t.page);
        for (const k of ["top", "bottom", "left", "right"]) assert.ok(Math.abs(box.pane[k] - box.room[k]) <= 1, "the panel's " + k + " (" + Math.round(box.pane[k]) + ") is the room's (" + Math.round(box.room[k]) + ")");
        assert.ok(box.pane.right - box.pane.left >= box.W - 2 * 16, "the panel spans the screen");
        assert.deepEqual(await coveredPoints(t.page), [], "nothing covers the panel");
        assert.equal(await intersects(t.page, "#map-banner", box.pane.top, box.pane.bottom), false, "the load notice is not over the panel");
        assert.equal(await t.page.locator("#br-mapnote").isVisible(), true, "the panel carries the load notice");
        // the small map: card 1, street zoom, its marker, not interactive
        const inset = t.page.locator("#br-inset");
        assert.equal(await inset.isVisible(), true);
        const m = await lastInset(t.page);
        assert.deepEqual(m.center, [170.01, -40.01]);
        assert.equal(m.zoom, 17);
        assert.equal(m.interactive, false);
        assert.deepEqual(Object.keys(m.style.sources), ["base"], "the big map's sources, less its drawn data");
        assert.deepEqual(m.style.layers.map((l) => l.id), ["bg", "land"]);
        assert.equal(await t.page.locator(".br-inset-marker").getAttribute("data-at"), "170.01,-40.01");
        assert.match(await t.page.locator("#br-inset-credit").innerText(), /© Synthetic tiles/);
        const mapBox = await t.page.locator("#br-inset-map").boundingBox();
        const tall = size === LAPTOP ? 120 : 88;
        assert.ok(Math.abs(mapBox.height - tall) <= 1, "the map is " + tall + " px tall (" + mapBox.height + ")");
        if (size === LAPTOP) assert.ok(mapBox.width <= 200, "at most 200 px wide on a laptop (" + mapBox.width + ")");
        else assert.ok(mapBox.width >= box.pane.right - box.pane.left - 2 * 14, "the card's width on a phone (" + mapBox.width + ")");
        assert.ok(mapBox.y < (await t.page.locator("#br-card-title").boundingBox()).y, "at the card's top");
        // the next card moves it, the same one map
        await t.page.locator("#br-card-title").focus();
        await t.page.keyboard.press("j");
        await settled(t.page);
        assert.equal(await t.page.evaluate(() => window.__insets.length), 1, "one small map, made once");
        assert.deepEqual((await lastInset(t.page)).center, [170.02, -40.02]);
        assert.equal(await t.page.locator(".br-inset-marker").getAttribute("data-at"), "170.02,-40.02");
        // card 3's location is flagged: no small map
        await t.page.keyboard.press("j");
        await settled(t.page);
        assert.equal(await inset.isVisible(), false, "no small map for a point the map may not show");
        // History: none either; back on a card with a point it returns
        await t.page.keyboard.press("h");
        await t.page.waitForTimeout(300);
        assert.equal(await inset.isVisible(), false);
        await t.page.keyboard.press("r");
        await settled(t.page);
        await t.page.keyboard.press("k");
        await settled(t.page);
        assert.equal(await inset.isVisible(), true);
        assert.deepEqual((await lastInset(t.page)).center, [170.02, -40.02]);
        assert.deepEqual(t.errors, []);
      } finally { await t.ctx.close(); }
    });
  }

  test("e2 (" + engine + "): where the map library has no map, or the style fails before the map loads, the small map shows the place's coordinates and the card works", { skip: absent(engine) }, async () => {
    for (const opts of [{ noMap: true }, { styleFails: true }]) {
      const t = await open(engine, LAPTOP, { focus: true, opts });
      try {
        await openPanel(t.page);
        await openBatch(t.page, "synth-a batch-01");
        await t.page.waitForFunction(() => document.querySelector("#br-inset")?.dataset.inset === "text");
        assert.equal(await t.page.locator(".br-inset-text").innerText(), "-40.01000, 170.01000", JSON.stringify(opts));
        await t.page.locator("#br-card-title").focus();
        await t.page.keyboard.press("j");
        await settled(t.page);
        assert.equal(await t.page.locator(".br-inset-text").innerText(), "-40.02000, 170.02000");
        assert.equal(await t.page.locator("#br-card-title").innerText(), "Synthetic Chapel 2", "the card works");
        assert.deepEqual(t.errors, []);
      } finally { await t.ctx.close(); }
    }
  });

  for (const [label, size] of [["1280×800", LAPTOP], ["375×812", PHONE]]) {
    test("e3 (" + engine + ", " + label + "): a tap on the small map turns Focus off and the big map is centred on the place, padded clear of the panel", { skip: absent(engine) }, async () => {
      const t = await open(engine, size, { focus: true });
      try {
        await openPanel(t.page);
        await openBatch(t.page, "synth-a batch-01");
        await t.page.locator("#br-card-title").focus();
        await t.page.keyboard.press("j");
        await settled(t.page);
        await t.page.click('[data-act="inset"]');
        assert.equal(await pressed(t.page), "false");
        assert.equal(await t.page.locator("#br-inset").isVisible(), false);
        assert.equal(await t.page.evaluate(() => document.activeElement && document.activeElement.getAttribute("data-act")), "focus", "focus moves to the switch");
        const jump = (await t.page.evaluate(() => window.__mapCalls.slice())).filter((c) => c.kind === "jumpTo").at(-1);
        assert.deepEqual(jump.center, [170.02, -40.02]);
        assert.equal(jump.zoom, 17);
        const pane = await t.page.locator(".br-pane").boundingBox();
        if (size === LAPTOP) assert.ok(jump.padding.right >= size.viewport.width - pane.x, "padded clear of the panel at the right");
        else assert.ok(pane.y >= 120 && jump.padding.bottom >= size.viewport.height - pane.y, "padded clear of the panel below the strip");
        assert.equal(await t.page.locator('.br-marker[data-ref="synth-a:c2"], .br-mark[data-current="true"][data-ref="synth-a:c2"]').count(), 1, "the big map's marker on the place");
        assert.equal(await t.page.evaluate(() => localStorage.getItem("powBatchFocus:v1")), "off");
        assert.deepEqual(t.errors, []);
      } finally { await t.ctx.close(); }
    });
  }

  test("e4 (" + engine + ", 375×812): Focus off on a phone, the count pill and the load notice leave the strip of map above the panel while it is open, and the panel carries the notice with its Retry; they return when it closes", { skip: absent(engine) }, async () => {
    const t = await open(engine, PHONE, { focus: false });
    try {
      assert.equal(await intersects(t.page, "#counts-wrap", 0, 168), true, "the pill shows before the panel opens");
      assert.equal(await intersects(t.page, "#map-banner", 0, 168), true, "the notice shows before the panel opens");
      await openPanel(t.page);
      await openBatch(t.page, "synth-a batch-01");
      const pane = await t.page.locator(".br-pane").boundingBox();
      assert.ok(pane.y >= 120, "the strip of map above the panel (" + pane.y + ")");
      assert.equal(await intersects(t.page, "#counts-wrap", 0, pane.y), false, "the count pill is off the strip");
      assert.equal(await intersects(t.page, "#map-banner", 0, pane.y), false, "the load notice is off the strip");
      const note = t.page.locator("#br-mapnote");
      assert.equal(await note.isVisible(), true);
      assert.match(await note.innerText(), /could not load/);
      const retry = note.locator('[data-act="map-retry"]');
      assert.equal(await retry.innerText(), "Retry");
      assert.ok((await retry.boundingBox()).height >= 44, "Retry takes a finger");
      await retry.tap();
      assert.equal(await t.page.evaluate(() => window.__retries), 1, "the panel's Retry is the notice's");
      // the notice clears: the panel's line goes with it
      await t.page.evaluate(() => { document.getElementById("map-banner").hidden = true; });
      await t.page.waitForFunction(() => document.getElementById("br-mapnote").hidden === true);
      await t.page.click('.br-head [data-act="close"]');
      assert.equal(await intersects(t.page, "#counts-wrap", 0, 168), true, "the pill returns when the panel closes");
      assert.deepEqual(t.errors, []);
    } finally { await t.ctx.close(); }
  });

  test("e8 (" + engine + "): at 1280×800 (the laptop layout; on a phone a tall guide scrolls beneath the pinned top, c5), Focus on and off, on opening a card and on the next card, the card's title, the Street View row and the first why line are each visible and uncovered, and nothing sits under the pinned title", { skip: absent(engine) }, async () => {
    for (const size of [LAPTOP]) for (const focus of [true, false]) {
      const t = await open(engine, size, { focus });
      try {
        await openPanel(t.page);
        await openBatch(t.page, "synth-a batch-01");
        for (const step of ["opening", "next card"]) {
          if (step === "next card") { await t.page.locator("#br-card-title").focus(); await t.page.keyboard.press("j"); await settled(t.page); }
          // the lift runs for the card's first second
          await t.page.waitForTimeout(1100);
          const what = size.viewport.width + " px, Focus " + (focus ? "on" : "off") + ", " + step;
          const seen = await t.page.evaluate(() => {
            const body = document.querySelector("#br-body").getBoundingClientRect();
            const pinned = document.querySelector(".br-card-top").getBoundingClientRect();
            return ["#br-card-title", "#br-go", "#br-why li"].map((s) => {
              const el = document.querySelector(s);
              if (!el) return s + ": missing";
              const r = el.getBoundingClientRect();
              if (!(r.height > 0 && r.top >= body.top - 1 && r.bottom <= body.bottom + 1)) return s + ": outside the card (" + Math.round(r.top) + ".." + Math.round(r.bottom) + ")";
              if (s !== "#br-card-title" && r.top < pinned.bottom - 1) return s + ": under the pinned title (" + Math.round(r.top) + " < " + Math.round(pinned.bottom) + ")";
              const hit = document.elementFromPoint(r.left + Math.min(20, r.width / 2), r.top + r.height / 2);
              return hit && (hit === el || el.contains(hit)) ? "" : s + ": covered by " + (hit ? hit.className || hit.tagName : "nothing");
            }).filter(Boolean);
          });
          assert.deepEqual(seen, [], what);
        }
        assert.deepEqual(t.errors, []);
      } finally { await t.ctx.close(); }
    }
  });

  test("e5 (" + engine + "): closing the panel, and a sign-out's leave, remove the small map", { skip: absent(engine) }, async () => {
    const t = await open(engine, LAPTOP, { focus: true });
    try {
      for (const how of ["close", "leave"]) {
        await openPanel(t.page);
        await openBatch(t.page, "synth-a batch-01");
        assert.equal(await t.page.locator(".fake-inset-canvas").count(), 1, how + ": the small map is there");
        if (how === "close") await t.page.click('.br-head [data-act="close"]');
        else await t.page.evaluate(() => document.querySelectorAll(".br-pane").forEach((el) => el.dispatchEvent(new CustomEvent("pow-leave"))));
        assert.equal(await t.page.locator(".br-pane").count(), 0);
        assert.equal((await lastInset(t.page)).removed, true, how + ": the small map is removed");
        assert.equal(await t.page.locator(".br-inset, .fake-inset-canvas, .br-inset-marker").count(), 0, how + ": nothing of it is left");
        assert.equal(await t.page.evaluate(() => document.body.classList.contains("br-focus") || document.body.classList.contains("br-open")), false);
      }
      assert.deepEqual(t.errors, []);
    } finally { await t.ctx.close(); }
  });

  test("e11 (" + engine + ", 375×812): on a phone with no load notice, the small map is compact (88 px) with its credit laid over it, so the card has more room with Focus on than with Focus off; Focus on and off, on opening a card and on the next card, the card's title, the Street View row and the \"Why you're seeing it\" heading are each whole, uncovered and clear of the pinned title", { skip: absent(engine) }, async () => {
    const room = {};
    for (const focus of [true, false]) {
      const t = await open(engine, PHONE, { focus });
      try {
        // the ordinary case: no load notice (e4 covers the notice)
        await t.page.evaluate(() => { document.getElementById("map-banner").hidden = true; });
        await openPanel(t.page);
        await openBatch(t.page, "synth-a batch-01");
        for (const step of ["opening", "next card"]) {
          if (step === "next card") { await t.page.locator("#br-card-title").focus(); await t.page.keyboard.press("j"); await settled(t.page); }
          // the lift runs for the card's first second
          await t.page.waitForTimeout(1100);
          const what = "375 px, Focus " + (focus ? "on" : "off") + ", " + step;
          const seen = await t.page.evaluate(() => {
            const body = document.querySelector("#br-body").getBoundingClientRect();
            const pinned = document.querySelector(".br-card-top").getBoundingClientRect();
            const ask = document.querySelector(".br-ask").getBoundingClientRect();
            return ["#br-card-title", "#br-go", "#br-why h4"].map((s) => {
              const el = document.querySelector(s);
              if (!el) return s + ": missing";
              const r = el.getBoundingClientRect();
              if (!(r.height > 0 && r.top >= body.top - 1 && r.bottom <= Math.min(body.bottom, ask.top) + 1)) return s + ": not whole in the card (" + Math.round(r.top) + ".." + Math.round(r.bottom) + ")";
              if (s !== "#br-card-title" && r.top < pinned.bottom - 1) return s + ": under the pinned title (" + Math.round(r.top) + " < " + Math.round(pinned.bottom) + ")";
              for (const y of [r.top + 2, (r.top + r.bottom) / 2, r.bottom - 2]) {
                const hit = document.elementFromPoint(r.left + Math.min(20, r.width / 2), y);
                if (!(hit && (hit === el || el.contains(hit)))) return s + ": covered at " + Math.round(y) + " by " + (hit ? hit.className || hit.tagName : "nothing");
              }
              return "";
            }).filter(Boolean);
          });
          seen.push(await t.page.evaluate(() => {
            const h = (s) => { const el = document.querySelector(s); if (!el) return null; const r = el.getBoundingClientRect(); return Math.round(r.top) + "+" + Math.round(r.height); };
            return "layout: " + JSON.stringify({ pane: h(".br-pane"), head: h(".br-head"), views: h(".br-views"), note: h("#br-mapnote"), inset: h("#br-inset"), status: h("#br-status"), body: h("#br-body"), top: h(".br-card-top"), go: h("#br-go"), why: h("#br-why"), how: h("#br-how"), ask: h(".br-ask"), scroll: document.querySelector("#br-body").scrollTop });
          }));
          const layout = seen.pop();
          assert.deepEqual(seen, [], what + " " + layout);
        }
        if (focus) {
          const geo = await t.page.evaluate(() => {
            const m = document.querySelector("#br-inset-map").getBoundingClientRect();
            const c = document.querySelector("#br-inset-credit").getBoundingClientRect();
            const box = document.querySelector("#br-inset").getBoundingClientRect();
            return { map: m.height, box: box.height, credit: c.height, inside: c.top >= m.top - 1 && c.bottom <= m.bottom + 1 && c.left >= m.left - 1 && c.right <= m.right + 1 };
          });
          assert.ok(Math.abs(geo.map - 88) <= 1, "the small map is 88 px tall on a phone (" + geo.map + ")");
          assert.ok(geo.credit > 0 && geo.inside, "its credit lies inside it (" + JSON.stringify(geo) + ")");
          assert.ok(geo.box <= geo.map + 1, "nothing of it sits below the map (" + JSON.stringify(geo) + ")");
        }
        room[focus ? "on" : "off"] = await t.page.evaluate(() => document.querySelector("#br-body").getBoundingClientRect().height);
        assert.deepEqual(t.errors, []);
      } finally { await t.ctx.close(); }
    }
    assert.ok(room.on > room.off, "the card is taller with Focus on (" + room.on + " px) than with Focus off (" + room.off + " px)");
  });

  test("e12 (" + engine + "): the first located card asks for Satellite before the small map is made, so the small map is made once, on Satellite, and never reloaded", { skip: absent(engine) }, async () => {
    const t = await open(engine, LAPTOP, { focus: true, opts: { backdrop: true } });
    try {
      await openPanel(t.page);
      await openBatch(t.page, "synth-a batch-01");
      await t.page.locator(".fake-inset-canvas").waitFor();
      await t.page.waitForTimeout(300);
      const got = await t.page.evaluate(() => ({ switches: window.__styleSwitches, insets: window.__insets.map((m) => ({ tiles: m.style.sources.base.tiles[0], restyled: m.restyled || 0 })) }));
      assert.deepEqual(got.switches, [{ to: "satellite", auto: true }], "one switch, by the panel");
      assert.equal(got.insets.length, 1, "one small map");
      assert.match(got.insets[0].tiles, /\/satellite\//, "made on Satellite");
      assert.equal(got.insets[0].restyled, 0, "never reloaded");
      assert.deepEqual(t.errors, []);
    } finally { await t.ctx.close(); }
  });

  test("e13 (" + engine + "): the panel closed, or a sign-out's leave, while a batch's first page loads: when the page arrives no small map is made, no listener is added, the backdrop stays and the map does not move", { skip: absent(engine) }, async () => {
    for (const how of ["close", "leave"]) {
      const t = await open(engine, LAPTOP, { focus: true, opts: { backdrop: true } });
      try {
        // the batch's pages arrive 800 ms late
        await t.page.evaluate(() => { const call = window.__brCall; window.__brCall = async (kind, path, args) => { if (/batchCards/i.test(path)) await new Promise((r) => setTimeout(r, 800)); return call(kind, path, args); }; });
        await openPanel(t.page);
        await t.page.click('.br-batch[data-batch-id="synth-a batch-01"]');
        await t.page.waitForTimeout(100);
        if (how === "close") await t.page.click('.br-head [data-act="close"]');
        else await t.page.evaluate(() => document.querySelectorAll(".br-pane").forEach((el) => el.dispatchEvent(new CustomEvent("pow-leave"))));
        const calls = await t.page.evaluate(() => window.__mapCalls.length);
        await t.page.waitForTimeout(1500);
        const got = await t.page.evaluate(() => ({ insets: window.__insets.length, listeners: (window.__fakeMap.h["style.load"] || []).length, calls: window.__mapCalls.length, switches: window.__styleSwitches.length, panes: document.querySelectorAll(".br-pane").length, markers: document.querySelectorAll(".br-marker, .br-mark, .br-inset-marker").length }));
        assert.deepEqual(got, { insets: 0, listeners: 0, calls, switches: 0, panes: 0, markers: 0 }, how);
        assert.deepEqual(t.errors, []);
      } finally { await t.ctx.close(); }
    }
  });
}

// ---- on the global map, against the kit's own backend ----------------------------
// signed in as the kit's lead, on a card with a point: Focus on and off at
// both sizes, the real small map (its canvas and its marker at the map's
// centre), the tap back to the big map, the strip on a phone, the load
// notice's Retry in the panel, closing and a sign-out in another tab. tiles
// are the kit's basemap stand-in
async function signedInOnCard(engine, size, focus) {
  const loaded = spawnSync(process.execPath, [IMPORT_ENTRY, "--file", FIXTURE_FILE], { cwd: ROOT, encoding: "utf8", env: { ...process.env, CONVEX_DEPLOYMENT: "", CONVEX_DEPLOY_KEY: "", CONVEX_URL: "" } });
  assert.equal(loaded.status, 0, loaded.stdout + loaded.stderr);
  const fixture = JSON.parse(readFileSync(FIXTURE_FILE, "utf8"));
  const located = new Map(fixture.batches.flatMap((b) => b.cards).filter((c) => c.card && c.card.location && c.card.tiles === "allowed" && !(c.flags || []).length).map((c) => [c.candidate_ref, c.card.location]));
  const ctx = await browsers[engine].newContext(size);
  watchBasemap(ctx);
  await ctx.route((url) => HOSTED.test(url.hostname), (route) => { liveAttempts.push(route.request().url()); return route.abort(); });
  await ctx.addInitScript(([k, v]) => { try { if (!sessionStorage.getItem("__focusSet")) { localStorage.setItem(k, v); sessionStorage.setItem("__focusSet", "1"); } } catch {} }, [FOCUS_KEY, focus ? "on" : "off"]);
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.goto(SITE + "/apps/global/sign-in.html?return=" + encodeURIComponent(SITE + "/apps/global/#map=16/-41.2780/174.7790"));
  await page.click('button[data-subject="kit-lead"]');
  await page.waitForURL(/\/apps\/global\//);
  await page.waitForFunction(() => window.__DATAMAP_FIRST_IDLE__ === true && document.body.classList.contains("pow-signed-in"), null, { timeout: 45000 });
  const note = page.locator("#onboard-dismiss");
  if (await note.isVisible().catch(() => false)) await note.click();
  await page.click(size === PHONE ? "#contribute-go" : "#contribute-toggle");
  await page.locator("#pow-batch-review-open").click();
  await page.locator(".br-batch").first().waitFor({ timeout: 15000 });
  const batch = fixture.batches.find((b) => b.cards.some((c) => located.has(c.candidate_ref)));
  await page.click('.br-batch[data-batch-id="' + batch.batch.batch_id + '"]');
  await page.waitForFunction(() => document.querySelector(".br-card")?.getAttribute("data-full") === "true", null, { timeout: 15000 });
  for (let i = 0; i < batch.cards.length && !(await page.locator(HERE_MARKER).count()); i += 1) {
    await page.locator("#br-card-title").focus();
    await page.keyboard.press("j");
    await page.waitForTimeout(400);
  }
  await page.locator(HERE_MARKER).waitFor({ timeout: 10000 });
  const ref = await page.locator(HERE_MARKER).getAttribute("data-ref");
  return { ctx, page, errors, at: located.get(ref), ref };
}
const hashAt = (page, at) => page.waitForFunction(({ lat, lon }) => { const m = /map=([\d.]+)\/(-?[\d.]+)\/(-?[\d.]+)/.exec(location.hash); return m && Math.abs(Number(m[2]) - lat) < 0.001 && Math.abs(Number(m[3]) - lon) < 0.001; }, at, { timeout: 10000 });
const canvases = (page) => page.locator("canvas.maplibregl-canvas").count();

for (const engine of ENGINES) {
  for (const [label, size] of [["1280×800", LAPTOP], ["375×812", PHONE]]) {
    test("e2, e3, e6 and e7 on the map (" + engine + ", " + label + "): Focus on, the panel fills the space between the bars and nothing of the site's chrome covers it; the small map draws the place with its marker at its centre; a tap on it returns to the big map on the place; screenshots with Focus on and off", { skip: onBackend || absent(engine), timeout: 120000 }, async () => {
      const t = await signedInOnCard(engine, size, true);
      try {
        const { page } = t;
        assert.equal(await pressed(page), "true");
        await page.locator("#br-inset canvas.maplibregl-canvas").waitFor({ timeout: 15000 });
        assert.equal(await canvases(page), 2, "the big map and the small map");
        const box = await between(page);
        for (const k of ["top", "bottom", "left", "right"]) assert.ok(Math.abs(box.pane[k] - box.room[k]) <= 1, "the panel's " + k + " (" + Math.round(box.pane[k]) + ") is the room's (" + Math.round(box.room[k]) + ")");
        assert.deepEqual(await coveredPoints(page), [], "nothing of the site's chrome covers the panel");
        // the bars show: each visible piece of them is the element at its centre
        const bars = await page.evaluate(() => [...document.querySelectorAll("#bottom-actions > *, #counts-bar")].filter((el) => { const r = el.getBoundingClientRect(); const cs = getComputedStyle(el); return r.width > 8 && r.height > 8 && cs.visibility !== "hidden" && cs.display !== "none"; }).map((el) => { const r = el.getBoundingClientRect(); const at = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return [el.id || el.className, Boolean(at && (at === el || el.contains(at)))]; }));
        assert.ok(bars.some(([n]) => n === "counts-bar"), "the top bar shows");
        assert.ok(bars.length >= 2, "the bottom bar shows");
        for (const [n, ok] of bars) assert.ok(ok, n + " is uncovered");
        // the marker at the small map's centre, the map centred on the place
        await page.waitForFunction(() => document.querySelector(".br-inset-marker"));
        const geo = await page.evaluate(() => { const m = document.querySelector("#br-inset-map").getBoundingClientRect(); const k = document.querySelector(".br-inset-marker").getBoundingClientRect(); return { mx: m.left + m.width / 2, my: m.top + m.height / 2, kx: k.left + k.width / 2, ky: k.top + k.height / 2, w: m.width, h: m.height }; });
        assert.ok(Math.abs(geo.mx - geo.kx) <= 2 && Math.abs(geo.my - geo.ky) <= 2, "the marker is at the small map's centre (" + JSON.stringify(geo) + ")");
        assert.equal(await page.locator("#br-inset").getAttribute("data-at"), t.at.lon + "," + t.at.lat);
        await page.waitForTimeout(500);
        await page.screenshot({ path: join(OUT, "batch-review-r5-focus-on-" + size.viewport.width + "-" + engine + ".png") });
        // the tap back: Focus off, the big map on the place
        await page.click('[data-act="inset"]');
        assert.equal(await pressed(page), "false");
        await hashAt(page, t.at);
        const m = await page.locator(HERE_MARKER).boundingBox();
        const pane = await page.locator(".br-pane").boundingBox();
        if (size === LAPTOP) assert.ok(m.x + m.width <= pane.x, "the big map's marker is left of the panel");
        else assert.ok(m.y + m.height <= pane.y, "the big map's marker is above the panel");
        if (size === PHONE) {
          // e4 on the map: the strip is clear of the pill and the notice
          assert.equal(await intersects(page, "#counts-wrap", 0, pane.y), false, "the count pill is off the strip");
          assert.equal(await intersects(page, "#map-banner", 0, pane.y), false, "the load notice is off the strip");
          const bannerShown = await page.evaluate(() => !document.getElementById("map-banner").hidden);
          assert.equal(await page.locator("#br-mapnote").isVisible(), bannerShown, "the panel carries the notice exactly when it stands");
        }
        await page.waitForTimeout(500);
        await page.screenshot({ path: join(OUT, "batch-review-r5-focus-off-" + size.viewport.width + "-" + engine + ".png") });
        // e5: closing removes the small map
        await page.click('.br-head [data-act="close"]');
        assert.equal(await page.locator(".br-inset").count(), 0);
        assert.equal(await canvases(page), 1, "only the big map's canvas is left");
        assert.deepEqual(t.errors, []);
      } finally { await t.ctx.close(); }
    });
  }

  test("e5 on the map (" + engine + "): a sign-out in another tab removes the small map with the panel", { skip: onBackend || absent(engine), timeout: 120000 }, async () => {
    const t = await signedInOnCard(engine, LAPTOP, true);
    try {
      await t.page.locator("#br-inset canvas.maplibregl-canvas").waitFor({ timeout: 15000 });
      assert.equal(await canvases(t.page), 2);
      const second = await t.ctx.newPage();
      await second.goto(SITE + "/apps/global/sign-in.html");
      await second.evaluate(() => localStorage.removeItem("powConvexAuth:v1"));
      await t.page.waitForFunction(() => !document.querySelector(".br-pane") && !document.querySelector(".br-inset") && !document.body.classList.contains("br-focus"), null, { timeout: 3000, polling: "raf" });
      assert.equal(await canvases(t.page), 1, "only the big map's canvas is left");
      assert.deepEqual(t.errors, []);
      await second.close();
    } finally { await t.ctx.close(); }
  });
}

// ---- the backdrop once signed in (e9, e10), on the global map against the kit's backend
// a signed-in page opens on Satellite and outlines the backdrop menu until it
// is opened or changed; batch review's first located card opens on it; a
// backdrop chosen in the menu holds across a reload and the next card;
// signing out returns to the site's default
const BACKDROP_KEYS = ["powBackdropChoice:v1", "powBackdropSeen:v1"];
async function mapPage(engine, size = LAPTOP) {
  const loaded = spawnSync(process.execPath, [IMPORT_ENTRY, "--file", FIXTURE_FILE], { cwd: ROOT, encoding: "utf8", env: { ...process.env, CONVEX_DEPLOYMENT: "", CONVEX_DEPLOY_KEY: "", CONVEX_URL: "" } });
  assert.equal(loaded.status, 0, loaded.stdout + loaded.stderr);
  const ctx = await browsers[engine].newContext(size);
  watchBasemap(ctx);
  await ctx.route((url) => HOSTED.test(url.hostname), (route) => { liveAttempts.push(route.request().url()); return route.abort(); });
  await ctx.addInitScript(([k, v]) => { try { localStorage.setItem(k, v); } catch {} }, [FOCUS_KEY, "off"]);
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  return { ctx, page, errors };
}
const MAP_AT = "/apps/global/#map=16/-41.2780/174.7790";
async function signIn(page) {
  await page.goto(SITE + "/apps/global/sign-in.html?return=" + encodeURIComponent(SITE + MAP_AT));
  await page.click('button[data-subject="kit-lead"]');
  await page.waitForURL(/\/apps\/global\//);
  await page.waitForFunction(() => window.__DATAMAP_FIRST_IDLE__ === true && document.body.classList.contains("pow-signed-in"), null, { timeout: 45000 });
  const note = page.locator("#onboard-dismiss");
  if (await note.isVisible().catch(() => false)) await note.click();
}
const menu = (page) => page.evaluate(() => { const s = document.getElementById("basemapSelect"); return { value: s.value, outlined: s.classList.contains("pow-backdrop-auto"), outline: getComputedStyle(s).outlineStyle, options: [...s.options].map((o) => o.value) }; });
async function openCard(page, size = LAPTOP) {
  const fixture = JSON.parse(readFileSync(FIXTURE_FILE, "utf8"));
  const located = new Set(fixture.batches.flatMap((b) => b.cards).filter((c) => c.card && c.card.location && c.card.tiles === "allowed" && !(c.flags || []).length).map((c) => c.candidate_ref));
  await page.click(size === PHONE ? "#contribute-go" : "#contribute-toggle");
  await page.locator("#pow-batch-review-open").click();
  await page.locator(".br-batch").first().waitFor({ timeout: 15000 });
  const batch = fixture.batches.find((b) => b.cards.some((c) => located.has(c.candidate_ref)));
  await page.click('.br-batch[data-batch-id="' + batch.batch.batch_id + '"]');
  await page.waitForFunction(() => document.querySelector(".br-card")?.getAttribute("data-full") === "true", null, { timeout: 15000 });
  for (let i = 0; i < batch.cards.length && !(await page.locator(HERE_MARKER).count()); i += 1) {
    await page.locator("#br-card-title").focus();
    await page.keyboard.press("j");
    await page.waitForTimeout(400);
  }
  await page.locator(HERE_MARKER).waitFor({ timeout: 10000 });
}

for (const engine of ENGINES) {
  test("e9 (" + engine + "): signed out the map keeps the site's default backdrop; signing in opens it on Satellite with the backdrop menu outlined; batch review's first located card stays on Satellite with the card's Satellite pressed; closing the panel keeps Satellite; signing out returns the default", { skip: onBackend || absent(engine), timeout: 120000 }, async () => {
    const t = await mapPage(engine);
    try {
      const { page } = t;
      await page.goto(SITE + MAP_AT);
      await page.waitForFunction(() => window.__DATAMAP_FIRST_IDLE__ === true, null, { timeout: 45000 });
      const out = await menu(page);
      assert.ok(out.options.includes("satellite"), "the kit's site offers Satellite (" + out.options.join(", ") + ")");
      assert.notEqual(out.value, "satellite", "signed out: the site's default, not Satellite");
      assert.equal(out.outlined, false);
      await signIn(page);
      await page.waitForTimeout(800);
      const signed = await menu(page);
      assert.equal(signed.value, "satellite", "a signed-in page opens on Satellite");
      assert.equal(signed.outlined, true, "the menu is outlined from the switch");
      // a card at street zoom on Satellite: its button pressed; the tile requests it makes, counted
      const tiles = [];
      const count = (r) => { if (isMaptilerUrl(r.url()) && /\/tiles\//.test(r.url())) tiles.push(r.url().split("?")[0]); };
      page.context().on("request", count);
      await openCard(page);
      await page.waitForTimeout(2500);
      page.context().off("request", count);
      const on = await menu(page);
      assert.equal(on.value, "satellite", "the first located card is on Satellite");
      assert.equal(on.outlined, true, "the menu stays outlined until it is used");
      assert.equal(on.outline, "solid");
      assert.equal(await page.locator('[data-act="satellite"]').getAttribute("aria-pressed"), "true");
      writeFileSync(join(OUT, "batch-review-r5-satellite-tiles-" + engine + ".txt"), "basemap tile requests from opening batch review to the first located card at zoom 17, Satellite (kit stand-in, 1280x800): " + tiles.length + " (" + new Set(tiles).size + " distinct)\n" + [...new Set(tiles)].join("\n") + "\n");
      // closing the panel: the backdrop the page opened on
      await page.click('.br-head [data-act="close"]');
      const closed = await menu(page);
      assert.equal(closed.value, "satellite");
      // signing out: the page opens on the site's default
      await page.click("#contribute-toggle");
      await page.locator("#pow-sign-out").click();
      await page.waitForFunction(() => window.__DATAMAP_FIRST_IDLE__ === true && !document.body.classList.contains("pow-signed-in"), null, { timeout: 45000 });
      await page.waitForTimeout(500);
      const after = await menu(page);
      assert.equal(after.value, out.value, "signed out: the site's default");
      assert.equal(after.outlined, false);
      assert.deepEqual(t.errors, []);
    } finally { await t.ctx.close(); }
  });

  test("e10 (" + engine + "): a backdrop chosen in the menu while signed in clears the outline, stays when the panel closes, and holds across a reload, the next sign-in's first card and the next card", { skip: onBackend || absent(engine), timeout: 120000 }, async () => {
    const t = await mapPage(engine);
    try {
      const { page } = t;
      await signIn(page);
      await openCard(page);
      await page.waitForFunction(() => document.getElementById("basemapSelect").value === "satellite", null, { timeout: 10000 });
      assert.equal((await menu(page)).outlined, true);
      await page.selectOption("#basemapSelect", "streets");
      const chosen = await menu(page);
      assert.equal(chosen.value, "streets");
      assert.equal(chosen.outlined, false, "the outline clears once the menu is changed");
      assert.deepEqual(await page.evaluate((keys) => keys.map((k) => localStorage.getItem(k)), BACKDROP_KEYS), ["streets", "1"]);
      await page.click('.br-head [data-act="close"]');
      assert.equal((await menu(page)).value, "streets", "closing the panel keeps the choice");
      await page.reload();
      await page.waitForFunction(() => window.__DATAMAP_FIRST_IDLE__ === true && document.body.classList.contains("pow-signed-in"), null, { timeout: 45000 });
      await page.waitForTimeout(800);
      assert.equal((await menu(page)).outlined, false);
      await openCard(page);
      assert.equal((await menu(page)).value, "streets", "the choice holds across a reload: a card opens on it");
      assert.equal((await menu(page)).outlined, false);
      assert.equal(await page.locator('[data-act="satellite"]').getAttribute("aria-pressed"), "false");
      await page.locator("#br-card-title").focus();
      await page.keyboard.press("j");
      await page.waitForTimeout(600);
      assert.equal((await menu(page)).value, "streets", "and so does the next card");
      assert.deepEqual(t.errors, []);
    } finally { await t.ctx.close(); }
  });

  test("e14 (" + engine + ", 375×812): on a phone, where the backdrop menu is hidden, the card's Satellite button is the person's choice: pressed on Satellite it leaves it, clears the outline and is kept, so the next card, closing the panel and a reload stay off Satellite", { skip: onBackend || absent(engine), timeout: 120000 }, async () => {
    const t = await mapPage(engine, PHONE);
    try {
      const { page } = t;
      await signIn(page);
      await openCard(page, PHONE);
      await page.waitForFunction(() => document.getElementById("basemapSelect").value === "satellite", null, { timeout: 10000 });
      assert.equal((await menu(page)).outlined, true);
      const button = page.locator('[data-act="satellite"]');
      assert.equal(await button.getAttribute("aria-pressed"), "true");
      await button.click();
      const off = await menu(page);
      assert.equal(off.value, "streets", "the button leaves Satellite");
      assert.equal(off.outlined, false, "the outline clears");
      assert.equal(await button.getAttribute("aria-pressed"), "false");
      assert.deepEqual(await page.evaluate((keys) => keys.map((k) => localStorage.getItem(k)), BACKDROP_KEYS), ["streets", "1"], "the choice is kept on this device");
      await page.locator("#br-card-title").focus();
      await page.keyboard.press("j");
      await page.waitForTimeout(600);
      assert.equal((await menu(page)).value, "streets", "the next card stays off Satellite");
      await page.click('.br-head [data-act="close"]');
      assert.equal((await menu(page)).value, "streets", "closing the panel keeps the choice");
      await page.reload();
      await page.waitForFunction(() => window.__DATAMAP_FIRST_IDLE__ === true && document.body.classList.contains("pow-signed-in"), null, { timeout: 45000 });
      await openCard(page, PHONE);
      assert.equal((await menu(page)).value, "streets", "after a reload a card opens off Satellite");
      assert.equal((await menu(page)).outlined, false);
      assert.equal(await page.locator('[data-act="satellite"]').getAttribute("aria-pressed"), "false");
      assert.deepEqual(t.errors, []);
    } finally { await t.ctx.close(); }
  });
  test("e15 (" + engine + ", 1280×800): the batch's places are marked on the map: one mark for every located card the map may show and none for a flagged card, whatever the flag; a card waiting for a decision and a decided card differ in shape, the card on screen is emphasised, and a click on a mark opens its card", { skip: absent(engine) }, async () => {
    const t = await open(engine, LAPTOP, { focus: false });
    try {
      const { page } = t;
      await openPanel(page);
      await openBatch(page, "synth-a batch-01");
      const marks = () => page.evaluate(() => [...document.querySelectorAll(".br-mark")].map((el) => ({ ref: el.dataset.ref, state: el.dataset.state, current: el.dataset.current, label: el.getAttribute("aria-label"), at: el.dataset.at, w: el.getBoundingClientRect().width, fill: getComputedStyle(el).backgroundColor, tick: getComputedStyle(el, "::after").content })));
      const located = FIXTURE.cards["synth-a batch-01"].filter((r) => !r.flags.length);
      assert.ok(FIXTURE.cards["synth-a batch-01"].some((r) => r.candidate_ref === "synth-a:c1" && r.flags.includes("classification_uncertain")), "the fixture's first card is flagged classification_uncertain");
      // the other cards' points arrive in the background, a few at a time
      await page.waitForFunction((n) => document.querySelectorAll(".br-mark").length >= n, located.length, { timeout: 15000 });
      await page.waitForTimeout(300);
      let got = await marks();
      assert.deepEqual(got.map((m) => m.ref).sort(), located.map((r) => r.candidate_ref).sort(), "a mark for every located card");
      assert.ok(!got.some((m) => m.ref === "synth-a:c3"), "no mark for the card flagged on a ground about its location");
      assert.ok(!got.some((m) => m.ref === "synth-a:c1"), "no mark for the card flagged classification_uncertain");
      assert.ok(got.every((m) => m.state === "open"), "nothing decided yet");
      assert.ok(got.every((m) => m.current === "false"), "the flagged card on screen has no mark to emphasise");
      // card 2 on screen: its mark is the emphasised one, and no second marker sits under it
      await page.locator("#br-card-title").focus();
      await page.keyboard.press("j");
      await settled(page);
      got = await marks();
      const second = got.find((m) => m.ref === "synth-a:c2");
      assert.equal(second.current, "true", "the card on screen is emphasised");
      assert.ok(second.w > got.find((m) => m.ref === "synth-a:c4").w, "larger than the others");
      assert.match(second.label, /Synthetic Chapel 2: waiting for a decision, the card on screen/);
      assert.equal(await page.locator(".br-marker").count(), 0, "no redundant marker under the current mark");
      // decide card 2 (a no with its evidence): its mark is filled, with a tick
      await page.keyboard.press("n");
      await page.keyboard.type("Closed: synthetic sign seen");
      await page.keyboard.press("Enter");
      await page.waitForFunction(() => document.querySelector("#br-card-title")?.textContent === "Synthetic Chapel 3");
      got = await marks();
      const decided = got.find((m) => m.ref === "synth-a:c2");
      const waiting = got.find((m) => m.ref === "synth-a:c4");
      assert.equal(decided.state, "decided");
      assert.equal(waiting.state, "open");
      assert.notEqual(decided.tick, waiting.tick, "a decided mark carries a tick, so it differs in shape and not by colour alone");
      assert.notEqual(decided.fill, waiting.fill, "and is filled");
      // the flagged card on screen still has no mark
      assert.ok(!got.some((m) => m.ref === "synth-a:c3"));
      // a click on a mark opens its card
      await page.evaluate(() => document.querySelector('.br-mark[data-ref="synth-a:c5"]').click());
      await page.waitForFunction(() => document.querySelector("#br-card-title")?.textContent === "Synthetic Chapel 5");
      got = await marks();
      assert.equal(got.find((m) => m.ref === "synth-a:c5").current, "true", "the opened card's mark is now the emphasised one");
      assert.equal(got.filter((m) => m.current === "true").length, 1);
      // leaving the batch removes the marks
      await page.click('.br-views [data-view="batches"]');
      await page.waitForFunction(() => !document.querySelector(".br-mark"));
      assert.deepEqual(t.errors, []);
    } finally { await t.ctx.close(); }
  });
  test("e16 (" + engine + ", 1280×800): a batch reopened from Batches draws every mark again", { skip: absent(engine) }, async () => {
    const t = await open(engine, LAPTOP, { focus: false });
    try {
      const { page } = t;
      await openPanel(page);
      const located = FIXTURE.cards["synth-a batch-01"].filter((r) => !r.flags.length).map((r) => r.candidate_ref).sort();
      const refs = () => page.evaluate(() => [...document.querySelectorAll(".br-mark")].map((el) => el.dataset.ref).sort());
      await openBatch(page, "synth-a batch-01");
      await page.waitForFunction((n) => document.querySelectorAll(".br-mark").length >= n, located.length, { timeout: 15000 });
      assert.deepEqual(await refs(), located, "a mark for every located card on the first visit");
      await page.click('.br-views [data-view="batches"]');
      await page.waitForFunction(() => !document.querySelector(".br-mark"));
      await openBatch(page, "synth-a batch-01");
      await page.waitForFunction((n) => document.querySelectorAll(".br-mark").length >= n, located.length, { timeout: 15000 });
      await page.waitForTimeout(300);
      assert.deepEqual(await refs(), located, "and every one again once the batch is reopened");
      assert.deepEqual(t.errors, []);
    } finally { await t.ctx.close(); }
  });
  test("e17 (" + engine + ", 1280×800): a batch of 45 cards whose later pages arrive after the first card is painted marks every card, those past 40 too", { skip: absent(engine), timeout: 90000 }, async () => {
    const t = await open(engine, LAPTOP, { focus: false, fixture: bigBatchFixture(45) });
    try {
      const { page } = t;
      await openPanel(page);
      // the pages after the first arrive slowly, after the background loader has finished with what it had
      await page.evaluate(() => { window.__brPageDelay = 250; });
      await openBatch(page, "synth-a batch-01");
      await page.waitForFunction(() => document.querySelectorAll(".br-mark").length >= 45, null, { timeout: 60000 });
      const refs = await page.evaluate(() => [...document.querySelectorAll(".br-mark")].map((el) => el.dataset.ref));
      for (let i = 41; i <= 45; i += 1) assert.ok(refs.includes("synth-a:c" + i), "card " + i + " is marked");
      assert.equal(new Set(refs).size, 45);
      assert.deepEqual(t.errors, []);
    } finally { await t.ctx.close(); }
  });
}
