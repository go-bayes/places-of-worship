// the kit's engine switch (round 3, p4), loaded with --import ahead of the
// browser tests when POW_KIT_BROWSER names an engine other than chromium.
// the tests launch chromium by name; under this switch that launch starts the
// named engine instead, so every browser test runs in webkit unchanged. webkit
// and firefox take no dns rule, so every context made here blocks hosted
// convex backends by route and by websocket route, and records each attempt in
// POW_KIT_LIVE_LOG; the kit fails the pass when that file is not empty
import { appendFileSync } from "node:fs";
import { browserBuild } from "./browser-build.mjs";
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

if (engine !== "chromium") {
  const target = others[engine];
  if (!target) throw new Error(`portal kit: unknown engine ${engine}`);
  // chromium's launch options (its dns rule, its executable) mean nothing to
  // the other engines; the route guard above stands in for the dns rule
  chromium.launch = async (options = {}) => target.launch({ headless: options.headless });
  chromium.executablePath = () => browserBuild(target).executablePath || target.executablePath();
  // the kit's own launch("webkit") gets the same guard
  const launch = target.launch.bind(target);
  target.launch = async (options = {}) => wrap(await launch({ ...options, executablePath: options.executablePath || browserBuild(target).executablePath }));
}
