// repair of round 3 (q1, a hard gate): on a branch preview host no path sends
// a preview session to the live backend, and the portal pages make no
// request to it. the simulated preview serves the committed pages unchanged,
// so the portals hold their committed live address and any attempt on it is
// seen; every attempt is blocked (dns in chromium, route and websocket route
// in every engine) and counted. from a session signed in through the
// preview's own sign-in route: the card's "Correct this record", the
// contributor portal opened directly, and the reviewer portal; laptop and
// 375 px, in the pass's engine (chromium and webkit with --engines). needs the
// kit's --preview run; skipped otherwise
import assert from "node:assert/strict";
import test, { after, before } from "node:test";
import { LAPTOP, PHONE, launch } from "../lib/browser.mjs";
import { routeLocal } from "../preview/try-it.mjs";

const passphrase = process.env.POW_KIT_PREVIEW_PASSPHRASE;
const origin = (process.env.POW_KIT_PREVIEW_ORIGIN || "").replace(/^http:/, "https:");
const skip = !passphrase || !process.env.POW_KIT_CLOUD ? "needs node tools/portal-kit/run.mjs --preview" : false;
const engine = process.env.POW_KIT_BROWSER || "chromium";
const ROOT = process.env.POW_KIT_ROOT || process.cwd();
const LIVE = /pastel-goshawk-398\.convex\.(cloud|site)/;
const CATHEDRAL = { name: "Wellington Cathedral of Saint Paul", hash: "#map=16/-41.2780/174.7790" };
const PORTALS = ["/apps/regions/nz/verification.html?country=nz", "/apps/regions/nz/review.html"];
let browser = null;

before(async () => { if (!skip) browser = await launch(engine); });
after(async () => { if (browser) await browser.close(); });

async function open(size) {
  const context = await browser.newContext({ ...size, serviceWorkers: "block" });
  const attempts = [];
  // the live backend: counted and refused, never let through
  await context.route((url) => LIVE.test(url.href), (route) => {
    const r = route.request();
    attempts.push({ url: r.url().split("?")[0], auth: Boolean(r.headers().authorization) });
    return route.abort();
  });
  if (typeof context.routeWebSocket === "function") await context.routeWebSocket(LIVE, (ws) => { attempts.push({ url: ws.url().split("?")[0], ws: true }); ws.close(); });
  context.on("request", (r) => { if (LIVE.test(r.url()) && !attempts.some((a) => a.url === r.url().split("?")[0])) attempts.push({ url: r.url().split("?")[0], seen: true }); });
  // the simulated preview host and the preview backend; the pages unchanged
  await routeLocal(context, { origin, kitSite: process.env.POW_KIT_SITE, cloud: process.env.POW_KIT_CLOUD, site: `http://127.0.0.1:${process.env.POW_KIT_SITE_PORT || 3261}`, root: ROOT });
  // the place tiles; the basemap host is answered by the kit's stand-in
  await context.route(/tiles\.placemap\.org/, (route) => route.continue({ headers: { ...route.request().headers(), referer: `${process.env.POW_KIT_SITE || "http://localhost:8000"}/` } }));
  const page = await context.newPage();
  return { context, page, attempts, phone: size === PHONE };
}

async function signIn(t, subject) {
  await t.page.goto(`${origin}/apps/global/sign-in.html?return=${encodeURIComponent(`${origin}/apps/global/${CATHEDRAL.hash}`)}`);
  await t.page.locator("#sign-in-preview").waitFor({ state: "visible", timeout: 20000 });
  await t.page.fill("#sign-in-preview-passphrase", passphrase);
  await t.page.click(`#sign-in-preview button[data-subject="${subject}"]`);
  await t.page.waitForURL(/\/apps\/global\/(#|$)/, { timeout: 20000 });
  await t.page.waitForFunction(() => document.body.classList.contains("pow-signed-in"), null, { timeout: 45000 });
  const stored = await t.page.evaluate(() => ({ preview: Boolean(localStorage.getItem("powConvexAuth:preview:v1")), portal: Boolean(localStorage.getItem("powConvexAuth:v1")) }));
  assert.deepEqual(stored, { preview: true, portal: false }, "the preview session is kept under its own key, never the portals'");
}

for (const [label, size] of [["laptop", LAPTOP], ["375 px", PHONE]]) {
  test(`q1 (${engine}, ${label}): signed in on a preview host, the card's link, the portal and the reviewer portal make no request to the live backend`, { skip, timeout: 240000 }, async () => {
    const t = await open(size);
    await signIn(t, "kit-reviewer");
    const note = t.page.locator("#onboard-dismiss");
    if (await note.isVisible().catch(() => false)) await note.click();
    // the card's "Correct this record"
    await t.page.waitForFunction((n) => typeof map !== "undefined" && map.queryRenderedFeatures({ layers: ["pow-places-points"] }).some((f) => f.properties.name === n), CATHEDRAL.name, { timeout: 60000 });
    const pt = await t.page.evaluate((n) => {
      const f = map.queryRenderedFeatures({ layers: ["pow-places-points"] }).find((x) => x.properties.name === n);
      const p = map.project(f.geometry.coordinates);
      const r = map.getCanvas().getBoundingClientRect();
      return { x: p.x + r.left, y: p.y + r.top };
    }, CATHEDRAL.name);
    if (t.phone) await t.page.touchscreen.tap(pt.x, pt.y);
    else await t.page.mouse.click(pt.x, pt.y);
    const link = t.page.locator(".place-card-popup a.popup-revise").first();
    await link.waitFor({ timeout: 20000 });
    const href = await link.getAttribute("href");
    await link.click();
    // where the signed-in panel answers the click in place, the link's own
    // address is followed as a person opening it in a new tab would
    const followed = await t.page.waitForURL(/verification\.html/, { timeout: 10000 }).then(() => true, () => false);
    if (!followed) await t.page.goto(new URL(href, t.page.url()).href);
    await t.page.waitForTimeout(5000);
    const afterCard = t.attempts.length;
    // the portals opened directly, signed in on the map
    for (const path of PORTALS) {
      await t.page.goto(`${origin}${path}`);
      await t.page.waitForTimeout(5000);
    }
    // back on the map, the preview session is still there and still the panel's
    await t.page.goto(`${origin}/apps/global/${CATHEDRAL.hash}`);
    await t.page.waitForFunction(() => document.body.classList.contains("pow-signed-in"), null, { timeout: 45000 });
    // requests still in flight to the loopback backend are let go quietly
    await t.context.unrouteAll({ behavior: "ignoreErrors" });
    await t.context.close();
    assert.equal(afterCard, 0, `the card's link: ${JSON.stringify(t.attempts)}`);
    assert.deepEqual(t.attempts, [], "no request or socket reaches the live backend on any path");
  });
}

// the control: the simulation keeps the portals' committed live address, and
// a token is saved under the portals' own key on the preview origin (as a
// legacy session left there would be). the portals refuse the live backend on
// any origin but the production site (convex-config.js), so neither portal
// requests it, and neither page asks for an early connection to it
test(`q1 control (${engine}, laptop): with a token under the portals' key on a preview host, the portals still make no request to the live backend`, { skip, timeout: 120000 }, async () => {
  const t = await open(LAPTOP);
  await signIn(t, "kit-ra");
  await t.page.evaluate(() => localStorage.setItem("powConvexAuth:v1", localStorage.getItem("powConvexAuth:preview:v1")));
  const seen = [];
  for (const path of PORTALS) {
    await t.page.goto(`${origin}${path}`);
    await t.page.waitForTimeout(5000);
    seen.push(await t.page.evaluate(() => ({ config: window.POW_CONVEX_CONFIG, preconnect: [...document.querySelectorAll('link[rel="preconnect"]')].map((l) => l.href) })));
  }
  await t.context.unrouteAll({ behavior: "ignoreErrors" });
  await t.context.close();
  assert.deepEqual(t.attempts, [], "a portal on a preview host reached the live backend");
  for (const s of seen) {
    assert.equal(s.config.enabled, false);
    assert.equal(s.config.url, "");
    assert.ok(!s.preconnect.some((h) => LIVE.test(h)), `a preview page pre-connects to the live backend: ${s.preconnect}`);
  }
});
