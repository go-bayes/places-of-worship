// the basemap stand-in (lib/maptiler-stub.mjs) is wired into every browser
// the kit starts: the main map, a reload once the map's service worker may
// have taken the page, and the contributor portal, at laptop size and
// 375 px, send no request to a maptiler host that leaves the machine, and
// the stand-in answers at least one. a catch-all route the test adds after
// the stand-in never sees a maptiler request. in chromium a request that
// slipped past the routes would fail at the dns rule; in webkit the
// loopback proxy answers it from the stand-in (webkit's routes miss requests
// once a service worker controls the page)
import assert from "node:assert/strict";
import test, { after, before } from "node:test";
import { LAPTOP, PHONE, SITE, launch } from "../lib/browser.mjs";
import { STAND_IN_HEADER, isMaptilerUrl, maptilerStats, servedByStub } from "../lib/maptiler-stub.mjs";

const engine = process.env.POW_KIT_BROWSER || "chromium";
const CAMERA = "#map=16/-41.2780/174.7790";
let browser = null;

before(async () => { browser = await launch(engine); });
after(async () => { if (browser) await browser.close(); });

const firstIdle = (page) => page.waitForFunction(() => window.__DATAMAP_FIRST_IDLE__ === true, null, { timeout: 45000, polling: 50 });

for (const [label, size] of [["laptop", LAPTOP], ["375 px", PHONE]]) {
  test("maptiler stand-in (" + engine + ", " + label + "): the main map and the portal reach no maptiler host, and the stand-in answers", { timeout: 180000 }, async (t) => {
    const start = maptilerStats();
    const context = await browser.newContext({ ...size, serviceWorkers: "allow" });
    const seen = [];
    const failed = [];
    const handed = [];
    context.on("request", (r) => { if (isMaptilerUrl(r.url())) seen.push(r); });
    context.on("requestfailed", (r) => {
      if (isMaptilerUrl(r.url()) && !/abort|cancel/i.test(r.failure()?.errorText || "")) failed.push(r.url().split("?")[0] + " " + r.failure()?.errorText);
    });
    // a test's own catch-all route, added after the stand-in (as cache-stamp
    // adds one): a maptiler request never reaches it
    await context.route(() => true, (route) => {
      if (isMaptilerUrl(route.request().url())) handed.push(route.request().url().split("?")[0]);
      return route.fallback();
    });
    const page = await context.newPage();
    try {
      await page.goto(SITE + "/apps/global/" + CAMERA, { waitUntil: "load" });
      await firstIdle(page);
      const drawn = await page.evaluate(() => ({ name: (window.map.getStyle() || {}).name || "", sources: Object.keys((window.map.getStyle() || {}).sources || {}) }));
      await page.waitForTimeout(2000);
      // the service worker registers once the map has loaded; the reload is
      // the visit it may answer, with its own requests
      await page.reload({ waitUntil: "load" });
      await firstIdle(page);
      const worker = await page.evaluate(() => Boolean(navigator.serviceWorker && navigator.serviceWorker.controller));
      await page.waitForTimeout(2000);
      await page.goto(SITE + "/apps/regions/nz/verification.html", { waitUntil: "load" });
      await page.waitForTimeout(3000);
      const stats = maptilerStats();
      const served = stats.served - start.served;
      // each maptiler request was answered by the stand-in: on a route, at
      // webkit's proxy (its answer carries the stand-in's mark), or by the
      // page's service worker, whose own fetch is answered the same way
      const fromWorker = new Set();
      const leaked = [];
      for (const r of seen) {
        if (servedByStub(r)) continue;
        const response = await r.response().catch(() => null);
        if (response && response.fromServiceWorker()) fromWorker.add(r);
        else if (!response || (await response.allHeaders())[STAND_IN_HEADER] !== "1") leaked.push(r.url().split("?")[0] + (response ? " " + response.status() : " (no response)"));
      }
      const refused = stats.refused.slice(start.refused.length);
      t.diagnostic(engine + " " + label + ": stand-in answered " + served + " (" + JSON.stringify(stats.kinds) + " so far in this process), maptiler requests seen " + seen.length + " (" + fromWorker.size + " answered by the service worker), answered at the proxy " + (stats.viaProxy - start.viaProxy) + ", proxy refusals " + refused.length + ", service worker in control after reload " + worker);
      assert.match(drawn.name, /stand-in/, "the main map drew the stand-in's style, not a fallback");
      assert.ok(drawn.sources.includes("maptiler_planet"), "the stand-in's planet source is on the map");
      assert.ok(served >= 1, "the stand-in answered at least one request");
      assert.deepEqual(leaked, [], "every maptiler request was answered by the stand-in");
      assert.deepEqual(failed, [], "no maptiler request failed at the network (dns rule or proxy)");
      assert.deepEqual(refused, [], "the loopback proxy refused no maptiler request (one that slipped past the routes)");
      assert.deepEqual(handed, [], "the test's own later route never saw a maptiler request");
    } finally {
      await context.close();
    }
  });
}
