// round 2's repair of the portal climb: the identical-value refusal beside
// the field (p4), the phone card whose signed-in states replace sections
// rather than lengthen it (p5), the provenance badges and review-state mark
// (p6) and the lead's count of what the lane-1 batch would take (p1).
// chromium; the live backend is blocked by dns, route and socket route.
import assert from "node:assert/strict";
import test, { after, before } from "node:test";
import { existsSync, readdirSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright";
// every context answers the basemap host from the kit's stand-in
import "../lib/maptiler-stub.mjs";
import { KEYS_PATH } from "../lib/backend.mjs";
import { loadOrCreateKeys, mintToken } from "../lib/issuer.mjs";
import { assertLocalBackend } from "../lib/local-switch.mjs";
// a denomination from the project's list (c6 checks it), a different one at each
// call so a value never repeats the place's current one
const DENOMINATIONS = ["Methodist", "Presbyterian", "Baptist", "Lutheran", "Salvation Army", "Brethren", "Congregational", "Reformed", "Evangelical", "Quaker"];
let denominationTurn = Math.floor(Math.random() * DENOMINATIONS.length);
const nextDenomination = () => DENOMINATIONS[(denominationTurn += 1) % DENOMINATIONS.length];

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
  await card.locator('select[name="denomination"], input[name="denomination"]').fill(nextDenomination());
  await card.locator('[name="reason:denomination"]').fill(`Diocese list ${text}`);
  await card.locator('input[name="basis"]').fill("https://example.org/diocese");
  await card.locator('button[type="submit"]').click();
  return savedSerial(card);
}


async function api(who, kind, path, args) {
  const cloud = assertLocalBackend(process.env.POW_KIT_CLOUD);
  const res = await fetch(`${cloud}/api/${kind}`, { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${mintToken(loadOrCreateKeys(KEYS_PATH), who)}` }, body: JSON.stringify({ path, args, format: "json" }) });
  const out = await res.json();
  if (out.status !== "success") throw new Error(out.errorMessage);
  return out.value;
}
const mutations = (t) => t.requests.filter((r) => r.page === t.page && /\/api\/mutation/.test(r.url));

// p4: a value the same as the current one is refused beside its field, before anything is sent
for (const [label, size] of [["laptop", LAPTOP], ["375 px", PHONE]]) {
  test(`p4 (${label}): choosing the value a place already has says so beside the field and saves nothing`, { skip }, async () => {
    const t = await open(size);
    await signInAs(t.page, "kit-ra");
    const card = await openPlaceByName(t, CATHEDRAL.name);
    await card.locator(".pow-panel").waitFor({ timeout: 30000 });
    await editor(card);
    await card.locator('select[name="tradition"]').selectOption("christian");
    const same = card.locator('[data-same="tradition"]');
    await same.waitFor({ state: "visible" });
    assert.match(await same.innerText(), /Tradition is already "Christian", so this is no change and is not saved\. Choose a different value, or leave it as "No change"\./);
    // beside the field: right under its control, inside the same claim
    const claim = card.locator('.pow-claim[data-facet="tradition"]');
    assert.equal(await claim.locator('[data-same="tradition"]').count(), 1);
    assert.equal(await card.locator('select[name="tradition"]').getAttribute("aria-invalid"), "true");
    await typeReason(card, "tradition", `same value ${Date.now()}`);
    const sent = mutations(t).length;
    await card.locator('button[type="submit"]').click();
    const error = card.locator(".pow-form .pow-error");
    await error.waitFor({ state: "visible" });
    assert.match(await error.innerText(), /Nothing was saved: Tradition is the same as now\./);
    await t.page.waitForTimeout(300);
    assert.equal(mutations(t).length, sent, "nothing was sent");
    // a different value clears the message
    await card.locator('select[name="tradition"]').selectOption("other");
    assert.equal(await same.isVisible(), false);
    assert.deepEqual(quietErrors(t.errors), []);
    await t.ctx.close();
  });
}

// p5: on the phone the signed-in states replace sections of the card rather
// than lengthen it: the decisions and the editor open within the first screen
test("p5 (375 px): the reviewer's Accept and Decline and the ra's editor are in the first viewport of the opened card; Correct this record stays at 44 px", { skip }, async () => {
  const ra = await open(LAPTOP);
  await signInAs(ra.page, "kit-ra");
  const serial = await proposeClean(ra, `p5-${Date.now()}`);
  await ra.ctx.close();
  const r = await open(PHONE);
  await signInAs(r.page, "kit-reviewer");
  const card = await openPlaceByName(r, CATHEDRAL.name);
  await card.locator(`.pow-change[data-serial="${serial}"]`).waitFor({ timeout: 30000 });
  // the public facts fold under one line; the provenance slot stays open
  assert.equal(await card.locator("details.pow-fold").count(), 1);
  assert.equal(await card.locator("details.pow-fold").getAttribute("open"), null);
  const geometry = () => r.page.evaluate(() => {
    const content = document.querySelector(".place-card-popup .maplibregl-popup-content").getBoundingClientRect();
    const scroller = document.querySelector(".place-card-popup .card-scroll");
    const first = document.querySelector(".place-card-popup .pow-changes .pow-change");
    const decide = first && first.querySelector(".pow-decide");
    const box = decide ? decide.getBoundingClientRect() : null;
    const correct = document.querySelector(".place-card-popup a.popup-revise").getBoundingClientRect();
    return { limit: Math.min(window.innerHeight, content.bottom), scrollTop: scroller ? scroller.scrollTop : 0, decideBottom: box ? box.bottom : null, decideText: decide ? decide.innerText : "", correctHeight: correct.height, correctBottom: correct.bottom };
  });
  const g = await geometry();
  assert.equal(g.scrollTop, 0, "the card opened at its top");
  assert.ok(g.decideBottom !== null, "the first open change offers its decisions");
  assert.match(g.decideText, /Decline/);
  assert.ok(g.decideBottom <= g.limit, `the decisions end at ${g.decideBottom} px, below the first screen of the card (${g.limit} px)`);
  assert.ok(g.correctHeight >= 44, `"Correct this record" is ${g.correctHeight} px tall`);
  await r.page.screenshot({ path: join(ROOT, "tools/portal-kit/out/p5-reviewer-phone.png") });
  await r.ctx.close();
  // the ra: the editor's first claims, with Suggest's form, within the first screen
  const t = await open(PHONE);
  await signInAs(t.page, "kit-ra");
  const own = await openPlaceByName(t, CATHEDRAL.name);
  await own.locator(".pow-panel .pow-form").waitFor({ timeout: 30000 });
  const e = await t.page.evaluate(() => {
    const content = document.querySelector(".place-card-popup .maplibregl-popup-content").getBoundingClientRect();
    const select = document.querySelector('.place-card-popup .pow-form select[name="tradition"]').getBoundingClientRect();
    return { limit: Math.min(window.innerHeight, content.bottom), bottom: select.bottom };
  });
  assert.ok(e.bottom <= e.limit, `the editor's tradition ends at ${e.bottom} px, below the first screen of the card (${e.limit} px)`);
  await t.page.screenshot({ path: join(ROOT, "tools/portal-kit/out/p5-ra-phone.png") });
  assert.deepEqual(quietErrors(t.errors), []);
  await t.ctx.close();
});

// p6: one provenance badge per source in the card's provenance slot, the
// review-state mark beside it and apart, the same on place cards, candidate
// cards and queue items
for (const [label, size] of [["laptop", LAPTOP], ["375 px", PHONE]]) {
  test(`p6 (${label}): provenance badges and the review-state mark on the place card, the candidate card and the queue item`, { skip }, async () => {
    const t = await open(size);
    await signInAs(t.page, "kit-lead");
    const card = await openPlaceByName(t, CATHEDRAL.name);
    await card.locator(".pow-panel").waitFor({ timeout: 30000 });
    const slot = card.locator(".place-status");
    const osm = slot.locator('.pow-prov[data-source="osm"]');
    await osm.waitFor();
    assert.match(await osm.innerText(), /OpenStreetMap\s+ODbL/);
    assert.equal(await osm.getAttribute("href"), "https://www.openstreetmap.org/copyright");
    assert.equal(await slot.locator(".pow-prov").count(), await slot.locator(".pow-prov").evaluateAll((els) => new Set(els.map((e) => e.dataset.source)).size), "one badge per source");
    const mark = slot.locator(".pow-review");
    assert.match(await mark.innerText(), /^(Reviewed|Not yet reviewed)$/);
    assert.equal(await slot.locator(".pow-prov .pow-review").count(), 0, "the review mark is apart from the badges");
    // the queue item
    if (t.phone) { await t.page.keyboard.press("Escape"); await t.page.click("#contribute-go"); } else await t.page.click("#contribute-toggle");
    await t.page.click("#pow-queue-open");
    const item = t.page.locator(".pow-queue .pow-queue-item .pow-change");
    // the queue loads, or says why it did not
    await t.page.locator(".pow-queue .pow-queue-item > .pow-change, .pow-queue .pow-queue-item > .pow-error").first().waitFor({ timeout: 20000 });
    assert.equal(await t.page.locator(".pow-queue .pow-queue-item > .pow-error").count(), 0, await t.page.locator(".pow-queue .pow-queue-item").innerText());
    assert.ok(await item.locator(".pow-prov-line .pow-prov").count() >= 1);
    assert.match(await item.locator(".pow-prov-line .pow-review").innerText(), /^(Reviewed|Not yet reviewed)$/);
    // the filter reads as a filter, not a lane
    assert.match(await t.page.locator('.pow-lanes button[data-lane="blocked"]').innerText(), /^Filter: cannot be accepted yet/);
    await t.page.click('.pow-queue [data-act="close-queue"]');
    await t.ctx.close();
    // the candidate card
    const c = await open(size);
    await signInAs(c.page, "kit-reviewer", `#map=17/${CANDIDATE.lat}/${CANDIDATE.lon}`);
    await c.page.waitForFunction(() => typeof map !== "undefined" && map.getLayer("pow-candidates-shape") && map.queryRenderedFeatures({ layers: ["pow-candidates-shape"] }).length > 0, null, { timeout: 30000 });
    const pt = await c.page.evaluate((cc) => { const p = map.project([cc.lon, cc.lat]); const r = map.getCanvas().getBoundingClientRect(); return { x: p.x + r.left, y: p.y + r.top }; }, CANDIDATE);
    await tapAt(c, c.page, pt.x, pt.y);
    const cand = c.page.locator(".pow-candidate-popup");
    await cand.locator(".pow-prov-line .pow-prov").first().waitFor({ timeout: 15000 });
    assert.equal(await cand.locator(".pow-prov-line .pow-review").innerText(), "Not yet reviewed");
    assert.deepEqual(quietErrors(c.errors), []);
    await c.ctx.close();
  });
}

// p1: the lead's panel counts what the lane-1 batch would take, as the backend counts it
test("p1 (laptop): the lead's release panel says how many changes wait for the lane-1 batch, the backend's count, and lists import sources to sign off", { skip }, async () => {
  const t = await open(LAPTOP);
  await signInAs(t.page, "kit-lead");
  await t.page.click("#contribute-toggle");
  await t.page.click("#pow-queue-open");
  const line = t.page.locator(".pow-release [data-batch-waiting]");
  let shown = -1;
  let backend = -2;
  for (let i = 0; i < 4 && shown !== backend; i += 1) {
    if (i) { await t.page.click('.pow-queue [data-act="close-queue"]'); await t.page.click("#contribute-toggle"); await t.page.click("#pow-queue-open"); }
    await line.waitFor({ timeout: 15000 });
    shown = Number(await line.getAttribute("data-batch-waiting"));
    backend = (await api("kit-lead", "query", "placeChanges:queue", { state: "accepted" })).counts.batch.waiting;
  }
  assert.equal(shown, backend);
  assert.match(await line.innerText(), new RegExp(`^Lane 1: ${shown} changes? waiting \\(\\d+ accepted by a reviewer; \\d+ imports? from signed-off sources, released as not yet reviewed\\)\\.$`));
  assert.deepEqual(quietErrors(t.errors), []);
  await t.ctx.close();
});
