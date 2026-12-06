// the signed-in panels take every colour, type size, radius and typeface
// from the main map's tokens (apps/shared/map-shell.css): the count of
// exceptions in the panel's stylesheet and script is none
import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { REPO } from "../lib/backend.mjs";

const css = readFileSync(join(REPO, "apps/global/panel/panel.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
const js = readFileSync(join(REPO, "apps/global/panel/panel.js"), "utf8");
const tokens = readFileSync(join(REPO, "apps/shared/map-shell.css"), "utf8");
const COLOUR = /#[0-9a-f]{3,8}\b|\b(rgba?|hsla?)\(|\b(red|white|black|orange|yellow|green|blue|grey|gray)\b/i;

test("panel.css: colours, type sizes, radii and typefaces are tokens or inherited", () => {
  const exceptions = [];
  for (const m of css.matchAll(/([a-z-]+)\s*:\s*([^;}]+)/g)) {
    const [, prop, value] = m;
    if (/^(color|background|background-color|border|border-color|border-top|border-bottom|outline|box-shadow)$/.test(prop) && COLOUR.test(value)) exceptions.push(`${prop}: ${value}`);
    if (/^(font-size|border-radius)$/.test(prop) && !/^(var\(--[a-z0-9-]+\)|0)$/.test(value.trim())) exceptions.push(`${prop}: ${value}`);
    if (prop === "font-family" && !/^(var\(--font\)|inherit)$/.test(value.trim())) exceptions.push(`${prop}: ${value}`);
  }
  assert.deepEqual(exceptions, []);
});

test("panel.css: every token it names is defined in the map's token file", () => {
  const used = new Set([...css.matchAll(/var\((--[a-z0-9-]+)/g)].map((m) => m[1]));
  const missing = [...used].filter((t) => !new RegExp(`${t}\\s*:`).test(tokens));
  assert.deepEqual(missing, []);
});

test("panel.js: no colour literal outside the transparent fill of the candidate ring", () => {
  const literals = [...js.matchAll(/#[0-9a-f]{6}\b|#[0-9a-f]{3}\b(?![0-9a-z])/gi)].map((m) => m[0]).filter((s) => !/^#(39|34)$/.test(s));
  assert.deepEqual(literals.filter((s) => !/^#3[49]$/.test(s)), []);
});
