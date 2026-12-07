// a2: on a branch preview host the panel never reads or writes the portals'
// session key, whatever the runtime passes, and never starts against the
// live backend. the page runs an earlier runtime (the current one with the
// preview key taken out, as the runtime of 42d9401d was: it decides on the
// portals' key and hands the panel no key) beside the current panel. the
// portals' key holds a token the test watches for; the preview's key holds
// the preview session. every attempt on the live backend is blocked (dns in
// chromium, route and websocket route in every engine) and counted; laptop
// and 375 px, in the pass's engine. needs the kit's --preview run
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
const SENTINEL = "kit.portal-session.sentinel";
let browser = null;

// the earlier runtime: the current runtime as the kit serves it (its local
// addresses put back as the preview's), deciding on the portals' key and
// handing the panel no key, as the runtime of 42d9401d did
const PREVIEW = { cloud: "https://bold-fly-61.convex.cloud", site: "https://bold-fly-61.convex.site" };
function earlierRuntime(text) {
  const cloud = process.env.POW_KIT_CLOUD;
  const site = `http://127.0.0.1:${process.env.POW_KIT_SITE_PORT || 3261}`;
  const back = text.split(cloud.replace(/^http/, "ws")).join("wss://bold-fly-61.convex.cloud").split(cloud).join(PREVIEW.cloud).split(site).join(PREVIEW.site);
  const name = (back.match(/sessionKey:([A-Za-z_$][\w$]*)\(\)/) || [])[1];
  assert.ok(name, "the runtime hands the panel a session key");
  const out = back.split(`sessionKey:${name}(),`).join("").split(`localStorage.getItem(${name}())`).join('localStorage.getItem("powConvexAuth:v1")');
  assert.equal(out.includes(`sessionKey:${name}()`), false, "the earlier runtime passes no key");
  assert.ok(out.includes('localStorage.getItem("powConvexAuth:v1")'), "the earlier runtime decides on the portals' key");
  return out;
}

before(async () => { if (!skip) browser = await launch(engine); });
after(async () => { if (browser) await browser.close(); });

// one visit: the preview session signed in, a token under the portals' key,
// the earlier runtime, and the panel (as committed, or with its preview-host
// rule taken out, for the control)
async function visit(size, { unguarded = false } = {}) {
    const context = await browser.newContext({ ...size, serviceWorkers: "block" });
    const attempts = [];
    const sentinelSent = [];
    await context.route((url) => LIVE.test(url.href), (route) => {
      attempts.push(route.request().url().split("?")[0]);
      return route.abort();
    });
    if (typeof context.routeWebSocket === "function") await context.routeWebSocket(LIVE, (ws) => { attempts.push(ws.url().split("?")[0]); ws.close(); });
    context.on("request", (r) => {
      if (LIVE.test(r.url()) && !attempts.includes(r.url().split("?")[0])) attempts.push(r.url().split("?")[0]);
      if ((r.headers().authorization || "").includes(SENTINEL)) sentinelSent.push(r.url().split("?")[0]);
    });
    await routeLocal(context, { origin, kitSite: process.env.POW_KIT_SITE, cloud: process.env.POW_KIT_CLOUD, site: `http://127.0.0.1:${process.env.POW_KIT_SITE_PORT || 3261}`, root: ROOT });
    // the place tiles; the basemap host is answered by the kit's stand-in
    await context.route(/tiles\.placemap\.org/, (route) => route.continue({ headers: { ...route.request().headers(), referer: `${process.env.POW_KIT_SITE || "http://localhost:8000"}/` } }));
    // registered last, so it answers first: the earlier runtime for the page
    let runtimeServed = 0;
    await context.route((url) => url.origin === origin && url.pathname.endsWith("/region-map.min.js"), async (route) => {
      const url = new URL(route.request().url());
      const response = await route.fetch({ url: `${process.env.POW_KIT_SITE}${url.pathname}${url.search}` });
      const body = earlierRuntime(await response.text());
      runtimeServed += 1;
      return route.fulfill({ status: 200, contentType: "text/javascript; charset=utf-8", body });
    });
    if (unguarded) {
      await context.route((url) => url.origin === origin && url.pathname.endsWith("/panel/panel.js"), async (route) => {
        const url = new URL(route.request().url());
        const response = await route.fetch({ url: `${process.env.POW_KIT_SITE}${url.pathname}${url.search}` });
        const text = await response.text();
        const rule = "PREVIEW_HOST.test(location.hostname) ? PREVIEW_SESSION_KEY : (host.sessionKey || SESSION_KEY)";
        assert.ok(text.includes(rule), "the panel holds its preview-host rule");
        return route.fulfill({ status: 200, contentType: "text/javascript; charset=utf-8", body: text.replace(rule, "(host.sessionKey || SESSION_KEY)") });
      });
    }
    // every touch of the portals' key from the panel's own code is recorded
    await context.addInitScript(() => {
      const log = (window.__panelPortalKey = []);
      for (const name of ["getItem", "setItem", "removeItem"]) {
        const original = Storage.prototype[name];
        Storage.prototype[name] = function (key, ...rest) {
          if (key === "powConvexAuth:v1" && /panel\/panel\.js/.test(String(new Error().stack))) log.push(name);
          return original.call(this, key, ...rest);
        };
      }
    });
    const page = await context.newPage();
    const errors = [];
    page.on("pageerror", (e) => errors.push(`page: ${String(e).slice(0, 200)}`));
    page.on("console", (m) => { if (m.type() === "error" || m.type() === "warning") errors.push(`${m.type()}: ${m.text().slice(0, 200)}`); });
    // the preview session, through the preview's own sign-in route
    await page.goto(`${origin}/apps/global/sign-in.html?return=${encodeURIComponent(`${origin}/apps/global/`)}`);
    await page.locator("#sign-in-preview").waitFor({ state: "visible", timeout: 20000 });
    await page.fill("#sign-in-preview-passphrase", passphrase);
    await page.click('#sign-in-preview button[data-subject="kit-reviewer"]');
    await page.waitForURL(/\/apps\/global\/(#|$)/, { timeout: 20000 });
    // a token under the portals' key, as a stale sign-in script or the
    // preview host's portal page would leave it; the earlier runtime loads
    // the panel because of it
    await page.evaluate((t) => localStorage.setItem("powConvexAuth:v1", JSON.stringify({ token: t, saved_at: Date.now() })), SENTINEL);
    // a fresh load: the sign-in returned to the map already, and a change of
    // the hash alone would not run the runtime again
    await page.goto(`${origin}/apps/global/#map=16/-41.2780/174.7790`);
    await page.reload();
    if (unguarded) {
      // the panel without its rule reads the portals' key and sends its token
      await page.waitForFunction(() => window.__panelPortalKey.length > 0, null, { timeout: 45000 }).catch(() => {});
      await page.waitForTimeout(3000);
      const touched = await page.evaluate(() => window.__panelPortalKey.slice());
      await context.unrouteAll({ behavior: "ignoreErrors" });
      await context.close();
      return { touched, sentinelSent, attempts, runtimeServed };
    }
    await page.waitForFunction(() => document.body.classList.contains("pow-signed-in"), null, { timeout: 45000 }).catch(async (error) => {
      const state = await page.evaluate(() => ({ keys: Object.keys(localStorage), touched: window.__panelPortalKey, scripts: [...document.scripts].map((s) => s.src).filter(Boolean).slice(-6) })).catch(() => null);
      throw new Error(`not signed in on the map: ${error.message.split("\n")[0]}; served the earlier runtime ${runtimeServed} times; ${JSON.stringify(state)}; ${errors.slice(0, 8).join(" | ")}`);
    });
    await page.waitForTimeout(4000);
    const roles = await page.evaluate(() => document.body.dataset.powRoles || "");
    const touched = await page.evaluate(() => window.__panelPortalKey.slice());
    const portalKey = await page.evaluate(() => localStorage.getItem("powConvexAuth:v1"));
    await context.unrouteAll({ behavior: "ignoreErrors" });
    await context.close();
    return { touched, sentinelSent, attempts, runtimeServed, roles, portalKey };
}

for (const [label, size] of [["laptop", LAPTOP], ["375 px", PHONE]]) {
  test(`a2 (${engine}, ${label}): an earlier runtime with the current panel on a preview host: the portals' key untouched, no attempt on the live backend`, { skip, timeout: 240000 }, async () => {
    const r = await visit(size);
    assert.ok(r.runtimeServed > 0, "the page ran the earlier runtime");
    assert.match(r.roles, /reviewer/, "the panel opened the preview's session");
    assert.deepEqual(r.touched, [], "the panel never read or wrote the portals' key");
    assert.ok(r.portalKey && r.portalKey.includes(SENTINEL), "the portals' key is as it was left");
    assert.deepEqual(r.sentinelSent, [], "the portals' token was sent nowhere");
    assert.deepEqual(r.attempts, [], "no request or socket reached the live backend");
  });
}

// the control: without the panel's preview-host rule, the same visit reads
// the portals' key and sends its token, and the test sees it
test(`a2 control (${engine}, laptop): the panel without its preview-host rule reads the portals' key, and the test sees it`, { skip, timeout: 240000 }, async () => {
  const r = await visit(LAPTOP, { unguarded: true });
  assert.ok(r.runtimeServed > 0, "the page ran the earlier runtime");
  assert.ok(r.touched.includes("getItem"), `the unguarded panel read the portals' key (${JSON.stringify(r.touched)})`);
  assert.ok(r.sentinelSent.length > 0, "and sent its token");
  assert.deepEqual(r.attempts, [], "no request or socket reached the live backend");
});
