// browser launch and guards for the kit's browser tests. every browser
// blocks hosted convex backends: chromium at dns level, every engine by
// route and websocket route as well. any attempt is recorded so a test can
// fail on it; none is let through.
import { existsSync, readdirSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { chromium, firefox, webkit } from "playwright";
import { backendCallAllowed, isBackendCall, localTargets } from "./local-switch.mjs";
// every context answers the basemap host from the kit's stand-in
import { servedByStub } from "./maptiler-stub.mjs";

export const HOSTED = /[a-z0-9-]+\.convex\.(cloud|site)/;
const RESOLVER = "--host-resolver-rules=MAP pastel-goshawk-398.convex.cloud ~NOTFOUND, MAP pastel-goshawk-398.convex.site ~NOTFOUND, MAP *.convex.cloud ~NOTFOUND, MAP *.convex.site ~NOTFOUND, MAP maptiler.com ~NOTFOUND, MAP *.maptiler.com ~NOTFOUND";

export const SITE = process.env.POW_KIT_SITE || "http://localhost:8000";
export const TARGETS = localTargets({ cloudPort: Number(new URL(process.env.POW_KIT_CLOUD || "http://127.0.0.1:3260").port), sitePort: Number(process.env.POW_KIT_SITE_PORT || 3261) });
export const ENGINES = (process.env.POW_KIT_ENGINES || "chromium").split(",").map((s) => s.trim()).filter(Boolean);
export const HAS_BACKEND = process.env.POW_KIT_NO_BACKEND !== "1";
export const LAPTOP = { viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 };
export const PHONE = { viewport: { width: 375, height: 812 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true };

// the cached headless shell when the installed playwright expects another
// chromium build than the machine holds; continuous integration installs
// the matching build and leaves this unset
function chromiumPath() {
  if (process.env.CHROMIUM_PATH) return process.env.CHROMIUM_PATH;
  const shell = join(homedir(), "Library/Caches/ms-playwright/chromium_headless_shell-1243/chrome-headless-shell-mac-arm64/chrome-headless-shell");
  return existsSync(shell) ? shell : undefined;
}

// the cached webkit build when the installed playwright names another
function webkitPath() {
  if (existsSync(webkit.executablePath())) return undefined;
  const cache = join(homedir(), "Library/Caches/ms-playwright");
  if (!existsSync(cache)) return undefined;
  const dir = readdirSync(cache).filter((d) => /^webkit-\d+$/.test(d)).sort().reverse()[0];
  return dir && existsSync(join(cache, dir, "pw_run.sh")) ? join(cache, dir, "pw_run.sh") : undefined;
}

// whether this machine holds a build of the engine the kit can launch:
// playwright's own build, or the newest cached one (no build number is
// written here)
export function engineInstalled(engine) {
  if (engine === "chromium") return true;
  if (engine === "webkit") return existsSync(webkit.executablePath()) || Boolean(webkitPath());
  if (engine === "firefox") return existsSync(firefox.executablePath());
  return false;
}

export async function launch(engine = "chromium") {
  if (engine === "chromium") return chromium.launch({ args: [RESOLVER], executablePath: chromiumPath() });
  if (engine === "webkit") return webkit.launch({ executablePath: webkitPath() });
  if (engine === "firefox") return firefox.launch();
  throw new Error(`unknown engine ${engine}`);
}

// a guarded context: records attempts on hosted backends (and aborts them),
// backend calls to any host but the local one, page and console errors, and
// every request with its host
export async function guardedContext(browser, options = LAPTOP) {
  const context = await browser.newContext(options);
  const record = { liveAttempts: [], foreignBackendCalls: [], errors: [], requests: [] };
  context.on("request", (r) => {
    const url = r.url();
    if (!/^(https?|wss?):/.test(url)) return;
    if (HOSTED.test(new URL(url).hostname)) record.liveAttempts.push(url.split("?")[0]);
    else if (isBackendCall(url, TARGETS) && !backendCallAllowed(url, TARGETS)) record.foreignBackendCalls.push(url.split("?")[0]);
    // stub: answered by the basemap stand-in, so it never left the machine
    record.requests.push({ url: url.split("?")[0], host: new URL(url).host, at: Date.now(), get stub() { return servedByStub(r); } });
  });
  await context.route((url) => HOSTED.test(url.hostname), (route) => {
    record.liveAttempts.push(route.request().url().split("?")[0]);
    return route.abort("blockedbyclient");
  });
  if (typeof context.routeWebSocket === "function") {
    await context.routeWebSocket(HOSTED, (ws) => {
      record.liveAttempts.push(ws.url().split("?")[0]);
      ws.close();
    });
  }
  // the local backend's own answers, with the cors headers a page on the
  // kit's site needs: webkit's preflight for a fetch to the local backend
  // (the open-case query) otherwise meets a 404
  await context.route((url) => isBackendCall(url.href, TARGETS) && backendCallAllowed(url.href, TARGETS), async (route) => {
    const request = route.request();
    const origin = request.headers()["origin"] || "*";
    const cors = { "access-control-allow-origin": origin, "access-control-allow-methods": "GET, POST, OPTIONS", "access-control-allow-headers": "content-type, authorization, convex-client", "access-control-max-age": "600", vary: "origin" };
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors });
    try {
      const response = await route.fetch();
      return route.fulfill({ response, headers: { ...response.headers(), ...cors } });
    } catch {
      return route.fallback();
    }
  });
  context.on("page", (page) => watchPage(page, record));
  return { context, record };
}

export function watchPage(page, record) {
  page.on("pageerror", (e) => record.errors.push({ url: page.url().split("?")[0], kind: "page", text: String(e).slice(0, 300) }));
  page.on("console", (m) => {
    if (m.type() === "error") record.errors.push({ url: page.url().split("?")[0], kind: "console", text: m.text().slice(0, 300) });
  });
}

// sign a seeded user into the portal's client before any page script runs:
// the client restores a stored token on load
export async function signInStored(context, token) {
  await context.addInitScript((value) => {
    try {
      window.localStorage.setItem("powConvexAuth:v1", JSON.stringify({ token: value, saved_at: Date.now() }));
    } catch {}
  }, token);
}

export const MAIN_CAMERA = "#map=16/-41.2780/174.7790";
export const MAIN_PLACE = "Wellington Cathedral of Saint Paul";

// opens the main map at the test camera and waits for its first idle
export async function openMainMap(page) {
  await page.goto(`${SITE}/apps/global/${MAIN_CAMERA}`, { waitUntil: "load" });
  await page.waitForFunction(() => window.__DATAMAP_FIRST_IDLE__ === true, null, { timeout: 30000, polling: 50 });
}

// dismisses the onboarding note and finds a rendered place's pixel
export async function findPlace(page, name = MAIN_PLACE) {
  const note = page.locator("#onboard-dismiss");
  if (await note.isVisible().catch(() => false)) await note.click();
  await page.waitForTimeout(1200);
  return page.evaluate((wanted) => {
    const m = window.map;
    const f = m.queryRenderedFeatures({ layers: ["pow-places-points"] }).find((x) => x.properties.name === wanted);
    if (!f) return null;
    const p = m.project(f.geometry.coordinates);
    return { x: p.x, y: p.y };
  }, name);
}
