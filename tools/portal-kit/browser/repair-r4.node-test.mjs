// round 4 repair of the portal climb, in the browser: the denomination is
// chosen from the taxonomy's list by type-ahead, by keys and by touch (r2);
// a nomination says before Save which country its identifier will take (r6);
// and an axe report (wcag 2.1 aa) on the panel's states (r7). each engine in
// POW_KIT_ENGINES, at laptop size and 375 px; every browser blocks the live
// backend by dns (chromium), route and websocket route.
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
// what an ra types, and the label the list offers for it
const NAMES = [["Roman Catholic", "Catholic"], ["Anglican", "Anglican"], ["Methodist", "Methodist"], ["Presbyterian", "Presbyterian"], ["Greek Orthodox", "Orthodox (Eastern and Oriental)"], ["Assemblies of God", "Pentecostal and charismatic"], ["Latter-day Saints", "Latter-day Saints"]];
const CODES = { Catholic: "christian.catholic", Methodist: "christian.methodist", Presbyterian: "christian.presbyterian", "Orthodox (Eastern and Oriental)": "christian.orthodox", "Pentecostal and charismatic": "christian.pentecostal", "Latter-day Saints": "christian.latter_day_saints" };
let turn = Math.floor(Math.random() * 6);
const liveAttempts = [];
const browsers = {};
const absent = (engine) => (engineInstalled(engine) ? false : `${engine} is not installed on this machine`);
const axeReport = [];

before(async () => { for (const e of ENGINES) if (!absent(e)) browsers[e] = await launch(e); });
after(async () => {
  for (const b of Object.values(browsers)) await b.close();
  if (axeReport.length) writeFileSync(join(OUT, `repair-axe-${ENGINES.join("-")}.json`), JSON.stringify(axeReport, null, 2));
  assert.deepEqual(liveAttempts, [], "no request or socket may reach the live backend");
});

async function open(engine, size) {
  // the axe report's script is injected into the page, which the page's
  // content-security policy would refuse: these contexts set it aside
  const opts = { ...(engine === "firefox" ? { ...size, isMobile: undefined } : size), bypassCSP: Boolean(AXE) };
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
async function openCathedral(t) {
  const { page } = t;
  await page.waitForFunction((n) => typeof map !== "undefined" && map.queryRenderedFeatures({ layers: ["pow-places-points"] }).some((f) => f.properties.name === n), CATHEDRAL.name, { timeout: 45000 });
  const pt = await page.evaluate((n) => {
    const f = map.queryRenderedFeatures({ layers: ["pow-places-points"] }).find((x) => x.properties.name === n);
    const p = map.project(f.geometry.coordinates);
    const r = map.getCanvas().getBoundingClientRect();
    return { x: p.x + r.left, y: p.y + r.top };
  }, CATHEDRAL.name);
  await tapAt(t, pt.x, pt.y);
  const card = page.locator(".place-card-popup");
  await card.locator('input[name="denomination"][role="combobox"]').waitFor({ timeout: 30000 });
  return card;
}
async function api(who, kind, path, args) {
  const cloud = assertLocalBackend(process.env.POW_KIT_CLOUD);
  const res = await fetch(`${cloud}/api/${kind}`, { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${mintToken(loadOrCreateKeys(KEYS_PATH), who)}` }, body: JSON.stringify({ path, args, format: "json" }) });
  const out = await res.json();
  if (out.status !== "success") throw new Error(out.errorMessage);
  return out.value;
}
async function axeOn(page, selectors) {
  await page.addScriptTag({ path: AXE });
  return page.evaluate(async (include) => {
    const present = include.filter((s) => document.querySelector(s));
    if (!present.length) return { scanned: [], violations: [] };
    const res = await window.axe.run({ include: present.map((s) => [s]) }, { runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"] } });
    return { scanned: present, violations: res.violations.map((v) => ({ id: v.id, impact: v.impact, help: v.help, nodes: v.nodes.map((n) => n.target.join(" ")).slice(0, 5) })) };
  }, selectors);
}
async function axeState(t, surface, selectors) {
  if (!AXE) return;
  const r = await axeOn(t.page, selectors);
  axeReport.push({ engine: t.engine, size: t.phone ? "375 px" : "laptop", surface, ...r });
}

for (const engine of ENGINES) {
  for (const [label, size] of [["laptop", LAPTOP], ["375 px", PHONE]]) {
    test(`r2 (${engine}, ${label}): the denomination is chosen from the list by type-ahead; an unlisted name is refused before saving; the saved value passes c6`, { skip: skip || absent(engine), timeout: 180000 }, async () => {
      const t = await open(engine, size);
      await signInAs(t.page, "kit-ra");
      const card = await openCathedral(t);
      const input = card.locator('input[name="denomination"][role="combobox"]');
      const list = card.locator('[role="listbox"]');
      // each name an ra types finds its label first in the list
      for (const [typed, offered] of NAMES) {
        await input.fill("");
        await input.fill(typed);
        await list.waitFor({ state: "visible", timeout: 5000 });
        assert.equal((await list.locator('[role="option"]').first().innerText()).trim(), offered, typed);
        assert.equal(await input.getAttribute("aria-expanded"), "true");
      }
      await axeState(t, "contributor card, the denomination's list open", [".place-card-popup .pow-panel"]);
      // an unlisted name: said beside the field, and nothing is sent on Save
      await input.fill("Church of the Flying Spaghetti");
      const pick = card.locator('[data-pick="denomination"]');
      await pick.waitFor({ state: "visible", timeout: 5000 });
      assert.match(await pick.innerText(), /not in the project's list/);
      await card.locator('[name="reason:denomination"]').fill(`Diocese list ${randomUUID().slice(0, 8)}`);
      await axeState(t, "contributor card, an unlisted denomination", [".place-card-popup .pow-panel"]);
      const before = t.requests.filter((r) => /\/api\/mutation/.test(r.url) && /placeChanges:propose/.test(r.body)).length;
      await card.locator('button[type="submit"]').click();
      await card.locator(".pow-error", { hasText: "choose the denomination from the project's list" }).waitFor({ timeout: 5000 });
      assert.equal(t.requests.filter((r) => /\/api\/mutation/.test(r.url) && /placeChanges:propose/.test(r.body)).length, before, "nothing was sent");
      // choose by keys on a laptop, by touch on the phone
      const [typed, offered] = NAMES.filter(([, o]) => o !== "Anglican")[(turn += 1) % 6];
      await input.fill("");
      if (t.phone) {
        await input.fill(typed.slice(0, 4));
        const option = list.locator('[role="option"]', { hasText: offered }).first();
        await option.waitFor({ timeout: 5000 });
        const box = await option.boundingBox();
        assert.ok(box.height >= 44, `a choice is a 44 px target (${box.height})`);
        await option.scrollIntoViewIfNeeded();
        await option.tap({ timeout: 8000 });
      } else {
        await input.focus();
        await t.page.keyboard.type(typed.slice(0, 4));
        const names = await list.locator('[role="option"]').allInnerTexts();
        const at = names.map((s) => s.trim()).indexOf(offered);
        assert.ok(at >= 0, `${offered} is offered for "${typed.slice(0, 4)}": ${names}`);
        for (let i = 0; i <= at; i += 1) await t.page.keyboard.press("ArrowDown");
        assert.match(await input.getAttribute("aria-activedescendant"), /-\d+$/);
        await t.page.keyboard.press("Enter");
      }
      assert.equal(await input.inputValue(), offered);
      assert.equal(await list.isVisible(), false, "the list closes on a choice");
      assert.equal(await pick.isVisible(), false);
      await card.locator('[name="reason:denomination"]').fill(`Diocese list ${randomUUID().slice(0, 8)}`);
      await card.locator('button[type="submit"]').click();
      const saved = card.locator(".pow-saved[data-serial]");
      await saved.waitFor({ timeout: 15000 });
      const serial = Number(await saved.getAttribute("data-serial"));
      const sent = t.requests.filter((r) => /placeChanges:propose/.test(r.body)).pop();
      assert.ok(sent.body.includes(`"value":"${CODES[offered]}"`), `the code is sent: ${sent.body}`);
      const rec = await api("kit-reviewer", "query", "placeChanges:record", { serial });
      assert.equal(rec.checklist.find((c) => c.check === "C6").result, "pass");
      assert.deepEqual(quietErrors(t.errors), []);
      await t.ctx.close();
    });

    test(`r6 (${engine}, ${label}): a nomination says, before Save, which country its identifier will take`, { skip: skip || absent(engine), timeout: 120000 }, async () => {
      const t = await open(engine, size);
      await signInAs(t.page, "kit-ra", "#map=16/-41.2950/174.7650");
      await t.page.click(t.phone ? "#contribute-go" : "#contribute-toggle");
      await t.page.locator("#pow-nominate").click({ timeout: 10000 });
      await t.page.locator(".pow-pin-bar").waitFor();
      const box = await t.page.locator("#map canvas, .maplibregl-canvas").first().boundingBox();
      await tapAt(t, box.x + box.width * 0.4, box.y + box.height * 0.35);
      const card = t.page.locator(".pow-nomination-popup");
      const line = card.locator("[data-registers-before]");
      await line.waitFor({ timeout: 10000 });
      await t.page.waitForFunction(() => document.querySelector("[data-registers-before]")?.getAttribute("data-registers-before") === "NZ", null, { timeout: 10000 });
      const text = await line.innerText();
      assert.match(text, /identifier will take the country: Inside New Zealand \(NZ\)\./);
      assert.match(text, /New Zealand/);
      // above the Save button, and in view without scrolling the card on the phone
      const lineBox = await line.boundingBox();
      const saveBox = await card.locator('button[type="submit"]').boundingBox();
      assert.ok(lineBox.y < saveBox.y, "said before Save");
      await axeState(t, "nomination card, before Save", [".pow-nomination-popup"]);
      assert.deepEqual(quietErrors(t.errors), []);
      await t.ctx.close();
    });

    test(`r7 (${engine}, ${label}): axe on the lead's contribute panel, review queue and release sample, with the cards above`, { skip: skip || absent(engine) || (!AXE && "axe-core is not installed"), timeout: 120000 }, async () => {
      const t = await open(engine, size);
      await signInAs(t.page, "kit-lead");
      await t.page.click(t.phone ? "#contribute-go" : "#contribute-toggle");
      await axeState(t, "contribute panel (lead)", ["#pow-account"]);
      await t.page.click("#pow-queue-open");
      await t.page.locator(".pow-queue .pow-lanes button").first().waitFor({ timeout: 15000 });
      await axeState(t, "review queue and release panel", [".pow-queue"]);
      await t.page.locator('.pow-release [data-act="prepare"]').click({ timeout: 15000 }).catch(() => {});
      await t.page.waitForTimeout(800);
      await axeState(t, "release sample", [".pow-queue"]);
      await t.ctx.close();
      const mine = axeReport.filter((r) => r.engine === engine && r.size === (size === PHONE ? "375 px" : "laptop"));
      const serious = mine.flatMap((r) => r.violations.filter((v) => v.impact === "serious" || v.impact === "critical").map((v) => `${r.surface}: ${v.id} (${v.impact}) ${v.nodes.join(", ")}`));
      for (const r of mine) console.log(`axe ${engine} ${label}: ${r.surface}: ${r.violations.length ? r.violations.map((v) => `${v.id}/${v.impact}`).join(", ") : "none"}`);
      assert.deepEqual(serious, [], "no serious or critical finding on the panel's states");
    });
  }
}
