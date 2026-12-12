// the in-map panel's loop in a browser (lane 0b): sign in from the map's own
// control and return to the same place; suggest a change; the nine checks
// show on it; a reviewer accepts on the place's card; the lead releases; the
// place's history shows it. also the candidate layer, the list of cases with
// no location, the draft store's three faults and the signed-out cost.
// chromium at laptop size and at 375 px. every browser blocks the live
// backend at dns level and by route, and records any attempt.
import assert from "node:assert/strict";
import test, { after, before } from "node:test";
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { gzipSync } from "node:zlib";
import { join } from "node:path";
import { chromium } from "playwright";
// every context answers the basemap host from the kit's stand-in
import { servedByStub } from "../lib/maptiler-stub.mjs";
import { KEYS_PATH } from "../lib/backend.mjs";
import { materialiseBundle, powExportVerify } from "../lib/bundle.mjs";
import { loadOrCreateKeys, mintToken } from "../lib/issuer.mjs";
import { assertLocalBackend } from "../lib/local-switch.mjs";

const SITE = process.env.POW_KIT_SITE || "http://localhost:8000";
const ROOT = process.env.POW_KIT_ROOT || process.cwd();
const skip = process.env.POW_KIT_NO_BACKEND === "1" || !process.env.POW_KIT_CLOUD ? "needs the kit's local backend" : false;
const LIVE = /pastel-goshawk-398\.convex\.(cloud|site)/;
const CATHEDRAL = { name: "Wellington Cathedral of Saint Paul", hash: "#map=16/-41.2780/174.7790" };
const CANDIDATE = { lat: 33.7702, lon: -84.3655 };
const LAPTOP = { viewport: { width: 1280, height: 800 } };
const PHONE = { viewport: { width: 375, height: 812 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true };
const liveAttempts = [];
let browser;

// playwright's own build, or else the newest headless shell already cached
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
  browser = await chromium.launch({ executablePath: executablePath(), args: ["--host-resolver-rules=MAP pastel-goshawk-398.convex.cloud ~NOTFOUND, MAP pastel-goshawk-398.convex.site ~NOTFOUND, MAP maptiler.com ~NOTFOUND, MAP *.maptiler.com ~NOTFOUND"] });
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
  const sent = [];
  ctx.on("request", (r) => { requests.push(r.url()); sent.push(r); });
  const page = await ctx.newPage();
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  return { ctx, page, requests, sent, errors, phone: size === PHONE };
}

async function loadMap(page, hash) {
  await page.goto(`${SITE}/apps/global/${hash}`);
  await page.waitForFunction(() => window.__DATAMAP_FIRST_IDLE__ === true, null, { timeout: 45000 });
  const got = page.locator("#onboard-dismiss");
  if (await got.isVisible().catch(() => false)) await got.click();
}

async function tapAt(t, x, y) {
  if (t.phone) await t.page.touchscreen.tap(x, y);
  else await t.page.mouse.click(x, y);
}

async function openPlaceByName(t, name) {
  await t.page.waitForFunction((n) => typeof map !== "undefined" && map.queryRenderedFeatures({ layers: ["pow-places-points"] }).some((f) => f.properties.name === n), name, { timeout: 45000 });
  const pt = await t.page.evaluate((n) => {
    const f = map.queryRenderedFeatures({ layers: ["pow-places-points"] }).find((x) => x.properties.name === n);
    const p = map.project(f.geometry.coordinates);
    const r = map.getCanvas().getBoundingClientRect();
    return { x: p.x + r.left, y: p.y + r.top };
  }, name);
  await tapAt(t, pt.x, pt.y);
  await t.page.locator(".place-card-popup .popup-title", { hasText: name }).waitFor({ timeout: 10000 });
}

async function openContribute(t) {
  await t.page.click(t.phone ? "#contribute-go" : "#contribute-toggle");
  await t.page.locator("#contribute-panel").waitFor({ state: "visible" });
}

// sign in through the map's own control: Contribute, then Sign in
async function signInFromMap(t, subject) {
  await openContribute(t);
  await t.page.click("#contribute-sign-in");
  await t.page.waitForURL(/sign-in\.html/);
  await t.page.click(`button[data-subject="${subject}"]`);
  await t.page.waitForURL(/\/apps\/global\//);
  await t.page.waitForFunction(() => document.body.classList.contains("pow-signed-in"), null, { timeout: 30000 });
}

async function signOut(t) {
  await openContribute(t);
  await Promise.all([t.page.waitForNavigation(), t.page.click("#pow-sign-out")]);
}

// the editor: an ra's card shows it at once; a reviewer's is one press away
async function openEditor(card) {
  const suggest = card.locator('button[data-act="suggest"]');
  if (await suggest.isVisible().catch(() => false)) await suggest.click();
  await card.locator('select[name="tradition"]').waitFor();
}
const draftKeys = (page) => page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith("powPanelDraft:")));
const quietErrors = (errors) => errors.filter((e) => !/Failed to load resource/.test(e));

for (const [label, size] of [["laptop", LAPTOP], ["375 px", PHONE]]) {
  test(`signed out (${label}): the card is unchanged, and no panel code, sign-in library or backend call loads`, async () => {
    const t = await open(size);
    await loadMap(t.page, CATHEDRAL.hash);
    await openPlaceByName(t, CATHEDRAL.name);
    const card = t.page.locator(".place-card-popup");
    assert.equal(await card.locator(".popup-revise", { hasText: "Correct this record" }).count(), 1);
    assert.equal(await card.locator(".pow-panel").count(), 0);
    await t.page.keyboard.press("Escape");
    await card.waitFor({ state: "detached", timeout: 5000 });
    await openContribute(t);
    assert.equal(await t.page.locator("#contribute-sign-in", { hasText: "Sign in" }).count(), 1);
    await t.page.waitForTimeout(1500);
    const bad = t.requests.filter((u) => /\/apps\/global\/panel\/|sign-in|convex-config|accounts\.google|\.convex\.|127\.0\.0\.1:3270|127\.0\.0\.1:3271/.test(u));
    assert.deepEqual(bad, []);
    // webkit also reports data: and blob: requests, which have no host and reach no network
    // a request the basemap stand-in answered never left the machine
    const hosts = new Set(t.sent.filter((r) => !servedByStub(r)).map((r) => r.url()).filter((u) => /^(https?|wss?):/.test(u)).map((u) => new URL(u).host));
    const schemes = new Set(t.requests.map((u) => new URL(u).protocol));
    for (const s of schemes) assert.ok(["http:", "https:", "ws:", "wss:", "data:", "blob:"].includes(s), `unexpected scheme ${s}`);
    for (const h of hosts) assert.ok(["localhost:8000", "tiles.placemap.org", "www.google.com"].includes(h) || h.startsWith("localhost:") || h.endsWith(".gstatic.com") || h.endsWith(".googleapis.com") || h.endsWith(".google.com"), `unexpected host ${h}`);
    assert.deepEqual(quietErrors(t.errors), []);
    await t.ctx.close();
  });
}

// the climb's base on the public main branch (regression row 1); a shallow
// checkout must fetch it first (the portal-kit job does)
const BUDGET_BASE = process.env.POW_KIT_BUDGET_BASE || "45b037421e437cadbc0acada47b817c072694f75";

test("signed out: the first load gains at most 2 KB compressed against the climb's base", () => {
  const files = ["apps/global/index.html", "apps/regions/_shared/region-map.min.js", "apps/shared/map-boot-home.js", "apps/shared/map-shell.min.css", "apps/global/styles/maplibre-flat.min.css"];
  let delta = 0;
  for (const f of files) {
    const now = readFileSync(join(ROOT, f));
    const base = execFileSync("git", ["show", `${BUDGET_BASE}:${f}`], { cwd: ROOT, maxBuffer: 64 * 1024 * 1024 });
    delta += gzipSync(now, { level: 9 }).length - gzipSync(base, { level: 9 }).length;
  }
  assert.ok(delta <= 2048, `first load grew by ${delta} compressed bytes`);
  console.log(`signed-out first load: +${delta} bytes gzip -9 against ${BUDGET_BASE.slice(0, 8)}`);
});

test("the loop on a place: sign in, suggest, checks, accept, release, history (laptop)", { skip }, async () => {
  const t = await open(LAPTOP);
  await loadMap(t.page, CATHEDRAL.hash);
  await openPlaceByName(t, CATHEDRAL.name);
  await signInFromMap(t, "kit-ra");
  // returned to the same place, with the panel in its card
  const card = t.page.locator(".place-card-popup");
  await card.locator(".popup-title", { hasText: CATHEDRAL.name }).waitFor({ timeout: 30000 });
  await card.locator(".pow-panel").waitFor();
  await openEditor(card);
  await card.locator('select[name="tradition"]').selectOption("other");
  await card.locator('textarea[name="reason:tradition"]').fill(`The noticeboard names the Anglican diocese (${Date.now()})`);
  await card.locator('input[name="basis"]').fill("visited on 6 December 2026");
  await card.locator('button[type="submit"]').click();
  const saved = card.locator(".pow-saved[data-serial]");
  await saved.waitFor();
  const serial = await saved.getAttribute("data-serial");
  const change = card.locator(`.pow-change[data-serial="${serial}"]`);
  await change.waitFor();
  assert.equal(await change.locator(".pow-check").count(), 9);
  assert.equal(await change.locator(".pow-check-pass").count(), 9);
  assert.equal(await draftKeys(t.page).then((k) => k.length), 0, "a saved draft leaves nothing on the device");
  // the reviewer, on the same browser, sees it on the place's card and accepts it
  await signOut(t);
  await loadMap(t.page, CATHEDRAL.hash);
  await openPlaceByName(t, CATHEDRAL.name);
  await signInFromMap(t, "kit-reviewer");
  await card.locator(".popup-title", { hasText: CATHEDRAL.name }).waitFor({ timeout: 30000 });
  const forReviewer = card.locator(`.pow-change[data-serial="${serial}"]`);
  await forReviewer.waitFor();
  await forReviewer.locator('button[data-act="accept"]').click();
  await card.locator(`.pow-change[data-serial="${serial}"][data-state="accepted"]`).waitFor();
  // the reviewer cannot release
  assert.equal(await card.locator(`.pow-change[data-serial="${serial}"] button[data-act="release"]`).count(), 0);
  // the lead releases
  await signOut(t);
  await loadMap(t.page, CATHEDRAL.hash);
  await openPlaceByName(t, CATHEDRAL.name);
  await signInFromMap(t, "kit-lead");
  await card.locator(".popup-title", { hasText: CATHEDRAL.name }).waitFor({ timeout: 30000 });
  await card.locator(`.pow-change[data-serial="${serial}"] button[data-act="release"]`).click();
  await card.locator(`.pow-change[data-serial="${serial}"][data-state="released"]`).waitFor({ state: "attached" });
  // the release ends in a frozen bundle, which pow export verify passes
  const bundleId = await card.locator(`.pow-saved[data-released="${serial}"]`).getAttribute("data-bundle");
  const cloud = assertLocalBackend(process.env.POW_KIT_CLOUD);
  const res = await fetch(`${cloud}/api/query`, { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${mintToken(loadOrCreateKeys(KEYS_PATH), "kit-lead")}` }, body: JSON.stringify({ path: "placeChanges:releaseBundle", args: { bundleId }, format: "json" }) });
  const bundle = (await res.json()).value;
  const { dir, manifest } = materialiseBundle(bundle);
  assert.deepEqual(manifest.included_place_change_serials, [Number(serial)]);
  const report = powExportVerify(dir);
  assert.equal(report.valid, true, JSON.stringify(report.errors));
  await card.locator('button[data-act="history"]').click();
  await card.locator(`.pow-history li[data-serial="${serial}"]`).waitFor();
  const line = await card.locator(`.pow-history li[data-serial="${serial}"]`).innerText();
  // the history shows labels, never codes (round 3, a1)
  assert.match(line, /Tradition: Other/);
  assert.match(line, /accepted by contributor-/);
  await t.page.screenshot({ path: join(ROOT, "tools/portal-kit/out/panel-loop-laptop.png") });
  assert.deepEqual(quietErrors(t.errors), []);
  await t.ctx.close();
});

test("the loop at 375 px: sign in from the bar's Contribute, suggest, see the checks", { skip }, async () => {
  const t = await open(PHONE);
  await loadMap(t.page, CATHEDRAL.hash);
  await openPlaceByName(t, CATHEDRAL.name);
  await signInFromMap(t, "kit-ra");
  const card = t.page.locator(".place-card-popup");
  await card.locator(".pow-panel").waitFor({ timeout: 30000 });
  await openEditor(card);
  await card.locator('select[name="tradition"]').selectOption("other");
  await card.locator('textarea[name="reason:tradition"]').fill(`Parish website lists services (${Date.now()})`);
  await card.locator('input[name="basis"]').fill("https://example.org/parish");
  await card.locator('button[type="submit"]').click();
  const serial = await card.locator(".pow-saved[data-serial]").getAttribute("data-serial");
  await card.locator(`.pow-change[data-serial="${serial}"] .pow-check`).first().waitFor();
  const box = await card.boundingBox();
  assert.ok(box.width <= 375, "the card fits the phone's width");
  // o3: the map's attribution neither shows through the card nor sits over it
  const attribution = await t.page.evaluate(() => {
    const el = document.querySelector(".maplibregl-ctrl-attrib");
    const content = document.querySelector(".place-card-popup .maplibregl-popup-content");
    if (!el || !content) return { visible: false, opaque: true };
    const style = getComputedStyle(el);
    const bg = getComputedStyle(content).backgroundColor;
    const alpha = /rgba?\(([^)]+)\)/.exec(bg)?.[1].split(",").map((s) => s.trim())[3];
    return { visible: style.visibility !== "hidden" && style.display !== "none" && el.getBoundingClientRect().height > 0, opaque: alpha === undefined || Number(alpha) === 1 };
  });
  assert.deepEqual(attribution, { visible: false, opaque: true });
  await t.page.screenshot({ path: join(ROOT, "tools/portal-kit/out/panel-loop-phone.png") });
  assert.deepEqual(quietErrors(t.errors), []);
  await t.ctx.close();
});

async function raWithDraft(text) {
  const t = await open(LAPTOP);
  await loadMap(t.page, CATHEDRAL.hash);
  await openPlaceByName(t, CATHEDRAL.name);
  await signInFromMap(t, "kit-ra");
  const card = t.page.locator(".place-card-popup");
  await card.locator(".pow-panel").waitFor({ timeout: 30000 });
  await openEditor(card);
  await card.locator('select[name="tradition"]').selectOption("other");
  await card.locator('textarea[name="reason:tradition"]').fill(text);
  return { t, card };
}
const signedInIdle = (page) => page.waitForFunction(() => window.__DATAMAP_FIRST_IDLE__ === true && document.body.classList.contains("pow-signed-in"), null, { timeout: 45000 });
const draftText = (page) => page.evaluate(() => Object.entries(localStorage).filter(([k]) => k.startsWith("powPanelDraft:")).map(([, v]) => JSON.parse(v).reasons.tradition));

test("drafts (#261, #262): the last keystroke survives an immediate reload and the device copy is kept", { skip }, async () => {
  const { t, card } = await raWithDraft("draft reason");
  await card.locator('textarea[name="reason:tradition"]').press("X");
  await t.page.reload();
  await signedInIdle(t.page);
  assert.deepEqual(await draftText(t.page), ["draft reasonX"]);
  await t.ctx.close();
});

// o2: after a reload, a card opened by a direct click shows the restored draft
test("drafts (#262): a restored draft reopens in the place's card after a reload", { skip }, async () => {
  const { t, card } = await raWithDraft("draft reason");
  await t.page.reload();
  await signedInIdle(t.page);
  await openPlaceByName(t, CATHEDRAL.name);
  await card.locator('textarea[name="reason:tradition"]').waitFor({ timeout: 10000 });
  assert.equal(await card.locator('textarea[name="reason:tradition"]').inputValue(), "draft reason");
  await t.ctx.close();
});

// o1: c1 and c2 are told beside their fields before saving; a change with a
// failed check is never labelled lane 1. entry stays at openstreetmap's bar
test("o1: an ra is told before saving that a change without a reason or a source cannot be accepted", { skip }, async () => {
  const t = await open(LAPTOP);
  await loadMap(t.page, CATHEDRAL.hash);
  await openPlaceByName(t, CATHEDRAL.name);
  await signInFromMap(t, "kit-ra");
  const card = t.page.locator(".place-card-popup");
  await card.locator(".pow-panel").waitFor({ timeout: 30000 });
  await openEditor(card);
  await card.locator('select[name="tradition"]').selectOption("unknown");
  const reasonHint = card.locator('.pow-hint[data-for="reason:tradition"]');
  const basisHint = card.locator('.pow-hint[data-for="basis"]');
  assert.match(await reasonHint.innerText(), /cannot be accepted until a reason is given/);
  assert.match(await basisHint.innerText(), /cannot be accepted until a source is given/);
  assert.equal(await card.locator('textarea[name="reason:tradition"]').getAttribute("aria-describedby"), await reasonHint.getAttribute("id"));
  await card.locator('textarea[name="reason:tradition"]').fill("Worship use not clear from the street");
  assert.equal(await reasonHint.isVisible(), false);
  assert.equal(await basisHint.isVisible(), true);
  // saving is still open, with no date and worship use unknown
  await card.locator('button[type="submit"]').click();
  const serial = await card.locator(".pow-saved[data-serial]").getAttribute("data-serial");
  const change = card.locator(`.pow-change[data-serial="${serial}"]`);
  await change.waitFor();
  assert.equal(await change.locator(".pow-check-fail").count(), 1);
  const lane = await change.locator(".pow-lane").innerText();
  assert.doesNotMatch(lane, /lane 1/);
  assert.match(lane, /cannot be accepted: C1 Source/);
  assert.deepEqual(quietErrors(t.errors), []);
  await t.ctx.close();
});

test("drafts (#257): a second account on the same browser sees no draft of the first; sign-out and discard clear drafts", { skip }, async () => {
  const { t, card } = await raWithDraft("ra draft");
  await t.page.waitForTimeout(300);
  assert.equal((await draftKeys(t.page)).length, 1);
  await t.page.goto(`${SITE}/apps/global/sign-in.html?return=${encodeURIComponent(`${SITE}/apps/global/${CATHEDRAL.hash}`)}`);
  await t.page.click('button[data-subject="kit-reviewer"]');
  await t.page.waitForURL(/\/apps\/global\//);
  await signedInIdle(t.page);
  assert.deepEqual(await draftKeys(t.page), []);
  await t.ctx.close();
  const second = await raWithDraft("to be signed out");
  await second.t.page.waitForTimeout(300);
  assert.equal((await draftKeys(second.t.page)).length, 1);
  await signOut(second.t);
  assert.deepEqual(await draftKeys(second.t.page), []);
  await second.t.ctx.close();
  const third = await raWithDraft("to be discarded");
  await third.t.page.waitForTimeout(300);
  await third.card.locator('button[data-act="discard"]').click();
  assert.deepEqual(await draftKeys(third.t.page), []);
  assert.deepEqual(quietErrors(third.t.errors), []);
  await third.t.ctx.close();
});

test("the candidate layer and the list of cases with no location", { skip }, async () => {
  const t = await open(LAPTOP);
  await t.page.goto(`${SITE}/apps/global/sign-in.html?return=${encodeURIComponent(`${SITE}/apps/global/#map=17/${CANDIDATE.lat}/${CANDIDATE.lon}`)}`);
  await t.page.click('button[data-subject="kit-ra"]');
  await t.page.waitForURL(/\/apps\/global\//);
  await t.page.waitForFunction(() => window.__DATAMAP_FIRST_IDLE__ === true && document.body.classList.contains("pow-signed-in"), null, { timeout: 45000 });
  const got = t.page.locator("#onboard-dismiss");
  if (await got.isVisible().catch(() => false)) await got.click();
  await t.page.waitForFunction(() => typeof map !== "undefined" && map.getLayer("pow-candidates-shape") && map.queryRenderedFeatures({ layers: ["pow-candidates-shape"] }).length > 0, null, { timeout: 30000 });
  const shape = await t.page.evaluate(() => map.getLayoutProperty("pow-candidates-shape", "icon-image"));
  assert.match(JSON.stringify(shape), /trad-shape/);
  const pt = await t.page.evaluate((c) => { const p = map.project([c.lon, c.lat]); const r = map.getCanvas().getBoundingClientRect(); return { x: p.x + r.left, y: p.y + r.top }; }, CANDIDATE);
  await t.page.mouse.click(pt.x, pt.y);
  const card = t.page.locator(".pow-candidate-popup");
  await card.locator(".pow-candidate-line", { hasText: "Candidate" }).waitFor();
  await card.locator(".pow-panel").waitFor();
  await t.page.keyboard.press("Escape");
  await openContribute(t);
  await t.page.locator("#pow-no-location button", { hasText: "Fixture Lost Chapel" }).click();
  await t.page.locator(".pow-candidate-popup .pow-candidate-line", { hasText: "no location yet" }).waitFor();
  await t.page.screenshot({ path: join(ROOT, "tools/portal-kit/out/panel-candidates-laptop.png") });
  assert.deepEqual(quietErrors(t.errors), []);
  await t.ctx.close();
});
