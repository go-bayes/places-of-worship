// lane a of round 2 (the portal climb): the signed-in panels on the main
// map. the hard gate first: a tab left open when the account changes in
// another tab must close its editors, drop the first account's draft from
// the screen and show the new state; nothing is sent under the wrong
// account. then the faults a person met in a review screen (regression rows
// 16 to 20) and the panel's own acceptance points. chromium at laptop size
// and 375 px; the live backend is blocked by dns, route and socket route.
import assert from "node:assert/strict";
import test, { after, before } from "node:test";
import { existsSync, readdirSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright";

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

// ---- the hard gate: two tabs ------------------------------------------------
test("two tabs: another account signing in elsewhere closes this tab's editor, hides the first account's draft and shows the new account; nothing is sent under the wrong account", { skip }, async () => {
  const t = await open(LAPTOP);
  await signInAs(t.page, "kit-ra");
  const card = await openPlaceByName(t, CATHEDRAL.name);
  await card.locator(".pow-panel").waitFor({ timeout: 30000 });
  await editor(card);
  await card.locator('select[name="tradition"]').selectOption("christian");
  await typeReason(card, "tradition", "first account private draft");
  await t.page.waitForTimeout(400);
  // the second tab signs in as the reviewer on the same browser
  const second = await t.ctx.newPage();
  await signInAs(second, "kit-reviewer");
  // the first tab follows: its editor closes and the ra's typing leaves the screen
  await t.page.waitForFunction(() => !document.querySelector(".pow-form") && !document.body.innerText.includes("first account private draft"), null, { timeout: 8000 });
  await t.page.waitForFunction(() => (document.body.dataset.powRoles || "").includes("reviewer"), null, { timeout: 15000 });
  // the first tab says what happened
  await t.page.locator(".pow-session-note").waitFor({ timeout: 8000 });
  // no mutation left the first tab after the switch
  const sent = t.requests.filter((r) => r.page === t.page && /\/api\/mutation/.test(r.url));
  assert.deepEqual(sent.map((r) => r.body), []);
  // and a sign-out in the second tab leaves the first tab signed out
  await dismissNote(second);
  await second.click("#contribute-toggle");
  await Promise.all([second.waitForNavigation(), second.click("#pow-sign-out")]);
  await t.page.waitForFunction(() => !document.body.classList.contains("pow-signed-in") && !document.querySelector(".pow-panel"), null, { timeout: 8000 });
  assert.deepEqual(quietErrors(t.errors), []);
  await t.ctx.close();
});

test("two tabs: a save from a tab the account left is refused in the browser before it is sent", { skip }, async () => {
  const t = await open(LAPTOP);
  await signInAs(t.page, "kit-ra");
  const card = await openPlaceByName(t, CATHEDRAL.name);
  await card.locator(".pow-panel").waitFor({ timeout: 30000 });
  await editor(card);
  await card.locator('select[name="tradition"]').selectOption("christian");
  await typeReason(card, "tradition", "typed before the account changed");
  // the saved session changes under the open editor with no storage event
  // reaching this tab (a write in the same tab fires none), as when a
  // browser delivers the event late; the person presses save at once
  await t.page.evaluate(async () => {
    const { token } = await (await fetch("/__kit/token?subject=kit-reviewer")).json();
    localStorage.setItem("powConvexAuth:v1", JSON.stringify({ token, saved_at: Date.now() }));
  });
  const before = t.requests.filter((r) => r.page === t.page && /\/api\/mutation/.test(r.url)).length;
  await card.locator('button[type="submit"]').click();
  await t.page.waitForTimeout(800);
  const after = t.requests.filter((r) => r.page === t.page && /\/api\/mutation/.test(r.url)).length;
  assert.equal(after - before, 0, "no mutation may go out under the other account's token");
  await t.page.locator(".pow-session-note").waitFor({ timeout: 8000 });
  await t.ctx.close();
});
