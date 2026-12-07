#!/usr/bin/env node
// open-case timings: first paint and panning on the public map with the
// layer for places not yet confirmed off and on, on this checkout and on a
// base checkout (main), each unthrottled and throttled, N cold runs per
// figure (default 20), reported as median and 90th centile.
//
//   POW_KIT_CLOUD=http://127.0.0.1:3260 POW_OC_BASE_ROOT=/path/to/main \
//     node tools/portal-kit/open-cases-timings.mjs
//
// the kit's backend must be up (node tools/portal-kit/run.mjs up); this
// script serves the two checkouts itself through the kit's server, in turn
// on one port, POW_OC_PORT (default 8000: the places tiles answer only that
// origin), so both read the same backend and the same tiles, and the runs
// are interleaved (base and branch, off and on, then the next run). figures:
//   fcp           navigation to first contentful paint
//   first idle    navigation to the map's first idle
//   layer drawn   (on only) first idle to the open-case layer present with
//                 its cases loaded, or the possible rings on the base
//   pan settle    a 400 px pan to its last frame, the tiles loaded (median of 5 pans)
//   pan frame p90 the 90th centile frame interval during a 600 ms animated pan
// "on" sets the remembered switch before load and ticks it after the first
// idle if the page did not, so the base (which remembers nothing) shows its
// possible or former rings. the throttled profile is chromium's devtools
// throttle (9 Mbps down, 1.5 up, 60 ms, cpu 4x), as in timings.mjs.
// options: POW_KIT_RUNS, POW_KIT_PROFILES (unthrottled,throttled),
// POW_OC_CONDITIONS (base-off,base-on,branch-off,branch-on), POW_KIT_OUT
// every browser this starts answers the basemap from the kit's stand-in
import "./lib/maptiler-stub.mjs";
import { mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { KIT_DIR, REPO } from "./lib/backend.mjs";
import { LAPTOP, guardedContext, launch } from "./lib/browser.mjs";
import { assertLocalBackend, localTargets } from "./lib/local-switch.mjs";
import { startServer } from "./lib/serve.mjs";

const RUNS = Number(process.env.POW_KIT_RUNS || 20);
const PROFILES = (process.env.POW_KIT_PROFILES || "unthrottled,throttled").split(",");
const CONDITIONS = (process.env.POW_OC_CONDITIONS || "base-off,base-on,branch-off,branch-on").split(",");
const OUT = process.env.POW_KIT_OUT || join(KIT_DIR, "out");
const CLOUD = process.env.POW_KIT_CLOUD;
if (!CLOUD) throw new Error("open-cases-timings: POW_KIT_CLOUD (the kit's local backend) is unset");
assertLocalBackend(CLOUD);
const BRANCH_ROOT = resolve(process.env.POW_KIT_ROOT || REPO);
const BASE_ROOT = process.env.POW_OC_BASE_ROOT ? resolve(process.env.POW_OC_BASE_ROOT) : null;
if (CONDITIONS.some((c) => c.startsWith("base")) && !BASE_ROOT) throw new Error("open-cases-timings: POW_OC_BASE_ROOT (a checkout of main) is unset");
const PORT = Number(process.env.POW_OC_PORT || 8000);
const cloudPort = Number(new URL(CLOUD).port);
const targets = localTargets({ cloudPort, sitePort: Number(process.env.POW_KIT_SITE_PORT || cloudPort + 1) });
const THROTTLE = { network: { offline: false, latency: 60, downloadThroughput: 9e6 / 8, uploadThroughput: 1.5e6 / 8 }, cpu: 4 };
const CAMERA = "#map=15/-41.2750/174.7810";
const STORE_KEY = "pow:unconfirmed-places:v1";

// one server at a time on the port, holding the checkout the run needs
let served = { root: null, server: null };
async function serve(root) {
  if (served.root === root) return;
  if (served.server) {
    served.server.closeAllConnections?.();
    await new Promise((r) => served.server.close(() => r()));
  }
  served = { root, server: await startServer({ root, port: PORT, targets }) };
}
const SITE = "http://localhost:" + PORT;
const rootFor = (condition) => (condition.startsWith("base") ? BASE_ROOT : BRANCH_ROOT);

async function throttle(context, page, profile) {
  if (profile !== "throttled") return;
  const cdp = await context.newCDPSession(page);
  await cdp.send("Network.enable");
  await cdp.send("Network.emulateNetworkConditions", THROTTLE.network);
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: THROTTLE.cpu });
}

async function oneRun(browser, condition, profile) {
  const on = condition.endsWith("-on");
  const { context, record } = await guardedContext(browser, LAPTOP);
  if (on) await context.addInitScript((k) => { try { localStorage.setItem(k, "1"); } catch {} }, STORE_KEY);
  const page = await context.newPage();
  await throttle(context, page, profile);
  const t0 = Date.now();
  await page.goto(SITE + "/apps/global/" + CAMERA, { waitUntil: "load" });
  await page.waitForFunction(() => window.__DATAMAP_FIRST_IDLE__ === true, null, { timeout: 60000, polling: 50 });
  const firstIdle = Date.now() - t0;
  const fcp = await page.evaluate(() => (performance.getEntriesByName("first-contentful-paint")[0] || {}).startTime ?? null);
  let layerDrawn = null;
  if (on) {
    const t1 = Date.now();
    await page.evaluate(() => {
      const box = document.getElementById("countsPossibleToggle");
      if (box && !box.checked) { const d = document.getElementById("counts-more"); if (d) d.open = true; box.click(); }
    });
    // the open-case layer with its cases, or (the base) the possible rings
    await page.waitForFunction(() => {
      const m = window.map;
      if (!m) return false;
      if (m.getLayer("pow-oc-points")) return Boolean(m.getSource("pow-oc-points")) && m.areTilesLoaded() && !m.isMoving();
      return m.getStyle().layers.some((l) => /possible/i.test(l.id) && m.getLayoutProperty(l.id, "visibility") !== "none");
    }, null, { timeout: 30000, polling: 50 }).catch(() => null);
    await page.evaluate(() => Promise.race([new Promise((r) => (window.map.loaded() ? r() : window.map.once("idle", r))), new Promise((r) => setTimeout(r, 15000))]));
    layerDrawn = Date.now() - t1;
  }
  const pans = await page.evaluate(async () => {
    const m = window.map;
    // a map that never settles is recorded as such, not waited on
    const within = (p, ms) => Promise.race([p, new Promise((r) => setTimeout(() => r("timeout"), ms))]);
    // settled: the last frame drawn before 300 ms with no frame, the tiles
    // loaded and the map still (the map's idle event proved unreliable
    // after a jump in a background page)
    const settled = (t) => new Promise((resolve) => {
      let lastRender = performance.now();
      const onRender = () => { lastRender = performance.now(); };
      m.on("render", onRender);
      const check = () => {
        const now = performance.now();
        if (now - lastRender >= 300 && !m.isMoving() && m.areTilesLoaded()) { m.off("render", onRender); resolve(lastRender - t); return; }
        if (now - t > 15000) { m.off("render", onRender); resolve("timeout"); return; }
        setTimeout(check, 25);
      };
      setTimeout(check, 25);
    });
    const settle = [];
    for (let i = 0; i < 5; i += 1) {
      const t = performance.now();
      m.panBy([i % 2 ? -400 : 400, 0], { duration: 0 });
      const got = await settled(t);
      settle.push(got === "timeout" ? Infinity : got);
    }
    settle.sort((a, b) => a - b);
    // frame intervals during an animated pan
    const gaps = [];
    let last = performance.now();
    let going = true;
    const tick = () => { const now = performance.now(); gaps.push(now - last); last = now; if (going) requestAnimationFrame(tick); };
    requestAnimationFrame(tick);
    await within(new Promise((r) => { m.once("moveend", r); m.panBy([300, 120], { duration: 600 }); }), 15000);
    going = false;
    gaps.sort((a, b) => a - b);
    return { settle: Number.isFinite(settle[2]) ? settle[2] : null, unsettled: settle.filter((x) => !Number.isFinite(x)).length, frameP90: gaps.length ? gaps[Math.min(gaps.length - 1, Math.floor(gaps.length * 0.9))] : null };
  });
  await context.close();
  return { fcp, firstIdle, layerDrawn, panSettle: pans.settle, panUnsettled: pans.unsettled, panFrameP90: pans.frameP90, liveAttempts: record.liveAttempts.length, errors: record.errors.length };
}

const quantile = (xs, q) => {
  const v = xs.filter((x) => typeof x === "number" && Number.isFinite(x)).sort((a, b) => a - b);
  if (!v.length) return null;
  const i = (v.length - 1) * q;
  const lo = Math.floor(i), hi = Math.ceil(i);
  return v[lo] + (v[hi] - v[lo]) * (i - lo);
};
const fmt = (x) => (x === null ? "-" : Math.round(x) + " ms");

const results = {};
const browser = await launch("chromium");
try {
  for (const profile of PROFILES) {
    for (const condition of CONDITIONS) results[profile + " " + condition] = [];
    for (let i = 0; i < RUNS; i += 1) {
      for (const condition of CONDITIONS) {
        await serve(rootFor(condition));
        try { results[profile + " " + condition].push(await oneRun(browser, condition, profile)); } catch (error) { results[profile + " " + condition].push({ failed: String(error).slice(0, 200) }); }
        process.stdout.write(".");
      }
    }
  }
} finally {
  await browser.close();
  if (served.server) { served.server.closeAllConnections?.(); served.server.close(); }
}
process.stdout.write("\n");

const FIGURES = [["fcp", "fcp"], ["firstIdle", "first idle"], ["layerDrawn", "layer drawn"], ["panSettle", "pan settle"], ["panFrameP90", "pan frame p90"]];
// no machine paths in the table: the checkouts are named by their role
const lines = ["open-case timings, " + new Date().toISOString().slice(0, 16) + "Z, " + RUNS + " runs per figure, interleaved (chromium, 1280x800, port " + PORT + ")", ""];
lines.push("| Profile | Condition | " + FIGURES.map(([, l]) => l + " median / p90").join(" | ") + " | failed runs | pans unsettled | live attempts |");
lines.push("| --- | --- | " + FIGURES.map(() => "---").join(" | ") + " | --- | --- | --- |");
for (const [key, runs] of Object.entries(results)) {
  const [profile, condition] = key.split(" ");
  const ok = runs.filter((r) => !r.failed);
  lines.push("| " + profile + " | " + condition + " | " + FIGURES.map(([f]) => fmt(quantile(ok.map((r) => r[f]), 0.5)) + " / " + fmt(quantile(ok.map((r) => r[f]), 0.9))).join(" | ") + " | " + (runs.length - ok.length) + " | " + ok.reduce((a, r) => a + (r.panUnsettled || 0), 0) + " | " + ok.reduce((a, r) => a + r.liveAttempts, 0) + " |");
}
mkdirSync(OUT, { recursive: true });
writeFileSync(join(OUT, "open-cases-timings.txt"), lines.join("\n") + "\n");
writeFileSync(join(OUT, "open-cases-timings.json"), JSON.stringify(results, null, 2));
console.log(lines.join("\n"));
process.exit(0);
