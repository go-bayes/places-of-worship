// main-site pages make no backend call on religionmap.org (a static check,
// beside the kit's browser test of the same): outside its content security
// policy no page names a backend; of the scripts the pages load, only the map
// runtime names one, and it names exactly the live and preview backends;
// every call the runtime makes to a backend passes the development switch,
// which is off on religionmap.org; the open-case module and the signed-in
// panel load only behind that switch. synthetic checks only; nothing is fetched
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const REPO = path.join(__dirname, "../../..");
const BACKEND = /convex\.(cloud|site)|\/api\/(query|mutation|action)\b|ConvexClient|convex\/browser/;
const CSP = /<meta[^>]*http-equiv="Content-Security-Policy"[^>]*>/gi;
const read = (rel) => fs.readFileSync(path.join(REPO, rel), "utf8");
let checks = 0;

// the main site: the home page, the global map, each region's map and
// overview, the guides and the labs. the portals (review, verification) and
// the sign-in pages are the signed-in routes, not the main site
const pages = ["index.html", "apps/global/index.html"];
for (const r of fs.readdirSync(path.join(REPO, "apps/regions"))) {
  for (const f of ["index.html", "overview.html"]) if (fs.existsSync(path.join(REPO, "apps/regions", r, f))) pages.push(`apps/regions/${r}/${f}`);
}
for (const f of fs.readdirSync(path.join(REPO, "apps/guides")).filter((x) => x.endsWith(".html"))) pages.push(`apps/guides/${f}`);
(function labs(dir) {
  for (const e of fs.readdirSync(path.join(REPO, dir), { withFileTypes: true })) {
    if (e.isDirectory() && e.name !== "node_modules") labs(path.join(dir, e.name));
    else if (e.name.endsWith(".html")) pages.push(path.join(dir, e.name));
  }
})("apps/labs");
assert.ok(pages.length > 100, "the main-site pages are where this test looks");

// 1. no page names a backend outside its content security policy
const scripts = new Set();
for (const page of pages) {
  const html = read(page);
  assert.doesNotMatch(html.replace(CSP, ""), BACKEND, page + " names a backend outside its policy");
  for (const m of html.matchAll(/<script[^>]*\ssrc="([^"]+)"/g)) {
    if (/^(https?:)?\/\//.test(m[1])) continue;
    const file = path.normalize(path.join(path.dirname(page), m[1].split("?")[0]));
    if (fs.existsSync(path.join(REPO, file))) scripts.add(file);
  }
}
checks += 1;

// 2. of the scripts the pages load, only the map runtime names a backend,
// and it names the live and the preview backends and no other
const naming = [...scripts].filter((f) => BACKEND.test(read(f))).sort();
assert.deepEqual(naming, ["apps/regions/_shared/region-map.min.js"], "a main-site script other than the runtime names a backend");
const runtime = read("apps/regions/_shared/region-map.js");
const min = read("apps/regions/_shared/region-map.min.js");
for (const text of [runtime, min]) {
  assert.deepEqual([...new Set(text.match(/https:\/\/[a-z0-9-]+\.convex\.(cloud|site)/g))].sort(), ["https://bold-fly-61.convex.cloud", "https://pastel-goshawk-398.convex.cloud"]);
  assert.doesNotMatch(text, /\/api\/(query|mutation|action)\b|ConvexClient/, "the runtime calls a backend itself");
}
checks += 2;

// 3. on religionmap.org the switch is off: the backend there is the live
// one, which the switch refuses; on loopback and a branch preview it is on
function lift(marker) {
  const at = runtime.indexOf(marker);
  assert.ok(at >= 0, marker);
  return runtime.slice(at, runtime.indexOf("\n}\n", at) + 2);
}
const switchSource = [
  runtime.match(/^const POW_PANEL_BACKEND = .*$/m)[0],
  runtime.match(/^const POW_PANEL_BACKENDS = .*$/m)[0],
  runtime.match(/^const POW_PANEL_PREVIEW = .*$/m)[0],
  lift("function powPanelBackend("),
  lift("function powPanelOn("),
].join("\n");
const on = (hostname) => {
  const ctx = vm.createContext({ location: { hostname } });
  vm.runInContext(switchSource + "\nthis.on = powPanelOn;", ctx);
  return ctx.on();
};
for (const host of ["religionmap.org", "www.religionmap.org", "placemap.org", "places-of-worship.pages.dev", "0123abcd.places-of-worship.pages.dev"]) assert.equal(on(host), false, host);
assert.equal(on("climb-open-cases.places-of-worship.pages.dev"), true, "a branch preview");
checks += 6;

// 4. every use of the backend in the runtime passes the switch first: the
// panel loads only with a saved session, which the switch gates, and the
// open-case module only once syncOpenCases has asked the switch
const uses = [...runtime.matchAll(/(?<!function )powPanelBackend\(\)/g)].map((m) => {
  const before = runtime.slice(0, m.index);
  return before.slice(before.lastIndexOf("\nfunction ") + 1).match(/^function ([A-Za-z]+)/)[1];
});
assert.deepEqual([...new Set(uses)].sort(), ["openCasesHost", "powPanel", "powPanelOn"], "a new use of the backend");
assert.match(lift("function powPanel("), /if \(!powPanelLoad && powSessionSaved\(\)\)/);
assert.match(lift("function powSessionSaved("), /^function powSessionSaved\(\) \{\n  if \(!powPanelOn\(\)\) return false;/);
assert.match(lift("function syncOpenCases("), /^function syncOpenCases\(show\) \{\n  if \(!powPanelOn\(\)\) return;/);
assert.deepEqual([...runtime.matchAll(/openCasesHost\(\)/g)].length, 2, "openCasesHost is used beyond syncOpenCases");
assert.match(lift("function syncOpenCases("), /m\.start\(m\.hostFrom\(openCasesHost\(\)\)\)/);
checks += 6;

console.log(`main site, no backend on religionmap.org: ${checks} checks passed over ${pages.length} pages and ${scripts.size} scripts`);
