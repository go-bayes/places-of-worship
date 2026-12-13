// lane a of round 3 (the portal climb): the interface items of the round's
// brief, each with a test. labels in place of codes (a1); the sample's
// Right and Wrong, its map and Street View, and the release counts (a2);
// "open changes" counts open changes only (a3); an account change in
// another tab clears every account-bound surface at once, before any lookup
// (a4, laptop and 375 px); a nomination in six actions (a8); the sources
// and credits page reached from the map (a9); the keyboard-only loop at
// 375 px (a10). each engine in POW_KIT_ENGINES; every browser blocks the
// live backend by dns (chromium), route and websocket route.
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
// a denomination from the project's list (c6 checks it), a different one at each
// call so a value never repeats the place's current one
const DENOMINATIONS = ["Methodist", "Presbyterian", "Baptist", "Lutheran", "Salvation Army", "Brethren", "Congregational", "Reformed", "Evangelical", "Quaker"];
let denominationTurn = Math.floor(Math.random() * DENOMINATIONS.length);
const nextDenomination = () => DENOMINATIONS[(denominationTurn += 1) % DENOMINATIONS.length];

const ROOT = process.env.POW_KIT_ROOT || process.cwd();
const OUT = join(ROOT, "tools/portal-kit/out");
mkdirSync(OUT, { recursive: true });
const skip = process.env.POW_KIT_NO_BACKEND === "1" || !process.env.POW_KIT_CLOUD ? "needs the kit's local backend" : false;
const CATHEDRAL = { name: "Wellington Cathedral of Saint Paul", hash: "#map=16/-41.2780/174.7790" };
const CODE_ON_SCREEN = /\b(in_use|not_in_use|not_checked|christian\.[a-z_]+|[a-z]+_[a-z]+_[a-z]+)\b/;
const liveAttempts = [];
const browsers = {};
// an engine this machine does not hold is skipped by name, not failed with
// the others (chromium runs from the kit's own path)
const absent = (engine) => (engineInstalled(engine) ? false : `${engine} is not installed on this machine`);

before(async () => { for (const e of ENGINES) if (!absent(e)) browsers[e] = await launch(e); });
after(async () => {
  for (const b of Object.values(browsers)) await b.close();
  assert.deepEqual(liveAttempts, [], "no request or socket may reach the live backend");
});

async function open(engine, size = LAPTOP) {
  const opts = engine === "firefox" ? { ...size, isMobile: undefined } : size;
  const ctx = await browsers[engine].newContext(opts);
  const requests = [];
  const errors = [];
  await ctx.route((url) => HOSTED.test(url.hostname), (route) => { liveAttempts.push(route.request().url()); return route.abort(); });
  if (typeof ctx.routeWebSocket === "function") await ctx.routeWebSocket(HOSTED, (ws) => { liveAttempts.push(ws.url()); ws.close(); });
  ctx.on("request", (r) => {
    let page = null;
    try { page = r.frame().page(); } catch {}
    requests.push({ url: r.url(), page, body: r.postData() || "", at: Date.now() });
  });
  const page = await ctx.newPage();
  const watch = (p) => {
    p.on("pageerror", (e) => errors.push(String(e)));
    p.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  };
  watch(page);
  ctx.on("page", watch);
  return { ctx, page, requests, errors, phone: size === PHONE, engine };
}
// webkit reports a load cancelled by leaving the page as "due to access control checks"
const quietErrors = (errors) => errors.filter((e) => !/Failed to load resource|ERR_ABORTED|net::|blocked|due to access control checks/i.test(e));

async function dismissNote(page) {
  const got = page.locator("#onboard-dismiss");
  if (await got.isVisible().catch(() => false)) await got.click();
}
async function signInAs(page, subject, hash = CATHEDRAL.hash) {
  await page.goto(`${SITE}/apps/global/sign-in.html?return=${encodeURIComponent(`${SITE}/apps/global/${hash}`)}`);
  await page.click(`button[data-subject="${subject}"]`);
  await page.waitForURL(/\/apps\/global\//);
  await page.waitForFunction(() => window.__DATAMAP_FIRST_IDLE__ === true && document.body.classList.contains("pow-signed-in"), null, { timeout: 45000 });
  await dismissNote(page);
}
async function openContribute(t) {
  await t.page.click(t.phone ? "#contribute-go" : "#contribute-toggle");
  await t.page.locator("#pow-account").waitFor({ timeout: 10000 });
  // the panel fills its routes just after it opens
  await t.page.waitForTimeout(400);
}
// the queue's first item; a time-out says what the queue showed instead (a
// failure seen only on the ci runner, round 5: the reason is in the message)
async function firstQueueItem(pane) {
  await pane.locator(".pow-queue-item .pow-change").first().waitFor({ timeout: 30000 }).catch(async (error) => {
    const shown = (await pane.innerText().catch(() => "no queue pane")).replace(/\s+/g, " ").slice(0, 400);
    throw new Error(`waited 30 s for the queue's first item; the queue showed: ${shown} (${String(error).split("\n")[0]})`);
  });
}
async function openQueue(t) {
  await openContribute(t);
  await t.page.click("#pow-queue-open");
  return t.page.locator(".pow-queue");
}

// ---- the backend, for setting a scene (never the live one) -------------------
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
const entry = (facet, value, reason = "Signboard and parish notice read so") => ({ facet, value, reason });
// a new place somewhere in rural new zealand, far from the fixture's places
function somewhereNew() {
  // inland canterbury and otago, on land for c3's outline check
  return { lat: Number((-44.5 + Math.random() * 0.8).toFixed(6)), lon: Number((170.0 + Math.random() * 1.0).toFixed(6)) };
}
async function proposeNew(who, proposal, label = `Fixture Round3 Chapel ${randomUUID().replace(/[^a-f]/g, "").slice(0, 6)}`) {
  const location = somewhereNew();
  const r = await as(who, "mutation", "placeChanges:propose", { clientSubmissionId: `a3-${randomUUID().replace(/-/g, "")}`, placeKey: "new", placeLabel: label, location, baseVersion: "v0", basis: "https://example.org/parish-notice", proposal, nearbyKnown: [] });
  return { ...r, label, location };
}

for (const engine of ENGINES) {
  for (const [label, size] of [["laptop", LAPTOP], ["375 px", PHONE]]) {
    // ---- a4: the hard gate's neighbour ---------------------------------------
    test(`a4 (${engine}, ${label}): an account change in another tab clears the queue, its note, the sample's marks and the account box at once, before any lookup; nothing is sent`, { skip: skip || absent(engine) }, async () => {
      // a scene: one open change for the queue, one accepted for the sample
      // unnamed, so lane 1 and the sample: a typed name goes to lane 2 (round 5, b1)
      await proposeNew("kit-ra", [entry("tradition", "christian")], "");
      const acc = await proposeNew("kit-ra", [entry("tradition", "christian")], "");
      await as("kit-reviewer", "mutation", "placeChanges:decide", { serial: acc.serial, outcome: "accepted", note: "" });
      const t = await open(engine, size);
      await signInAs(t.page, "kit-lead");
      const pane = await openQueue(t);
      const note = pane.locator(".pow-queue-item .pow-note");
      await note.waitFor({ timeout: 30000 });
      const typed = `lead's unsent note ${Date.now()}`;
      await note.fill(typed);
      await pane.locator('.pow-release [data-act="prepare"]').click({ timeout: 30000 });
      const radio = pane.locator('.pow-sample input[value="wrong"]').first();
      await radio.waitFor({ timeout: 15000 });
      await radio.check();
      // from here, a session lookup from this tab is held unanswered: the
      // surfaces must clear without one
      let held = 0;
      await t.page.route("**/api/query", async (route) => {
        if (/placeChanges:session/.test(route.request().postData() || "")) { held += 1; return; }
        return route.continue();
      });
      const sentBefore = t.requests.filter((r) => r.page === t.page && /\/api\/mutation/.test(r.url)).length;
      const second = await t.ctx.newPage();
      await second.goto(`${SITE}/apps/global/sign-in.html`);
      const t0 = Date.now();
      await second.evaluate(async () => {
        const { token } = await (await fetch("/__kit/token?subject=kit-reviewer")).json();
        localStorage.setItem("powConvexAuth:v1", JSON.stringify({ token, saved_at: Date.now() }));
      });
      await t.page.waitForFunction((text) => !document.querySelector(".pow-queue") && !document.querySelector(".pow-sample") && !document.querySelector("#pow-account") && !document.body.innerText.includes(text), typed, { timeout: 1500, polling: "raf" });
      const clearedMs = Date.now() - t0;
      assert.equal(held, 0, "no session lookup was needed to clear the screen");
      const note2 = await t.page.locator(".pow-session-note").innerText();
      assert.match(note2, /Another account signed in on this browser in another tab/);
      const sentAfter = t.requests.filter((r) => r.page === t.page && /\/api\/mutation/.test(r.url)).length;
      assert.equal(sentAfter, sentBefore, "nothing was sent from the tab the account left");
      console.log(`a4 ${engine} ${label}: cleared ${clearedMs} ms after the other tab wrote the session`);
      await t.page.screenshot({ path: join(OUT, `a3-account-change-${engine}-${t.phone ? "phone" : "laptop"}.png`) });
      assert.deepEqual(quietErrors(t.errors), []);
      await t.ctx.close();
    });

    // ---- a8: nominate missing pow in six actions ----------------------------------
    test(`a8 (${engine}, ${label}): "Nominate missing PoW" in six actions: Contribute, Nominate, the pin, the tradition, a reason with its link, Save`, { skip: skip || absent(engine) }, async () => {
      const t = await open(engine, size);
      await signInAs(t.page, "kit-ra", "#map=16/-41.2950/174.7650");
      let actions = 0;
      await t.page.click(t.phone ? "#contribute-go" : "#contribute-toggle"); actions += 1;
      await t.page.locator("#pow-nominate").click({ timeout: 10000 }); actions += 1;
      await t.page.locator(".pow-pin-bar").waitFor();
      const box = await t.page.locator("#map canvas, .maplibregl-canvas").first().boundingBox();
      const x = box.x + box.width * 0.4;
      const y = box.y + box.height * 0.35;
      if (t.phone) await t.page.touchscreen.tap(x, y); else await t.page.mouse.click(x, y);
      actions += 1;
      const card = t.page.locator(".pow-nomination-popup");
      await card.locator('select[name="tradition"]').waitFor({ timeout: 10000 });
      assert.equal(await t.page.evaluate(() => document.activeElement?.getAttribute("name")), "tradition", "focus waits on the tradition");
      await card.locator('select[name="tradition"]').selectOption("christian"); actions += 1;
      await card.locator('[name="reason:tradition"]').fill(`Cross on the roof and a service board https://example.org/board/${Date.now()}`); actions += 1;
      await card.locator('button[type="submit"]').click(); actions += 1;
      const saved = card.locator(".pow-saved[data-serial]");
      await saved.waitFor({ timeout: 15000 });
      assert.match(await saved.innerText(), /^Saved: 1 change \(change \d+\) with 1 value\.$/);
      const serial = Number(await saved.getAttribute("data-serial"));
      // read by the candidate's own key: the queue's first page may not reach it
      const rec = await as("kit-reviewer", "query", "placeChanges:forPlace", { placeKey: `change:${serial}` });
      const mine = rec.changes.find((c) => c.serial === serial && c.state === "open");
      assert.ok(mine, "the nomination waits in the reviewer's queue");
      assert.equal(mine.checklist.find((c) => c.check === "C1").result, "pass", "the link in the reason names the source");
      assert.equal(mine.checklist.find((c) => c.check === "C2").result, "pass");
      assert.ok(actions <= 6, `${actions} actions`);
      console.log(`a8 ${engine} ${label}: nomination in ${actions} actions`);
      assert.deepEqual(quietErrors(t.errors), []);
      await t.ctx.close();
    });

    // ---- a9: sources and credits -----------------------------------------------
    test(`a9 (${engine}, ${label}): the sources and credits page lists each source with its licence and attribution`, { skip: absent(engine) }, async () => {
      const t = await open(engine, size);
      if (!t.phone) {
        await t.page.goto(`${SITE}/apps/global/${CATHEDRAL.hash}`);
        await t.page.locator("#wordmark-sources").click({ timeout: 30000 });
        await t.page.waitForURL(/acknowledgements\.html/);
      } else {
        // on a phone, Explore leads to About this map
        await t.page.goto(`${SITE}/apps/global/${CATHEDRAL.hash}`);
        await t.page.locator("#onboard #start-menu").click({ timeout: 30000 });
        assert.equal(await t.page.locator("#start-menu").getAttribute("aria-expanded"), "true");
        await t.page.locator("#onboard .onboard-about").click({ timeout: 30000 });
        await t.page.waitForURL(/acknowledgements\.html/);
        // and once that card is dismissed, the map's credits link it: the
        // credit's disc opens them, then "Sources and credits"
        await t.page.goto(`${SITE}/apps/global/${CATHEDRAL.hash}`);
        await t.page.locator("#onboard-dismiss").click({ timeout: 30000 });
        const link = t.page.locator("#credits-sources");
        if (!(await link.isVisible().catch(() => false))) await t.page.locator(".maplibregl-ctrl-attrib-button").click({ timeout: 10000 });
        await link.click({ timeout: 10000 });
        await t.page.waitForURL(/acknowledgements\.html/);
      }
      const text = await t.page.locator("main").innerText();
      assert.match(text, /Mission station data compiled by Robert D\. Woodberry/);
      assert.match(text, /used with the compiler's permission/);
      assert.doesNotMatch(text, /being agreed/);
      assert.match(text, /OpenStreetMap contributors/);
      assert.match(text, /Open Database Licence/);
      assert.match(text, /CC BY-NC-SA 4\.0/);
      for (const credit of await t.page.locator(".credit").all()) {
        assert.match(await credit.innerText(), /Licence:/, "every source names its licence");
      }
      const wide = await t.page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
      assert.ok(wide, "no sideways scroll");
      await t.page.screenshot({ path: join(OUT, `a3-sources-${engine}-${t.phone ? "phone" : "laptop"}.png`), fullPage: true });
      assert.deepEqual(quietErrors(t.errors), []);
      await t.ctx.close();
    });
  }

  // ---- a1 and a3: labels, and open counted apart from accepted -----------------
  test(`a1 and a3 (${engine}, laptop): the queue and the card show labels, never codes; "Open changes" counts open changes only`, { skip: skip || absent(engine) }, async () => {
    const coded = await proposeNew("kit-ra", [entry("worship_use", "in_use"), entry("denomination", "christian.anglican"), entry("tradition", "christian")], "");
    const t = await open(engine, LAPTOP);
    await signInAs(t.page, "kit-reviewer");
    const pane = await openQueue(t);
    await firstQueueItem(pane);
    // find the coded change by paging with N
    for (let i = 0; i < 400; i += 1) {
      if (await pane.locator(`.pow-change[data-serial="${coded.serial}"]`).count()) break;
      await t.page.keyboard.press("n");
      const pos = await pane.locator(".pow-queue-item > p.pow-muted").first().innerText();
      const m = /Item (\d+) of (\d+)/.exec(pos);
      if (m && m[1] === m[2]) break;
    }
    const item = pane.locator(`.pow-change[data-serial="${coded.serial}"]`);
    await item.waitFor({ timeout: 5000 });
    const shown = await item.innerText();
    assert.match(shown, /Worship use: In use/);
    assert.match(shown, /Denomination: Anglican/);
    assert.match(shown, /Tradition: Christian/);
    assert.doesNotMatch(await pane.innerText(), CODE_ON_SCREEN);
    await t.page.locator('.pow-queue [data-act="close-queue"]').click();
    // a3 on the cathedral's card: two open changes, then one accepted
    const placeKey = await t.page.evaluate(() => {
      const f = map.queryRenderedFeatures({ layers: ["pow-places-points"] }).find((x) => x.properties.name === "Wellington Cathedral of Saint Paul");
      return f ? `osm:${f.properties.id}` : null;
    });
    assert.ok(placeKey);
    const { version } = await as("kit-reviewer", "query", "placeChanges:forPlace", { placeKey });
    const one = await as("kit-ra", "mutation", "placeChanges:propose", { clientSubmissionId: `a3-${randomUUID().replace(/-/g, "")}`, placeKey, placeLabel: CATHEDRAL.name, baseVersion: version, basis: "https://example.org/a", proposal: [entry("denomination", nextDenomination())] });
    await as("kit-ra", "mutation", "placeChanges:propose", { clientSubmissionId: `a3-${randomUUID().replace(/-/g, "")}`, placeKey, placeLabel: CATHEDRAL.name, baseVersion: version, basis: "https://example.org/b", proposal: [entry("name", `Cathedral ${Date.now()}`)] });
    await as("kit-reviewer", "mutation", "placeChanges:decide", { serial: one.serial, outcome: "accepted", note: "" });
    const after = await as("kit-reviewer", "query", "placeChanges:forPlace", { placeKey });
    const openN = after.changes.filter((c) => c.state === "open").length;
    const accN = after.changes.filter((c) => c.state === "accepted").length;
    await t.page.reload();
    await t.page.waitForFunction(() => window.__DATAMAP_FIRST_IDLE__ === true && document.body.classList.contains("pow-signed-in"), null, { timeout: 45000 });
    await dismissNote(t.page);
    await t.page.waitForFunction((n) => map.queryRenderedFeatures({ layers: ["pow-places-points"] }).some((f) => f.properties.name === n), CATHEDRAL.name, { timeout: 45000 });
    const pt = await t.page.evaluate((n) => { const f = map.queryRenderedFeatures({ layers: ["pow-places-points"] }).find((x) => x.properties.name === n); const p = map.project(f.geometry.coordinates); const r = map.getCanvas().getBoundingClientRect(); return { x: p.x + r.left, y: p.y + r.top }; }, CATHEDRAL.name);
    await t.page.mouse.click(pt.x, pt.y);
    const card = t.page.locator(".place-card-popup");
    const head = card.locator('h3[data-count="open"]');
    await head.waitFor({ timeout: 30000 });
    assert.equal(await head.innerText(), `Open changes on this place (${openN})`);
    assert.equal(await card.locator('h3[data-count="accepted"]').innerText(), `Accepted, waiting for release (${accN})`);
    assert.doesNotMatch(await card.locator(".pow-panel").innerText(), CODE_ON_SCREEN);
    assert.deepEqual(quietErrors(t.errors), []);
    await t.ctx.close();
  });

  // ---- a2: the sample ------------------------------------------------------
  test(`a2 (${engine}, laptop): sample items have the map, Directions and Street View; Right and Wrong are the panel's buttons; the release says what came back`, { skip: skip || absent(engine) }, async () => {
    for (let i = 0; i < 2; i += 1) {
      const a = await proposeNew("kit-ra", [entry("tradition", "christian")], "");
      await as("kit-reviewer", "mutation", "placeChanges:decide", { serial: a.serial, outcome: "accepted", note: "" });
    }
    const t = await open(engine, LAPTOP);
    await signInAs(t.page, "kit-lead");
    const pane = await openQueue(t);
    await pane.locator('.pow-release [data-act="prepare"]').click({ timeout: 30000 });
    const items = pane.locator(".pow-sample > li");
    await items.first().waitFor({ timeout: 15000 });
    const n = await items.count();
    for (let i = 0; i < n; i += 1) {
      const li = items.nth(i);
      const links = await li.locator("a[data-link]").count();
      const none = await li.locator('[data-why="no-location"]').count();
      assert.ok(links === 3 || none === 1, "each sample item has its map links, or says why it has none");
      const right = li.locator(".pow-choice-right span");
      const style = await right.evaluate((el) => { const s = getComputedStyle(el); return { h: el.getBoundingClientRect().height, radius: s.borderTopLeftRadius, border: s.borderTopStyle }; });
      assert.ok(style.h >= 44, "Right is a 44 px control");
      assert.equal(style.border, "solid");
    }
    // one marked wrong, the rest right
    await items.nth(0).locator('input[value="wrong"]').check();
    for (let i = 1; i < n; i += 1) await items.nth(i).locator('input[value="right"]').check();
    const go = pane.locator('[data-act="release-batch"]');
    assert.match(await go.innerText(), /1 marked wrong returns to the queue/);
    await t.page.screenshot({ path: join(OUT, `a3-sample-${engine}-laptop.png`) });
    await go.click();
    const status = pane.locator(".pow-saved[data-released]");
    const why = pane.locator('[data-why="batch"]');
    await status.waitFor({ timeout: 20000 }).catch(async () => { throw new Error(`no release: ${await why.innerText()}`); });
    const released = Number(await status.getAttribute("data-released"));
    const returned = Number(await status.getAttribute("data-returned"));
    assert.match(await status.innerText(), new RegExp(`^Released ${released} changes?${returned ? `; ${returned} marked wrong returned to the queue` : ""}`));
    console.log(`a2 ${engine}: released ${released}, returned ${returned} (the backend's counts)`);
    assert.equal(returned, 1, "the one marked wrong is not released; it returns to the queue");
    assert.deepEqual(quietErrors(t.errors), []);
    await t.ctx.close();
  });

  // ---- a10: the keyboard-only loop at 375 px -----------------------------------
  test(`a10 (${engine}, 375 px): the loop by keyboard alone: Contribute, a case from the list, suggest a change, save; the reviewer opens the queue and accepts by key`, { skip: skip || absent(engine) }, async () => {
    const t = await open(engine, PHONE);
    await signInAs(t.page, "kit-ra");
    // every step is a key press on a focused control: Enter on Contribute,
    // Enter on a case in the list, the arrow key in the tradition, typing,
    // Enter on Save
    await t.page.locator("#contribute-go").focus();
    await t.page.keyboard.press("Enter");
    const caseButton = t.page.locator("#pow-no-location button").first();
    await caseButton.waitFor({ timeout: 15000 });
    await t.page.waitForTimeout(400);
    await caseButton.focus();
    await t.page.keyboard.press("Enter");
    const card = t.page.locator(".pow-candidate-popup").last();
    await card.locator(".pow-panel").waitFor({ timeout: 15000 });
    assert.equal(await t.page.locator("#contribute-panel").isVisible(), false, "the sheet gave way to the card");
    const cardBox = await card.boundingBox();
    assert.ok(cardBox.width <= 375, "the card fits the phone");
    const tradition = card.locator('select[name="tradition"]');
    await tradition.focus();
    // the arrow key moves through the traditions; one that is the place's
    // own already is said beside the field, so the next is taken
    for (let i = 0; i < 6; i += 1) {
      await t.page.keyboard.press("ArrowDown");
      const same = await card.locator('[data-same="tradition"]').isVisible();
      if (!same && (await tradition.inputValue())) break;
    }
    await card.locator('[name="reason:tradition"]').focus();
    await t.page.keyboard.type(`keyboard reason https://example.org/k/${Date.now()}`);
    await card.locator('button[type="submit"]').focus();
    await t.page.keyboard.press("Enter");
    const saved = card.locator(".pow-saved[data-serial]");
    await saved.waitFor({ timeout: 15000 }).catch(async () => { throw new Error(`not saved: ${await card.locator(".pow-error").allInnerTexts()}`); });
    const serial = Number(await saved.getAttribute("data-serial"));
    await t.ctx.close();
    const r = await open(engine, PHONE);
    await signInAs(r.page, "kit-reviewer");
    await r.page.locator("#contribute-go").focus();
    await r.page.keyboard.press("Enter");
    await r.page.locator("#pow-queue-open").waitFor({ timeout: 10000 });
    await r.page.waitForTimeout(400);
    await r.page.locator("#pow-queue-open").focus();
    await r.page.keyboard.press("Enter");
    const pane = r.page.locator(".pow-queue");
    await firstQueueItem(pane);
    for (let i = 0; i < 400 && !(await pane.locator(`.pow-change[data-serial="${serial}"]`).count()); i += 1) await r.page.keyboard.press("n");
    const item = pane.locator(`.pow-change[data-serial="${serial}"]`);
    await item.waitFor({ timeout: 5000 });
    assert.equal(await r.page.evaluate(() => document.activeElement?.classList.contains("pow-change")), true, "focus is on the item");
    const box = await pane.boundingBox();
    assert.ok(box.width <= 375);
    await r.page.keyboard.press("a");
    await pane.locator(`.pow-saved[data-decided="${serial}"]`).waitFor({ timeout: 10000 });
    await r.page.keyboard.press("Escape");
    assert.equal(await pane.count(), 0, "Esc closes the queue");
    assert.deepEqual(quietErrors(r.errors), []);
    await r.ctx.close();
  });

  // ---- a5: new places on the map ------------------------------------------------
  for (const [label, size] of [["laptop", LAPTOP], ["375 px", PHONE]]) {
    test(`a5 (${engine}, ${label}): a candidate's card opens its own change; once released, the new place is drawn for signed-in users with its tradition shape and its identifier`, { skip: skip || absent(engine) }, async () => {
      const r = await proposeNew("kit-ra", [entry("tradition", "buddhist", "Prayer flags and a shrine room")]);
      assert.match(String(r.place_key || ""), /^change:\d+$/, "a new place has its own key from proposal on");
      const t = await open(engine, size);
      await signInAs(t.page, "kit-ra", `#map=16/${r.location.lat}/${r.location.lon}`);
      const at = async (layer, key) => {
        await t.page.waitForFunction(([l, k]) => map.getLayer(l) && map.queryRenderedFeatures({ layers: [l] }).some((f) => f.properties.place_key === k), [layer, key], { timeout: 30000 });
        return t.page.evaluate((loc) => { const p = map.project([loc.lon, loc.lat]); const b = map.getCanvas().getBoundingClientRect(); return { x: p.x + b.left, y: p.y + b.top }; }, r.location);
      };
      let pt = await at("pow-candidates-shape", r.place_key);
      if (t.phone) await t.page.touchscreen.tap(pt.x, pt.y); else await t.page.mouse.click(pt.x, pt.y);
      const cand = t.page.locator(".pow-candidate-popup").last();
      await cand.locator(`.pow-change[data-serial="${r.serial}"]`).waitFor({ timeout: 15000 });
      await t.page.keyboard.press("Escape");
      // accepted by a reviewer, released by the lead
      await as("kit-reviewer", "mutation", "placeChanges:decide", { serial: r.serial, outcome: "accepted", note: "" });
      await as("kit-lead", "mutation", "placeChanges:release", { serial: r.serial, note: "" });
      await t.page.reload();
      await t.page.waitForFunction(() => window.__DATAMAP_FIRST_IDLE__ === true && document.body.classList.contains("pow-signed-in"), null, { timeout: 45000 });
      await dismissNote(t.page);
      pt = await at("pow-released-shape", r.place_key);
      const icon = await t.page.evaluate((k) => map.queryRenderedFeatures({ layers: ["pow-released-shape"] }).find((f) => f.properties.place_key === k).properties.icon, r.place_key);
      assert.equal(icon, "trad-shape-buddhist", "drawn with its tradition's shape");
      if (t.phone) await t.page.touchscreen.tap(pt.x, pt.y); else await t.page.mouse.click(pt.x, pt.y);
      const card = t.page.locator(".pow-released-popup");
      await card.waitFor({ timeout: 15000 });
      assert.match(await card.locator(".pow-candidate-line").textContent(), /Released [A-Z]{2}-\d{2}-\d{2}-\d{5}/);
      assert.match(await card.innerText(), /Buddhist/);
      await t.page.screenshot({ path: join(OUT, `a3-released-${engine}-${t.phone ? "phone" : "laptop"}.png`) });
      assert.deepEqual(quietErrors(t.errors), []);
      await t.ctx.close();
    });

    // ---- a7: the contributor's own counts ---------------------------------------
    test(`a7 (${engine}, ${label}): the Contribute panel shows the signed-in contributor's own counts with denominators, the backend's`, { skip: skip || absent(engine) }, async () => {
      const t = await open(engine, size);
      await signInAs(t.page, "kit-ra");
      await openContribute(t);
      const box = t.page.locator("#pow-account .pow-counts");
      await box.waitFor({ timeout: 15000 });
      const shown = JSON.parse(await box.getAttribute("data-counts"));
      const { contributors } = await as("kit-ra", "query", "placeChanges:contributorCounts", { mine: true });
      assert.equal(contributors.length, 1, "a contributor reads their own row only");
      const row = contributors[0];
      assert.equal(shown.proposed, row.proposed);
      assert.equal(shown.accepted, row.accepted);
      assert.equal(shown.decided, row.decided ?? row.accepted + row.declined);
      assert.match(await box.innerText(), new RegExp(`${row.accepted} accepted of ${shown.decided} decided`));
      assert.deepEqual(quietErrors(t.errors), []);
      await t.ctx.close();
    });
  }

  // ---- a6: the lead's lane-3 screen ---------------------------------------------
  test(`a6 (${engine}, laptop): lane 3 is decided one by one: a reviewer sees why and no controls; the lead sees the exact point, releases one at a generalised location and withholds another, each with a reason`, { skip: skip || absent(engine) }, async () => {
    const one = await proposeNew("kit-ra", [entry("tradition", "christian", "Meets in a private residence on Sundays")]);
    const two = await proposeNew("kit-ra", [entry("tradition", "christian", "Home group in a private residence")]);
    // read on the place itself: on a shared backend the queue's first page
    // need not hold a change just proposed
    for (const s of [one.serial, two.serial]) assert.equal((await as("kit-lead", "query", "placeChanges:forPlace", { placeKey: `change:${s}` })).changes.find((c) => c.serial === s)?.lane, 3, "a private residence is lane 3");
    // one item per press: each press waits for the next item before the
    // next, so presses made while a page loads cannot carry past the change
    // (on a shared backend lane 3 runs to several pages)
    const find = async (pane, page, serial) => {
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
    };
    const rv = await open(engine, LAPTOP);
    await signInAs(rv.page, "kit-reviewer");
    const rpane = await openQueue(rv);
    const ritem = await find(rpane, rv.page, one.serial);
    assert.match(await ritem.locator('[data-why="lane3"]').innerText(), /The lead decides this change on its own/);
    assert.equal(await ritem.locator('[data-act="lane3-release"], [data-act="accept"]').count(), 0, "no release or accept for a reviewer in lane 3");
    await rv.ctx.close();
    const t = await open(engine, LAPTOP);
    await signInAs(t.page, "kit-lead");
    const pane = await openQueue(t);
    let item = await find(pane, t.page, one.serial);
    assert.match(await item.locator("[data-exact]").innerText(), /Exact point, shown to you only/);
    await item.locator('input[value="10km"]').check();
    await item.locator('input[name="lane3-reason"]').fill("A congregation that meets in a home: shown at about 10 km");
    await item.locator('[data-act="lane3-release"]').click();
    const status = pane.locator(".pow-saved");
    await t.page.waitForFunction((s) => (document.querySelector(".pow-queue .pow-saved")?.textContent || "").includes(`change ${s}`), one.serial, { timeout: 15000 });
    assert.match(await status.innerText(), new RegExp(`^Released: 1 change \\(change ${one.serial}\\) at about 10 km`));
    item = await find(pane, t.page, two.serial);
    await item.locator('input[name="lane3-reason"]').fill("A home: withheld until the family agrees");
    await item.locator('[data-act="lane3-withhold"]').click();
    await t.page.waitForFunction((s) => (document.querySelector(".pow-queue .pow-saved")?.textContent || "").includes(`change ${s}`), two.serial, { timeout: 15000 });
    assert.match(await status.innerText(), new RegExp(`^Withheld: 1 change \\(change ${two.serial}\\)`));
    const { places } = await as("kit-ra", "query", "placeChanges:releasedPlaces", {});
    const placed = places.find((p) => p.place_key === one.place_key);
    assert.ok(placed, "the released lane-3 place is in the overlay");
    assert.equal(placed.location.lat, Number(one.location.lat.toFixed(1)), "shown at its generalised location only");
    assert.ok(!places.some((p) => p.place_key === two.place_key), "the withheld one is not");
    await t.page.screenshot({ path: join(OUT, `a3-lane3-${engine}-laptop.png`) });
    assert.deepEqual(quietErrors(t.errors), []);
    await t.ctx.close();
  });

  // ---- r6: no restore offered on a place shown at a generalised location ----------
  test(`r6 (${engine}, laptop): on a place released at a generalised location, a contributor's card offers no restore and says a reviewer handles corrections`, { skip: skip || absent(engine) }, async () => {
    const r = await proposeNew("kit-ra", [entry("tradition", "christian", "Meets in a private residence on Sundays")]);
    await as("kit-lead", "mutation", "placeChanges:decideLane3", { serial: r.serial, action: "release", precision: "1km", reason: "a home congregation, shown at about 1 km" });
    const { places } = await as("kit-ra", "query", "placeChanges:releasedPlaces", {});
    const placed = places.find((p) => p.place_key === r.place_key);
    assert.ok(placed, "the released place is in the overlay");
    const t = await open(engine, LAPTOP);
    await signInAs(t.page, "kit-ra", `#map=16/${placed.location.lat}/${placed.location.lon}`);
    await t.page.waitForFunction((k) => map.getLayer("pow-released-shape") && map.queryRenderedFeatures({ layers: ["pow-released-shape"] }).some((f) => f.properties.place_key === k), r.place_key, { timeout: 30000 });
    const pt = await t.page.evaluate((loc) => { const p = map.project([loc.lon, loc.lat]); const b = map.getCanvas().getBoundingClientRect(); return { x: p.x + b.left, y: p.y + b.top }; }, placed.location);
    await t.page.mouse.click(pt.x, pt.y);
    const item = t.page.locator(`.pow-released-popup .pow-change[data-serial="${r.serial}"]`);
    await item.waitFor({ state: "attached", timeout: 15000 });
    assert.equal(await item.locator('[data-act="correct"]').count(), 0, "no restore is offered");
    assert.match(await item.locator('[data-why="correct"]').textContent(), /A reviewer handles corrections to this place/);
    assert.deepEqual(quietErrors(t.errors), []);
    await t.ctx.close();
  });

  // ---- a3: the queue pages, with exact counts -----------------------------------
  test(`a3 (${engine}, laptop): the queue's counts are the backend's exact counts and N reads past the first page`, { skip: skip || absent(engine), timeout: 240000 }, async () => {
    const before = await as("kit-reviewer", "query", "placeChanges:queue", { state: "open", lane: 1 });
    // unnamed: a typed name sends a new place to lane 2 (round 5, b1)
    for (let i = Number(before.counts.open[1]); i < 60; i += 1) await proposeNew("kit-ra", [entry("tradition", "christian")], "");
    const now = await as("kit-reviewer", "query", "placeChanges:queue", { state: "open", lane: 1 });
    const exact = Number(now.counts.open[1]);
    assert.ok(exact >= 60);
    const t = await open(engine, LAPTOP);
    await signInAs(t.page, "kit-reviewer");
    const pane = await openQueue(t);
    await pane.locator('[data-lane="1"]').click({ timeout: 30000 });
    assert.match(await pane.locator('[data-lane="1"]').innerText(), new RegExp(`\\(${exact}\\)$`));
    const pos = pane.locator(".pow-queue-item > p.pow-muted").first();
    assert.match(await pos.innerText(), new RegExp(`^Item 1 of ${exact} `));
    for (let i = 0; i < 55; i += 1) await t.page.keyboard.press("n");
    await t.page.waitForFunction(() => /^Item 56 of /.test(document.querySelector(".pow-queue-item > p.pow-muted")?.textContent || ""), null, { timeout: 10000 });
    assert.deepEqual(quietErrors(t.errors), []);
    await t.ctx.close();
  });
}
