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

async function followCorrectThisRecord(page) {
  await openMainMap(page);
  const target = await findPlace(page);
  assert.ok(target, "the test place is not rendered");
  await page.mouse.click(target.x, target.y);
  const revise = page.locator(".place-card-popup a.popup-revise").first();
  await revise.waitFor({ state: "visible", timeout: 10000 });
  await revise.click();
  await page.waitForURL(/verification\.html\?.*revise=1/, { timeout: 15000 });
  return new URL(page.url());
}

test("\"Correct this record\" opens the ra portal for that place, signed out", async () => {
  const browser = await launch();
  try {
    const { context, record } = await guardedContext(browser, LAPTOP);
    const page = await context.newPage();
    const url = await followCorrectThisRecord(page);
    assert.equal(url.searchParams.get("osm_type"), "way");
    assert.ok(url.searchParams.get("osm_id"));
    await page.locator(`text=Sign in to revise`).first().waitFor({ timeout: 15000 });
    assert.match(await page.locator("body").innerText(), new RegExp(MAIN_PLACE));
    assert.deepEqual(record.liveAttempts, []);
  } finally {
    await browser.close();
  }
});

test("\"Correct this record\" reaches an editable form for the seeded ra on the local backend", { skip: !HAS_BACKEND && "no local backend" }, async () => {
  const browser = await launch();
  try {
    const { context, record } = await guardedContext(browser, LAPTOP);
    await signInStored(context, mintToken(loadOrCreateKeys(KEYS_PATH), "kit-ra"));
    const page = await context.newPage();
    await followCorrectThisRecord(page);
    // signed in, the portal offers the place for revision; the evidence form
    // follows the location step
    await page.locator("#reviseWithEvidenceButton").waitFor({ state: "visible", timeout: 20000 });
    await page.locator("#reviseWithEvidenceButton").click();
    await page.locator("#pinLocationMode").waitFor({ state: "visible", timeout: 10000 });
    await page.locator("#pinConfirmButton").click();
    await page.locator("#pinNameInput").waitFor({ state: "visible", timeout: 10000 });
    assert.deepEqual(record.liveAttempts, []);
    assert.deepEqual(record.foreignBackendCalls, []);
    const backendCalls = record.requests.filter((r) => isBackendCall(r.url, TARGETS));
    assert.ok(backendCalls.length > 0, "the portal made no backend call");
    assert.ok(backendCalls.every((r) => r.host === new URL(TARGETS.cloud).host), JSON.stringify(backendCalls));
  } finally {
    await browser.close();
  }
});
