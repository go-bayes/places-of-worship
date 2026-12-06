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

const SESSION_KEY = "powConvexAuth:v1";
const DRAFT_PREFIX = "powPanelDraft:v2:";
const OLD_DRAFT_PREFIX = "powPanelDraft:v1:";
const BASIS_PREFIX = "powPanelBasis:v1:";
const NOTE_KEY = "pow:session-note";
const RETURN_KEY = "pow:return-place";
const TRADITIONS = ["christian", "muslim", "hindu", "buddhist", "jewish", "sikh", "shinto", "taoist", "other", "unknown"];
const WORSHIP_USE = [["in_use", "in use"], ["not_in_use", "not in use"], ["unknown", "unknown"]];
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
/** @typedef {{ facet: string, label: string, kind: "text" | "select" | "year", options?: string[][] }} Claim */
/** @type {Claim[]} */
const CLAIMS = [
  { facet: "name", label: "Name", kind: "text" },
  { facet: "tradition", label: "Tradition", kind: "select", options: TRADITIONS.map((t) => [t, t]) },
  { facet: "denomination", label: "Denomination", kind: "text" },
  { facet: "worship_use", label: "Worship use", kind: "select", options: WORSHIP_USE },
  { facet: "start_year", label: "In use from (year)", kind: "year" },
  { facet: "end_year", label: "In use until (year)", kind: "year" },
];
const CLAIM_LABEL = /** @type {Record<string, string>} */ (Object.fromEntries(CLAIMS.map((c) => [c.facet, c.label])));
const URL_IN_TEXT = /https?:\/\/[^\s<>"']+/g;

/** @typedef {{ backend: string, map: any, maplibregl: any, trackPlacePopup: Function, openPlace: Function, placesLayer: string, renderContributeRoutes: Function }} Host */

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

// the backend the map's development switch let through (region-map.js,
// powPanelOn); start() sets it, and nothing is called before
let BACKEND = "";
// the account the panel was opened for, and the token it was opened with
/** @type {{ token: string, userKey: string } | null} */
let BOUND = null;
/** @type {(reason: "signed-out" | "other-account", roles?: string[]) => void} */
let leave = () => {};
/** @type {(message: string) => void} */
let sessionProblem = () => {};

/** @param {string} token @param {"query"|"mutation"} kind @param {string} path @param {object} args */
async function send(token, kind, path, args) {
  if (!BACKEND) throw new Error("no backend configured");
  const res = await fetch(`${BACKEND}/api/${kind}`, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
    body: JSON.stringify({ path, args, format: "json" }),
  });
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
// a refreshed token of the same account is adopted; anything else leaves
async function sameAccount() {
  if (!BOUND) return false;
  const now = savedToken();
  if (now === BOUND.token) return true;
  if (!now) { leave("signed-out"); return false; }
  /** @type {{ user_key: string, roles: string[] } | null} */
  let s = null;
  try { s = await send(now, "query", "placeChanges:session", {}); } catch {}
  if (s && s.user_key === BOUND.userKey) { BOUND.token = now; return true; }
  leave("other-account", s ? s.roles : []);
  return false;
}

/** @param {"query"|"mutation"} kind @param {string} path @param {object} args */
async function call(kind, path, args) {
  if (!(await sameAccount()) || !BOUND) throw new Error("The account on this browser changed in another tab. Nothing was sent.");
  return send(BOUND.token, kind, path, args);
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
function placeLinks(loc) {
  const lat = loc.lat.toFixed(6);
  const lon = loc.lon.toFixed(6);
  return `<div class="pow-row pow-links"><a class="pow-btn pow-btn-quiet" data-link="directions" href="https://www.google.com/maps/dir/?api=1&amp;destination=${lat},${lon}&amp;travelmode=walking" target="_blank" rel="noopener">Directions <span class="pow-muted">Google Maps ↗</span></a><a class="pow-btn pow-btn-quiet" data-link="streetview" href="https://www.google.com/maps/@?api=1&amp;map_action=pano&amp;viewpoint=${lat},${lon}" target="_blank" rel="noopener">Street View <span class="pow-muted">Google Maps ↗</span></a><a class="pow-btn pow-btn-quiet" data-link="osm" href="https://www.openstreetmap.org/?mlat=${lat}&amp;mlon=${lon}#map=19/${lat}/${lon}" target="_blank" rel="noopener">Map <span class="pow-muted">OpenStreetMap ↗</span></a></div>`;
}

// ---- one change ------------------------------------------------------------
/** @param {any} change */
function failedChecks(change) {
  return change.checklist.filter((/** @type {any} */ c) => c.result === "fail");
}
/** @param {any} change @param {any} session */
function changeHtml(change, session) {
  const rows = change.proposal.map((/** @type {any} */ p) => `<li><strong>${esc(CLAIM_LABEL[p.facet] || p.facet)}</strong>: ${esc(p.value)} <span class="pow-muted">because ${esc(p.reason)}</span></li>`).join("");
  const checks = change.checklist.map((/** @type {any} */ c) => `<li class="pow-check pow-check-${esc(c.result)}" data-check="${esc(c.check)}" title="${esc(c.note || "")}">${esc(c.check)} ${esc(CHECK_NAMES[c.check] || "")}: ${esc(c.result.replace("_", " "))}</li>`).join("");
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
  } else if (change.state === "open" && reviewer) {
    const noteId = `pow-keys-${change.serial}`;
    if (failed.length) {
      parts.push(`<p class="pow-why-not" data-why="accept">Accept is not offered: ${esc(failedNames.join(", "))} failed. The author can revise it (${esc(remedy || "correct the failed check")}), or you can decline it with a note.</p>`);
    }
    parts.push(`<label class="pow-field">Note (needed to decline)<input class="pow-note" type="text" maxlength="2000" aria-describedby="${noteId}"></label><p class="pow-keys pow-muted" id="${noteId}">Keys: ${failed.length ? "" : "A accepts, "}D declines, when the change is selected. In the note, letters are typed into the note; press Esc to leave it.</p>`);
    parts.push(`<div class="pow-row">${failed.length ? "" : '<button type="button" class="pow-btn" data-act="accept">Accept</button>'}<button type="button" class="pow-btn pow-btn-quiet" data-act="decline">Decline</button></div>`);
  } else if (change.state === "accepted" && session.roles.includes("pi")) {
    if (change.lane === 3) parts.push('<p class="pow-why-not" data-why="release">Release is not offered: lane 3 is withheld until its review screen is built.</p>');
    else parts.push('<div class="pow-row"><button type="button" class="pow-btn" data-act="release">Release</button></div>');
  }
  return `<article class="pow-change" tabindex="0" data-serial="${change.serial}" data-state="${esc(change.state)}" aria-label="Change ${change.serial}, ${esc(change.state)}">
    <h3>Change ${change.serial} <span class="pow-state">${esc(change.state)}</span> <span class="pow-muted pow-lane">${esc(laneText)}${change.mine ? " · yours" : ""}</span></h3>
    <ul class="pow-proposal">${rows}</ul>
    <ul class="pow-checks" aria-label="Checks">${checks}</ul>
    ${parts.join("")}
    <p class="pow-error" role="alert" hidden></p>
  </article>`;
}

/** @param {Host} host */
export async function start(host) {
  BACKEND = host.backend;
  const token = savedToken();
  const map = host.map;
  const signInHref = () => `${new URL("../sign-in.html", import.meta.url).href}?return=${encodeURIComponent(location.href)}`;
  const css = document.createElement("link");
  css.rel = "stylesheet";
  css.href = new URL("./panel.css", import.meta.url).href;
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
    el.querySelector('[data-act="dismiss-note"]')?.addEventListener("click", () => el?.remove());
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
  BOUND = { token, userKey: session.user_key };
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
    document.querySelectorAll(".pow-panel, #pow-account").forEach((el) => el.remove());
    for (const p of ownPopups) { try { p.remove(); } catch {} }
    document.body.classList.remove("pow-signed-in");
    delete document.body.dataset.powRoles;
    const text = reason === "signed-out"
      ? "You signed out in another tab. This tab closed its editors; nothing typed here was sent."
      : `Another account${roles.length ? ` (${roles.join(", ")})` : ""} signed in on this browser in another tab. This tab closed the earlier account's editors and now shows the new account; nothing typed here was sent.`;
    showNote(esc(text));
    try { sessionStorage.setItem(NOTE_KEY, text); } catch {}
    setTimeout(() => location.reload(), 600);
  };
  window.addEventListener("storage", (event) => {
    if (event.key === SESSION_KEY || event.key === null) void sameAccount();
  });

  // drafts of any other account on this browser are never shown, and are cleared
  purgeOtherAccounts(session.user_key);
  document.body.classList.add("pow-signed-in");
  document.body.dataset.powRoles = session.roles.join(" ");

  // contribute panel: who is signed in, sign out, nominate, and the cases with no location
  const signOut = () => {
    purgeAllDrafts();
    try { localStorage.removeItem(SESSION_KEY); } catch {}
    location.reload();
  };
  function decorateContribute() {
    const minor = document.getElementById("contribute-minor");
    if (!minor || minor.querySelector("#pow-account") || !BOUND) return;
    const box = document.createElement("div");
    box.id = "pow-account";
    box.className = "pow-account";
    box.innerHTML = `<p>Signed in as <strong>${esc(session.user_key)}</strong> (${esc(session.roles.join(", "))})</p><div class="pow-row"><button type="button" class="pow-btn" id="pow-nominate">Nominate missing PoW</button><button type="button" class="pow-btn pow-btn-quiet" id="pow-sign-out">Sign out</button></div><div id="pow-no-location"></div>`;
    minor.prepend(box);
    box.querySelector("#pow-sign-out")?.addEventListener("click", signOut);
    box.querySelector("#pow-nominate")?.addEventListener("click", () => { closeContributeSheet(); startNomination(); });
    renderNoLocation();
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
    const html = `<div class="popup-header" data-drag-handle="true"><h2 class="popup-title" dir="auto">${esc(c.label)}</h2></div><div class="card-scroll"><p class="place-status pow-candidate-line"><span class="pow-mark pow-mark-candidate">Candidate</span> not on the public map${c.tradition ? ` · ${esc(c.tradition)}` : ""}${c.location ? "" : " · no location yet"}</p>${where}<div class="pow-slot"></div></div>`;
    const popup = new host.maplibregl.Popup({ closeButton: true, maxWidth: "360px", className: "place-popup pow-candidate-popup" }).setLngLat(lngLat).setHTML(html).addTo(map);
    ownPopups.push(popup);
    host.trackPlacePopup(popup, {});
    const slot = popup.getElement().querySelector(".pow-slot");
    renderPlacePanel(slot, { placeKey: c.place_key, label: c.label, location: c.location, current: { name: c.label, tradition: c.tradition || "" } });
  }
  try { await loadCandidates(); } catch (err) { console.warn("signed-in panel: candidates did not load", err); }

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
    bar.innerHTML = '<p>Drag the pin onto the place, or click the map. With keys: the arrow keys move the pin, Enter places it, Esc stops.</p><div class="pow-row"><button type="button" class="pow-btn" data-act="pin-here">Place pin here</button><button type="button" class="pow-btn pow-btn-quiet" data-act="pin-cancel">Stop</button></div>';
    (document.querySelector(".map-chrome") || document.body).appendChild(bar);
    const here = /** @type {HTMLButtonElement} */ (bar.querySelector('[data-act="pin-here"]'));
    here.focus();
    /** @param {any} e */
    const onMapClick = (e) => marker.setLngLat(e.lngLat);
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
      const slot = popup.getElement().querySelector(".pow-slot");
      renderPlacePanel(slot, { placeKey: "new", label: "", location: loc, current: {}, nomination: true });
    });
  }

  // ---- the place panel inside a card ----------------------------------------
  /** @param {Element} slot @param {{ placeKey: string, label: string, location: { lat: number, lon: number } | null, current: Record<string, string>, nomination?: boolean }} place */
  async function renderPlacePanel(slot, place) {
    slot.classList.add("pow-panel");
    // an ra's card leads with the editor; a reviewer's and the lead's lead
    // with the open changes, the editor one press away
    slot.innerHTML = `${isReviewer && !place.nomination ? '<div class="pow-row"><button type="button" class="pow-btn pow-btn-quiet" data-act="suggest">Suggest a change</button><button type="button" class="pow-btn pow-btn-quiet" data-act="history">History</button></div>' : ""}<div class="pow-changes" aria-live="polite"></div><div class="pow-body"></div>${!isReviewer && !place.nomination ? '<div class="pow-row"><button type="button" class="pow-btn pow-btn-quiet" data-act="history">History</button></div>' : ""}`;
    const body = /** @type {HTMLElement} */ (slot.querySelector(".pow-body"));
    const list = /** @type {HTMLElement} */ (slot.querySelector(".pow-changes"));
    let version = "v0";
    /** @type {any[]} */
    let shown = [];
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
        shown = res.changes;
        const live = res.changes.filter((/** @type {any} */ c) => c.state === "open" || c.state === "accepted");
        const closed = res.changes.filter((/** @type {any} */ c) => c.state !== "open" && c.state !== "accepted");
        list.innerHTML = (live.length ? `<h3 class="pow-h">Open changes on this place (${live.length})</h3>${live.map((/** @type {any} */ c) => changeHtml(c, session)).join("")}` : "")
          + (closed.length ? `<details class="pow-closed"><summary>Released, declined or withdrawn (${closed.length})</summary>${closed.map((/** @type {any} */ c) => changeHtml(c, session)).join("")}</details>` : "");
        list.querySelectorAll(".pow-change").forEach((el) => wireChange(/** @type {HTMLElement} */ (el)));
      } catch (err) {
        list.innerHTML = `<p class="pow-error" role="alert">${esc(err instanceof Error ? err.message : err)}</p>`;
      }
    }
    /** @param {HTMLElement} el */
    function wireChange(el) {
      const serial = Number(el.dataset.serial);
      const errorEl = /** @type {HTMLElement} */ (el.querySelector(".pow-error"));
      /** @param {string} act */
      async function act(act) {
        const note = /** @type {HTMLInputElement | null} */ (el.querySelector(".pow-note"))?.value || "";
        errorEl.hidden = true;
        try {
          if (act === "accept" || act === "decline") {
            const res = await call("mutation", "placeChanges:decide", { serial, outcome: act === "accept" ? "accepted" : "declined", note });
            say(`${act === "accept" ? "Accepted" : "Declined"}: ${count(1, "change", "changes")} (change ${res.serial}).`).dataset.decided = String(res.serial);
          }
          if (act === "withdraw") {
            const res = await call("mutation", "placeChanges:withdraw", { serial });
            say(`Withdrawn: ${count(1, "change", "changes")} (change ${res.serial}).`).dataset.withdrawn = String(res.serial);
          }
          if (act === "release") {
            const res = await call("mutation", "placeChanges:release", { serial, note: "" });
            const el2 = say(`Released: ${count(1, "change", "changes")} (change ${res.serial}). Frozen as export bundle ${esc(res.bundle_id)}.`);
            el2.dataset.released = String(res.serial);
            el2.dataset.bundle = res.bundle_id;
          }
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
      el.querySelectorAll("button[data-act]").forEach((b) => b.addEventListener("click", () => act(/** @type {HTMLElement} */ (b).dataset.act || "")));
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
      const draft = restored || { submissionId: newSubmissionId(), values: fromChange, reasons: reasonsFromChange, basis: revising ? revising.basis || "" : rememberedBasis, startedAt: Date.now() };
      const claimHtml = CLAIMS.map((c) => {
        const now = place.current[c.facet];
        const value = draft.values?.[c.facet] ?? "";
        const control = c.kind === "select"
          ? `<select name="${c.facet}"><option value="">No change</option>${(c.options || []).map(([v, l]) => `<option value="${esc(v)}"${value === v ? " selected" : ""}>${esc(l)}</option>`).join("")}</select>`
          : `<input name="${c.facet}" type="text" ${c.kind === "year" ? 'inputmode="numeric" maxlength="4" placeholder="e.g. 1924"' : 'maxlength="300"'} value="${esc(value)}">`;
        const reason = draft.reasons?.[c.facet] ?? "";
        return `<div class="pow-claim" data-facet="${c.facet}"><label class="pow-field"><span class="pow-claim-name">${esc(c.label)}</span> <span class="pow-now">now: ${esc(now || "not recorded")}</span>${control}</label><div class="pow-why"${value ? "" : " hidden"}><label class="pow-field">Reason for this ${esc(c.label.toLowerCase())}<textarea name="reason:${c.facet}" rows="2" maxlength="2000" aria-describedby="pow-hint-${c.facet}-${uid}">${esc(reason)}</textarea></label><p class="pow-hint" id="pow-hint-${c.facet}-${uid}" data-for="reason:${c.facet}" hidden>This value cannot be accepted until a reason is given. Say why in a few words; a link in the reason also counts as a source.</p></div></div>`;
      }).join("");
      body.innerHTML = `<form class="pow-form" novalidate aria-label="${place.nomination ? "Nominate missing PoW" : "Suggest a change"}">
        <h3 class="pow-h">${place.nomination ? "Nominate missing PoW" : revising ? `Revise change ${revising.serial}` : "Suggest a change"}</h3>
        <p class="pow-muted">Change only what you can support; leave the rest as "No change". No date is needed, and worship use may be unknown.</p>
        ${restored ? '<p class="pow-note-line">Your unsaved draft is restored. It stays on this device until you save or discard it.</p>' : ""}
        ${claimHtml}
        <label class="pow-field">What you saw or read (a link, a document, a visit)<input name="basis" type="text" maxlength="2000" value="${esc(draft.basis)}" aria-describedby="pow-hint-basis-${uid}"></label>
        <p class="pow-hint" id="pow-hint-basis-${uid}" data-for="basis" hidden>This change cannot be accepted until a source is given: a link, a document or a visit.</p>
        <div class="pow-row"><button type="submit" class="pow-btn">${place.nomination ? "Save nomination" : "Save change"}</button><button type="button" class="pow-btn pow-btn-quiet" data-act="discard">Discard</button></div>
        <p class="pow-error" role="alert" hidden></p>
      </form>`;
      const form = /** @type {HTMLFormElement} */ (body.querySelector("form"));
      const errorEl = /** @type {HTMLElement} */ (form.querySelector(".pow-error"));
      /** @param {string} name */
      const field = (name) => /** @type {HTMLInputElement} */ (form.querySelector(`[name="${name}"]`));
      const read = () => ({
        ...draft,
        values: Object.fromEntries(CLAIMS.map((c) => [c.facet, field(c.facet).value.trim()])),
        reasons: Object.fromEntries(CLAIMS.map((c) => [c.facet, field(`reason:${c.facet}`).value])),
        basis: field("basis").value,
      });
      // c2 and c1 told beside each field before saving; saving stays open
      // (entry at openstreetmap's bar), but such a change waits
      const hints = () => {
        const d = read();
        let linked = false;
        for (const c of CLAIMS) {
          const changed = Boolean(d.values[c.facet]);
          /** @type {HTMLElement} */ (form.querySelector(`.pow-claim[data-facet="${c.facet}"] .pow-why`)).hidden = !changed;
          /** @type {HTMLElement} */ (form.querySelector(`[data-for="reason:${c.facet}"]`)).hidden = !changed || d.reasons[c.facet].trim().length >= 3;
          if (changed && URL_IN_TEXT.test(d.reasons[c.facet])) linked = true;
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
        const proposal = CLAIMS.filter((c) => d.values[c.facet]).map((c) => {
          const reason = d.reasons[c.facet].trim();
          const links = reason.match(URL_IN_TEXT) || [];
          return { facet: c.facet, value: d.values[c.facet], reason, ...(links.length ? { evidence: links.slice(0, 5) } : {}) };
        });
        if (!proposal.length) { errorEl.textContent = "Nothing to save yet: choose or type a new value for at least one line."; errorEl.hidden = false; return; }
        const button = /** @type {HTMLButtonElement} */ (form.querySelector('button[type="submit"]'));
        button.setAttribute("aria-busy", "true");
        button.disabled = true;
        const saving = say(`Saving ${count(1, "change", "changes")}…`);
        delete saving.dataset.serial;
        try {
          const res = await call("mutation", "placeChanges:propose", {
            clientSubmissionId: d.submissionId,
            placeKey: place.placeKey,
            placeLabel: (place.nomination ? d.values.name : place.label) || undefined,
            ...(place.location ? { location: place.location } : {}),
            baseVersion: revising ? revising.base_version : version,
            basis: d.basis,
            proposal,
          });
          let replaced = "";
          if (revising && !res.repeated) {
            await call("mutation", "placeChanges:withdraw", { serial: revising.serial });
            replaced = `, replacing change ${revising.serial}, which is withdrawn`;
          }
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
        const rows = await call("query", "placeChanges:history", { placeKey: place.placeKey });
        body.innerHTML = rows.length
          ? `<h3 class="pow-h">History</h3><ol class="pow-history">${rows.map((/** @type {any} */ r) => {
            const accepted = r.events.find((/** @type {any} */ e) => e.kind === "accepted");
            const fails = r.checklist.filter((/** @type {any} */ c) => c.result !== "pass").length;
            return `<li data-serial="${r.serial}">Change ${r.serial}: ${r.proposal.map((/** @type {any} */ p) => `${esc(p.facet)} ${esc(p.value)}`).join(", ")} · by ${esc(r.author)} · ${new Date(r.created_at).toISOString().slice(0, 10)} · checks ${fails ? `${fails} not passed` : "all passed"} · accepted by ${esc(accepted ? accepted.by : "?")} · released ${new Date(r.release.at).toISOString().slice(0, 10)}</li>`;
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

  /** @param {any} popup @param {any[] | null} reviseArgs */
  function onCard(popup, reviseArgs) {
    const el = popup.getElement && popup.getElement();
    if (!el || !reviseArgs || !BOUND) return;
    const [name, lat, lng, props] = reviseArgs;
    if (!props || !props.id) return;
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
    // the panel goes in above the correction route, which stays as it is for
    // a contributor who also works in the portal
    const group = el.querySelector(".revise-group");
    const slot = document.createElement("div");
    if (group && group.parentNode) group.parentNode.insertBefore(slot, group);
    else (el.querySelector(".card-scroll") || el.querySelector(".maplibregl-popup-content"))?.appendChild(slot);
    const current = { name: name || "", tradition: String(props.religion ?? ""), denomination: String(props.denomination ?? ""), worship_use: String(props.worship_use ?? "") };
    renderPlacePanel(slot, { placeKey: `osm:${props.id}`, label: name || "", location: { lat: Number(lat), lon: Number(lng) }, current });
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
