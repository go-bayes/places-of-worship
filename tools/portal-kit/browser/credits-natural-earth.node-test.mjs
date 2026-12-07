// round 4, lane g (g1): the sources page credits natural earth for the
// country outlines, readable at laptop size and at 375 px with no sideways
// scroll, and the page makes no backend call
import assert from "node:assert/strict";
import test from "node:test";
import { LAPTOP, PHONE, SITE, guardedContext, launch } from "../lib/browser.mjs";

for (const [size, options] of [["laptop", LAPTOP], ["375 px", PHONE]]) {
  test(`g1: the sources page credits Natural Earth (${size})`, async () => {
    const browser = await launch("chromium");
    try {
      const { context, record } = await guardedContext(browser, options);
      const page = await context.newPage();
      await page.goto(`${SITE}/apps/guides/acknowledgements.html`, { waitUntil: "load" });
      const credit = page.locator('[data-source="natural-earth"]');
      await credit.waitFor({ state: "visible", timeout: 10000 });
      const text = await credit.innerText();
      assert.match(text, /Natural Earth/);
      assert.match(text, /public domain/i);
      assert.match(text, /version 5\.1\.1/);
      assert.equal(await credit.locator('a[href="https://www.naturalearthdata.com/"]').count(), 1);
      const box = await credit.boundingBox();
      assert.ok(box && box.width > 0 && box.width <= options.viewport.width, "the credit fits the viewport");
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      assert.ok(overflow <= 0, `no sideways scroll (${overflow} px)`);
      assert.deepEqual(record.liveAttempts, []);
      assert.deepEqual(record.errors, []);
      await context.close();
    } finally {
      await browser.close();
    }
  });
}
