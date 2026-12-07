// a3 (round 4): the lane-3 screen. a change with a personal detail (C8) and a
// change with no location offer Withhold only, with the reason and what the
// author can do; a release is never offered for either. the reviewer sees the
// same reason without controls. laptop and 375 px, each engine in
// POW_KIT_ENGINES; every browser blocks the live backend by dns (chromium),
// route and websocket route. also (r4) the blocked filter reads the next
// pages when the queue's first pages hold no blocked change.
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
// one item per press: each press waits for the next item before the next, so
// presses made while a page loads cannot carry past the change (on a shared
// backend lane 3 runs to several pages)
async function find(pane, page, serial) {
  await pane.locator('[data-lane="3"]').click({ timeout: 30000 });
  const item = pane.locator(`.pow-change[data-serial="${serial}"]`);
  for (let i = 0; i < 300 && !(await item.count()); i += 1) {
    const shown = await pane.locator(".pow-change").first().getAttribute("data-serial").catch(() => null);
    await page.keyboard.press("n");
    const moved = await page.waitForFunction((was) => (document.querySelector(".pow-queue .pow-change")?.getAttribute("data-serial") ?? null) !== was, shown, { timeout: 15000 }).then(() => true, () => false);
    if (!moved) break;
  }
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

for (const engine of ENGINES) {
  for (const [label, size] of [["laptop", LAPTOP], ["375 px", PHONE]]) {
    test(`a3 r4 (${engine}, ${label}): lane 3 offers Withhold only for a personal detail and for no location, with the reason and the remedy`, { skip: skip || absent(engine), timeout: 240000 }, async () => {
      // an email in a reason (C8) and a private residence with no location (C9, nothing to generalise)
      const personal = await proposeNew(`The caretaker, reached at caretaker${randomUUID().slice(0, 4)}@example.org, confirmed services`, inland());
      const nowhere = await proposeNew("Meets in a private residence on Sundays", null);
      // read on the place itself: on a shared backend the queue's first page
      // need not hold a change just proposed
      for (const s of [personal.serial, nowhere.serial]) assert.equal((await as("kit-lead", "query", "placeChanges:forPlace", { placeKey: `change:${s}` })).changes.find((c) => c.serial === s)?.lane, 3, `change ${s} is in lane 3`);

      const rv = await open(engine, size);
      await signInAs(rv.page, "kit-reviewer");
      const ritem = await find(await openQueue(rv), rv.page, personal.serial);
      assert.match(await ritem.locator('[data-why="withhold-only"]').innerText(), /personal detail/i);
      assert.equal(await ritem.locator("button[data-act]").count(), 0, "a reviewer has no lane-3 control");
      await rv.ctx.close();

      const t = await open(engine, size);
      await signInAs(t.page, "kit-lead");
      const pane = await openQueue(t);
      for (const [change, words] of [[personal, /personal detail/i], [nowhere, /no location/i]]) {
        const item = await find(pane, t.page, change.serial);
        const why = await item.locator('[data-why="withhold-only"]').innerText();
        assert.match(why, words);
        assert.match(why, /withdraw/i, "what the author can do");
        assert.equal(await item.locator('[data-act="lane3-release"], input[name^="lane3-precision"], [data-act="accept"]').count(), 0, "no release is offered");
        const withhold = item.locator('[data-act="lane3-withhold"]');
        await withhold.scrollIntoViewIfNeeded();
        const box = await withhold.boundingBox();
        assert.ok(box && box.x >= 0 && box.x + box.width <= size.viewport.width + 1, "Withhold sits within the screen");
        if (change === personal) await t.page.screenshot({ path: join(OUT, `a3r4-lane3-${engine}-${label.replace(/ /g, "")}.png`) });
        await item.locator('input[name="lane3-reason"]').fill("Withheld: the author proposes it again without the detail");
        await withhold.click();
        await t.page.waitForFunction((s) => (document.querySelector(".pow-queue .pow-saved")?.textContent || "").includes(`change ${s}`), change.serial, { timeout: 15000 });
        assert.match(await pane.locator(".pow-saved").innerText(), new RegExp(`^Withheld: 1 change \\(change ${change.serial}\\)`));
      }
      await t.ctx.close();
    });
  }
}

for (const engine of ENGINES) {
  test(`r4 (${engine}, laptop): the blocked filter reads its own pages when the first pages hold no blocked change, before it says nothing is there`, { skip: skip || absent(engine), timeout: 240000 }, async () => {
    // no source (c1 fails): blocked, in no lane
    const made = await as("kit-ra", "mutation", "placeChanges:propose", { clientSubmissionId: `r4-${randomUUID().replace(/-/g, "")}`, placeKey: "new", placeLabel: `Fixture Blocked Hall ${randomUUID().replace(/[^a-f]/g, "").slice(0, 6)}`, location: inland(), baseVersion: "v0", basis: "", proposal: [{ facet: "tradition", value: "christian", reason: "a cross on the gable" }], nearbyKnown: [] });
    const t = await open(engine, LAPTOP);
    // the lanes' first pages are answered without their blocked changes, as a
    // queue whose blocked changes all lie past the first pages would be
    await t.ctx.route((url) => url.pathname === "/api/query" && url.port === new URL(process.env.POW_KIT_CLOUD).port, async (route) => {
      const body = route.request().postDataJSON();
      if (!body || body.path !== "placeChanges:queue" || body.args?.blocked) return route.continue();
      const res = await route.fetch();
      const out = await res.json();
      if (out.status === "success") out.value.items = out.value.items.filter((c) => c.lane === 3 || !(c.lane == null || c.blocked));
      return route.fulfill({ response: res, json: out });
    });
    await signInAs(t.page, "kit-reviewer");
    const pane = await openQueue(t);
    await pane.locator('[data-lane="blocked"]').click({ timeout: 30000 });
    for (let i = 0; i < 300 && !(await pane.locator(`.pow-change[data-serial="${made.serial}"]`).count()); i += 1) {
      assert.doesNotMatch(await pane.innerText(), /Nothing open in filter/, "the filter said nothing is there before reading its pages");
      await t.page.keyboard.press("n");
      await t.page.waitForTimeout(50);
    }
    await pane.locator(`.pow-change[data-serial="${made.serial}"]`).waitFor({ timeout: 10000 });
    await t.ctx.close();
  });
}
