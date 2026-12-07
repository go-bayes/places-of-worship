// lane m of round 4 (the portal climb): the model toggle on a place's card.
// a reviewer turns model judging on for one place in one action, sees the
// stub model's judgement shown apart from the rules' with the model's name
// and version, and turns it off again by keyboard (m1, m4); an ra is offered
// no toggle (m1). laptop and 375 px, each engine in POW_KIT_ENGINES; every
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
import { STUB_MODEL, STUB_VERSION } from "../lib/model-stub.mjs";
import { confirmingCall } from "../lib/names.mjs";

const ROOT = process.env.POW_KIT_ROOT || process.cwd();
const OUT = join(ROOT, "tools/portal-kit/out");
mkdirSync(OUT, { recursive: true });
const skip = process.env.POW_KIT_NO_BACKEND === "1" || !process.env.POW_KIT_CLOUD ? "needs the kit's local backend" : !process.env.POW_KIT_MODEL_STUB ? "needs the kit's stub model" : false;
const CATHEDRAL = { name: "Wellington Cathedral of Saint Paul", hash: "#map=16/-41.2780/174.7790" };
const liveAttempts = [];
const browsers = {};
const absent = (engine) => (engineInstalled(engine) ? false : `${engine} is not installed on this machine`);

before(async () => { for (const e of ENGINES) if (!absent(e)) browsers[e] = await launch(e); });
after(async () => {
  for (const b of Object.values(browsers)) await b.close();
  assert.deepEqual(liveAttempts, [], "no request or socket may reach the live backend");
});

async function open(engine, size) {
  const opts = engine === "firefox" ? { ...size, isMobile: undefined } : size;
  const ctx = await browsers[engine].newContext(opts);
  const errors = [];
  await ctx.route((url) => HOSTED.test(url.hostname), (route) => { liveAttempts.push(route.request().url()); return route.abort(); });
  if (typeof ctx.routeWebSocket === "function") await ctx.routeWebSocket(HOSTED, (ws) => { liveAttempts.push(ws.url()); ws.close(); });
  const page = await ctx.newPage();
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  return { ctx, page, errors };
}
const quietErrors = (errors) => errors.filter((e) => !/Failed to load resource|ERR_ABORTED|net::|blocked|due to access control checks/i.test(e));

async function signInAs(page, subject) {
  await page.goto(`${SITE}/apps/global/sign-in.html?return=${encodeURIComponent(`${SITE}/apps/global/${CATHEDRAL.hash}`)}`);
  await page.click(`button[data-subject="${subject}"]`);
  await page.waitForURL(/\/apps\/global\//);
  await page.waitForFunction(() => window.__DATAMAP_FIRST_IDLE__ === true && document.body.classList.contains("pow-signed-in"), null, { timeout: 45000 });
  const note = page.locator("#onboard-dismiss");
  if (await note.isVisible().catch(() => false)) await note.click();
}
async function openCathedral(page) {
  await page.waitForFunction((n) => map.queryRenderedFeatures({ layers: ["pow-places-points"] }).some((f) => f.properties.name === n), CATHEDRAL.name, { timeout: 45000 });
  const pt = await page.evaluate((n) => { const f = map.queryRenderedFeatures({ layers: ["pow-places-points"] }).find((x) => x.properties.name === n); const p = map.project(f.geometry.coordinates); const r = map.getCanvas().getBoundingClientRect(); return { x: p.x + r.left, y: p.y + r.top, key: `osm:${f.properties.id}` }; }, CATHEDRAL.name);
  await page.mouse.click(pt.x, pt.y);
  const card = page.locator(".place-card-popup");
  await card.locator(".pow-panel").waitFor({ timeout: 30000 });
  return { card, placeKey: pt.key };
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
const sentToStub = async () => (await (await fetch(`${process.env.POW_KIT_MODEL_STUB}/log`)).json()).map((e) => e.serial);

for (const engine of ENGINES) {
  for (const [label, size] of [["laptop", LAPTOP], ["375 px", PHONE]]) {
    test(`m1, m4 (${engine}, ${label}): a reviewer turns model judging on for the cathedral in one action; the model's judgement shows apart from the rules', with its name and version; off again by keyboard`, { skip: skip || absent(engine) }, async () => {
      const t = await open(engine, size);
      await signInAs(t.page, "kit-reviewer");
      // the cathedral's key, then a scene: judging off, one open change from an ra
      let { card, placeKey } = await openCathedral(t.page);
      await as("kit-reviewer", "mutation", "judgements:setJudging", { placeKey, on: false });
      const { version } = await as("kit-reviewer", "query", "placeChanges:forPlace", { placeKey });
      const change = await as("kit-ra", "mutation", "placeChanges:propose", { clientSubmissionId: `m-${randomUUID().replace(/-/g, "")}`, placeKey, placeLabel: CATHEDRAL.name, baseVersion: version, basis: "https://example.org/m", proposal: [{ facet: "denomination", value: ["Methodist", "Presbyterian", "Baptist", "Lutheran", "Brethren"][Date.now() % 5], reason: `parish notice ${randomUUID().replace(/[^a-f]/g, "").slice(0, 8)} [stub:flag-C4]` }] });
      // a person's identical open proposal returns the first change, which an earlier engine or size may already have had read
      assert.notEqual(change.repeated, true, "the scene's change is new");
      await t.page.keyboard.press("Escape");
      ({ card } = await openCathedral(t.page));
      const section = card.locator(".pow-judging");
      await section.waitFor({ timeout: 30000 });
      assert.equal(await section.getAttribute("data-judging"), "off");
      assert.match(await section.innerText(), /Off for this place/);
      const button = section.locator('[data-act="judging"]');
      assert.equal(await button.innerText(), "Turn model judging on");
      const before = (await sentToStub()).filter((s) => s === change.serial).length;
      assert.equal(before, 0, "nothing is sent before the toggle is on");
      // one action
      await button.click();
      const reading = card.locator(`.pow-model-reading[data-reading="${change.serial}"]`);
      await reading.waitFor({ timeout: 30000 });
      assert.equal(await reading.getAttribute("data-model"), STUB_MODEL);
      assert.equal(await reading.getAttribute("data-version"), STUB_VERSION);
      const text = await reading.innerText();
      assert.match(text, new RegExp(`Model ${STUB_MODEL}, version ${STUB_VERSION}`));
      assert.match(text, /C4 Duplicates/);
      assert.match(text, /rule: Passed|rule: Pass/i);
      // the rules' list of that change marks the check whose result the model set
      const art = card.locator(`.pow-change[data-serial="${change.serial}"]`);
      assert.match(await art.locator('.pow-checks [data-check="C4"]').first().innerText(), new RegExp(`by model ${STUB_MODEL} ${STUB_VERSION}`));
      assert.match(await art.locator(".pow-lane").innerText(), /lane 2/);
      const on = card.locator('.pow-judging[data-judging="on"]');
      await on.waitFor({ timeout: 10000 });
      assert.match(await on.innerText(), /On for this place since/);
      await t.page.screenshot({ path: join(OUT, `m-toggle-${engine}-${label.replace(/\W+/g, "")}.png`) });
      // the panel's own save messages never land in the toggle's section
      assert.equal(await card.locator(".pow-judging .pow-saved").count(), 0);
      // off again, by keyboard: the new button has the focus back
      const off = on.locator('[data-act="judging"]');
      assert.equal(await off.innerText(), "Turn model judging off");
      await off.focus();
      await t.page.keyboard.press("Enter");
      await card.locator('.pow-judging[data-judging="off"]').waitFor({ timeout: 15000 });
      assert.equal((await as("kit-reviewer", "query", "judgements:forPlace", { placeKey })).on, false);
      assert.equal((await sentToStub()).filter((s) => s === change.serial).length, 1, "read once");
      assert.deepEqual(quietErrors(t.errors), []);
      await t.ctx.close();
    });

    test(`m1 (${engine}, ${label}): an ra is offered no toggle on the card`, { skip: skip || absent(engine) }, async () => {
      const t = await open(engine, size);
      await signInAs(t.page, "kit-ra");
      const { card } = await openCathedral(t.page);
      await t.page.waitForTimeout(1500);
      assert.equal(await card.locator(".pow-judging").count(), 0);
      assert.equal(await card.locator('[data-act="judging"]').count(), 0);
      assert.deepEqual(quietErrors(t.errors), []);
      await t.ctx.close();
    });
  }
}
