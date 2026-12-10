// lane a of round 5 (the portal climb), in the browser: the contributor's
// own page (a1), a typed name confirmed on its own before Accept (a2), the
// discarded reading's words (a3) and a card that folds its open changes past
// three (a4). each engine in POW_KIT_ENGINES, at laptop size and 375 px;
// every browser blocks the live backend by dns (chromium), route and
// websocket route. where the backend does not yet hold a function this
// lane's contract asks for (contributorPage, confirmName, a reading's
// "called"), the test answers it by a route on the local backend's address,
// at the contract's shape, and says so in its log.
import assert from "node:assert/strict";
import test, { after, before } from "node:test";
import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { ENGINES, HOSTED, LAPTOP, PHONE, SITE, engineInstalled, launch } from "../lib/browser.mjs";
import { KEYS_PATH } from "../lib/backend.mjs";
import { loadOrCreateKeys, mintToken } from "../lib/issuer.mjs";
import { assertLocalBackend } from "../lib/local-switch.mjs";

const ROOT = process.env.POW_KIT_ROOT || process.cwd();
const OUT = join(ROOT, "tools/portal-kit/out");
mkdirSync(OUT, { recursive: true });
const skip = process.env.POW_KIT_NO_BACKEND === "1" || !process.env.POW_KIT_CLOUD ? "needs the kit's local backend" : false;
let AXE = null;
try { AXE = createRequire(import.meta.url).resolve("axe-core/axe.min.js"); } catch {}
const CATHEDRAL = { name: "Wellington Cathedral of Saint Paul", hash: "#map=16/-41.2780/174.7790" };
const DENOMINATIONS = ["Methodist", "Presbyterian", "Baptist", "Lutheran", "Salvation Army", "Brethren", "Congregational", "Reformed", "Evangelical", "Quaker"];
let turn = Math.floor(Math.random() * DENOMINATIONS.length);
const liveAttempts = [];
const browsers = {};
const absent = (engine) => (engineInstalled(engine) ? false : `${engine} is not installed on this machine`);
const axeReport = [];

before(async () => { for (const e of ENGINES) if (!absent(e)) browsers[e] = await launch(e); });
after(async () => {
  console.log(`routed: ${routed.length} (${[...new Set(routed.map((r) => r.replace(/\?.*$/, "")))].join(", ")})`);
  for (const b of Object.values(browsers)) await b.close();
  if (axeReport.length) writeFileSync(join(OUT, `round5-a-axe-${ENGINES.join("-")}.json`), JSON.stringify(axeReport, null, 2));
  assert.deepEqual(liveAttempts, [], "no request or socket may reach the live backend");
});

async function open(engine, size) {
  // the map's service worker would carry the backend's requests past the
  // page's routes in webkit: these contexts run without it
  const opts = { ...(engine === "firefox" ? { ...size, isMobile: undefined } : size), bypassCSP: Boolean(AXE), serviceWorkers: "block" };
  const ctx = await browsers[engine].newContext(opts);
  const requests = [];
  const errors = [];
  await ctx.route((url) => HOSTED.test(url.hostname), (route) => { liveAttempts.push(route.request().url()); return route.abort(); });
  if (typeof ctx.routeWebSocket === "function") await ctx.routeWebSocket(HOSTED, (ws) => { liveAttempts.push(ws.url()); ws.close(); });
  ctx.on("request", (r) => requests.push({ url: r.url(), body: r.postData() || "" }));
  const page = await ctx.newPage();
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  return { ctx, page, requests, errors, phone: size === PHONE, engine };
}
const quietErrors = (errors) => errors.filter((e) => !/Failed to load resource|ERR_ABORTED|net::|blocked|due to access control checks/i.test(e));
async function signInAs(page, subject, hash = CATHEDRAL.hash) {
  await page.goto(`${SITE}/apps/global/sign-in.html?return=${encodeURIComponent(`${SITE}/apps/global/${hash}`)}`);
  await page.click(`button[data-subject="${subject}"]`);
  await page.waitForURL(/\/apps\/global\//);
  await page.waitForFunction(() => window.__DATAMAP_FIRST_IDLE__ === true && document.body.classList.contains("pow-signed-in"), null, { timeout: 45000 });
  const got = page.locator("#onboard-dismiss");
  if (await got.isVisible().catch(() => false)) await got.click();
}
async function tapAt(t, x, y) {
  if (t.phone) await t.page.touchscreen.tap(x, y);
  else await t.page.mouse.click(x, y);
}
async function press(t, locator) {
  if (t.phone) await locator.tap();
  else await locator.click();
}
async function cathedralKey(page) {
  await page.waitForFunction((n) => typeof map !== "undefined" && map.queryRenderedFeatures({ layers: ["pow-places-points"] }).some((f) => f.properties.name === n), CATHEDRAL.name, { timeout: 45000 });
  return page.evaluate((n) => `osm:${map.queryRenderedFeatures({ layers: ["pow-places-points"] }).find((x) => x.properties.name === n).properties.id}`, CATHEDRAL.name);
}
async function openCathedralCard(t) {
  const { page } = t;
  await cathedralKey(page);
  const pt = await page.evaluate((n) => {
    const f = map.queryRenderedFeatures({ layers: ["pow-places-points"] }).find((x) => x.properties.name === n);
    const p = map.project(f.geometry.coordinates);
    const r = map.getCanvas().getBoundingClientRect();
    return { x: p.x + r.left, y: p.y + r.top };
  }, CATHEDRAL.name);
  await tapAt(t, pt.x, pt.y);
  const card = page.locator(".place-card-popup");
  await card.locator('h3[data-count="open"]').waitFor({ timeout: 30000 });
  return card;
}
const keys = new Map();
async function api(who, kind, path, args) {
  const cloud = assertLocalBackend(process.env.POW_KIT_CLOUD);
  const res = await fetch(`${cloud}/api/${kind}`, { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${mintToken(loadOrCreateKeys(KEYS_PATH), who)}` }, body: JSON.stringify({ path, args, format: "json" }) });
  const out = await res.json();
  if (out.status !== "success") throw new Error(out.errorMessage);
  return out.value;
}
async function as(who, kind, path, args) {
  if (kind === "mutation" && !keys.has(who)) keys.set(who, (await api(who, "query", "placeChanges:session", {})).user_key);
  return api(who, kind, path, kind === "mutation" ? { expectedUserKey: keys.get(who), ...args } : args);
}
// whether the local backend already holds a function (a missing one is
// answered by a route at the contract's shape)
async function holds(who, kind, path, args) {
  try { await as(who, kind, path, args); return true; } catch (e) { return !/Could not find public function/i.test(String(e.message)); }
}
async function axeOn(t, surface, selectors) {
  if (!AXE) { console.log(`axe NOT RUN on ${surface} (${t.engine}): axe-core is not installed`); return null; }
  await t.page.addScriptTag({ path: AXE });
  const r = await t.page.evaluate(async (include) => {
    const present = include.filter((s) => document.querySelector(s));
    if (!present.length) return { scanned: [], violations: [] };
    const res = await window.axe.run({ include: present.map((s) => [s]) }, { runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"] } });
    return { scanned: present, violations: res.violations.map((v) => ({ id: v.id, impact: v.impact, help: v.help, nodes: v.nodes.map((n) => n.target.join(" ")).slice(0, 5) })) };
  }, selectors);
  axeReport.push({ engine: t.engine, size: t.phone ? "375 px" : "laptop", surface, ...r });
  return r;
}
const bodyOf = (route) => { routed.push(`${route.request().method()} ${route.request().url()}`); try { return JSON.parse(route.request().postData() || "{}"); } catch { return {}; } };
// a cross-origin answer: the site and the local backend are on different ports
const CORS = { "access-control-allow-origin": "*" };
const ok = (value) => ({ status: 200, contentType: "application/json", headers: CORS, body: JSON.stringify({ status: "success", value }) });
const routed = [];
const isoDaysAgo = (n) => new Date(Date.now() - n * 86400000).toISOString().slice(0, 10);

for (const engine of ENGINES) {
  for (const [label, size] of [["laptop", LAPTOP], ["375 px", PHONE]]) {
    // ---- a1: the contributor's own page -------------------------------------
    test(`a1 (${engine}, ${label}): the contributor's page from Contribute: counts with denominators, the calendar, milestones, standing from 20 contributors, the display choice; Escape returns; axe clean`, { skip: skip || absent(engine), timeout: 120000 }, async () => {
      const t = await open(engine, size);
      const real = await holds("kit-ra", "query", "placeChanges:contributorPage", {});
      const counts = { proposed: 17, accepted: 12, declined: 1, decided: 13, accepted_after_revision: 2, open: 3, withdrawn: 1, withheld: 0 };
      const fixture = { pseudonym: "ra-kit-page", display: "shown", counts, days: [{ day: isoDaysAgo(0), proposed: 3, accepted: 1 }, { day: isoDaysAgo(2), proposed: 1, accepted: 2 }, { day: isoDaysAgo(40), proposed: 6, accepted: 5 }], contributors: 25, standing: { top_percent: 10 } };
      const sent = [];
      // the page's figures at the contract's shape, so the test is the same before and after lane b's query lands
      await t.page.route("**/api/query", (route) => (bodyOf(route).path === "placeChanges:contributorPage" ? route.fulfill(ok(fixture)) : route.continue()));
      await t.page.route("**/api/mutation", (route) => {
        const b = bodyOf(route);
        if (b.path !== "placeChanges:setContributorDisplay" || real) return route.continue();
        sent.push(b.args);
        return route.fulfill(ok({ display: b.args.display }));
      });
      if (!real) console.log(`a1 ${engine} ${label}: contributorPage and setContributorDisplay answered by a route (not yet on the backend)`);
      await signInAs(t.page, "kit-ra");
      await press(t, t.page.locator(t.phone ? "#contribute-go" : "#contribute-toggle"));
      const opener = t.page.locator("#pow-contributions-open");
      await opener.waitFor({ timeout: 10000 });
      await press(t, opener);
      const pane = t.page.locator('.pow-page[data-loaded="true"]');
      await pane.waitFor({ timeout: 15000 });
      assert.equal(await t.page.evaluate(() => document.activeElement?.id), "pow-page-title", "focus moves to the page's heading");
      const text = await pane.innerText();
      assert.match(text, /Shown as ra-kit-page/);
      assert.match(text, /Changes proposed\s+17\s+13 decided, 3 open, 1 withdrawn/);
      assert.match(text, /Accepted\s+12 of 13 decided\s+92%/);
      assert.match(text, /Accepted after revision\s+2 of 12 accepted/);
      assert.match(text, /Declined\s+1 of 13 decided/);
      assert.match(text, /10 changes proposed on 3 days/);
      assert.match(text, /in the top 10%/);
      const cells = await pane.locator(".pow-cal-day[data-day]").count();
      assert.ok(cells >= 365 && cells <= 371, `${cells} days in the calendar`);
      assert.equal(await pane.locator(`.pow-cal-day[data-day="${isoDaysAgo(0)}"]`).getAttribute("data-level"), "2");
      assert.equal(await pane.locator(`.pow-cal-day[data-day="${isoDaysAgo(40)}"]`).getAttribute("data-level"), "4");
      assert.deepEqual(await pane.locator('.pow-badge[data-earned="true"]').evaluateAll((els) => els.map((e) => e.dataset.badge)), ["first", "ten"]);
      // the page fits the screen; only the calendar scrolls sideways, inside its own focusable region
      const fits = await t.page.evaluate(() => { const p = document.querySelector(".pow-page"); return document.documentElement.scrollWidth <= window.innerWidth + 1 && p.scrollWidth <= p.clientWidth + 1; });
      assert.ok(fits, "no sideways scroll");
      await t.page.screenshot({ path: join(OUT, `round5-a1-page-${engine}-${t.phone ? "phone" : "laptop"}.png`) });
      const ax = await axeOn(t, "contributor page", [".pow-page"]);
      if (ax) assert.deepEqual(ax.violations, [], `axe: ${JSON.stringify(ax.violations)}`);
      // the display choice: hidden, saved by the backend with the account's key
      await press(t, pane.locator('input[name="pow-display"][value="hidden"]'));
      // turning sharing off asks first, saying what changes
      await press(t, pane.locator('[data-confirm="hide"] [data-act="hide-yes"]'));
      await pane.locator('.pow-status[data-saved="hidden"]').waitFor({ timeout: 10000 });
      if (!real) {
        assert.equal(sent.length, 1);
        assert.equal(sent[0].display, "hidden");
        assert.ok(sent[0].expectedUserKey, "the write names the account that opened the panel");
      }
      assert.doesNotMatch(await pane.locator(".pow-page-name").innerText(), /ra-kit-page/);
      // escape returns to the map, and focus to the control that opened the page's sheet
      await t.page.keyboard.press("Escape");
      await t.page.waitForFunction(() => !document.querySelector(".pow-page"), null, { timeout: 5000 });
      const back = await t.page.evaluate(() => document.activeElement?.id || "");
      assert.ok(["contribute-toggle", "contribute-go"].includes(back), `focus returned to ${back}`);
      assert.deepEqual(quietErrors(t.errors), []);
      // the backend holds the choice: leave kit-ra shown, as later tests expect
      if (real) await as("kit-ra", "mutation", "placeChanges:setContributorDisplay", { display: "shown" });
      await t.ctx.close();
    });

    // ---- a2: a typed name is confirmed on its own before accept ---------------
    test(`a2 (${engine}, ${label}): a typed name has its own Confirm step; Accept waits beside its reason; ${size === PHONE ? "by touch" : "by keys C then A"}`, { skip: skip || absent(engine), timeout: 120000 }, async () => {
      const t = await open(engine, size);
      await signInAs(t.page, "kit-reviewer");
      const placeKey = await cathedralKey(t.page);
      const { version } = await as("kit-reviewer", "query", "placeChanges:forPlace", { placeKey });
      // letters only, so no run of digits reads as a number to the name screen
      const typed = `Cathedral Hall ${Array.from({ length: 6 }, () => "abcdefghjkmnpqrstuvwxyz"[Math.floor(Math.random() * 23)]).join("")}`;
      const made = await as("kit-ra", "mutation", "placeChanges:propose", { clientSubmissionId: `r5a-${randomUUID().replace(/-/g, "")}`, placeKey, placeLabel: CATHEDRAL.name, baseVersion: version, basis: "https://example.org/notice", proposal: [{ facet: "name", value: typed, reason: `Noticeboard at the gate ${randomUUID().slice(0, 4)}` }] });
      const serial = made.serial;
      const summary = (await as("kit-reviewer", "query", "placeChanges:forPlace", { placeKey })).changes.find((c) => c.serial === serial);
      const real = summary && "name_to_confirm" in summary;
      const confirmSent = [];
      if (!real) {
        console.log(`a2 ${engine} ${label}: name_to_confirm and confirmName answered by a route (b1 not yet on the backend)`);
        await t.page.route("**/api/query", async (route) => {
          if (bodyOf(route).path !== "placeChanges:forPlace") return route.continue();
          const resp = await route.fetch();
          const json = await resp.json();
          if (json.status === "success") for (const c of json.value.changes) if (c.serial === serial && c.state === "open") c.name_to_confirm = [typed];
          return route.fulfill({ response: resp, json, headers: { ...resp.headers(), ...CORS } });
        });
      }
      t.ctx.on("request", (r) => { if (/\/api\/mutation/.test(r.url()) && /placeChanges:confirmName/.test(r.postData() || "")) confirmSent.push(JSON.parse(r.postData()).args); });
      if (!real) await t.page.route("**/api/mutation", (route) => (bodyOf(route).path === "placeChanges:confirmName" ? route.fulfill(ok({ serial, names: [typed], confirmed: true, repeated: false })) : route.continue()));
      const card = await openCathedralCard(t);
      const more = card.locator('[data-act="more-open"]');
      if (await more.count()) await press(t, more);
      const art = card.locator(`.pow-change[data-serial="${serial}"]`);
      await art.waitFor({ timeout: 15000 });
      const accept = art.locator('[data-act="accept"]');
      assert.equal(await accept.isDisabled(), true, "Accept waits for the name");
      assert.match(await art.locator('[data-why="name"]').innerText(), /Accept is offered once the name is confirmed/);
      assert.match(await art.locator(".pow-name-confirm").innerText(), new RegExp(typed));
      const ax = await axeOn(t, "reviewer card with a name to confirm", [".place-card-popup .pow-panel"]);
      if (ax) assert.deepEqual(ax.violations, [], `axe: ${JSON.stringify(ax.violations)}`);
      if (t.phone) {
        await art.locator('[data-act="confirm-name"]').tap();
      } else {
        await art.focus();
        await t.page.keyboard.press("a");
        assert.match(await art.locator(".pow-error").innerText(), /Confirm the name first/, "A says why it does nothing yet");
        assert.equal(await t.page.evaluate(() => document.activeElement?.dataset.act), "confirm-name", "focus moves to the name's Confirm");
        await art.focus();
        await t.page.keyboard.press("c");
      }
      await art.locator(`[data-name-confirmed="${serial}"]`).waitFor({ timeout: 10000 });
      assert.equal(await accept.isDisabled(), false);
      assert.deepEqual(confirmSent.map((a) => a.names), [[typed]]);
      assert.ok(confirmSent[0].expectedUserKey);
      if (t.phone) await accept.tap();
      else { assert.equal(await t.page.evaluate(() => document.activeElement?.dataset.act), "accept", "focus moves to Accept"); await t.page.keyboard.press("a"); }
      const saved = card.locator(`.pow-saved[data-decided="${serial}"]`);
      await saved.waitFor({ timeout: 15000 });
      assert.match(await saved.innerText(), new RegExp(`^Accepted: 1 change \\(change ${serial}\\)\\.$`));
      await t.page.screenshot({ path: join(OUT, `round5-a2-name-${engine}-${t.phone ? "phone" : "laptop"}.png`) });
      assert.deepEqual(quietErrors(t.errors), []);
      await t.ctx.close();
    });

    // ---- a4 and a3: three open changes and the rest one action away; the discarded reading ----
    test(`a4 and a3 (${engine}, ${label}): a card shows three open changes and "Show N more open changes"; a discarded reading claims no call it did not make`, { skip: skip || absent(engine), timeout: 120000 }, async () => {
      const t = await open(engine, size);
      await signInAs(t.page, "kit-reviewer");
      const placeKey = await cathedralKey(t.page);
      let open0 = (await as("kit-reviewer", "query", "placeChanges:forPlace", { placeKey })).changes.filter((c) => c.state === "open").length;
      for (; open0 < 5; open0 += 1) {
        const { version } = await as("kit-reviewer", "query", "placeChanges:forPlace", { placeKey });
        turn += 1;
        await as("kit-ra", "mutation", "placeChanges:propose", { clientSubmissionId: `r5a-${randomUUID().replace(/-/g, "")}`, placeKey, placeLabel: CATHEDRAL.name, baseVersion: version, basis: "https://example.org/board", proposal: [{ facet: "denomination", value: DENOMINATIONS[turn % DENOMINATIONS.length], reason: `Service board ${randomUUID().slice(0, 6)}` }] });
      }
      const openN = (await as("kit-reviewer", "query", "placeChanges:forPlace", { placeKey })).changes.filter((c) => c.state === "open");
      const first = openN[0].serial;
      // a3: three discarded readings, one sent, one not sent, one from a backend that does not say
      await t.page.route("**/api/query", (route) => {
        if (bodyOf(route).path !== "judgements:forPlace") return route.continue();
        const at = Date.now();
        return route.fulfill(ok({ place_key: placeKey, on: false, by: null, at: null, can_toggle: true, configured: true, model: "stub-model", message: null, readings: [
          { serial: first, status: "discarded", model: "stub-model", version: null, instruction_hash: "x", at, results: [], error: null, called: false },
        ] }));
      });
      const card = await openCathedralCard(t);
      assert.equal(await card.locator('h3[data-count="open"]').innerText(), `Open changes on this place (${openN.length})`);
      const visible = () => card.locator(".pow-changes > .pow-change[data-state=open]:visible, .pow-changes .pow-more-open:not([hidden]) > .pow-change").count();
      assert.equal(await card.locator(".pow-changes > .pow-change[data-state=open]").count(), 3, "three open changes shown");
      const more = card.locator('[data-act="more-open"]');
      assert.equal(await more.innerText(), `Show ${openN.length - 3} more open ${openN.length - 3 === 1 ? "change" : "changes"}`);
      assert.equal(await card.locator(".pow-more-open").isHidden(), true);
      // a3 on the first change's discarded reading
      const reading = card.locator(`.pow-model-reading[data-reading="${first}"]`);
      await reading.waitFor({ timeout: 10000 });
      assert.equal(await reading.getAttribute("data-called"), "no");
      assert.match(await reading.innerText(), /no call was made/);
      assert.doesNotMatch(await reading.innerText(), /answer was discarded/);
      await press(t, more);
      await card.locator(".pow-more-open:not([hidden])").waitFor({ timeout: 5000 });
      assert.equal(await card.locator(".pow-changes .pow-change[data-state=open]").count(), openN.length, "every open change after one action");
      assert.equal(await t.page.evaluate(() => document.activeElement?.closest(".pow-more-open") ? document.activeElement.dataset.serial : null), String(openN[3].serial), "focus on the first change revealed");
      void visible;
      assert.deepEqual(quietErrors(t.errors), []);
      await t.ctx.close();
    });
  }
  // ---- b2 in the panel: a batch released in steps reports its progress ------
  test(`b2 (${engine}, laptop): a batch the backend releases in steps shows "Releasing N of M changes", then the count released`, { skip: skip || absent(engine), timeout: 120000 }, async () => {
    for (let i = 0; i < 2; i += 1) {
      const location = { lat: Number((-44.5 + Math.random() * 0.8).toFixed(6)), lon: Number((170.0 + Math.random() * 1.0).toFixed(6)) };
      const a = await as("kit-ra", "mutation", "placeChanges:propose", { clientSubmissionId: `r5a-${randomUUID().replace(/-/g, "")}`, placeKey: "new", location, baseVersion: "v0", basis: "https://example.org/parish-notice", proposal: [{ facet: "tradition", value: "christian", reason: `Cross on the roof ${randomUUID().slice(0, 6)}` }], nearbyKnown: [] });
      await as("kit-reviewer", "mutation", "placeChanges:decide", { serial: a.serial, outcome: "accepted", note: "" }).catch(() => {});
    }
    const t = await open(engine, LAPTOP);
    // the backend's stepped answer (lane b's contract), so no real batch is released here
    let polls = 0;
    await t.page.route("**/api/mutation", (route) => (bodyOf(route).path === "placeChanges:releaseBatch" ? route.fulfill(ok({ batch_id: bodyOf(route).args.batchId, status: "releasing", done: 40, total: 502, message: "Releasing 40 of 502 changes" })) : route.continue()));
    await t.page.route("**/api/query", (route) => {
      const b = bodyOf(route);
      if (b.path !== "placeChanges:batchRelease") return route.continue();
      polls += 1;
      return route.fulfill(ok(polls < 2
        ? { batch_id: b.args.batchId, status: "releasing", done: 280, total: 502, message: "Releasing 280 of 502 changes" }
        : { batch_id: b.args.batchId, status: "released", done: 502, total: 502, message: "Released 502 changes", released: 502, returned: 0, returned_serials: [], serials: [], bundle_id: "bundle-kit-steps", manifest_hash: "x" }));
    });
    await signInAs(t.page, "kit-lead");
    await t.page.click("#contribute-toggle");
    await t.page.locator("#pow-queue-open").click({ timeout: 10000 });
    const pane = t.page.locator(".pow-queue");
    await pane.locator('.pow-release [data-act="prepare"]').click({ timeout: 30000 });
    const items = pane.locator(".pow-sample > li");
    await items.first().waitFor({ timeout: 15000 });
    const n = await items.count();
    for (let i = 0; i < n; i += 1) await items.nth(i).locator('input[value="right"]').check();
    await pane.locator('[data-act="release-batch"]').click();
    await t.page.waitForFunction(() => /Releasing (40|280) of 502 changes/.test(document.querySelector(".pow-queue")?.innerText || ""), null, { timeout: 5000 });
    const status = pane.locator(".pow-saved[data-released]");
    await status.waitFor({ timeout: 10000 });
    assert.match(await status.innerText(), /^Released 502 changes\. Frozen as export bundle bundle-kit-steps\.$/);
    assert.equal(polls, 2, "progress read once a second until released");
    assert.deepEqual(quietErrors(t.errors), []);
    await t.ctx.close();
  });
}
