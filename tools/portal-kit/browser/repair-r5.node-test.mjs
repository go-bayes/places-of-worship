// round 5 repair, in the browser, against the kit's real local backend (no
// stubbed figures): the contributor page has the panel's surface and its text
// holds contrast against the page's own background, at laptop size and 375 px
// in each engine, and its counts move when a reviewer accepts the research
// assistant's change (s2); a failure to load the released places is said on
// the map, not only in the console (s3; the failure is made by a route). every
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
  const ctx = await browsers[engine].newContext({ ...(engine === "firefox" ? { ...size, isMobile: undefined } : size), serviceWorkers: "block" });
  await ctx.route((url) => HOSTED.test(url.hostname), (route) => { liveAttempts.push(route.request().url()); return route.abort(); });
  if (typeof ctx.routeWebSocket === "function") await ctx.routeWebSocket(HOSTED, (ws) => { liveAttempts.push(ws.url()); ws.close(); });
  const page = await ctx.newPage();
  return { ctx, page, phone: size === PHONE, engine };
}
async function signInAs(page, subject) {
  await page.goto(`${SITE}/apps/global/sign-in.html?return=${encodeURIComponent(`${SITE}/apps/global/#map=12/-41.2780/174.7790`)}`);
  await page.click(`button[data-subject="${subject}"]`);
  await page.waitForURL(/\/apps\/global\//);
  await page.waitForFunction(() => window.__DATAMAP_FIRST_IDLE__ === true && document.body.classList.contains("pow-signed-in"), null, { timeout: 45000 });
  const got = page.locator("#onboard-dismiss");
  if (await got.isVisible().catch(() => false)) await got.click();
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

// opens the contributor page from Contribute and reads its figures
async function openPage(t) {
  const { page } = t;
  const toggle = page.locator(t.phone ? "#contribute-go" : "#contribute-toggle");
  if (t.phone) await toggle.tap(); else await toggle.click();
  const opener = page.locator("#pow-contributions-open");
  await opener.waitFor({ timeout: 10000 }).catch(() => { throw new Error("waited 10 s for the Contribute sheet's link to the contributor page"); });
  if (t.phone) await opener.tap(); else await opener.click();
  const pane = page.locator('.pow-page[data-loaded="true"]');
  await pane.waitFor({ timeout: 15000 }).catch(() => { throw new Error("waited 15 s for the contributor page's figures from the backend"); });
  const text = await pane.innerText();
  const n = (re, what) => { const m = re.exec(text); assert.ok(m, `the page shows ${what}: ${text.slice(0, 400)}`); return m.slice(1).map((x) => Number(x.replace(/,/g, ""))); };
  const [proposed] = n(/Changes proposed\s+([\d,]+)/, "changes proposed");
  const [accepted, decided] = n(/Accepted\s+([\d,]+) of ([\d,]+) decided/, "accepted of decided");
  return { pane, text, proposed, accepted, decided };
}
async function closePage(t) {
  await t.page.keyboard.press("Escape");
  await t.page.waitForFunction(() => !document.querySelector(".pow-page"), null, { timeout: 5000 });
}

// the contrast of every text element on the page against the page's own
// background (wcag relative luminance); the page's background must be opaque
async function contrastOnPage(page) {
  return page.evaluate(() => {
    const rgba = (s) => { const m = /rgba?\(([^)]+)\)/.exec(s); if (!m) return null; const p = m[1].split(/[ ,/]+/).filter(Boolean).map(Number); return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 }; };
    const lum = (c) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b); };
    const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
    const pane = document.querySelector(".pow-page");
    const bg = rgba(getComputedStyle(pane).backgroundColor);
    const out = { background: getComputedStyle(pane).backgroundColor, opaque: !!bg && bg.a >= 0.95, worst: null, checked: 0 };
    if (!bg) return out;
    for (const el of pane.querySelectorAll("*")) {
      const own = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim());
      const box = el.getBoundingClientRect();
      if (!own || box.width === 0 || box.height === 0) continue;
      // the nearest background inside the page, else the page's own
      let back = bg;
      for (let p = el; p && p !== pane; p = p.parentElement) { const c = rgba(getComputedStyle(p).backgroundColor); if (c && c.a >= 0.95) { back = c; break; } }
      const fg = rgba(getComputedStyle(el).color);
      // a translucent text colour is blended over its background first
      const a = fg.a;
      const r = ratio({ r: fg.r * a + back.r * (1 - a), g: fg.g * a + back.g * (1 - a), b: fg.b * a + back.b * (1 - a) }, back);
      out.checked += 1;
      if (!out.worst || r < out.worst.ratio) out.worst = { ratio: Math.round(r * 100) / 100, text: el.textContent.trim().slice(0, 60), color: getComputedStyle(el).color };
    }
    return out;
  });
}

for (const engine of ENGINES) {
  for (const [label, size] of [["laptop", LAPTOP], ["375 px", PHONE]]) {
    test(`s2 (${engine}, ${label}): the contributor page has the panel's surface, its text holds 4.5:1 on it, and its counts move when the ra's change is accepted (real backend)`, { skip: skip || absent(engine), timeout: 150000 }, async () => {
      const t = await open(engine, size);
      await signInAs(t.page, "kit-ra");
      const first = await openPage(t);
      const seen = await contrastOnPage(t.page);
      console.log(`s2 ${engine} ${label}: background ${seen.background}; ${seen.checked} text elements; lowest contrast ${JSON.stringify(seen.worst)}`);
      assert.ok(seen.opaque, `the page draws its own opaque background (got ${seen.background})`);
      assert.ok(seen.checked > 5, "the page's text was measured");
      assert.ok(seen.worst.ratio >= 4.5, `every text holds 4.5:1 on the page's background: ${JSON.stringify(seen.worst)}`);
      await t.page.screenshot({ path: join(OUT, `repair-r5-s2-page-${engine}-${t.phone ? "phone" : "laptop"}.png`) });
      await closePage(t);
      // the ra proposes a change and a reviewer accepts it, on the real backend
      const placeKey = `osm:n${Math.floor(Math.random() * 1e12) + 1}`;
      const made = await as("kit-ra", "mutation", "placeChanges:propose", { clientSubmissionId: `rr5-${randomUUID().replace(/-/g, "")}`, placeKey, baseVersion: "v0", basis: "visited the site", proposal: [{ facet: "tradition", value: "christian", reason: "Signboard and parish notice read so" }] });
      await as("kit-reviewer", "mutation", "placeChanges:decide", { serial: made.serial, outcome: "accepted", note: "" });
      const next = await openPage(t);
      assert.equal(next.proposed, first.proposed + 1, "one more change proposed");
      assert.equal(next.accepted, first.accepted + 1, "one more accepted");
      assert.equal(next.decided, first.decided + 1, "one more decided");
      await closePage(t);
      await t.ctx.close();
    });
  }
  test(`s3 (${engine}, laptop): when the released places fail to load, the map says so`, { skip: skip || absent(engine), timeout: 120000 }, async () => {
    const t = await open(engine, LAPTOP);
    // the failure is made here: every read of releasedPlaces answers with the backend's error
    await t.page.route("**/api/query", (route) => {
      let path = "";
      try { path = JSON.parse(route.request().postData() || "{}").path; } catch {}
      if (path !== "placeChanges:releasedPlaces") return route.continue();
      return route.fulfill({ status: 200, contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: JSON.stringify({ status: "error", errorMessage: "Server Error" }) });
    });
    await signInAs(t.page, "kit-ra");
    const note = t.page.locator('.pow-session-note[data-note="released-failed"]');
    await note.waitFor({ timeout: 20000 }).catch(() => { throw new Error("waited 20 s for the map's note that the released places did not load"); });
    assert.equal(await note.getAttribute("role"), "alert");
    assert.match(await note.innerText(), /Released places did not load/);
    await t.ctx.close();
  });
}
