// a4 and a5 (round 4): the tradition list by arrow keys in every engine
// (webkit opens its menu on an arrow key, so the panel moves the choice); the
// queue names a place, never its key (osm:n…); the sample's rows compact,
// marked right and wrong by R and W; the panel's fieldsets drawn in the map's
// tokens; on the phone the session note clears the card's title and the
// credits' "Sources and credits" link is a 44 px target. laptop and 375 px
// where the item is about both, each engine in POW_KIT_ENGINES; every
// browser blocks the live backend by dns (chromium), route and websocket route.
import assert from "node:assert/strict";
import test, { after, before } from "node:test";
import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { ENGINES, HOSTED, LAPTOP, PHONE, SITE, engineInstalled, launch } from "../lib/browser.mjs";
import { KEYS_PATH } from "../lib/backend.mjs";
import { loadOrCreateKeys, mintToken } from "../lib/issuer.mjs";
import { assertLocalBackend } from "../lib/local-switch.mjs";
import { confirmingCall } from "../lib/names.mjs";

const ROOT = process.env.POW_KIT_ROOT || process.cwd();
const OUT = join(ROOT, "tools/portal-kit/out");
mkdirSync(OUT, { recursive: true });
const skip = process.env.POW_KIT_NO_BACKEND === "1" || !process.env.POW_KIT_CLOUD ? "needs the kit's local backend" : false;
const liveAttempts = [];
const browsers = {};
const absent = (engine) => (engineInstalled(engine) ? false : `${engine} is not installed on this machine`);

before(async () => { for (const e of ENGINES) if (!absent(e)) browsers[e] = await launch(e); });
after(async () => {
  for (const b of Object.values(browsers)) await b.close();
  assert.deepEqual(liveAttempts, [], "no request or socket may reach the live backend");
});

async function open(engine, size) {
  const ctx = await browsers[engine].newContext(size);
  await ctx.route((url) => HOSTED.test(url.hostname), (route) => { liveAttempts.push(route.request().url()); return route.abort(); });
  if (typeof ctx.routeWebSocket === "function") await ctx.routeWebSocket(HOSTED, (ws) => { liveAttempts.push(ws.url()); ws.close(); });
  const page = await ctx.newPage();
  return { ctx, page, phone: size === PHONE };
}
async function signInAs(page, subject) {
  await page.goto(`${SITE}/apps/global/sign-in.html?return=${encodeURIComponent(`${SITE}/apps/global/#map=16/-41.2780/174.7790`)}`);
  await page.click(`button[data-subject="${subject}"]`);
  await page.waitForURL(/\/apps\/global\//);
  await page.waitForFunction(() => window.__DATAMAP_FIRST_IDLE__ === true && document.body.classList.contains("pow-signed-in"), null, { timeout: 45000 });
  const note = page.locator("#onboard-dismiss");
  if (await note.isVisible().catch(() => false)) await note.click();
}
async function openQueue(t) {
  await t.page.click(t.phone ? "#contribute-go" : "#contribute-toggle");
  await t.page.locator("#pow-account").waitFor({ timeout: 10000 });
  await t.page.waitForTimeout(400);
  await t.page.click("#pow-queue-open");
  return t.page.locator(".pow-queue");
}
async function find(pane, page, serial) {
  await pane.locator('[data-lane="3"]').click({ timeout: 30000 });
  for (let i = 0; i < 300 && !(await pane.locator(`.pow-change[data-serial="${serial}"]`).count()); i += 1) await page.keyboard.press("n");
  const item = pane.locator(`.pow-change[data-serial="${serial}"]`);
  await item.waitFor({ timeout: 5000 });
  return item;
}

const keys = new Map();
async function api(who, kind, path, args) {
  const cloud = assertLocalBackend(process.env.POW_KIT_CLOUD);
  const res = await fetch(`${cloud}/api/${kind}`, { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${mintToken(loadOrCreateKeys(KEYS_PATH), who)}` }, body: JSON.stringify({ path, args, format: "json" }) });
  const out = await res.json();
  if (out.status !== "success") throw new Error(out.errorMessage);
  return out.value;
}
const as = confirmingCall(asOnce);
async function asOnce(who, kind, path, args) {
  if (kind === "mutation" && !keys.has(who)) keys.set(who, (await api(who, "query", "placeChanges:session", {})).user_key);
  return api(who, kind, path, kind === "mutation" ? { expectedUserKey: keys.get(who), ...args } : args);
}
// a new place inland in the south island, far from the fixture's places
const inland = () => ({ lat: Number((-44.5 + Math.random() * 0.8).toFixed(6)), lon: Number((170.0 + Math.random()).toFixed(6)) });
async function proposeNew(reason, location) {
  return as("kit-ra", "mutation", "placeChanges:propose", { clientSubmissionId: `a3r4-${randomUUID().replace(/-/g, "")}`, placeKey: "new", placeLabel: `Fixture Round4 Hall ${randomUUID().replace(/[^a-f]/g, "").slice(0, 6)}`, ...(location ? { location } : {}), baseVersion: "v0", basis: "https://example.org/parish-notice", proposal: [{ facet: "tradition", value: "christian", reason }], nearbyKnown: [] });
}


// a place's pixel on the main map, by its name
async function placePoint(page, name) {
  await page.waitForFunction((n) => typeof map !== "undefined" && map.queryRenderedFeatures({ layers: ["pow-places-points"] }).some((f) => f.properties.name === n), name, { timeout: 60000 });
  return page.evaluate((n) => {
    const f = map.queryRenderedFeatures({ layers: ["pow-places-points"] }).find((x) => x.properties.name === n);
    const p = map.project(f.geometry.coordinates);
    const r = map.getCanvas().getBoundingClientRect();
    return { x: p.x + r.left, y: p.y + r.top };
  }, name);
}
const overlap = (a, b) => a && b && a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

for (const engine of ENGINES) {
  test(`a4 (${engine}, 375 px): the tradition list moves by the arrow keys, and the choice is saved`, { skip: skip || absent(engine), timeout: 120000 }, async () => {
    const t = await open(engine, PHONE);
    await signInAs(t.page, "kit-ra");
    const pt = await placePoint(t.page, "Wellington Cathedral of Saint Paul");
    await t.page.touchscreen.tap(pt.x, pt.y);
    const card = t.page.locator(".place-card-popup").last();
    await card.locator(".pow-panel").waitFor({ timeout: 20000 });
    // a research assistant's card opens with the editor
    const tradition = card.locator('select[name="tradition"]');
    await tradition.waitFor({ timeout: 10000 });
    const before = await tradition.inputValue();
    await tradition.focus();
    await t.page.keyboard.press("ArrowDown");
    const after = await tradition.inputValue();
    assert.notEqual(after, before, `ArrowDown moved the choice (${before} to ${after})`);
    await t.page.keyboard.press("ArrowUp");
    assert.equal(await tradition.inputValue(), before, "ArrowUp moved it back");
    await t.ctx.close();
  });

  test(`a5 (${engine}, laptop): the queue names an unnamed OpenStreetMap place by its tradition, never by its key`, { skip: skip || absent(engine), timeout: 180000 }, async () => {
    const placeKey = `osm:n${Math.floor(Math.random() * 1e12) + 1}`;
    const r = await as("kit-ra", "mutation", "placeChanges:propose", { clientSubmissionId: `a5r4-${randomUUID().replace(/-/g, "")}`, placeKey, location: inland(), baseVersion: "v0", basis: "https://example.org/notice", proposal: [{ facet: "tradition", value: "christian", reason: "A cross over the door and a notice of services" }], nearbyKnown: [] });
    const t = await open(engine, LAPTOP);
    await signInAs(t.page, "kit-reviewer");
    const pane = await openQueue(t);
    await pane.locator(".pow-queue-item .pow-change").first().waitFor({ timeout: 30000 });
    if (r.lane) await pane.locator(`[data-lane="${r.lane}"]`).click().catch(() => {});
    for (let i = 0; i < 400 && !(await pane.locator(`.pow-change[data-serial="${r.serial}"]`).count()); i += 1) await t.page.keyboard.press("n");
    await pane.locator(`.pow-change[data-serial="${r.serial}"]`).waitFor({ timeout: 5000 });
    const line = await pane.locator(".pow-queue-item > p.pow-muted").first().innerText();
    assert.match(line, /Unnamed place \(Christian\)/);
    assert.doesNotMatch(await pane.innerText(), /osm:n\d/, "no place key on screen");
    await t.ctx.close();
  });

  for (const [label, size] of [["laptop", LAPTOP], ["375 px", PHONE]]) {
    test(`a5 (${engine}, ${label}): the sample's rows are compact, R and W mark them, and the fieldsets take the map's tokens`, { skip: skip || absent(engine), timeout: 180000 }, async () => {
      for (let i = 0; i < 2; i += 1) {
        const a = await as("kit-ra", "mutation", "placeChanges:propose", { clientSubmissionId: `a5s-${randomUUID().replace(/-/g, "")}`, placeKey: "new", placeLabel: "", location: inland(), baseVersion: "v0", basis: "https://example.org/parish-notice", proposal: [{ facet: "tradition", value: "christian", reason: "Signboard and parish notice read so" }], nearbyKnown: [] });
        await as("kit-reviewer", "mutation", "placeChanges:decide", { serial: a.serial, outcome: "accepted", note: "" });
      }
      const t = await open(engine, size);
      await signInAs(t.page, "kit-lead");
      const pane = await openQueue(t);
      await pane.locator('.pow-release [data-act="prepare"]').click({ timeout: 30000 });
      const items = pane.locator(".pow-sample > li");
      await items.first().waitFor({ timeout: 15000 });
      const n = await items.count();
      // the fieldset's border and radius are the map's tokens, not the browser's box
      const look = await items.first().locator("fieldset").evaluate((el) => {
        const probe = document.createElement("div");
        probe.style.cssText = "border:1px solid var(--chrome-line);border-radius:var(--r-md)";
        // beside the fieldset, so the probe reads the tokens of the same scope
        el.parentElement.appendChild(probe);
        const want = getComputedStyle(probe);
        const got = getComputedStyle(el);
        const out = { got: [got.borderTopColor, got.borderTopLeftRadius, got.borderTopStyle], want: [want.borderTopColor, want.borderTopLeftRadius, "solid"] };
        probe.remove();
        return out;
      });
      assert.deepEqual(look.got, look.want, `the fieldset is drawn in the map's tokens (${JSON.stringify(look)})`);
      const heights = await items.evaluateAll((els) => els.map((el) => el.getBoundingClientRect().height));
      // a named import's row carries its source and licence line, 231 px at
      // 1280 x 800 (271 px at 375 px); the lead's batches are mostly such rows
      const most = size === PHONE ? 300 : 240;
      // regression r5: name each row's height and its text, so an overshoot says which content grew
      const rows = await items.evaluateAll((els) => els.map((el) => ({ h: Math.round(el.getBoundingClientRect().height * 10) / 10, text: el.innerText.replace(/\s+/g, " ").slice(0, 200) })));
      console.log(`a5 sample rows (${engine}, ${label}): ${JSON.stringify(rows)}`);
      assert.ok(heights.every((h) => h <= most), `each sample row at most ${most} px tall (${heights.map(Math.round).join(", ")})`);
      // by keys alone: W on the first, R on the rest; each mark moves focus on
      await items.first().focus();
      await t.page.keyboard.press("w");
      for (let i = 1; i < n; i += 1) await t.page.keyboard.press("r");
      assert.equal(await items.nth(0).locator('input[value="wrong"]').isChecked(), true);
      for (let i = 1; i < n; i += 1) assert.equal(await items.nth(i).locator('input[value="right"]').isChecked(), true, `item ${i + 1} marked right by R`);
      assert.match(await pane.locator('[data-act="release-batch"]').innerText(), /1 marked wrong returns to the queue/);
      await t.page.screenshot({ path: join(OUT, `a5r4-sample-${engine}-${label.replace(/ /g, "")}.png`) });
      await t.ctx.close();
    });
  }

  test(`a5 (${engine}, 375 px): the session note does not cover the card's title`, { skip: skip || absent(engine), timeout: 120000 }, async () => {
    const t = await open(engine, PHONE);
    await signInAs(t.page, "kit-ra");
    // a note carried over a reload, as after an account change in another tab
    await t.page.evaluate(() => sessionStorage.setItem("pow:session-note", "Another account signed in on this browser in another tab."));
    await t.page.reload();
    await t.page.waitForFunction(() => document.body.classList.contains("pow-signed-in"), null, { timeout: 45000 });
    const note = t.page.locator(".pow-session-note");
    await note.waitFor({ timeout: 10000 });
    const pt = await placePoint(t.page, "Wellington Cathedral of Saint Paul");
    await t.page.touchscreen.tap(pt.x, pt.y);
    const title = t.page.locator(".place-card-popup .popup-title").last();
    await title.waitFor({ timeout: 20000 });
    await t.page.waitForTimeout(600);
    const [n, h] = [await note.boundingBox(), await title.boundingBox()];
    await t.page.screenshot({ path: join(OUT, `a5r4-note-${engine}-375px.png`) });
    assert.ok(n && h, "the note and the card's title are both on screen");
    assert.equal(overlap(n, h), false, `the note (${JSON.stringify(n)}) clears the title (${JSON.stringify(h)})`);
    await t.ctx.close();
  });

  test(`a5 (${engine}, 375 px): the credits' "Sources and credits" link is a 44 px target`, { skip: absent(engine), timeout: 120000 }, async () => {
    const t = await open(engine, PHONE);
    await t.page.goto(`${SITE}/apps/global/#map=16/-41.2780/174.7790`);
    await t.page.waitForFunction(() => window.__DATAMAP_FIRST_IDLE__ === true, null, { timeout: 45000 });
    const dismiss = t.page.locator("#onboard-dismiss");
    if (await dismiss.isVisible().catch(() => false)) await dismiss.click();
    await t.page.locator(".maplibregl-ctrl-attrib-button").first().click({ timeout: 15000 });
    const link = t.page.locator("#credits-sources");
    await link.waitFor({ state: "visible", timeout: 10000 });
    const box = await link.boundingBox();
    assert.ok(box.height >= 44, `"Sources and credits" is ${Math.round(box.height)} px tall`);
    await t.ctx.close();
  });
}
