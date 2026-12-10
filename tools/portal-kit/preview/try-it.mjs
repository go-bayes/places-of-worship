#!/usr/bin/env node
// the operated run of the preview's try-it steps (round 3, p5): a phone-sized
// browser (webkit by default, 375 px) signs in on the branch preview with the
// preview passphrase as each synthetic account and carries one change from
// suggestion to release, with screenshots of each step; then the
// no-fallback check (runNoFallback) at laptop size and 375 px on the same host.
//
//   against the hosted branch preview (after the branch is pushed):
//     node tools/portal-kit/preview/try-it.mjs --site https://<branch>.places-of-worship.pages.dev \
//          --passphrase-file FILE [--engine webkit|chromium] [--out DIR]
//
//   inside the kit (node tools/portal-kit/run.mjs --preview), browser/preview-try-it
//   runs the same steps on a simulated preview host whose requests the browser
//   routes to the kit's site and the preview backend's to the loopback backend.
//
// every browser blocks the live backend: chromium at dns level, every engine
// by route and websocket route. an attempt is recorded and fails the run.
import { existsSync, mkdirSync, readFileSync, readdirSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { chromium, webkit } from "playwright";
// every context answers the basemap host from the kit's stand-in: no
// request reaches maptiler, on a hosted preview or in the kit
import "../lib/maptiler-stub.mjs";

export const LIVE = /pastel-goshawk-398\.convex\.(cloud|site)/;
const PREVIEW_HOSTS = { cloud: "https://bold-fly-61.convex.cloud", site: "https://bold-fly-61.convex.site" };
const PHONE = { viewport: { width: 375, height: 812 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true };
// cloudflare pages answers a page's .html address with a 308 to the address
// without it, so a hosted address is matched with or without the extension
const SIGN_IN = /\/sign-in(\.html)?(\?|#|$)/;
const CATHEDRAL = { name: "Wellington Cathedral of Saint Paul", hash: "#map=16/-41.2780/174.7790" };

// playwright's own chromium, or else the newest headless shell already cached
function chromiumPath() {
  if (existsSync(chromium.executablePath())) return undefined;
  const cache = join(homedir(), "Library/Caches/ms-playwright");
  for (const dir of ["chromium_headless_shell-1243"]) {
    const path = join(cache, dir, "chrome-headless-shell-mac-arm64", "chrome-headless-shell");
    if (existsSync(path)) return path;
  }
  return undefined;
}

// the same for webkit: the machine may hold a newer build than playwright names
function webkitPath() {
  if (existsSync(webkit.executablePath())) return undefined;
  const cache = join(homedir(), "Library/Caches/ms-playwright");
  if (!existsSync(cache)) return undefined;
  const dir = readdirSync(cache).filter((d) => /^webkit-\d+$/.test(d)).sort().reverse()[0];
  return dir && existsSync(join(cache, dir, "pw_run.sh")) ? join(cache, dir, "pw_run.sh") : undefined;
}

// local mode: the simulated preview host's requests go to the kit's site, and
// the preview backend's to the loopback backend. each text file (pages,
// scripts, styles) is served from the checkout unchanged, as cloudflare would
// serve it, so the portals keep their committed live address and an attempt
// on it is seen (and blocked); without a root the kit's rewrite is undone
export async function routeLocal(context, { origin, kitSite, cloud, site, root = null }) {
  const local = { cloud, ws: cloud.replace(/^http/, "ws"), site };
  const undo = (text) => text.split(local.ws).join("wss://bold-fly-61.convex.cloud").split(local.cloud).join(PREVIEW_HOSTS.cloud).split(local.site).join(PREVIEW_HOSTS.site);
  // blob: urls carry their page's origin too; only http requests are routed
  await context.route((url) => /^https?:$/.test(url.protocol) && url.origin === origin, async (route) => {
    const url = new URL(route.request().url());
    const response = await route.fetch({ url: `${kitSite}${url.pathname}${url.search}` });
    const type = response.headers()["content-type"] || "";
    if (/text\/html|javascript|text\/css/.test(type)) {
      const headers = { ...response.headers() };
      delete headers["content-encoding"];
      delete headers["content-length"];
      if (root && response.status() === 200) {
        let path = decodeURIComponent(url.pathname);
        if (path.endsWith("/")) path += "index.html";
        const file = resolve(root, `.${path}`);
        if (file.startsWith(resolve(root)) && existsSync(file)) return route.fulfill({ response, headers, body: readFileSync(file) });
      }
      return route.fulfill({ response, headers, body: undo(await response.text()) });
    }
    return route.fulfill({ response });
  });
  for (const [hosted, target] of [[PREVIEW_HOSTS.cloud, local.cloud], [PREVIEW_HOSTS.site, local.site]]) {
    await context.route((url) => /^https?:$/.test(url.protocol) && url.origin === hosted, async (route) => {
      const url = new URL(route.request().url());
      const response = await route.fetch({ url: `${target}${url.pathname}${url.search}` });
      return route.fulfill({ response });
    });
  }
}

export async function runTryIt({ site, passphrase, engine = "webkit", out, local = null, log = console.log }) {
  if (!passphrase) throw new Error("try-it: no passphrase");
  if (!/^https?:\/\/[a-z0-9-]+\.places-of-worship\.pages\.dev$/.test(site)) throw new Error(`try-it: ${site} is not a branch preview host`);
  mkdirSync(out, { recursive: true });
  const liveAttempts = [];
  const errors = [];
  const steps = [];
  const browser = engine === "chromium"
    ? await chromium.launch({ executablePath: chromiumPath(), args: ["--host-resolver-rules=MAP pastel-goshawk-398.convex.cloud ~NOTFOUND, MAP pastel-goshawk-398.convex.site ~NOTFOUND, MAP maptiler.com ~NOTFOUND, MAP *.maptiler.com ~NOTFOUND"] })
    : await webkit.launch({ executablePath: webkitPath() });
  const context = await browser.newContext({ ...PHONE, serviceWorkers: "block" });
  await context.route((url) => LIVE.test(url.href), (route) => { liveAttempts.push(route.request().url().split("?")[0]); return route.abort(); });
  if (typeof context.routeWebSocket === "function") await context.routeWebSocket(LIVE, (ws) => { liveAttempts.push(ws.url().split("?")[0]); ws.close(); });
  if (local) await routeLocal(context, { origin: site, ...local });
  const page = await context.newPage();
  page.on("pageerror", (e) => errors.push(String(e).slice(0, 300)));
  const step = async (name, fn) => {
    const t0 = Date.now();
    try {
      await fn();
      steps.push({ name, ok: true, ms: Date.now() - t0 });
      log(`try-it: pass  ${name}`);
    } catch (error) {
      steps.push({ name, ok: false, ms: Date.now() - t0, error: String(error).split("\n")[0].slice(0, 300) });
      log(`try-it: FAIL  ${name}: ${String(error).split("\n")[0].slice(0, 300)}`);
      throw error;
    } finally {
      await page.screenshot({ path: join(out, `${String(steps.length).padStart(2, "0")}-${name.replace(/[^a-z0-9]+/gi, "-").toLowerCase()}.png`) }).catch(() => {});
    }
  };
  const card = page.locator(".place-card-popup");
  let revealed = 0;
  // a card shows three open changes and a count (round 5, a4): on a preview
  // that has gathered earlier open changes, this run's own may sit behind it
  const showChange = async (serial) => {
    const change = card.locator(`.pow-change[data-serial="${serial}"]`).first();
    await change.waitFor({ state: "attached", timeout: 30000 });
    if (!(await change.isVisible())) {
      const more = card.locator('button[data-act="more-open"]').first();
      if (await more.isVisible().catch(() => false)) {
        await more.click();
        revealed += 1;
      }
    }
    await change.waitFor({ state: "visible", timeout: 10000 });
    return change;
  };
  const loadMap = async () => {
    await page.goto(`${site}/apps/global/${CATHEDRAL.hash}`);
    await page.waitForFunction(() => window.__DATAMAP_FIRST_IDLE__ === true, null, { timeout: 60000 });
    const note = page.locator("#onboard-dismiss");
    if (await note.isVisible().catch(() => false)) await note.click();
  };
  const openCathedral = async () => {
    await page.waitForFunction((n) => typeof map !== "undefined" && map.queryRenderedFeatures({ layers: ["pow-places-points"] }).some((f) => f.properties.name === n), CATHEDRAL.name, { timeout: 60000 });
    // the tap point is taken only once the camera has come to rest: a load
    // that changes only the address's hash moves the map in place, and a
    // point read mid-move lands on bare map by the time the tap arrives
    await page.waitForFunction((n) => {
      const f = map.queryRenderedFeatures({ layers: ["pow-places-points"] }).find((x) => x.properties.name === n);
      if (!f || map.isMoving()) { window.__tryItLast = null; return false; }
      const p = map.project(f.geometry.coordinates);
      const last = window.__tryItLast;
      window.__tryItLast = p;
      return Boolean(last && Math.abs(last.x - p.x) < 0.5 && Math.abs(last.y - p.y) < 0.5);
    }, CATHEDRAL.name, { timeout: 60000, polling: 150 });
    const pt = await page.evaluate((n) => {
      const f = map.queryRenderedFeatures({ layers: ["pow-places-points"] }).find((x) => x.properties.name === n);
      const p = map.project(f.geometry.coordinates);
      const r = map.getCanvas().getBoundingClientRect();
      return { x: p.x + r.left, y: p.y + r.top };
    }, CATHEDRAL.name);
    // the tap must reach the map's canvas: on the runner a sheet or a link
    // above the point once took the tap and left for another page (the
    // element read after the wait was the NZ review page's map). what covers
    // the point is named, Escape closes an open sheet, and the tap waits
    const cover = () => page.evaluate(({ x, y }) => { const el = document.elementFromPoint(x, y); if (!el || el.closest(".maplibregl-canvas-container")) return null; return `${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ""}.${[...el.classList].join(".")}${el.closest("a[href]") ? ` (link to ${el.closest("a[href]").getAttribute("href")})` : ""}`; }, pt);
    let covered = await cover();
    if (covered) {
      console.log(`try-it: the cathedral's point was covered by ${covered}; closing it`);
      await page.keyboard.press("Escape").catch(() => {});
      await page.waitForFunction(({ x, y }) => { const el = document.elementFromPoint(x, y); return Boolean(el && el.closest(".maplibregl-canvas-container")); }, pt, { timeout: 10000 }).catch(() => {});
      covered = await cover();
      if (covered) throw new Error(`the cathedral's point at (${Math.round(pt.x)}, ${Math.round(pt.y)}) is covered by ${covered}`);
    }
    await page.touchscreen.tap(pt.x, pt.y);
    // on a failure, say what the tap met, so a runner-only failure names its cause
    await card.locator(".popup-title", { hasText: CATHEDRAL.name }).waitFor({ timeout: 15000 }).catch(async (error) => {
      const at = await page.evaluate(({ x, y }) => { const el = document.elementFromPoint(x, y); const cards = [...document.querySelectorAll(".maplibregl-popup .popup-title")].map((e) => e.textContent); return { element: el ? `${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ""}.${[...el.classList].join(".")}` : null, cards, viewport: [innerWidth, innerHeight] }; }, pt).catch(() => null);
      throw new Error(`waited 15 s for the cathedral's card after a tap at (${Math.round(pt.x)}, ${Math.round(pt.y)}); the tap met ${JSON.stringify(at)} (${String(error).split("\n")[0]})`);
    });
  };
  const openContribute = async () => {
    await page.click("#contribute-go");
    await page.locator("#contribute-panel").waitFor({ state: "visible" });
  };
  const signIn = async (subject, phrase = passphrase) => {
    await openContribute();
    await page.click("#contribute-sign-in");
    await page.waitForURL(SIGN_IN);
    await page.locator("#sign-in-preview").waitFor({ state: "visible" });
    await page.fill("#sign-in-preview-passphrase", phrase);
    await page.click(`#sign-in-preview button[data-subject="${subject}"]`);
  };
  const signedIn = async () => {
    await page.waitForURL(/\/apps\/global\/(#|$)/, { timeout: 20000 });
    await page.waitForFunction(() => document.body.classList.contains("pow-signed-in"), null, { timeout: 30000 });
  };
  const signOut = async () => {
    await openContribute();
    await Promise.all([page.waitForNavigation(), page.click("#pow-sign-out")]);
  };
  let serial = "";
  let failed = null;
  try {
    await step("signed out the map has no panel and offers sign-in", async () => {
      await loadMap();
      await openCathedral();
      if (await card.locator(".pow-panel").count()) throw new Error("a panel shows signed out");
      await page.keyboard.press("Escape").catch(() => {});
      await openContribute();
      await page.locator("#contribute-sign-in").waitFor();
    });
    await step("the sign-in page offers the preview accounts and hides the portal", async () => {
      await page.click("#contribute-sign-in");
      await page.waitForURL(SIGN_IN);
      await page.locator("#sign-in-preview").waitFor({ state: "visible" });
      if (await page.locator("#sign-in-portal").isVisible()) throw new Error("the portal link shows on the preview");
    });
    await step("a wrong passphrase is refused with its reason", async () => {
      await page.fill("#sign-in-preview-passphrase", "not-the-passphrase");
      await page.click('#sign-in-preview button[data-subject="kit-ra"]');
      await page.locator("#sign-in-state", { hasText: "not accepted" }).waitFor({ timeout: 15000 });
    });
    await step("the research assistant signs in and returns to the map", async () => {
      await page.fill("#sign-in-preview-passphrase", passphrase);
      await page.click('#sign-in-preview button[data-subject="kit-ra"]');
      await signedIn();
    });
    await step("the research assistant suggests a tradition change on the cathedral", async () => {
      await loadMap();
      await openCathedral();
      await card.locator(".pow-panel").waitFor({ timeout: 30000 });
      const suggest = card.locator('button[data-act="suggest"]');
      if (await suggest.isVisible().catch(() => false)) await suggest.click();
      await card.locator('select[name="tradition"]').selectOption("other");
      await card.locator('textarea[name="reason:tradition"]').fill(`Preview trial: the noticeboard names another tradition (${Date.now()})`);
      const basis = card.locator('input[name="basis"]');
      if (await basis.count()) await basis.fill("https://example.org/preview-trial");
      await card.locator('button[type="submit"]').click();
      serial = await card.locator(".pow-saved[data-serial]").getAttribute("data-serial", { timeout: 20000 });
      await (await showChange(serial)).locator(".pow-check").first().waitFor();
    });
    await step("the reviewer accepts the change on the card", async () => {
      await signOut();
      await loadMap();
      await signIn("kit-reviewer");
      await signedIn();
      await loadMap();
      await openCathedral();
      const change = await showChange(serial);
      await change.locator('button[data-act="accept"]').click();
      await card.locator(`.pow-change[data-serial="${serial}"][data-state="accepted"]`).waitFor({ state: "attached", timeout: 20000 });
    });
    await step("the lead releases the change", async () => {
      await signOut();
      await loadMap();
      await signIn("kit-lead");
      await signedIn();
      await loadMap();
      await openCathedral();
      await (await showChange(serial)).locator('button[data-act="release"]').click({ timeout: 30000 });
      await card.locator(`.pow-change[data-serial="${serial}"][data-state="released"]`).waitFor({ state: "attached", timeout: 20000 });
    });
    await step("the place's history shows the released change", async () => {
      await card.locator('button[data-act="history"]').click();
      await card.locator(`.pow-history li[data-serial="${serial}"]`).waitFor({ timeout: 20000 });
    });
    await step("signing out clears the panel", async () => {
      await signOut();
      await loadMap();
      if (await page.evaluate(() => document.body.classList.contains("pow-signed-in"))) throw new Error("still signed in");
    });
  } catch (error) {
    failed = error;
  } finally {
    await context.close();
    await browser.close();
  }
  return { engine, site, serial, steps, liveAttempts, errors, revealed, ok: !failed && liveAttempts.length === 0 };
}

// the no-fallback check on a branch preview host (round 5, p2): signed in as
// the reviewer through the preview's own route, the card's "Correct this
// record" is followed and both portals are opened, at laptop size and at
// 375 px. the preview session stays under its own key, the portals' key is
// never written, and no request or socket reaches the live backend (each
// attempt is blocked and counted). the same check as the kit's q1 browser
// test, here run against the real preview host as well
const LAPTOP = { viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 };
const PORTALS = ["/apps/regions/nz/verification.html?country=nz", "/apps/regions/nz/review.html"];
// control (the kit's test only): the preview session is copied under the
// portals' key, the fault round 3 repaired, so the check must see attempts
export async function runNoFallback({ site, passphrase, engine = "webkit", local = null, log = console.log, sizes: only = ["laptop", "375 px"], control = false }) {
  if (!passphrase) throw new Error("no-fallback: no passphrase");
  if (!/^https?:\/\/[a-z0-9-]+\.places-of-worship\.pages\.dev$/.test(site)) throw new Error(`no-fallback: ${site} is not a branch preview host`);
  const browser = engine === "chromium"
    ? await chromium.launch({ executablePath: chromiumPath(), args: ["--host-resolver-rules=MAP pastel-goshawk-398.convex.cloud ~NOTFOUND, MAP pastel-goshawk-398.convex.site ~NOTFOUND, MAP maptiler.com ~NOTFOUND, MAP *.maptiler.com ~NOTFOUND"] })
    : await webkit.launch({ executablePath: webkitPath() });
  const sizes = [];
  try {
    for (const [label, size] of [["laptop", LAPTOP], ["375 px", PHONE]].filter(([l]) => only.includes(l))) {
      const context = await browser.newContext({ ...size, serviceWorkers: "block" });
      const attempts = [];
      const seen = (url) => { const u = String(url).split("?")[0]; if (!attempts.includes(u)) attempts.push(u); };
      await context.route((url) => LIVE.test(url.href), (route) => { seen(route.request().url()); return route.abort(); });
      if (typeof context.routeWebSocket === "function") await context.routeWebSocket(LIVE, (ws) => { seen(ws.url()); ws.close(); });
      context.on("request", (r) => { if (LIVE.test(r.url())) seen(r.url()); });
      if (local) await routeLocal(context, { origin: site, ...local });
      // the control: the portals' config reads this host as the production
      // site, the one origin where it uses the live address, so the session
      // under the portals' key makes its attempts there and the check must see them
      if (control) {
        await context.route((url) => url.origin === site && /\/convex-config\.js$/.test(url.pathname), async (route) => {
          const url = new URL(route.request().url());
          const response = local ? await route.fetch({ url: `${local.kitSite}${url.pathname}${url.search}` }) : await route.fetch();
          const committed = local && local.root ? readFileSync(resolve(local.root, `.${decodeURIComponent(url.pathname)}`), "utf8") : await response.text();
          const body = committed.replace(/var production = [^;]+;/, "var production = true;");
          if (body === committed) throw new Error("no-fallback control: the config no longer reads its origin as before");
          const headers = { ...response.headers() };
          delete headers["content-encoding"];
          delete headers["content-length"];
          return route.fulfill({ response, headers, body });
        });
      }
      const page = await context.newPage();
      const result = { size: label, attempts, followed: null, portalKey: null, previewKey: null, signedInAfter: false, error: null };
      try {
        await page.goto(`${site}/apps/global/sign-in.html?return=${encodeURIComponent(`${site}/apps/global/${CATHEDRAL.hash}`)}`);
        await page.locator("#sign-in-preview").waitFor({ state: "visible", timeout: 20000 });
        await page.fill("#sign-in-preview-passphrase", passphrase);
        await page.click('#sign-in-preview button[data-subject="kit-reviewer"]');
        await page.waitForURL(/\/apps\/global\/(#|$)/, { timeout: 20000 });
        await page.waitForFunction(() => document.body.classList.contains("pow-signed-in"), null, { timeout: 45000 });
        if (control) await page.evaluate(() => localStorage.setItem("powConvexAuth:v1", localStorage.getItem("powConvexAuth:preview:v1")));
        const note = page.locator("#onboard-dismiss");
        if (await note.isVisible().catch(() => false)) await note.click();
        await page.waitForFunction((n) => typeof map !== "undefined" && map.queryRenderedFeatures({ layers: ["pow-places-points"] }).some((f) => f.properties.name === n), CATHEDRAL.name, { timeout: 60000 });
        const pt = await page.evaluate((n) => {
          const f = map.queryRenderedFeatures({ layers: ["pow-places-points"] }).find((x) => x.properties.name === n);
          const p = map.project(f.geometry.coordinates);
          const r = map.getCanvas().getBoundingClientRect();
          return { x: p.x + r.left, y: p.y + r.top };
        }, CATHEDRAL.name);
        if (size === PHONE) await page.touchscreen.tap(pt.x, pt.y);
        else await page.mouse.click(pt.x, pt.y);
        const link = page.locator(".place-card-popup a.popup-revise").first();
        await link.waitFor({ timeout: 20000 });
        const href = await link.getAttribute("href");
        await link.click();
        // where the panel answers the click in place, the link's address is
        // followed as a person opening it in a new tab would
        result.followed = await page.waitForURL(/\/verification(\.html)?(\?|#|$)/, { timeout: 10000 }).then(() => "clicked", () => "opened");
        if (result.followed === "opened") await page.goto(new URL(href, page.url()).href);
        await page.waitForTimeout(5000);
        for (const path of PORTALS) {
          await page.goto(`${site}${path}`);
          await page.waitForTimeout(5000);
        }
        await page.goto(`${site}/apps/global/${CATHEDRAL.hash}`);
        await page.waitForFunction(() => document.body.classList.contains("pow-signed-in"), null, { timeout: 45000 });
        result.signedInAfter = true;
        Object.assign(result, await page.evaluate(() => ({ portalKey: localStorage.getItem("powConvexAuth:v1") !== null, previewKey: localStorage.getItem("powConvexAuth:preview:v1") !== null })));
      } catch (error) {
        result.error = String(error).split("\n")[0].slice(0, 300);
      } finally {
        if (local) await context.unrouteAll({ behavior: "ignoreErrors" });
        await context.close();
      }
      result.ok = !result.error && attempts.length === 0 && result.portalKey === false && result.previewKey === true && result.signedInAfter;
      log(`no-fallback (${engine}, ${label}): ${result.ok ? "pass" : "FAIL"}; ${attempts.length} attempt(s) on the live backend${result.error ? `; ${result.error}` : ""}`);
      sizes.push(result);
    }
  } finally {
    await browser.close();
  }
  return { engine, site, sizes, ok: sizes.length === only.length && sizes.every((s) => s.ok) };
}

// the command line: the hosted preview, after the lead's push
if (import.meta.url === `file://${process.argv[1]}`) {
  const argv = process.argv.slice(2);
  const flag = (name) => {
    const i = argv.indexOf(name);
    return i >= 0 ? argv[i + 1] : undefined;
  };
  const site = (flag("--site") || "").replace(/\/+$/, "");
  const file = flag("--passphrase-file") || process.env.POW_PREVIEW_PASSPHRASE_FILE;
  if (!site || !file || !existsSync(file)) {
    console.error("usage: try-it.mjs --site https://<branch>.places-of-worship.pages.dev --passphrase-file FILE [--engine webkit] [--out DIR]");
    process.exit(2);
  }
  const passphrase = readFileSync(file, "utf8").split("\n").map((s) => s.trim()).find((s) => s && !s.startsWith("#"));
  const out = resolve(flag("--out") || "tools/portal-kit/out/try-it");
  const engine = flag("--engine") || "webkit";
  const result = await runTryIt({ site, passphrase, engine, out });
  // then the no-fallback check on the same host, at laptop size and 375 px
  const noFallback = await runNoFallback({ site, passphrase, engine });
  console.log(JSON.stringify({ ...result, out, noFallback }, null, 2));
  const attempts = result.liveAttempts.length + noFallback.sizes.reduce((n, s) => n + s.attempts.length, 0);
  if (attempts) console.error(`try-it: ${attempts} attempt(s) on the live backend were blocked: a finding`);
  process.exit(result.ok && noFallback.ok ? 0 : 1);
}
