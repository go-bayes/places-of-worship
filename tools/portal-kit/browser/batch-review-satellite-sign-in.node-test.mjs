// the backdrop at sign-in: anyone signed in (a contributor correcting a
// record on the public map, a reviewer, the lead) opens at street zoom on Satellite
// where the site offers it, unless a backdrop chosen while signed in is kept
// on this device (s1). the choice is made before the map's first style, so
// the places are never dropped: a place clicked as soon as it draws after
// signing in opens its card, and again once the panel has arrived, with no
// second style (s2). a backdrop chosen in the menu holds across a reload and
// later sign-ins, and signing out returns the site's default (s3). signed-out
// visitors see no change, even on a device holding a choice (s4). every
// request for the basemap host is answered by the kit's stand-in (s5).
// global map and a country page, against the kit's own backend; synthetic
// data only
import assert from "node:assert/strict";
import test, { after, before } from "node:test";
import { ENGINES, HOSTED, LAPTOP, SITE, engineInstalled, isCancelledLoad, launch } from "../lib/browser.mjs";
import { STAND_IN_HEADER, isMaptilerUrl, maptilerStats, servedByStub, standInAnswered } from "../lib/maptiler-stub.mjs";

const skip = process.env.POW_KIT_NO_BACKEND === "1" || !process.env.POW_KIT_CLOUD ? "needs the kit's local backend" : false;
const absent = (engine) => (engineInstalled(engine) ? false : engine + " is not installed on this machine");
const CATHEDRAL = "Wellington Cathedral of Saint Paul";
const MAP_AT = "/apps/global/#map=16/-41.2780/174.7790";
const COUNTRY_AT = "/apps/regions/nz/#map=16/-41.2780/174.7790";
const CHOICE_KEY = "powBackdropChoice:v1";
const SEEN_KEY = "powBackdropSeen:v1";
const liveAttempts = [];
const basemapHits = [];
const basemapPending = [];
const browsers = {};
before(async () => { for (const e of ENGINES) if (!absent(e)) browsers[e] = await launch(e); });
after(async () => {
  await Promise.all(basemapPending);
  for (const b of Object.values(browsers)) await b.close();
  assert.deepEqual(liveAttempts, [], "no request or socket may reach a hosted backend");
  // s5: a page's request the site's service worker answered went through the
  // stand-in on the worker's side (chromium's route, or the proxy of another engine)
  assert.deepEqual(basemapHits.filter((h) => !h.stub && !h.fromWorker).map((h) => h.url + (h.how ? " " + h.how : "")), [], "no request reaches the basemap host");
  assert.deepEqual(maptilerStats().refused, [], "no request tried to leave for the basemap host");
});

async function context(engine) {
  const ctx = await browsers[engine].newContext(LAPTOP);
  ctx.on("requestfinished", (r) => {
    if (!isMaptilerUrl(r.url())) return;
    const url = r.url().split("?")[0];
    basemapPending.push(r.response().then((res) => {
      basemapHits.push({ url, stub: servedByStub(r) || Boolean(res && res.headers()[STAND_IN_HEADER]), fromWorker: Boolean(res && res.fromServiceWorker()) });
      // the page closed before its response could be read: the stand-in's own record says whether it answered
    }).catch(() => { basemapHits.push({ url, stub: servedByStub(r) || standInAnswered(url), how: "no response" }); }));
  });
  ctx.on("requestfailed", (r) => { if (isMaptilerUrl(r.url()) && !/ABORTED|cancelled/i.test((r.failure() && r.failure().errorText) || "")) basemapHits.push({ url: r.url().split("?")[0], stub: false, how: "failed " + (r.failure() && r.failure().errorText) }); });
  await ctx.route((url) => HOSTED.test(url.hostname), (route) => { liveAttempts.push(route.request().url()); return route.abort(); });
  await ctx.addInitScript(() => {
    try { localStorage.setItem("pow-onboard-dismissed", "1"); } catch {}
    // from the page's start, every 30 ms: each style the map shows, in order
    // (its name, read without serialising the style), and how often the
    // places layer went missing once it had drawn
    window.__styles = [];
    window.__placesLost = 0;
    let seen = false;
    const tick = () => {
      const m = window.map;
      if (m && m.style && typeof m.getLayer === "function") {
        let name = null;
        try { name = (m.style.stylesheet && m.style.stylesheet.name) || null; } catch {}
        if (name && window.__styles[window.__styles.length - 1] !== name) window.__styles.push(name);
        const has = Boolean(m.getLayer("pow-places-points"));
        if (has) seen = true;
        else if (seen) window.__placesLost += 1;
      }
    };
    setInterval(tick, 30);
  });
  await ctx.route((url) => /(^|\.)google\.com$/.test(url.hostname), (route) => route.fulfill({ status: 200, contentType: "text/html", body: "<!doctype html><title>stand-in</title>" }));
  const page = await ctx.newPage();
  const errors = [];
  // these tests leave a page while it is still loading (signing in, a reload)
  page.on("pageerror", (e) => { if (!(engine === "webkit" && isCancelledLoad(e))) errors.push(String(e)); });
  return { ctx, page, errors };
}
// the sign-in page's kit account, back to the page asked for; waits only for
// the page to load, so a test can act while the map is still drawing
async function signInTo(page, subject, at = MAP_AT) {
  await page.goto(SITE + "/apps/global/sign-in.html?return=" + encodeURIComponent(SITE + at));
  await page.click('button[data-subject="' + subject + '"]');
  await page.waitForURL((url) => url.pathname.startsWith(at.split("#")[0]));
}
const settled = (page) => page.waitForFunction(() => window.__DATAMAP_FIRST_IDLE__ === true && document.body.classList.contains("pow-signed-in"), null, { timeout: 45000 });
const settledOut = (page) => page.waitForFunction(() => window.__DATAMAP_FIRST_IDLE__ === true && !document.body.classList.contains("pow-signed-in"), null, { timeout: 45000 });
const menu = (page) => page.evaluate(() => {
  const s = document.getElementById("basemapSelect");
  return { value: s.value === "auto" ? s.selectedOptions[0].dataset.style : s.value, outlined: s.classList.contains("pow-backdrop-auto"), outline: getComputedStyle(s).outlineStyle, options: [...s.options].map((o) => o.value), styles: window.__styles.slice(), lost: window.__placesLost };
});
async function signOut(page) {
  await page.click("#contribute-toggle");
  await page.locator("#pow-sign-out").click();
  await settledOut(page);
  await page.waitForTimeout(300);
}
// the cathedral's dot on screen, once it has drawn
async function dotAt(page, name = CATHEDRAL) {
  await page.waitForFunction((n) => typeof map !== "undefined" && map.getLayer("pow-places-points") && map.queryRenderedFeatures({ layers: ["pow-places-points"] }).some((f) => f.properties.name === n), name, { timeout: 45000 });
  return page.evaluate((n) => {
    const f = map.queryRenderedFeatures({ layers: ["pow-places-points"] }).find((x) => x.properties.name === n);
    const p = map.project(f.geometry.coordinates);
    const r = map.getCanvas().getBoundingClientRect();
    return { x: p.x + r.left, y: p.y + r.top };
  }, name);
}
async function clickPlace(page, name = CATHEDRAL) {
  const pt = await dotAt(page, name);
  await page.mouse.click(pt.x, pt.y);
  await page.locator(".place-card-popup .popup-title", { hasText: name }).waitFor({ timeout: 10000 });
}
const onSatellite = (styles) => styles.length === 1 && /\(satellite\)/.test(styles[0]);

for (const engine of ENGINES) {
  test("s1 and s4 (" + engine + "): street links use Satellite when signed in, on both global and country pages, and the card's editor opens", { skip: skip || absent(engine), timeout: 180000 }, async () => {
    const t = await context(engine);
    try {
      const { page } = t;
      await page.goto(SITE + MAP_AT);
      await page.waitForFunction(() => window.__DATAMAP_FIRST_IDLE__ === true, null, { timeout: 45000 });
      const out = await menu(page);
      assert.ok(out.options.includes("satellite"), "the kit's site offers Satellite (" + out.options.join(", ") + ")");
      assert.notEqual(out.value, "satellite", "signed out: the site's default");
      assert.ok(out.styles.length === 1 && !/\(satellite\)/.test(out.styles[0]), "signed out: one style, not Satellite (" + out.styles.join(", ") + ")");
      assert.equal(out.outlined, false);
      // a contributor, as one correcting a record
      await signInTo(page, "kit-ra");
      await settled(page);
      const ra = await menu(page);
      assert.equal(ra.value, "satellite", "signed in at street zoom");
      assert.ok(onSatellite(ra.styles), "one opening style at street zoom");
      await clickPlace(page);
      const suggest = page.locator('.place-card-popup button[data-act="suggest"]');
      if (await suggest.isVisible().catch(() => false)) await suggest.click();
      await page.locator('.place-card-popup select[name="tradition"]').waitFor({ timeout: 10000 });
      // a reviewer, on a country page
      await signOut(page);
      await signInTo(page, "kit-lead", COUNTRY_AT);
      await settled(page);
      const lead = await menu(page);
      assert.equal(lead.value, "satellite", "country street link");
      assert.deepEqual(t.errors, []);
    } finally { await t.ctx.close(); }
  });

  test("s2 (" + engine + "): the places stay clickable after signing in: a place clicked opens its card with its editor and the places never leave the map", { skip: skip || absent(engine), timeout: 180000 }, async () => {
    const t = await context(engine);
    try {
      const { page } = t;
      await signInTo(page, "kit-ra");
      await clickPlace(page);
      await page.keyboard.press("Escape");
      await settled(page);
      await page.waitForTimeout(700);
      await clickPlace(page);
      await page.locator(".place-card-popup .pow-panel").waitFor({ timeout: 10000 });
      const got = await menu(page);
      assert.equal(got.lost, 0, "the places layer never left the map");
      assert.deepEqual(t.errors, []);
    } finally { await t.ctx.close(); }
  });

  test("s3 (" + engine + "): a backdrop chosen in the menu is kept on this device and holds across a reload and a later sign-in; signing out returns the site's default", { skip: skip || absent(engine), timeout: 180000 }, async () => {
    const t = await context(engine);
    try {
      const { page } = t;
      await page.goto(SITE + MAP_AT);
      await page.waitForFunction(() => window.__DATAMAP_FIRST_IDLE__ === true, null, { timeout: 45000 });
      const site = (await menu(page)).value;
      await signInTo(page, "kit-ra");
      await settled(page);
      assert.equal((await menu(page)).value, "satellite");
      await page.selectOption("#basemapSelect", "streets");
      const chosen = await menu(page);
      assert.equal(chosen.value, "streets");
      assert.equal(await page.evaluate((k) => localStorage.getItem(k), CHOICE_KEY), "streets");
      await clickPlace(page);
      await page.reload();
      await settled(page);
      const again = await menu(page);
      assert.equal(again.value, "streets", "the choice holds across a reload");
      assert.ok(again.styles.length === 1 && /\(streets\)/.test(again.styles[0]), "opened on it, with no other style (" + again.styles.join(", ") + ")");
      assert.equal(again.outlined, false);
      // signing out: the site's default
      await signOut(page);
      const out = await menu(page);
      assert.equal(out.value, site, "signed out: the site's default");
      assert.equal(out.outlined, false);
      // a later sign-in: the choice wins
      await signInTo(page, "kit-lead");
      await settled(page);
      assert.equal((await menu(page)).value, "streets", "a later sign-in opens on the choice");
      assert.deepEqual(t.errors, []);
    } finally { await t.ctx.close(); }
  });

  test("s4 (" + engine + "): a signed-out visitor on a device holding a backdrop choice sees the site's default, with no outline", { skip: skip || absent(engine), timeout: 120000 }, async () => {
    const t = await context(engine);
    try {
      const { page } = t;
      await t.ctx.addInitScript(([c, s]) => { try { localStorage.setItem(c, "satellite"); localStorage.setItem(s, "1"); } catch {} }, [CHOICE_KEY, SEEN_KEY]);
      await page.goto(SITE + MAP_AT);
      await page.waitForFunction(() => window.__DATAMAP_FIRST_IDLE__ === true, null, { timeout: 45000 });
      const out = await menu(page);
      assert.notEqual(out.value, "satellite");
      assert.ok(out.styles.length === 1 && !/\(satellite\)/.test(out.styles[0]), out.styles.join(", "));
      assert.equal(out.outlined, false);
      await clickPlace(page);
      assert.deepEqual(t.errors, []);
    } finally { await t.ctx.close(); }
  });
}
