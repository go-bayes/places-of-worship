// l0-8: both leaflet portals open, and "Correct this record" on the main
// map's card leads into the ra portal for that place. with the local
// backend, the seeded ra reaches an editable form there
import assert from "node:assert/strict";
import test from "node:test";
import { KEYS_PATH } from "../lib/backend.mjs";
import { HAS_BACKEND, LAPTOP, MAIN_PLACE, SITE, findPlace, guardedContext, launch, openMainMap, signInStored } from "../lib/browser.mjs";
import { loadOrCreateKeys, mintToken } from "../lib/issuer.mjs";
import { isBackendCall } from "../lib/local-switch.mjs";
import { TARGETS } from "../lib/browser.mjs";

test("both portals open, signed out", async () => {
  const browser = await launch();
  try {
    const { context, record } = await guardedContext(browser, LAPTOP);
    const page = await context.newPage();
    await page.goto(`${SITE}/apps/regions/nz/verification.html`, { waitUntil: "load" });
    await page.locator("text=/Sign in to start/ >> visible=true").first().waitFor({ timeout: 15000 });
    await page.goto(`${SITE}/apps/regions/nz/review.html`, { waitUntil: "load" });
    await page.locator("text=/Sign in to load the queue/ >> visible=true").first().waitFor({ timeout: 15000 });
    assert.deepEqual(record.liveAttempts, []);
    assert.deepEqual(record.foreignBackendCalls, []);
  } finally {
    await browser.close();
  }
});

test("\"Correct this record\" opens the map sign-in page when signed out", async () => {
  const browser = await launch();
  try {
    const { context, record } = await guardedContext(browser, LAPTOP);
    const page = await context.newPage();
    await openMainMap(page);
    const target = await findPlace(page);
    assert.ok(target, "the test place is not rendered");
    await page.mouse.click(target.x, target.y);
    const revise = page.locator(".place-card-popup a.popup-revise").first();
    await revise.waitFor({ state: "visible", timeout: 10000 });
    await revise.click();
    await page.waitForURL(/sign-in\.html/, { timeout: 15000 });
    assert.equal(await page.locator("h1").innerText(), "Sign in");
    assert.deepEqual(record.liveAttempts, []);
  } finally {
    await browser.close();
  }
});

test("\"Correct this record\" stays on the map and opens the inline editor when signed in", { skip: !HAS_BACKEND && "no local backend" }, async () => {
  const browser = await launch();
  try {
    const { context, record } = await guardedContext(browser, LAPTOP);
    await signInStored(context, mintToken(loadOrCreateKeys(KEYS_PATH), "kit-ra"));
    const page = await context.newPage();
    await openMainMap(page);
    const target = await findPlace(page);
    assert.ok(target, "the test place is not rendered");
    await page.mouse.click(target.x, target.y);
    const card = page.locator(".place-card-popup").first();
    await card.locator(".pow-panel").waitFor({ state: "visible", timeout: 20000 });
    await card.locator("a.popup-revise").first().click();
    assert.doesNotMatch(page.url(), /verification\.html/);
    assert.deepEqual(record.liveAttempts, []);
    assert.deepEqual(record.foreignBackendCalls, []);
    const backendCalls = record.requests.filter((r) => isBackendCall(r.url, TARGETS));
    assert.ok(backendCalls.length > 0, "the panel made no backend call");
    assert.ok(backendCalls.every((r) => r.host === new URL(TARGETS.cloud).host), JSON.stringify(backendCalls));
  } finally {
    await browser.close();
  }
});
