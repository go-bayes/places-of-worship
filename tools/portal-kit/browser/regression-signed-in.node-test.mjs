// regression rows 16, 17 and 20 of the portal climb (faults a person met in
// a review screen), where lane a's tests leave a gap: the reviewer's queue
// item and the phone width. written by the regression checker of round 2.
// chromium; the live backend is blocked by dns, route and socket route.
import assert from "node:assert/strict";
import test, { after, before } from "node:test";
import { existsSync, readdirSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright";
import { KEYS_PATH } from "../lib/backend.mjs";
import { loadOrCreateKeys, mintToken } from "../lib/issuer.mjs";
import { assertLocalBackend } from "../lib/local-switch.mjs";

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
  browser = await chromium.launch({ executablePath: executablePath(), args: ["--host-resolver-rules=MAP pastel-goshawk-398.convex.cloud ~NOTFOUND, MAP pastel-goshawk-398.convex.site ~NOTFOUND, MAP *.convex.cloud ~NOTFOUND, MAP *.convex.site ~NOTFOUND"] });
});
after(async () => {
  await browser?.close();
  assert.deepEqual(liveAttempts, [], "no request or socket may reach the live backend");
});

async function open(size = LAPTOP) {
  const ctx = await browser.newContext(size);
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
async function typeReason(card, facet, text) {
  const perClaim = card.locator(`[name="reason:${facet}"]`);
  if (await perClaim.count()) await perClaim.fill(text);
  else await card.locator('textarea[name="reason"]').fill(text);
}

const savedSerial = async (card) => card.locator(".pow-saved[data-serial]").getAttribute("data-serial");
async function proposeClean(t, text) {
  const card = await openPlaceByName(t, CATHEDRAL.name);
  await card.locator(".pow-panel").waitFor({ timeout: 30000 });
  await editor(card);
  await card.locator('select[name="denomination"], input[name="denomination"]').fill(`Anglican ${text}`);
  await card.locator('[name="reason:denomination"]').fill(`Diocese list ${text}`);
  await card.locator('input[name="basis"]').fill("https://example.org/diocese");
  await card.locator('button[type="submit"]').click();
  return savedSerial(card);
}

// row 17: map and street view on every card that may show a location. the
// reviewer's queue item is the review card the fault was met on
for (const [label, size] of [["laptop", LAPTOP], ["375 px", PHONE]]) {
  test(`row 17 (queue, ${label}): a queue item for a place with a location offers its map, Directions and Street View`, { skip }, async () => {
    const ra = await open(size);
    await signInAs(ra.page, "kit-ra");
    const serial = await proposeClean(ra, `r17-${label}-${Date.now()}`);
    await ra.ctx.close();
    const t = await open(size);
    await signInAs(t.page, "kit-reviewer");
    await t.page.click(t.phone ? "#contribute-go" : "#contribute-toggle");
    await t.page.click("#pow-queue-open");
    const pane = t.page.locator(".pow-queue");
    // the first queue item with a location, in the tab the panel opens on: the
    // queue lists the oldest of each lane first, so the change this test
    // proposed may sit beyond what it holds in a long-lived kit state
    const cloud = assertLocalBackend(process.env.POW_KIT_CLOUD);
    const res = await fetch(`${cloud}/api/query`, { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${mintToken(loadOrCreateKeys(KEYS_PATH), "kit-reviewer")}` }, body: JSON.stringify({ path: "placeChanges:queue", args: { state: "open" }, format: "json" }) });
    const items = (await res.json()).value.items;
    const tab = (c) => (c.lane == null || c.checklist.some((x) => x.result === "fail") || c.blocked ? "blocked" : String(c.lane));
    const indexIn = (c) => items.filter((x) => tab(x) === tab(c)).indexOf(c);
    const located = items.filter((c) => c.location).sort((a, b) => indexIn(a) - indexIn(b));
    const own = located.find((c) => String(c.serial) === serial);
    const mine = own && indexIn(own) < 40 ? own : located[0];
    assert.ok(mine, "a queue item has a location");
    const target = String(mine.serial);
    const steps = indexIn(mine);
    await pane.locator(`.pow-lanes button[data-lane="${tab(mine)}"]`).click({ timeout: 15000 });
    // step to it with the queue's own key
    for (let i = 0; i < steps + 5; i += 1) {
      if ((await pane.locator(".pow-queue-item .pow-change").getAttribute("data-serial")) === target) break;
      await pane.locator(".pow-queue-item .pow-change").focus();
      await t.page.keyboard.press("n");
    }
    const item = pane.locator(".pow-queue-item");
    assert.equal(await item.locator(".pow-change").getAttribute("data-serial"), target, "the queue reaches the item");
    assert.equal(await item.locator('[data-act="show-on-map"]').count(), 1, "the item can show its place on the map");
    const lat = mine.location.lat.toFixed(6);
    const sv = await item.locator('a[data-link="streetview"]').getAttribute("href", { timeout: 2000 });
    assert.ok(sv.includes(`map_action=pano&viewpoint=${lat},`), sv);
    assert.ok((await item.locator('a[data-link="directions"]').getAttribute("href", { timeout: 2000 })).includes(`destination=${lat},`));
    assert.deepEqual(quietErrors(t.errors), []);
    await t.ctx.close();
  });
}

// row 16 at the phone width: lane a tests it at laptop size only
test("row 16 (375 px): a change that cannot be accepted shows the reviewer why Accept is missing and what can be done, and the author the remedy", { skip }, async () => {
  const t = await open(PHONE);
  await signInAs(t.page, "kit-ra");
  const card = await openPlaceByName(t, CATHEDRAL.name);
  await card.locator(".pow-panel").waitFor({ timeout: 30000 });
  await editor(card);
  await card.locator('select[name="tradition"]').selectOption("other");
  await card.locator('[name="reason:tradition"]').fill(`The sign names the diocese (phone, ${Date.now()})`);
  await card.locator('button[type="submit"]').click();
  const serial = await savedSerial(card);
  const mine = card.locator(`.pow-change[data-serial="${serial}"]`);
  await mine.waitFor();
  const authorWhy = mine.locator('[data-why="author"]');
  assert.match(await authorWhy.innerText(), /cannot be accepted yet: C1 Source failed\. To fix it, choose Revise/);
  assert.ok(await authorWhy.isVisible());
  await t.ctx.close();
  const r = await open(PHONE);
  await signInAs(r.page, "kit-reviewer");
  const theirs = (await openPlaceByName(r, CATHEDRAL.name)).locator(`.pow-change[data-serial="${serial}"]`);
  await theirs.waitFor({ timeout: 30000 });
  assert.equal(await theirs.locator('[data-act="accept"]').count(), 0);
  const why = theirs.locator('[data-why="accept"]');
  assert.match(await why.innerText(), /Accept is not offered: .*C1 Source/);
  assert.match(await why.innerText(), /override|decline/i);
  await why.scrollIntoViewIfNeeded();
  assert.ok(await why.isVisible());
  assert.ok((await theirs.boundingBox()).width <= 375);
  assert.deepEqual(quietErrors(r.errors), []);
  await r.ctx.close();
});

// row 20 at the phone width
test("row 20 (375 px): letters typed in a reviewer's note go into the note and decide nothing; Esc leaves it and D then declines", { skip }, async () => {
  const t = await open(PHONE);
  await signInAs(t.page, "kit-ra");
  const serial = await proposeClean(t, `r20-phone-${Date.now()}`);
  await t.ctx.close();
  const r = await open(PHONE);
  await signInAs(r.page, "kit-reviewer");
  const card = await openPlaceByName(r, CATHEDRAL.name);
  const change = card.locator(`.pow-change[data-serial="${serial}"]`);
  await change.waitFor({ timeout: 30000 });
  const note = change.locator(".pow-note");
  await note.tap();
  await r.page.keyboard.type("add a date");
  assert.equal(await note.inputValue(), "add a date");
  assert.equal(await change.getAttribute("data-state"), "open", "letters in the note decide nothing");
  const hintId = await note.getAttribute("aria-describedby");
  assert.match(await r.page.locator(`#${hintId}`).innerText(), /letters are typed into the note; press Esc to leave it/);
  await r.page.keyboard.press("Escape");
  assert.equal(await r.page.locator(".place-card-popup").count(), 1, "Esc in the note does not close the card");
  await r.page.keyboard.press("d");
  await card.locator(".pow-saved", { hasText: `Declined: 1 change (change ${serial})` }).waitFor();
  assert.deepEqual(quietErrors(r.errors), []);
  await r.ctx.close();
});
