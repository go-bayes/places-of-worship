import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createContext, runInContext } from "node:vm";
import { splitRuntime, minify, outputs } from "./build_runtime.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");

test("a marked block leaves the core and becomes its own part", () => {
  const src = [
    "const a = 1;",
    "// @lazy-begin extra",
    "function extra() { return a + 1; }",
    'runtimePartReady("extra");',
    "// @lazy-end extra",
    "const b = 2;",
    ""
  ].join("\n");
  const { core, parts } = splitRuntime(src);
  assert.doesNotMatch(core, /function extra/);
  assert.match(core, /const a = 1;[\s\S]*const b = 2;/);
  assert.match(parts.extra, /function extra/);
});

test("a part must end by announcing itself, and markers must pair", () => {
  assert.throws(() => splitRuntime("// @lazy-begin x\nfunction x() {}\n// @lazy-end x\n"), /must end with runtimePartReady/);
  assert.throws(() => splitRuntime("// @lazy-begin x\n"), /never ends/);
  assert.throws(() => splitRuntime("// @lazy-end x\n"), /without its begin/);
  assert.throws(() => splitRuntime('// @lazy-begin x\n// @lazy-begin y\nrunTimePartReady("y");\n// @lazy-end y\n'), /begins inside/);
});

test("the minified core and part share top-level names, as two classic scripts would", () => {
  const src = [
    "const parts = new Set();",
    "function runtimePartReady(name) { parts.add(name); }",
    "const greeting = 'kia ora';",
    "// @lazy-begin extra",
    "function extraWords(name) { return greeting + ' ' + name; }",
    'runtimePartReady("extra");',
    "// @lazy-end extra",
    ""
  ].join("\n");
  const { core, parts } = splitRuntime(src);
  // one realm, two scripts, as the page runs them
  const context = createContext({});
  runInContext(minify(core), context);
  runInContext(minify(parts.extra), context);
  const result = runInContext('({ ready: parts.has("extra"), words: extraWords("Aroha") })', context);
  assert.equal(result.ready, true);
  assert.equal(result.words, "kia ora Aroha");
});

test("a core with no parts keeps its names to itself and hands window what it sets there", () => {
  const src = "const greeting = 'kia ora';\nfunction unused() { return 1; }\nwindow.words = greeting + ' koutou';\n";
  const { core, parts } = splitRuntime(src);
  assert.deepEqual(Object.keys(parts), []);
  const out = outputs(src)["apps/regions/_shared/region-map.min.js"];
  assert.doesNotMatch(out, /unused/);
  const context = createContext({});
  context.window = context;
  runInContext(minify(core, { scoped: true }), context);
  assert.equal(runInContext("typeof greeting", context), "undefined");
  assert.equal(runInContext("words", context), "kia ora koutou");
});

test("the committed minified files are current", () => {
  const files = outputs(readFileSync(join(ROOT, "apps/regions/_shared/region-map.js"), "utf8"));
  for (const [path, text] of Object.entries(files)) {
    assert.equal(readFileSync(join(ROOT, path), "utf8"), text, `${path} is stale: run node scripts/build_runtime.mjs`);
  }
});

test("each destination has a matching census and boundary set, including partial maps", () => {
  const read = name => readFileSync(join(ROOT, name), "utf8");
  const context = createContext({ window: {} });
  runInContext(read("apps/regions/_shared/census-country.js"), context);
  const { validatePair, destination } = context.window.PowCensus;
  const configs = JSON.parse(read("apps/shared/data/census-maps.json"));
  const countries = readdirSync(join(ROOT, "apps/regions"), { withFileTypes: true })
    .filter(entry => entry.isDirectory() && /^[a-z]{2}$/.test(entry.name))
    .map(entry => entry.name).sort();
  assert.deepEqual(Object.keys(configs).sort(), countries);
  const registry = new Set(JSON.parse(read("apps/shared/data/country-registry.json")).countries.map(c => c.code));
  for (const region of JSON.parse(read("apps/regions/_shared/data/region-bboxes.json")).regions) {
    assert.ok(registry.has(region.code), region.code);
  }
  for (const config of Object.values(configs)) {
    const level = config.censusLevels[config.defaultLevel];
    const data = path => JSON.parse(read(join("apps/regions/au", path)));
    validatePair(config, level, data(level.summary), data(level.boundaries));
  }
  const level = configs.vu.censusLevels[configs.vu.defaultLevel];
  const summary = { country_code: "VU", rows: [{ area_code: "1", year: 2020 }] };
  const empty = { type: "FeatureCollection", features: [{ properties: { [level.codeProp]: "1" }, geometry: null }] };
  assert.throws(() => validatePair(configs.vu, level, summary, empty), /no matching/);
  assert.throws(() => validatePair(configs.au, level, summary, empty), /invalid census/);

  const map = {
    getContainer: () => ({ clientWidth: 360, clientHeight: 640 }),
    getZoom: () => 6, unproject: ([lng, lat]) => ({ lng, lat })
  };
  const a = { code: "au", rings: [[]] }, b = { code: "vu", rings: [[]] };
  const pick = resolveAt => destination(map, [a, b], "au", { normaliseLng: x => x, resolveAt });
  assert.equal(pick(() => null), null);
  assert.equal(pick((_, x) => x < 180 ? a : b), null);
  assert.equal(pick((_, x, y) => x === 180 && y === 320 ? a : b), null);
  assert.equal(pick((_, x) => x === 180 ? null : b), b);
});
