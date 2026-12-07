// the map runtime's panel switch, cut out of region-map.js and run in a
// sandbox, for the switch's tests
import assert from "node:assert/strict";
import vm from "node:vm";

// the switch's parts, run in a context whose location.hostname is `host`
// (none: no location at all)
export function switchFrom(text, extra = "", host = null, expression = "powPanelOn()") {
  const backend = /^const POW_PANEL_BACKEND = .*$/m.exec(text)?.[0];
  const list = /^const POW_PANEL_BACKENDS = .*$/m.exec(text)?.[0];
  const preview = /^const POW_PANEL_PREVIEW = .*$/m.exec(text)?.[0];
  const pick = /^function powPanelBackend\(\) \{[\s\S]*?^\}/m.exec(text)?.[0];
  const fn = /^function powPanelOn\(\) \{[\s\S]*?^\}/m.exec(text)?.[0];
  assert.ok(backend && list && preview && pick && fn, "the switch is in region-map.js");
  const context = host === null ? {} : { location: { hostname: host } };
  return vm.runInNewContext(`${backend}\n${list}\n${preview}\n${extra}\n${pick}\n${fn}\n${expression}`, context);
}
