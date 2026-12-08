// @ts-check
// open cases on the public map: places nominated or found by the project's
// discovery runs that no reviewer has checked yet. they share one switch in
// the key with the possible or former places, which is off by default and
// remembered on this device; neither is ever counted in the totals.
//
// loaded by region-map.js only after the map's first idle, only while that
// switch is on, and only where the map's development switch lets a backend
// through (powPanelOn): on religionmap.org nothing here is fetched and no
// backend is called. the cases come from one public query that returns
// screened, structured fields only (docs/development/open-cases.md); any
// other key a response carries is dropped here before anything is drawn.
//
// placement follows the case's location_precision:
// - exact and reviewer_placed: a point mark, hollow, ringed in the
//   tradition's colour with the open-case edge (amber and dark dashes)
// - area: never a pin; one area mark per published area, with a count and
//   a list of the cases in it
// - street: a hollow pin at the street's centre, taken from data the project
//   already holds (no address is looked up), that draws its uncertainty
//   circle when opened. STREET_PINS off draws street cases as areas

// the backend's function names (docs/development/open-cases.md, section 5)
export const CONTRACT = {
  query: "openCases:inBounds",
  epoch: "openCases:epoch",
  report: "openCases:report",
  request: "openCases:requestChange"
};
// the keys a public case carries (the contract's OPEN_CASE_PUBLIC_KEYS);
// anything else is dropped before it is read
export const OPEN_CASE_KEYS = Object.freeze([
  "case_id", "name", "tradition", "location_precision", "draw", "centre",
  "radius_m", "area_label", "reasons", "credit", "origin", "status", "opened"
]);
// a case's status: a historic case (worship here in the past) is drawn with
// the former and possible places, as an area only
export const STATUSES = Object.freeze(["unverified", "uncertain", "historic"]);
export const DRAWS = Object.freeze(["point", "area", "hollow_pin"]);
export const PRECISIONS = Object.freeze(["exact", "street", "area", "reviewer_placed"]);
// street cases draw as hollow pins; off, they draw as the area their radius gives
export const STREET_PINS = true;
export const STATUS_WORDS = "Nominated, not yet checked";
export const HISTORIC_WORDS = "Worship here in the past, not yet checked";
export const statusWords = (c) => (c && c.status === "historic" ? HISTORIC_WORDS : STATUS_WORDS);
// a historic area's edge: the possible or former ring's two strokes
// (apps/regions/_shared/region-map.js, POSSIBLE_RING_COLOUR and POSSIBLE_HALO_COLOUR)
export const FORMER_RING = "#334155";
export const FORMER_HALO = "#ffffff";
export const NOT_COUNTED_WORDS = "Not counted in the totals until a reviewer confirms it.";
// the open-case edge: amber dashes with dark gaps, so one of the two holds
// against a light or a dark basemap
// the open-case edge: a grey-violet dash over a dark stroke, chosen to stand at
// least 10 (ΔE00) from every tradition's colour, the accepted dot's rings and
// the former ring under normal vision, deuteranopia and protanopia, and 3:1
// on both the light and the dark legend surfaces (scripts/check_open_case_marks.mjs)
export const OPEN_CASE_EDGE = "#8888b0";
export const EDGE_DARK = "#17202a";
// the centre of a point mark, by theme
export const CENTRE = { dark: "#17202a", light: "#ffffff" };
// an area stays at least this wide on screen, so a small one can be found
const AREA_MIN_RADIUS_M = 150;
const AREA_FALLBACK_RADIUS_M = 2000;

// each reason in plain words, with what would settle it
// (the codes of the contract, docs/development/open-cases.md section 4)
export const REASONS = Object.freeze({
  not_yet_checked: { words: "No reviewer has checked it yet.", settles: "A reviewer checking what was sent with it." },
  location_coarse: { words: "Only the area is known, not the place.", settles: "A street address, or a point from someone who knows the place." },
  location_street: { words: "Only the street is known.", settles: "The place's point on the street." },
  evidence_thin: { words: "Only one weak source mentions it.", settles: "A second source, or someone who attends." },
  name_unconfirmed: { words: "The name is not confirmed.", settles: "The place's own sign, website or notice." },
  status_unknown: { words: "Not known whether worship still happens here.", settles: "A current service time, notice or visit." },
  identity_unresolved: { words: "It may be the same as a place already on the map.", settles: "Someone who knows both places." },
  venue_unknown: { words: "Not yet known what kind of place meets here, so only the area is shown.", settles: "Someone who knows the place saying what kind of place it is." }
});
const REASON_FALLBACK = { words: "No reviewer has checked it yet.", settles: "A reviewer checking the evidence." };

// the words for where a case is, from its precision; never finer than it
export function precisionWords(c, radiusWords = defaultRadiusWords) {
  const area = c.area_label ? String(c.area_label) : "";
  const within = c.radius_m > 0 ? ` (within about ${radiusWords(c.radius_m)})` : "";
  switch (c.location_precision) {
    case "exact": return "At the mark";
    case "reviewer_placed": return "Placed by a reviewer from the evidence";
    case "street": return area ? `On a street in ${area}${within}` : `Known to a street${within}`;
    default: return area ? `Somewhere in ${area}${within}` : `Somewhere in this area${within}`;
  }
}
function defaultRadiusWords(radiusM) {
  const r = Math.round(Number(radiusM));
  return r >= 1000 ? `${Math.round(r / 100) / 10} km` : `${r} m`;
}

const ID_RX = /^[A-Za-z0-9:_-]{1,80}$/;
const CODE_RX = /^[a-z][a-z0-9_]{0,40}$/;
const CREDIT_KINDS = ["source", "contributor", "anonymous"];
const text = (v, n = 200) => (typeof v === "string" ? v.slice(0, n) : null);
// one case from the query, kept to the public keys and checked; anything
// that does not read cleanly is left off the map (fails closed). the shape
// the map reads: { id, name, tradition, location_precision, draw, lat, lng,
// radius_m, area_label, reasons, credit: { kind, label }, origin, opened }
export function sanitiseCase(raw) {
  if (!raw || typeof raw !== "object") return null;
  const r = {};
  for (const key of OPEN_CASE_KEYS) if (Object.prototype.hasOwnProperty.call(raw, key)) r[key] = raw[key];
  if (typeof r.case_id !== "string" || !ID_RX.test(r.case_id)) return null;
  if (!PRECISIONS.includes(r.location_precision)) return null;
  if (!DRAWS.includes(r.draw)) return null;
  const centre = r.centre && typeof r.centre === "object" ? r.centre : {};
  const lat = Number(centre.lat);
  const lng = Number(centre.lon);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
  const radius = Number(r.radius_m);
  const c = {
    id: r.case_id,
    // a name a community asked to mask comes as null
    name: text(r.name),
    tradition: typeof r.tradition === "string" && CODE_RX.test(r.tradition) ? r.tradition : "unknown",
    location_precision: r.location_precision,
    // an area or a street is never drawn finer than the backend allows, and
    // an area case is never a point, whatever the draw says
    draw: r.location_precision === "area" && r.draw !== "area" ? "area" : r.draw,
    lat,
    lng,
    radius_m: Number.isFinite(radius) && radius > 0 ? Math.round(radius) : null,
    area_label: text(r.area_label),
    reasons: Array.isArray(r.reasons) ? r.reasons.filter((x) => typeof x === "string" && CODE_RX.test(x)).slice(0, 8) : [],
    credit: r.credit && typeof r.credit === "object" && CREDIT_KINDS.includes(r.credit.kind) ? { kind: r.credit.kind, label: text(r.credit.label) } : { kind: "anonymous", label: null },
    origin: r.origin === "lead" || r.origin === "nomination" ? r.origin : null,
    status: STATUSES.includes(r.status) ? r.status : "unverified",
    opened: typeof r.opened === "string" && /^\d{4}-\d{2}-\d{2}$/.test(r.opened) ? r.opened : null
  };
  // a place known only to an area or a street needs its radius to be drawn
  if (c.draw !== "point" && !c.radius_m) c.radius_m = AREA_FALLBACK_RADIUS_M;
  // a historic case finer than an area is left off, as the backend leaves it
  if (c.status === "historic" && c.location_precision !== "area") return null;
  return c;
}

// how a case is drawn: "point", "area" or "street"
// the backend's draw decides, within the precision: an area case is always
// an area, and a street pin falls back to an area while STREET_PINS is off
export function placementOf(c, streetPins = STREET_PINS) {
  if (c.location_precision === "area") return "area";
  if (c.draw === "point" && (c.location_precision === "exact" || c.location_precision === "reviewer_placed")) return "point";
  if (c.draw === "hollow_pin" && c.location_precision === "street" && streetPins) return "street";
  return "area";
}

// an area's published centre: no finer than its radius allows (0.1° for 10
// km or more, 0.01° for 1 km or more, 0.001° below), as the map publishes
// an approximate place
export function publishedCentre(lng, lat, radiusM) {
  const decimals = radiusM >= 10000 ? 1 : radiusM >= 1000 ? 2 : 3;
  const round = (v) => Number(Number(v).toFixed(decimals));
  return [round(lng), round(lat)];
}

// a circle as a polygon ring, for the area fill and the street pin's circle
export function circlePolygon(lng, lat, radiusM, steps = 48) {
  const ring = [];
  const dLat = radiusM / 111320;
  const dLng = radiusM / (111320 * Math.max(0.01, Math.cos((lat * Math.PI) / 180)));
  for (let i = 0; i <= steps; i += 1) {
    const a = (i / steps) * 2 * Math.PI;
    ring.push([Number((lng + dLng * Math.cos(a)).toFixed(6)), Number((lat + dLat * Math.sin(a)).toFixed(6))]);
  }
  return { type: "Polygon", coordinates: [ring] };
}

// the features the layers draw: point marks, area groups (one per published
// area and radius, with a count), and street pins
export function caseFeatures(cases, streetPins = STREET_PINS) {
  const points = [];
  const streets = [];
  const groups = new Map();
  for (const c of cases) {
    const how = placementOf(c, streetPins);
    if (how === "point") {
      points.push({ type: "Feature", geometry: { type: "Point", coordinates: [c.lng, c.lat] }, properties: { id: c.id, tradition: c.tradition, icon: `oc-point-${c.tradition}` } });
    } else if (how === "street") {
      streets.push({ type: "Feature", geometry: { type: "Point", coordinates: [c.lng, c.lat] }, properties: { id: c.id, tradition: c.tradition, radius_m: c.radius_m } });
    } else {
      const radius = Math.max(AREA_MIN_RADIUS_M, c.radius_m || AREA_FALLBACK_RADIUS_M);
      const centre = publishedCentre(c.lng, c.lat, radius);
      // historic areas group apart, drawn with the former ring
      const historic = c.status === "historic";
      const key = `${historic ? "h" : "o"},${centre[0]},${centre[1]},${radius}`;
      if (!groups.has(key)) groups.set(key, { key, centre, radius, ids: [], area_label: c.area_label, historic });
      groups.get(key).ids.push(c.id);
    }
  }
  const areaGroups = [...groups.values()];
  const areas = areaGroups.map((g) => ({ type: "Feature", geometry: circlePolygon(g.centre[0], g.centre[1], g.radius), properties: { key: g.key, count: g.ids.length, historic: g.historic } }));
  const badges = areaGroups.map((g) => ({ type: "Feature", geometry: { type: "Point", coordinates: g.centre }, properties: { key: g.key, count: g.ids.length, icon: `oc-area-${badgeLabel(g.ids.length)}` } }));
  const fc = (features) => ({ type: "FeatureCollection", features });
  return { points: fc(points), areas: fc(areas), badges: fc(badges), streets: fc(streets), groups: areaGroups };
}
export function badgeLabel(n) {
  return n > 9 ? "9plus" : String(Math.max(1, n));
}

function esc(value) {
  return String(value ?? "").replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch]);
}

// the card of one case. ctx: traditionWords(key), radiusWords(m)
export function caseCardHtml(c, ctx = {}) {
  const tradition = ctx.traditionWords ? ctx.traditionWords(c.tradition) : c.tradition;
  const name = caseName(c);
  const reasons = (c.reasons.length ? c.reasons : ["not_yet_checked"]).map((code) => REASONS[code] || REASON_FALLBACK);
  // two codes can share the fallback's words: each line says something new
  const seen = new Set();
  const lines = reasons.filter((r) => (seen.has(r.words) ? false : seen.add(r.words))).map((r) =>
    `<li><span class="oc-reason">${esc(r.words)}</span> <span class="oc-settles">What would settle it: ${esc(r.settles)}</span></li>`).join("");
  const credit = creditWords(c);
  return `<div class="popup-header oc-header" data-drag-handle="true">` +
    `<p class="oc-status"><span class="oc-swatch${c.status === "historic" ? " oc-historic" : ""}" aria-hidden="true"></span>${statusWords(c)}</p>` +
    `<h2 class="popup-title">${esc(name)}</h2></div>` +
    `<div class="card-scroll oc-card" data-open-case="${esc(c.id)}">` +
    `<dl class="place-attrs place-facts">` +
    `<div class="place-attr"><dt class="place-attr-key">Tradition</dt><dd class="place-attr-val">${esc(tradition)}</dd></div>` +
    `<div class="place-attr"><dt class="place-attr-key">Where</dt><dd class="place-attr-val">${esc(precisionWords(c, ctx.radiusWords))}</dd></div>` +
    `</dl>` +
    `<h3 class="oc-sub">Why it is still open</h3><ul class="oc-reasons">${lines}</ul>` +
    (credit ? `<p class="oc-credit">${esc(credit)}</p>` : "") +
    `<p class="oc-note">${NOT_COUNTED_WORDS}</p>` +
    `<div class="oc-actions">` +
    `<button type="button" class="panel-action oc-help" data-oc-act="help">Can you help?</button>` +
    `<button type="button" class="counts-link oc-community" data-oc-act="community" aria-expanded="false">Ask us to change this place</button>` +
    `<button type="button" class="counts-link oc-report" data-oc-act="report">Report this</button>` +
    `</div><div class="oc-slot" aria-live="polite"></div></div>`;
}

// the name, or why there is none
export function caseName(c) {
  return c.name ? c.name : "Name withheld";
}
// the source and credit line, from the structured credit and the day opened
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
export function dayWords(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || "");
  if (!m || Number(m[2]) < 1 || Number(m[2]) > 12) return "";
  return `${Number(m[3])} ${MONTHS[Number(m[2]) - 1]} ${m[1]}`;
}
export function creditWords(c) {
  const who = c.credit.kind === "source"
    ? (c.credit.label ? `From ${c.credit.label}` : "From a source the project read")
    : c.credit.kind === "contributor" && c.credit.label ? `Nominated by ${c.credit.label}` : "Nominated by a contributor";
  const when = dayWords(c.opened);
  return when ? `${who}, ${when}.` : `${who}.`;
}

// the list of the cases in one area mark
export function areaListHtml(group, cases, ctx = {}) {
  const n = cases.length;
  const where = group.area_label ? `somewhere in ${esc(group.area_label)}` : "somewhere in this area";
  const items = cases.map((c) => {
    const tradition = ctx.traditionWords ? ctx.traditionWords(c.tradition) : c.tradition;
    return `<li><button type="button" class="oc-list-item" data-oc-open="${esc(c.id)}"><span class="oc-list-name">${esc(caseName(c))}</span> <span class="oc-list-trad">${esc(tradition)}</span></button></li>`;
  }).join("");
  return `<div class="popup-header oc-header" data-drag-handle="true">` +
    `<p class="oc-status"><span class="oc-swatch${group.historic ? " oc-historic" : ""}" aria-hidden="true"></span>${group.historic ? HISTORIC_WORDS : STATUS_WORDS}</p>` +
    `<h2 class="popup-title">${n === 1 ? "1 place" : `${n} places`} ${where}</h2></div>` +
    `<div class="card-scroll oc-card"><p class="oc-note">The project knows the area, not the exact spot, so no pin is shown. ${NOT_COUNTED_WORDS}</p>` +
    `<ul class="oc-list">${items}</ul></div>`;
}

// what a signed-out person sees under "Can you help?"
export function helpSignedOutHtml(signInHref) {
  return `<p class="oc-slot-text">Sign in to send what you know about this place. A reviewer checks it before the map changes.</p>` +
    `<p><a class="panel-action oc-sign-in" href="${esc(signInHref)}">Sign in to nominate</a></p>`;
}
// the community request: hide the name, show a general area only, or remove
export const COMMUNITY_CHOICES = Object.freeze([
  ["mask", "Hide the name"],
  ["jitter", "Show only a general area"],
  ["remove", "Remove it from the map"]
]);
export function communityFormHtml(caseId) {
  const options = COMMUNITY_CHOICES.map(([value, label], i) =>
    `<label class="oc-choice"><input type="radio" name="oc-request-${esc(caseId)}" value="${value}"${i === 0 ? " checked" : ""}> ${label}</label>`).join("");
  return `<form class="oc-community-form" novalidate><fieldset><legend>If this place belongs to your community, you can ask the project to:</legend>${options}</fieldset>` +
    `<p class="oc-slot-text">A reviewer applies the request, and it then holds everywhere the project shows or shares this place.</p>` +
    `<div class="oc-row"><button type="submit" class="panel-action">Send request</button></div></form>`;
}

// "Report this": a reason from a short list, never free text
export const REPORT_REASONS = Object.freeze([
  ["private_home", "It is a private home"],
  ["not_worship", "It is not a place of worship"],
  ["wrong_details", "The name, tradition or place is wrong"],
  ["offensive", "It is offensive or a hoax"]
]);
export function reportFormHtml(caseId, signedIn) {
  const options = REPORT_REASONS.map(([value, label], i) =>
    `<label class="oc-choice"><input type="radio" name="oc-report-${esc(caseId)}" value="${value}"${i === 0 ? " checked" : ""}> ${label}</label>`).join("");
  const after = signedIn
    ? "The place is hidden from the map while a reviewer looks at your report."
    : "A reviewer looks at your report. Signed in, a report also hides the place until then.";
  return `<form class="oc-report-form" novalidate><fieldset><legend>What is wrong with it?</legend>${options}</fieldset>` +
    `<p class="oc-slot-text">${after}</p><div class="oc-row"><button type="submit" class="panel-action">Send report</button></div></form>`;
}

async function sendQuery(backend, path, args, fetchImpl) {
  const res = await fetchImpl(`${backend}/api/query`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ path, args, format: "json" })
  });
  const body = await res.json().catch(() => ({}));
  return body.status === "success" ? body.value : null;
}
// the public query: bounds in, cases out, each kept to the public keys, with
// the epoch they were drawn at (the screen version and a digest of every
// public case, so any change to what is public changes it)
export async function fetchWorld(backend, bounds, fetchImpl = fetch) {
  const value = await sendQuery(backend, CONTRACT.query, bounds, fetchImpl);
  if (!value || !Array.isArray(value.cases)) throw new Error("open cases did not load");
  return { cases: value.cases.map(sanitiseCase).filter(Boolean), epoch: typeof value.epoch === "string" ? value.epoch : null };
}
export async function fetchCases(backend, bounds, fetchImpl = fetch) {
  return (await fetchWorld(backend, bounds, fetchImpl)).cases;
}
// the current epoch alone, to learn whether the cases in hand are stale
export async function fetchEpoch(backend, fetchImpl = fetch) {
  const value = await sendQuery(backend, CONTRACT.epoch, {}, fetchImpl);
  return value && typeof value.epoch === "string" ? value.epoch : null;
}
// what an open card or list should do once the cases are fetched again:
// "keep" (unchanged), "redraw" (its case or list changed) or "close" (its
// case, or every case of its list, is no longer public)
export function reconcileShown(shown, cases) {
  if (!shown) return "keep";
  if (shown.kind === "case") {
    const now = cases.get(shown.id);
    if (!now) return "close";
    return JSON.stringify(now) === shown.sig ? "keep" : "redraw";
  }
  const now = shown.ids.map((id) => cases.get(id)).filter(Boolean);
  if (!now.length) return "close";
  return now.length === shown.ids.length && JSON.stringify(now) === shown.sig ? "keep" : "redraw";
}
// how often, at most, the layer asks whether its cases are stale
export const FRESH_CHECK_MS = 60000;
// after a failed reload once the epoch moved: the waits before each retry
export const RETRY_MS = Object.freeze([1000, 2000, 4000, 8000, 16000, 30000, 60000]);
async function sendMutation(backend, path, args, token, fetchImpl = fetch) {
  const headers = { "content-type": "application/json" };
  if (token) headers.authorization = `Bearer ${token}`;
  const res = await fetchImpl(`${backend}/api/mutation`, { method: "POST", headers, body: JSON.stringify({ path, args, format: "json" }) });
  const body = await res.json().catch(() => ({}));
  if (body.status !== "success") throw new Error("not sent");
  return body.value;
}

// the bounds of the view, padded by a quarter, rounded outward to 0.01° so
// a small pan asks for nothing new
export function queryBounds(b) {
  const w = b.east - b.west;
  const h = b.north - b.south;
  // the small nudge keeps a value already on the grid there (174.65, not 174.64)
  const down = (v) => Math.floor(v * 100 + 1e-7) / 100;
  const up = (v) => Math.ceil(v * 100 - 1e-7) / 100;
  return {
    west: Math.max(-180, down(b.west - w / 4)), south: Math.max(-90, down(b.south - h / 4)),
    east: Math.min(180, up(b.east + w / 4)), north: Math.min(90, up(b.north + h / 4))
  };
}
export function boundsInside(inner, outer) {
  return Boolean(outer) && inner.west >= outer.west && inner.south >= outer.south && inner.east <= outer.east && inner.north <= outer.north;
}

// ---- marks, drawn once per tradition and theme on a canvas -----------------
function canvas(size) {
  const el = document.createElement("canvas");
  el.width = size;
  el.height = size;
  return /** @type {CanvasRenderingContext2D} */ (el.getContext("2d"));
}
function dashedEdge(ctx, cx, cy, r, width) {
  ctx.lineWidth = width;
  ctx.setLineDash([]);
  ctx.strokeStyle = EDGE_DARK;
  ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.stroke();
  ctx.setLineDash([width * 1.6, width * 1.2]);
  ctx.strokeStyle = OPEN_CASE_EDGE;
  ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.stroke();
  ctx.setLineDash([]);
}
// a point mark: the theme's centre, a ring in the tradition's colour, the
// open-case edge outside it
function pointImage(colour, theme) {
  const size = 40;
  const ctx = canvas(size);
  const c = size / 2;
  ctx.fillStyle = CENTRE[theme] || CENTRE.dark;
  ctx.beginPath(); ctx.arc(c, c, 11, 0, Math.PI * 2); ctx.fill();
  ctx.lineWidth = 5;
  ctx.strokeStyle = colour;
  ctx.beginPath(); ctx.arc(c, c, 11, 0, Math.PI * 2); ctx.stroke();
  dashedEdge(ctx, c, c, 16, 4);
  return ctx.getImageData(0, 0, size, size);
}
// an area badge: the open-case edge round a count
function badgeImage(label, theme) {
  const size = 60;
  const ctx = canvas(size);
  const c = size / 2;
  ctx.fillStyle = CENTRE[theme] || CENTRE.dark;
  ctx.beginPath(); ctx.arc(c, c, 23, 0, Math.PI * 2); ctx.fill();
  dashedEdge(ctx, c, c, 24, 5);
  ctx.fillStyle = theme === "light" ? "#17202a" : "#f8fafc";
  ctx.font = "700 26px system-ui, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(label === "9plus" ? "9+" : label, c, c + 1);
  return ctx.getImageData(0, 0, size, size);
}
// a hollow pin: the open-case edge on a pin's outline, no fill
function streetPinImage(theme) {
  const w = 36, h = 48;
  const el = document.createElement("canvas");
  el.width = w; el.height = h;
  const ctx = /** @type {CanvasRenderingContext2D} */ (el.getContext("2d"));
  const path = () => { ctx.beginPath(); ctx.moveTo(18, 45); ctx.bezierCurveTo(8, 32, 4, 24, 4, 17); ctx.arc(18, 17, 14, Math.PI, 0); ctx.bezierCurveTo(32, 24, 28, 32, 18, 45); ctx.closePath(); };
  ctx.lineWidth = 6; ctx.strokeStyle = EDGE_DARK; path(); ctx.stroke();
  ctx.lineWidth = 3; ctx.setLineDash([5, 3.5]); ctx.strokeStyle = OPEN_CASE_EDGE; path(); ctx.stroke();
  ctx.setLineDash([]);
  ctx.fillStyle = CENTRE[theme] || CENTRE.dark;
  ctx.beginPath(); ctx.arc(18, 17, 4, 0, Math.PI * 2); ctx.fill();
  return ctx.getImageData(0, 0, w, h);
}

export const OC_SOURCES = { points: "pow-oc-points", areas: "pow-oc-areas", badges: "pow-oc-badges", streets: "pow-oc-streets", circle: "pow-oc-circle" };
export const OC_LAYERS = {
  areaFill: "pow-oc-area-fill", areaLine: "pow-oc-area-line", areaLineDark: "pow-oc-area-line-dark",
  badges: "pow-oc-badges", points: "pow-oc-points", streets: "pow-oc-streets",
  circleFill: "pow-oc-circle-fill", circleLine: "pow-oc-circle-line",
  historicFill: "pow-oc-historic-fill", historicHalo: "pow-oc-historic-halo", historicLine: "pow-oc-historic-line"
};
const HISTORIC = ["==", ["get", "historic"], true];
const NOT_HISTORIC = ["!=", ["get", "historic"], true];
const EMPTY = { type: "FeatureCollection", features: [] };

// the card's own rules, added once when the module first starts: the module
// loads only with the layer, on the global map and the country pages alike,
// so neither page's first load carries them (style-src allows a style
// element on both)
export const CARD_CSS = `body.oc-card-open #click-hint { visibility: hidden; }
.oc-popup .popup-header.oc-header { display: flex; flex-direction: column; align-items: flex-start; gap: 0; padding-right: 32px; }
.oc-popup h2.popup-title { margin: 0; white-space: normal; overflow: visible; text-overflow: clip; overflow-wrap: anywhere; }
.oc-popup .oc-status {
  display: flex;
  align-items: center;
  gap: 6px;
  margin: 0 0 4px;
  color: #fbbf24;
  font-size: var(--fs-chrome-xs);
  font-weight: 700;
  letter-spacing: 0.01em;
}
:root[data-theme-effective="light"] .oc-popup .oc-status { color: #92400e; }
.oc-popup .oc-swatch {
  flex: none;
  width: 12px;
  height: 12px;
  box-sizing: border-box;
  border-radius: 50%;
  border: 2px dashed #8888b0;
  box-shadow: 0 0 0 1px #17202a;
}
.oc-popup .oc-swatch.oc-historic { border: 1.5px solid #334155; box-shadow: inset 0 0 0 1.25px #ffffff; }
.oc-popup .oc-sub { margin: 10px 0 4px; font-size: var(--fs-chrome); font-weight: 700; }
.oc-popup .oc-reasons { margin: 0; padding-left: 18px; }
.oc-popup .oc-reasons li { margin-bottom: 6px; line-height: 1.4; }
.oc-popup .oc-reason { display: block; }
.oc-popup .oc-settles { display: block; color: var(--muted); font-size: var(--fs-chrome-xs); }
.oc-popup .oc-credit,
.oc-popup .oc-note { margin: 8px 0 0; color: var(--muted); font-size: var(--fs-chrome-xs); }
.oc-popup .oc-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 12px; margin-top: 10px; }
/* the card's links: #93c5fd holds 4.5:1 on the card's surface, which is
   the map chrome's dark face in either theme */
.oc-popup .oc-actions .counts-link {
  min-height: 32px;
  padding: 0;
  border: 0;
  background: none;
  color: #93c5fd;
  font: inherit;
  font-size: var(--fs-chrome-xs);
  text-decoration: underline;
  cursor: pointer;
}
.oc-popup .oc-slot:not(:empty) { margin-top: 8px; }
.oc-popup .oc-slot-text { margin: 0 0 6px; font-size: var(--fs-chrome-xs); }
.oc-popup .oc-community-form fieldset { margin: 0; padding: 0; border: 0; }
.oc-popup .oc-community-form legend { margin-bottom: 4px; font-size: var(--fs-chrome-xs); }
.oc-popup .oc-choice { display: flex; align-items: center; gap: 8px; min-height: 32px; cursor: pointer; }
.oc-popup .oc-list { margin: 8px 0 0; padding: 0; list-style: none; }
.oc-popup .oc-list-item {
  display: flex;
  width: 100%;
  justify-content: space-between;
  gap: 8px;
  min-height: 36px;
  padding: 4px 6px;
  border: 0;
  border-bottom: 1px solid var(--chrome-line, rgba(148, 163, 184, 0.25));
  background: none;
  color: inherit;
  font: inherit;
  text-align: left;
  cursor: pointer;
}
.oc-popup .oc-list-trad { color: var(--muted); font-size: var(--fs-chrome-xs); }
@media (max-width: 700px) {
  .oc-popup .popup-header.oc-header { padding-right: 40px; }
  .oc-popup .oc-actions .counts-link,
  .oc-popup .oc-actions .panel-action,
  .oc-popup .oc-choice,
  .oc-popup .oc-list-item { min-height: 44px; }
}`;
function addCardStyle() {
  if (typeof document === "undefined" || !document.head || document.getElementById("pow-oc-style")) return;
  const style = document.createElement("style");
  style.id = "pow-oc-style";
  style.textContent = CARD_CSS;
  document.head.appendChild(style);
}

// the host from the runtime's raw parts (region-map.js openCasesHost): the
// derived pieces live here, so the map's first load carries only the loader
export function hostFrom(p) {
  const { map, placesLayer } = p;
  return {
    map, maplibregl: p.maplibregl,
    backend: p.backend,
    traditions: p.countLabels.map((c) => c.key),
    traditionColour: p.traditionColour,
    traditionWords: (key) => p.traditionWords(key, p.countLabels),
    radiusWords: p.areaRadiusWords,
    theme: () => (document.documentElement.getAttribute("data-theme-effective") === "light" ? "light" : "dark"),
    signedIn: p.powSessionSaved,
    token: () => {
      try { return JSON.parse(localStorage.getItem(p.powSessionKey()) || "{}").token || null; } catch { return null; }
    },
    signInHref: (caseId) => {
      try { sessionStorage.setItem("pow:return-open-case", String(caseId)); } catch {}
      return p.powSignInHref();
    },
    trackPopup: (popup) => p.trackPlacePopup(popup),
    beforeId: () => (map.getLayer(placesLayer) ? placesLayer : undefined),
    dotAt: (point) => {
      if (!map.getLayer(placesLayer)) return false;
      const box = [[point.x - 12, point.y - 12], [point.x + 12, point.y + 12]];
      return map.queryRenderedFeatures(box, { layers: [placesLayer] }).length > 0;
    },
    onHelp: (c) => helpWithCase(c, p.setContributeOpen),
    announce: p.announce,
    hideClickHint: p.hideClickHint
  };
}

// "Can you help?" from an open case, signed in: the contribute panel's
// report form opens with the case attached. the attachment is on the form
// (data-open-case) and announced as an event, for the signed-in panel
export function helpWithCase(c, setContributeOpen) {
  const form = document.getElementById("contribute-report");
  if (!form) return;
  form.dataset.openCase = c.id;
  let line = document.getElementById("report-open-case");
  if (!line) {
    line = document.createElement("p");
    line.id = "report-open-case";
    line.className = "invited-note report-open-case";
    form.insertBefore(line, form.querySelector(".invited-actions"));
  }
  line.textContent = `About: ${c.name || "a place nominated, not yet checked"} (nominated, not yet checked).`;
  document.dispatchEvent(new CustomEvent("pow:open-case-help", { detail: { id: c.id } }));
  setContributeOpen(true);
}

// host: { map, maplibregl, backend, theme(), traditionColour(key),
// traditionWords(key), radiusWords(m), traditions[], signedIn(), token(),
// signInHref(caseId), trackPopup(popup), beforeId(), dotAt(point),
// onHelp(case), announce(text) }
export function start(host) {
  addCardStyle();
  const { map } = host;
  let on = false;
  let loaded = null;        // the bounds the cases in hand cover
  let epoch = null;         // the epoch the cases in hand were drawn at
  let shown = null;         // the card or list open: { kind, id | ids, key, sig }
  let checkedAt = 0;
  // set when the epoch moved and no fresh read has succeeded since: a failed
  // reload then hides every case in hand and tries again, backing off
  let staleSince = 0;
  let retryTimer = null;
  let retries = 0;
  let freshTimer = 0;
  let inFlight = 0;
  let cases = new Map();
  let groups = [];
  let theme = host.theme();
  let popup = null;
  let moveTimer = null;
  let handlersOn = false;
  // back from sign-in: the case the person was helping with opens again
  let returnTo = null;
  try { returnTo = sessionStorage.getItem("pow:return-open-case"); sessionStorage.removeItem("pow:return-open-case"); } catch {}

  function addImages() {
    for (const key of host.traditions) {
      const id = `oc-point-${key}`;
      if (map.hasImage(id)) map.removeImage(id);
      map.addImage(id, pointImage(host.traditionColour(key), theme), { pixelRatio: 2 });
    }
    for (const label of ["1", "2", "3", "4", "5", "6", "7", "8", "9", "9plus"]) {
      const id = `oc-area-${label}`;
      if (map.hasImage(id)) map.removeImage(id);
      map.addImage(id, badgeImage(label, theme), { pixelRatio: 2 });
    }
    if (map.hasImage("oc-street-pin")) map.removeImage("oc-street-pin");
    map.addImage("oc-street-pin", streetPinImage(theme), { pixelRatio: 2 });
  }
  let adding = false;
  function addLayers() {
    if (adding || map.getLayer(OC_LAYERS.points)) return;
    adding = true;
    try { addLayersNow(); } finally { adding = false; }
  }
  function addLayersNow() {
    addImages();
    for (const id of Object.values(OC_SOURCES)) if (!map.getSource(id)) map.addSource(id, { type: "geojson", data: EMPTY });
    const before = host.beforeId ? host.beforeId() : undefined;
    const vis = { visibility: on ? "visible" : "none" };
    map.addLayer({ id: OC_LAYERS.areaFill, type: "fill", source: OC_SOURCES.areas, filter: NOT_HISTORIC, layout: vis, paint: { "fill-color": OPEN_CASE_EDGE, "fill-opacity": 0.08 } }, before);
    map.addLayer({ id: OC_LAYERS.areaLineDark, type: "line", source: OC_SOURCES.areas, filter: NOT_HISTORIC, layout: vis, paint: { "line-color": EDGE_DARK, "line-width": 2.5, "line-opacity": 0.7 } }, before);
    map.addLayer({ id: OC_LAYERS.areaLine, type: "line", source: OC_SOURCES.areas, filter: NOT_HISTORIC, layout: vis, paint: { "line-color": OPEN_CASE_EDGE, "line-width": 2, "line-dasharray": [2, 1.5] } }, before);
    // a historic area: the possible or former ring's slate stroke over its white one
    map.addLayer({ id: OC_LAYERS.historicFill, type: "fill", source: OC_SOURCES.areas, filter: HISTORIC, layout: vis, paint: { "fill-color": FORMER_RING, "fill-opacity": 0.06 } }, before);
    map.addLayer({ id: OC_LAYERS.historicHalo, type: "line", source: OC_SOURCES.areas, filter: HISTORIC, layout: vis, paint: { "line-color": FORMER_HALO, "line-width": 3.5 } }, before);
    map.addLayer({ id: OC_LAYERS.historicLine, type: "line", source: OC_SOURCES.areas, filter: HISTORIC, layout: vis, paint: { "line-color": FORMER_RING, "line-width": 1.5 } }, before);
    map.addLayer({ id: OC_LAYERS.circleFill, type: "fill", source: OC_SOURCES.circle, layout: vis, paint: { "fill-color": OPEN_CASE_EDGE, "fill-opacity": 0.1 } }, before);
    map.addLayer({ id: OC_LAYERS.circleLine, type: "line", source: OC_SOURCES.circle, layout: vis, paint: { "line-color": OPEN_CASE_EDGE, "line-width": 2, "line-dasharray": [2, 1.5] } }, before);
    const icon = (extra = {}) => ({ ...vis, "icon-allow-overlap": true, "icon-ignore-placement": true, ...extra });
    map.addLayer({ id: OC_LAYERS.badges, type: "symbol", source: OC_SOURCES.badges, layout: icon({ "icon-image": ["get", "icon"] }) }, before);
    map.addLayer({ id: OC_LAYERS.streets, type: "symbol", source: OC_SOURCES.streets, layout: icon({ "icon-image": "oc-street-pin", "icon-anchor": "bottom" }) }, before);
    map.addLayer({ id: OC_LAYERS.points, type: "symbol", source: OC_SOURCES.points, layout: icon({ "icon-image": ["get", "icon"] }) }, before);
    if (handlersOn) return;
    handlersOn = true;
    for (const layer of [OC_LAYERS.points, OC_LAYERS.badges, OC_LAYERS.streets]) {
      map.on("click", layer, (e) => {
        // a counted place under the press keeps its priority
        if (host.dotAt && host.dotAt(e.point)) return;
        const f = e.features && e.features[0];
        if (f) openFeature(layer, f);
      });
      map.on("mouseenter", layer, () => { map.getCanvas().style.cursor = "pointer"; });
      map.on("mouseleave", layer, () => { map.getCanvas().style.cursor = ""; });
    }
  }
  function draw() {
    const all = [...cases.values()];
    const f = caseFeatures(all, STREET_PINS);
    groups = f.groups;
    map.getSource(OC_SOURCES.points)?.setData(f.points);
    map.getSource(OC_SOURCES.areas)?.setData(f.areas);
    map.getSource(OC_SOURCES.badges)?.setData(f.badges);
    map.getSource(OC_SOURCES.streets)?.setData(f.streets);
  }
  async function load() {
    if (!on) return;
    const b = map.getBounds();
    const view = { west: b.getWest(), south: b.getSouth(), east: b.getEast(), north: b.getNorth() };
    if (boundsInside(view, loaded)) return;
    const want = queryBounds(view);
    const ticket = ++inFlight;
    try {
      const got = await fetchWorld(host.backend, want);
      if (ticket !== inFlight) return;
      cases = new Map(got.cases.map((c) => [c.id, c]));
      loaded = want;
      epoch = got.epoch;
      checkedAt = Date.now();
      staleSince = 0;
      retries = 0;
      if (retryTimer) { clearTimeout(retryTimer); retryTimer = null; }
      draw();
      settleShown();
      if (returnTo && cases.has(returnTo)) { const id = returnTo; returnTo = null; openCase(id); }
    } catch (err) {
      console.warn("open cases did not load", err);
      if (ticket === inFlight && staleSince) { hideStale(); retryLater(); }
    }
  }
  // fails closed: the cases in hand were drawn before the epoch moved, so
  // any of them may have been removed or masked since; none stays drawn
  function hideStale() {
    if (!cases.size) return;
    cases = new Map();
    draw();
    settleShown();
  }
  function retryLater() {
    if (retryTimer) return;
    const ms = RETRY_MS[Math.min(retries, RETRY_MS.length - 1)];
    retries += 1;
    retryTimer = setTimeout(() => { retryTimer = null; if (on && staleSince) { loaded = null; void load(); } }, ms);
    if (retryTimer && typeof retryTimer === "object" && typeof retryTimer.unref === "function") retryTimer.unref();
  }
  // a card or list left open over a case that changed or left the layer:
  // redrawn from the fresh cases, or closed with a word to a screen reader
  function settleShown() {
    const what = reconcileShown(shown, cases);
    if (what === "keep") return;
    const was = shown;
    if (what === "close") {
      closePopup();
      if (host.announce) host.announce("That place is no longer shown on the map.");
      return;
    }
    if (was.kind === "case") openCase(was.id);
    else {
      const g = groups.find((x) => x.key === was.key) || groups.find((x) => was.ids.some((id) => x.ids.includes(id)));
      const list = g ? g.ids.map((id) => cases.get(id)).filter(Boolean) : [];
      if (!g || !list.length) { closePopup(); if (host.announce) host.announce("That place is no longer shown on the map."); return; }
      if (list.length === 1) openCase(list[0].id, g.centre);
      else showList(g, list);
    }
  }
  // asks whether the cases in hand are stale; if the epoch moved (a request
  // applied, a withholding edit, a new screen version), drops the cached
  // bounds and fetches again
  async function checkFresh(force = false) {
    if (!on || !loaded) return;
    if (!force && Date.now() - checkedAt < FRESH_CHECK_MS) return;
    checkedAt = Date.now();
    try {
      const now = await fetchEpoch(host.backend);
      if (now && now !== epoch) { staleSince = Date.now(); loaded = null; await load(); }
    } catch (err) {
      console.warn("open cases: freshness check failed", err);
    }
  }
  function setVisible(show) {
    for (const id of Object.values(OC_LAYERS)) if (map.getLayer(id)) map.setLayoutProperty(id, "visibility", show ? "visible" : "none");
    if (!show) closePopup();
  }
  function clearCircle() { map.getSource(OC_SOURCES.circle)?.setData(EMPTY); }
  // while a card is open the map's "Move closer" hint stays hidden: the
  // map's own click handler shows it for a press that found no tile place
  function cardOpen(open) {
    if (typeof document === "undefined" || !document.body || !document.body.classList) return;
    document.body.classList.toggle("oc-card-open", open);
    if (open && host.hideClickHint) setTimeout(() => host.hideClickHint(), 0);
  }
  function closePopup() { if (popup) popup.remove(); popup = null; shown = null; clearCircle(); cardOpen(false); }
  function show(html, lngLat) {
    closePopup();
    popup = new host.maplibregl.Popup({ closeButton: true, maxWidth: "360px", className: "place-popup oc-popup" }).setLngLat(lngLat).setHTML(html).addTo(map);
    const mine = popup;
    mine.on("close", () => { if (popup === mine) { popup = null; shown = null; clearCircle(); cardOpen(false); } });
    cardOpen(true);
    if (host.trackPopup) host.trackPopup(mine);
    wire(mine);
    return mine;
  }
  function cardCtx() { return { traditionWords: host.traditionWords, radiusWords: host.radiusWords }; }
  function openCase(id, lngLat) {
    const c = cases.get(id);
    if (!c) return;
    const at = lngLat || (placementOf(c) === "area" ? groupOf(id)?.centre : [c.lng, c.lat]) || [c.lng, c.lat];
    show(caseCardHtml(c, cardCtx()), at);
    shown = { kind: "case", id, sig: JSON.stringify(c) };
    if (placementOf(c) === "street") map.getSource(OC_SOURCES.circle)?.setData({ type: "FeatureCollection", features: [{ type: "Feature", geometry: circlePolygon(c.lng, c.lat, c.radius_m), properties: {} }] });
  }
  function showList(g, list) {
    show(areaListHtml(g, list, cardCtx()), g.centre);
    shown = { kind: "list", key: g.key, ids: list.map((x) => x.id), sig: JSON.stringify(list) };
  }
  function groupOf(id) { return groups.find((g) => g.ids.includes(id)); }
  function openFeature(layer, f) {
    const p = f.properties || {};
    if (layer === OC_LAYERS.badges) {
      const g = groups.find((x) => x.key === p.key);
      if (!g) return;
      const list = g.ids.map((id) => cases.get(id)).filter(Boolean);
      if (list.length === 1) { openCase(list[0].id, g.centre); return; }
      showList(g, list);
      return;
    }
    openCase(String(p.id), f.geometry && f.geometry.coordinates);
  }
  // the card's buttons
  function wire(p) {
    const el = p.getElement && p.getElement();
    if (!el) return;
    el.addEventListener("click", (event) => {
      const t = event.target instanceof Element ? event.target : null;
      if (!t) return;
      const item = t.closest("[data-oc-open]");
      if (item) { openCase(item.getAttribute("data-oc-open") || ""); return; }
      const act = t.closest("[data-oc-act]");
      if (!act) return;
      const card = act.closest("[data-open-case]");
      const id = card ? card.getAttribute("data-open-case") || "" : "";
      const c = cases.get(id);
      const slot = card && card.querySelector(".oc-slot");
      if (!c || !slot) return;
      const what = act.getAttribute("data-oc-act");
      if (what === "help") {
        if (!host.signedIn()) { slot.innerHTML = helpSignedOutHtml(host.signInHref(c.id)); return; }
        host.onHelp(c);
      } else if (what === "community") {
        const open = act.getAttribute("aria-expanded") === "true";
        act.setAttribute("aria-expanded", open ? "false" : "true");
        slot.innerHTML = open ? "" : communityFormHtml(c.id);
        const form = slot.querySelector("form");
        if (form) form.addEventListener("submit", (e) => { e.preventDefault(); void request(c, form, slot); });
      } else if (what === "report") {
        slot.innerHTML = reportFormHtml(c.id, host.signedIn());
        const form = slot.querySelector("form");
        if (form) form.addEventListener("submit", (e) => { e.preventDefault(); void report(c, form, slot); });
      }
    });
  }
  async function request(c, form, slot) {
    const picked = /** @type {HTMLInputElement | null} */ (form.querySelector("input[type=radio]:checked"));
    const kind = picked ? picked.value : "";
    if (!COMMUNITY_CHOICES.some(([v]) => v === kind)) return;
    try {
      await sendMutation(host.backend, CONTRACT.request, { caseId: c.id, kind }, host.token());
      slot.innerHTML = `<p class="oc-slot-text">Request sent. A reviewer will apply it; until then the place shows as it is.</p>`;
    } catch {
      slot.innerHTML = `<p class="oc-slot-text">The request did not send. Please try again later.</p>`;
    }
  }
  async function report(c, form, slot) {
    const picked = /** @type {HTMLInputElement | null} */ (form.querySelector("input[type=radio]:checked"));
    const reason = picked ? picked.value : "";
    if (!REPORT_REASONS.some(([v]) => v === reason)) return;
    const signedIn = host.signedIn();
    try {
      await sendMutation(host.backend, CONTRACT.report, { caseId: c.id, reason }, signedIn ? host.token() : null);
      if (signedIn) {
        cases.delete(c.id);
        draw();
        slot.innerHTML = `<p class="oc-slot-text">Thank you. This place is hidden until a reviewer looks at it.</p>`;
      } else {
        slot.innerHTML = `<p class="oc-slot-text">Thank you. A reviewer will look at it.</p>`;
      }
      if (host.announce) host.announce("Report sent.");
    } catch {
      slot.innerHTML = `<p class="oc-slot-text">The report did not send. Please try again later.</p>`;
    }
  }
  function onMove() {
    if (!on) return;
    clearTimeout(moveTimer);
    moveTimer = setTimeout(() => {
      const b = map.getBounds();
      const view = { west: b.getWest(), south: b.getSouth(), east: b.getEast(), north: b.getNorth() };
      // inside the bounds in hand: no new cases, but perhaps stale ones
      if (boundsInside(view, loaded)) void checkFresh();
      else void load();
    }, 250);
  }
  map.on("moveend", onMove);
  // back to a hidden tab, and once a minute while the layer is on and seen
  if (typeof document !== "undefined") {
    document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") void checkFresh(true); });
    // a nomination just sent from this page: read the cases again at once,
    // so the author's own case shows if it is public
    document.addEventListener("pow:open-cases-changed", () => { if (on) { loaded = null; void load(); } });
  }
  function tick() {
    clearInterval(freshTimer);
    freshTimer = on ? setInterval(() => { if (typeof document === "undefined" || document.visibilityState === "visible") void checkFresh(); }, FRESH_CHECK_MS) : 0;
    // outside a page (the unit tests) the timer does not hold the process open
    if (freshTimer && typeof freshTimer === "object" && typeof freshTimer.unref === "function") freshTimer.unref();
  }
  // a theme change redraws the marks' centres
  const watch = typeof MutationObserver === "function" ? new MutationObserver(() => {
    const now = host.theme();
    if (now === theme || !map.getLayer(OC_LAYERS.points)) return;
    theme = now;
    addImages();
  }) : null;
  if (watch) watch.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme-effective"] });
  // a style swap drops the layers; they come back on the next idle
  // (asked on the next frame, since adding a layer fires styledata itself)
  let styleCheck = 0;
  map.on("styledata", () => {
    if (!on || adding || styleCheck) return;
    styleCheck = setTimeout(() => {
      styleCheck = 0;
      if (on && !map.getLayer(OC_LAYERS.points)) { addLayers(); draw(); }
    }, 0);
  });

  return {
    setOn(next) {
      on = Boolean(next);
      tick();
      if (on) {
        addLayers();
        setVisible(true);
        // back on over cases in hand: ask whether they are stale
        if (loaded) void checkFresh(true);
        else void load();
      } else setVisible(false);
    },
    checkFresh: () => checkFresh(true),
    openCase,
    count: () => cases.size
  };
}
