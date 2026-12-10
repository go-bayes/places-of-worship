// the batch-review card's coordinates: the coordinates the card shows copy
// on one tap or click ("lat, lng" at six decimal places,
// with a "Copied" line, and a box to copy by hand where the clipboard is
// refused) at 375 and 1280 px (t1), and every mark the batch draws on the
// map sits at its card's coordinates, after a reopen and after later pages
// too (t4). the panel runs on the stub harness with a stand-in map and map
// library, so no tile is fetched and no basemap host is asked; synthetic
// data only
import assert from "node:assert/strict";
import test, { after, before } from "node:test";
import { ENGINES, HOSTED, LAPTOP, PHONE, SITE, engineInstalled, launch } from "../lib/browser.mjs";
import { FIXTURE, HARNESS_HTML, HARNESS_PATH, card, installStub, row } from "../lib/batch-review-stub.mjs";

const HARNESS = SITE + HARNESS_PATH;
const liveAttempts = [];
const browsers = {};
const absent = (engine) => (engineInstalled(engine) ? false : engine + " is not installed on this machine");
before(async () => { for (const e of ENGINES) if (!absent(e)) browsers[e] = await launch(e); });
after(async () => {
  for (const b of Object.values(browsers)) await b.close();
  assert.deepEqual(liveAttempts, [], "no request or socket may reach a hosted backend");
});

const OPEN_CALL = 'openBatchReview({ call: window.__brCall, userKey: "kit-lead", opener: document.getElementById("opener") })';
assert.ok(HARNESS_HTML.includes(OPEN_CALL), "the harness opens the panel as this test expects");
const MAP_HARNESS = HARNESS_HTML.replace(OPEN_CALL, () => 'openBatchReview({ call: window.__brCall, userKey: "kit-lead", opener: document.getElementById("opener"), map: window.__fakeMap, maplibregl: window.__fakeGl })');
// a stand-in for the big map and the map library's Marker, which records
// where each mark is set ("lng,lat")
function fakeMap() {
  window.__fakeMap = {
    c: { lng: 174.78, lat: -41.28 }, z: 5,
    getCenter() { return { ...this.c }; },
    getZoom() { return this.z; },
    getBearing() { return 0; },
    getPitch() { return 0; },
    getPadding() { return { top: 0, bottom: 0, left: 0, right: 0 }; },
    getMaxZoom() { return 22; },
    jumpTo(o) { if (o.center) this.c = Array.isArray(o.center) ? { lng: o.center[0], lat: o.center[1] } : { ...o.center }; if (o.zoom != null) this.z = o.zoom; },
    fitBounds() {},
  };
  class Marker {
    constructor(o) { this.el = o.element; }
    setLngLat(at) { this.at = at; this.el.dataset.at = at.join(","); return this; }
    addTo() { document.body.appendChild(this.el); return this; }
    remove() { this.el.remove(); }
  }
  window.__fakeGl = { Marker };
}
// the clipboard as a stand-in: it records what is copied, or refuses
function fakeClipboard(refuse) {
  window.__copied = [];
  const clip = { writeText: (text) => (refuse ? Promise.reject(new DOMException("refused", "NotAllowedError")) : (window.__copied.push(text), Promise.resolve())) };
  try { Object.defineProperty(Navigator.prototype, "clipboard", { configurable: true, get: () => clip }); } catch {}
  try { Object.defineProperty(navigator, "clipboard", { configurable: true, get: () => clip }); } catch {}
}
async function open(engine, size, { fixture = FIXTURE, refuse = false } = {}) {
  const ctx = await browsers[engine].newContext(size);
  const errors = [];
  await ctx.route((url) => HOSTED.test(url.hostname), (route) => { liveAttempts.push(route.request().url()); return route.abort(); });
  await ctx.route(HARNESS, (route) => route.fulfill({ status: 200, contentType: "text/html", body: MAP_HARNESS }));
  await ctx.addInitScript(installStub, fixture);
  await ctx.addInitScript(fakeMap);
  await ctx.addInitScript(fakeClipboard, refuse);
  await ctx.addInitScript(() => { try { localStorage.setItem("powBatchFocus:v1", "off"); } catch {} });
  const page = await ctx.newPage();
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.goto(HARNESS);
  await page.waitForFunction(() => window.__ready === true);
  return { ctx, page, errors, phone: size === PHONE };
}
async function openPanel(page) {
  await page.evaluate(() => window.__open());
  await page.locator(".br-batch").first().waitFor();
}
async function openBatch(page, id) {
  await page.click('.br-batch[data-batch-id="' + id + '"]');
  await page.locator('.br-card[data-full="true"]').waitFor();
  await page.waitForTimeout(350);
}
// a synthetic batch of n located, unflagged cards (the stand-in pages it two cards at a time)
function bigBatchFixture(n) {
  const fx = structuredClone(FIXTURE);
  fx.cards["synth-a batch-01"] = Array.from({ length: n }, (_, k) => ({ ...row(k + 1, "needs_you"), card: card(k + 1, { municipality: "Synthetic Town " + (k + 1) }), candidate_ref: "synth-a:c" + (k + 1), card_hash: "sha256:" + "a".repeat(8) + (k + 1), preview_card_digest: "sha256:" + "d".repeat(8) + (k + 1) }));
  return fx;
}
// the card on screen's coordinates, from its fixture row (by its name)
async function onScreen(page, fixture = FIXTURE) {
  const name = (await page.locator("#br-card-title").innerText()).trim();
  const r = fixture.cards["synth-a batch-01"].find((x) => x.card.name === name);
  return { name, ref: r.candidate_ref, lat: r.card.location.lat, lon: r.card.location.lon, text: r.card.location.lat.toFixed(6) + ", " + r.card.location.lon.toFixed(6) };
}
const press = (t, locator) => (t.phone ? locator.tap() : locator.click());

for (const engine of ENGINES) {
  for (const size of [PHONE, LAPTOP]) {
    const w = size.viewport.width;
    test("t1 (" + engine + ", " + w + " px): a tap or click on the coordinates the card shows copies them as lat, lng to six decimals and says Copied; the same under More", { skip: absent(engine) }, async () => {
      const t = await open(engine, size);
      try {
        await openPanel(t.page);
        await openBatch(t.page, "synth-a batch-01");
        const here = await onScreen(t.page);
        // first under More (the first view has no room for them beside Street View)
        assert.equal(await t.page.locator("#br-go [data-copy-coords]").count(), 0);
        await t.page.locator("#br-details > summary").click();
        assert.equal(await t.page.evaluate(() => document.querySelector(".br-more-body").firstElementChild.id), "br-coords-more", "the coordinates lead More");
        const shown = t.page.locator("#br-coords-more [data-copy-coords]");
        assert.equal(await shown.count(), 1, "the card shows its coordinates");
        assert.equal((await shown.innerText()).trim(), here.text, "the card shows its own coordinates");
        assert.match(await shown.getAttribute("aria-label"), /^Copy coordinates /, "the coordinates are a button named Copy coordinates");
        await shown.scrollIntoViewIfNeeded();
        await press(t, shown);
        await t.page.waitForFunction(() => window.__copied.length === 1);
        assert.deepEqual(await t.page.evaluate(() => window.__copied), [here.text], "the copy is the card's own coordinates");
        const [lat, lon] = here.text.split(", ").map(Number);
        assert.ok(Math.abs(lat - here.lat) < 1e-6 && Math.abs(lon - here.lon) < 1e-6);
        assert.equal((await t.page.locator("#br-coords-more .pow-copied").innerText()).trim(), "Copied");
        // the next card copies its own
        await t.page.locator("#br-card-title").focus();
        await t.page.keyboard.press("j");
        await t.page.locator('.br-card[data-full="true"]').waitFor();
        await t.page.waitForTimeout(350);
        const next = await onScreen(t.page);
        assert.notEqual(next.ref, here.ref);
        const more = t.page.locator("#br-details");
        if (!(await more.evaluate((el) => el.open))) await more.locator("summary").click();
        const inMore = t.page.locator("#br-location-shown [data-copy-coords]");
        assert.equal((await inMore.innerText()).trim(), next.text, "More's location line shows the card's coordinates");
        await inMore.scrollIntoViewIfNeeded();
        await press(t, inMore);
        await t.page.waitForFunction(() => window.__copied.length === 2);
        assert.equal(await t.page.evaluate(() => window.__copied[1]), next.text);
        assert.equal((await t.page.locator("#br-location-shown .pow-copied").innerText()).trim(), "Copied");
        assert.deepEqual(t.errors, []);
      } finally { await t.ctx.close(); }
    });

    test("t1 (" + engine + ", " + w + " px): where the clipboard is refused, the coordinates are put beside the button, selected, to copy by hand", { skip: absent(engine) }, async () => {
      const t = await open(engine, size, { refuse: true });
      try {
        await openPanel(t.page);
        await openBatch(t.page, "synth-a batch-01");
        const here = await onScreen(t.page);
        const where = "#br-coords-more";
        await t.page.locator("#br-details > summary").click();
        const shown = t.page.locator(where + " [data-copy-coords]");
        await shown.scrollIntoViewIfNeeded();
        await press(t, shown);
        const box = t.page.locator(where + " input[data-coords-by-hand]");
        await box.waitFor();
        assert.equal(await box.inputValue(), here.text);
        assert.ok(await box.isVisible(), "the box shows");
        const sel = await box.evaluate((el) => [document.activeElement === el, el.selectionStart, el.selectionEnd, el.value.length]);
        assert.deepEqual(sel, [true, 0, here.text.length, here.text.length], "the box has focus with its text selected");
        assert.match(await t.page.locator(where + " .pow-copied").innerText(), /copy them by hand/);
        assert.deepEqual(t.errors, []);
      } finally { await t.ctx.close(); }
    });
  }

  test("t4 (" + engine + ", 1280 px): every mark of a 45-card batch sits at its card's coordinates (within 1e-6), the later pages' marks too, and again after the batch is reopened", { skip: absent(engine), timeout: 120000 }, async () => {
    const fixture = bigBatchFixture(45);
    const want = new Map(fixture.cards["synth-a batch-01"].map((r) => [r.candidate_ref, r.card.location]));
    const t = await open(engine, LAPTOP, { fixture });
    try {
      const { page } = t;
      const check = async (what) => {
        await page.waitForFunction(() => document.querySelectorAll(".br-mark").length >= 45, null, { timeout: 60000 });
        const marks = await page.evaluate(() => [...document.querySelectorAll(".br-mark")].map((el) => ({ ref: el.dataset.ref, at: el.dataset.at })));
        assert.equal(marks.length, 45, what + ": one mark a card");
        for (const m of marks) {
          const loc = want.get(m.ref);
          assert.ok(loc, what + ": " + m.ref + " is a card of the batch");
          const [lng, lat] = m.at.split(",").map(Number);
          assert.ok(Math.abs(lng - loc.lon) < 1e-6 && Math.abs(lat - loc.lat) < 1e-6, what + ": " + m.ref + "'s mark is at " + m.at + ", its card at " + loc.lon + "," + loc.lat);
        }
        // the card on screen: its mark is where its shown coordinates say
        const shown = (await page.locator("#br-coords-more [data-copy-coords]").getAttribute("data-copy-coords")).split(", ").map(Number);
        const ref = await page.locator(".br-card").getAttribute("data-ref");
        const at = (await page.locator('.br-mark[data-ref="' + ref + '"]').getAttribute("data-at")).split(",").map(Number);
        assert.ok(Math.abs(at[0] - shown[1]) < 1e-6 && Math.abs(at[1] - shown[0]) < 1e-6, what + ": the card on screen's mark is at the coordinates it shows");
      };
      await openPanel(page);
      // the pages after the first arrive late, after the first card is painted
      await page.evaluate(() => { window.__brPageDelay = 250; });
      await openBatch(page, "synth-a batch-01");
      await check("first opening");
      // a card past the first page, opened by its mark
      // (the harness's page lies over the stand-in's marks, so the mark is pressed by script)
      await page.evaluate(() => document.querySelector('.br-mark[data-ref="synth-a:c44"]').click());
      await page.locator('.br-card[data-ref="synth-a:c44"]').waitFor();
      await check("a later page's card on screen");
      await page.click('.br-views [data-view="batches"]');
      await page.locator(".br-batch").first().waitFor();
      await openBatch(page, "synth-a batch-01");
      await check("reopened");
      assert.deepEqual(t.errors, []);
    } finally { await t.ctx.close(); }
  });
}
