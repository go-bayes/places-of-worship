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
  await card.locator('select[name="tradition"]').selectOption("other");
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
  await card.locator('select[name="tradition"]').selectOption("other");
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

// ---- regression rows 16 to 20 and the panel's acceptance points -----------
const savedSerial = async (card) => card.locator(".pow-saved[data-serial]").getAttribute("data-serial");

for (const [label, size] of [["laptop", LAPTOP], ["375 px", PHONE]]) {
  test(`row 19 (${label}): each claim is corrected singly, with its current value, a labelled value and its own reason; the save counts changes (row 18)`, { skip }, async () => {
    const t = await open(size);
    await signInAs(t.page, "kit-ra");
    const card = await openPlaceByName(t, CATHEDRAL.name);
    await card.locator(".pow-panel").waitFor({ timeout: 30000 });
    await editor(card);
    for (const facet of ["name", "tradition", "denomination", "worship_use", "period:0"]) {
      const claim = card.locator(`.pow-claim[data-facet="${facet}"]`);
      assert.equal(await claim.count(), 1, `a line for ${facet}`);
      assert.match(await claim.locator(".pow-now").innerText(), /^now: /);
      assert.equal(await claim.locator(facet.startsWith("period") ? `[name="${facet}:start"]` : `[name="${facet}"]`).count(), 1);
    }
    await card.locator('select[name="tradition"]').selectOption("other");
    await card.locator('[name="reason:tradition"]').fill(`Cathedral of the Anglican diocese (${label}, ${Date.now()})`);
    await card.locator('select[name="worship_use"]').selectOption("in_use");
    await card.locator('[name="reason:worship_use"]').fill("Service times on the door");
    await card.locator('input[name="basis"]').fill("visited on 6 December 2026");
    await card.locator('button[type="submit"]').click();
    const saved = card.locator(".pow-saved[data-serial]");
    await saved.waitFor();
    const text = await saved.innerText();
    assert.match(text, /^Saved: 1 change \(change \d+\) with 2 values\.$/);
    assert.doesNotMatch(text, /row/i);
    const serial = await saved.getAttribute("data-serial");
    const change = card.locator(`.pow-change[data-serial="${serial}"]`);
    await change.waitFor();
    const rows = await change.locator(".pow-proposal li").allInnerTexts();
    assert.equal(rows.length, 2);
    assert.match(rows.join(" | "), /Tradition: Other because Cathedral/);
    assert.match(rows.join(" | "), /Worship use: In use because Service times/);
    if (t.phone) assert.ok((await card.boundingBox()).width <= 375);
    // the correction route and More stay above the panel, in reach
    const order = await t.page.evaluate(() => {
      const c = document.querySelector(".place-card-popup");
      const revise = c.querySelector(".popup-revise");
      const panel = c.querySelector(".pow-panel");
      const more = c.querySelector(".card-more");
      c.querySelector(".card-scroll")?.scrollTo(0, 0);
      const r = more ? more.getBoundingClientRect() : null;
      return { reviseFirst: Boolean(revise && panel && revise.compareDocumentPosition(panel) & Node.DOCUMENT_POSITION_FOLLOWING), moreInView: r ? r.top >= 0 && r.bottom <= innerHeight : null };
    });
    assert.equal(order.reviseFirst, true, "Correct this record comes before the panel");
    if (order.moreInView !== null) assert.equal(order.moreInView, true, "More is in view with the panel open");
    await t.page.screenshot({ path: join(ROOT, `tools/portal-kit/out/a-claims-${t.phone ? "phone" : "laptop"}.png`) });
    assert.deepEqual(quietErrors(t.errors), []);
    await t.ctx.close();
  });
}

test("row 16: a change that cannot be accepted shows its reason and remedy instead of Accept; the author revises it and Accept appears", { skip }, async () => {
  const t = await open(LAPTOP);
  await signInAs(t.page, "kit-ra");
  let card = await openPlaceByName(t, CATHEDRAL.name);
  await card.locator(".pow-panel").waitFor({ timeout: 30000 });
  await editor(card);
  await card.locator('select[name="tradition"]').selectOption("other");
  await card.locator('[name="reason:tradition"]').fill(`The sign names the diocese (${Date.now()})`);
  await card.locator('button[type="submit"]').click();
  const first = await savedSerial(card);
  const mine = card.locator(`.pow-change[data-serial="${first}"]`);
  await mine.waitFor();
  assert.match(await mine.locator('[data-why="author"]').innerText(), /cannot be accepted yet: C1 Source failed\. To fix it, choose Revise and say what was seen or read/);
  // the reviewer sees why Accept is missing and what can be done
  const r = await open(LAPTOP);
  await signInAs(r.page, "kit-reviewer");
  card = await openPlaceByName(r, CATHEDRAL.name);
  const theirs = card.locator(`.pow-change[data-serial="${first}"]`);
  await theirs.waitFor({ timeout: 30000 });
  assert.equal(await theirs.locator('[data-act="accept"]').count(), 0);
  const why = await theirs.locator('[data-why="accept"]').innerText();
  assert.match(why, /Accept is not offered: .*C1 Source/);
  assert.match(why, /override|decline/i);
  assert.equal(await theirs.locator('[data-act="decline"]').count(), 1);
  // the author revises: a new change, the first withdrawn
  card = t.page.locator(".place-card-popup");
  await mine.locator('[data-act="revise"]').click();
  assert.equal(await card.locator('select[name="tradition"]').inputValue(), "other");
  await card.locator('input[name="basis"]').fill("https://example.org/cathedral");
  await card.locator('button[type="submit"]').click();
  await card.locator(".pow-saved", { hasText: `replacing change ${first}, which is withdrawn` }).waitFor();
  const second = await savedSerial(card);
  await card.locator(`.pow-change[data-serial="${first}"][data-state="withdrawn"]`).waitFor({ state: "attached" });
  // released, declined and withdrawn changes are folded below the open ones
  assert.equal(await card.locator(`details.pow-closed .pow-change[data-serial="${first}"]`).count(), 1);
  await r.page.reload();
  await r.page.waitForFunction(() => window.__DATAMAP_FIRST_IDLE__ === true && document.body.classList.contains("pow-signed-in"), null, { timeout: 45000 });
  card = await openPlaceByName(r, CATHEDRAL.name);
  await card.locator(`.pow-change[data-serial="${second}"] [data-act="accept"]`).waitFor({ timeout: 30000 });
  assert.deepEqual(quietErrors(t.errors), []);
  await t.ctx.close();
  await r.ctx.close();
});

test("row 20: a key typed in the note goes into the note, the hint says how to leave it, and the decision key works once out of it", { skip }, async () => {
  const t = await open(LAPTOP);
  await signInAs(t.page, "kit-ra");
  let card = await openPlaceByName(t, CATHEDRAL.name);
  await card.locator(".pow-panel").waitFor({ timeout: 30000 });
  await editor(card);
  await card.locator('select[name="worship_use"]').selectOption("unknown");
  await card.locator('[name="reason:worship_use"]').fill(`No sign of services from the street (${Date.now()})`);
  await card.locator('input[name="basis"]').fill("street view, 2025 imagery");
  await card.locator('button[type="submit"]').click();
  const serial = await savedSerial(card);
  await t.ctx.close();
  const r = await open(LAPTOP);
  await signInAs(r.page, "kit-reviewer");
  card = await openPlaceByName(r, CATHEDRAL.name);
  const change = card.locator(`.pow-change[data-serial="${serial}"]`);
  await change.waitFor({ timeout: 30000 });
  const note = change.locator(".pow-note");
  await note.click();
  await r.page.keyboard.type("duplicate of a draft");
  assert.equal(await note.inputValue(), "duplicate of a draft");
  assert.equal(await change.getAttribute("data-state"), "open", "letters in the note decide nothing");
  const hintId = await note.getAttribute("aria-describedby");
  assert.match(await r.page.locator(`#${hintId}`).innerText(), /letters are typed into the note; press Esc to leave it/);
  assert.ok(await r.page.locator(`#${hintId}`).isVisible());
  await r.page.keyboard.press("Escape");
  assert.equal(await r.page.evaluate(() => document.activeElement?.classList.contains("pow-change")), true, "Esc leaves the note for the change");
  assert.equal(await r.page.locator(".place-card-popup").count(), 1, "Esc in the note does not close the card");
  await r.page.keyboard.press("d");
  await card.locator(".pow-saved", { hasText: `Declined: 1 change (change ${serial})` }).waitFor();
  assert.deepEqual(quietErrors(r.errors), []);
  await r.ctx.close();
});

test("the commonest edit takes four actions: click the place, choose the tradition, a reason with its link, Save", { skip }, async () => {
  const t = await open(LAPTOP);
  await signInAs(t.page, "kit-ra");
  let actions = 0;
  const card = await openPlaceByName(t, CATHEDRAL.name); actions += 1;
  await card.locator('select[name="tradition"]').waitFor({ timeout: 30000 });
  await card.locator('select[name="tradition"]').selectOption("other"); actions += 1;
  await card.locator('[name="reason:tradition"]').fill(`Diocese website lists it https://example.org/diocese/cathedral?at=${Date.now()}`); actions += 1;
  await card.locator('button[type="submit"]').click(); actions += 1;
  const serial = await savedSerial(card);
  const change = card.locator(`.pow-change[data-serial="${serial}"]`);
  await change.waitFor();
  const notPassed = await change.locator(".pow-check:not(.pow-check-pass)").allInnerTexts();
  assert.ok(!notPassed.some((s) => /^C1 /.test(s)), `the link in the reason is the source: ${notPassed.join(", ")}`);
  assert.deepEqual(notPassed.filter((s) => !/^C4 /.test(s)), [], "only a duplicate flag (other open changes on the test place) may remain");
  assert.ok(actions <= 4, `${actions} actions`);
  console.log(`commonest edit: ${actions} actions from the click to a saved change`);
  await t.ctx.close();
});

for (const [label, size] of [["laptop", LAPTOP], ["375 px", PHONE]]) {
  test(`row 17 (${label}): a candidate's card has the map, Directions and Street View; the "Move Closer" hint does not cover it`, { skip }, async () => {
    const t = await open(size);
    await signInAs(t.page, "kit-ra", `#map=17/${CANDIDATE.lat}/${CANDIDATE.lon}`);
    await t.page.waitForFunction(() => typeof map !== "undefined" && map.getLayer("pow-candidates-shape") && map.queryRenderedFeatures({ layers: ["pow-candidates-shape"] }).length > 0, null, { timeout: 30000 });
    const pt = await t.page.evaluate((c) => { const p = map.project([c.lon, c.lat]); const r = map.getCanvas().getBoundingClientRect(); return { x: p.x + r.left, y: p.y + r.top }; }, CANDIDATE);
    await tapAt(t, t.page, pt.x, pt.y);
    const card = t.page.locator(".pow-candidate-popup");
    await card.locator(".pow-mark-candidate").waitFor();
    const sv = await card.locator('a[data-link="streetview"]').getAttribute("href");
    assert.match(sv, /map_action=pano&viewpoint=33\.770200,-84\.365500/);
    assert.match(await card.locator('a[data-link="directions"]').getAttribute("href"), /destination=33\.770200,-84\.365500/);
    assert.match(await card.locator('a[data-link="osm"]').getAttribute("href"), /openstreetmap\.org/);
    await t.page.waitForTimeout(300);
    const hint = await t.page.evaluate(() => { const h = document.getElementById("click-hint"); if (!h) return { shown: false }; const s = getComputedStyle(h); return { shown: s.visibility !== "hidden" && s.display !== "none" && h.classList.contains("visible") && h.textContent.length > 0 }; });
    assert.equal(hint.shown, false, "the Move Closer hint is not over the card");
    await t.page.keyboard.press("Escape");
    // a case with no location says why it has no map and how to give it one;
    // on the phone the contribute sheet gives way so the card is above it
    await t.page.click(t.phone ? "#contribute-go" : "#contribute-toggle");
    await t.page.locator("#pow-no-location button", { hasText: "Fixture Lost Chapel" }).click();
    const lost = t.page.locator(".pow-candidate-popup", { hasText: "Fixture Lost Chapel" });
    await lost.locator('[data-why="no-location"]').waitFor();
    assert.match(await lost.locator('[data-why="no-location"]').innerText(), /No location yet.*Nominate missing PoW/);
    assert.equal(await t.page.locator("#contribute-panel").isVisible(), false, "the contribute sheet gave way");
    await t.page.screenshot({ path: join(ROOT, `tools/portal-kit/out/a-candidate-${t.phone ? "phone" : "laptop"}.png`) });
    assert.deepEqual(quietErrors(t.errors), []);
    await t.ctx.close();
  });
}

// the longest cards, a reviewer's place card and a candidate's card with the
// editor open: the last control in each scrolls into view by wheel at
// 1280 x 720 and by a finger at 375 px, the map neither pans nor zooms under
// the card meanwhile, and the control takes the click or tap there
const SHORT_LAPTOP = { viewport: { width: 1280, height: 720 } };
async function cardEnd(page, sel) {
  return page.evaluate((s) => {
    const scroll = document.querySelector(s + " .card-scroll");
    const controls = [...scroll.querySelectorAll("button, a[href], summary, select, input, textarea")].filter((e) => e.getClientRects().length && !e.disabled);
    const last = controls[controls.length - 1];
    if (!last.dataset.kitLast) {
      last.dataset.kitLast = "1";
      last.addEventListener("click", () => { window.__kitLastClicked = true; }, { capture: true, once: true });
    }
    const r = last.getBoundingClientRect();
    const b = scroll.getBoundingClientRect();
    const x = r.left + Math.min(r.width / 2, 24);
    const y = r.top + r.height / 2;
    const hit = document.elementFromPoint(x, y);
    return {
      label: (last.textContent || last.getAttribute("aria-label") || last.tagName).trim().slice(0, 40),
      top: scroll.scrollTop,
      room: scroll.scrollHeight - scroll.clientHeight,
      inView: r.top >= b.top - 1 && r.bottom <= b.bottom + 1 && r.bottom <= window.innerHeight,
      hit: Boolean(hit && (hit === last || last.contains(hit))),
      x, y,
      box: { x: b.left, y: b.top, w: b.width, h: b.height },
      camera: [map.getZoom(), map.getCenter().lng, map.getCenter().lat],
    };
  }, sel);
}
async function scrollCardToEnd(t, sel) {
  let at = await cardEnd(t.page, sel);
  const { box } = at;
  if (!t.phone) {
    await t.page.mouse.move(box.x + box.w / 2, box.y + box.h / 2);
    for (let i = 0; i < 40 && at.top < at.room - 1; i += 1) {
      await t.page.mouse.wheel(0, 120);
      await t.page.waitForTimeout(40);
      at = await cardEnd(t.page, sel);
    }
  } else {
    // a finger drags up the card's body, from near its foot to near its top
    const cdp = await t.ctx.newCDPSession(t.page);
    const x = box.x + 40;
    for (let i = 0; i < 12 && at.top < at.room - 1; i += 1) {
      const from = box.y + box.h - 40;
      await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y: from }] });
      for (let s = 1; s <= 10; s += 1) {
        await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x, y: from - s * ((box.h - 80) / 10) }] });
        await t.page.waitForTimeout(16);
      }
      await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
      await t.page.waitForTimeout(300);
      at = await cardEnd(t.page, sel);
    }
    await cdp.detach();
  }
  await t.page.waitForTimeout(200);
  return cardEnd(t.page, sel);
}
async function reachCardEnd(t, sel, what) {
  // the card grown by its editor is brought back above the bottom bar first
  await t.page.waitForFunction((s) => document.querySelector(s + " .maplibregl-popup-content").getBoundingClientRect().bottom <= window.innerHeight, sel, { timeout: 5000 });
  await t.page.waitForTimeout(300);
  const start = await cardEnd(t.page, sel);
  assert.ok(start.room > 0 && !start.inView, `${what}: the card is taller than the room, its last control (${start.label}) out of view at first`);
  const end = await scrollCardToEnd(t, sel);
  assert.ok(end.top > 0, `${what}: the card's body scrolled`);
  assert.ok(end.inView, `${what}: the last control (${end.label}) is in view in the card`);
  assert.ok(end.hit, `${what}: nothing covers the last control (${end.label})`);
  for (const [i, v] of start.camera.entries()) assert.ok(Math.abs(v - end.camera[i]) < 1e-9, `${what}: the map did not pan or zoom under the card`);
  if (t.phone) await t.page.touchscreen.tap(end.x, end.y);
  else await t.page.mouse.click(end.x, end.y);
  await t.page.waitForFunction(() => window.__kitLastClicked === true, null, { timeout: 5000 });
  await t.page.evaluate(() => { window.__kitLastClicked = false; });
}
for (const [label, size] of [["1280 x 720", SHORT_LAPTOP], ["375 px", PHONE]]) {
  test(`a card's last control is reached by ${size === PHONE ? "a finger" : "the wheel"} at ${label}: the reviewer's place card and a candidate's card, editor open`, { skip }, async () => {
    const t = await open(size);
    await signInAs(t.page, "kit-reviewer");
    const card = await openPlaceByName(t, CATHEDRAL.name);
    await card.locator(".pow-panel").waitFor({ timeout: 30000 });
    await editor(card);
    await reachCardEnd(t, ".place-card-popup", "place card");
    await t.page.keyboard.press("Escape");
    await t.page.evaluate((c) => map.jumpTo({ center: [c.lon, c.lat], zoom: 17 }), CANDIDATE);
    await t.page.waitForFunction(() => map.getLayer("pow-candidates-shape") && map.queryRenderedFeatures({ layers: ["pow-candidates-shape"] }).length > 0, null, { timeout: 30000 });
    const pt = await t.page.evaluate((c) => { const p = map.project([c.lon, c.lat]); const r = map.getCanvas().getBoundingClientRect(); return { x: p.x + r.left, y: p.y + r.top }; }, CANDIDATE);
    await tapAt(t, t.page, pt.x, pt.y);
    const cand = t.page.locator(".pow-candidate-popup");
    await cand.locator(".pow-panel").waitFor({ timeout: 30000 });
    await editor(cand);
    await reachCardEnd(t, ".pow-candidate-popup", "candidate card");
    await t.page.screenshot({ path: join(ROOT, `tools/portal-kit/out/a-card-end-${t.phone ? "phone" : "laptop-720"}.png`) });
    assert.deepEqual(quietErrors(t.errors), []);
    await t.ctx.close();
  });
}

test("nominate missing PoW by keyboard alone: the arrow keys move the pin, Enter places it, the nomination saves as a candidate", { skip }, async () => {
  const t = await open(LAPTOP);
  await signInAs(t.page, "kit-ra", "#map=16/-41.2900/174.7700");
  await t.page.click("#contribute-toggle");
  // the contribute panel fills its routes just after it opens; a focus taken
  // before that is lost with the replaced content (seen once in three runs)
  await t.page.waitForTimeout(600);
  await t.page.locator("#pow-nominate").focus();
  await t.page.keyboard.press("Enter");
  await t.page.locator(".pow-pin-bar").waitFor({ timeout: 10000 }).catch((e) => { throw new Error(`no pin bar; page errors: ${JSON.stringify(t.errors)}; active: ${e.message.slice(0, 80)}`); });
  assert.equal(await t.page.evaluate(() => document.activeElement?.dataset.act), "pin-here");
  const start = await t.page.evaluate(() => map.getCenter());
  for (let i = 0; i < 4; i += 1) await t.page.keyboard.press("ArrowRight");
  await t.page.keyboard.press("Enter");
  const card = t.page.locator(".pow-nomination-popup");
  await card.locator('input[name="name"]').waitFor();
  await card.locator('input[name="name"]').focus();
  const chapel = `Fixture Keyboard Chapel ${Date.now() % 100000}`;
  await t.page.keyboard.type(chapel);
  await card.locator('textarea[name="reason:name"]').focus();
  await t.page.keyboard.type("Name on the gate");
  await card.locator('select[name="tradition"]').focus();
  await t.page.keyboard.press("ArrowDown"); // christian
  await card.locator('textarea[name="reason:tradition"]').focus();
  await t.page.keyboard.type("Cross on the roof");
  await card.locator('input[name="basis"]').focus();
  await t.page.keyboard.type("visited on 6 December 2026");
  await card.locator('button[type="submit"]').focus();
  await t.page.keyboard.press("Enter");
  const saved = card.locator(".pow-saved[data-serial]");
  await saved.waitFor();
  assert.match(await saved.innerText(), /^Saved: 1 change \(change \d+\) with 2 values\.$/);
  await t.page.waitForFunction((name) => (map.getSource("pow-candidates").serialize().data.features || []).some((f) => f.properties.label === name), chapel, { timeout: 10000 }).catch(() => {});
  const placed = await t.page.evaluate((name) => (map.getSource("pow-candidates").serialize().data.features || []).find((f) => f.properties.label === name)?.geometry.coordinates, chapel);
  assert.ok(placed, "the nomination is drawn as a candidate");
  assert.ok(placed[0] > start.lng, "the pin moved east with the arrow key");
  assert.deepEqual(quietErrors(t.errors), []);
  await t.ctx.close();
});

test("a refused or expired session says so and gives a way back to sign-in", { skip }, async () => {
  const t = await open(LAPTOP);
  await t.ctx.addInitScript(() => { try { localStorage.setItem("powConvexAuth:v1", JSON.stringify({ token: "expired.token.value", saved_at: 1 })); } catch {} });
  await t.page.goto(`${SITE}/apps/global/${CATHEDRAL.hash}`);
  const note = t.page.locator(".pow-session-note");
  await note.waitFor({ timeout: 30000 });
  assert.match(await note.innerText(), /sign-in was refused or has expired/);
  const href = await note.locator('a[data-act="sign-in-again"]').getAttribute("href");
  assert.match(href, /sign-in\.html\?return=/);
  await t.ctx.close();
});

// ---- the queue and the lead's release panel ----------------------------------
async function proposeClean(t, text) {
  const card = await openPlaceByName(t, CATHEDRAL.name);
  await card.locator(".pow-panel").waitFor({ timeout: 30000 });
  await editor(card);
  await card.locator('select[name="denomination"], input[name="denomination"]').fill(nextDenomination());
  await card.locator('[name="reason:denomination"]').fill(`Diocese list ${text}`);
  await card.locator('input[name="basis"]').fill("https://example.org/diocese");
  await card.locator('button[type="submit"]').click();
  return savedSerial(card);
}

for (const [label, size] of [["laptop", LAPTOP], ["375 px", PHONE]]) {
  test(`queue (${label}): one queue by lane, a key for each decision, the next item at once`, { skip }, async () => {
    const ra = await open(size);
    await signInAs(ra.page, "kit-ra");
    await proposeClean(ra, `q-${label}-${Date.now()}`);
    await ra.ctx.close();
    const t = await open(size);
    await signInAs(t.page, "kit-reviewer");
    await t.page.click(t.phone ? "#contribute-go" : "#contribute-toggle");
    await t.page.click("#pow-queue-open");
    const pane = t.page.locator(".pow-queue");
    await pane.waitFor();
    await pane.locator(".pow-lanes button").first().waitFor({ timeout: 15000 });
    const lanes = await pane.locator(".pow-lanes button").allInnerTexts();
    assert.deepEqual(lanes.map((s) => s.replace(/ \(\d+\)$/, "")), ["Lane 1 · routine", "Lane 2 · attention", "Lane 3 · restricted", "Filter: cannot be accepted yet"]);
    assert.match(await pane.locator(".pow-keys").first().innerText(), /A accepts, D declines, N next, P previous/);
    await pane.locator('.pow-lanes button[data-lane="1"]').click();
    const first = await pane.locator(".pow-queue-item .pow-change").getAttribute("data-serial");
    assert.ok(first, "a lane-1 item is shown");
    await pane.locator(".pow-queue-item .pow-change").focus();
    const started = Date.now();
    await t.page.keyboard.press("a");
    await pane.locator(".pow-saved", { hasText: `Accepted: 1 change (change ${first}).` }).waitFor();
    const ms = await t.page.evaluate(() => { const t0 = performance.now(); return new Promise((r) => requestAnimationFrame(() => r(performance.now() - t0))); });
    const next = await pane.locator(".pow-queue-item .pow-change").getAttribute("data-serial").catch(() => null);
    assert.notEqual(next, first, "the next item replaced the decided one");
    console.log(`queue (${label}): key to confirmed decision and next item ${Date.now() - started} ms; next item drawn in the same frame (${ms.toFixed(1)} ms to the next frame)`);
    if (t.phone) assert.ok((await pane.boundingBox()).width <= 375);
    await t.page.screenshot({ path: join(ROOT, `tools/portal-kit/out/a-queue-${t.phone ? "phone" : "laptop"}.png`) });
    // esc closes the queue and focus returns to where it was opened from
    await t.page.keyboard.press("Escape");
    await pane.waitFor({ state: "detached" });
    assert.deepEqual(quietErrors(t.errors), []);
    await t.ctx.close();
  });
}

test("lead: lane 1 is released in one action after a sample is marked; the button says why it waits; the count is the backend's", { skip }, async () => {
  const ra = await open(LAPTOP);
  await signInAs(ra.page, "kit-ra");
  const serial = await proposeClean(ra, `lead-${Date.now()}`);
  await ra.ctx.close();
  const rv = await open(LAPTOP);
  await signInAs(rv.page, "kit-reviewer");
  const card = await openPlaceByName(rv, CATHEDRAL.name);
  await card.locator(`.pow-change[data-serial="${serial}"] [data-act="accept"]`).click({ timeout: 30000 });
  await card.locator(`.pow-change[data-serial="${serial}"][data-state="accepted"]`).waitFor();
  await rv.ctx.close();
  const t = await open(LAPTOP);
  await signInAs(t.page, "kit-lead");
  await t.page.click("#contribute-toggle");
  await t.page.click("#pow-queue-open");
  const pane = t.page.locator(".pow-queue");
  await pane.locator('.pow-release [data-act="prepare"]').click({ timeout: 30000 });
  const go = pane.locator('[data-act="release-batch"]');
  await go.waitFor();
  assert.equal(await go.isDisabled(), true);
  const why = pane.locator('[data-why="batch"]');
  assert.match(await why.innerText(), /Release waits for a mark on every sampled change: 0 of \d+ marked\./);
  const radios = pane.locator('.pow-sample input[value="right"]');
  for (let i = 0; i < await radios.count(); i += 1) await radios.nth(i).check();
  assert.equal(await go.isDisabled(), false);
  await go.click();
  const status = pane.locator('.pow-saved[data-released]');
  await status.waitFor({ timeout: 15000 }).catch(async () => { throw new Error(`no release: ${await why.innerText()}`); });
  const released = Number(await status.getAttribute("data-released"));
  assert.ok(released >= 1);
  assert.match(await status.innerText(), new RegExp(`^Released ${released} changes?(; \\d+ marked wrong returned to the queue)?(\\. \\d+ of them not yet reviewed)?\\. Frozen as export bundle `));
  await t.page.screenshot({ path: join(ROOT, "tools/portal-kit/out/a-release-laptop.png") });
  assert.deepEqual(quietErrors(t.errors), []);
  await t.ctx.close();
});

// ---- an automated wcag 2.1 aa report on the changed surfaces ---------------
async function axeOn(page, selectors) {
  await page.addScriptTag({ path: AXE });
  return page.evaluate(async (include) => {
    const present = include.filter((s) => document.querySelector(s));
    if (!present.length) return { scanned: [], violations: [] };
    const res = await window.axe.run({ include: present.map((s) => [s]) }, { runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"] } });
    return { scanned: present, violations: res.violations.map((v) => ({ id: v.id, impact: v.impact, help: v.help, nodes: v.nodes.map((n) => n.target.join(" ")).slice(0, 5) })) };
  }, selectors);
}
// the report's script is injected into the page, which the page's own
// content-security policy refuses: only these contexts set it aside
const AXE_CONTEXT = { bypassCSP: true };
test("axe (wcag 2.1 aa): the contributor's card, the candidate card, the queue and the release panel at both sizes", { skip: skip || (AXE ? false : "axe-core is not installed in tools/portal-kit") }, async () => {
  const report = [];
  for (const [label, size] of [["laptop", LAPTOP], ["375 px", PHONE]]) {
    const t = await open(size, AXE_CONTEXT);
    await signInAs(t.page, "kit-ra");
    const card = await openPlaceByName(t, CATHEDRAL.name);
    await card.locator(".pow-panel select[name=tradition]").waitFor({ timeout: 30000 });
    await card.locator('select[name="tradition"]').selectOption("other");
    report.push({ surface: `contributor card, ${label}`, ...(await axeOn(t.page, [".pow-panel"])) });
    await t.ctx.close();
    const l = await open(size, AXE_CONTEXT);
    await signInAs(l.page, "kit-lead", `#map=17/${CANDIDATE.lat}/${CANDIDATE.lon}`);
    await l.page.waitForFunction(() => typeof map !== "undefined" && map.getLayer("pow-candidates-shape") && map.queryRenderedFeatures({ layers: ["pow-candidates-shape"] }).length > 0, null, { timeout: 30000 });
    const pt = await l.page.evaluate((c) => { const p = map.project([c.lon, c.lat]); const r = map.getCanvas().getBoundingClientRect(); return { x: p.x + r.left, y: p.y + r.top }; }, CANDIDATE);
    await tapAt(l, l.page, pt.x, pt.y);
    await l.page.locator(".pow-candidate-popup .pow-panel").waitFor();
    report.push({ surface: `candidate card (lead), ${label}`, ...(await axeOn(l.page, [".pow-candidate-popup .card-scroll"])) });
    await l.page.keyboard.press("Escape");
    await l.page.click(l.phone ? "#contribute-go" : "#contribute-toggle");
    await l.page.click("#pow-queue-open");
    await l.page.locator(".pow-queue .pow-lanes button").first().waitFor({ timeout: 15000 });
    report.push({ surface: `queue and release panel, ${label}`, ...(await axeOn(l.page, [".pow-queue"])) });
    await l.ctx.close();
  }
  mkdirSync(join(ROOT, "tools/portal-kit/out"), { recursive: true });
  writeFileSync(join(ROOT, "tools/portal-kit/out/a-axe.json"), JSON.stringify(report, null, 2));
  for (const r of report) console.log(`axe: ${r.surface}: ${r.violations.length} violations${r.violations.length ? " " + JSON.stringify(r.violations) : ""}`);
  assert.deepEqual(report.flatMap((r) => r.violations.map((v) => `${r.surface}: ${v.id}`)), []);
});

// ---- speed: panel ready, save acknowledged and confirmed (n = 20) ----------
const pct = (xs, p) => { const s = [...xs].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.ceil((p / 100) * s.length) - 1)]; };
test("speed: panel ready warm, save acknowledged and confirmed, at median and 90th centile (n = 20)", { skip, timeout: 180000 }, async () => {
  const t = await open(LAPTOP);
  await signInAs(t.page, "kit-ra");
  await openPlaceByName(t, CATHEDRAL.name);
  const ready = [];
  const ack = [];
  const confirmed = [];
  for (let i = 0; i < 20; i += 1) {
    // close the card by its own close button, so the next click opens a fresh one
    const closer = t.page.locator(".place-card-popup .maplibregl-popup-close-button");
    if (await closer.count()) await closer.first().click();
    await t.page.locator(".place-card-popup").waitFor({ state: "detached", timeout: 5000 });
    const pt = await t.page.evaluate((n) => { const f = map.queryRenderedFeatures({ layers: ["pow-places-points"] }).find((x) => x.properties.name === n); const p = map.project(f.geometry.coordinates); const r = map.getCanvas().getBoundingClientRect(); return { x: p.x + r.left, y: p.y + r.top }; }, CATHEDRAL.name);
    await t.page.evaluate(() => { window.__t0 = performance.now(); window.__ready = new Promise((res, rej) => { setTimeout(() => rej(new Error("the panel did not appear within 5 s")), 5000); const o = new MutationObserver(() => { if (document.querySelector(".place-card-popup .pow-panel select[name=tradition]")) { o.disconnect(); res(performance.now() - window.__t0); } }); o.observe(document.body, { childList: true, subtree: true }); }); });
    await t.page.mouse.click(pt.x, pt.y);
    ready.push(await t.page.evaluate(() => window.__ready));
    const card = t.page.locator(".place-card-popup");
    await card.locator('select[name="tradition"]').selectOption("other");
    await card.locator('[name="reason:tradition"]').fill(`timing ${i} ${Date.now()} https://example.org/t`);
    const times = await t.page.evaluate(() => new Promise((res, rej) => {
      setTimeout(() => rej(new Error("the save was not confirmed within 5 s")), 5000);
      const form = document.querySelector(".place-card-popup .pow-form");
      const slot = document.querySelector(".place-card-popup .pow-panel");
      const t0 = performance.now();
      let a = null;
      const o = new MutationObserver(() => {
        const s = slot.querySelector(".pow-saved");
        if (a === null && s) a = performance.now() - t0;
        if (s && s.dataset.serial) { o.disconnect(); res({ ack: a, confirmed: performance.now() - t0 }); }
      });
      o.observe(slot, { childList: true, subtree: true, attributes: true });
      form.requestSubmit();
    }));
    ack.push(times.ack);
    confirmed.push(times.confirmed);
  }
  const row = (name, xs) => `${name}: median ${pct(xs, 50).toFixed(1)} ms, 90th centile ${pct(xs, 90).toFixed(1)} ms (n = ${xs.length})`;
  const lines = [row("panel ready, warm (click to editable panel)", ready), row("save acknowledged", ack), row("save confirmed", confirmed)];
  for (const l of lines) console.log(`speed: ${l}`);
  mkdirSync(join(ROOT, "tools/portal-kit/out"), { recursive: true });
  writeFileSync(join(ROOT, "tools/portal-kit/out/a-speed.txt"), lines.join("\n") + "\n");
  assert.ok(pct(ready, 90) <= 150, "panel ready warm within 150 ms");
  assert.ok(pct(ack, 90) <= 100, "save acknowledged within 100 ms");
  assert.ok(pct(confirmed, 90) <= 1000, "save confirmed within 1 s");
  await t.ctx.close();
});

test("speed: panel ready on first use, from the first click on a place in a fresh signed-in page (n = 10)", { skip, timeout: 240000 }, async () => {
  const first = [];
  for (let i = 0; i < 10; i += 1) {
    const t = await open(LAPTOP);
    await t.ctx.addInitScript(() => { try { localStorage.setItem("pow-onboard-dismissed", "1"); } catch {} });
    await signInAs(t.page, "kit-ra");
    const pt = await t.page.evaluate((n) => { const f = map.queryRenderedFeatures({ layers: ["pow-places-points"] }).find((x) => x.properties.name === n); if (!f) return null; const p = map.project(f.geometry.coordinates); const r = map.getCanvas().getBoundingClientRect(); return { x: p.x + r.left, y: p.y + r.top }; }, CATHEDRAL.name);
    if (!pt) { await t.ctx.close(); continue; }
    await t.page.evaluate(() => { window.__t0 = performance.now(); window.__ready = new Promise((res, rej) => { setTimeout(() => rej(new Error("no panel within 5 s")), 5000); const o = new MutationObserver(() => { if (document.querySelector(".place-card-popup .pow-panel select[name=tradition]")) { o.disconnect(); res(performance.now() - window.__t0); } }); o.observe(document.body, { childList: true, subtree: true }); }); });
    await t.page.mouse.click(pt.x, pt.y);
    first.push(await t.page.evaluate(() => window.__ready));
    await t.ctx.close();
  }
  const line = `panel ready, first use (first click in a fresh signed-in page to editable panel): median ${pct(first, 50).toFixed(1)} ms, 90th centile ${pct(first, 90).toFixed(1)} ms (n = ${first.length})`;
  console.log(`speed: ${line}`);
  writeFileSync(join(ROOT, "tools/portal-kit/out/a-speed.txt"), line + "\n", { flag: "a" });
  assert.ok(first.length >= 8);
  assert.ok(pct(first, 90) <= 600, "panel ready within 600 ms on first use");
});
