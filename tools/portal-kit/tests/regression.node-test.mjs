// the regression list's static rows (portal climb, regression checker,
// round 1): rows 3, 6, 8, 9 and 12. no backend, no browser; runs on every
// push in the portal-kit job's kit unit tests
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";
import { existsSync } from "node:fs";
import { registerHooks } from "node:module";
import { fileURLToPath } from "node:url";
import { convexEnv } from "../lib/backend.mjs";

const repo = new URL("../../../", import.meta.url);
const read = (path) => readFileSync(new URL(path, repo), "utf8");
// the backend's modules import each other without an extension
registerHooks({
  resolve(specifier, context, nextResolve) {
    // ("./countryRegistry.generated" has a dot but no extension of its own)
    if (specifier.startsWith(".") && !/\.(ts|js|mjs|json)$/i.test(specifier)) {
      const candidate = new URL(`${specifier}.ts`, context.parentURL);
      if (existsSync(fileURLToPath(candidate))) return nextResolve(candidate.href, context);
    }
    return nextResolve(specifier, context);
  },
});
const checks = await import(new URL("convex/lib/placeChangeChecks.ts", repo).href);
const record = await import(new URL("convex/lib/changeRecord.ts", repo).href);

// row 3: every convex command the kit runs is stripped of the hosted deployment's names
test("row 3: the kit's convex environment drops every hosted deployment variable", () => {
  const env = convexEnv({ CONVEX_DEPLOYMENT: "prod:pastel-goshawk-398", CONVEX_DEPLOY_KEY: "x", CONVEX_URL: "https://pastel-goshawk-398.convex.cloud", PATH: "/bin" });
  for (const name of ["CONVEX_DEPLOYMENT", "CONVEX_DEPLOY_KEY", "CONVEX_URL"]) assert.equal(name in env, false, name);
  assert.equal(env.PATH, "/bin");
  assert.equal(JSON.stringify(env).includes("pastel-goshawk"), false);
});

// row 6: the counts of section 8 as the code holds them
test("row 6: five states, nine checks and three lanes in the change record and the backend", () => {
  const schema = read("convex/schema.ts");
  const table = schema.slice(schema.indexOf("place_changes: defineTable"), schema.indexOf("place_change_events: defineTable"));
  const states = [...(/state: v\.union\(([^\n]*)\)/.exec(table)?.[1] ?? "").matchAll(/v\.literal\("([a-z_]+)"\)/g)].map((m) => m[1]);
  assert.deepEqual(states, ["open", "accepted", "released", "declined", "withdrawn"]);
  {
    assert.equal(record.CHANGE_STATES.length, 5);
    assert.equal(record.CHECK_IDS.length, 9);
    assert.deepEqual([...record.LANES], [1, 2, 3]);
  }
  const out = checks.runChecks({ authorKind: "ra", proposal: [{ facet: "tradition", value: "christian", reason: "the noticeboard" }], basis: "visited", location: null, isNewPlace: false, nearbyOpen: 0 }, Date.UTC(2026, 11, 6));
  assert.deepEqual(out.map((c) => c.check), ["C1", "C2", "C3", "C4", "C5", "C6", "C7", "C8", "C9"]);
  assert.ok([1, 2, 3].includes(checks.laneOf(out)));
});

// row 8: entry at openstreetmap's bar
test("row 8: no date is required, worship use unknown is allowed, and a reason is required", () => {
  const at = Date.UTC(2026, 11, 6);
  // nearbyKnown: the caller compared the openstreetmap edition and found nothing within 50 m
  const base = { authorKind: "ra", basis: "visited on 6 December 2026", location: { lat: -41.278, lon: 174.779 }, isNewPlace: true, nearbyOpen: 0, nearbyKnown: [] };
  const ok = checks.runChecks({ ...base, proposal: [{ facet: "worship_use", value: "unknown", reason: "the door was shut" }, { facet: "tradition", value: "unknown", reason: "no sign" }] }, at);
  assert.deepEqual(ok.filter((c) => c.result !== "pass").map((c) => c.check), [], JSON.stringify(ok));
  const noReason = checks.runChecks({ ...base, proposal: [{ facet: "tradition", value: "christian", reason: "" }] }, at);
  assert.equal(noReason.find((c) => c.check === "C2").result, "fail");
  assert.ok(checks.hasFailure(noReason));
});

// row 9: rules alone run; no model is called until a person turns a toggle on
test("row 9: every check is run by the rules, and no panel or backend file calls a model", () => {
  const out = checks.runChecks({ authorKind: "ra", proposal: [{ facet: "tradition", value: "hindu", reason: "the temple's sign" }], basis: "visited", location: null, isNewPlace: false, nearbyOpen: 0 }, Date.UTC(2026, 11, 6));
  assert.ok(out.every((c) => /^rules:/.test(c.by)), JSON.stringify(out.map((c) => c.by)));
  const MODEL = /anthropic|openai|generativelanguage|bedrock|vertexai|api\.mistral|ollama/i;
  for (const path of ["convex/placeChanges.ts", "convex/lib/placeChangeChecks.ts", "apps/global/panel/panel.js", "apps/global/panel/sign-in.js"]) {
    assert.equal(MODEL.test(read(path)), false, path);
  }
});

// row 12: the service worker answers for no panel or sign-in file, so none is cached
test("row 12: the map's service worker routes no panel, sign-in or kit-token request to a cache", () => {
  const origin = "https://religionmap.org";
  const self = { location: new URL(`${origin}/apps/map-sw.js`), addEventListener() {}, registration: {}, clients: {} };
  const context = vm.createContext({ self, URL, URLSearchParams, caches: {}, fetch: () => Promise.reject(new Error("no network")), Response: class {}, Request: class {}, console });
  vm.runInContext(read("apps/map-sw.js"), context);
  const { routeFor } = self.__powMapSw;
  const req = (path, mode = "no-cors") => ({ method: "GET", mode, url: `${origin}${path}`, headers: new Map() });
  for (const path of ["/apps/global/panel/panel.js", "/apps/global/panel/panel.css", "/apps/global/panel/sign-in.js", "/apps/global/sign-in.js", "/__kit/token?subject=kit-ra"]) {
    assert.equal(routeFor(req(path)), null, path);
  }
  assert.equal(routeFor(req("/apps/global/sign-in.html", "navigate")), null);
  assert.equal(routeFor(req("/apps/regions/nz/verification.html", "navigate")), null);
  // the check can fail: the main map's own runtime is cached
  assert.notEqual(routeFor(req("/apps/regions/_shared/region-map.min.js")), null);
  assert.notEqual(routeFor(req("/apps/global/", "navigate")), null);
});
