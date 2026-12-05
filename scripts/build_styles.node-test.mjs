import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { SOURCES, minifiedPath, minifyCss, outputs } from "./build_styles.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (path) => readFileSync(join(ROOT, path), "utf8");
const uncommented = (css) => css.replace(/\/\*[\s\S]*?\*\//g, "");
const count = (css, pattern) => (uncommented(css).match(pattern) || []).length;

test("each source has a .min.css beside it", () => {
  assert.deepEqual(SOURCES.map(minifiedPath), [
    "apps/shared/map-shell.min.css",
    "apps/global/styles/maplibre-flat.min.css",
    "apps/regions/_shared/region-map.min.css"
  ]);
});

test("minifying keeps media queries in order and newer selectors and units as written", () => {
  const src = [
    "/* a note */",
    ".a { color: red; }",
    "@media (max-width: 640px) { .a { color: blue; } }",
    "@supports (height: 100dvh) { .b { height: 100dvh; } }",
    ".c:has(.d) { display: none; }",
    ":is(.e, .f) > .g { margin: 0 auto; }",
    "@media (min-width: 641px) { .a { color: green; } }",
    ""
  ].join("\n");
  const out = minifyCss(src, "sample.css");
  assert.match(out, /^\/\* generated from sample\.css by scripts\/build_styles\.mjs: edit the source and rerun \*\/\n/);
  assert.doesNotMatch(out, /a note/);
  assert.ok(out.indexOf("max-width:640px") < out.indexOf("min-width:641px"), "media queries keep their order");
  assert.match(out, /@supports \(height: 100dvh\)\{\.b\{height:100dvh\}\}/);
  assert.match(out, /\.c:has\(\.d\)\{display:none\}/);
  assert.match(out, /:is\(\.e,\.f\)>\.g\{margin:0 auto\}/);
});

test("the minified sheets keep every media query, :has(), :is() and dvh of their sources", () => {
  for (const [path, text] of Object.entries(outputs(read))) {
    const source = read(path.replace(/\.min\.css$/, ".css"));
    const queries = (css) => (uncommented(css).match(/@media[^{]*/g) || []).map((q) => q.replace(/\s+/g, ""));
    assert.deepEqual(queries(text), queries(source), `${path}: media queries in the same order`);
    for (const pattern of [/:has\(/g, /:is\(/g, /\d+dvh/g, /@supports/g]) {
      assert.equal(count(text, pattern), count(source, pattern), `${path}: ${pattern}`);
    }
  }
});

test("the committed minified sheets are current", () => {
  for (const [path, text] of Object.entries(outputs(read))) {
    assert.equal(read(path), text, `${path} is stale: run node scripts/build_styles.mjs`);
  }
});
