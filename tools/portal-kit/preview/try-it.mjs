#!/usr/bin/env node
// the operated run of the preview's try-it steps (round 3, p5): a phone-sized
// browser (webkit by default, 375 px) signs in on the branch preview with the
// preview passphrase as each synthetic account and carries one change from
// suggestion to release, with screenshots of each step.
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

export const LIVE = /pastel-goshawk-398\.convex\.(cloud|site)/;
const PREVIEW_HOSTS = { cloud: "https://bold-fly-61.convex.cloud", site: "https://bold-fly-61.convex.site" };
const PHONE = { viewport: { width: 375, height: 812 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true };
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
    ? await chromium.launch({ executablePath: chromiumPath(), args: ["--host-resolver-rules=MAP pastel-goshawk-398.convex.cloud ~NOTFOUND, MAP pastel-goshawk-398.convex.site ~NOTFOUND"] })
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
  const loadMap = async () => {
    await page.goto(`${site}/apps/global/${CATHEDRAL.hash}`);
    await page.waitForFunction(() => window.__DATAMAP_FIRST_IDLE__ === true, null, { timeout: 60000 });
    const note = page.locator("#onboard-dismiss");
    if (await note.isVisible().catch(() => false)) await note.click();
  };
  const openCathedral = async () => {
    await page.waitForFunction((n) => typeof map !== "undefined" && map.queryRenderedFeatures({ layers: ["pow-places-points"] }).some((f) => f.properties.name === n), CATHEDRAL.name, { timeout: 60000 });
    const pt = await page.evaluate((n) => {
      const f = map.queryRenderedFeatures({ layers: ["pow-places-points"] }).find((x) => x.properties.name === n);
      const p = map.project(f.geometry.coordinates);
      const r = map.getCanvas().getBoundingClientRect();
      return { x: p.x + r.left, y: p.y + r.top };
    }, CATHEDRAL.name);
    await page.touchscreen.tap(pt.x, pt.y);
    await card.locator(".popup-title", { hasText: CATHEDRAL.name }).waitFor({ timeout: 15000 });
  };
  const openContribute = async () => {
    await page.click("#contribute-go");
    await page.locator("#contribute-panel").waitFor({ state: "visible" });
  };
  const signIn = async (subject, phrase = passphrase) => {
    await openContribute();
    await page.click("#contribute-sign-in");
    await page.waitForURL(/sign-in\.html/);
    await page.locator("#sign-in-preview").waitFor({ state: "visible" });
    await page.fill("#sign-in-preview-passphrase", phrase);
    await page.click(`#sign-in-preview button[data-subject="${subject}"]`);
  };
  const signedIn = async () => {
    await page.waitForURL(/\/apps\/global\//, { timeout: 20000 });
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
      await page.waitForURL(/sign-in\.html/);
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
      await card.locator(`.pow-change[data-serial="${serial}"] .pow-check`).first().waitFor();
    });
    await step("the reviewer accepts the change on the card", async () => {
      await signOut();
      await loadMap();
      await signIn("kit-reviewer");
      await signedIn();
      await loadMap();
      await openCathedral();
      const change = card.locator(`.pow-change[data-serial="${serial}"]`);
      await change.waitFor({ timeout: 30000 });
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
      await card.locator(`.pow-change[data-serial="${serial}"] button[data-act="release"]`).click({ timeout: 30000 });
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
  return { engine, site, serial, steps, liveAttempts, errors, ok: !failed && liveAttempts.length === 0 };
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
  const result = await runTryIt({ site, passphrase, engine: flag("--engine") || "webkit", out });
  console.log(JSON.stringify({ ...result, out }, null, 2));
  if (result.liveAttempts.length) console.error(`try-it: ${result.liveAttempts.length} attempt(s) on the live backend were blocked: a finding`);
  process.exit(result.ok ? 0 : 1);
}
