// the contribution cards after a contributor's trial: the place card's
// first action is Street View, Directions is under More and no card or
// panel links to the openstreetmap editor (items 4 and 5); more checks follow
// below for moving a card, Focus, the review buttons, the definitions and
// sharing. chromium at laptop size and 375 px; the live backend is blocked by
// dns, route and socket route, and google's street view embed is answered
// in the kit, never fetched
import assert from "node:assert/strict";
import test, { after, before } from "node:test";
import { existsSync, readdirSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright";
// every context answers the basemap host from the kit's stand-in
import "../lib/maptiler-stub.mjs";
import { createRequire } from "node:module";
import { mkdirSync, writeFileSync } from "node:fs";
// a denomination from the project's list (c6 checks it), a different one at each
// call so a value never repeats the place's current one
const DENOMINATIONS = ["Methodist", "Presbyterian", "Baptist", "Lutheran", "Salvation Army", "Brethren", "Congregational", "Reformed", "Evangelical", "Quaker"];
let denominationTurn = Math.floor(Math.random() * DENOMINATIONS.length);
const nextDenomination = () => DENOMINATIONS[(denominationTurn += 1) % DENOMINATIONS.length];
// axe-core is not yet a dependency of the kit (installing it needs the
// lead's approval); the report runs when it resolves
let AXE = null;
try { AXE = createRequire(import.meta.url).resolve("axe-core/axe.min.js"); } catch {}

const SITE = process.env.POW_KIT_SITE || "http://localhost:8000";
const ROOT = process.env.POW_KIT_ROOT || process.cwd();
const skip = process.env.POW_KIT_NO_BACKEND === "1" || !process.env.POW_KIT_CLOUD ? "needs the kit's local backend" : false;
const LIVE = /[a-z0-9-]+\.convex\.(cloud|site)/;
const CATHEDRAL = { name: "Wellington Cathedral of Saint Paul", hash: "#map=16/-41.2780/174.7790" };
const CANDIDATE = { lat: 33.7702, lon: -84.3655 };
const LAPTOP = { viewport: { width: 1280, height: 800 } };
const PHONE = { viewport: { width: 375, height: 812 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true };
const liveAttempts = [];
let browser;

function executablePath() {
  if (existsSync(chromium.executablePath())) return undefined;
  for (const cache of [join(homedir(), "Library/Caches/ms-playwright"), join(homedir(), ".cache/ms-playwright")]) {
    if (!existsSync(cache)) continue;
    for (const dir of readdirSync(cache).filter((d) => d.startsWith("chromium_headless_shell-")).sort().reverse()) {
      for (const sub of ["chrome-headless-shell-mac-arm64", "chrome-headless-shell-linux64", "chrome-headless-shell-mac-x64"]) {
        const path = join(cache, dir, sub, "chrome-headless-shell");
        if (existsSync(path)) return path;
      }
    }
  }
  return undefined;
}

before(async () => {
  browser = await chromium.launch({ executablePath: executablePath(), args: ["--host-resolver-rules=MAP pastel-goshawk-398.convex.cloud ~NOTFOUND, MAP pastel-goshawk-398.convex.site ~NOTFOUND, MAP *.convex.cloud ~NOTFOUND, MAP *.convex.site ~NOTFOUND, MAP maptiler.com ~NOTFOUND, MAP *.maptiler.com ~NOTFOUND"] });
});
after(async () => {
  await browser?.close();
  assert.deepEqual(liveAttempts, [], "no request or socket may reach the live backend");
});

async function open(size = LAPTOP, extra = {}) {
  const ctx = await browser.newContext({ ...size, ...extra });
  const requests = [];
  const errors = [];
  await ctx.route(LIVE, (route) => { liveAttempts.push(route.request().url()); return route.abort(); });
  if (typeof ctx.routeWebSocket === "function") await ctx.routeWebSocket(LIVE, (ws) => { liveAttempts.push(ws.url()); ws.close(); });
  ctx.on("request", (r) => {
    let page = null;
    try { page = r.frame().page(); } catch {}
    requests.push({ url: r.url(), page, body: r.postData() || "" });
  });
  const page = await ctx.newPage();
  const watch = (p) => {
    p.on("pageerror", (e) => errors.push(String(e)));
    p.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  };
  watch(page);
  ctx.on("page", watch);
  return { ctx, page, requests, errors, phone: size === PHONE };
}
const quietErrors = (errors) => errors.filter((e) => !/Failed to load resource/.test(e));

async function dismissNote(page) {
  const got = page.locator("#onboard-dismiss");
  if (await got.isVisible().catch(() => false)) await got.click();
}
// sign a page in as a test account through the map's sign-in page
async function signInAs(page, subject, hash = CATHEDRAL.hash) {
  await page.goto(`${SITE}/apps/global/sign-in.html?return=${encodeURIComponent(`${SITE}/apps/global/${hash}`)}`);
  await page.click(`button[data-subject="${subject}"]`);
  await page.waitForURL(/\/apps\/global\//);
  await page.waitForFunction(() => window.__DATAMAP_FIRST_IDLE__ === true && document.body.classList.contains("pow-signed-in"), null, { timeout: 45000 });
  await dismissNote(page);
}
async function tapAt(t, page, x, y) {
  if (t.phone) await page.touchscreen.tap(x, y);
  else await page.mouse.click(x, y);
}
async function openPlaceByName(t, name, page = t.page) {
  await page.waitForFunction((n) => typeof map !== "undefined" && map.queryRenderedFeatures({ layers: ["pow-places-points"] }).some((f) => f.properties.name === n), name, { timeout: 45000 });
  const pt = await page.evaluate((n) => {
    const f = map.queryRenderedFeatures({ layers: ["pow-places-points"] }).find((x) => x.properties.name === n);
    const p = map.project(f.geometry.coordinates);
    const r = map.getCanvas().getBoundingClientRect();
    return { x: p.x + r.left, y: p.y + r.top };
  }, name);
  await tapAt(t, page, pt.x, pt.y);
  await page.locator(".place-card-popup .popup-title", { hasText: name }).waitFor({ timeout: 10000 });
  return page.locator(".place-card-popup");
}
// the editor, whether it opens at once or behind "Suggest a change"
async function editor(card) {
  const suggest = card.locator('button[data-act="suggest"]');
  if (await suggest.isVisible().catch(() => false)) await suggest.click();
  await card.locator('select[name="tradition"]').waitFor();
}

const GOOGLE = /(^|\.)google\.com$/;
async function blockGoogle(t) {
  const hits = [];
  await t.ctx.route((url) => GOOGLE.test(url.hostname), (route) => { hits.push(route.request().url()); return route.fulfill({ status: 200, contentType: "text/html", body: "<!doctype html><title>stand-in</title>" }); });
  return hits;
}

test("the place card on a laptop: Street View first, in the card, with google's own page beside it; Directions under More; no editor link anywhere", { skip }, async () => {
  const t = await open(LAPTOP);
  const google = await blockGoogle(t);
  await signInAs(t.page, "kit-ra");
  const card = await openPlaceByName(t, CATHEDRAL.name);
  const first = card.locator(".popup-actions").first();
  assert.equal((await first.locator("a, button").first().innerText()).trim(), "Hide Street View", "Street View opens by default on desktop");
  assert.equal(await first.locator('a[href*="/maps/dir/"]').count(), 0, "Directions is not in the first row");
  await card.locator("details.card-more > summary").click();
  assert.equal(await card.locator('details.card-more a[href*="/maps/dir/"]').count(), 1, "Directions is under More");
  assert.match(await card.locator("details.card-more summary").innerText(), /Directions, OpenStreetMap, Share/);
  assert.equal(await card.locator('a[href*="openstreetmap.org/edit"]').count(), 0, "no editor link on the card");
  assert.equal(await card.locator("text=Edit in OSM").count(), 0);
  await card.locator(".streetview iframe").waitFor({ timeout: 10000 });
  const fallback = card.locator(".sv-fallback a");
  assert.ok(await fallback.isVisible(), "google's own street view page is offered beside the embed");
  assert.match(await fallback.getAttribute("href"), /google\.com\/maps\/@\?api=1&map_action=pano/);
  assert.match(await fallback.innerText(), /Open in Google/);
  await first.locator(".sv-toggle").click();
  assert.equal(await fallback.isVisible(), false, "and hides with it");
  assert.equal((await first.locator(".sv-toggle").innerText()).trim(), "Street View");
  // the contribute panel's openstreetmap route views the map and never opens the editor
  await t.page.locator("#contribute-toggle").click();
  const route = t.page.locator("#contribute-osm");
  if (await route.count()) assert.doesNotMatch(await route.getAttribute("href"), /openstreetmap\.org\/edit/);
  assert.equal(await t.page.locator('a[href*="openstreetmap.org/edit"]').count(), 0, "no editor link on the page");
  assert.ok(google.length > 0, "the embed's request was answered in the kit");
  assert.deepEqual(quietErrors(t.errors), []);
  await t.ctx.close();
});

test("the place card on a phone: Street View (google's page) beside the way on in the first row, Directions under More, no editor link", { skip }, async () => {
  const t = await open(PHONE);
  await blockGoogle(t);
  // signed out: a signed-in phone folds the first row under "Place details"
  await t.page.goto(`${SITE}/apps/global/${CATHEDRAL.hash}`);
  await t.page.waitForFunction(() => window.__DATAMAP_FIRST_IDLE__ === true, null, { timeout: 45000 });
  await dismissNote(t.page);
  const card = await openPlaceByName(t, CATHEDRAL.name);
  const row = card.locator(".card-first-row");
  await row.waitFor({ timeout: 10000 });
  const sv = row.locator("a.card-streetview");
  assert.equal((await sv.innerText()).replace(/\s+/g, " ").trim().startsWith("Street View"), true);
  assert.match(await sv.getAttribute("href"), /google\.com\/maps\/@\?api=1&map_action=pano/);
  assert.equal(await row.locator('a[href*="/maps/dir/"]').count(), 0);
  assert.equal(await card.locator('details.card-more a[href*="/maps/dir/"]').count(), 1, "Directions is under More");
  assert.equal(await card.locator('a[href*="openstreetmap.org/edit"]').count(), 0);
  assert.deepEqual(quietErrors(t.errors), []);
  await t.ctx.close();
});


// ---- moving a card (item 1) and Focus (item 7) ------------------------------
const FOCUS_KEY = "powBatchFocus:v1";
const rectOf = (loc) => loc.evaluate((el) => { const r = el.getBoundingClientRect(); return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height, W: innerWidth, H: innerHeight }; });
async function dragBy(page, handle, dx, dy) {
  const h = await handle.boundingBox();
  const x = h.x + Math.min(30, h.width / 3);
  const y = h.y + h.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  for (let i = 1; i <= 12; i += 1) await page.mouse.move(x + (dx * i) / 12, y + (dy * i) / 12);
  await page.mouse.up();
  await page.waitForTimeout(150);
}
async function touchDragBy(t, handle, dx, dy) {
  const h = await handle.boundingBox();
  const x = h.x + Math.min(30, h.width / 3);
  const y = h.y + h.height / 2;
  const cdp = await t.ctx.newCDPSession(t.page);
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
  for (let i = 1; i <= 12; i += 1) {
    await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: x + (dx * i) / 12, y: y + (dy * i) / 12 }] });
    await t.page.waitForTimeout(16);
  }
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await cdp.detach();
  await t.page.waitForTimeout(200);
}

test("a signed-in place card moves by its header with the mouse, shows a grip, stays where it is put while the form is used, and cannot be dragged off the screen", { skip }, async () => {
  const t = await open(LAPTOP);
  await signInAs(t.page, "kit-ra");
  const card = await openPlaceByName(t, CATHEDRAL.name);
  await card.locator(".pow-panel").waitFor({ timeout: 30000 });
  const content = card.locator(".maplibregl-popup-content");
  const head = card.locator(".popup-header");
  const camera = await t.page.evaluate(() => [map.getZoom(), map.getCenter().lng, map.getCenter().lat]);
  const before = await rectOf(content);
  await dragBy(t.page, head, -260, 0);
  const moved = await rectOf(content);
  assert.ok(Math.abs(moved.left - before.left + 260) <= 6 && Math.abs(moved.top - before.top) <= 6, `the card moved with the pointer (${JSON.stringify([before.left, before.top, moved.left, moved.top])})`);
  const after = await t.page.evaluate(() => [map.getZoom(), map.getCenter().lng, map.getCenter().lat]);
  assert.deepEqual(after, camera, "the map did not pan under the drag");
  assert.ok(await card.locator(".popup-header .pow-grip").isVisible(), "a grip in the header shows the card moves");
  // the form: open it and type; the card stays where it was put
  await editor(card);
  await card.locator('input[name="name"]').fill("Synthetic name for the drag test");
  await card.locator('select[name="worship_use"]').selectOption("in_use");
  await t.page.waitForTimeout(400);
  const working = await rectOf(content);
  assert.ok(Math.abs(working.left - moved.left) <= 2, "the card keeps its place across while the form is used");
  assert.ok(Math.abs(working.top - moved.top) <= 2 || working.bottom <= working.H, "and moves only to stay on the screen");
  assert.equal(await card.locator('input[name="name"]').inputValue(), "Synthetic name for the drag test", "the form keeps its typing");
  // the map moves under a moved card; the card stays where it was put
  await t.page.evaluate(() => map.panBy([120, -60], { duration: 0 }));
  await t.page.waitForTimeout(250);
  const panned = await rectOf(content);
  assert.ok(Math.abs(panned.left - working.left) <= 2 && Math.abs(panned.top - working.top) <= 2, `the card stays put while the map moves (${working.left},${working.top} to ${panned.left},${panned.top})`);
  // far past the edges: the card stays on the screen
  await dragBy(t.page, head, 3000, 2000);
  let far = await rectOf(content);
  assert.ok(far.right <= far.W + 1 && far.left >= -1, `not off the right (${far.left}, ${far.right})`);
  assert.ok(far.top >= -1 && far.top + 40 <= far.H, `its header stays on the screen (${far.top})`);
  await dragBy(t.page, head, -4000, -3000);
  far = await rectOf(content);
  assert.ok(far.left >= -1 && far.top >= -1, `not off the top left (${far.left}, ${far.top})`);
  assert.deepEqual(quietErrors(t.errors), []);
  await t.ctx.close();
});

test("a candidate's card moves by its header by touch on a laptop-size touch screen; on a phone no card moves", { skip }, async () => {
  const t = await open({ ...LAPTOP, hasTouch: true });
  await signInAs(t.page, "kit-reviewer");
  await t.page.evaluate((c) => map.jumpTo({ center: [c.lon, c.lat], zoom: 17 }), CANDIDATE);
  await t.page.waitForFunction(() => map.getLayer("pow-candidates-shape") && map.queryRenderedFeatures({ layers: ["pow-candidates-shape"] }).length > 0, null, { timeout: 30000 });
  const pt = await t.page.evaluate((c) => { const p = map.project([c.lon, c.lat]); const r = map.getCanvas().getBoundingClientRect(); return { x: p.x + r.left, y: p.y + r.top }; }, CANDIDATE);
  await t.page.mouse.click(pt.x, pt.y);
  const cand = t.page.locator(".pow-candidate-popup");
  await cand.locator(".pow-panel").waitFor({ timeout: 30000 });
  assert.ok(await cand.locator(".popup-header .pow-grip").isVisible(), "the candidate's card has the grip too");
  const content = cand.locator(".maplibregl-popup-content");
  // the card settles first (its panel fills in, and it is kept on the screen)
  let last = "";
  for (let i = 0; i < 40; i += 1) {
    const now = JSON.stringify(await rectOf(content));
    if (now === last) break;
    last = now;
    await t.page.waitForTimeout(150);
  }
  const before = await rectOf(content);
  const camera = await t.page.evaluate(() => [map.getZoom(), map.getCenter().lng, map.getCenter().lat]);
  await touchDragBy(t, cand.locator(".popup-header"), -200, 0);
  assert.deepEqual(await t.page.evaluate(() => [map.getZoom(), map.getCenter().lng, map.getCenter().lat]), camera, "the map did not pan under the finger");
  const moved = await rectOf(content);
  assert.ok(Math.abs(moved.left - before.left + 200) <= 8 && Math.abs(moved.top - before.top) <= 8, `the card moved with the finger (${JSON.stringify([before.left, before.top, moved.left, moved.top])})`);
  await t.ctx.close();
  // a phone: the card is a sheet and does not move
  const p = await open(PHONE);
  await signInAs(p.page, "kit-ra");
  const card = await openPlaceByName(p, CATHEDRAL.name);
  await card.locator(".pow-panel").waitFor({ timeout: 30000 });
  assert.equal(await card.locator(".popup-header .pow-grip").isVisible(), false, "no grip on a phone");
  const sheet = card.locator(".maplibregl-popup-content");
  const s0 = await rectOf(sheet);
  await touchDragBy(p, card.locator(".popup-header"), -120, 200);
  const s1 = await rectOf(sheet);
  assert.ok(Math.abs(s1.left - s0.left) <= 1 && Math.abs(s1.top - s0.top) <= 1, "the phone's card stays put");
  await p.ctx.close();
});


test("Focus on a contribution card: batch review's switch fills the screen with a small map of the place, is kept on this device under batch review's key, and a card in Focus does not move", { skip }, async () => {
  const t = await open(LAPTOP);
  await signInAs(t.page, "kit-ra");
  let card = await openPlaceByName(t, CATHEDRAL.name);
  await card.locator(".pow-panel").waitFor({ timeout: 30000 });
  let btn = card.locator(".popup-header .pow-focus-btn");
  assert.equal(await btn.innerText(), "Focus");
  assert.equal(await btn.getAttribute("aria-pressed"), "false", "off until pressed");
  await btn.click();
  assert.equal(await btn.getAttribute("aria-pressed"), "true");
  assert.equal(await t.page.evaluate((k) => localStorage.getItem(k), FOCUS_KEY), "on", "kept under batch review's key");
  await t.page.waitForTimeout(300);
  const content = card.locator(".maplibregl-popup-content");
  const r = await rectOf(content);
  assert.ok(r.width >= r.W * 0.8 && r.height >= r.H * 0.75, `the card fills the screen (${Math.round(r.width)} x ${Math.round(r.height)} of ${r.W} x ${r.H})`);
  const inset = card.locator(".pow-inset");
  assert.ok(await inset.isVisible(), "the small map of the place is at the card's top");
  await t.page.waitForFunction(() => document.querySelector(".pow-inset .br-inset-map canvas, .pow-inset .br-inset-text"), null, { timeout: 15000 });
  await dragBy(t.page, card.locator(".popup-header"), -200, 80);
  const still = await rectOf(content);
  assert.ok(Math.abs(still.left - r.left) <= 1 && Math.abs(still.top - r.top) <= 1, "a card in Focus does not move");
  await t.page.screenshot({ path: join(ROOT, "tools/portal-kit/out/contribution-card-focus.png") });
  // the next card opens in Focus; Big map turns it off
  await t.page.keyboard.press("Escape");
  await t.page.waitForTimeout(300);
  if (await t.page.locator(".place-card-popup").count()) await t.page.locator(".place-card-popup .maplibregl-popup-close-button").click();
  card = await openPlaceByName(t, CATHEDRAL.name);
  await card.locator(".pow-panel").waitFor({ timeout: 30000 });
  btn = card.locator(".popup-header .pow-focus-btn");
  assert.equal(await btn.getAttribute("aria-pressed"), "true", "remembered on this device");
  await card.locator(".pow-inset .br-inset-go").click();
  assert.equal(await btn.getAttribute("aria-pressed"), "false");
  assert.equal(await t.page.evaluate((k) => localStorage.getItem(k), FOCUS_KEY), "off");
  assert.equal(await card.locator(".pow-inset").isVisible(), false);
  assert.deepEqual(quietErrors(t.errors), []);
  await t.ctx.close();
});

test("the contributions page has the grip and the Focus switch: it moves by its header on a laptop and stays on the screen, and Focus fills the screen", { skip }, async () => {
  const t = await open(LAPTOP);
  await signInAs(t.page, "kit-ra");
  await t.page.locator("#contribute-toggle").click();
  await t.page.locator("#pow-contributions-open").click();
  const pane = t.page.locator(".pow-page");
  await t.page.waitForFunction(() => document.querySelector(".pow-page .pow-focus-btn"), null, { timeout: 15000 });
  assert.ok(await pane.locator(".pow-queue-head .pow-grip").isVisible());
  assert.equal(await pane.locator(".pow-queue-head").evaluate((el) => getComputedStyle(el).cursor), "grab", "its header shows it can be moved");
  const r0 = await rectOf(pane);
  await dragBy(t.page, pane.locator(".pow-queue-head h2"), -300, 40);
  const r1 = await rectOf(pane);
  assert.ok(Math.abs(r1.left - r0.left + 300) <= 4, `the page moved (${r0.left} to ${r1.left})`);
  await dragBy(t.page, pane.locator(".pow-queue-head h2"), -5000, -5000);
  const r2 = await rectOf(pane);
  assert.ok(r2.left >= 7 && r2.top >= 7, "and stays on the screen");
  await pane.locator(".pow-focus-btn").click();
  await t.page.waitForTimeout(200);
  const r3 = await rectOf(pane);
  assert.ok(r3.width >= r3.W * 0.9, "Focus fills the screen");
  await pane.locator(".pow-focus-btn").click();
  assert.deepEqual(quietErrors(t.errors), []);
  await t.ctx.close();
});

// ---- the review buttons in Contribute (item 8) -------------------------------
for (const [label, size] of [["1280 px", LAPTOP], ["375 px", PHONE]]) {
  for (const who of ["kit-lead", "kit-reviewer"]) {
    test(`Contribute's account box shows Review queue and Batch review to ${who} at ${label}, each reachable on the screen`, { skip }, async () => {
      const t = await open(size);
      await signInAs(t.page, who);
      const toggle = t.page.locator("#contribute-toggle");
      if (await toggle.isVisible().catch(() => false)) await toggle.click();
      else await t.page.locator("#contribute-go").click();
      await t.page.locator("#pow-account").waitFor({ timeout: 15000 });
      // the account box settles (it is drawn again once the roles arrive)
      await t.page.locator("#pow-batch-review-open").waitFor({ timeout: 15000 });
      let last = "";
      for (let i = 0; i < 40; i += 1) {
        const now = await t.page.evaluate(() => { const a = document.getElementById("pow-queue-open"), b = document.getElementById("pow-batch-review-open"); return a && b ? JSON.stringify([a.getBoundingClientRect(), b.getBoundingClientRect()]) : ""; });
        if (now && now === last) break;
        last = now;
        await t.page.waitForTimeout(150);
      }
      for (const id of ["#pow-queue-open", "#pow-batch-review-open"]) {
        const b = t.page.locator(id);
        await b.evaluate((el) => el.scrollIntoView({ block: "nearest" }));
        assert.ok(await b.isVisible(), `${id} shows`);
        const at = await b.evaluate((el) => { const r = el.getBoundingClientRect(); const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return { r: { left: r.left, right: r.right, top: r.top, bottom: r.bottom }, W: innerWidth, H: innerHeight, hit: Boolean(hit && (hit === el || el.contains(hit))) }; });
        assert.ok(at.r.left >= 0 && at.r.right <= at.W && at.r.top >= 0 && at.r.bottom <= at.H, `${id} lies on the screen (${JSON.stringify(at.r)})`);
        assert.ok(at.hit, `nothing covers ${id}`);
      }
      await t.page.screenshot({ path: join(ROOT, `tools/portal-kit/out/contribute-review-buttons-${who}-${size === PHONE ? "phone" : "laptop"}.png`) });
      await t.ctx.close();
    });
  }
}

// the review queue does not move, so its header offers no grab cursor
test("the Review queue's header, which does not move, shows no grab cursor", { skip }, async () => {
  const t = await open(LAPTOP);
  await signInAs(t.page, "kit-reviewer");
  await t.page.locator("#contribute-toggle").click();
  await t.page.locator("#pow-queue-open").waitFor({ timeout: 15000 });
  await t.page.locator("#pow-queue-open").click();
  const head = t.page.locator(".pow-queue:not(.pow-page) .pow-queue-head");
  await head.waitFor({ timeout: 15000 });
  assert.notEqual(await head.evaluate((el) => getComputedStyle(el).cursor), "grab");
  assert.deepEqual(quietErrors(t.errors), []);
  await t.ctx.close();
});

// ---- definitions in the form (item 2) ----------------------------------------
test("each field of the contribution form opens its definition from beside its label, Location among them", { skip }, async () => {
  const t = await open(LAPTOP);
  await signInAs(t.page, "kit-ra");
  const card = await openPlaceByName(t, CATHEDRAL.name);
  await card.locator(".pow-panel").waitFor({ timeout: 30000 });
  await editor(card);
  const keys = ["location", "name", "tradition", "denomination", "worship_use", "period", "basis"];
  for (const key of keys) {
    const def = card.locator(`.pow-form .pow-def[data-def="${key}"]`).first();
    const summary = def.locator("summary");
    await summary.scrollIntoViewIfNeeded();
    assert.ok(await summary.isVisible(), `${key}: the control shows`);
    assert.equal(await def.locator("p").isVisible(), false, `${key}: closed until asked`);
    await summary.click();
    const p = def.locator("p");
    assert.ok(await p.isVisible(), `${key}: a click shows the definition`);
    assert.ok((await p.innerText()).trim().length > 30, `${key}: the definition has words`);
  }
  assert.match(await card.locator('.pow-def[data-def="location"] p').innerText(), /A location is a point on the map/);
  assert.match(await card.locator('.pow-location .pow-now').innerText(), /now: -41\.\d+, 174\.\d+/);
  // every field label in the form has one
  const fields = await card.locator(".pow-form .pow-claim").count();
  const withDef = await card.locator(".pow-form .pow-claim:has(.pow-def)").count();
  assert.equal(withDef, fields, "every claim in the form offers its definition");
  assert.deepEqual(quietErrors(t.errors), []);
  await t.ctx.close();
});

// ---- sharing, off with a confirmation and on again (item 3) -------------------
test("Your contributions: turning sharing off asks first and says what changes; Keep sharing changes nothing; on again saves at once", { skip }, async () => {
  const t = await open(LAPTOP);
  await signInAs(t.page, "kit-ra");
  await t.page.locator("#contribute-toggle").click();
  await t.page.locator("#pow-contributions-open").click();
  const pane = t.page.locator(".pow-page");
  const off = pane.locator('input[name="pow-display"][value="hidden"]');
  const on = pane.locator('input[name="pow-display"][value="shown"]');
  await on.waitFor({ timeout: 15000 });
  try {
    if (!(await on.isChecked())) { await on.check(); await pane.locator('.pow-status[data-saved="shown"]').waitFor({ timeout: 10000 }); }
    const confirm = pane.locator('[data-confirm="hide"]');
    await off.check();
    assert.ok(await confirm.isVisible(), "a confirmation, before anything is saved");
    assert.match(await confirm.innerText(), /other contributors and the public see your changes as by "a contributor"/);
    assert.match(await confirm.innerText(), /in the project's releases, later releases too\. Reviewers and the project lead still see who made each change\. Releases already published keep your pseudonym\./);
    assert.match(await confirm.innerText(), /share it again at any time/);
    await confirm.locator('[data-act="hide-no"]').click();
    assert.equal(await on.isChecked(), true, "Keep sharing leaves it on");
    assert.match(await pane.locator(".pow-status").innerText(), /Nothing changed/);
    await off.check();
    await confirm.locator('[data-act="hide-yes"]').click();
    await pane.locator('.pow-status[data-saved="hidden"]').waitFor({ timeout: 10000 });
    assert.match(await pane.locator(".pow-status").innerText(), /from now on other contributors and the public see your changes as by "a contributor"/);
    assert.match(await pane.locator(".pow-page-name").innerText(), /a contributor/);
    await on.check();
    await pane.locator('.pow-status[data-saved="shown"]').waitFor({ timeout: 10000 });
    assert.match(await pane.locator(".pow-status").innerText(), /see your pseudonym on your changes again/);
    assert.equal(await confirm.isVisible(), false, "turning it on asks nothing");
  } finally {
    if (!(await on.isChecked().catch(() => true))) await on.check().catch(() => {});
  }
  assert.deepEqual(quietErrors(t.errors), []);
  await t.ctx.close();
});

// ---- the place's coordinates copy on a tap; the note box is open ------------
// the clipboard as a stand-in that records what is copied
function fakeClipboard() {
  window.__copied = [];
  const clip = { writeText: (text) => (window.__copied.push(text), Promise.resolve()) };
  try { Object.defineProperty(Navigator.prototype, "clipboard", { configurable: true, get: () => clip }); } catch {}
  try { Object.defineProperty(navigator, "clipboard", { configurable: true, get: () => clip }); } catch {}
}
for (const [label, size] of [["375 px", PHONE], ["1280 px", LAPTOP]]) {
  test(`coordinates (${label}): the place card shows the place's coordinates, and a tap or click on them copies them as lat, lng to six decimals and says Copied; the form's "now" copies the same`, { skip }, async () => {
    const t = await open(size);
    await t.ctx.addInitScript(fakeClipboard);
    await signInAs(t.page, "kit-ra");
    const card = await openPlaceByName(t, CATHEDRAL.name);
    await card.locator(".pow-panel").waitFor({ timeout: 30000 });
    // the card's own point, from the map's feature
    const own = await t.page.evaluate((n) => {
      const f = map.queryRenderedFeatures({ layers: ["pow-places-points"] }).find((x) => x.properties.name === n);
      return f.geometry.coordinates[1].toFixed(6) + ", " + f.geometry.coordinates[0].toFixed(6);
    }, CATHEDRAL.name);
    const shown = card.locator("[data-coords-line] [data-copy-coords]");
    assert.equal(await shown.count(), 1, "the card shows the coordinates");
    assert.equal((await shown.innerText()).trim(), own, "the card shows its own coordinates");
    assert.match(await shown.getAttribute("aria-label"), /^Copy coordinates /);
    await shown.scrollIntoViewIfNeeded();
    if (t.phone) await shown.tap(); else await shown.click();
    await t.page.waitForFunction(() => window.__copied.length === 1);
    assert.deepEqual(await t.page.evaluate(() => window.__copied), [own], "the copy is the card's own coordinates");
    assert.equal((await card.locator("[data-coords-line] .pow-copied").innerText()).trim(), "Copied");
    await editor(card);
    const now = card.locator(".pow-location .pow-now [data-copy-coords]");
    assert.equal((await now.innerText()).trim(), own);
    await now.scrollIntoViewIfNeeded();
    if (t.phone) await now.tap(); else await now.click();
    await t.page.waitForFunction(() => window.__copied.length === 2);
    assert.equal(await t.page.evaluate(() => window.__copied[1]), own);
    assert.equal(await card.locator('select[name="tradition"]').count(), 1, "a tap on the coordinates leaves the form open");
    assert.deepEqual(quietErrors(t.errors), []);
    await t.ctx.close();
  });

  test(`note (${label}): Suggest a change opens with its free-text box open, optional, and a note saved with a change shows with it`, { skip }, async () => {
    const t = await open(size);
    await signInAs(t.page, "kit-ra");
    const card = await openPlaceByName(t, CATHEDRAL.name);
    await card.locator(".pow-panel").waitFor({ timeout: 30000 });
    await editor(card);
    const box = card.locator('.pow-form textarea[name="note"]');
    assert.equal(await box.count(), 1);
    assert.equal(await box.evaluate((el) => Boolean(el.closest("details:not([open]), [hidden]"))), false, "the box is behind no toggle");
    await box.scrollIntoViewIfNeeded();
    assert.ok(await box.isVisible(), "the box shows when the form opens");
    assert.match(await card.locator(".pow-note-field").innerText(), /Anything else\? Describe the change in your own words \(optional\)/);
    // a note alone is kept and the form says what else it needs
    await box.fill("The hall at the back is now a café.");
    await card.locator('button[type="submit"]').click();
    assert.match(await card.locator(".pow-form .pow-error").innerText(), /a note alone cannot be saved yet/);
    assert.equal(await box.inputValue(), "The hall at the back is now a café.");
    await card.locator('select[name="worship_use"]').selectOption("in_use");
    await card.locator('[name="reason:worship_use"]').fill(`Service times on the door (${label}, ${Date.now()})`);
    await card.locator('input[name="basis"]').fill("visited on 9 December 2026");
    await card.locator('button[type="submit"]').click();
    const saved = card.locator(".pow-saved[data-serial]");
    await saved.waitFor();
    const serial = await saved.getAttribute("data-serial");
    const change = card.locator(`.pow-change[data-serial="${serial}"]`);
    await change.waitFor();
    assert.match(await change.locator("[data-change-note]").innerText(), /In the contributor's words: The hall at the back is now a café\./);
    assert.deepEqual(quietErrors(t.errors), []);
    await t.ctx.close();
    // a reviewer reads the note with the proposal, above Accept (on a phone
    // the decisions are drawn before the rest of the change)
    const r = await open(size);
    await signInAs(r.page, "kit-reviewer");
    const theirCard = await openPlaceByName(r, CATHEDRAL.name);
    const theirs = theirCard.locator(`.pow-change[data-serial="${serial}"]`);
    await theirs.waitFor({ state: "attached", timeout: 30000 });
    const moreOpen = theirCard.locator('[data-act="more-open"]');
    if (!(await theirs.isVisible()) && (await moreOpen.count())) await moreOpen.click();
    const note = theirs.locator("[data-change-note]");
    const accept = theirs.locator('[data-act="accept"]');
    assert.equal(await accept.count(), 1, "the change with a source and a note is offered for Accept");
    const [noteBox, acceptBox] = [await note.boundingBox(), await accept.boundingBox()];
    assert.ok(noteBox && acceptBox && noteBox.y + noteBox.height <= acceptBox.y, `the note is above Accept (${JSON.stringify([noteBox, acceptBox])})`);
    assert.deepEqual(quietErrors(r.errors), []);
    await r.ctx.close();
  });
}

test("note without a source: a change with a note and no source is saved as one with no source, C1 failed and in no lane", { skip }, async () => {
  const t = await open(LAPTOP);
  await signInAs(t.page, "kit-ra");
  const card = await openPlaceByName(t, CATHEDRAL.name);
  await card.locator(".pow-panel").waitFor({ timeout: 30000 });
  await editor(card);
  await card.locator('select[name="worship_use"]').selectOption("in_use");
  await card.locator('[name="reason:worship_use"]').fill(`Service times on the door (no source, ${Date.now()})`);
  await card.locator('input[name="basis"]').fill("");
  await card.locator('.pow-form textarea[name="note"]').fill("The hall at the back is now a café.");
  await card.locator('button[type="submit"]').click();
  const saved = card.locator(".pow-saved[data-serial]");
  await saved.waitFor();
  const change = card.locator(`.pow-change[data-serial="${await saved.getAttribute("data-serial")}"]`);
  await change.waitFor();
  assert.match(await change.locator("[data-change-note]").innerText(), /In the contributor's words: The hall at the back is now a café\./);
  assert.equal(await change.locator('.pow-check[data-check="C1"]').getAttribute("class"), "pow-check pow-check-fail", "C1 failed: the note is not a source");
  assert.match(await change.locator(".pow-lane").innerText(), /^cannot be accepted: C1 Source/, "in no lane");
  assert.match(await change.locator('[data-why="author"]').innerText(), /cannot be accepted yet: C1 Source failed/);
  assert.deepEqual(quietErrors(t.errors), []);
  await t.ctx.close();
});
