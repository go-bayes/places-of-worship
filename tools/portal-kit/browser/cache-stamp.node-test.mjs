// a1 (browser): a phone that holds an earlier runtime in the map's service
// worker runs the new runtime after a release. the test serves the
// repository from its own loopback server in two phases: first an earlier
// build (the page at an earlier runtime stamp, a runtime that does not mark
// itself, and the worker at an earlier version), which the worker keeps;
// then the current build. the worker reads a page from its cache and
// refreshes it behind, and carries the earlier version's pages across an
// update, so the earlier runtime may run until the updated worker takes
// control and keeps the refreshed page; the load after that must run the new
// runtime, and the earlier version's page cache must be gone. the
// server sends no-cache, as the host does once a page's ten-minute max-age
// has passed. every hosted backend is blocked (dns in chromium, route and
// websocket route in every engine) and counted, the basemap host is answered
// by the kit's stand-in, and every other outside host but the place tiles'
// is refused; the page is signed out
import assert from "node:assert/strict";
import { existsSync, readFileSync, statSync } from "node:fs";
import { createServer } from "node:http";
import { extname, join, normalize, resolve } from "node:path";
import test, { after, before } from "node:test";
import { HOSTED, LAPTOP, PHONE, launch } from "../lib/browser.mjs";

const engine = process.env.POW_KIT_BROWSER || "chromium";
const ROOT = resolve(process.env.POW_KIT_ROOT || process.cwd());
const INDEX = "apps/global/index.html";
const RUNTIME = "apps/regions/_shared/region-map.min.js";
const NEW = readFileSync(join(ROOT, INDEX), "utf8").match(/region-map\.min\.js\?v=([A-Za-z0-9]+)/)[1];
const SW = readFileSync(join(ROOT, "apps/map-sw.js"), "utf8").match(/const SW_VERSION = "([^"]+)"/)[1];
const OLD = `old${NEW}`;
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".json": "application/json; charset=utf-8", ".geojson": "application/geo+json", ".svg": "image/svg+xml", ".png": "image/png", ".woff2": "font/woff2", ".pbf": "application/x-protobuf" };
let phase = "old";
let server = null;
let base = "";
let browser = null;

// the earlier build, made from the current files: the page at the earlier
// stamp, a runtime that marks itself as the earlier one, and the worker at
// the earlier version
function serveText(path, text) {
  if (phase !== "old") return text;
  if (path === INDEX) return text.split(`region-map.min.js?v=${NEW}`).join(`region-map.min.js?v=${OLD}`);
  if (path === RUNTIME) return text.split("__POW_RUNTIME_V__").join("__POW_OLD_RUNTIME__");
  if (path === "apps/map-sw.js") return text.replace(`const SW_VERSION = "${SW}"`, `const SW_VERSION = "${SW}old"`);
  return text;
}

before(async () => {
  server = createServer((req, res) => {
    const url = new URL(req.url, "http://127.0.0.1");
    let rel = normalize(decodeURIComponent(url.pathname)).replace(/^\/+/, "");
    if (rel.endsWith("/") || rel === "") rel += "index.html";
    const file = join(ROOT, rel);
    if (!file.startsWith(ROOT) || rel.split("/").some((p) => p.startsWith(".")) || (!rel.startsWith("apps/") && rel !== "schemas/denomination-taxonomy.json") || !existsSync(file) || !statSync(file).isFile()) {
      res.writeHead(404).end();
      return;
    }
    const type = TYPES[extname(file)] || "application/octet-stream";
    const headers = { "content-type": type, "cache-control": "no-cache" };
    if (/^(text|application\/javascript)/.test(type) || type.startsWith("text/javascript")) res.writeHead(200, headers).end(serveText(rel, readFileSync(file, "utf8")));
    else res.writeHead(200, headers).end(readFileSync(file));
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${server.address().port}`;
  browser = await launch(engine);
});
after(async () => {
  if (browser) await browser.close();
  if (server) server.close();
});

async function context(size, stall) {
  const ctx = await browser.newContext({ ...size, serviceWorkers: "allow" });
  const attempts = [];
  // nothing leaves the machine: hosted backends counted and refused, every
  // other outside host refused (the page draws without a basemap)
  await ctx.route((url) => /^https?:$/.test(url.protocol) && url.hostname !== "127.0.0.1", (route) => {
    const host = new URL(route.request().url()).hostname;
    // the place tiles answer at once and empty (204, as the host answers a
    // tile with no places), so the map loads and the worker registers without
    // waiting on an outside host (a ci-only timeout of the first test); the
    // basemap host never reaches this handler: the kit's stand-in answers it
    // (lib/maptiler-stub.mjs)
    if (host === "tiles.placemap.org") return route.fulfill({ status: 204, headers: { "access-control-allow-origin": "*" } });
    if (HOSTED.test(host)) attempts.push(route.request().url().split("?")[0]);
    return route.abort();
  });
  if (typeof ctx.routeWebSocket === "function") await ctx.routeWebSocket(HOSTED, (ws) => { attempts.push(ws.url().split("?")[0]); ws.close(); });
  // a slow connection: after the release, the switch reads the workers make
  // go unanswered until the context closes. a read that never answers must
  // not hold the updated worker back (a worker activates only once the worker
  // in control has no event still running)
  let release = () => {};
  const released = new Promise((r) => { release = r; });
  if (stall) {
    await ctx.route((url) => url.hostname === "127.0.0.1" && url.pathname.endsWith("/apps/sw-switch.json"), async (route) => {
      if (phase !== "new" || !route.request().serviceWorker()) return route.fallback();
      await released;
      return route.abort().catch(() => {});
    });
  }
  return { ctx, attempts, release };
}

// a step that must answer within ms, or fail with its reason
// the timer is cleared once the step answers: one left running kept this file's
// process open for up to 40 s after its last test
const within = (ms, promise, why) => {
  let timer;
  const late = new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(`${why} (no answer in ${ms / 1000} s)`)), ms); });
  return Promise.race([promise, late]).finally(() => clearTimeout(timer));
};

// a load after the release: committed is enough, as the runtime's own mark is
// awaited next; a hang names the worker's state (a failure seen only in the
// kit's full run, round 5 repair)
async function load(page, url, ran) {
  await page.goto(url, { waitUntil: "commit", timeout: 60000 }).catch(async (error) => {
    const st = await page.evaluate(async () => { const reg = await navigator.serviceWorker.getRegistration(); return { controller: navigator.serviceWorker.controller?.state ?? null, waiting: Boolean(reg?.waiting), installing: Boolean(reg?.installing) }; }).catch(() => null);
    throw new Error(`a load after the release did not commit in 60 s; worker ${JSON.stringify(st)}; ran ${ran.join(", ")} (${String(error).split("\n")[0]})`);
  });
}

// which runtime the page ran: the current one marks itself with its stamp
async function ranRuntime(page) {
  await page.waitForFunction(() => window.__POW_RUNTIME_V__ !== undefined || window.__POW_OLD_RUNTIME__ !== undefined, null, { timeout: 30000 });
  return page.evaluate(() => window.__POW_RUNTIME_V__ ?? `earlier:${window.__POW_OLD_RUNTIME__}`);
}

for (const [label, size, stall] of [["laptop", LAPTOP, false], ["375 px", PHONE, false], ["laptop, the workers' switch reads unanswered", LAPTOP, true]]) {
  test(`a1 (${engine}, ${label}): after a release, a worker holding the earlier runtime runs the new one once the updated worker takes control`, { timeout: 180000 }, async (t) => {
    phase = "old";
    // the step under way, named in the log should the test run out of time
    let step = "the earlier build's first load";
    const { ctx, attempts, release } = await context(size, stall);
    // what the worker has in flight and how its registration stood, for a run
    // that stops (a ci-only failure at laptop size)
    const inFlight = new Map();
    const workerLog = [];
    const t0 = Date.now();
    const workerHosts = {};
    ctx.on("request", (r) => { if (r.serviceWorker()) { const h = new URL(r.url()).host; workerHosts[h] = (workerHosts[h] || 0) + 1; } });
    ctx.on("request", (r) => { if (r.serviceWorker()) inFlight.set(r, `${Math.round((Date.now() - t0) / 1000)}s ${r.method()} ${r.url().split("?")[0].slice(0, 120)}`); });
    ctx.on("requestfinished", (r) => inFlight.delete(r));
    ctx.on("requestfailed", (r) => inFlight.delete(r));
    // the events each worker holds open, as the worker counts them
    let holding = [];
    const readHolding = async () => {
      holding = await Promise.all(ctx.serviceWorkers().map((w) => within(5000, w.evaluate(() => ({ version: self.__powMapSw?.version, state: self.serviceWorker?.state, holding: self.__powMapSw?.holding })), "").catch(() => ({ url: w.url().split("?")[0], read: "no answer" }))));
    };
    const diagnosis = () => `worker states ${JSON.stringify(workerLog.slice(-12))}; events the workers hold ${JSON.stringify(holding)}; worker requests in flight ${inFlight.size}: ${[...inFlight.values()].slice(0, 12).join(" | ")}`;
    const overrun = setTimeout(() => console.log(`a1 ${engine} ${label}: still at "${step}" after 170 s; ${diagnosis()}`), 170000);
    t.after(async () => {
      clearTimeout(overrun);
      release();
      await ctx.close();
      assert.deepEqual(attempts, [], "no request or socket reaches a hosted backend");
    });
    const page = await ctx.newPage();
    const errors = [];
    page.on("pageerror", (e) => errors.push(String(e).slice(0, 160)));
    page.on("requestfailed", (r) => { if (!/convex/.test(r.url())) errors.push(`failed ${r.url().slice(0, 100)} ${r.failure()?.errorText}`); });
    const url = `${base}/apps/global/`;
    await page.goto(url, { waitUntil: "domcontentloaded", timeout: 60000 });
    // the worker takes the page and keeps the earlier runtime under its stamp
    const kept = new URL(`../regions/_shared/region-map.min.js?v=${OLD}`, url).href;
    step = "the earlier worker keeping the earlier runtime";
    const until = Date.now() + 60000;
    for (;;) {
      const state = await page.evaluate(async (href) => ({ secure: window.isSecureContext, worker: "serviceWorker" in navigator, active: Boolean(navigator.serviceWorker && (await navigator.serviceWorker.getRegistration())?.active), kept: Boolean(window.caches && (await caches.match(href))), caches: window.caches ? await caches.keys() : null, loaded: Boolean(window.map && window.map.loaded()) }), kept);
      if (state.active && state.kept) break;
      assert.ok(Date.now() < until, `the earlier worker kept the earlier runtime within a minute: ${JSON.stringify(state)} ${errors.slice(0, 8).join(" | ")}`);
      await page.waitForTimeout(500);
    }
    await page.goto(url, { waitUntil: "domcontentloaded", timeout: 60000 });
    assert.ok(await page.evaluate(() => Boolean(navigator.serviceWorker.controller)), "the earlier worker answers the page");
    assert.equal(await ranRuntime(page), `earlier:${OLD}`, "the earlier build runs from the worker");

    // let the earlier map finish its opening requests before the release.
    // the runtime stamp is set while the document is still loading. reloading
    // then can cancel a request through the worker under browser automation.
    await page.waitForFunction(() => window.map && window.map.loaded(), null, { timeout: 30000 });
    await page.waitForLoadState("networkidle", { timeout: 20000 });

    // the release: the test waits for the updated worker to take control
    // (activated, the earlier version's page cache gone) rather than counting
    // loads. a waiting worker activates once the earlier worker's page is
    // navigated away, so the wait navigates while a worker waits (round 5 repair)
    phase = "new";
    step = "the first load after the release";
    const ran = [];
    await load(page, url, ran);
    ran.push(await within(40000, ranRuntime(page), `the page ran no runtime after a load; ran ${ran.join(", ")}`));
    step = "the updated worker taking control";
    const takeover = Date.now() + 90000;
    // let the navigation start its own update check. forcing another one
    // while the page is still starting can leave chromium waiting to activate.
    let lastCheck = Date.now();
    let waitingSince = null;
    for (;;) {
      const st = await within(15000, page.evaluate(async () => {
        const reg = await navigator.serviceWorker.getRegistration();
        return { controller: navigator.serviceWorker.controller?.state ?? null, installing: reg?.installing?.state ?? false, waiting: reg?.waiting?.state ?? false, active: reg?.active?.state ?? null, shells: (await caches.keys()).filter((k) => k.startsWith("pow-map-shell-")) };
      }), `the page did not report its worker's state; ran ${ran.join(", ")}`);
      const seen = JSON.stringify(st);
      if (workerLog.at(-1)?.st !== seen) workerLog.push({ at: Math.round((Date.now() - t0) / 1000), st: seen });
      if (st.controller === "activated" && st.active === "activated" && !st.installing && !st.waiting && st.shells.length === 1 && st.shells[0] === `pow-map-shell-${SW}`) break;
      assert.ok(Date.now() < takeover, `waited 90 s for the updated worker (${SW}) to activate and take control of the page; ran ${ran.join(", ")}; ${diagnosis()}`);
      await readHolding();
      if (st.waiting) {
        // the browser activates the waiting worker once the earlier worker
        // holds no event open, so the page is left idle, as a visitor's page
        // is (a load in a tight loop keeps the earlier worker busy, a ci-only
        // failure). should it still wait after 30 s, the page is loaded again
        waitingSince ??= Date.now();
        if (Date.now() - waitingSince > 30000) {
          waitingSince = Date.now();
          await load(page, url, ran);
          ran.push(await within(40000, ranRuntime(page), `the page ran no runtime after a load; ran ${ran.join(", ")}`));
        }
      } else if (Date.now() - lastCheck > 5000) {
        // ask the browser to look for the updated worker
        lastCheck = Date.now();
        await within(15000, page.evaluate(async () => { await (await navigator.serviceWorker.getRegistration())?.update().catch(() => {}); }), `the page's request for the updated worker did not settle; ran ${ran.join(", ")}; ${diagnosis()}`);
      }
      await page.waitForTimeout(500);
    }
    // the updated worker first answers with the page it carried over and
    // refreshes it behind: the test loads once under the updated worker, waits
    // for the refreshed page to be kept (it names the new runtime; the worker
    // keys a directory's page by its index.html), then loads it
    step = "the refreshed page being kept and run";
    const afterTakeover = ran.length;
    const refreshed = Date.now() + 60000;
    while (ran.at(-1) !== NEW) {
      if (ran.length === afterTakeover) {
        await load(page, url, ran);
        ran.push(await within(40000, ranRuntime(page), `the page ran no runtime after a load; ran ${ran.join(", ")}`));
        continue;
      }
      const kept = await within(15000, page.evaluate(async ({ href, stamp }) => { const r = await caches.match(href); return r ? (await r.text()).includes(`region-map.min.js?v=${stamp}`) : null; }, { href: `${url}index.html`, stamp: NEW }), `the page did not read the worker's kept page; ran ${ran.join(", ")}`);
      assert.ok(kept || Date.now() < refreshed, `waited 60 s for the updated worker to keep the refreshed page naming runtime ${NEW} (kept: ${kept}); ran ${ran.join(", ")}`);
      assert.ok(ran.length - afterTakeover < 3, `the updated worker kept the refreshed page and still served the earlier runtime; ran ${ran.join(", ")}`);
      if (kept) {
        await load(page, url, ran);
        ran.push(await within(40000, ranRuntime(page), `the page ran no runtime after a load; ran ${ran.join(", ")}`));
      } else {
        await page.waitForTimeout(250);
      }
    }
    const shells = await page.evaluate(async () => (await caches.keys()).filter((k) => k.startsWith("pow-map-shell-")));
    assert.equal(ran.at(-1), NEW, `once the updated worker took control and kept the refreshed page, the next load runs the new runtime (ran: ${ran.join(", ")})`);
    assert.deepEqual(shells, [`pow-map-shell-${SW}`], "only the new worker's page cache is left");
    console.log(`a1 ${engine} ${label}: loads after the release until the new runtime ran: ${ran.length} (${ran.join(", ")}); worker requests by host ${JSON.stringify(workerHosts)}; worker states ${JSON.stringify(workerLog)}; events the workers hold ${JSON.stringify(holding)}`);
  });
}
