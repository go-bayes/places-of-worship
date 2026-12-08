// runs on every push: the signed-out first load reaches only the site and
// the places tiles (the basemap is answered by the kit's local stand-in);
// the four surfaces raise no page or console error; nothing reaches a hosted
// backend
import assert from "node:assert/strict";
import test from "node:test";
import { ENGINES, LAPTOP, PHONE, SITE, findPlace, guardedContext, launch, openMainMap } from "../lib/browser.mjs";

// the basemap host is answered by the kit's stand-in; a request to it that
// the stand-in did not answer is a failure
const ALLOWED = new Set([new URL(SITE).host, "tiles.placemap.org"]);

for (const engine of ENGINES) {
  for (const [size, options] of [["laptop", LAPTOP], ["phone", PHONE]]) {
    test(`${engine} ${size}: signed-out first load contacts only the site and the places tiles (the basemap answered locally)`, async () => {
      const browser = await launch(engine);
      try {
        const { context, record } = await guardedContext(browser, options);
        const page = await context.newPage();
        await openMainMap(page);
        await page.waitForTimeout(2500);
        const hosts = [...new Set(record.requests.filter((r) => !r.stub).map((r) => r.host))];
        assert.deepEqual(hosts.filter((h) => !ALLOWED.has(h)), [], `hosts: ${hosts.join(", ")}`);
        assert.deepEqual(record.liveAttempts, []);
        assert.deepEqual(record.foreignBackendCalls, []);
        assert.deepEqual(record.errors, []);
      } finally {
        await browser.close();
      }
    });

    test(`${engine} ${size}: no page or console error on the main map, the card and both portals`, async () => {
      const browser = await launch(engine);
      try {
        const { context, record } = await guardedContext(browser, options);
        const page = await context.newPage();
        await openMainMap(page);
        const target = await findPlace(page);
        assert.ok(target, "the test place is not rendered");
        await page.mouse.click(target.x, target.y);
        await page.locator(".place-card-popup").first().waitFor({ state: "visible", timeout: 10000 });
        await page.waitForTimeout(500);
        for (const portal of ["verification.html", "review.html"]) {
          await page.goto(`${SITE}/apps/regions/nz/${portal}`, { waitUntil: "load" });
          await page.waitForTimeout(2000);
        }
        // the existing portals load google's sign-in library, whose frame can
        // raise a report-only content-security message (it blocks nothing);
        // only that message, on those two pages, is set aside. webkit words it
        // without the frame's host: a frame-ancestors directive ignored in a
        // report-only policy, which a page's own meta policy cannot carry
        const googleReportOnly = (e) => e.kind === "console" && /\/apps\/regions\/nz\/(verification|review)\.html$/.test(e.url) && /report[- ]only/i.test(e.text) && (/accounts\.google\.com/.test(e.text) || /^The Content Security Policy directive 'frame-ancestors' is ignored when delivered in a report-only policy\.$/.test(e.text));
        assert.deepEqual(record.errors.filter((e) => !googleReportOnly(e)), []);
        assert.deepEqual(record.liveAttempts, []);
        assert.deepEqual(record.foreignBackendCalls, []);
      } finally {
        await browser.close();
      }
    });
  }
}
