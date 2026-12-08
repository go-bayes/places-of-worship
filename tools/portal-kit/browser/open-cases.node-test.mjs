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
// - freshness: with a card open, a community request applied on the backend
//   reaches the page (removed, the card closes and says so; masked, the card
//   is drawn again without the name)
// - signed in, "Can you help?" hands the case to the contribute panel's report
//   form, naming it
// the backend-dependent checks skip under --no-backend
import assert from "node:assert/strict";
import test from "node:test";
import { existsSync, mkdirSync, readFileSync, statSync } from "node:fs";
import { extname, join, resolve } from "node:path";
import { randomUUID } from "node:crypto";
import { KEYS_PATH, KIT_DIR, REPO } from "../lib/backend.mjs";
import { ENGINES, HAS_BACKEND, LAPTOP, PHONE, SITE, guardedContext, launch, signInStored } from "../lib/browser.mjs";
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
    credit: { kind: "source", key: s.record.credit.key },
    status: s.record.status ?? "unverified",
    rating: "probably",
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
// place symbol layers, and a refetch redraws them), with the given case among
// them when one is named, or the timeout passes
const casesDrawn = (page, want = null, ms = 15000) => page.waitForFunction(([layer, id]) => {
  const m = window.map;
  const drawn = m && m.getLayer(layer) ? m.queryRenderedFeatures({ layers: [layer] }) : [];
  return id ? drawn.some((f) => String(f.properties.id) === id) : drawn.length > 0;
}, [OC_POINTS, want], { timeout: ms, polling: 100 }).catch(() => null);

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
        await casesDrawn(page, ids.marae);
        assert.ok(seen.module.length >= 1, "the module did not load");
        assert.ok(seen.queries.length >= 1, "no query was made");
        // the query reaches the local backend only
        assert.deepEqual(record.liveAttempts, []);
        assert.deepEqual(record.foreignBackendCalls, []);
        assert.equal(seen.answers.some((a) => a.includes(WITHHELD)), false, "a withheld sentinel's name left the backend");
        const drawn = new Set((await renderedCases(page)).map((f) => f.id));
        assert.ok(drawn.has(ids.marae), "the marae sentinel is not drawn");
        assert.ok(drawn.has(ids["whare-karakia"]), "the whare karakia sentinel is not drawn");
        // the historic sentinel is an area drawn with the former ring, apart from the open-case edge
        const historicDrawn = await page.waitForFunction(() => {
          const m = window.map;
          return Boolean(m.getLayer("pow-oc-historic-line") && m.queryRenderedFeatures({ layers: ["pow-oc-historic-line"] }).length > 0);
        }, null, { timeout: 8000, polling: 100 }).then(() => true).catch(() => false);
        assert.ok(historicDrawn, "the historic sentinel is not drawn with the former ring");
        assert.equal(await page.evaluate(() => window.map.queryRenderedFeatures({ layers: ["pow-oc-area-line"] }).some((f) => f.properties.historic === true)), false, "a historic area carries the open-case edge");
        for (const s of FIXTURE.sentinels.filter((x) => x.expect.public === "absent" && ids[x.id])) assert.equal(drawn.has(ids[s.id]), false, s.id + " is drawn");
        assert.equal((await page.content()).includes(WITHHELD), false, "a withheld sentinel's name is in the page");
        assert.equal(await totalsText(page), before, "the totals changed with the layer on");
        // the key open: each row's label sits beside its swatch (within 12 px), at 375 px as at 1280
        await page.evaluate(() => { const t = document.getElementById("counts-toggle"); if (t && t.getAttribute("aria-expanded") !== "true") t.click(); const d = document.getElementById("counts-more"); if (d) d.open = true; });
        await page.waitForTimeout(300);
        const keyRows = await page.evaluate(() => [...document.querySelectorAll("#counts li.count-possible-kind:not([hidden])")].map((li) => {
          const dot = li.querySelector(".dot");
          const text = [...li.childNodes].find((n) => n.nodeType === 3 && n.textContent.trim());
          if (!dot || !text) return { label: li.textContent.trim(), gap: null, shown: false };
          const range = document.createRange();
          range.selectNodeContents(text);
          const d = dot.getBoundingClientRect();
          return { label: text.textContent.trim(), gap: Math.round(range.getBoundingClientRect().left - d.right), shown: d.width > 0 && d.height > 0 };
        }));
        assert.deepEqual(keyRows.map((r) => r.label), ["Possible or former", "Nominated, not yet checked"]);
        for (const r of keyRows) {
          assert.ok(r.shown, r.label + " is not shown with the key open");
          assert.ok(r.gap !== null && r.gap >= 0 && r.gap <= 12, r.label + ": " + r.gap + " px from its swatch");
        }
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
        await casesDrawn(page, ids.marae);
        const target = (await renderedCases(page)).find((f) => f.id === ids.marae);
        assert.ok(target, "the marae sentinel is not drawn");
        await page.mouse.click(target.x, target.y);
        const card = page.locator(".oc-popup").first();
        await card.waitFor({ state: "visible", timeout: 10000 });
        const first = await card.locator(".oc-status, p, h2").first().textContent();
        assert.match(first || "", /Nominated, not yet checked/);
        // the map's "Move closer" hint stays hidden while the card is open
        await page.waitForTimeout(400);
        assert.equal(await page.locator("#click-hint").evaluate((el) => getComputedStyle(el).visibility === "hidden" || !el.classList.contains("visible") || !el.textContent), true, "the click hint shows over the card");
        await page.screenshot({ path: join(OUT, engine + "-" + size + "-card.png") });
        const boxed = await card.boundingBox();
        const vw = options.viewport.width;
        assert.ok(boxed && boxed.x >= 0 && boxed.x + boxed.width <= vw + 1, "the card runs off the screen: " + JSON.stringify(boxed));
        await card.locator("[data-oc-act=help]").click();
        await card.locator(".oc-sign-in").waitFor({ state: "visible", timeout: 5000 });
        assert.equal((await card.locator(".oc-sign-in").textContent()).trim(), "Sign in to nominate");
        await page.screenshot({ path: join(OUT, engine + "-" + size + "-help.png") });
        // the missing-place route, signed out: sign in to nominate, never an invitation
        await page.evaluate(() => { document.querySelector(".oc-popup .maplibregl-popup-close-button, .oc-popup ~ * .maplibregl-popup-close-button")?.click(); document.getElementById("contribute-toggle")?.click(); });
        await page.locator("#contribute-panel").waitFor({ state: "visible", timeout: 5000 });
        assert.match(await page.locator("#report-missing-note").textContent(), /^Sign in to nominate a missing place\./);
        assert.equal((await page.locator("#report-missing-sign-in").textContent()).trim(), "Sign in to nominate");
        assert.equal(await page.locator("#contribute-panel").evaluate((p) => [...p.querySelectorAll("*")].some((el) => el.children.length === 0 && /needs an invitation/.test(el.textContent || "") && el.getClientRects().length > 0)), false, "signed out, the panel says a nomination needs an invitation");
        await page.evaluate(() => document.getElementById("contribute-close")?.click());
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

// a pair of synthetic cases of their own for the freshness test, so the
// requests it applies touch no other test's sentinel
// each engine's pass places its pair apart from the last pass's, which the
// shared kit backend keeps
async function importFresh(engine) {
  const batch = "kit-fresh-" + randomUUID().slice(0, 8);
  const lon = 174.7835 + Math.max(0, ENGINES.indexOf(engine)) * 0.001 + (engine === "webkit" ? 0.001 : 0);
  const mk = (word, lat) => ({
    source_ref: "kit-fresh/" + batch + "/" + word, name: "Synthetic Chapel " + word, area_label: "Synthetic Bay", tradition: "christian", country_code: "NZ",
    location: { lat, lon }, location_precision: "exact", radius_m: 0,
    placement: { method: "source", by: "kit import", at: "2026-12-08", source: "synthetic sentinel source" },
    venue_type: "worship_building", source_withholds: false, sensitivity_queue: "none", worship_prohibited: false,
    reasons: ["not_yet_checked"], credit: { kind: "source", key: "synthetic" }, status: "unverified", rating: "yes",
  });
  const out = await call("kit-service", "mutation", "openCases:importLeads", { source_id: batch, cases: [mk("Rowan", -41.2756), mk("Holly", -41.2744)] });
  const id = (word) => out.results.find((r) => r.source_ref.endsWith("/" + word)).case_id;
  return { rowan: id("Rowan"), holly: id("Holly") };
}
async function applyRequest(caseId, kind) {
  await call(null, "mutation", "openCases:requestChange", { caseId, kind });
  const queue = await call("kit-reviewer", "query", "openCases:reviewQueue", {});
  for (const r of queue.requests.filter((q) => q.case_id === caseId)) await call("kit-reviewer", "mutation", "openCases:applyRequest", { requestId: r.request_id, apply: true });
}
async function clickCase(page, id) {
  await page.waitForFunction(([layer, want]) => {
    const m = window.map;
    return Boolean(m && m.getLayer(layer) && m.queryRenderedFeatures({ layers: [layer] }).some((f) => String(f.properties.id) === want));
  }, [OC_POINTS, id], { timeout: 15000, polling: 100 });
  const target = (await renderedCases(page)).find((f) => f.id === id);
  await page.mouse.click(target.x, target.y);
  const card = page.locator(".oc-popup").first();
  await card.waitFor({ state: "visible", timeout: 10000 });
  return card;
}

for (const engine of ENGINES) {
  const options = engine === "webkit" ? { ...LAPTOP, serviceWorkers: "block" } : LAPTOP;
  test(engine + " laptop: freshness: a request applied on the backend reaches the open card (removed, it closes and says so; masked, it is drawn again without the name)", { skip: noBackend }, async () => {
    await seed();
    const fresh = await importFresh(engine);
    const browser = await launch(engine);
    try {
      const { context, record } = await guardedContext(browser, options);
      await context.addInitScript((k) => { try { localStorage.setItem(k, "1"); } catch {} }, STORE_KEY);
      const page = await context.newPage();
      await openMap(page);
      let card = await clickCase(page, fresh.rowan);
      assert.match(await card.textContent(), /Synthetic Chapel Rowan/);
      await applyRequest(fresh.rowan, "remove");
      // the tab comes back into view: the layer asks whether it is stale
      await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
      await page.locator(".oc-popup").waitFor({ state: "detached", timeout: 15000 });
      await page.waitForFunction(() => /no longer shown on the map/.test(document.getElementById("map-status")?.textContent || ""), null, { timeout: 5000 });
      await page.waitForFunction(([layer, gone]) => !window.map.queryRenderedFeatures({ layers: [layer] }).some((f) => String(f.properties.id) === gone), [OC_POINTS, fresh.rowan], { timeout: 10000, polling: 100 });
      card = await clickCase(page, fresh.holly);
      assert.match(await card.textContent(), /Synthetic Chapel Holly/);
      await applyRequest(fresh.holly, "mask");
      await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
      await page.waitForFunction(() => {
        const el = document.querySelector(".oc-popup");
        return Boolean(el) && !/Synthetic Chapel Holly/.test(el.textContent || "");
      }, null, { timeout: 15000, polling: 100 });
      assert.deepEqual(record.liveAttempts, []);
      assert.deepEqual(record.foreignBackendCalls, []);
    } finally {
      await browser.close();
    }
  });

  test(engine + " laptop: the card's links and the invitation's action hold 4.5:1 on their surface in both themes", { skip: noBackend }, async () => {
    const { ids } = await seed();
    const browser = await launch(engine);
    try {
      const { context, record } = await guardedContext(browser, options);
      await context.addInitScript((k) => { try { localStorage.setItem(k, "1"); } catch {} }, STORE_KEY);
      const page = await context.newPage();
      await openMap(page);
      await clickCase(page, ids.marae);
      for (const theme of ["dark", "light"]) {
        const found = await page.evaluate((theme) => {
          document.documentElement.setAttribute("data-theme-effective", theme);
          // the invitation shows only where coverage is thin; its markup, in the chrome, stands in here
          if (!document.getElementById("invite-add")) {
            const div = document.createElement("div");
            div.id = "invite-add";
            div.className = "invite-add";
            div.innerHTML = '<p class="invite-add-text">Few places here yet. <button type="button" id="invite-add-go" class="invite-add-go">Nominate missing PoW</button></p>';
            (document.querySelector(".map-chrome") || document.body).appendChild(div);
          }
          document.getElementById("invite-add").hidden = false;
          const rgb = (s) => (s.match(/[\d.]+/g) || []).map(Number);
          const lum = ([r, g, b]) => { const f = (c) => { c /= 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
          const over = (top, under) => { const a = top[3] === undefined ? 1 : top[3]; return [0, 1, 2].map((i) => top[i] * a + under[i] * (1 - a)); };
          // the surface: the painted ancestors laid over white and over black (the map below), the worse taken
          const surface = (el) => {
            const layers = [];
            for (let n = el; n && n !== document.documentElement; n = n.parentElement) {
              const c = rgb(getComputedStyle(n).backgroundColor);
              if (c.length >= 3 && (c[3] === undefined || c[3] > 0)) { layers.push(c); if (c[3] === undefined || c[3] >= 1) break; }
            }
            return [[255, 255, 255], [0, 0, 0]].map((base) => layers.reduceRight((under, top) => over(top, under), base));
          };
          const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
          return [...document.querySelectorAll(".oc-popup .oc-actions .counts-link, #invite-add-go")].filter((el) => el.getClientRects().length).map((el) => {
            const ink = rgb(getComputedStyle(el).color);
            return { what: el.id || el.textContent.trim(), ratio: Math.min(...surface(el).map((s) => ratio(ink, s))) };
          });
        }, theme);
        assert.ok(found.some((f) => f.what === "invite-add-go"), theme + ": the invitation's action is not measured");
        assert.ok(found.length >= 2, theme + ": the card's links are not measured");
        for (const f of found) assert.ok(f.ratio >= 4.5, theme + ": " + f.what + " is " + f.ratio.toFixed(2) + ":1");
      }
      assert.deepEqual(record.liveAttempts, []);
      assert.deepEqual(record.foreignBackendCalls, []);
    } finally {
      await browser.close();
    }
  });

  test(engine + " laptop: signed in, Can you help? hands the case to the contribute panel's report form, naming it", { skip: noBackend }, async () => {
    const { ids } = await seed();
    const browser = await launch(engine);
    try {
      const { context, record } = await guardedContext(browser, options);
      // an invited contributor: never told to ask to join, and given the row to place the case
      await signInStored(context, mintToken(loadOrCreateKeys(KEYS_PATH), "kit-ra"));
      await context.addInitScript((k) => { try { localStorage.setItem(k, "1"); } catch {} }, STORE_KEY);
      const page = await context.newPage();
      await openMap(page);
      const card = await clickCase(page, ids.marae);
      await card.locator("[data-oc-act=help]").click();
      await page.locator("#contribute-panel").waitFor({ state: "visible", timeout: 10000 });
      assert.equal(await card.locator(".oc-sign-in").count(), 0, "signed in, sign-in is offered");
      const about = await page.locator("#report-open-case").textContent();
      assert.match(about || "", /^About: .+ \(nominated, not yet checked\)\.$/);
      // the case attached is the one whose card was pressed (an earlier
      // engine's pass may have drawn its own marae at the same point)
      const pressed = await card.locator("[data-open-case]").first().getAttribute("data-open-case");
      assert.match(pressed || "", /^oc-\d+$/);
      assert.equal(await page.locator("#contribute-report").getAttribute("data-open-case"), pressed);
      // the report form is the signed-in route: no invitation note, no "Ask to join", and the case's own row
      const help = page.locator("#contribute-report #pow-open-case-help");
      await help.waitFor({ state: "visible", timeout: 10000 });
      assert.equal(await help.getAttribute("data-case"), pressed);
      for (const id of ["#report-missing-note", "#report-missing-join", "#report-missing"]) assert.equal(await page.locator(id).isVisible(), false, id + " shows to a signed-in contributor");
      assert.equal(await page.locator("#contribute-report").evaluate((form) => [...form.querySelectorAll("*")].some((el) => el.children.length === 0 && /needs an invitation|Ask to join/.test(el.textContent || "") && el.getClientRects().length > 0)), false, "an invitation or Ask to join shows");
      await page.screenshot({ path: join(OUT, engine + "-laptop-help-signed-in.png") });
      await help.locator('[data-act="open-case-pin"]').click();
      await page.locator(".pow-pin-bar").waitFor({ state: "visible", timeout: 5000 });
      assert.deepEqual(record.liveAttempts, []);
      assert.deepEqual(record.foreignBackendCalls, []);
    } finally {
      await browser.close();
    }
  });
}

// a signed-in account the project never invited may nominate: the panel offers "Nominate missing PoW", refuses nothing, and the
// author reads the nomination's status at once
for (const engine of ENGINES) {
  const options = engine === "webkit" ? { ...LAPTOP, serviceWorkers: "block" } : LAPTOP;
  test(engine + " laptop: an uninvited signed-in account is offered Nominate missing PoW, nominates with a pin and reads its status", { skip: noBackend }, async () => {
    await seed();
    const browser = await launch(engine);
    try {
      const { context, record } = await guardedContext(browser, options);
      await signInStored(context, mintToken(loadOrCreateKeys(KEYS_PATH), "kit-unlinked"));
      await context.addInitScript((k) => { try { localStorage.setItem(k, "1"); } catch {} }, STORE_KEY);
      const page = await context.newPage();
      await openMap(page);
      await page.waitForFunction(() => document.body.classList.contains("pow-nominator"), null, { timeout: 15000 });
      assert.equal(await page.locator(".pow-session-note").count(), 0, "the sign-in is called refused");
      await page.click("#contribute-toggle");
      await page.locator("#contribute-panel").waitFor({ state: "visible" });
      const nominate = page.locator("#pow-report-nominate");
      await nominate.waitFor({ state: "visible", timeout: 10000 });
      assert.equal(await page.locator("#report-missing-note").isVisible(), false, "the invitation note shows");
      await page.screenshot({ path: join(OUT, engine + "-laptop-uninvited-panel.png") });
      await nominate.click();
      await page.locator(".pow-pin-bar").waitFor({ state: "visible", timeout: 5000 });
      const size = page.viewportSize();
      await page.mouse.click(Math.round(size.width * 0.3), Math.round(size.height * 0.7));
      const form = page.locator(".pow-nominator-form");
      await form.waitFor({ state: "visible", timeout: 10000 });
      // letters only: a number in a name reads as an address to the screen
      const word = randomUUID().replace(/[^a-f]/g, "").slice(0, 4) || "aa";
      await form.locator('input[name="name"]').fill("Synthetic Chapel Juniper " + word);
      await form.locator('select[name="tradition"]').selectOption("christian");
      await form.locator('select[name="venue"]').selectOption("worship_building");
      await form.locator('button[type="submit"]').click();
      await page.waitForFunction(() => document.querySelector(".pow-nominator-form")?.getAttribute("data-status"), null, { timeout: 15000 });
      assert.match(await form.locator(".pow-saved").textContent(), /^Sent\. On the map as not yet checked\.$/);
      // the layer reads the cases again: the author's own case is drawn, and
      // their nominations are listed with the state of each
      const sent = await form.getAttribute("data-case");
      assert.match(sent || "", /^oc-\d+$/);
      assert.ok(await casesDrawn(page, sent), "the author's own case is not drawn after sending");
      await form.locator(".pow-mine li[data-case='" + sent + "']").waitFor({ state: "visible", timeout: 10000 });
      assert.match(await form.locator(".pow-mine li[data-case='" + sent + "']").textContent(), /On the map as not yet checked/);
      await page.screenshot({ path: join(OUT, engine + "-laptop-uninvited-sent.png") });
      // Can you help? on that case: the pin's nomination carries the case
      await page.evaluate(() => { for (const b of document.querySelectorAll(".maplibregl-popup-close-button")) b.click(); });
      const card = await clickCase(page, sent);
      // the case attached is the one whose card was pressed (an earlier
      // engine's pass may have drawn its own case at the same point)
      const pressed = await card.locator("[data-open-case]").first().getAttribute("data-open-case");
      assert.match(pressed || "", /^oc-\d+$/);
      await card.locator("[data-oc-act=help]").click();
      const help = page.locator("#contribute-report #pow-open-case-help");
      await help.waitFor({ state: "visible", timeout: 10000 });
      await help.locator('[data-act="open-case-pin"]').click();
      await page.locator(".pow-pin-bar").waitFor({ state: "visible", timeout: 5000 });
      await page.mouse.click(Math.round(size.width * 0.7), Math.round(size.height * 0.75));
      const helpForm = page.locator(".pow-nominator-form").last();
      await helpForm.waitFor({ state: "visible", timeout: 10000 });
      assert.equal(await helpForm.locator(".pow-helps").getAttribute("data-case"), pressed);
      await helpForm.locator('input[name="name"]').fill("Synthetic Chapel Juniper " + word);
      await helpForm.locator('select[name="venue"]').selectOption("worship_building");
      await helpForm.locator('button[type="submit"]').click();
      await page.waitForFunction(() => [...document.querySelectorAll(".pow-nominator-form")].pop()?.getAttribute("data-case"), null, { timeout: 15000 });
      const helper = await helpForm.getAttribute("data-case");
      const mine = await call("kit-unlinked", "query", "openCases:mine", {});
      assert.equal(mine.cases.find((c) => c.case_id === helper)?.helps_case, pressed, "the nomination does not carry the case it helps");
      assert.deepEqual(record.liveAttempts, []);
      assert.deepEqual(record.foreignBackendCalls, []);
    } finally {
      await browser.close();
    }
  });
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
