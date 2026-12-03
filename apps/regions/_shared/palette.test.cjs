// the tradition palette and the chrome's surface and text colours. every
// tradition colour holds 3:1 against the dark and satellite basemaps, its
// mark (white or near-black) holds 3:1 on it, and every pair of colours stays
// apart, CIEDE2000 10 or more, in ordinary vision and under simulated
// protanopia, deuteranopia and tritanopia (machado, oliveira and fernandes
// 2009, full severity). the chrome's ink, muted ink and caution hold 4.5:1 on
// its surface; its action and focus blue holds 3:1 on the surface and on the
// light basemap
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const source = fs.readFileSync(path.join(__dirname, "region-map.js"), "utf8");
const shell = fs.readFileSync(path.join(__dirname, "..", "..", "shared", "map-shell.css"), "utf8");
const start = source.indexOf("const countLabels = [");
const palette = vm.runInNewContext(source.slice(start, source.indexOf("];\n", start) + 1).replace("const countLabels = ", "(") + ")");
const inkStart = source.indexOf("function markInk(");
const markInk = vm.runInNewContext(`(${source.slice(inkStart, source.indexOf("\n}\n", inkStart) + 2)})`);


const M = {
  protan: [[0.152286,1.052583,-0.204868],[0.114503,0.786281,0.099216],[-0.003882,-0.048116,1.051998]],
  deutan: [[0.367322,0.860646,-0.227968],[0.280085,0.672501,0.047413],[-0.011820,0.042940,0.968881]],
  tritan: [[1.255528,-0.076749,-0.178779],[-0.078411,0.930809,0.147602],[0.004733,0.691367,0.303900]],
};
const toLin = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const toSrgb = (c) => (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055);
const hex2rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
const rgb2hex = (r) => "#" + r.map((v) => Math.round(Math.min(1, Math.max(0, v)) * 255).toString(16).padStart(2, "0")).join("");
function sim(rgb, kind) {
  if (!kind) return rgb;
  const l = rgb.map(toLin);
  const m = M[kind];
  return m.map((row) => toSrgb(Math.min(1, Math.max(0, row[0] * l[0] + row[1] * l[1] + row[2] * l[2]))));
}
function lum(rgb) { const l = rgb.map(toLin); return 0.2126 * l[0] + 0.7152 * l[1] + 0.0722 * l[2]; }
function contrast(a, b) { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); }
function lab(rgb) {
  const [r, g, b] = rgb.map(toLin);
  let x = (0.4124564 * r + 0.3575761 * g + 0.1804375 * b) / 0.95047;
  let y = 0.2126729 * r + 0.7151522 * g + 0.0721750 * b;
  let z = (0.0193339 * r + 0.1191920 * g + 0.9503041 * b) / 1.08883;
  const f = (t) => (t > 216 / 24389 ? Math.cbrt(t) : (24389 / 27 * t + 16) / 116);
  [x, y, z] = [f(x), f(y), f(z)];
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}
function de2000(a, b) {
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
  const T = 1 - 0.17 * Math.cos((hm - 30) * Math.PI / 180) + 0.24 * Math.cos(2 * hm * Math.PI / 180) + 0.32 * Math.cos((3 * hm + 6) * Math.PI / 180) - 0.20 * Math.cos((4 * hm - 63) * Math.PI / 180);
  const dTheta = 30 * Math.exp(-(((hm - 275) / 25) ** 2));
  const RC = 2 * Math.sqrt(Cmp ** 7 / (Cmp ** 7 + 25 ** 7));
  const SL = 1 + 0.015 * (Lm - 50) ** 2 / Math.sqrt(20 + (Lm - 50) ** 2), SC = 1 + 0.045 * Cmp, SH = 1 + 0.015 * Cmp * T;
  const RT = -Math.sin(2 * dTheta * Math.PI / 180) * RC;
  return Math.sqrt((dL / SL) ** 2 + (dC / SC) ** 2 + (dH / SH) ** 2 + RT * (dC / SC) * (dH / SH));
}
function oklch2rgb(L, C, hdeg) {
  const h = hdeg * Math.PI / 180, a = C * Math.cos(h), b = C * Math.sin(h);
  const l_ = L + 0.3963377774 * a + 0.2158037573 * b, m_ = L - 0.1055613458 * a - 0.0638541728 * b, s_ = L - 0.0894841775 * a - 1.2914855480 * b;
  const l = l_ ** 3, m = m_ ** 3, s = s_ ** 3;
  const lin = [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s];
  if (lin.some((v) => v < -1e-4 || v > 1 + 1e-4)) return null;
  return lin.map((v) => toSrgb(Math.min(1, Math.max(0, v))));
}
const VIEWS = [null, "protan", "deutan", "tritan"];
function minPair(cols) {
  let min = Infinity, worst = null;
  for (const v of VIEWS) {
    const s = cols.map((c) => sim(c, v));
    for (let i = 0; i < s.length; i++) for (let j = i + 1; j < s.length; j++) {
      const d = de2000(s[i], s[j]);
      if (d < min) { min = d; worst = [i, j, v]; }
    }
  }
  return { min, worst };
}


// reference grounds: the dark basemap's land, a dark satellite tile (forest
// and shadowed ground), and the light default basemap
const DARK = hex2rgb("#111827");
const SATELLITE = hex2rgb("#3a4636");
const LIGHT = hex2rgb("#eef0f2");
let checks = 0;

assert.deepEqual(JSON.parse(JSON.stringify(palette.map((c) => c.key))), ["christian", "muslim", "hindu", "buddhist", "jewish", "sikh", "shinto", "taoist", "unknown"]);
checks += 1;
for (const { key, color } of palette) {
  const rgb = hex2rgb(color);
  assert.ok(contrast(rgb, DARK) >= 3, `${key} on the dark basemap: ${contrast(rgb, DARK).toFixed(2)}`);
  assert.ok(contrast(rgb, SATELLITE) >= 3, `${key} on satellite: ${contrast(rgb, SATELLITE).toFixed(2)}`);
  assert.ok(contrast(hex2rgb(markInk(color)), rgb) >= 3, `${key}'s mark on its dot`);
  checks += 3;
}
const cols = palette.map((c) => hex2rgb(c.color));
for (const view of VIEWS) {
  const seen = cols.map((c) => sim(c, view));
  for (let i = 0; i < seen.length; i += 1) {
    for (let j = i + 1; j < seen.length; j += 1) {
      const d = de2000(seen[i], seen[j]);
      assert.ok(d >= 10, `${palette[i].key} and ${palette[j].key} under ${view || "ordinary vision"}: CIEDE2000 ${d.toFixed(1)}`);
      checks += 1;
    }
  }
}
// the colour math itself, on known values
assert.equal(de2000(hex2rgb("#ffffff"), hex2rgb("#ffffff")), 0);
assert.ok(Math.abs(contrast(hex2rgb("#000000"), hex2rgb("#ffffff")) - 21) < 1e-9);
assert.deepEqual(sim([1, 1, 1], "deutan").map((v) => Math.round(v * 100) / 100), [1, 1, 1], "white stays white");
checks += 3;

// the chrome's named surface and text colours
const token = (name) => {
  const m = new RegExp(`--${name}: (#[0-9a-f]{6});`, "i").exec(shell);
  assert.ok(m, `--${name} is named`);
  return hex2rgb(m[1]);
};
const surface = token("surface");
for (const name of ["ink", "muted", "caution"]) {
  assert.ok(contrast(token(name), surface) >= 4.5, `--${name} on the surface`);
  checks += 1;
}
assert.ok(contrast(token("action"), surface) >= 3, "the action and focus blue on the surface");
assert.ok(contrast(token("action"), LIGHT) >= 3, "and on the light basemap");
assert.match(shell, /--surface-sheet: rgba\(15, 23, 42, 0\.96\);/);
checks += 3;
console.log(`palette.test.cjs ok (${checks} checks)`);
