// the kit's engine switch (round 3, p4), loaded with --import ahead of the
// browser tests when POW_KIT_BROWSER names an engine other than chromium.
// the tests launch chromium by name; under this switch that launch starts the
// named engine instead, so every browser test runs in webkit unchanged. webkit
// and firefox take no dns rule, so every context made here blocks hosted
// convex backends by route and by websocket route, and records each attempt in
// POW_KIT_LIVE_LOG; the kit fails the pass when that file is not empty
import { appendFileSync, existsSync, readdirSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
// the basemap stand-in first, so the launches bound below are its own
import "./maptiler-stub.mjs";
import { chromium, firefox, webkit } from "playwright";

const HOSTED = /[a-z0-9-]+\.convex\.(cloud|site)/;
const engine = process.env.POW_KIT_BROWSER || "chromium";
const others = { webkit, firefox };

function record(url) {
  if (process.env.POW_KIT_LIVE_LOG) appendFileSync(process.env.POW_KIT_LIVE_LOG, `${String(url).split("?")[0]}\n`);
}

export async function guard(context) {
  await context.route((url) => HOSTED.test(url.hostname), (route) => {
    record(route.request().url());
    return route.abort();
  });
  if (typeof context.routeWebSocket === "function") {
    await context.routeWebSocket(HOSTED, (ws) => {
      record(ws.url());
      ws.close();
    });
  }
  return context;
}

function wrap(browser) {
  const newContext = browser.newContext.bind(browser);
  browser.newContext = async (options = {}) => guard(await newContext(options));
  browser.newPage = async (options = {}) => {
    const context = await browser.newContext(options);
    const page = await context.newPage();
    page.once("close", () => { context.close().catch(() => {}); });
    return page;
  };
  return browser;
}

// playwright's own build of an engine, or else the newest one already cached
// (the machine may hold a newer build than the installed playwright names)
function cachedBuild(type, prefix, tail) {
  if (existsSync(type.executablePath())) return undefined;
  const cache = join(homedir(), "Library/Caches/ms-playwright");
  if (!existsSync(cache)) return undefined;
  for (const dir of readdirSync(cache).filter((d) => d.startsWith(prefix)).sort().reverse()) {
    const path = join(cache, dir, ...tail);
    if (existsSync(path)) return path;
  }
  return undefined;
}
const builds = { webkit: () => cachedBuild(webkit, "webkit-", ["pw_run.sh"]), firefox: () => cachedBuild(firefox, "firefox-", ["firefox", "Nightly.app", "Contents", "MacOS", "firefox"]) };

if (engine !== "chromium") {
  const target = others[engine];
  if (!target) throw new Error(`portal kit: unknown engine ${engine}`);
  // chromium's launch options (its dns rule, its executable) mean nothing to
  // the other engines; the route guard above stands in for the dns rule
  chromium.launch = async (options = {}) => target.launch({ headless: options.headless });
  chromium.executablePath = () => builds[engine]() || target.executablePath();
  // the kit's own launch("webkit") gets the same guard
  const launch = target.launch.bind(target);
  target.launch = async (options = {}) => wrap(await launch({ ...options, executablePath: options.executablePath || builds[engine]() }));
}
