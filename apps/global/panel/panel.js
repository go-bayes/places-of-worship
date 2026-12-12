// @ts-check
// signed-in panels on the main map (portal climb). loaded by region-map.js
// only when a session is saved on this origin, so a signed-out visitor never
// fetches it. it talks to the backend over convex's http api with the saved
// bearer token; the backend checks the role on every call.
//
// one card, four states: signed out (untouched), contributor (the claims of
// the place, each correctable singly with a value and a reason), reviewer
// (the open changes on the place, accept or decline, one key each), lead
// (also release). drafts are kept under the signed-in account only, flushed
// on pagehide, and kept on the device until saved or discarded.
//
// the panel is bound to the account that opened it. when the saved session
// changes in another tab (another account, or signed out), every editor
// closes, the earlier account's typing leaves the screen and the page shows
// the new state; a request is never sent under an account other than the
// one the panel was opened for.

// a static import carries no stamp (the type check resolves it by path); the
// map's worker revalidates every panel file with the host, so a stale copy
// is not taken from the browser's cache
import { labelOf, matchDenominations, resolveDenomination, TRADITION_LABELS, WORSHIP_USE_LABELS } from "./labels.js";
import { readAllPages } from "./paging.js";
import { coordsCopyHtml, copyCoords, creditOf, insetStyle, loadBatchReviewCss, makeInsetMap, readFocus, writeFocus } from "./focus.js";
// the model toggle's module, stamped so a cached copy is never kept after it changes
const JUDGING_MODULE = "./judging.js?v=20261207c";
// the contributor's own page, stamped likewise
const CONTRIBUTIONS_MODULE = "./contributions.js?v=20261212a";
// batch review of the imported batches (reviewers and the lead), stamped likewise
const BATCH_REVIEW_MODULE = "./batch-review.js?v=20261212a";
// the backdrop a signed-in person chose in the menu, and whether the menu has
// been opened since batch review's switch to Satellite (both kept on this device)
export const BACKDROP_CHOICE_KEY = "powBackdropChoice:v1";
export const BACKDROP_SEEN_KEY = "powBackdropSeen:v1";
// the renewal of a preview workos session, loaded only for such a session, so
// no other sign-in fetches anything more than before
const WORKOS_RENEW_MODULE = "./workos-renew.js?v=20261208a";

// the session key the map hands over (region-map.js, powSessionKey): the
// portals' key, or on a branch preview host the preview's own
let SESSION_KEY = "powConvexAuth:v1";
// a branch preview host, as sign-in.js and region-map.js name it. there the
// panel keeps the preview's own session whatever key a runtime hands over (a
// runtime from before the preview key passes none), so the portals' key is
// never read or written on a preview host
const PREVIEW_HOST = /^(?![0-9a-f]{8}\.)[a-z0-9-]+\.places-of-worship\.pages\.dev$/;
const PREVIEW_SESSION_KEY = "powConvexAuth:preview:v1";
// the live backend: the panel never starts against it, on any host
const LIVE_BACKEND = /(^|\.)pastel-goshawk-398\.convex\.(cloud|site)$/;
const DRAFT_PREFIX = "powPanelDraft:v2:";
const OLD_DRAFT_PREFIX = "powPanelDraft:v1:";
const BASIS_PREFIX = "powPanelBasis:v1:";
const NOTE_KEY = "pow:session-note";
const RETURN_KEY = "pow:return-place";
const TRADITIONS = ["christian", "muslim", "hindu", "buddhist", "jewish", "sikh", "shinto", "taoist", "other", "unknown"];
// every option and value is shown by its label (labels.js): no code on screen
const WORSHIP_USE = Object.entries(WORSHIP_USE_LABELS);
const CHECK_NAMES = /** @type {Record<string, string>} */ ({ C1: "Source", C2: "Reasons", C3: "Location", C4: "Duplicates", C5: "Worship use", C6: "Vocabulary", C7: "Dates", C8: "Personal details", C9: "Sensitivity" });
// what the author does about a failed check
const CHECK_REMEDY = /** @type {Record<string, string>} */ ({
  C1: "say what was seen or read (a link, a document or a visit)",
  C2: "give a reason for each value",
  C3: "put the pin on the place",
  C5: "choose in use, not in use or unknown",
  C6: "choose a value from the list",
  C7: "give whole years no later than this year, the start before the end",
});
/** @typedef {{ facet: string, label: string, kind: "text" | "select" | "year" | "choose", options?: string[][] }} Claim */
/** @type {Claim[]} */
const CLAIMS = [
  { facet: "name", label: "Name", kind: "text" },
  { facet: "tradition", label: "Tradition", kind: "select", options: TRADITIONS.map((t) => [t, TRADITION_LABELS[t] || t]) },
  // chosen from the taxonomy's list by type-ahead (labels.js); saved as its code
  { facet: "denomination", label: "Denomination", kind: "choose" },
  { facet: "worship_use", label: "Worship use", kind: "select", options: WORSHIP_USE },
];
// a place may hold several periods of use, each "<start>/<end>" in whole
// years, either side empty when unknown or ongoing
const MAX_PERIODS = 4;
// what each field of the contribution form means, opened from the field's
// own "What this means" control. wording from the operational definition
// (docs/operational-definition.md) where it has one; the entries marked
// DRAFT have no approved wording yet and wait for the lead's
const FIELD_DEFINITIONS = /** @type {Record<string, string>} */ ({
  // DRAFT: no approved wording
  name: "The name the place is known by, as a sign, a directory, a source or its community gives it.",
  // DRAFT: no approved wording
  tradition: "The religious tradition of the worship here, chosen from the project's list: for example Christian, Muslim or Buddhist.",
  // DRAFT: no approved wording
  denomination: "The branch of that tradition the worship here belongs to, chosen from the project's list: for example Anglican or Sunni.",
  // the second sentence from the operational definition, "Worship use in a
  // given year"; the first is a DRAFT
  worship_use: "Whether worship takes place here. A year is in use when the evidence supports established worship there in that year.",
  // the operational definition, "The unit"
  period: "A period of worship at this place, with its earliest and latest supported dates, in whole years.",
  // the operational definition, "Identity over time" and "The unit"
  location: "A location is a point on the map. We record the site's location with its precision.",
  // the operational definition, "Evidence, privacy, and limits"
  basis: "Evidence: sources that a reviewer can examine and cite under the project's provenance rules, such as a link, a document or a visit.",
});
/** a field's definition, behind a small control beside its label @param {string} key @param {string} label */
function definitionHtml(key, label) {
  const text = FIELD_DEFINITIONS[key];
  if (!text) return "";
  return `<details class="pow-def" data-def="${esc(key)}"><summary>What ${esc(label.toLowerCase())} means</summary><p>${esc(text)}</p></details>`;
}
// the change's free-text note, in the contributor's own words, travels in its
// basis after this label, so a reviewer reads it with the change. the
// backend's source check (c1) reads only the text before it; its copy in
// convex/lib/placeChangeChecks.ts must stay identical (a unit test checks)
export const NOTE_LABEL = "In the contributor's words: ";
/** the basis and the note a saved basis holds @param {unknown} basis */
export function splitNote(basis) {
  const text = String(basis ?? "");
  const at = text.indexOf(NOTE_LABEL);
  return at < 0 ? { basis: text, note: "" } : { basis: text.slice(0, at).trim(), note: text.slice(at + NOTE_LABEL.length).trim() };
}
/** @param {string} basis @param {string} note */
export const joinNote = (basis, note) => (note.trim() ? `${basis.trim() ? `${basis.trim()}\n\n` : ""}${NOTE_LABEL}${note.trim()}` : basis);
const CLAIM_LABEL = /** @type {Record<string, string>} */ ({ ...Object.fromEntries(CLAIMS.map((c) => [c.facet, c.label])), period: "Period of use", start_year: "In use from", end_year: "In use until" });
// a card shows this many open changes, and the rest one action away
const OPEN_SHOWN = 3;
const URL_IN_TEXT = /https?:\/\/[^\s<>"']+/g;
// a phone's card is a sheet: no grip, no Focus switch, no drag
const PHONE_CARD = "(max-width: 640px), (pointer: coarse) and (max-height: 480px)";

/** @typedef {{ backend: string, sessionKey?: string, map: any, maplibregl: any, trackPlacePopup: Function, openPlace: Function, placesLayer: string, renderContributeRoutes: Function }} Host */

// role codes are never shown: each reads as its word
const ROLE_LABELS = /** @type {Record<string, string>} */ ({ pi: "lead", ra: "research assistant", reviewer: "reviewer", curator: "curator", admin: "administrator", service: "import service" });
/** @param {string[]} roles */
const rolesText = (roles) => roles.map((r) => ROLE_LABELS[r] || "contributor").join(", ");
/** @param {unknown} s */
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] || c);
/** @param {number} n @param {string} one @param {string} many */
const count = (n, one, many) => `${n} ${n === 1 ? one : many}`;

function savedToken() {
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    return raw ? JSON.parse(raw).token || null : null;
  } catch {
    return null;
  }
}

// the account a token names, read on this device from the token's own
// subject claim, so an account change is seen without asking the backend
/** @param {string | null} token */
function tokenSubject(token) {
  try {
    const part = String(token || "").split(".")[1];
    if (!part) return null;
    const json = JSON.parse(atob(part.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(part.length / 4) * 4, "=")));
    return typeof json.sub === "string" && json.sub ? `${json.iss || ""} ${json.sub}` : null;
  } catch {
    return null;
  }
}

// the backend the map's development switch let through (region-map.js,
// powPanelOn); start() sets it, and nothing is called before
let BACKEND = "";
// the account the panel was opened for, and the token it was opened with
/** @type {{ token: string, userKey: string, subject: string | null } | null} */
let BOUND = null;
/** @type {(reason: "signed-out" | "other-account", roles?: string[]) => void} */
let leave = () => {};
/** @type {(message: string) => void} */
let sessionProblem = () => {};

/** @param {string} token @param {"query"|"mutation"} kind @param {string} path @param {object} args */
async function send(token, kind, path, args) {
  if (!BACKEND) throw new Error("no backend configured");
  const post = (/** @type {object} */ a) => fetch(`${BACKEND}/api/${kind}`, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
    body: JSON.stringify({ path, args: a, format: "json" }),
  });
  const res = await post(args);
  const body = await res.json().catch(() => ({}));
  if (body.status === "success") return body.value;
  const message = String(body.errorMessage || `backend error ${res.status}`);
  // convex wraps a thrown error as "[Request ID: ...] Server Error\nUncaught Error: <message>\n at ..."
  const m = /Uncaught Error: ([^\n]*)/.exec(message);
  const err = new Error(m ? m[1] : message);
  if (/Authentication required|not active in this project|Unauthenticated|expired|Could not verify/i.test(err.message)) sessionProblem(err.message);
  throw err;
}

// the saved session still belongs to the account the panel was opened for:
// a refreshed token naming the same subject is adopted; anything else (a
// token for another subject, or one this device cannot read) leaves at
// once, before any request, so nothing of the earlier account stays on
// screen while a lookup runs
function sameAccount() {
  if (!BOUND) return false;
  const now = savedToken();
  if (now === BOUND.token) return true;
  if (!now) { leave("signed-out"); return false; }
  const subject = tokenSubject(now);
  if (subject && BOUND.subject && subject === BOUND.subject) { BOUND.token = now; return true; }
  leave("other-account");
  return false;
}

/** @param {"query"|"mutation"} kind @param {string} path @param {object} args */
async function call(kind, path, args) {
  // a preview workos session is renewed before it lapses; sameAccount then
  // adopts the renewed token, which names the same subject
  if (SESSION_KEY === PREVIEW_SESSION_KEY && /"provider":"workos"/.test(localStorage.getItem(SESSION_KEY) || "")) {
    try { await (await import(WORKOS_RENEW_MODULE)).renewIfDue({ storage: localStorage, key: SESSION_KEY }); } catch {}
  }
  if (!sameAccount() || !BOUND) throw new Error("The account on this browser changed in another tab. Nothing was sent.");
  // every write names the account that opened the panel; the backend
  // refuses it when the token belongs to another
  return send(BOUND.token, kind, path, kind === "mutation" ? { expectedUserKey: BOUND.userKey, ...args } : args);
}

// ---- drafts, kept under the signed-in account -----------------------------
/** @param {string} userKey @param {string} placeKey */
const draftKey = (userKey, placeKey) => `${DRAFT_PREFIX}${userKey}:${placeKey}`;
/** @param {(k: string) => boolean} drop */
function purge(drop) {
  try {
    for (let i = localStorage.length - 1; i >= 0; i -= 1) {
      const k = localStorage.key(i);
      if (k && drop(k)) localStorage.removeItem(k);
    }
  } catch {}
}
const OWN_PREFIXES = [DRAFT_PREFIX, BASIS_PREFIX];
/** @param {string} userKey */
function purgeOtherAccounts(userKey) {
  purge((k) => k.startsWith(OLD_DRAFT_PREFIX) || OWN_PREFIXES.some((p) => k.startsWith(p) && !k.startsWith(`${p}${userKey}:`)));
}
function purgeAllDrafts() {
  purge((k) => k.startsWith(OLD_DRAFT_PREFIX) || OWN_PREFIXES.some((p) => k.startsWith(p)));
}
/** @param {string} key */
function readDraft(key) {
  try { const raw = localStorage.getItem(key); return raw ? JSON.parse(raw) : null; } catch { return null; }
}
/** @param {string} key @param {object} value */
function writeDraft(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch {}
}
function newSubmissionId() {
  const a = new Uint8Array(12);
  crypto.getRandomValues(a);
  return `map-${Array.from(a, (b) => b.toString(16).padStart(2, "0")).join("")}`;
}

// ---- links out, as the place card has them ---------------------------------
/** @param {{ lat: number, lon: number }} loc */
// the name a person knows a place by: the change's label, else the name it
// proposes, else its identifier, else "Unnamed place" with its tradition.
// a place key (osm:n…) is never shown
/** @param {any} c */
function placeNameOf(c) {
  if (c.place_label) return String(c.place_label);
  const named = (c.proposal || []).find((/** @type {any} */ p) => p.facet === "name" && p.value);
  if (named) return String(named.value);
  if (c.place_id) return String(c.place_id);
  const trad = (c.proposal || []).find((/** @type {any} */ p) => p.facet === "tradition" && p.value);
  return `Unnamed place${trad ? ` (${labelOf("tradition", trad.value)})` : ""}`;
}
/** @param {string} lat @param {string} lon */
function streetViewEmbedUrl(lat, lon) {
  const key = typeof window !== "undefined" ? String(/** @type {any} */ (window).GOOGLE_MAPS_API_KEY || "") : "";
  if (!key) return "";
  const params = new URLSearchParams({ key, location: `${lat},${lon}`, radius: "1120", source: "outdoor", heading: "0", pitch: "0" });
  return `https://www.google.com/maps/embed/v1/streetview?${params.toString()}`;
}
/** @param {{ lat: number, lon: number }} loc */
function placeLinks(loc) {
  const lat = loc.lat.toFixed(6);
  const lon = loc.lon.toFixed(6);
  const hasEmbed = Boolean(streetViewEmbedUrl(lat, lon));
  return `<div class="pow-row pow-links">${hasEmbed ? `<button type="button" class="pow-btn" data-sv-lat="${lat}" data-sv-lon="${lon}" aria-expanded="false">Show Street View</button>` : ""}<a class="pow-btn pow-btn-quiet" data-link="streetview" href="https://www.google.com/maps/@?api=1&amp;map_action=pano&amp;viewpoint=${lat},${lon}" target="_blank" rel="noopener">Street View <span class="pow-muted">Google Maps ↗</span></a><a class="pow-btn pow-btn-quiet" data-link="directions" href="https://www.google.com/maps/dir/?api=1&amp;destination=${lat},${lon}&amp;travelmode=walking" target="_blank" rel="noopener">Directions <span class="pow-muted">Google Maps ↗</span></a><a class="pow-btn pow-btn-quiet" data-link="osm" href="https://www.openstreetmap.org/?mlat=${lat}&amp;mlon=${lon}#map=19/${lat}/${lon}" target="_blank" rel="noopener">Map <span class="pow-muted">OpenStreetMap ↗</span></a></div>${hasEmbed ? '<div class="pow-sv-host" hidden></div>' : ""}`;
}
if (typeof document !== "undefined") {
  document.addEventListener("click", (event) => {
    const btn = event.target instanceof Element ? event.target.closest("button[data-sv-lat]") : null;
    if (!(btn instanceof HTMLButtonElement)) return;
    const hostEl = btn.closest(".pow-links")?.nextElementSibling;
    if (!(hostEl instanceof HTMLElement) || !hostEl.classList.contains("pow-sv-host")) return;
    const open = !hostEl.hidden;
    if (open) {
      hostEl.hidden = true;
      hostEl.textContent = "";
      btn.setAttribute("aria-expanded", "false");
      btn.textContent = "Show Street View";
      return;
    }
    const url = streetViewEmbedUrl(btn.dataset.svLat || "", btn.dataset.svLon || "");
    if (!url) return;
    const frame = document.createElement("iframe");
    frame.title = "Street View";
    frame.src = url;
    frame.allowFullscreen = true;
    frame.setAttribute("sandbox", "allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox");
    hostEl.textContent = "";
    hostEl.appendChild(frame);
    hostEl.hidden = false;
    btn.setAttribute("aria-expanded", "true");
    btn.textContent = "Hide Street View";
  });
}

// ---- provenance and review state --------------------------------------------
// one badge per source (its name and licence, linking to its attribution) in
// the card's provenance slot, and the review-state mark beside it, apart. the
// same two marks on place cards, candidate cards and queue items
const OSM_SOURCE = { key: "osm", name: "OpenStreetMap", licence: "ODbL", href: "https://www.openstreetmap.org/copyright", title: "OpenStreetMap contributors, Open Database Licence" };
const PROJECT_SOURCE = { key: "project", name: "Project contributors", licence: "CC BY-NC-SA 4.0", href: "https://creativecommons.org/licenses/by-nc-sa/4.0/", title: "Project compilation, CC BY-NC-SA 4.0" };
/** @typedef {{ key: string, name: string, licence: string, href: string, title: string }} Source */
/** @param {any} claim @returns {Source} */
function claimSource(claim) {
  const ref = String(claim.record_ref || claim.source || "");
  const id = ref.includes(":") ? ref.slice(0, ref.indexOf(":")) : ref;
  const licence = String(claim.licence || "");
  const attribution = String(claim.attribution || "");
  const href = (licence.match(/https?:\/\/[^\s<>"']+/) || attribution.match(/https?:\/\/[^\s<>"']+/) || [""])[0];
  return { key: `source:${id}`, name: attribution && attribution.length <= 60 ? attribution : id || "Import", licence: licence.replace(/https?:\/\/[^\s<>"']+/g, "").trim() || "licence not stated", href, title: attribution || id };
}
/** @param {any} c @returns {Source[]} */
function sourcesOfChange(c) {
  /** @type {Source[]} */
  const out = [];
  if (String(c.place_key || "").startsWith("osm:")) out.push(OSM_SOURCE);
  out.push(c.source_claim ? claimSource(c.source_claim) : PROJECT_SOURCE);
  return out;
}
/** @param {Source[]} sources @param {string} reviewState */
function provenanceHtml(sources, reviewState) {
  const reviewed = reviewState === "reviewed";
  return `${badgesHtml(sources)}<span class="pow-review${reviewed ? " pow-review-done" : ""}" data-review-state="${reviewed ? "reviewed" : "not yet reviewed"}">${reviewed ? "Reviewed" : "Not yet reviewed"}</span>`;
}
/** @param {Source[]} sources */
function badgesHtml(sources) {
  const seen = new Set();
  const badges = sources.filter((s) => !seen.has(s.key) && seen.add(s.key)).map((s) => {
    const inner = `${esc(s.name)} <span class="pow-prov-licence">${esc(s.licence)}</span>`;
    const attrs = `class="pow-prov" data-source="${esc(s.key)}" title="${esc(s.title)}"`;
    return s.href ? `<a ${attrs} href="${esc(s.href)}" target="_blank" rel="noopener">${inner}</a>` : `<span ${attrs}>${inner}</span>`;
  }).join("");
  return `<span class="pow-provenance" role="group" aria-label="Sources">${badges}</span>`;
}

// the country a new place's identifier takes, in one form on every card:
// "Inside New Zealand (NZ)", or the distance to the nearest outline, or ZZ.
// read from the backend's words (registrationWords), which name the country
/** @param {string} country @param {string} words */
function countryLine(country, words) {
  const w = String(words || "");
  const inside = /^inside (.+); registered as ([A-Z]{2})$/.exec(w);
  if (inside) return `Inside ${inside[1]} (${inside[2]})`;
  const near = /^([\d.]+) km from (.+)'s outline \(within ([\d.]+) km\); registered as ([A-Z]{2})$/.exec(w);
  if (near) return `${near[1]} km from ${near[2]}'s outline, within ${near[3]} km: ${near[2]} (${near[4]})`;
  if (country === "ZZ") return "No country's outline is near the point: ZZ (no country)";
  return w ? `${w.charAt(0).toUpperCase()}${w.slice(1)}` : country;
}

// the typed names of a change still waiting for a reviewer's confirmation
// (b1: a new place's label and every name entry), as the backend lists them
/** @param {any} change @returns {string[]} */
function namesToConfirm(change) {
  return Array.isArray(change.name_to_confirm) ? change.name_to_confirm.map(String) : [];
}
/** @param {any} change @param {string[]} names */
function nameConfirmHtml(change, names) {
  const items = names.map((n, i) => `<li data-name-index="${i}"><q dir="auto">${esc(n)}</q> <button type="button" class="pow-btn pow-btn-quiet" data-act="confirm-name" data-index="${i}" aria-pressed="false">Confirm this name</button></li>`).join("");
  return `<section class="pow-name-confirm" data-name-confirm="pending" aria-label="${names.length === 1 ? "Name" : "Names"} to confirm for change ${change.serial}">
    <p>${names.length === 1 ? "A person typed this name" : "A person typed these names"}. It is published only once a reviewer confirms that it names the place and holds no personal detail: no street address, care-of, telephone number, person or home. If it does, decline with a note.</p>
    <ul class="pow-list">${items}</ul></section>`;
}
// a reviewer confirms each typed name on its own; once every one is
// confirmed the backend records it (confirmName) and Accept is offered
/** @param {HTMLElement} art @param {any} change @param {HTMLElement} button */
async function confirmNameStep(art, change, button) {
  const box = /** @type {HTMLElement | null} */ (art.querySelector(".pow-name-confirm"));
  const errorEl = /** @type {HTMLElement} */ (art.querySelector(".pow-error"));
  if (!box) return;
  const li = /** @type {HTMLElement | null} */ (button.closest("li"));
  if (li) li.dataset.confirmed = "true";
  button.setAttribute("aria-pressed", "true");
  button.textContent = "Confirmed";
  const next = /** @type {HTMLElement | null} */ (box.querySelector('li:not([data-confirmed]) [data-act="confirm-name"]'));
  if (next) { next.focus(); return; }
  const names = namesToConfirm(change);
  box.setAttribute("aria-busy", "true");
  try {
    await call("mutation", "placeChanges:confirmName", { serial: change.serial, names });
    change.name_to_confirm = null;
    box.dataset.nameConfirm = "confirmed";
    box.querySelectorAll('[data-act="confirm-name"]').forEach((b) => { /** @type {HTMLButtonElement} */ (b).disabled = true; });
    art.querySelectorAll('[data-why="name"]').forEach((p) => p.remove());
    const accept = /** @type {HTMLButtonElement | null} */ (art.querySelector('[data-act="accept"]'));
    art.querySelectorAll('[data-act="accept"], [data-act="override"]').forEach((b) => { /** @type {HTMLButtonElement} */ (b).disabled = false; b.removeAttribute("aria-describedby"); });
    const said = document.createElement("p");
    said.className = "pow-muted";
    said.setAttribute("role", "status");
    said.dataset.nameConfirmed = String(change.serial);
    said.textContent = `${names.length === 1 ? "Name" : "Names"} confirmed. Accept is now offered.`;
    box.append(said);
    (accept || art).focus();
  } catch (err) {
    box.querySelectorAll("li").forEach((x) => { delete /** @type {HTMLElement} */ (x).dataset.confirmed; });
    box.querySelectorAll('[data-act="confirm-name"]').forEach((b) => { b.setAttribute("aria-pressed", "false"); b.textContent = "Confirm this name"; });
    errorEl.textContent = err instanceof Error ? err.message : String(err);
    errorEl.hidden = false;
  } finally {
    box.removeAttribute("aria-busy");
  }
}
// the A key on a change whose name is not yet confirmed says so, rather than nothing
/** @param {HTMLElement} art */
function nameStillPending(art) {
  const first = /** @type {HTMLElement | null} */ (art.querySelector('.pow-name-confirm[data-name-confirm="pending"] li:not([data-confirmed]) [data-act="confirm-name"]'));
  if (!first) return false;
  const errorEl = /** @type {HTMLElement | null} */ (art.querySelector(".pow-error"));
  if (errorEl) { errorEl.textContent = "Confirm the name first: press C, or choose Confirm this name."; errorEl.hidden = false; }
  first.focus();
  return true;
}

// ---- one change ------------------------------------------------------------
/** @param {any} change */
function failedChecks(change) {
  return change.checklist.filter((/** @type {any} */ c) => c.result === "fail");
}
/** @param {any} change @param {any} session */
function changeHtml(change, session) {
  const rows = change.proposal.map((/** @type {any} */ p) => `<li><strong>${esc(CLAIM_LABEL[p.facet] || p.facet)}</strong>: ${esc(labelOf(p.facet, p.value))} <span class="pow-muted">because ${esc(p.reason)}</span></li>`).join("");
  const checks = change.checklist.map((/** @type {any} */ c) => `<li class="pow-check pow-check-${esc(c.result)}" data-check="${esc(c.check)}" title="${esc(c.note || "")}">${esc(c.check)} ${esc(CHECK_NAMES[c.check] || "")}: ${esc(labelOf("result", c.result))}</li>`).join("");
  const reviewer = session.roles.includes("reviewer") || session.roles.includes("pi");
  const failed = failedChecks(change);
  const failedNames = failed.map((/** @type {any} */ c) => `${c.check} ${CHECK_NAMES[c.check] || ""}`.trim());
  const laneText = failed.length || change.lane == null ? `cannot be accepted: ${failedNames.join(", ") || "a check failed"}` : `lane ${change.lane}`;
  const remedy = failed.map((/** @type {any} */ c) => CHECK_REMEDY[c.check]).filter(Boolean).join("; ");
  /** @type {string[]} */
  const parts = [];
  if (change.state === "open" && change.mine) {
    if (failed.length) parts.push(`<p class="pow-why-not" data-why="author">This change cannot be accepted yet: ${esc(failedNames.join(", "))} failed. To fix it, choose Revise and ${esc(remedy || "correct it")}.</p>`);
    parts.push('<div class="pow-row"><button type="button" class="pow-btn" data-act="revise">Revise</button><button type="button" class="pow-btn pow-btn-quiet" data-act="withdraw">Withdraw</button></div>');
    if (reviewer) parts.push('<p class="pow-muted" data-why="own">You cannot decide your own change: another reviewer decides it.</p>');
  } else if (change.state === "open" && change.lane === 3 && reviewer) {
    parts.push(lane3Html(change, session.roles.includes("pi")));
  } else if (change.state === "open" && reviewer) {
    const noteId = `pow-keys-${change.serial}`;
    const overridable = failed.filter((/** @type {any} */ c) => /^C[1-7]$/.test(c.check));
    const names = namesToConfirm(change);
    const nameWhy = `pow-name-why-${change.serial}`;
    const pendingAttr = names.length ? ` disabled aria-describedby="${nameWhy}"` : "";
    if (failed.length || change.blocked) {
      const why = change.blocked ? `${change.blocked.reason} ${change.blocked.remedy}` : `${failedNames.join(", ")} failed. The author can revise it (${remedy || "correct the failed check"}), or you can decline it with a note${overridable.length ? ", or accept it with an override and a reason, which sends it to lane 2" : ""}.`;
      parts.push(`<p class="pow-why-not" data-why="accept">Accept is not offered: ${esc(why)}</p>`);
      if (overridable.length && overridable.length === failed.length) {
        parts.push(`<details class="pow-override"><summary>Accept with an override (lane 2)</summary>${overridable.map((/** @type {any} */ c) => `<label class="pow-field">Reason to override ${esc(c.check)} ${esc(CHECK_NAMES[c.check] || "")}<input type="text" name="override:${esc(c.check)}" maxlength="2000"></label>`).join("")}<div class="pow-row"><button type="button" class="pow-btn" data-act="override"${pendingAttr}>Accept with override</button></div></details>`);
      }
    }
    // a typed name (a new place's label or a name entry) is confirmed on its
    // own, one name at a time, before Accept is offered (b1)
    if (names.length) parts.push(nameConfirmHtml(change, names));
    if (names.length) parts.push(`<p class="pow-why-not" data-why="name" id="${nameWhy}">Accept is offered once the name is confirmed: confirm it above, or decline with a note.</p>`);
    parts.push(`<label class="pow-field">Note (needed to decline)<input class="pow-note" type="text" maxlength="2000" aria-describedby="${noteId}"></label><p class="pow-keys pow-muted" id="${noteId}">Keys: ${names.length ? "C confirms the name, " : ""}${failed.length || change.blocked ? "" : "A accepts, "}D declines, when the change is selected. In the note, letters are typed into the note; press Esc to leave it.</p>`);
    parts.push(`<div class="pow-row pow-decide">${failed.length || change.blocked ? "" : `<button type="button" class="pow-btn" data-act="accept"${pendingAttr}>Accept</button>`}<button type="button" class="pow-btn pow-btn-quiet" data-act="decline">Decline</button></div>`);
  } else if (change.state === "accepted" && session.roles.includes("pi")) {
    // what a new place will be registered as, before the release mints it
    if (change.registers_as && change.registers_as.words) parts.push(`<p class="pow-muted" data-registers="${esc(change.registers_as.country)}">Its identifier will take the country: ${esc(countryLine(change.registers_as.country, change.registers_as.words))}.</p>`);
    if (change.blocked) parts.push(`<p class="pow-why-not" data-why="release">Release is not offered: ${esc(change.blocked.reason)} ${esc(change.blocked.remedy)}</p>`);
    else if (change.lane === 3) parts.push('<p class="pow-why-not" data-why="release">Release is not offered here: the lead decides lane 3 one by one, from the queue\'s lane 3.</p>');
    else if (change.lane === 1) parts.push('<p class="pow-muted" data-why="release">Lane 1 is released in a batch from the review queue, after a sample check.</p><div class="pow-row"><button type="button" class="pow-btn pow-btn-quiet" data-act="release">Release this one now</button></div>');
    else parts.push('<div class="pow-row"><button type="button" class="pow-btn" data-act="release">Release</button></div>');
  } else if (change.state === "released" && !reviewer && (change.lane === 3 || change.generalised || change.place_generalised)) {
    // a contributor's correction here could not restore the withheld values,
    // so the card says who corrects such a place instead of offering a refusal
    parts.push('<p class="pow-muted" data-why="correct">A reviewer handles corrections to this place, because it is shown at a generalised location.</p>');
  } else if (change.state === "released") {
    parts.push(`<details class="pow-correct"><summary>Correct this released change</summary><p class="pow-muted">A correction is a new change that restores the values shown before change ${change.serial}; it goes through review like any other.</p><label class="pow-field">What you saw or read<input type="text" name="correct-basis" maxlength="2000"></label><div class="pow-row"><button type="button" class="pow-btn" data-act="correct">Restore the earlier values</button></div></details>`);
  }
  return `<article class="pow-change" tabindex="0" data-serial="${change.serial}" data-state="${esc(change.state)}" aria-label="Change ${change.serial}, ${esc(labelOf("state", change.state))}">
    <h3>Change ${change.serial} <span class="pow-state">${esc(labelOf("state", change.state))}</span> <span class="pow-muted pow-lane">${esc(laneText)}${change.mine ? " · yours" : ""}</span></h3>
    <p class="pow-prov-line">${provenanceHtml(sourcesOfChange(change), change.review_state)}</p>
    <ul class="pow-proposal">${rows}</ul>
    ${splitNote(change.basis).note ? `<p class="pow-change-note" data-change-note>${esc(NOTE_LABEL)}${esc(splitNote(change.basis).note)}</p>` : ""}
    <ul class="pow-checks" aria-label="Checks">${checks}</ul>
    ${parts.join("")}
    <p class="pow-error" role="alert" hidden></p>
  </article>`;
}

// ---- lane 3: the lead decides each restricted change on its own ------------
// release at a generalised location (rounded to 0.01 or 0.1 degree, about 1
// or 10 km) or withhold, with a reason; never in a batch. the exact point is
// shown to the lead only, to decide
const LANE3_PRECISION = /** @type {Record<string, { label: string, digits: number }>} */ ({ "1km": { label: "about 1 km", digits: 2 }, "10km": { label: "about 10 km", digits: 1 } });
// a lane-3 change the lead may only withhold: a personal detail (C8) is
// never released, and a change with no location has nothing to generalise.
// the backend's words when it sends them (withhold_only), else the same
// reading of the checklist here
/** @param {any} change @returns {{ reason: string, remedy: string } | null} */
function withholdOnly(change) {
  if (change.withhold_only) return change.withhold_only;
  if (change.checklist.some((/** @type {any} */ c) => c.check === "C8" && (c.result === "flag" || c.result === "fail"))) {
    return { reason: "It holds a personal detail (C8), and a change with a personal detail is never released.", remedy: "The author can withdraw it and propose it again without the detail." };
  }
  if (!change.location) return { reason: "It has no location to generalise, so it cannot be released.", remedy: "The author can withdraw it and propose it again with the place's pin." };
  return null;
}
/** @param {any} change @param {boolean} lead */
function lane3Html(change, lead) {
  const flags = change.checklist.filter((/** @type {any} */ c) => (c.check === "C8" || c.check === "C9") && c.result !== "pass").map((/** @type {any} */ c) => `${c.check} ${CHECK_NAMES[c.check]}${c.note ? `: ${c.note}` : ""}`);
  const why = flags.length ? `Flagged: ${flags.join("; ")}.` : "Restricted.";
  const only = withholdOnly(change);
  const onlyHtml = only ? `<p class="pow-why-not" data-why="withhold-only">Withhold only: ${esc(only.reason)} ${esc(only.remedy)}</p>` : "";
  if (!lead) return `<p class="pow-why-not" data-why="lane3">Lane 3. ${esc(why)} The lead decides this change on its own: ${only ? "it can only be withheld" : "released at a generalised location, or withheld"}.</p>${onlyHtml}`;
  if (only) {
    return `<section class="pow-lane3" data-lane3="${change.serial}" aria-label="Lane 3 decision for change ${change.serial}">
    <p class="pow-why-not" data-why="lane3">Lane 3, decided one by one. ${esc(why)}</p>
    ${onlyHtml}
    <label class="pow-field">Reason (needed to withhold)<input type="text" name="lane3-reason" maxlength="2000"></label>
    <div class="pow-row"><button type="button" class="pow-btn" data-act="lane3-withhold">Withhold</button></div>
  </section>`;
  }
  const loc = change.location;
  const options = Object.entries(LANE3_PRECISION).map(([key, p], i) => `<label class="pow-choice pow-choice-right"><input type="radio" name="lane3-precision-${change.serial}" value="${key}"${i === 0 ? " checked" : ""}><span>${esc(p.label)}${loc ? ` · ${loc.lat.toFixed(p.digits)}, ${loc.lon.toFixed(p.digits)}` : ""}</span></label>`).join("");
  return `<section class="pow-lane3" data-lane3="${change.serial}" aria-label="Lane 3 decision for change ${change.serial}">
    <p class="pow-why-not" data-why="lane3">Lane 3, decided one by one. ${esc(why)}</p>
    ${loc ? `<p class="pow-muted" data-exact>Exact point, shown to you only: ${loc.lat.toFixed(6)}, ${loc.lon.toFixed(6)}. A release shows the place at the location you choose below.</p>` : '<p class="pow-muted">No location yet.</p>'}
    ${change.registers_as && change.registers_as.words ? `<p class="pow-muted" data-registers="${esc(change.registers_as.country)}">${esc(change.registers_as.words)}</p>` : ""}
    <fieldset class="pow-field"><legend>Release at a generalised location</legend><div class="pow-row pow-verdict" role="radiogroup">${options}</div></fieldset>
    <label class="pow-field">Reason (needed to release or withhold)<input type="text" name="lane3-reason" maxlength="2000"></label>
    <div class="pow-row"><button type="button" class="pow-btn" data-act="lane3-release">Release at the generalised location</button><button type="button" class="pow-btn pow-btn-quiet" data-act="lane3-withhold">Withhold</button></div>
  </section>`;
}
/** @param {number} serial @param {string} act @param {HTMLElement} art */
async function lane3Decide(serial, act, art) {
  const reason = /** @type {HTMLInputElement | null} */ (art.querySelector('input[name="lane3-reason"]'))?.value.trim() || "";
  if (reason.length < 3) throw new Error("Give a reason: it is kept with the decision.");
  const precision = /** @type {HTMLInputElement | null} */ (art.querySelector(`input[name="lane3-precision-${serial}"]:checked`))?.value || "1km";
  const res = await call("mutation", "placeChanges:decideLane3", act === "lane3-release" ? { serial, action: "release", precision, reason } : { serial, action: "withhold", reason });
  return act === "lane3-release"
    ? `Released: 1 change (change ${res.serial}) at ${LANE3_PRECISION[precision].label}${res.place_id ? ` as ${res.place_id}` : ""}. Frozen as export bundle ${res.bundle_id}.`
    : `Withheld: 1 change (change ${res.serial}), with your reason.`;
}

/** @param {Host} host */
export async function start(host) {
  let backendHost = "";
  try { backendHost = new URL(host.backend).hostname; } catch {}
  if (!backendHost || LIVE_BACKEND.test(backendHost)) {
    console.warn("signed-in panel: not started against this backend");
    return null;
  }
  BACKEND = host.backend;
  SESSION_KEY = PREVIEW_HOST.test(location.hostname) ? PREVIEW_SESSION_KEY : (host.sessionKey || SESSION_KEY);
  const token = savedToken();
  const map = host.map;
  const signInHref = () => `${new URL("../sign-in.html", import.meta.url).href}?return=${encodeURIComponent(location.href)}`;
  const css = document.createElement("link");
  css.rel = "stylesheet";
  css.href = new URL("./panel.css?v=20261212a", import.meta.url).href;
  document.head.appendChild(css);

  // a note at the top of the page: what happened to the session, and the way on
  /** @param {string} html */
  function showNote(html) {
    let el = /** @type {HTMLElement | null} */ (document.querySelector(".pow-session-note"));
    if (!el) {
      el = document.createElement("div");
      el.className = "pow-session-note";
      el.setAttribute("role", "status");
      (document.querySelector(".map-chrome") || document.body).appendChild(el);
    }
    el.innerHTML = `<p>${html}</p><button type="button" class="pow-btn pow-btn-quiet" data-act="dismiss-note">Close</button>`;
    // on the phone the note sits at the foot of the screen and the card makes
    // room for it, so it never covers the card's title
    document.body.classList.add("pow-has-note");
    el.querySelector('[data-act="dismiss-note"]')?.addEventListener("click", () => { el?.remove(); document.body.classList.remove("pow-has-note"); });
  }
  sessionProblem = (message) => {
    showNote(`Your sign-in was refused or has expired (${esc(message)}). Nothing more is sent until you sign in again. <a href="${esc(signInHref())}" data-act="sign-in-again">Sign in again</a>`);
  };
  // a note carried over a reload (the account changed in another tab)
  try {
    const carried = sessionStorage.getItem(NOTE_KEY);
    if (carried) { sessionStorage.removeItem(NOTE_KEY); showNote(esc(carried)); }
  } catch {}

  if (!token) return null;
  /** @type {{ user_key: string, roles: string[] }} */
  let session;
  try {
    session = await send(token, "query", "placeChanges:session", {});
  } catch (err) {
    console.warn("signed-in panel: the backend refused this session", err);
    sessionProblem(err instanceof Error ? err.message : String(err));
    return null;
  }
  BOUND = { token, userKey: session.user_key, subject: tokenSubject(token) };
  const isReviewer = session.roles.includes("reviewer") || session.roles.includes("pi");
  /** @type {any[]} */
  let candidates = [];
  /** @type {any[]} */
  const ownPopups = [];

  // the account changed or signed out in another tab: every editor closes
  // and the earlier account's typing leaves the screen at once; the page
  // then reloads into the new state, saying what happened
  let left = false;
  leave = (reason, roles = []) => {
    if (left) return;
    left = true;
    BOUND = null;
    // every account-bound surface goes at once: editors and the changes on
    // cards, the review queue with its notes and the sample's marks, the
    // nomination pin, the account box, and the layers drawn for this role
    // the batch review closes itself first, so its keys and map marker go with it
    document.querySelectorAll(".br-pane").forEach((el) => { try { el.dispatchEvent(new CustomEvent("pow-leave")); } catch {} });
    document.querySelectorAll(".pow-panel, #pow-account, .pow-queue, .br-pane, .br-marker, .pow-pin-bar, .pow-pin, .pow-counts").forEach((el) => el.remove());
    for (const p of ownPopups) { try { p.remove(); } catch {} }
    for (const id of ["pow-candidates-ring", "pow-candidates-shape", "pow-released-ring", "pow-released-shape"]) { try { if (map.getLayer(id)) map.removeLayer(id); } catch {} }
    for (const id of ["pow-candidates", "pow-released"]) { try { if (map.getSource(id)) map.removeSource(id); } catch {} }
    document.body.classList.remove("pow-signed-in");
    delete document.body.dataset.powRoles;
    const text = reason === "signed-out"
      ? "You signed out in another tab. This tab closed its editors; nothing typed here was sent."
      : `Another account${roles.length ? ` (${rolesText(roles)})` : ""} signed in on this browser in another tab. This tab closed the earlier account's editors and now shows the new account; nothing typed here was sent.`;
    showNote(esc(text));
    try { sessionStorage.setItem(NOTE_KEY, text); } catch {}
    setTimeout(() => location.reload(), 600);
  };
  window.addEventListener("storage", (event) => {
    if (event.key === SESSION_KEY || event.key === null) sameAccount();
  });
  // a closed list moves by the arrow keys in every engine: webkit opens its
  // menu on an arrow key instead, so the panel moves the choice itself (an
  // arrow with alt still opens the list)
  document.addEventListener("keydown", (event) => {
    const el = event.target;
    if (!(el instanceof HTMLSelectElement) || el.multiple || !el.closest(".pow-panel, .pow-queue, .pow-pin-bar")) return;
    if ((event.key !== "ArrowDown" && event.key !== "ArrowUp") || event.altKey || event.metaKey || event.ctrlKey) return;
    event.preventDefault();
    const next = el.selectedIndex + (event.key === "ArrowDown" ? 1 : -1);
    if (next < 0 || next >= el.options.length) return;
    el.selectedIndex = next;
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
  }, true);

  // drafts of any other account on this browser are never shown, and are cleared
  purgeOtherAccounts(session.user_key);
  document.body.classList.add("pow-signed-in");
  document.body.dataset.powRoles = session.roles.join(" ");

  // the backdrop a signed-in person chooses in the menu is kept on this
  // device. a signed-in page opens on it, or on Satellite while there is
  // none (region-map.js chooses before the map's first style, so signing in,
  // which returns to a fresh page, never reloads the style under the places);
  // batch review opens its cards on it too. from that switch to Satellite the
  // menu is outlined in the action blue until it is first opened or changed,
  // so the way to another backdrop shows. signing out reloads the page, which
  // opens on the site's default
  {
    const sel = document.getElementById("basemapSelect");
    if (sel instanceof HTMLSelectElement) {
      /** @type {string | null} */
      let chosen = null;
      let seen = false;
      try { chosen = localStorage.getItem(BACKDROP_CHOICE_KEY); seen = localStorage.getItem(BACKDROP_SEEN_KEY) === "1"; } catch {}
      if (sel.value === "satellite" && !chosen && !seen) sel.classList.add("pow-backdrop-auto");
      const markSeen = () => {
        sel.classList.remove("pow-backdrop-auto");
        try { localStorage.setItem(BACKDROP_SEEN_KEY, "1"); } catch {}
      };
      sel.addEventListener("pointerdown", markSeen);
      sel.addEventListener("change", (event) => {
        if (/** @type {any} */ (event).powAuto || !BOUND) return;
        try { localStorage.setItem(BACKDROP_CHOICE_KEY, sel.value); } catch {}
        markSeen();
      });
    }
  }

  // contribute panel: who is signed in, sign out, nominate, and the cases with no location
  const signOut = () => {
    // nothing is written for this account from here on, not even the flush
    // a blur schedules as the person presses Sign out
    BOUND = null;
    purgeAllDrafts();
    // a workos session on a preview host ends at workos too: the sign-in
    // page's sign_out route reads the session's id, clears the session and
    // sends the browser to workos's logout (the extensionless address, which
    // pages serves without a redirect)
    if (SESSION_KEY === PREVIEW_SESSION_KEY && /"provider":"workos"/.test(localStorage.getItem(SESSION_KEY) || "")) {
      location.assign(`${new URL("../sign-in", import.meta.url).href}?sign_out=1&return=${encodeURIComponent(location.href)}`);
      return;
    }
    try { localStorage.removeItem(SESSION_KEY); } catch {}
    location.reload();
  };
  function decorateContribute() {
    const minor = document.getElementById("contribute-minor");
    if (!minor || minor.querySelector("#pow-account") || !BOUND) return;
    const box = document.createElement("div");
    box.id = "pow-account";
    box.className = "pow-account";
    const pinHint = typeof window !== "undefined" && !window.matchMedia("(hover: none) and (pointer: coarse)").matches
      ? '<p class="pow-muted">On desktop, Ctrl-click (or right-click) the map to drop a pin, and Ctrl-click again to clear it.</p>'
      : "";
    box.innerHTML = `<p>Signed in as <strong>${esc(session.user_key)}</strong> (${esc(rolesText(session.roles))})</p><div class="pow-row"><button type="button" class="pow-btn" id="pow-nominate">Nominate missing PoW</button><button type="button" class="pow-btn pow-btn-quiet" id="pow-contributions-open">Your contributions</button>${isReviewer ? '<button type="button" class="pow-btn" id="pow-queue-open">Review queue</button><button type="button" class="pow-btn" id="pow-batch-review-open">Batch review</button>' : ""}<button type="button" class="pow-btn pow-btn-quiet" id="pow-sign-out">Sign out</button></div>${pinHint}<div id="pow-no-location"></div>`;
    minor.prepend(box);
    void loadOwnCounts(box);
    box.querySelector("#pow-sign-out")?.addEventListener("click", signOut);
    box.querySelector("#pow-nominate")?.addEventListener("click", () => { closeContributeSheet(); startNomination(); });
    // the contributor's own page: counts, the calendar, milestones and standing
    box.querySelector("#pow-contributions-open")?.addEventListener("click", () => {
      const opener = /** @type {HTMLElement | null} */ (document.getElementById("contribute-toggle")?.offsetParent ? document.getElementById("contribute-toggle") : document.getElementById("contribute-go"));
      closeContributeSheet();
      void import(CONTRIBUTIONS_MODULE).then((/** @type {any} */ m) => m.openContributions({ call, pseudonym: session.user_key, opener, decorate: decoratePage, isReviewer, flyTo: (/** @type {{ lat: number, lon: number }} */ loc) => map.flyTo({ center: [loc.lon, loc.lat], zoom: Math.max(map.getZoom(), 15) }) })).catch((err) => console.warn("signed-in panel: the contributions page did not open", err));
    });
    box.querySelector("#pow-batch-review-open")?.addEventListener("click", () => {
      const opener = /** @type {HTMLElement | null} */ (document.getElementById("contribute-toggle")?.offsetParent ? document.getElementById("contribute-toggle") : document.getElementById("contribute-go"));
      closeContributeSheet();
      void import(BATCH_REVIEW_MODULE).then((/** @type {any} */ m) => m.openBatchReview({ call, userKey: session.user_key, opener, map, maplibregl: host.maplibregl })).catch((err) => console.warn("signed-in panel: batch review did not open", err));
    });
    box.querySelector("#pow-queue-open")?.addEventListener("click", () => { closeContributeSheet(); void openQueue(/** @type {HTMLElement | null} */ (document.getElementById("contribute-toggle")?.offsetParent ? document.getElementById("contribute-toggle") : document.getElementById("contribute-go"))); });
    renderNoLocation();
  }
  // the contributor's own counts, from the change records, with denominators
  /** @param {HTMLElement} box */
  async function loadOwnCounts(box) {
    try {
      const res = await call("query", "placeChanges:contributorCounts", { mine: true });
      const rows = (res && res.contributors) || [];
      const r = rows.length === 1 ? rows[0] : rows.find((/** @type {any} */ x) => x.pseudonym === session.user_key);
      if (!r || !box.isConnected) return;
      const decided = typeof r.decided === "number" ? r.decided : (r.accepted || 0) + (r.declined || 0);
      const share = decided ? ` (${Math.round((100 * r.accepted) / decided)}%)` : " (none decided yet)";
      const el = document.createElement("div");
      el.className = "pow-counts";
      el.dataset.counts = JSON.stringify({ proposed: r.proposed, accepted: r.accepted, decided, declined: r.declined, open: r.open, withdrawn: r.withdrawn });
      el.innerHTML = `<h3 class="pow-h">Your changes</h3><p>${count(r.proposed || 0, "change proposed", "changes proposed")}: ${r.accepted || 0} accepted of ${decided} decided${share}; ${r.declined || 0} declined; ${r.open || 0} open; ${r.withdrawn || 0} withdrawn${r.withheld ? `; ${r.withheld} withheld` : ""}.</p>${r.accepted_after_revision ? `<p class="pow-muted">${count(r.accepted_after_revision, "change", "changes")} accepted after you revised ${r.accepted_after_revision === 1 ? "it" : "them"}.</p>` : ""}`;
      box.querySelector(".pow-counts")?.remove();
      box.querySelector(".pow-row")?.after(el);
    } catch (err) {
      console.warn("signed-in panel: own counts did not load", err);
    }
  }
  const contributePanel = document.getElementById("contribute-panel");
  if (contributePanel) new MutationObserver(() => decorateContribute()).observe(contributePanel, { childList: true, subtree: true, attributes: true, attributeFilter: ["hidden"] });
  decorateContribute();
  function closeContributeSheet() {
    const panel = document.getElementById("contribute-panel");
    if (panel && !panel.hidden) /** @type {HTMLElement | null} */ (document.getElementById("contribute-close"))?.click();
  }
  // a card opened by the panel hides the map's "Move Closer" hint, which the
  // map's own click handler shows for a click that found no tile place
  function hideClickHint() {
    const hint = document.getElementById("click-hint");
    if (hint) { hint.classList.remove("visible"); hint.textContent = ""; }
  }

  // ---- the candidate layer: what waits for review and is absent from the tiles
  const cautionColour = () => {
    const chrome = document.querySelector(".map-chrome") || document.documentElement;
    return getComputedStyle(chrome).getPropertyValue("--caution").trim() || "currentColor";
  };
  async function loadCandidates() {
    candidates = await call("query", "placeChanges:candidates", {});
    const located = candidates.filter((c) => c.location);
    const data = {
      type: "FeatureCollection",
      features: located.map((c) => ({ type: "Feature", geometry: { type: "Point", coordinates: [c.location.lon, c.location.lat] }, properties: { place_key: c.place_key, label: c.label, tradition: c.tradition || "unknown", icon: `trad-shape-${c.tradition || "other"}` } })),
    };
    if (map.getSource("pow-candidates")) map.getSource("pow-candidates").setData(data);
    else {
      map.addSource("pow-candidates", { type: "geojson", data });
      // the candidate mark: the map's caution ring under the tradition shape
      map.addLayer({ id: "pow-candidates-ring", type: "circle", source: "pow-candidates", paint: { "circle-radius": 11, "circle-color": "rgba(0,0,0,0)", "circle-stroke-color": cautionColour(), "circle-stroke-width": 2.5 } });
      map.addLayer({ id: "pow-candidates-shape", type: "symbol", source: "pow-candidates", layout: { "icon-image": ["coalesce", ["image", ["get", "icon"]], ["image", "trad-shape-other"]], "icon-size": 0.55, "icon-allow-overlap": true } });
      for (const id of ["pow-candidates-ring", "pow-candidates-shape"]) {
        map.on("click", id, (/** @type {any} */ e) => {
          const f = e.features && e.features[0];
          if (!f) return;
          const c = candidates.find((x) => x.place_key === f.properties.place_key);
          if (c) { openCandidateCard(c, e.lngLat); setTimeout(hideClickHint, 0); }
        });
        map.on("mouseenter", id, () => { map.getCanvas().style.cursor = "pointer"; });
        map.on("mouseleave", id, () => { map.getCanvas().style.cursor = ""; });
      }
    }
    renderNoLocation();
  }
  function renderNoLocation() {
    const hostEl = document.getElementById("pow-no-location");
    if (!hostEl) return;
    const none = candidates.filter((c) => !c.location);
    hostEl.innerHTML = none.length
      ? `<h3>Cases with no location (${none.length})</h3><ul class="pow-list">${none.map((c) => `<li><button type="button" class="pow-link" data-place="${esc(c.place_key)}">${esc(c.label)}</button></li>`).join("")}</ul>`
      : "";
    hostEl.querySelectorAll("button[data-place]").forEach((b) => b.addEventListener("click", () => {
      const c = candidates.find((x) => x.place_key === /** @type {HTMLElement} */ (b).dataset.place);
      // on the phone the contribute sheet gives way, so the card opens above it
      if (c) { closeContributeSheet(); openCandidateCard(c, map.getCenter()); }
    }));
  }
  /** @param {any} c @param {any} lngLat */
  function openCandidateCard(c, lngLat) {
    const where = c.location ? placeLinks(c.location) : '<p class="pow-why-not" data-why="no-location">No location yet, so there is no map, Directions or Street View for this case. To give it one, a reviewer or the author drops a pin with "Nominate missing PoW".</p>';
    const html = `<div class="popup-header" data-drag-handle="true"><h2 class="popup-title" dir="auto">${esc(c.label)}</h2></div><div class="card-scroll"><p class="place-status pow-candidate-line"><span class="pow-mark pow-mark-candidate">Candidate</span> not on the public map${c.tradition ? ` · ${esc(labelOf("tradition", c.tradition))}` : ""}${c.location ? "" : " · no location yet"}</p><p class="pow-prov-line">${provenanceHtml(c.source_claim ? [claimSource(c.source_claim)] : [PROJECT_SOURCE], "not yet reviewed")}</p>${where}<div class="pow-slot"></div></div>`;
    const popup = new host.maplibregl.Popup({ closeButton: true, maxWidth: "360px", className: "place-popup pow-candidate-popup" }).setLngLat(lngLat).setHTML(html).addTo(map);
    ownPopups.push(popup);
    host.trackPlacePopup(popup, {});
    // never request zoom-17 inset tiles at a restricted candidate's exact point
    decorateCard(popup, c.restricted ? null : (c.location || null));
    const slot = popup.getElement().querySelector(".pow-slot");
    renderPlacePanel(slot, { placeKey: c.place_key, label: c.label, location: c.location, current: { name: c.label, tradition: c.tradition || "" } });
  }
  try { await loadCandidates(); } catch (err) { console.warn("signed-in panel: candidates did not load", err); }

  // ---- released new places: drawn for signed-in users with their tradition
  // shape and a solid ring (a released place, not yet on the public tiles)
  /** @type {any[]} */
  let released = [];
  async function loadReleased() {
    // a page at a time: one unpaged read stops answering at a few thousand places
    released = await readAllPages(call, "placeChanges:releasedPlaces", "places");
    const data = {
      type: "FeatureCollection",
      features: released.filter((p) => p.location).map((p) => ({ type: "Feature", geometry: { type: "Point", coordinates: [p.location.lon, p.location.lat] }, properties: { place_key: p.place_key, place_id: p.place_id || "", label: p.label || "", icon: `trad-shape-${p.tradition || "other"}` } })),
    };
    if (map.getSource("pow-released")) { map.getSource("pow-released").setData(data); return; }
    map.addSource("pow-released", { type: "geojson", data });
    const action = getComputedStyle(document.querySelector(".map-chrome") || document.documentElement).getPropertyValue("--action").trim() || "currentColor";
    map.addLayer({ id: "pow-released-ring", type: "circle", source: "pow-released", paint: { "circle-radius": 11, "circle-color": "rgba(0,0,0,0)", "circle-stroke-color": action, "circle-stroke-width": 2.5 } });
    map.addLayer({ id: "pow-released-shape", type: "symbol", source: "pow-released", layout: { "icon-image": ["coalesce", ["image", ["get", "icon"]], ["image", "trad-shape-other"]], "icon-size": 0.55, "icon-allow-overlap": true } });
    for (const id of ["pow-released-ring", "pow-released-shape"]) {
      map.on("click", id, (/** @type {any} */ e) => {
        const f = e.features && e.features[0];
        const p = f && released.find((x) => x.place_key === f.properties.place_key);
        if (p) { openReleasedCard(p, e.lngLat); setTimeout(hideClickHint, 0); }
      });
      map.on("mouseenter", id, () => { map.getCanvas().style.cursor = "pointer"; });
      map.on("mouseleave", id, () => { map.getCanvas().style.cursor = ""; });
    }
  }
  /** @param {any} p @param {any} lngLat */
  function openReleasedCard(p, lngLat) {
    const where = p.location ? placeLinks(p.location) : "";
    const facts = [p.tradition ? labelOf("tradition", p.tradition) : "", p.denomination ? labelOf("denomination", p.denomination) : "", p.worship_use ? labelOf("worship_use", p.worship_use) : ""].filter(Boolean).join(" · ");
    const sources = (p.sources || []).map((/** @type {any} */ s) => claimSource({ record_ref: `${s.source}:`, licence: s.licence, attribution: s.attribution }));
    const html = `<div class="popup-header" data-drag-handle="true"><h2 class="popup-title" dir="auto">${esc(p.label || "Unnamed place")}</h2></div><div class="card-scroll"><p class="place-status pow-candidate-line"><span class="pow-mark pow-mark-released">Released</span> ${esc(p.place_id || "")} · not yet on the public tiles${p.precision && p.precision !== "exact" ? ` · shown at ${esc(p.precision)}` : ""}</p>${facts ? `<p class="pow-muted">${esc(facts)}</p>` : ""}<p class="pow-prov-line">${provenanceHtml(sources.length ? sources : [PROJECT_SOURCE], p.review_state || "not yet reviewed")}</p>${where}<div class="pow-slot"></div></div>`;
    const popup = new host.maplibregl.Popup({ closeButton: true, maxWidth: "360px", className: "place-popup pow-candidate-popup pow-released-popup" }).setLngLat(lngLat).setHTML(html).addTo(map);
    ownPopups.push(popup);
    host.trackPlacePopup(popup, {});
    decorateCard(popup, p.location || null);
    const slot = popup.getElement().querySelector(".pow-slot");
    void renderPlacePanel(slot, { placeKey: p.place_key, label: p.label || "", location: p.location, current: { name: p.label || "", tradition: p.tradition || "", denomination: p.denomination || "", worship_use: p.worship_use || "" } });
  }
  try {
    await loadReleased();
  } catch (err) {
    console.warn("signed-in panel: released places did not load", err);
    // said on the map too, so a person signed in knows the overlay is missing
    showNote("Released places did not load, so the map does not show them. Reload the page to try again.");
    const note = document.querySelector(".pow-session-note");
    note?.setAttribute("role", "alert");
    note?.setAttribute("data-note", "released-failed");
  }

  // the openstreetmap places the map draws within 50 m of a point (c4)
  /** @param {{ lat: number, lon: number }} loc */
  function nearbyKnown(loc) {
    if (!map.getLayer(host.placesLayer)) return [];
    const p = map.project([loc.lon, loc.lat]);
    const r = 60;
    const found = map.queryRenderedFeatures([[p.x - r, p.y - r], [p.x + r, p.y + r]], { layers: [host.placesLayer] });
    const near = found.filter((/** @type {any} */ f) => {
      const [lon, lat] = f.geometry.coordinates;
      const dy = (lat - loc.lat) * 111320;
      const dx = (lon - loc.lon) * 111320 * Math.cos((loc.lat * Math.PI) / 180);
      return Math.hypot(dx, dy) <= 50 && f.properties && f.properties.id;
    });
    return [...new Set(near.map((/** @type {any} */ f) => `osm:${f.properties.id}`))].slice(0, 20);
  }

  // ---- nominate missing pow: a pin dropped on the map, by pointer or keys
  function startNomination() {
    if (!BOUND) return;
    const centre = map.getCenter();
    const el = document.createElement("div");
    el.className = "pow-pin";
    el.setAttribute("aria-hidden", "true");
    const marker = new host.maplibregl.Marker({ element: el, draggable: true }).setLngLat(centre).addTo(map);
    const bar = document.createElement("div");
    bar.className = "pow-pin-bar";
    bar.setAttribute("role", "dialog");
    bar.setAttribute("aria-label", "Place the pin for a missing place of worship");
    bar.innerHTML = '<p>Click or tap the map at the place: the pin goes there and the form opens. Or drag the pin and choose Place pin here. With keys: the arrow keys move the pin, Enter places it, Esc stops.</p><div class="pow-row"><button type="button" class="pow-btn" data-act="pin-here">Place pin here</button><button type="button" class="pow-btn pow-btn-quiet" data-act="pin-cancel">Stop</button></div>';
    (document.querySelector(".map-chrome") || document.body).appendChild(bar);
    const here = /** @type {HTMLButtonElement} */ (bar.querySelector('[data-act="pin-here"]'));
    here.focus();
    // a click or tap on the map places the pin there and opens the form, so
    // the pin is one action
    /** @param {any} e */
    const onMapClick = (e) => { marker.setLngLat(e.lngLat); here.click(); setTimeout(hideClickHint, 0); };
    map.on("click", onMapClick);
    const finish = () => { map.off("click", onMapClick); bar.remove(); document.removeEventListener("keydown", onKey, true); };
    /** @param {KeyboardEvent} e */
    function onKey(e) {
      if (!bar.isConnected) return;
      const step = e.shiftKey ? 40 : 8;
      const moves = /** @type {Record<string, number[]>} */ ({ ArrowUp: [0, -step], ArrowDown: [0, step], ArrowLeft: [-step, 0], ArrowRight: [step, 0] });
      if (moves[e.key]) {
        e.preventDefault(); e.stopPropagation();
        const p = map.project(marker.getLngLat());
        marker.setLngLat(map.unproject([p.x + moves[e.key][0], p.y + moves[e.key][1]]));
      } else if (e.key === "Escape") {
        e.preventDefault(); finish(); marker.remove();
      }
    }
    document.addEventListener("keydown", onKey, true);
    bar.querySelector('[data-act="pin-cancel"]')?.addEventListener("click", () => { finish(); marker.remove(); });
    here.addEventListener("click", () => {
      const at = marker.getLngLat();
      finish();
      marker.remove();
      const loc = { lat: Number(at.lat.toFixed(6)), lon: Number(at.lng.toFixed(6)) };
      const html = `<div class="popup-header" data-drag-handle="true"><h2 class="popup-title">Nominate missing PoW</h2></div><div class="card-scroll"><p class="place-status pow-candidate-line"><span class="pow-mark pow-mark-draft">Draft</span> a nomination, not on the public map</p>${placeLinks(loc)}<div class="pow-slot"></div></div>`;
      const popup = new host.maplibregl.Popup({ closeButton: true, maxWidth: "360px", className: "place-popup pow-candidate-popup pow-nomination-popup" }).setLngLat(at).setHTML(html).addTo(map);
      ownPopups.push(popup);
      host.trackPlacePopup(popup, {});
      decorateCard(popup, loc);
      const slot = popup.getElement().querySelector(".pow-slot");
      void renderPlacePanel(slot, { placeKey: "new", label: "", location: loc, current: {}, nomination: true });
      // the tradition is the next choice: focus goes there
      /** @type {HTMLElement | null} */ (popup.getElement().querySelector('select[name="tradition"]'))?.focus();
    });
  }


  // ---- the review queue: one queue by lane, one key for each decision; the
  // lead's release panel below it ------------------------------------------
  // three lanes, and one filter: changes with a failed check, which are in no
  // lane until the author revises them or a reviewer overrides the check
  const LANE_NAMES = /** @type {Record<string, string>} */ ({ 1: "Lane 1 · routine", 2: "Lane 2 · attention", 3: "Lane 3 · restricted", blocked: "Filter: cannot be accepted yet" });
  /** @param {HTMLElement | null} opener */
  async function openQueue(opener) {
    document.querySelector(".pow-queue")?.remove();
    const pane = document.createElement("section");
    pane.className = "pow-queue";
    pane.setAttribute("role", "dialog");
    pane.setAttribute("aria-label", "Review queue");
    pane.tabIndex = -1;
    pane.innerHTML = `<div class="pow-row pow-queue-head"><h2 class="pow-h">Review queue</h2><button type="button" class="pow-btn pow-btn-quiet" data-act="close-queue">Close</button></div>
      <div class="pow-row pow-lanes" role="group" aria-label="Lanes"></div>
      <p class="pow-keys">Keys: A accepts, D declines, N next, P previous, when the change is selected. In a note, letters are typed into the note; press Esc to leave it.</p>
      <p class="pow-saved" role="status"></p>
      <div class="pow-queue-item"></div>
      ${session.roles.includes("pi") ? '<section class="pow-release" aria-label="Release"><h3 class="pow-h">Release (lead)</h3><div class="pow-release-body"><p class="pow-muted">Loading accepted changes…</p></div></section>' : ""}`;
    (document.querySelector(".map-chrome") || document.body).appendChild(pane);
    const status = /** @type {HTMLElement} */ (pane.querySelector(".pow-saved"));
    const itemEl = /** @type {HTMLElement} */ (pane.querySelector(".pow-queue-item"));
    const lanesEl = /** @type {HTMLElement} */ (pane.querySelector(".pow-lanes"));
    const close = () => { pane.remove(); opener?.focus(); };
    pane.querySelector('[data-act="close-queue"]')?.addEventListener("click", close);
    /** @type {Record<string, any[]>} */
    let byLane = { 1: [], 2: [], 3: [], blocked: [] };
    // the backend's exact counts by lane, and where each lane's next page
    // starts: the queue reads a page at a time, with no fixed cap
    /** @type {Record<string, number>} */
    let counts = {};
    /** @type {Record<string, { cursor: string | null, done: boolean, loading?: Promise<void> | null }>} */
    const pages = {};
    let lane = "1";
    let index = 0;
    const total = (/** @type {string} */ k) => (typeof counts[k] === "number" ? counts[k] : byLane[k].length);
    /** @param {string} k */
    function loadMore(k) {
      const p = pages[k];
      // the blocked list pages on its own, from its first page (a null cursor)
      if (!p || p.done || (!p.cursor && k !== "blocked")) return Promise.resolve();
      if (p.loading) return p.loading;
      p.loading = (async () => {
        try {
          const res = k === "blocked"
            ? await call("query", "placeChanges:queue", { blocked: true, cursor: p.cursor })
            : await call("query", "placeChanges:queue", { state: "open", lane: Number(k), cursor: p.cursor });
          const seen = new Set(byLane[k].map((c) => c.serial));
          for (const c of res.items) if ((k === "blocked" || laneOfItem(c) === k) && !seen.has(c.serial)) byLane[k].push(c);
          const next = res.pages && res.pages[k === "blocked" ? "blocked" : `open:${k}`];
          pages[k] = { cursor: next ? next.continue_cursor : null, done: next ? Boolean(next.is_done) : true, loading: null };
          if (res.counts && res.counts.open) counts = { ...counts, ...res.counts.open };
          renderLanes();
        } catch { p.loading = null; }
      })();
      return p.loading;
    }
    // a lane-3 change stays in lane 3, where the lead decides it on its own
    const laneOfItem = (/** @type {any} */ c) => (c.lane === 3 ? "3" : c.lane == null || failedChecks(c).length || c.blocked ? "blocked" : String(c.lane));
    function renderLanes() {
      lanesEl.innerHTML = Object.keys(LANE_NAMES).map((k) => `<button type="button" class="pow-btn ${k === lane ? "" : "pow-btn-quiet"}${k === "blocked" ? " pow-filter" : ""}" data-lane="${k}" aria-pressed="${k === lane}"${k === "blocked" ? ' title="A filter, not a lane: changes with a failed check, in no lane until revised or overridden"' : ""}>${esc(LANE_NAMES[k])} (${total(k)})</button>`).join("");
      lanesEl.querySelectorAll("button[data-lane]").forEach((b) => b.addEventListener("click", () => { lane = /** @type {HTMLElement} */ (b).dataset.lane || "1"; index = 0; renderLanes(); renderItem(); }));
    }
    function renderItem() {
      const list = byLane[lane];
      const pending = pages[lane];
      // an empty first page is not an empty list: the next pages are read
      // before the panel says nothing is there
      if (!list.length && pending && !pending.done && (pending.cursor || lane === "blocked")) {
        const k = lane;
        const before = pending.cursor;
        itemEl.innerHTML = `<p class="pow-muted" data-loading="${esc(k)}">Looking for ${esc(LANE_NAMES[k].toLowerCase())}…</p>`;
        void loadMore(k).then(() => {
          const after = pages[k];
          // a page that moved on (or the last page) is shown; a failed read stops here
          if (lane === k && (byLane[k].length || !after || after.done || after.cursor !== before)) renderItem();
          else if (lane === k) itemEl.innerHTML = `<p class="pow-muted">Could not load ${esc(LANE_NAMES[k].toLowerCase())}; choose it again to retry.</p>`;
        });
        return;
      }
      if (!list.length) { itemEl.innerHTML = `<p class="pow-muted">Nothing open in ${esc(LANE_NAMES[lane].toLowerCase())}.</p>`; return; }
      index = Math.max(0, Math.min(index, list.length - 1));
      const c = list[index];
      // the queue item offers what the place card offers: its map, Directions and Street View
      const where = c.location ? placeLinks(c.location) : '<p class="pow-why-not" data-why="no-location">No location yet, so there is no map, Directions or Street View for this change.</p>';
      // the next page is read before the last loaded item is reached
      if (index >= list.length - 5) void loadMore(lane);
      itemEl.innerHTML = `<p class="pow-muted">Item ${index + 1} of ${total(lane)} · ${esc(placeNameOf(c))}${c.location ? ' · <button type="button" class="pow-link" data-act="show-on-map">Show on the map</button>' : ""}</p>${where}${changeHtml(c, session)}`;
      const art = /** @type {HTMLElement} */ (itemEl.querySelector(".pow-change"));
      itemEl.querySelector('[data-act="show-on-map"]')?.addEventListener("click", () => { map.flyTo({ center: [c.location.lon, c.location.lat], zoom: 17 }); if (window.matchMedia("(max-width: 640px)").matches) close(); });
      art.querySelectorAll("button[data-act]").forEach((b) => b.addEventListener("click", () => {
        const a = /** @type {HTMLElement} */ (b).dataset.act || "";
        if (a === "confirm-name") void confirmNameStep(art, c, /** @type {HTMLElement} */ (b));
        else void decide(c, a, art);
      }));
      art.focus();
    }
    /** @param {any} c @param {string} act @param {HTMLElement} art */
    async function decide(c, act, art) {
      const errorEl = /** @type {HTMLElement} */ (art.querySelector(".pow-error"));
      const note = /** @type {HTMLInputElement | null} */ (art.querySelector(".pow-note"))?.value || "";
      errorEl.hidden = true;
      // accept and decline show the next item at once, from the list held,
      // and confirm when the backend answers; a refusal puts the item back
      // with the backend's reason
      if (act === "accept" || act === "decline") {
        if (act === "decline" && note.trim().length < 3) {
          errorEl.textContent = "A decline needs a note: say why in a few words, then press D again.";
          errorEl.hidden = false;
          /** @type {HTMLElement | null} */ (art.querySelector(".pow-note"))?.focus();
          return;
        }
        const from = lane;
        const at = byLane[from].findIndex((x) => x.serial === c.serial);
        byLane[from] = byLane[from].filter((x) => x.serial !== c.serial);
        if (typeof counts[from] === "number") counts[from] = Math.max(0, counts[from] - 1);
        renderLanes();
        renderItem();
        status.textContent = `${act === "decline" ? "Declining" : "Accepting"} change ${c.serial}…`;
        delete status.dataset.decided;
        try {
          const res = await call("mutation", "placeChanges:decide", { serial: c.serial, outcome: act === "accept" ? "accepted" : "declined", note });
          status.textContent = `${act === "decline" ? "Declined" : "Accepted"}: ${count(1, "change", "changes")} (change ${res.serial}).`;
          status.dataset.decided = String(res.serial);
          void loadRelease();
        } catch (err) {
          byLane[from].splice(Math.max(0, at), 0, c);
          if (typeof counts[from] === "number") counts[from] += 1;
          lane = from;
          index = Math.max(0, at);
          renderLanes();
          renderItem();
          status.textContent = `Change ${c.serial} was not ${act === "decline" ? "declined" : "accepted"}: ${err instanceof Error ? err.message : String(err)}`;
        }
        return;
      }
      try {
        let res;
        if (act === "accept") res = await call("mutation", "placeChanges:decide", { serial: c.serial, outcome: "accepted", note });
        else if (act === "decline") res = await call("mutation", "placeChanges:decide", { serial: c.serial, outcome: "declined", note });
        else if (act === "override") {
          const overrides = Array.from(art.querySelectorAll('input[name^="override:"]')).map((i) => ({ check: /** @type {HTMLInputElement} */ (i).name.slice(9), reason: /** @type {HTMLInputElement} */ (i).value.trim() }));
          const missing = overrides.filter((o) => o.reason.length < 3).map((o) => o.check);
          if (missing.length) throw new Error(`Give a reason to override ${missing.join(" and ")}.`);
          res = await call("mutation", "placeChanges:decide", { serial: c.serial, outcome: "accepted", note, overrides });
        } else if (act === "lane3-release" || act === "lane3-withhold") {
          status.textContent = await lane3Decide(c.serial, act, art);
          void loadReleased().catch(() => {});
          status.dataset.decided = String(c.serial);
          byLane[lane] = byLane[lane].filter((x) => x.serial !== c.serial);
          if (typeof counts[lane] === "number") counts[lane] = Math.max(0, counts[lane] - 1);
          renderLanes();
          renderItem();
          return;
        } else return;
        status.textContent = `${act === "decline" ? "Declined" : "Accepted"}: ${count(1, "change", "changes")} (change ${res.serial}).`;
        status.dataset.decided = String(res.serial);
        // the next item shows at once, from the list already held
        byLane[lane] = byLane[lane].filter((x) => x.serial !== c.serial);
        if (typeof counts[lane] === "number") counts[lane] = Math.max(0, counts[lane] - 1);
        renderLanes();
        renderItem();
        void loadRelease();
      } catch (err) {
        errorEl.textContent = err instanceof Error ? err.message : String(err);
        errorEl.hidden = false;
      }
    }
    pane.addEventListener("keydown", (e) => {
      const target = /** @type {HTMLElement} */ (e.target);
      if (e.key === "Escape") {
        if (target.matches("input, textarea, select")) { e.preventDefault(); e.stopPropagation(); /** @type {HTMLElement | null} */ (itemEl.querySelector(".pow-change"))?.focus(); return; }
        e.preventDefault(); e.stopPropagation(); close(); return;
      }
      if (target.matches("input, textarea, select") || e.metaKey || e.ctrlKey || e.altKey) return;
      const key = e.key.toLowerCase();
      if (key === "n" || key === "p") {
        e.preventDefault();
        // past the last loaded item, the next page is read first
        if (key === "n" && index >= byLane[lane].length - 1 && pages[lane] && !pages[lane].done) { void loadMore(lane).then(() => { index += 1; renderItem(); }); return; }
        index += key === "n" ? 1 : -1;
        renderItem();
        return;
      }
      const qArt = /** @type {HTMLElement | null} */ (itemEl.querySelector(".pow-change"));
      if (key === "c" && qArt) { const b = /** @type {HTMLElement | null} */ (qArt.querySelector('.pow-name-confirm li:not([data-confirmed]) [data-act="confirm-name"]')); if (b) { e.preventDefault(); e.stopPropagation(); b.click(); } return; }
      if (key === "a" && qArt && nameStillPending(qArt)) { e.preventDefault(); e.stopPropagation(); return; }
      const button = key === "a" ? itemEl.querySelector('[data-act="accept"]') : key === "d" ? itemEl.querySelector('[data-act="decline"]') : null;
      if (button) { e.preventDefault(); e.stopPropagation(); /** @type {HTMLElement} */ (button).click(); }
    }, true);
    try {
      const res = await call("query", "placeChanges:queue", { state: "open" });
      byLane = { 1: [], 2: [], 3: [], blocked: [] };
      for (const c of res.items) byLane[laneOfItem(c)].push(c);
      if (res.counts && res.counts.open) counts = { ...res.counts.open };
      for (const k of ["1", "2", "3"]) {
        const p = res.pages && res.pages[`open:${k}`];
        pages[k] = { cursor: p ? p.continue_cursor : null, done: p ? Boolean(p.is_done) : true, loading: null };
      }
      // blocked changes beyond those the lanes' first pages held are read from the blocked list
      pages.blocked = { cursor: null, done: total("blocked") <= byLane.blocked.length, loading: null };
      lane = ["1", "2", "3", "blocked"].find((k) => byLane[k].length) || "1";
      renderLanes();
      renderItem();
    } catch (err) {
      itemEl.innerHTML = `<p class="pow-error" role="alert">The queue did not load: ${esc(err instanceof Error ? err.message : err)}</p>`;
    }
    // the lead's release panel: lane 1 in one action after a sample check,
    // lane 2 one by one, lane 3 withheld
    async function loadRelease() {
      const rel = /** @type {HTMLElement | null} */ (pane.querySelector(".pow-release-body"));
      if (!rel) return;
      try {
        const [res, srcs] = await Promise.all([call("query", "placeChanges:queue", { state: "accepted" }), call("query", "placeChanges:importSources", {})]);
        const acc = /** @type {Record<string, any[]>} */ ({ 1: [], 2: [], 3: [] });
        for (const c of res.items) (acc[String(c.lane)] || acc[2]).push(c);
        // the count is the backend's: what the lane-1 batch would take now,
        // accepted changes and imports from signed-off sources
        const waiting = res.counts.batch || { waiting: acc[1].length, accepted: acc[1].length, on_rules: 0 };
        const sourcesHtml = (srcs.sources || []).length
          ? `<h4 class="pow-h">Import sources</h4><ul class="pow-list pow-sources">${srcs.sources.map((/** @type {any} */ s) => `<li data-source="${esc(s.source)}">${badgesHtml([claimSource({ record_ref: `${s.source}:`, licence: s.licence, attribution: s.attribution })])} · ${count(s.open, "open change", "open changes")}, ${s.clean} with every check passing. ${s.signed_off ? `<span class="pow-muted" data-signed-off="true">Signed off by ${esc(s.signed_off.by)} on ${new Date(s.signed_off.at).toISOString().slice(0, 10)}: its clean imports enter the lane-1 batch without a reviewer and are released as not yet reviewed.</span>` : `<button type="button" class="pow-btn pow-btn-quiet" data-act="sign-off" data-source="${esc(s.source)}" data-licence="${esc(s.licence)}" data-attribution="${esc(s.attribution)}">Sign off this source, its licence and attribution</button>`}</li>`).join("")}</ul>`
          : "";
        rel.innerHTML = `<p data-batch-waiting="${waiting.waiting}">Lane 1: ${count(waiting.waiting, "change", "changes")} waiting (${waiting.accepted} accepted by a reviewer; ${waiting.on_rules} ${waiting.on_rules === 1 ? "import" : "imports"} from signed-off sources, released as not yet reviewed).</p>${waiting.waiting ? '<div class="pow-row"><button type="button" class="pow-btn" data-act="prepare">Prepare a batch and draw a sample</button></div>' : '<p class="pow-muted" data-why="prepare">Nothing to batch yet: accept lane-1 changes in the queue, or sign off an import source below.</p>'}<div class="pow-batch"></div>${sourcesHtml}
          <p>Lane 2, one by one: ${count(acc[2].length, "accepted change", "accepted changes")}.</p><ul class="pow-list">${acc[2].map((c) => `<li>Change ${c.serial} · ${esc(placeNameOf(c))} <button type="button" class="pow-btn pow-btn-quiet" data-release="${c.serial}">Release</button></li>`).join("")}</ul>
          <p class="pow-muted" data-lane3-note>Lane 3 is never batched: each restricted change is released at a generalised location or withheld, one by one, from the queue's lane 3.</p>`;
        rel.querySelectorAll("button[data-release]").forEach((b) => b.addEventListener("click", async () => {
          try {
            const r = await call("mutation", "placeChanges:release", { serial: Number(/** @type {HTMLElement} */ (b).dataset.release), note: "" });
            status.textContent = `Released: ${count(typeof r.released === "number" ? r.released : 1, "change", "changes")} (change ${r.serial}). Frozen as export bundle ${r.bundle_id}.`;
            void loadRelease();
            void loadReleased().catch(() => {});
          } catch (err) { status.textContent = err instanceof Error ? err.message : String(err); }
        }));
        rel.querySelector('[data-act="prepare"]')?.addEventListener("click", () => prepareBatch(/** @type {HTMLElement} */ (rel.querySelector(".pow-batch"))));
        rel.querySelectorAll('button[data-act="sign-off"]').forEach((b) => b.addEventListener("click", async () => {
          const d = /** @type {HTMLElement} */ (b).dataset;
          try {
            const r = await call("mutation", "placeChanges:signOffSource", { source: d.source || "", licence: d.licence || "", attribution: d.attribution || "", note: "" });
            status.textContent = r.repeated ? `Source ${r.source} was already signed off: nothing new was written.` : `Signed off: 1 source (${r.source}), with its licence and attribution.`;
            status.dataset.signedOff = r.source;
            void loadRelease();
          } catch (err) { status.textContent = err instanceof Error ? err.message : String(err); }
        }));
      } catch (err) {
        rel.innerHTML = `<p class="pow-error" role="alert">Accepted changes did not load: ${esc(err instanceof Error ? err.message : err)}</p>`;
      }
    }
    /** @param {HTMLElement} box */
    async function prepareBatch(box) {
      box.innerHTML = '<p class="pow-muted">Drawing a sample…</p>';
      try {
        const batch = await call("mutation", "placeChanges:prepareBatch", { lane: 1 });
        /** @type {Record<number, string>} */
        const verdicts = {};
        box.innerHTML = `<p>The batch holds ${count(batch.count, "change", "changes")}${batch.on_rules ? `, ${batch.on_rules} of them ${batch.on_rules === 1 ? "an import" : "imports"} from signed-off sources that no reviewer has read` : ""}. Check this sample of ${batch.sample.length}, drawn at random, and mark each one right or wrong. A change marked wrong is not released: it returns to the queue with your mark. Three or more wrong and the batch is not released together.</p>
          <p class="pow-keys pow-muted" id="pow-sample-keys">Keys: R marks the selected change right, W wrong; each mark moves to the next.</p>
          <ol class="pow-sample" aria-describedby="pow-sample-keys">${batch.sample.map((/** @type {any} */ c) => `<li data-serial="${c.serial}" tabindex="0"><fieldset class="pow-field"><legend>Change ${c.serial} · ${esc(placeNameOf(c))}</legend><p class="pow-prov-line">${provenanceHtml(sourcesOfChange(c), c.review_state)}</p><p class="pow-muted">${c.proposal.map((/** @type {any} */ p) => `${esc(CLAIM_LABEL[p.facet] || p.facet)}: ${esc(labelOf(p.facet, p.value))}, because ${esc(p.reason)}`).join("; ")}</p>${c.location ? placeLinks(c.location) : '<p class="pow-why-not" data-why="no-location">No location yet, so there is no map, Directions or Street View for this change.</p>'}<div class="pow-row pow-verdict" role="radiogroup" aria-label="Change ${c.serial}: right or wrong"><label class="pow-choice pow-choice-right"><input type="radio" name="verdict-${c.serial}" value="right"><span>Right</span></label><label class="pow-choice pow-choice-wrong"><input type="radio" name="verdict-${c.serial}" value="wrong"><span>Wrong</span></label></div></fieldset></li>`).join("")}</ol>
          <div class="pow-row"><button type="button" class="pow-btn" data-act="release-batch" disabled>Release ${count(batch.count, "change", "changes")}</button></div><p class="pow-why-not" data-why="batch"></p>`;
        const go = /** @type {HTMLButtonElement} */ (box.querySelector('[data-act="release-batch"]'));
        const why = /** @type {HTMLElement} */ (box.querySelector('[data-why="batch"]'));
        const update = () => {
          const marked = Object.keys(verdicts).length;
          const wrong = Object.values(verdicts).filter((v) => v === "wrong").length;
          if (marked < batch.sample.length) { go.disabled = true; why.hidden = false; why.textContent = `Release waits for a mark on every sampled change: ${marked} of ${batch.sample.length} marked.`; }
          else if (wrong >= 3) { go.disabled = true; why.hidden = false; why.textContent = `${wrong} of the sample are wrong, so this batch is not released together. Decline the wrong ones in the queue, then prepare a new batch.`; }
          else {
            go.disabled = false;
            go.textContent = wrong ? `Release ${count(batch.count - wrong, "change", "changes")}; ${wrong} marked wrong ${wrong === 1 ? "returns" : "return"} to the queue` : `Release ${count(batch.count, "change", "changes")}`;
            why.hidden = true; why.textContent = "";
          }
        };
        update();
        box.querySelectorAll('input[type="radio"]').forEach((r) => r.addEventListener("change", () => { const i = /** @type {HTMLInputElement} */ (r); verdicts[Number(i.name.slice(8))] = i.value; update(); }));
        // R and W mark the sampled change that holds focus, then focus moves on
        box.querySelector(".pow-sample")?.addEventListener("keydown", (ev) => {
          const event = /** @type {KeyboardEvent} */ (ev);
          if (event.altKey || event.ctrlKey || event.metaKey) return;
          const key = event.key.toLowerCase();
          if (key !== "r" && key !== "w") return;
          const li = /** @type {HTMLElement | null} */ (event.target instanceof Element ? event.target.closest(".pow-sample > li") : null);
          const input = /** @type {HTMLInputElement | null} */ (li?.querySelector(`input[value="${key === "r" ? "right" : "wrong"}"]`) || null);
          if (!li || !input) return;
          event.preventDefault();
          input.checked = true;
          input.dispatchEvent(new Event("change", { bubbles: true }));
          const next = /** @type {HTMLElement | null} */ (li.nextElementSibling);
          (next || li).focus();
        });
        go.addEventListener("click", async () => {
          go.disabled = true;
          try {
            /** @type {any} */
            let res = await call("mutation", "placeChanges:releaseBatch", { batchId: batch.batch_id, verdicts: Object.entries(verdicts).map(([s, v]) => ({ serial: Number(s), verdict: v })), note: "" });
            // a large batch is released in steps on the backend: its progress
            // is read every second until it is released or refused
            while (res && res.status === "releasing") {
              status.textContent = String(res.message || `Releasing ${res.done ?? 0} of ${res.total ?? batch.count} changes`);
              status.dataset.releasing = String(res.done ?? 0);
              await new Promise((r) => setTimeout(r, 1000));
              if (!box.isConnected) return;
              res = await call("query", "placeChanges:batchRelease", { batchId: batch.batch_id });
            }
            delete status.dataset.releasing;
            if (res && res.status === "refused") throw new Error(String(res.refused || res.message || "The batch was refused; nothing was released."));
            // the counts are the backend's: what was released and what it returned
            const back = Number(res.returned ?? res.returned_wrong ?? (Array.isArray(res.returned_serials) ? res.returned_serials.length : 0)) || 0;
            status.textContent = `Released ${count(res.released, "change", "changes")}${back ? `; ${back} marked wrong returned to the queue` : ""}${res.repeated ? " (already released)" : ""}${res.on_rules ? `. ${res.on_rules} of them not yet reviewed` : ""}. Frozen as export bundle ${res.bundle_id}.`;
            status.dataset.released = String(res.released);
            status.dataset.returned = String(back);
            void loadReleased().catch(() => {});
            status.dataset.bundle = res.bundle_id;
            void loadRelease();
          } catch (err) {
            why.hidden = false;
            why.textContent = err instanceof Error ? err.message : String(err);
            update();
          }
        });
      } catch (err) {
        box.innerHTML = `<p class="pow-error" role="alert">${esc(err instanceof Error ? err.message : err)}</p>`;
      }
    }
    void loadRelease();
  }

  // ---- the place panel inside a card ----------------------------------------
  /** @param {Element} slot @param {{ placeKey: string, label: string, location: { lat: number, lon: number } | null, current: Record<string, string>, nomination?: boolean, statusEl?: HTMLElement | null }} place */
  async function renderPlacePanel(slot, place) {
    slot.classList.add("pow-panel", isReviewer ? "pow-panel-reviewer" : "pow-panel-ra");
    // an ra's card leads with the editor; a reviewer's and the lead's lead
    // with the open changes, the editor one press away
    const located = Boolean(place.location && Number.isFinite(Number(place.location.lat)) && Number.isFinite(Number(place.location.lon)));
    // the place's coordinates on every card, copied by a tap on them; at the
    // card's foot, so the decisions and the editor keep the first screen
    const coordsLine = located && place.location ? `<p class="pow-coords-line" data-coords-line>Coordinates ${coordsCopyHtml(Number(place.location.lat), Number(place.location.lon), "pow-btn pow-btn-quiet")}</p>` : "";
    slot.innerHTML = `${isReviewer && !place.nomination ? '<div class="pow-row"><button type="button" class="pow-btn pow-btn-quiet" data-act="suggest">Suggest a change</button><button type="button" class="pow-btn pow-btn-quiet" data-act="history">History</button></div>' : ""}<div class="pow-changes" aria-live="polite"></div><div class="pow-body"></div>${!isReviewer && !place.nomination ? '<div class="pow-row"><button type="button" class="pow-btn pow-btn-quiet" data-act="history">History</button></div>' : ""}${coordsLine}`;
    const body = /** @type {HTMLElement} */ (slot.querySelector(".pow-body"));
    const list = /** @type {HTMLElement} */ (slot.querySelector(".pow-changes"));
    // a tap on shown coordinates (this line's, or the form's "now") copies them
    if (!(/** @type {HTMLElement} */ (slot)).dataset.copyWired) {
      /** @type {HTMLElement} */ (slot).dataset.copyWired = "1";
      slot.addEventListener("click", (e) => {
        const b = e.target instanceof Element ? e.target.closest("[data-copy-coords]") : null;
        if (b) { e.stopPropagation(); void copyCoords(/** @type {HTMLElement} */ (b)); }
      });
    }
    let version = "v0";
    /** @type {any[]} */
    let shown = [];
    // a save waits for the place's version, which the first refresh reads
    /** @type {(v?: unknown) => void} */
    let versionRead = () => {};
    const versionReady = new Promise((r) => { versionRead = r; });
    if (place.placeKey === "new") versionRead();
    /** @param {string} html */
    const say = (html) => {
      let el = /** @type {HTMLElement | null} */ (slot.querySelector(".pow-saved"));
      if (!el) { el = document.createElement("p"); el.className = "pow-saved"; el.setAttribute("role", "status"); slot.prepend(el); }
      el.innerHTML = html;
      return el;
    };
    async function refresh() {
      if (place.placeKey === "new") return;
      try {
        const res = await call("query", "placeChanges:forPlace", { placeKey: place.placeKey });
        version = res.version;
        versionRead();
        shown = res.changes;
        // the card's provenance slot: one badge per source, and the review state beside it
        if (place.statusEl) {
          place.statusEl.innerHTML = provenanceHtml([...(place.placeKey.startsWith("osm:") ? [OSM_SOURCE] : []), ...(res.sources || []).map((/** @type {any} */ s) => claimSource({ record_ref: `${s.source}:`, licence: s.licence, attribution: s.attribution }))], res.review_state);
          place.statusEl.classList.add("pow-prov-line");
        }
        // open changes are counted apart from accepted ones waiting for release
        const open = res.changes.filter((/** @type {any} */ c) => c.state === "open");
        const waiting = res.changes.filter((/** @type {any} */ c) => c.state === "accepted");
        // a place released at a generalised location: each released change on
        // it says so, so the card offers no restore to a contributor
        const generalisedPlace = res.changes.some((/** @type {any} */ c) => c.generalised);
        const closed = res.changes.filter((/** @type {any} */ c) => c.state !== "open" && c.state !== "accepted").map((/** @type {any} */ c) => (generalisedPlace ? { ...c, place_generalised: true } : c));
        // more than three open changes: the first three, and the rest one action away
        const more = open.length > OPEN_SHOWN ? open.length - OPEN_SHOWN : 0;
        list.innerHTML = (open.length ? `<h3 class="pow-h" data-count="open">Open changes on this place (${open.length})</h3>${open.slice(0, OPEN_SHOWN).map((/** @type {any} */ c) => changeHtml(c, session)).join("")}${more ? `<div class="pow-row" data-more-open="${more}"><button type="button" class="pow-btn pow-btn-quiet" data-act="more-open" aria-expanded="false" aria-controls="pow-more-open-${esc(place.placeKey.replace(/[^A-Za-z0-9_-]/g, "-"))}">Show ${count(more, "more open change", "more open changes")}</button></div><div class="pow-more-open" id="pow-more-open-${esc(place.placeKey.replace(/[^A-Za-z0-9_-]/g, "-"))}" hidden>${open.slice(OPEN_SHOWN).map((/** @type {any} */ c) => changeHtml(c, session)).join("")}</div>` : ""}` : "")
          + (waiting.length ? `<h3 class="pow-h" data-count="accepted">Accepted, waiting for release (${waiting.length})</h3>${waiting.map((/** @type {any} */ c) => changeHtml(c, session)).join("")}` : "")
          + (closed.length ? `<details class="pow-closed"><summary>Released, declined or withdrawn (${closed.length})</summary>${closed.map((/** @type {any} */ c) => changeHtml(c, session)).join("")}</details>` : "");
        list.querySelectorAll(".pow-change").forEach((el) => wireChange(/** @type {HTMLElement} */ (el)));
        list.querySelector('[data-act="more-open"]')?.addEventListener("click", (ev) => {
          const btn = /** @type {HTMLButtonElement} */ (ev.currentTarget);
          const rest = /** @type {HTMLElement | null} */ (list.querySelector(".pow-more-open"));
          if (!rest) return;
          rest.hidden = false;
          btn.setAttribute("aria-expanded", "true");
          btn.closest(".pow-row")?.remove();
          /** @type {HTMLElement | null} */ (rest.querySelector(".pow-change"))?.focus();
        });
        if (isReviewer) void import(JUDGING_MODULE).then((/** @type {any} */ m) => m.mountJudging(list, call, place.placeKey, refresh)).catch(() => {});
      } catch (err) {
        list.innerHTML = `<p class="pow-error" role="alert">${esc(err instanceof Error ? err.message : err)}</p>`;
      }
    }
    /** @param {HTMLElement} el */
    function wireChange(el) {
      const serial = Number(el.dataset.serial);
      const errorEl = /** @type {HTMLElement} */ (el.querySelector(".pow-error"));
      /** @param {string} act @param {HTMLElement} [pressed] the button pressed */
      async function act(act, pressed) {
        const note = /** @type {HTMLInputElement | null} */ (el.querySelector(".pow-note"))?.value || "";
        errorEl.hidden = true;
        if (act === "confirm-name") {
          const change = shown.find((c) => c.serial === serial);
          const btn = pressed || /** @type {HTMLElement | null} */ (el.querySelector('.pow-name-confirm li:not([data-confirmed]) [data-act="confirm-name"]'));
          if (change && btn) await confirmNameStep(el, change, btn);
          return;
        }
        try {
          if (act === "accept" || act === "decline") {
            const res = await call("mutation", "placeChanges:decide", { serial, outcome: act === "accept" ? "accepted" : "declined", note });
            say(`${act === "accept" ? "Accepted" : "Declined"}: ${count(1, "change", "changes")} (change ${res.serial}).`).dataset.decided = String(res.serial);
          }
          if (act === "override") {
            const overrides = Array.from(el.querySelectorAll('input[name^="override:"]')).map((i) => ({ check: /** @type {HTMLInputElement} */ (i).name.slice(9), reason: /** @type {HTMLInputElement} */ (i).value.trim() }));
            const missing = overrides.filter((o) => o.reason.length < 3).map((o) => o.check);
            if (missing.length) throw new Error(`Give a reason to override ${missing.join(" and ")}.`);
            const res = await call("mutation", "placeChanges:decide", { serial, outcome: "accepted", note, overrides });
            say(`Accepted with an override: ${count(1, "change", "changes")} (change ${res.serial}), now in lane ${res.lane ?? 2}.`).dataset.decided = String(res.serial);
          }
          if (act === "correct") {
            const basis = /** @type {HTMLInputElement | null} */ (el.querySelector('input[name="correct-basis"]'))?.value.trim() || "";
            if (basis.length < 3) throw new Error("Say what you saw or read that shows the released values are wrong.");
            const res = await call("mutation", "placeChanges:correct", { clientSubmissionId: newSubmissionId(), serial, basis });
            say(res.repeated ? `Already saved as change ${res.serial}: nothing new was written.` : `Saved: ${count(1, "change", "changes")} (change ${res.serial}), which restores the values before change ${serial}.`).dataset.serial = String(res.serial);
          }
          if (act === "withdraw") {
            const res = await call("mutation", "placeChanges:withdraw", { serial });
            say(`Withdrawn: ${count(1, "change", "changes")} (change ${res.serial}).`).dataset.withdrawn = String(res.serial);
          }
          if (act === "release") {
            const res = await call("mutation", "placeChanges:release", { serial, note: "" });
            const el2 = say(`Released: ${count(typeof res.released === "number" ? res.released : 1, "change", "changes")} (change ${res.serial}). Frozen as export bundle ${esc(res.bundle_id)}.`);
            el2.dataset.released = String(res.serial);
            el2.dataset.bundle = res.bundle_id;
            void loadReleased().catch(() => {});
          }
          if (act === "lane3-release" || act === "lane3-withhold") say(esc(await lane3Decide(serial, act, el))).dataset.decided = String(serial);
          if (act === "revise") {
            const change = shown.find((c) => c.serial === serial);
            if (change) openEditor(change);
            return;
          }
          await refresh();
        } catch (err) {
          errorEl.textContent = err instanceof Error ? err.message : String(err);
          errorEl.hidden = false;
        }
      }
      el.querySelectorAll("button[data-act]").forEach((b) => b.addEventListener("click", () => act(/** @type {HTMLElement} */ (b).dataset.act || "", /** @type {HTMLElement} */ (b))));
      // one key for each decision, when the change itself has focus; in the
      // note, letters are text and the hint beside it says how to leave
      el.addEventListener("keydown", (e) => {
        const target = /** @type {HTMLElement} */ (e.target);
        if (target.matches("input, textarea, select")) {
          if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); el.focus(); }
          return;
        }
        if (e.metaKey || e.ctrlKey || e.altKey) return;
        const key = e.key.toLowerCase();
        if (key === "c") { const b = /** @type {HTMLElement | null} */ (el.querySelector('.pow-name-confirm li:not([data-confirmed]) [data-act="confirm-name"]')); if (b) { e.preventDefault(); b.click(); } return; }
        if (key === "a" && nameStillPending(el)) { e.preventDefault(); return; }
        const button = key === "a" ? el.querySelector('[data-act="accept"]') : key === "d" ? el.querySelector('[data-act="decline"]') : null;
        if (button) { e.preventDefault(); /** @type {HTMLElement} */ (button).click(); }
      });
    }
    const key = draftKey(session.user_key, place.placeKey);
    const basisKey = `${BASIS_PREFIX}${session.user_key}:last`;
    /** @param {any} [revising] a change of the author's to revise */
    function openEditor(revising) {
      const uid = Math.random().toString(36).slice(2, 8);
      const restored = revising ? null : readDraft(key);
      /** @type {Record<string, string>} */
      const fromChange = {};
      /** @type {Record<string, string>} */
      const reasonsFromChange = {};
      if (revising) for (const p of revising.proposal) { fromChange[p.facet] = p.value; reasonsFromChange[p.facet] = p.reason; }
      let rememberedBasis = "";
      try { rememberedBasis = localStorage.getItem(basisKey) || ""; } catch {}
      const draft = restored || { submissionId: newSubmissionId(), values: fromChange, reasons: reasonsFromChange, basis: revising ? splitNote(revising.basis).basis : rememberedBasis, note: revising ? splitNote(revising.basis).note : "", startedAt: Date.now() };
      /** @param {number} i @param {string} value @param {string} reason */
      const periodHtml = (i, value, reason) => {
        const [s = "", e = ""] = String(value || "").split("/");
        return `<div class="pow-claim pow-period" data-facet="period:${i}"><fieldset class="pow-field"><legend><span class="pow-claim-name">Period of use${i ? ` ${i + 1}` : ""}</span> <span class="pow-now">now: ${esc(i ? "none" : place.current.period || "not recorded")}</span></legend><div class="pow-row"><label class="pow-field">From (year)<input name="period:${i}:start" type="text" inputmode="numeric" maxlength="4" placeholder="e.g. 1924" value="${esc(s)}"></label><label class="pow-field">Until (year, empty if still in use or unknown)<input name="period:${i}:end" type="text" inputmode="numeric" maxlength="4" value="${esc(e)}"></label></div></fieldset>${i ? "" : definitionHtml("period", "Period of use")}<div class="pow-why"${s || e ? "" : " hidden"}><label class="pow-field">Reason for this period<textarea name="reason:period:${i}" rows="2" maxlength="2000" aria-describedby="pow-hint-period-${i}-${uid}">${esc(reason)}</textarea></label><p class="pow-hint" id="pow-hint-period-${i}-${uid}" data-for="reason:period:${i}" hidden>This period cannot be accepted until a reason is given.</p></div></div>`;
      };
      /** @type {string[][]} */
      const periodValues = Object.keys(draft.values || {}).filter((k) => k.startsWith("period:")).length
        ? Object.entries(draft.values).filter(([k]) => k.startsWith("period:")).map(([k, v]) => [String(v), String(draft.reasons?.[k] || "")])
        : (revising ? revising.proposal.filter((/** @type {any} */ p) => p.facet === "period").map((/** @type {any} */ p) => [String(p.value), String(p.reason)]) : []);
      if (!periodValues.length) periodValues.push(["", ""]);
      const claimHtml = CLAIMS.map((c) => {
        const now = place.current[c.facet];
        const raw = draft.values?.[c.facet] ?? "";
        // a chosen denomination is kept as its code and shown by its label
        const value = c.kind === "choose" && resolveDenomination(raw) ? labelOf(c.facet, resolveDenomination(raw)) : raw;
        const control = c.kind === "select"
          ? `<select name="${c.facet}"><option value="">No change</option>${(c.options || []).map(([v, l]) => `<option value="${esc(v)}"${value === v ? " selected" : ""}>${esc(l)}</option>`).join("")}</select>`
          : c.kind === "choose"
            ? `<input name="${c.facet}" type="text" role="combobox" aria-autocomplete="list" aria-expanded="false" aria-controls="pow-list-${c.facet}-${uid}" autocomplete="off" autocapitalize="off" spellcheck="false" maxlength="120" placeholder="Type to find, then choose" value="${esc(value)}">`
            : `<input name="${c.facet}" type="text" ${c.kind === "year" ? 'inputmode="numeric" maxlength="4" placeholder="e.g. 1924"' : 'maxlength="300"'} value="${esc(value)}">`;
        const listbox = c.kind === "choose"
          ? `<ul class="pow-listbox" id="pow-list-${c.facet}-${uid}" role="listbox" aria-label="${esc(c.label)}: the project's list" hidden></ul><p class="pow-hint" id="pow-pick-${c.facet}-${uid}" data-pick="${c.facet}" hidden></p>`
          : "";
        const reason = draft.reasons?.[c.facet] ?? "";
        return `<div class="pow-claim" data-facet="${c.facet}"><label class="pow-field"><span class="pow-claim-name">${esc(c.label)}</span> <span class="pow-now">now: ${esc(labelOf(c.facet, now) || "not recorded")}</span>${control}</label>${definitionHtml(c.facet, c.label)}${listbox}<p class="pow-hint pow-same" id="pow-same-${c.facet}-${uid}" data-same="${c.facet}" role="alert" hidden></p><div class="pow-why"${value ? "" : " hidden"}><label class="pow-field">Reason for this ${esc(c.label.toLowerCase())}<textarea name="reason:${c.facet}" rows="2" maxlength="2000" aria-describedby="pow-hint-${c.facet}-${uid}">${esc(reason)}</textarea></label><p class="pow-hint" id="pow-hint-${c.facet}-${uid}" data-for="reason:${c.facet}" hidden>This value cannot be accepted until a reason is given. Say why in a few words; a link in the reason also counts as a source.</p></div></div>`;
      }).join("");
      body.innerHTML = `<form class="pow-form" novalidate aria-label="${place.nomination ? "Nominate missing PoW" : "Suggest a change"}">
        <h3 class="pow-h">${place.nomination ? "Nominate missing PoW" : revising ? `Revise change ${revising.serial}` : "Suggest a change"}</h3>
        <p class="pow-muted">Change only what you can support; leave the rest as "No change". No date is needed, and worship use may be unknown.</p>
        ${restored ? '<p class="pow-note-line">Your unsaved draft is restored. It stays on this device until you save or discard it.</p>' : ""}
        <div class="pow-claim pow-location" data-facet="location"><p class="pow-field"><span class="pow-claim-name">Location</span> <span class="pow-now">${place.location && Number.isFinite(Number(place.location.lat)) && Number.isFinite(Number(place.location.lon)) ? `now: ${coordsCopyHtml(Number(place.location.lat), Number(place.location.lon), "pow-btn pow-btn-quiet")}${place.nomination ? " (the pin)" : ""}` : "now: not recorded"}</span></p>${definitionHtml("location", "Location")}</div>
        ${claimHtml}
        <div class="pow-periods">${periodValues.map(([v, r], i) => periodHtml(i, v, r)).join("")}</div>
        <div class="pow-row"><button type="button" class="pow-btn pow-btn-quiet" data-act="add-period">Add another period of use</button></div>
        <label class="pow-field pow-note-field">Anything else? Describe the change in your own words <span class="pow-muted">(optional)</span><textarea name="note" rows="3" maxlength="1500">${esc(draft.note || "")}</textarea></label>
        <label class="pow-field">What you saw or read (a link, a document, a visit)<input name="basis" type="text" maxlength="2000" value="${esc(draft.basis)}" aria-describedby="pow-hint-basis-${uid}"></label>${definitionHtml("basis", "What you saw or read")}
        <p class="pow-hint" id="pow-hint-basis-${uid}" data-for="basis" hidden>This change cannot be accepted until a source is given: a link, a document or a visit.</p>
        ${place.nomination ? `<p class="pow-registers-before" data-registers-before aria-live="polite">${place.location ? "Finding which country this place's identifier will take…" : "No location yet: the country of its identifier is set when the pin is placed."}</p>` : ""}
        <div class="pow-row"><button type="submit" class="pow-btn">${place.nomination ? "Save nomination" : "Save change"}</button><button type="button" class="pow-btn pow-btn-quiet" data-act="discard">Discard</button></div>
        <p class="pow-error" role="alert" hidden></p>
      </form>`;
      const form = /** @type {HTMLFormElement} */ (body.querySelector("form"));
      const errorEl = /** @type {HTMLElement} */ (form.querySelector(".pow-error"));
      /** @param {string} name */
      const field = (name) => /** @type {HTMLInputElement} */ (form.querySelector(`[name="${name}"]`));
      const periods = () => Array.from(form.querySelectorAll(".pow-period")).map((el) => /** @type {HTMLElement} */ (el).dataset.facet || "");
      const periodValue = (/** @type {string} */ key) => {
        const s = field(`${key}:start`).value.trim();
        const e = field(`${key}:end`).value.trim();
        return s || e ? `${s}/${e}` : "";
      };
      const read = () => ({
        ...draft,
        values: { ...Object.fromEntries(CLAIMS.map((c) => [c.facet, field(c.facet).value.trim()])), ...Object.fromEntries(periods().map((k) => [k, periodValue(k)])) },
        reasons: { ...Object.fromEntries(CLAIMS.map((c) => [c.facet, field(`reason:${c.facet}`).value])), ...Object.fromEntries(periods().map((k) => [k, field(`reason:${k}`).value])) },
        basis: field("basis").value,
        note: field("note").value,
      });
      form.querySelector('[data-act="add-period"]')?.addEventListener("click", (ev) => {
        const n = periods().length;
        if (n >= MAX_PERIODS) { /** @type {HTMLElement} */ (ev.currentTarget).insertAdjacentHTML("afterend", `<span class="pow-muted">At most ${MAX_PERIODS} periods in one change; save this one and add more in another.</span>`); return; }
        form.querySelector(".pow-periods")?.insertAdjacentHTML("beforeend", periodHtml(n, "", ""));
        /** @type {HTMLInputElement} */ (field(`period:${n}:start`)).focus();
      });
      // c2 and c1 told beside each field before saving; saving stays open
      // (entry at openstreetmap's bar), but such a change waits
      // a value the same as the one shown is no change: said beside the field,
      // and refused before anything is saved
      const norm = (/** @type {unknown} */ s) => String(s ?? "").trim().toLowerCase();
      // a denomination is compared by its code, however it was typed or recorded
      const valueKey = (/** @type {string} */ f, /** @type {unknown} */ v) => (f === "denomination" ? resolveDenomination(v) || norm(v) : norm(v));
      const sameAsNow = (/** @type {any} */ d) => CLAIMS.map((c) => c.facet).filter((f) => d.values[f] && place.current[f] && valueKey(f, d.values[f]) === valueKey(f, place.current[f]));
      // a denomination typed but not chosen from the list: said beside the field before saving
      const unlisted = (/** @type {any} */ d) => Boolean(d.values.denomination) && !resolveDenomination(d.values.denomination);
      const markUnlisted = (/** @type {any} */ d) => {
        const el = /** @type {HTMLElement | null} */ (form.querySelector('[data-pick="denomination"]'));
        if (!el) return;
        const on = unlisted(d);
        const near = on ? matchDenominations(d.values.denomination, 3).map((c) => c.label) : [];
        el.hidden = !on;
        el.textContent = on ? `"${d.values.denomination}" is not in the project's list, so it cannot be saved. Choose one from the list${near.length ? `: ${near.join(", ")}` : " (type a few letters)"}, or "Unknown".` : "";
        const control = field("denomination");
        if (on) control.setAttribute("aria-describedby", el.id); else if (control.getAttribute("aria-describedby") === el.id) control.removeAttribute("aria-describedby");
        if (on) control.setAttribute("aria-invalid", "true");
      };
      const markSame = (/** @type {string[]} */ same) => {
        for (const c of CLAIMS) {
          const el = /** @type {HTMLElement} */ (form.querySelector(`[data-same="${c.facet}"]`));
          const on = same.includes(c.facet);
          el.hidden = !on;
          el.textContent = on ? `${c.label} is already "${labelOf(c.facet, place.current[c.facet])}", so this is no change and is not saved. Choose a different value, or leave it as "No change".` : "";
          const control = field(c.facet);
          if (on) control.setAttribute("aria-describedby", el.id); else control.removeAttribute("aria-describedby");
          control.setAttribute("aria-invalid", on ? "true" : "false");
        }
      };
      const hints = () => {
        const d = read();
        markSame(sameAsNow(d));
        markUnlisted(d);
        let linked = false;
        for (const facet of [...CLAIMS.map((c) => c.facet), ...periods()]) {
          const changed = Boolean(d.values[facet]);
          /** @type {HTMLElement} */ (form.querySelector(`.pow-claim[data-facet="${facet}"] .pow-why`)).hidden = !changed;
          /** @type {HTMLElement} */ (form.querySelector(`[data-for="reason:${facet}"]`)).hidden = !changed || d.reasons[facet].trim().length >= 3;
          if (changed && URL_IN_TEXT.test(d.reasons[facet])) linked = true;
          URL_IN_TEXT.lastIndex = 0;
        }
        /** @type {HTMLElement} */ (form.querySelector('[data-for="basis"]')).hidden = linked || d.basis.trim().length >= 3;
      };
      hints();
      form.addEventListener("input", hints);
      form.addEventListener("change", hints);
      let timer = 0;
      const flush = () => { clearTimeout(timer); timer = 0; if (!revising && BOUND) writeDraft(key, read()); };
      const queue = () => { clearTimeout(timer); timer = window.setTimeout(flush, 150); };
      form.addEventListener("input", queue);
      form.addEventListener("change", queue);
      // the denomination: type-ahead over the project's list, by keys, pointer or touch
      const denInput = /** @type {HTMLInputElement | null} */ (form.querySelector('input[name="denomination"][role="combobox"]'));
      const denList = denInput ? /** @type {HTMLElement | null} */ (form.querySelector(`#${denInput.getAttribute("aria-controls")}`)) : null;
      if (denInput && denList) {
        /** @type {import("./labels.js").DenominationChoice[]} */
        let shown = [];
        let active = -1;
        const paint = () => {
          denList.innerHTML = shown.map((c, i) => `<li role="option" id="${denList.id}-${i}" class="pow-option${i === active ? " pow-option-active" : ""}" aria-selected="${i === active}" data-code="${esc(c.code)}">${esc(c.label)}</li>`).join("");
          if (active >= 0) {
            denInput.setAttribute("aria-activedescendant", `${denList.id}-${active}`);
            denList.querySelector(`#${denList.id}-${active}`)?.scrollIntoView({ block: "nearest" });
          } else denInput.removeAttribute("aria-activedescendant");
        };
        const openList = () => {
          shown = matchDenominations(denInput.value, 8);
          active = shown.length && resolveDenomination(denInput.value) === shown[0].code ? 0 : -1;
          paint();
          denList.hidden = !shown.length;
          denInput.setAttribute("aria-expanded", String(!denList.hidden));
        };
        const closeList = () => {
          denList.hidden = true;
          active = -1;
          denInput.setAttribute("aria-expanded", "false");
          denInput.removeAttribute("aria-activedescendant");
        };
        const choose = (/** @type {number} */ i) => {
          const c = shown[i];
          if (!c) return;
          denInput.value = c.label;
          closeList();
          hints();
          queue();
        };
        denInput.addEventListener("input", openList);
        denInput.addEventListener("focus", openList);
        // closed once the field has really lost focus (a browser may blur and refocus it)
        denInput.addEventListener("blur", () => window.setTimeout(() => { if (document.activeElement !== denInput) closeList(); }, 120));
        denInput.addEventListener("keydown", (ev) => {
          const open = !denList.hidden;
          if (ev.key === "ArrowDown" || ev.key === "ArrowUp") {
            ev.preventDefault();
            if (!open) { openList(); return; }
            const n = shown.length;
            if (!n) return;
            active = ev.key === "ArrowDown" ? (active + 1) % n : (active <= 0 ? n - 1 : active - 1);
            paint();
          } else if (ev.key === "Enter" && open) {
            // enter picks the highlighted choice (or the only one) and does not save
            const i = active >= 0 ? active : shown.length === 1 ? 0 : -1;
            if (i >= 0) { ev.preventDefault(); choose(i); }
          } else if (ev.key === "Escape" && open) {
            ev.preventDefault();
            ev.stopPropagation();
            closeList();
          } else if (ev.key === "Tab" && open && active >= 0) {
            choose(active);
          }
        });
        // a mouse press on a choice keeps the field's focus; a touch lets the
        // field go (its list closes only after the tap's click has chosen)
        denList.addEventListener("mousedown", (ev) => ev.preventDefault());
        denList.addEventListener("click", (ev) => {
          const li = /** @type {HTMLElement | null} */ (/** @type {HTMLElement} */ (ev.target).closest("[role=option]"));
          if (!li) return;
          choose(Number(li.id.slice(li.id.lastIndexOf("-") + 1)));
        });
      }
      // a nomination says, before Save, which country its identifier will take
      const regEl = /** @type {HTMLElement | null} */ (form.querySelector("[data-registers-before]"));
      if (regEl && place.location) {
        const at = { lat: place.location.lat, lon: place.location.lon };
        call("query", "placeChanges:registration", { location: at }).then((/** @type {any} */ r) => {
          if (!regEl.isConnected) return;
          regEl.dataset.registersBefore = r.country;
          regEl.textContent = `Its identifier will take the country: ${countryLine(r.country, r.words)}.`;
        }).catch(() => { if (regEl.isConnected) regEl.textContent = "The country of its identifier is read from its point when it is released."; });
      }
      // the last keystroke survives leaving or reloading at once
      const onHide = () => { if (timer) flush(); };
      window.addEventListener("pagehide", onHide);
      document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") onHide(); });
      form.querySelector('[data-act="discard"]')?.addEventListener("click", () => {
        clearTimeout(timer); timer = 0;
        try { localStorage.removeItem(key); } catch {}
        if (isReviewer || revising || place.nomination) body.innerHTML = ""; else openEditor();
      });
      form.addEventListener("submit", async (event) => {
        event.preventDefault();
        flush();
        const d = read();
        errorEl.hidden = true;
        const proposal = [...CLAIMS.map((c) => c.facet), ...periods()].filter((k) => d.values[k]).map((k) => {
          const facet = k.startsWith("period:") ? "period" : k;
          const reason = d.reasons[k].trim();
          const links = reason.match(URL_IN_TEXT) || [];
          const was = place.current[facet];
          return { facet, value: d.values[k], reason, ...(links.length ? { evidence: links.slice(0, 5) } : {}), ...(was && facet !== "period" ? { was } : {}) };
        });
        if (!proposal.length) { errorEl.textContent = (d.note || "").trim() ? "Your note is kept, but a note alone cannot be saved yet: choose or type a new value for at least one line, and the note is saved with it." : "Nothing to save yet: choose or type a new value for at least one line."; errorEl.hidden = false; return; }
        if (joinNote(d.basis, d.note || "").length > 2000) { errorEl.textContent = "Nothing was saved: the note and what you saw or read are longer than 2000 characters together. Shorten one of them."; errorEl.hidden = false; field("note").focus(); return; }
        if (unlisted(d)) {
          markUnlisted(d);
          errorEl.textContent = `Nothing was saved: choose the denomination from the project's list.`;
          errorEl.hidden = false;
          field("denomination").focus();
          return;
        }
        for (const p of proposal) if (p.facet === "denomination") p.value = resolveDenomination(p.value) || p.value;
        const same = sameAsNow(d);
        if (same.length) {
          markSame(same);
          errorEl.textContent = `Nothing was saved: ${same.map((f) => CLAIM_LABEL[f] || f).join(" and ")} ${same.length === 1 ? "is" : "are"} the same as now. Change ${same.length === 1 ? "it" : "them"} or leave ${same.length === 1 ? "it" : "them"} as "No change".`;
          errorEl.hidden = false;
          field(same[0]).focus();
          return;
        }
        const button = /** @type {HTMLButtonElement} */ (form.querySelector('button[type="submit"]'));
        button.setAttribute("aria-busy", "true");
        button.disabled = true;
        const saving = say(`Saving ${count(1, "change", "changes")}…`);
        delete saving.dataset.serial;
        try {
          await versionReady;
          const res = await call("mutation", "placeChanges:propose", {
            clientSubmissionId: d.submissionId,
            placeKey: place.placeKey,
            placeLabel: (place.nomination ? d.values.name : place.label) || undefined,
            ...(place.nomination && place.location ? { nearbyKnown: nearbyKnown(place.location) } : {}),
            ...(place.location ? { location: place.location } : {}),
            baseVersion: revising ? revising.base_version : version,
            basis: joinNote(d.basis, d.note || ""),
            proposal,
            // a revision names the change it replaces, which the backend withdraws in the same step
            ...(revising ? { revises: revising.serial } : {}),
          });
          const replaced = res.withdrawn ? `, replacing change ${res.withdrawn}, which is withdrawn` : "";
          // a new place has its own key from proposal on: the card reads it
          // (a revised nomination is a new place again, under its new key)
          if ((place.placeKey === "new" || revising) && res.place_key) place.placeKey = res.place_key;
          try { localStorage.removeItem(key); if (d.basis.trim()) localStorage.setItem(basisKey, d.basis.trim()); } catch {}
          const n = proposal.length;
          // the count is what was written: a repeat writes nothing new
          const el = say(res.repeated ? `Already saved as change ${res.serial}: nothing new was written.` : `Saved: ${count(1, "change", "changes")} (change ${res.serial}) with ${count(n, "value", "values")}${replaced}.`);
          el.dataset.serial = String(res.serial);
          if (isReviewer || revising || place.nomination) body.innerHTML = ""; else openEditor();
          await refresh();
          if (place.nomination) { try { await loadCandidates(); } catch {} }
        } catch (err) {
          saving.remove();
          errorEl.textContent = err instanceof Error ? err.message : String(err);
          errorEl.hidden = false;
          button.disabled = false;
          button.removeAttribute("aria-busy");
        }
      });
    }
    async function showHistory() {
      body.innerHTML = '<p class="pow-muted">Loading history…</p>';
      try {
        const got = await call("query", "placeChanges:history", { placeKey: place.placeKey });
        const all = Array.isArray(got) ? got : got.entries || [];
        const portal = all.filter((/** @type {any} */ r) => r.origin === "portal");
        const rows = all.filter((/** @type {any} */ r) => r.origin !== "portal" && r.release);
        body.innerHTML = portal.length ? `<h3 class="pow-h">Work in the portals</h3><ol class="pow-history">${portal.map((/** @type {any} */ r) => `<li>${esc(r.summary || r.task_id)} · ${esc(labelOf("state", r.state))} · ${new Date(r.at).toISOString().slice(0, 10)}</li>`).join("")}</ol>` : "";
        body.innerHTML += rows.length
          ? `<h3 class="pow-h">History</h3><ol class="pow-history">${rows.map((/** @type {any} */ r) => {
            const accepted = r.events.find((/** @type {any} */ e) => e.kind === "accepted");
            const fails = r.checklist.filter((/** @type {any} */ c) => c.result !== "pass").length;
            return `<li data-serial="${r.serial}">Change ${r.serial}: ${r.proposal.map((/** @type {any} */ p) => `${esc(CLAIM_LABEL[p.facet] || p.facet)}: ${esc(labelOf(p.facet, p.value))}`).join(", ")} · by ${esc(r.author)} · ${new Date(r.created_at).toISOString().slice(0, 10)} · checks ${fails ? `${fails} not passed` : "all passed"} · accepted by ${esc(accepted ? accepted.by : "?")} · released ${new Date(r.release.at).toISOString().slice(0, 10)}</li>`;
          }).join("")}</ol>`
          : '<p class="pow-muted">No released changes on this place yet.</p>';
      } catch (err) {
        body.innerHTML = `<p class="pow-error" role="alert">${esc(err instanceof Error ? err.message : err)}</p>`;
      }
    }
    slot.querySelector('[data-act="suggest"]')?.addEventListener("click", () => openEditor());
    slot.querySelectorAll('[data-act="history"]').forEach((b) => b.addEventListener("click", showHistory));
    if (!isReviewer || place.nomination || readDraft(key)) openEditor();
    await refresh();
  }


  // ---- a contribution card's header: a grip that shows it moves, and Focus ----
  // on a laptop a signed-in card (a place, a candidate, a released place, a
  // nomination) moves by its header (region-map.js drags it) and has batch
  // review's Focus switch: the card fills the screen with a small map of the
  // place (focus.js), and the switch's state is the one batch review keeps on
  // this device. on a phone the card is a sheet: no grip, no switch
  /** @param {HTMLElement} head @param {string} what */
  function addGrip(head, what) {
    if (head.querySelector(".pow-grip")) return;
    const grip = document.createElement("span");
    grip.className = "pow-grip";
    grip.setAttribute("aria-hidden", "true");
    grip.title = `Drag to move the ${what}`;
    head.prepend(grip);
  }
  /** @param {HTMLElement} head */
  function addFocusButton(head) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "br-focus-btn pow-focus-btn";
    btn.textContent = "Focus";
    btn.title = "The card fills the screen";
    btn.setAttribute("aria-pressed", "false");
    head.append(btn);
    return btn;
  }
  /** @param {any} popup @param {{ lat: number, lon: number } | null} loc */
  function decorateCard(popup, loc) {
    const el = /** @type {HTMLElement | null} */ (popup.getElement && popup.getElement());
    const head = /** @type {HTMLElement | null} */ (el && el.querySelector(".popup-header"));
    if (!el || !head || head.querySelector(".pow-focus-btn")) return;
    loadBatchReviewCss();
    addGrip(head, "card");
    const btn = addFocusButton(head);
    // the small map at the card's top, as batch review's (its look and its
    // "Big map", which turns Focus off)
    const inset = document.createElement("div");
    inset.className = "br-inset pow-inset";
    inset.hidden = true;
    inset.innerHTML = '<div class="br-inset-map" aria-hidden="true"></div><button type="button" class="br-inset-go" aria-label="Show this place on the big map"><span class="br-inset-label">Big map</span></button><p class="br-inset-credit"></p>';
    const scroll = el.querySelector(".card-scroll") || el.querySelector(".maplibregl-popup-content");
    scroll?.prepend(inset);
    const mapEl = /** @type {HTMLElement} */ (inset.querySelector(".br-inset-map"));
    const creditEl = /** @type {HTMLElement} */ (inset.querySelector(".br-inset-credit"));
    /** @type {{ map: any, marker: any } | null} */
    let small = null;
    const at = loc && Number.isFinite(loc.lat) && Number.isFinite(loc.lon) ? /** @type {[number, number]} */ ([loc.lon, loc.lat]) : null;
    const asText = () => {
      if (!at) return;
      creditEl.textContent = "";
      mapEl.innerHTML = `<p class="br-inset-text">${esc(at[1].toFixed(5))}, ${esc(at[0].toFixed(5))}</p>`;
    };
    const phone = () => window.matchMedia(PHONE_CARD).matches;
    /** @param {boolean} on */
    const apply = (on) => {
      const focus = on && !phone();
      el.classList.toggle("pow-focus", focus);
      document.body.classList.toggle("pow-card-focus", focus);
      btn.setAttribute("aria-pressed", String(on));
      inset.hidden = !(focus && at);
      if (inset.hidden || !at) return;
      if (!small) {
        const style = insetStyle(map);
        try {
          small = makeInsetMap({ gl: host.maplibregl, container: mapEl, style, at, zoom: 17, markerClass: "br-inset-marker", onFail: () => { try { small?.map?.remove(); } catch {} small = null; asText(); } });
          creditEl.textContent = style ? creditOf(style) : "";
        } catch { asText(); }
      }
      if (small && small.map) requestAnimationFrame(() => { try { small?.map?.resize(); } catch {} });
    };
    apply(readFocus() === true);
    btn.addEventListener("click", () => {
      const on = btn.getAttribute("aria-pressed") !== "true";
      writeFocus(on);
      apply(on);
    });
    inset.querySelector(".br-inset-go")?.addEventListener("click", () => { writeFocus(false); apply(false); btn.focus(); });
    popup.on("close", () => {
      if (el.classList.contains("pow-focus")) document.body.classList.remove("pow-card-focus");
      try { small?.map?.remove(); } catch {}
      small = null;
    });
  }
  // the contributions page: the same grip and switch in its header; it moves
  // by its header on a laptop while Focus is off, and stays on the screen
  /** @param {HTMLElement} pane */
  function decoratePage(pane) {
    const head = /** @type {HTMLElement | null} */ (pane.querySelector(".pow-queue-head"));
    if (!head || head.querySelector(".pow-focus-btn")) return;
    loadBatchReviewCss();
    addGrip(head, "page");
    const btn = addFocusButton(head);
    const close = head.querySelector('[data-act="close-page"]');
    if (close) head.append(close);
    const phone = () => window.matchMedia(PHONE_CARD).matches;
    /** @param {boolean} on */
    const apply = (on) => {
      pane.classList.toggle("pow-focus", on && !phone());
      btn.setAttribute("aria-pressed", String(on));
      if (on) pane.style.transform = "";
    };
    apply(readFocus() === true);
    btn.addEventListener("click", () => { const on = btn.getAttribute("aria-pressed") !== "true"; writeFocus(on); apply(on); });
    /** @type {any} */
    let start = null;
    head.addEventListener("pointerdown", (e) => {
      const t = /** @type {Element} */ (e.target);
      if (e.button !== 0 || phone() || pane.classList.contains("pow-focus") || t.closest("button, a, input, select, textarea")) return;
      const m = /translate\(([-\d.]+)px,\s*([-\d.]+)px\)/.exec(pane.style.transform || "");
      const r = pane.getBoundingClientRect();
      const x0 = m ? Number(m[1]) : 0;
      const y0 = m ? Number(m[2]) : 0;
      start = { x: e.clientX, y: e.clientY, x0, y0, minX: x0 + 8 - r.left, maxX: x0 + Math.max(8 - r.left, innerWidth - 8 - r.right), minY: y0 + 8 - r.top, maxY: y0 + Math.max(8 - r.top, innerHeight - 8 - Math.min(r.height, 120) - r.top), id: e.pointerId };
      try { head.setPointerCapture(e.pointerId); } catch {}
      e.preventDefault();
    });
    head.addEventListener("pointermove", (e) => {
      if (!start || e.pointerId !== start.id) return;
      const x = Math.min(Math.max(start.x0 + e.clientX - start.x, start.minX), start.maxX);
      const y = Math.min(Math.max(start.y0 + e.clientY - start.y, start.minY), start.maxY);
      pane.style.transform = `translate(${x}px, ${y}px)`;
    });
    const end = () => { start = null; };
    head.addEventListener("pointerup", end);
    head.addEventListener("pointercancel", end);
  }

  /** @param {any} popup @param {any[] | null} reviseArgs */
  function onCard(popup, reviseArgs) {
    const el = popup.getElement && popup.getElement();
    if (!el || !reviseArgs || !BOUND) return;
    const [name, lat, lng, props] = reviseArgs;
    if (!props || !props.id) return;
    decorateCard(popup, { lat: Number(lat), lon: Number(lng) });
    // the card may fill or refill its content after it opens: the panel goes
    // in whenever the correction route is there and the panel is not
    const apply = () => { if (BOUND && !el.querySelector(".pow-panel") && el.querySelector(".revise-group")) fill(el, name, lat, lng, props); };
    apply();
    const watch = new MutationObserver(apply);
    watch.observe(el, { childList: true, subtree: true });
    popup.on("close", () => watch.disconnect());
  }

  /** @param {Element} el @param {string} name @param {unknown} lat @param {unknown} lng @param {any} props */
  function fill(el, name, lat, lng, props) {
    // the panel goes in at the end of the card, so the card's facts, its
    // correction route and More stay as they are, and in reach, above it
    const slot = document.createElement("div");
    const scroll = el.querySelector(".card-scroll") || el.querySelector(".maplibregl-popup-content");
    scroll?.appendChild(slot);
    // while signed in, "Correct this record" jumps straight into this card's
    // inline editor rather than leaving the map for the legacy RA portal
    const reviseLink = el.querySelector(".popup-revise");
    if (reviseLink instanceof HTMLAnchorElement && !reviseLink.dataset.powBound) {
      reviseLink.dataset.powBound = "1";
      reviseLink.addEventListener("click", (event) => {
        event.preventDefault();
        slot.scrollIntoView({ behavior: "smooth", block: "nearest" });
        const target = /** @type {HTMLElement | null} */ (slot.querySelector("button, select, input, textarea"));
        if (target) target.focus();
      });
    }
    const joinLink = el.querySelector(".revise-join");
    if (joinLink instanceof HTMLElement) joinLink.hidden = true;
    // the card's provenance slot (its status line) takes the provenance
    // badges and the review-state mark once the place's changes are read
    const statusEl = /** @type {HTMLElement | null} */ (el.querySelector(".place-status"));
    if (statusEl) statusEl.innerHTML = provenanceHtml([OSM_SOURCE], "not yet reviewed");
    // on a phone the signed-in states replace sections of the card rather
    // than lengthening it: the public facts fold under one line, so the
    // panel's decisions and the editor open within the first screen; the
    // correction route and More stay where they are
    if (scroll && statusEl && window.matchMedia("(max-width: 640px)").matches && !scroll.querySelector(".pow-fold")) {
      const fold = document.createElement("details");
      fold.className = "pow-fold";
      const facts = Array.from(scroll.children).filter((ch) => ch !== statusEl && ch !== slot && (ch.compareDocumentPosition(statusEl) & Node.DOCUMENT_POSITION_FOLLOWING || ch.matches(".card-first-row")));
      if (facts.length) {
        fold.innerHTML = '<summary>Place details <span class="pow-muted">tradition, dates, Street View</span></summary>';
        scroll.insertBefore(statusEl, scroll.firstChild);
        statusEl.after(fold);
        for (const ch of facts) fold.appendChild(ch);
      }
    }
    const current = { name: name || "", tradition: String(props.religion ?? ""), denomination: String(props.denomination ?? ""), worship_use: String(props.worship_use ?? "") };
    renderPlacePanel(slot, { placeKey: `osm:${props.id}`, label: name || "", location: { lat: Number(lat), lon: Number(lng) }, current, statusEl });
  }

  // returned from sign-in: reopen the place the person was on
  try {
    const raw = sessionStorage.getItem(RETURN_KEY);
    if (raw) {
      sessionStorage.removeItem(RETURN_KEY);
      const back = JSON.parse(raw);
      map.jumpTo({ center: [back.lng, back.lat], zoom: Math.max(back.zoom || 16, 16) });
      map.once("idle", () => {
        // a card the page restored from its address is that same place, and
        // may already hold the person's typing: leave it open
        if (document.querySelector(".place-card-popup")) return;
        const pt = map.project([back.lng, back.lat]);
        const box = [[pt.x - 20, pt.y - 20], [pt.x + 20, pt.y + 20]];
        const hit = map.getLayer(host.placesLayer) ? map.queryRenderedFeatures(box, { layers: [host.placesLayer] }).find((/** @type {any} */ f) => f.properties && f.properties.id === back.id) : null;
        if (hit) host.openPlace(hit, { lng: back.lng, lat: back.lat });
      });
    }
  } catch {}

  return { onCard, session, reloadCandidates: loadCandidates };
}
