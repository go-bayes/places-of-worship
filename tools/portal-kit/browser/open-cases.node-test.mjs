// open cases on the public map, in each engine at laptop (1280x800) and
// phone (375x812) size, against the kit's local backend seeded with the
// synthetic sentinels (fixture/open-cases/sentinels.json):
// - the switch for places not yet confirmed is off on a first visit, and
//   with it off neither the module nor the query is fetched
// - switched on: the module loads after the first idle, the query reaches
//   only the local backend, the marae and the whare karakia sentinels are
//   drawn, no withheld or community-removed sentinel reaches the page, the
//   masked one carries no name, the totals do not change, and the switch is
//   remembered across a reload
// - a case's card opens with "Nominated, not yet checked", and signed out
//   "Can you help?" offers sign-in; at phone size the card fits the screen
//   (a screenshot of each is written to out/ for reading)
// - on religionmap.org the map is inert: with the switch remembered on, no
//   open-case module, query or backend call is made, and no open-case row
//   shows in the key
// the backend-dependent checks skip under --no-backend (continuous integration)
import assert from "node:assert/strict";
import test from "node:test";
import { existsSync, mkdirSync, readFileSync, statSync } from "node:fs";
import { extname, join, resolve } from "node:path";
import { randomUUID } from "node:crypto";
import { KEYS_PATH, KIT_DIR, REPO } from "../lib/backend.mjs";
import { ENGINES, HAS_BACKEND, LAPTOP, PHONE, SITE, guardedContext, launch } from "../lib/browser.mjs";
import { loadOrCreateKeys, mintToken } from "../lib/issuer.mjs";
import { assertLocalBackend } from "../lib/local-switch.mjs";

const FIXTURE = JSON.parse(readFileSync(join(KIT_DIR, "fixture/open-cases/sentinels.json"), "utf8"));
const WITHHELD = FIXTURE.withheld_marker;
const OUT = join(KIT_DIR, "out", "open-cases");
mkdirSync(OUT, { recursive: true });
const CLOUD = process.env.POW_KIT_CLOUD;
const noBackend = !HAS_BACKEND || !CLOUD ? "no local backend (continuous integration, or POW_KIT_CLOUD unset)" : false;
// the sentinels' bounds, at a zoom that shows them on a phone too
const CAMERA = "#map=15/-41.2750/174.7810";
const TOGGLE = "#countsPossibleToggle";
const STORE_KEY = "pow:unconfirmed-places:v1";
const OC_POINTS = "pow-oc-points";
// the checkout as committed, unrewritten: the kit's server points the map at
// its loopback backend in the copy it serves, so the public host is answered
// from the files themselves
const ROOT = resolve(process.env.POW_KIT_ROOT || REPO);
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".mjs": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".json": "application/json", ".geojson": "application/json", ".svg": "image/svg+xml", ".png": "image/png", ".webp": "image/webp", ".woff2": "font/woff2", ".pbf": "application/x-protobuf", ".webmanifest": "application/manifest+json" };
function committedFile(pathname) {
  let p = join(ROOT, decodeURIComponent(pathname));
  if (!p.startsWith(ROOT)) return null;
  if (existsSync(p) && statSync(p).isDirectory()) p = join(p, "index.html");
  if (!existsSync(p)) return null;
  return { body: readFileSync(p), type: TYPES[extname(p)] || "application/octet-stream" };
}

// ---- the kit backend, seeded once with the sentinels ------------------------
let seeded = null;
async function call(subject, kind, path, args) {
  assertLocalBackend(CLOUD);
  const keys = loadOrCreateKeys(KEYS_PATH);
  const res = await fetch(CLOUD + "/api/" + kind, {
    method: "POST",
    headers: { "content-type": "application/json", ...(subject ? { authorization: "Bearer " + mintToken(keys, subject) } : {}) },
    body: JSON.stringify({ path, args, format: "json" }),
  });
  const body = await res.json();
  if (body.status !== "success") throw new Error(path + ": " + String(body.errorMessage || body.message || res.status).slice(0, 300));
  return body.value;
}
// imports the sentinels as the kit's service account (one batch per run, so
// a repeated run adds nothing), then a reviewer applies each community request
async function seed() {
  if (seeded) return seeded;
  const batch = "kit-sentinels-" + randomUUID().slice(0, 8);
  // the import takes the planned calls of tools/open-cases/import.mjs: a
  // reviewer-placed point is never imported
  const placedBy = { exact: "source", area: "area_point", street: "street_centroid" };
  const ref = (id) => "kit-sentinel/" + batch + "/" + id;
  const cases = FIXTURE.sentinels.filter((s) => !s.stale_screen_version && ["exact", "street", "area"].includes(s.record.location_precision)).map((s) => ({
    source_ref: ref(s.id),
    name: s.record.name,
    ...(s.record.area_label ? { area_label: s.record.area_label } : {}),
    tradition: s.record.tradition,
    country_code: s.record.country_code,
    location: s.record.location,
    location_precision: s.record.location_precision,
    radius_m: s.record.radius_m,
    placement: { method: placedBy[s.record.location_precision], by: "kit import", at: "2026-12-08", source: "synthetic sentinel source" },
    venue_type: s.record.venue_type,
    source_withholds: s.record.source_withholds,
    sensitivity_queue: s.record.sensitivity_queue,
    worship_prohibited: s.record.worship_prohibited,
    reasons: s.record.reasons,
    credit: { kind: "source", label: s.record.credit.label },
  }));
  const out = await call("kit-service", "mutation", "openCases:importLeads", { source_id: batch, cases });
  const ids = Object.fromEntries(out.results.map((r) => [r.source_ref.slice(ref("").length), r.case_id]));
  for (const s of FIXTURE.sentinels.filter((x) => x.request && ids[x.id])) await call(null, "mutation", "openCases:requestChange", { caseId: ids[s.id], kind: s.request });
  const queue = await call("kit-reviewer", "query", "openCases:reviewQueue", {});
  for (const r of queue.requests.filter((q) => Object.values(ids).includes(q.case_id))) await call("kit-reviewer", "mutation", "openCases:applyRequest", { requestId: r.request_id, apply: true });
  seeded = { ids };
  return seeded;
}

// ---- the page ----------------------------------------------------------------
// records the open-case module's fetches, the queries and their answers
function watchOpenCases(context) {
  const seen = { module: [], queries: [], answers: [] };
  context.on("request", (r) => {
    const url = r.url();
    if (/\/open-cases\.js(\?|$)/.test(url)) seen.module.push(url.split("?")[0]);
    if (/\/api\/query$/.test(url.split("?")[0]) && /openCases:/.test(r.postData() || "")) seen.queries.push({ host: new URL(url).host, body: r.postData() });
  });
  context.on("response", async (res) => {
    const req = res.request();
    if (!/\/api\/query$/.test(res.url().split("?")[0]) || !/openCases:inBounds/.test(req.postData() || "")) return;
    try { seen.answers.push(await res.text()); } catch {}
  });
  return seen;
}
async function openMap(page, hash = CAMERA, base = SITE) {
  await page.goto(base + "/apps/global/" + hash, { waitUntil: "load" });
  await page.waitForFunction(() => window.__DATAMAP_FIRST_IDLE__ === true, null, { timeout: 30000, polling: 50 });
  const note = page.locator("#onboard-dismiss");
  if (await note.isVisible().catch(() => false)) await note.click();
}
// the key's switch sits under "Compare and more", which may be folded away
// at this size; the switch is set as a person's tick would set it
async function switchOn(page) {
  await page.evaluate((sel) => {
    const d = document.getElementById("counts-more");
    if (d) d.open = true;
    const box = document.querySelector(sel);
    if (box && !box.checked) {
      box.checked = true;
      box.dispatchEvent(new Event("change", { bubbles: true }));
    }
  }, TOGGLE);
}
const totalsText = (page) => page.evaluate(() => [...document.querySelectorAll("#counts li:not(.count-possible):not(.count-possible-kind), #countsTotal, .counts-total")].map((e) => e.textContent.replace(/\s+/g, " ").trim()).join(" | "));
// the rendered open-case point features, with their ids
const renderedCases = (page) => page.evaluate((layer) => {
  const m = window.map;
  if (!m || !m.getLayer(layer)) return [];
  return m.queryRenderedFeatures({ layers: [layer] }).map((f) => {
    const p = m.project(f.geometry.coordinates);
    return { id: String(f.properties.id), x: p.x, y: p.y };
  });
}, OC_POINTS);
// waits until the open-case points are drawn (some engines take longer to
// place symbol layers), or the timeout passes
const casesDrawn = (page, ms = 12000) => page.waitForFunction((layer) => {
  const m = window.map;
  return Boolean(m && m.getLayer(layer) && m.queryRenderedFeatures({ layers: [layer] }).length > 0);
}, OC_POINTS, { timeout: ms, polling: 100 }).catch(() => null);

for (const engine of ENGINES) {
  // no service worker in webkit: there a worker's fetches pass the context's
  // routes, and the backend's answers were lost
  for (const [size, sized] of [["laptop", LAPTOP], ["phone", PHONE]]) {
    const options = engine === "webkit" ? { ...sized, serviceWorkers: "block" } : sized;
    test(engine + " " + size + ": off on a first visit; with it off, no open-case module or query", async () => {
      const browser = await launch(engine);
      try {
        const { context, record } = await guardedContext(browser, options);
        const seen = watchOpenCases(context);
        const page = await context.newPage();
        await openMap(page);
        await page.waitForTimeout(2500);
        assert.equal(await page.locator(TOGGLE).isChecked(), false, "the switch is on at first visit");
        assert.deepEqual(seen.module, [], "the module was fetched with the switch off");
        assert.deepEqual(seen.queries, [], "the query was made with the switch off");
        assert.deepEqual(record.liveAttempts, []);
        assert.deepEqual(record.foreignBackendCalls, []);
      } finally {
        await browser.close();
      }
    });

    test(engine + " " + size + ": switched on, the marae shows, nothing withheld reaches the page, the totals hold and the switch is remembered", { skip: noBackend }, async () => {
      const { ids } = await seed();
      const browser = await launch(engine);
      try {
        const { context, record } = await guardedContext(browser, options);
        const seen = watchOpenCases(context);
        const page = await context.newPage();
        await openMap(page);
        await page.waitForTimeout(1500);
        const before = await totalsText(page);
        await switchOn(page);
        await page.waitForFunction(() => window.map && window.map.getLayer("pow-oc-points"), null, { timeout: 15000 });
        await casesDrawn(page);
        assert.ok(seen.module.length >= 1, "the module did not load");
        assert.ok(seen.queries.length >= 1, "no query was made");
        // the query reaches the local backend only
        assert.deepEqual(record.liveAttempts, []);
        assert.deepEqual(record.foreignBackendCalls, []);
        assert.equal(seen.answers.some((a) => a.includes(WITHHELD)), false, "a withheld sentinel's name left the backend");
        const drawn = new Set((await renderedCases(page)).map((f) => f.id));
        assert.ok(drawn.has(ids.marae), "the marae sentinel is not drawn");
        assert.ok(drawn.has(ids["whare-karakia"]), "the whare karakia sentinel is not drawn");
        for (const s of FIXTURE.sentinels.filter((x) => x.expect.public === "absent" && ids[x.id])) assert.equal(drawn.has(ids[s.id]), false, s.id + " is drawn");
        assert.equal((await page.content()).includes(WITHHELD), false, "a withheld sentinel's name is in the page");
        assert.equal(await totalsText(page), before, "the totals changed with the layer on");
        assert.equal(await page.evaluate((k) => localStorage.getItem(k), STORE_KEY), "1");
        await page.reload({ waitUntil: "load" });
        await page.waitForFunction(() => window.__DATAMAP_FIRST_IDLE__ === true, null, { timeout: 30000, polling: 50 });
        assert.equal(await page.locator(TOGGLE).isChecked(), true, "the switch was not remembered");
        // the places tiles answer only the kit's usual port; on another port
        // their refusals are set aside, and nothing else may fail
        const tileRefusal = (e) => /tiles.placemap.org|Failed to load resource: net::ERR_FAILED/.test(e.text) && new URL(SITE).port !== "8000";
        assert.deepEqual(record.errors.filter((e) => !tileRefusal(e)), []);
      } finally {
        await browser.close();
      }
    });

    test(engine + " " + size + ": a case's card opens with its status, offers sign-in signed out, and fits the screen", { skip: noBackend }, async () => {
      const { ids } = await seed();
      const browser = await launch(engine);
      try {
        const { context } = await guardedContext(browser, options);
        await context.addInitScript((k) => { try { localStorage.setItem(k, "1"); } catch {} }, STORE_KEY);
        const page = await context.newPage();
        await openMap(page);
        await page.waitForFunction(() => window.map && window.map.getLayer("pow-oc-points"), null, { timeout: 15000 });
        await casesDrawn(page);
        const target = (await renderedCases(page)).find((f) => f.id === ids.marae);
        assert.ok(target, "the marae sentinel is not drawn");
        await page.mouse.click(target.x, target.y);
        const card = page.locator(".oc-popup").first();
        await card.waitFor({ state: "visible", timeout: 10000 });
        const first = await card.locator(".oc-status, p, h2").first().textContent();
        assert.match(first || "", /Nominated, not yet checked/);
        await page.screenshot({ path: join(OUT, engine + "-" + size + "-card.png") });
        const boxed = await card.boundingBox();
        const vw = options.viewport.width;
        assert.ok(boxed && boxed.x >= 0 && boxed.x + boxed.width <= vw + 1, "the card runs off the screen: " + JSON.stringify(boxed));
        await card.locator("[data-oc-act=help]").click();
        await card.locator(".oc-sign-in").waitFor({ state: "visible", timeout: 5000 });
        await page.screenshot({ path: join(OUT, engine + "-" + size + "-help.png") });
        // the key, for reading at this width
        await page.evaluate(() => { const d = document.getElementById("counts-more"); if (d) d.open = true; });
        await page.locator(TOGGLE).scrollIntoViewIfNeeded({ timeout: 3000 }).catch(() => {});
        await page.screenshot({ path: join(OUT, engine + "-" + size + "-key.png") });
      } finally {
        await browser.close();
      }
    });

    test(engine + " " + size + ": on religionmap.org the map is inert: no open-case module, query or backend call", async () => {
      const browser = await launch(engine);
      try {
        const { context, record } = await guardedContext(browser, options);
        // the public host is answered from the committed files, so the page
        // runs its own checks against religionmap.org with the committed backend
        await context.route((url) => url.hostname === "religionmap.org" || url.hostname === "www.religionmap.org", async (route) => {
          const found = committedFile(new URL(route.request().url()).pathname);
          if (!found) return route.fulfill({ status: 404, body: "" });
          await route.fulfill({ status: 200, headers: { "content-type": found.type }, body: found.body });
        });
        await context.addInitScript((k) => { try { localStorage.setItem(k, "1"); } catch {} }, STORE_KEY);
        const seen = watchOpenCases(context);
        const backend = [];
        context.on("request", (r) => { if (/\/api\/(query|mutation|action)\b|convex\.(cloud|site)|:3260|:3261/.test(r.url())) backend.push(r.url().split("?")[0]); });
        const page = await context.newPage();
        await openMap(page, CAMERA, "https://religionmap.org");
        await page.waitForTimeout(3000);
        assert.deepEqual(seen.module, [], "the open-case module was fetched on religionmap.org");
        assert.deepEqual(seen.queries, []);
        assert.deepEqual(backend, [], "a backend was called on religionmap.org");
        assert.deepEqual(record.liveAttempts, []);
        const row = page.locator("#countsOpenCase");
        if (await row.count()) assert.equal(await row.isVisible(), false, "the open-case row shows on religionmap.org");
      } finally {
        await browser.close();
      }
    });
  }
}

// the source as committed: the map's backend is the live one, which the
// development switch refuses, no other backend is listed, and the open-case
// layer asks the switch before it loads anything
test("static: the committed map makes no backend call for open cases outside the kit and the preview", () => {
  const map = readFileSync(join(ROOT, "apps/regions/_shared/region-map.js"), "utf8");
  assert.match(map, /const POW_PANEL_BACKEND = "https:\/\/pastel-goshawk-398\.convex\.cloud";/);
  assert.match(map, /const POW_PANEL_BACKENDS = \[\];/);
  assert.match(map, /function powPanelOn\(\) \{\n  const url = powPanelBackend\(\);\n  if \(\/pastel-goshawk-398\\\.\/\.test\(url\)\) return false;/);
  const sync = /function syncOpenCases\([^)]*\) \{\n([^\n]*)/.exec(map);
  assert.ok(sync, "no syncOpenCases in region-map.js");
  assert.match(sync[1], /if \(!powPanelOn\(\)\) return;/, "syncOpenCases does not ask the switch first");
  // the module names no backend of its own; it is handed one
  const mod = readFileSync(join(ROOT, "apps/regions/_shared/open-cases.js"), "utf8");
  assert.doesNotMatch(mod, /convex\.(cloud|site)|pastel-goshawk|bold-fly/);
  assert.doesNotMatch(mod, /maptiler/i);
});
