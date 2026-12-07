// the regression list's browser rows (portal climb, regression checker,
// round 1): row 13, the signed-out card's protections at laptop and phone
// size, and row 14, the country pages, the hub and the portal redirect
// pages. signed out only, so it runs on every push without a backend
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { LAPTOP, PHONE, SITE, findPlace, guardedContext, launch, openMainMap } from "../lib/browser.mjs";

const ROOT = process.env.POW_KIT_ROOT || process.cwd();

for (const [size, options] of [["laptop", LAPTOP], ["phone", PHONE]]) {
  test(`row 13 (${size}): the signed-out card keeps its wording, routes, licence line and Escape with focus returned`, async () => {
    const browser = await launch();
    try {
      const { context, record } = await guardedContext(browser, options);
      const page = await context.newPage();
      await openMainMap(page);
      const target = await findPlace(page);
      assert.ok(target, "the test place is not rendered");
      if (options.hasTouch) await page.touchscreen.tap(target.x, target.y);
      else await page.mouse.click(target.x, target.y);
      const card = page.locator(".place-card-popup").first();
      await card.waitFor({ state: "visible", timeout: 10000 });
      const text = await card.innerText();
      assert.match(text, /Not reviewed by the project/);
      assert.match(text, /From OpenStreetMap/);
      assert.match(text, /For invited contributors/);
      const revise = card.locator("a.popup-revise", { hasText: "Correct this record" });
      assert.equal(await revise.count(), 1);
      assert.equal(await card.locator("a.revise-join", { hasText: "Ask to join" }).count(), 1);
      if (options.hasTouch) {
        const box = await revise.boundingBox();
        assert.ok(box && box.height >= 44, `"Correct this record" is ${box?.height} px tall on the phone`);
      }
      const licence = await page.locator(".maplibregl-ctrl-attrib").first().evaluate((el) => el.textContent || "");
      assert.match(licence, /Project compilation/);
      assert.match(licence, /CC BY-NC-SA 4\.0/);
      await page.keyboard.press("Escape");
      await page.locator(".place-card-popup").waitFor({ state: "detached", timeout: 5000 });
      const focused = await page.evaluate(() => document.activeElement && (document.activeElement === window.map.getCanvas()));
      assert.equal(focused, true, "focus did not return to the map after Escape");
      assert.deepEqual(record.errors, []);
      assert.deepEqual(record.liveAttempts, []);
    } finally {
      await browser.close();
    }
  });
}

// the redirect pages: every country with a portal shim sends both its
// verification and review pages to the new zealand portal with its code
const shims = readdirSync(join(ROOT, "apps/regions"))
  .filter((d) => /^[a-z]{2}$/.test(d))
  .flatMap((d) => ["verification.html", "review.html"].map((f) => [d, f]))
  .filter(([d, f]) => {
    try {
      return readFileSync(join(ROOT, "apps/regions", d, f), "utf8").includes("portal-redirect.js");
    } catch {
      return false;
    }
  });

// the "23 portal pages" of the regression list are new zealand's own portal
// and the 22 countries that redirect to it (as portal-redirect.test.cjs lists them)
test("row 14: the 22 countries' portal redirect pages reach the new zealand portal with their country", async () => {
  const countries = new Set(shims.map(([d]) => d));
  assert.equal(countries.size, 22, [...countries].join(" "));
  assert.equal(shims.length, 44);
  const browser = await launch();
  try {
    const { context, record } = await guardedContext(browser, LAPTOP);
    // the portal itself is opened by portal-smoke; here only the arrival counts
    await context.route(/\/apps\/regions\/nz\/(verification|review)\.html/, (route) => route.fulfill({ status: 200, contentType: "text/html", body: "<!doctype html><title>nz portal</title>" }));
    const page = await context.newPage();
    for (const [code, file] of shims) {
      await page.goto(`${SITE}/apps/regions/${code}/${file}?task=t1#x`, { waitUntil: "load" });
      await page.waitForURL(new RegExp(`/apps/regions/nz/${file.replace(".", "\\.")}\\?.*country=${code}`), { timeout: 10000 });
      const url = new URL(page.url());
      assert.equal(url.searchParams.get("task"), "t1", `${code}/${file} dropped its query`);
      assert.equal(url.hash, "#x", `${code}/${file} dropped its hash`);
    }
    assert.deepEqual(record.errors, []);
    assert.deepEqual(record.liveAttempts, []);
  } finally {
    await browser.close();
  }
});

test("row 14: the hub and three country pages load, and each names the new zealand portal as its way to send evidence", async () => {
  const browser = await launch();
  try {
    const { context, record } = await guardedContext(browser, LAPTOP);
    const page = await context.newPage();
    await page.goto(`${SITE}/apps/regions/`, { waitUntil: "load" });
    assert.ok(await page.locator('a[href="nz/"]').count() > 0, "the hub has no link to the new zealand page");
    for (const code of ["nz", "au", "us"]) {
      await page.goto(`${SITE}/apps/regions/${code}/`, { waitUntil: "load" });
      await page.waitForFunction(() => window.__DATAMAP_FIRST_IDLE__ === true, null, { timeout: 30000, polling: 50 });
      const note = page.locator("#onboard-dismiss");
      if (await note.isVisible().catch(() => false)) await note.click();
      await page.click("#contribute-toggle");
      const route = page.locator("#contribute-panel a.panel-route", { hasText: "Send evidence to the project" }).first();
      await route.waitFor({ state: "visible", timeout: 10000 });
      const href = new URL(await route.getAttribute("href"), page.url());
      assert.match(href.pathname, /\/apps\/regions\/(nz|[a-z]{2})\/verification\.html$/, `${code}: ${href}`);
      const lands = href.pathname.endsWith("/nz/verification.html") ? (href.searchParams.get("country") || "nz") : href.pathname.split("/").at(-2);
      assert.equal(lands, code, `${code}: ${href}`);
    }
    assert.deepEqual(record.errors, []);
    assert.deepEqual(record.liveAttempts, []);
  } finally {
    await browser.close();
  }
});
