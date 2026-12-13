// one dark panel at a time: every panel's opener claims the side, and each
// other open panel closes without taking focus
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const source = fs.readFileSync(path.join(__dirname, "region-map.js"), "utf8");
function lift(name) {
  const start = source.indexOf(`function ${name}(`);
  if (start < 0) throw new Error(`no function ${name}`);
  return source.slice(start, source.indexOf("\n}\n", start) + 3);
}
const sandbox = {};
vm.createContext(sandbox);
vm.runInContext(lift("claimPanelSide"), sandbox);
let checks = 0;

const NAMES = ["pair", "compare", "summary", "places", "contribute", "countries"];
// a fake panel per name, with a log of closes
function fakes(openNames) {
  const state = Object.fromEntries(NAMES.map((n) => [n, openNames.includes(n)]));
  const log = [];
  const panels = NAMES.map((name) => ({ name, isOpen: () => state[name], close: () => { state[name] = false; log.push(name); } }));
  return { state, log, panels };
}
// every ordered pair: the second opening closes the first, and only the first
for (const first of NAMES) {
  for (const second of NAMES) {
    if (first === second) continue;
    const f = fakes([first]);
    const closed = sandbox.claimPanelSide(second, f.panels);
    assert.deepEqual(Array.from(closed), [first], `${first} then ${second}`);
    assert.deepEqual(f.log, [first]);
    checks += 2;
  }
}
// three open at once (as could happen before) leave only the one opening
{
  const f = fakes(["compare", "summary", "places"]);
  sandbox.claimPanelSide("summary", f.panels);
  assert.deepEqual(NAMES.filter((n) => f.state[n]), ["summary"]);
  checks += 1;
}
// a panel whose state is not yet set up counts as closed
{
  const panels = [{ name: "pair", isOpen: () => { throw new ReferenceError("not yet"); }, close: () => { throw new Error("closed"); } }];
  assert.deepEqual(Array.from(sandbox.claimPanelSide("places", panels)), []);
  checks += 1;
}
// each opener claims the side under its own name
assert.match(lift("openPairSheet"), /claimPanelSide\("pair"\)/);
assert.match(lift("openPlacesPanel"), /claimPanelSide\("places"\)/);
assert.match(lift("setContributeOpen"), /claimPanelSide\("contribute"\)/);
assert.match(lift("syncSummaryOpen"), /claimPanelSide\("summary"\)/);
assert.match(lift("renderCompare"), /claimPanelSide\("compare"\)/);
assert.match(source, /"pow:countries", \(event\) => \{\n  if \(!event\.detail \|\| !event\.detail\.open\) return;\n  claimPanelSide\("countries"\);/);
// the registry names all six
const registry = lift("darkPanels");
NAMES.forEach((n) => assert.match(registry, new RegExp(`name: "${n}"`)));
// the pill moves focus to the summary's heading when it opens it
assert.ok(lift("syncSummaryOpen").includes('countsPanel.style.display = countsUserEnabled ? "block" : "none"'));
assert.match(source, /syncSummaryOpen\(\);\s+syncCountsToggleLabel\(\);\s+updateCounts\(\);\s+if \(countsUserEnabled\) \{\s+const heading = document\.getElementById\("counts-heading"\);\s+if \(heading\) heading\.focus/);
checks += 14;

console.log(`panel-side: ${checks} checks passed`);
