// @ts-check
// Focus, shared by batch review and the signed-in contribution cards: the
// switch's state, kept on this device under one key, and the small map of the
// place a card shows while Focus is on. the small map is a second map, not
// interactive, made from the big map's own style less the data drawn on the
// page (geojson), so it asks no other host for anything

// batch review's stylesheet, which holds the Focus switch's and the small
// map's look; a contribution card in Focus loads it as batch review does
export const BATCH_REVIEW_CSS = "./batch-review.css?v=20261212b";
/** the stylesheet once on the page */
export function loadBatchReviewCss() {
  if (document.querySelector("link[data-br-css]")) return;
  const css = document.createElement("link");
  css.rel = "stylesheet";
  css.href = new URL(BATCH_REVIEW_CSS, import.meta.url).href;
  css.dataset.brCss = "1";
  document.head.appendChild(css);
}

// ---- the coordinates a card shows, copied by a tap on them -----------------
// "lat, lng" at six decimal places: what the card shows and what a tap copies
/** @param {number} lat @param {number} lon */
export const coordsText = (lat, lon) => `${Number(lat).toFixed(6)}, ${Number(lon).toFixed(6)}`;
/** the coordinates as a button that copies them, with a line beside it for
 * "Copied" (or, where the clipboard is refused, the way to copy by hand)
 * @param {number} lat @param {number} lon @param {string} cls the button's classes */
export function coordsCopyHtml(lat, lon, cls) {
  const t = coordsText(lat, lon);
  return `<span class="pow-coords" data-coords="${t}"><button type="button" class="${cls} pow-coords-copy" data-copy-coords="${t}" aria-label="Copy coordinates ${t}" title="Copy coordinates">${t}</button> <span class="pow-copied" role="status" aria-live="polite"></span></span>`;
}
/** copies a coordinate button's text; where the clipboard is refused, the
 * coordinates are put in a box beside it, selected, to copy by hand
 * @param {HTMLElement} button @returns {Promise<boolean>} whether the clipboard took them */
export async function copyCoords(button) {
  const text = button.getAttribute("data-copy-coords") || "";
  const holder = button.closest(".pow-coords");
  const said = holder ? /** @type {HTMLElement | null} */ (holder.querySelector(".pow-copied")) : null;
  holder?.querySelector("input[data-coords-by-hand]")?.remove();
  try {
    if (!navigator.clipboard || typeof navigator.clipboard.writeText !== "function") throw new Error("no clipboard");
    await navigator.clipboard.writeText(text);
    if (said) {
      said.textContent = "Copied";
      window.setTimeout(() => { if (said.textContent === "Copied") said.textContent = ""; }, 2000);
    }
    return true;
  } catch {
    const box = document.createElement("input");
    box.type = "text";
    box.readOnly = true;
    box.value = text;
    box.size = text.length;
    box.className = "pow-coords-by-hand";
    box.dataset.coordsByHand = "";
    box.setAttribute("aria-label", "Coordinates, selected to copy by hand");
    button.after(box);
    box.focus();
    box.select();
    if (said) said.textContent = "Copying was refused here: the coordinates are selected, so copy them by hand.";
    return false;
  }
}

// the switch's state on this device ("on" or "off"); none until first pressed
export const FOCUS_KEY = "powBatchFocus:v1";
/** the state kept on this device, or null when none is kept */
export function readFocus() {
  try { const v = localStorage.getItem(FOCUS_KEY); if (v === "on" || v === "off") return v === "on"; } catch {}
  return null;
}
/** @param {boolean} on */
export function writeFocus(on) {
  try { localStorage.setItem(FOCUS_KEY, on ? "on" : "off"); } catch {}
}

/** the big map's style for the small map: the same sources, less geojson @param {any} map */
export function insetStyle(map) {
  const s = map && typeof map.getStyle === "function" ? map.getStyle() : null;
  if (!s || !s.sources || !Array.isArray(s.layers)) return null;
  /** @type {Record<string, any>} */
  const sources = {};
  for (const [id, src] of Object.entries(s.sources)) if (src && src.type !== "geojson") sources[id] = src;
  return { ...s, sources, layers: s.layers.filter((/** @type {any} */ l) => !l.source || sources[l.source]) };
}

/** a style's credit lines, as text @param {any} style */
export function creditOf(style) {
  const lines = new Set();
  for (const src of Object.values(style.sources || {})) {
    if (!src || !src.attribution) continue;
    const t = (new DOMParser().parseFromString(String(src.attribution), "text/html").body.textContent || "").replace(/\s+/g, " ").trim();
    if (t) lines.add(t);
  }
  const all = [...lines];
  return all.filter((x) => !all.some((y) => y !== x && y.includes(x))).join(" · ");
}

/**
 * a small map of one place, with a marker at its centre. throws when the map
 * library or the style is missing; onFail runs when the style fails before
 * the map loads (a tile's error is not the style's)
 * @param {{ gl: any, container: HTMLElement, style: any, at: [number, number], zoom: number, markerClass: string, onFail: () => void }} o
 * @returns {{ map: any, marker: any }}
 */
export function makeInsetMap(o) {
  if (!o.gl || typeof o.gl.Map !== "function" || !o.style) throw new Error("no map for the inset");
  let loaded = false;
  const m = new o.gl.Map({ container: o.container, style: o.style, center: o.at, zoom: o.zoom, interactive: false, attributionControl: false, fadeDuration: 0 });
  m.once("load", () => { loaded = true; });
  m.on("error", (/** @type {any} */ e) => { if (!loaded && !(e && (e.sourceId || e.tile))) o.onFail(); });
  let marker = null;
  if (o.gl.Marker) {
    const el = document.createElement("div");
    el.className = o.markerClass;
    el.setAttribute("aria-hidden", "true");
    marker = new o.gl.Marker({ element: el, anchor: "center" }).setLngLat(o.at).addTo(m);
  }
  return { map: m, marker };
}
