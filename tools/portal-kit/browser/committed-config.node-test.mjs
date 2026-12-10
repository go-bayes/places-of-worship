// the committed configuration (round 1, k3; cloudflare pages builds a public
// preview of every pushed branch): the map is served with the committed
// runtime, not the kit's rewritten copy, so its switch names the live backend
// and stays off. a signed-out visitor and a portal user with a saved session
// then see exactly what the climb's base (45b03742) shows them: the same
// card, the same contribute panel, no sign-in control, no panel code and no
// backend call. runs on every push, without a backend
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { LAPTOP, findPlace, guardedContext, launch, openMainMap, signInStored } from "../lib/browser.mjs";

const ROOT = process.env.POW_KIT_ROOT || process.cwd();
// the base moves only with an intended change to what a signed-out visitor
// sees: it is now the commit that put Street View first on a place's card,
// moved Directions under More and removed the OpenStreetMap editor link
const BASE = process.env.POW_KIT_BUDGET_BASE || "163090455cfc70bc11757206a47c2448ef062a43";
const RUNTIME = "apps/regions/_shared/region-map.min.js";
const runtimes = {
  committed: readFileSync(join(ROOT, RUNTIME)),
  base: execFileSync("git", ["show", `${BASE}:${RUNTIME}`], { cwd: ROOT, maxBuffer: 64 * 1024 * 1024 }),
};
const PANEL_OR_BACKEND = /\/apps\/global\/panel\/|sign-in|convex-config|accounts\.google|\.convex\.|127\.0\.0\.1:32\d\d/;

async function observe(which, signedIn) {
  const browser = await launch("chromium");
  try {
    const { context, record } = await guardedContext(browser, LAPTOP);
    // the runtime goes to the browser byte for byte, unrewritten
    await context.route((url) => url.pathname.endsWith(`/${RUNTIME}`), (route) => route.fulfill({ status: 200, contentType: "text/javascript; charset=utf-8", body: runtimes[which] }));
    if (signedIn) await signInStored(context, "portal-session-token");
    const page = await context.newPage();
    await openMainMap(page);
    const target = await findPlace(page);
    assert.ok(target, "the test place is not rendered");
    await page.mouse.click(target.x, target.y);
    const card = page.locator(".place-card-popup").first();
    await card.waitFor({ state: "visible", timeout: 10000 });
    await page.waitForTimeout(1500);
    // the street view slot's id is made from the clock; nothing else may differ
    const cardHtml = (await card.locator(".maplibregl-popup-content").innerHTML()).replace(/pano-\d+/g, "pano-N");
    await page.keyboard.press("Escape");
    await page.click("#contribute-toggle");
    await page.locator("#contribute-panel").waitFor({ state: "visible" });
    await page.waitForTimeout(500);
    const contribute = await page.locator("#contribute-panel").innerHTML();
    const out = {
      cardHtml,
      contribute,
      signIn: await page.locator("#contribute-sign-in").count(),
      panel: await page.locator(".pow-panel").count(),
      signedInClass: await page.evaluate(() => document.body.classList.contains("pow-signed-in")),
      panelRequests: record.requests.map((r) => r.url).filter((u) => PANEL_OR_BACKEND.test(u)),
      liveAttempts: record.liveAttempts,
      foreign: record.foreignBackendCalls,
      errors: record.errors,
    };
    await context.close();
    return out;
  } finally {
    await browser.close();
  }
}

for (const [label, signedIn] of [["a signed-out visitor", false], ["a portal user with a saved session", true]]) {
  test(`k3: on the committed configuration ${label} sees exactly the base's map`, async () => {
    const now = await observe("committed", signedIn);
    const base = await observe("base", signedIn);
    assert.equal(now.signIn, 0, "no sign-in control");
    assert.equal(now.panel, 0, "no panel");
    assert.equal(now.signedInClass, false);
    assert.deepEqual(now.panelRequests, [], "no panel code, sign-in page or backend call");
    assert.deepEqual(now.liveAttempts, []);
    assert.deepEqual(now.foreign, []);
    assert.deepEqual(now.errors, []);
    assert.equal(now.cardHtml, base.cardHtml, "the card is the base's card");
    assert.equal(now.contribute, base.contribute, "the contribute panel is the base's panel");
  });
}
