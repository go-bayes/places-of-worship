// the preview allowlist (round 3, p3): on a cloudflare branch preview host
// (one label under places-of-worship.pages.dev) the panel admits the preview
// backend bold-fly-61; on every other host, religionmap.org included, the
// committed switch is off as at 45b03742. the pages' security policy admits
// the preview host, and the map's sign-in page offers the preview route on
// preview hosts only
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { switchFrom } from "../lib/panel-switch.mjs";

const repo = new URL("../../../", import.meta.url);
const read = (path) => readFileSync(new URL(path, repo), "utf8");
const source = read("apps/regions/_shared/region-map.js");
const min = read("apps/regions/_shared/region-map.min.js");
const PREVIEW = "https://bold-fly-61.convex.cloud";
const LIVE = "https://pastel-goshawk-398.convex.cloud";

const previewHosts = ["climb-portal-2026-12-06.places-of-worship.pages.dev", "3f2a91c0.places-of-worship.pages.dev"];
const otherHosts = [
  "religionmap.org",
  "www.religionmap.org",
  "places-of-worship.pages.dev",
  "localhost",
  "go-bayes.github.io",
  "a.b.places-of-worship.pages.dev",
  "climb.places-of-worship.pages.dev.example.com",
  "climbplaces-of-worship.pages.dev",
  "evil-places-of-worship.pages.dev",
];

test("p3: on a branch preview host the panel is on and uses the preview backend", () => {
  for (const host of previewHosts) {
    assert.equal(switchFrom(source, "", host), true, host);
    assert.equal(switchFrom(source, "", host, "powPanelBackend()"), PREVIEW, host);
  }
});

test("p3: on every other host the committed switch is off and names the live backend, as at 45b03742", () => {
  for (const host of otherHosts) {
    assert.equal(switchFrom(source, "", host), false, host);
    assert.equal(switchFrom(source, "", host, "powPanelBackend()"), LIVE, host);
  }
  assert.equal(switchFrom(source, "", null), false, "no location");
});

test("p3: the minified runtime carries the same preview switch", () => {
  assert.ok(min.includes("bold-fly-61.convex.cloud"));
  assert.ok(min.includes("places-of-worship\\.pages\\.dev"));
});

test("p3: the security policy of the map and the sign-in page admits the preview backend", () => {
  for (const page of ["apps/global/index.html", "apps/global/sign-in.html"]) {
    const csp = /http-equiv="Content-Security-Policy" content="([^"]*)"/.exec(read(page))?.[1] || "";
    const connect = /connect-src([^;]*)/.exec(csp)?.[1] || "";
    assert.ok(connect.includes(PREVIEW), `${page}: connect-src admits the preview cloud host`);
    assert.ok(connect.includes("https://bold-fly-61.convex.site"), `${page}: connect-src admits the preview site host`);
  }
});

test("p3: the sign-in page offers the preview route only on a preview host, and never to the live backend", () => {
  const js = read("apps/global/panel/sign-in.js");
  assert.match(js, /\/\^\[a-z0-9-\]\+\\\.places-of-worship\\\.pages\\\.dev\$\/\.test\(location\.hostname\)/);
  assert.match(js, /const PREVIEW_SITE = "https:\/\/bold-fly-61\.convex\.site";/);
  assert.doesNotMatch(js, /pastel-goshawk/);
  const html = read("apps/global/sign-in.html");
  assert.match(html, /<section id="sign-in-preview" hidden/);
});

test("p3: the committed auth configuration is unchanged and names no preview issuer", () => {
  const auth = read("convex/auth.config.ts");
  assert.doesNotMatch(auth, /bold-fly-61|preview-issuer/);
});
