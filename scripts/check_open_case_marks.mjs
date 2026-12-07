#!/usr/bin/env node
// colour difference table for the open-case (unconfirmed) mark on the public
// map: CIEDE2000 (ΔE00) under ordinary vision and under simulated
// deuteranopia and protanopia (machado, oliveira and fernandes 2009, full
// severity), in the dark and the light theme, for the pairs a reader must
// tell apart:
//   - the open-case edge against the accepted dot's ring (near-black, and the
//     white ring satellite gets): gated
//   - the open-case edge against the two strokes of the possible or former
//     ring (slate outer, white inner): gated
//   - the hollow centre of the unconfirmed mark against the fill of the
//     accepted mark of each tradition, by theme: gated
//   - the open-case edge against each tradition's fill: advisory. the
//     unconfirmed mark is outlined in its own tradition's colour, so a
//     tradition close to the edge colour loses the edge as a cue and needs a
//     second one (a dash, a gap or the hollow centre)
//   - the edge's contrast on the theme's legend surface: advisory
// colours are read from the sources, never copied here: the tradition
// palette and the former ring from apps/regions/_shared/region-map.js; the
// open-case edge from a named constant in open-cases.js or region-map.js
// (EDGE_AMBER, OPEN_CASE_EDGE_COLOUR or OPEN_CASE_EDGE; with EDGE_DARK and
// the CENTRE colours by theme when named), else a --open-case-edge token
// in theme.css, else the open-case amber token --marker-unvalidated.
// a gated pair below the floor exits 1.
//
//   node scripts/check_open_case_marks.mjs            table to stdout
//   node scripts/check_open_case_marks.mjs --json     the same as json
//   node scripts/check_open_case_marks.mjs --root DIR read another checkout
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

export const FLOOR = 10;
export const VIEWS = [["ordinary", null], ["deuteranopia", "deutan"], ["protanopia", "protan"]];
const M = {
  protan: [[0.152286, 1.052583, -0.204868], [0.114503, 0.786281, 0.099216], [-0.003882, -0.048116, 1.051998]],
  deutan: [[0.367322, 0.860646, -0.227968], [0.280085, 0.672501, 0.047413], [-0.01182, 0.04294, 0.968881]],
};
const toLin = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const toSrgb = (c) => (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055);
export const hex2rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
export function sim(rgb, kind) {
  if (!kind) return rgb;
  const l = rgb.map(toLin);
  return M[kind].map((row) => toSrgb(Math.min(1, Math.max(0, row[0] * l[0] + row[1] * l[1] + row[2] * l[2]))));
}
const lum = (rgb) => { const l = rgb.map(toLin); return 0.2126 * l[0] + 0.7152 * l[1] + 0.0722 * l[2]; };
export function contrast(a, b) { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); }
function lab(rgb) {
  const [r, g, b] = rgb.map(toLin);
  let x = (0.4124564 * r + 0.3575761 * g + 0.1804375 * b) / 0.95047;
  let y = 0.2126729 * r + 0.7151522 * g + 0.072175 * b;
  let z = (0.0193339 * r + 0.119192 * g + 0.9503041 * b) / 1.08883;
  const f = (t) => (t > 216 / 24389 ? Math.cbrt(t) : (24389 / 27 * t + 16) / 116);
  [x, y, z] = [f(x), f(y), f(z)];
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}
export function de2000(a, b) {
  const [L1, a1, b1] = lab(a), [L2, a2, b2] = lab(b);
  const C1 = Math.hypot(a1, b1), C2 = Math.hypot(a2, b2), Cm = (C1 + C2) / 2;
  const G = 0.5 * (1 - Math.sqrt(Cm ** 7 / (Cm ** 7 + 25 ** 7)));
  const a1p = (1 + G) * a1, a2p = (1 + G) * a2;
  const C1p = Math.hypot(a1p, b1), C2p = Math.hypot(a2p, b2);
  const h = (x, y) => { const v = Math.atan2(y, x) * 180 / Math.PI; return v < 0 ? v + 360 : v; };
  const h1p = h(a1p, b1), h2p = h(a2p, b2);
  const dL = L2 - L1, dC = C2p - C1p;
  let dh = 0;
  if (C1p * C2p !== 0) { dh = h2p - h1p; if (dh > 180) dh -= 360; else if (dh < -180) dh += 360; }
  const dH = 2 * Math.sqrt(C1p * C2p) * Math.sin(dh * Math.PI / 360);
  const Lm = (L1 + L2) / 2, Cmp = (C1p + C2p) / 2;
  let hm = h1p + h2p;
  if (C1p * C2p !== 0) { if (Math.abs(h1p - h2p) > 180) hm += h1p + h2p < 360 ? 360 : -360; hm /= 2; }
  const T = 1 - 0.17 * Math.cos((hm - 30) * Math.PI / 180) + 0.24 * Math.cos(2 * hm * Math.PI / 180) + 0.32 * Math.cos((3 * hm + 6) * Math.PI / 180) - 0.2 * Math.cos((4 * hm - 63) * Math.PI / 180);
  const dTheta = 30 * Math.exp(-(((hm - 275) / 25) ** 2));
  const RC = 2 * Math.sqrt(Cmp ** 7 / (Cmp ** 7 + 25 ** 7));
  const SL = 1 + 0.015 * (Lm - 50) ** 2 / Math.sqrt(20 + (Lm - 50) ** 2), SC = 1 + 0.045 * Cmp, SH = 1 + 0.015 * Cmp * T;
  const RT = -Math.sin(2 * dTheta * Math.PI / 180) * RC;
  return Math.sqrt((dL / SL) ** 2 + (dC / SC) ** 2 + (dH / SH) ** 2 + RT * (dC / SC) * (dH / SH));
}

// the dark theme is :root; the light theme the block under
// data-theme-effective="light"
function themeBlocks(css) {
  const lightAt = css.indexOf(':root[data-theme-effective="light"] {');
  const dark = css.slice(css.indexOf(":root {"), lightAt < 0 ? undefined : lightAt);
  const light = lightAt < 0 ? "" : css.slice(lightAt, css.indexOf("}", lightAt));
  return { dark, light };
}
const tokenIn = (block, name) => {
  const m = new RegExp("--" + name + ":\\s*(#[0-9a-fA-F]{6})\\s*;").exec(block);
  return m ? m[1].toLowerCase() : null;
};
const constIn = (src, names) => {
  for (const name of names) {
    const m = new RegExp("\\b" + name + "\\s*=\\s*[\"'](#[0-9a-fA-F]{6})[\"']").exec(src);
    if (m) return { colour: m[1].toLowerCase(), name };
  }
  return null;
};

export function readColours(root) {
  const shared = join(root, "apps/regions/_shared");
  const source = readFileSync(join(shared, "region-map.js"), "utf8");
  const openCases = existsSync(join(shared, "open-cases.js")) ? readFileSync(join(shared, "open-cases.js"), "utf8") : "";
  const css = readFileSync(join(shared, "theme.css"), "utf8");
  const start = source.indexOf("const countLabels = [");
  if (start < 0) throw new Error("region-map.js holds no countLabels palette");
  const body = source.slice(start, source.indexOf("];", start));
  const palette = [...body.matchAll(/key:\s*"([a-z_]+)"[^}]*color:\s*"(#[0-9a-fA-F]{6})"/g)].map((m) => ({ key: m[1], color: m[2].toLowerCase() }));
  if (palette.length < 5) throw new Error("the tradition palette did not parse");
  const ring = constIn(source, ["POSSIBLE_RING_COLOUR"]);
  const halo = constIn(source, ["POSSIBLE_HALO_COLOUR"]);
  if (!ring || !halo) throw new Error("the possible or former ring's colours did not parse");
  const dotRing = /function dotRingColour\(\) \{\s*return activeBasemapId === "satellite" \? "(#[0-9a-f]{6})" : "(#[0-9a-f]{6})";/.exec(source);
  const accepted = dotRing ? { satellite: dotRing[1], other: dotRing[2] } : { satellite: "#ffffff", other: "#0b0c10" };
  const blocks = themeBlocks(css);
  const EDGE_NAMES = ["EDGE_AMBER", "OPEN_CASE_EDGE_COLOUR", "OPEN_CASE_EDGE"];
  const named = constIn(openCases, EDGE_NAMES) || constIn(source, EDGE_NAMES);
  // the edge's second dash colour, and the hollow centre by theme, when the
  // module names them
  const dash = constIn(openCases, ["EDGE_DARK"]);
  const centreBlock = /\bCENTRE\s*=\s*\{([^}]*)\}/.exec(openCases);
  const centreOf = (theme) => {
    const m = centreBlock && new RegExp(theme + "\\s*:\\s*[\"'](#[0-9a-fA-F]{6})[\"']").exec(centreBlock[1]);
    return m ? m[1].toLowerCase() : null;
  };
  const edge = {};
  let edgeSource;
  for (const theme of ["dark", "light"]) {
    if (named) { edge[theme] = named.colour; edgeSource = named.name; continue; }
    const token = tokenIn(blocks[theme], "open-case-edge") || tokenIn(blocks.dark, "open-case-edge");
    if (token) { edge[theme] = token; edgeSource = "--open-case-edge"; continue; }
    edge[theme] = tokenIn(blocks[theme], "marker-unvalidated") || tokenIn(blocks.dark, "marker-unvalidated");
    edgeSource = "--marker-unvalidated";
  }
  if (!edge.dark || !edge.light) throw new Error("no open-case edge colour found");
  const surface = { dark: tokenIn(blocks.dark, "panel") || "#17202a", light: tokenIn(blocks.light, "panel") || "#ffffff" };
  const centre = { dark: centreOf("dark"), light: centreOf("light") };
  return { palette, former: { outer: ring.colour, inner: halo.colour }, accepted, edge, edgeSource, dash: dash ? dash.colour : null, centre, surface };
}

export function table(colours) {
  const rows = [];
  for (const theme of ["dark", "light"]) {
    const edge = colours.edge[theme];
    const pairs = [
      ["accepted dot ring", colours.accepted.other, true],
      ["accepted dot ring on satellite", colours.accepted.satellite, true],
      ["former ring, outer stroke", colours.former.outer, true],
      ["former ring, inner stroke", colours.former.inner, true],
      ...colours.palette.map((p) => [p.key + " fill", p.color, false]),
    ];
    const row = (label, a, b, gated, close = "close: the edge does not stand out from this tradition's outline, so a second cue must carry it") => {
      const de = Object.fromEntries(VIEWS.map(([view, kind]) => [view, de2000(sim(hex2rgb(a), kind), sim(hex2rgb(b), kind))]));
      const min = Math.min(...Object.values(de));
      rows.push({ theme, pair: label, gated, ...de, min, ok: !gated || min >= FLOOR, close });
    };
    for (const [name, other, gated] of pairs) row("open-case edge " + edge + " / " + name + " " + other, edge, other, gated);
    // the unconfirmed mark is hollow: its centre stands where an accepted
    // mark of the same tradition is filled
    const centre = colours.centre && colours.centre[theme];
    if (centre) for (const p of colours.palette) row("open-case centre " + centre + " / accepted " + p.key + " fill " + p.color, centre, p.color, true);
    // the edge's second dash is near the accepted ring by design; the dash
    // pattern, not colour, carries that difference
    if (colours.dash) row("open-case dark dash " + colours.dash + " / accepted dot ring " + colours.accepted.other, colours.dash, colours.accepted.other, false, "close by design: the dash pattern carries it");
  }
  const surfaces = ["dark", "light"].map((theme) => ({ theme, edge: colours.edge[theme], surface: colours.surface[theme], ratio: contrast(hex2rgb(colours.edge[theme]), hex2rgb(colours.surface[theme])) }));
  return { rows, surfaces };
}

export function render(colours, { rows, surfaces }) {
  const f = (x) => x.toFixed(1);
  const out = [];
  out.push("open-case mark: CIEDE2000 by theme and view (edge read from " + colours.edgeSource + "; floor " + FLOOR + " on gated pairs)");
  out.push("");
  out.push("| Theme | Pair | Gated | Ordinary | Deuteranopia | Protanopia | Result |");
  out.push("| --- | --- | --- | --- | --- | --- | --- |");
  for (const r of rows) out.push("| " + r.theme + " | " + r.pair + " | " + (r.gated ? "yes" : "advisory") + " | " + f(r.ordinary) + " | " + f(r.deuteranopia) + " | " + f(r.protanopia) + " | " + (r.min >= FLOOR ? "apart" : r.gated ? "FAIL" : r.close) + " |");
  out.push("");
  for (const s of surfaces) out.push("edge " + s.edge + " on the " + s.theme + " legend surface " + s.surface + ": " + s.ratio.toFixed(2) + ":1" + (s.ratio >= 3 ? "" : " (below 3:1: the mark needs a rim)"));
  return out.join("\n");
}

function selfTest() {
  if (de2000(hex2rgb("#ffffff"), hex2rgb("#ffffff")) !== 0) throw new Error("ΔE00 of a colour with itself is not 0");
  if (Math.abs(contrast(hex2rgb("#000000"), hex2rgb("#ffffff")) - 21) > 1e-9) throw new Error("contrast of black on white is not 21");
  // a published CIEDE2000 test pair (sharma, wu and dalal 2005, pair 1) is
  // in lab; this checks the srgb path stays near the guide's recorded figure
  // for the uncertain fill against the open-case amber (62.6 ordinary)
  const d = de2000(hex2rgb("#6366f1"), hex2rgb("#f59e0b"));
  if (Math.abs(d - 62.6) > 0.15) throw new Error("ΔE00 drifted from the guide's recorded figure: " + d.toFixed(2));
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href;
if (isMain) {
  selfTest();
  const argv = process.argv.slice(2);
  const i = argv.indexOf("--root");
  const root = i >= 0 ? resolve(argv[i + 1]) : resolve(dirname(fileURLToPath(import.meta.url)), "..");
  const colours = readColours(root);
  const result = table(colours);
  if (argv.includes("--json")) console.log(JSON.stringify({ colours, ...result }, null, 2));
  else console.log(render(colours, result));
  const failed = result.rows.filter((r) => !r.ok);
  if (failed.length) {
    console.error("check_open_case_marks: " + failed.length + " gated pair(s) below " + FLOOR + ": " + failed.map((r) => r.theme + " " + r.pair).join("; "));
    process.exit(1);
  }
}
