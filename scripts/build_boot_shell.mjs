#!/usr/bin/env node
// write each map page's first screen into its html: the summary pill in its
// loading state, the first-visit card and the action bar, so the page's own
// controls paint before the map library and the runtime have arrived. the
// markup comes from the runtime's own chrome functions (the block between
// @chrome-markup-begin and @chrome-markup-end in
// apps/regions/_shared/region-map.js) applied to the page's REGION_CONFIG,
// and the runtime replaces it when it starts. a small head script hides the
// card when the visitor has already dismissed it on this page.
//
//   node scripts/build_boot_shell.mjs           rewrite pages in place
//   node scripts/build_boot_shell.mjs --check   exit 1 if any page is stale
//
// rerun after editing a page's onboarding copy or the chrome block, then
// rerun node scripts/stamp_csp.mjs.

import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { runInNewContext } from "node:vm";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const RUNTIME = "apps/regions/_shared/region-map.js";
const BEGIN = "<!-- boot-shell:begin -->";
const END = "<!-- boot-shell:end -->";
// the same text on every page, so it carries one hash in the policy
export const HEAD_SCRIPT = '<script>try{var k=document.documentElement.getAttribute("data-onboard-key");if(k&&localStorage.getItem(k))document.documentElement.classList.add("onboard-seen")}catch(e){}</script>';

export function chromeApi(source) {
  const start = source.indexOf("// @chrome-markup-begin");
  const end = source.indexOf("// @chrome-markup-end");
  if (start < 0 || end < start) throw new Error(`${RUNTIME}: chrome markup block not found`);
  return runInNewContext(`${source.slice(start, end)}\n;({ bootShellMarkup, onboardStorageKey });`, Object.create(null));
}

// the page's config, from its inline script, evaluated with nothing but an
// empty window
export function pageConfig(html) {
  const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
  const body = scripts.find((text) => text.includes("window.REGION_CONFIG"));
  if (!body) throw new Error("no inline REGION_CONFIG");
  const window = {};
  runInNewContext(body, { window });
  if (!window.REGION_CONFIG) throw new Error("REGION_CONFIG not set");
  return window.REGION_CONFIG;
}

export function stampBootShell(html, api) {
  const rc = pageConfig(html);
  const classes = ["map-chrome"];
  if (rc.censusLevels || rc.overlays) classes.push("has-census");
  const root = `<div id="region-root" class="${classes.join(" ")}">\n  ${BEGIN}\n  ${api.bootShellMarkup(rc)}\n  ${END}\n  </div>`;
  const at = /<div id="region-root"[^>]*>(?:[\s\S]*?<!-- boot-shell:end -->\s*)?<\/div>/;
  if (!at.test(html)) throw new Error("no #region-root");
  let out = html.replace(at, () => root);
  const key = api.onboardStorageKey(rc).replace(/"/g, "&quot;");
  out = out.replace(/<html([^>]*)>/, (whole, attrs) => `<html${attrs.replace(/\s+data-onboard-key="[^"]*"/, "")} data-onboard-key="${key}">`);
  if (!out.includes(HEAD_SCRIPT)) {
    out = out.replace(/(\n([ \t]*)<meta name="viewport"[^>]*>)/, (whole, line, indent) => `${line}\n${indent}${HEAD_SCRIPT}`);
    if (!out.includes(HEAD_SCRIPT)) throw new Error("no viewport meta to follow");
  }
  return out;
}

export function mapPages() {
  const out = execFileSync("git", ["ls-files", "-z", "apps/global/index.html", "apps/regions/*/index.html"], { cwd: ROOT, encoding: "utf8" });
  return out.split("\0").filter(Boolean).filter((page) => readFileSync(join(ROOT, page), "utf8").includes("_shared/region-map.js")).sort();
}

function main() {
  const check = process.argv.includes("--check");
  const api = chromeApi(readFileSync(join(ROOT, RUNTIME), "utf8"));
  const stale = [];
  for (const page of mapPages()) {
    const path = join(ROOT, page);
    const html = readFileSync(path, "utf8");
    const next = stampBootShell(html, api);
    if (next === html) continue;
    stale.push(page);
    if (!check) writeFileSync(path, next);
  }
  if (check && stale.length) {
    console.error(`first screen stale on ${stale.length} page(s); run node scripts/build_boot_shell.mjs`);
    for (const page of stale) console.error(`  ${page}`);
    process.exit(1);
  }
  console.log(check ? "first screen current on every map page" : `wrote the first screen into ${stale.length} page(s)`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main();
