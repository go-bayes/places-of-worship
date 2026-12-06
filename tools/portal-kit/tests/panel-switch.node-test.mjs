// the development switch in the map's runtime (round 1, k3): on the committed
// configuration the panels, the sign-in control and every backend call stay
// inert; the kit's rewritten copy turns them on; the live backend is refused
// even when someone lists it
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";
import { localTargets, rewriteServed } from "../lib/local-switch.mjs";

const repo = new URL("../../../", import.meta.url);
const source = readFileSync(new URL("apps/regions/_shared/region-map.js", repo), "utf8");

function switchFrom(text, extra = "") {
  const backend = /^const POW_PANEL_BACKEND = .*$/m.exec(text)?.[0];
  const list = /^const POW_PANEL_BACKENDS = .*$/m.exec(text)?.[0];
  const fn = /^function powPanelOn\(\) \{[\s\S]*?^\}/m.exec(text)?.[0];
  assert.ok(backend && list && fn, "the switch is in region-map.js");
  return vm.runInNewContext(`${backend}\n${list}\n${extra}\n${fn}\npowPanelOn()`);
}

test("k3: the committed switch is off, with an empty allowlist", () => {
  assert.equal(switchFrom(source), false);
  assert.match(source, /^const POW_PANEL_BACKENDS = \[\];$/m);
  assert.match(source, /^const POW_PANEL_BACKEND = "https:\/\/pastel-goshawk-398\.convex\.cloud";$/m);
  // the backend it names is the one the portals' committed config names
  const config = readFileSync(new URL("apps/regions/nz/js/convex-config.js", repo), "utf8");
  assert.ok(config.includes("https://pastel-goshawk-398.convex.cloud"));
});

test("k3: the kit's served copy turns the switch on; the live backend stays refused when listed", () => {
  assert.equal(switchFrom(rewriteServed(source, localTargets())), true);
  const listed = source.replace(/^const POW_PANEL_BACKENDS = \[\];$/m, 'const POW_PANEL_BACKENDS = ["https://pastel-goshawk-398.convex.cloud"];');
  assert.equal(switchFrom(listed), false);
  const preview = source
    .replace(/^const POW_PANEL_BACKEND = .*$/m, 'const POW_PANEL_BACKEND = "https://example-preview-123.convex.cloud";')
    .replace(/^const POW_PANEL_BACKENDS = \[\];$/m, 'const POW_PANEL_BACKENDS = ["https://example-preview-123.convex.cloud"];');
  assert.equal(switchFrom(preview), true);
  // the minified runtime carries the same switch
  const min = readFileSync(new URL("apps/regions/_shared/region-map.min.js", repo), "utf8");
  assert.ok(min.includes("pastel-goshawk-398"));
});
