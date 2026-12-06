// @ts-check
// signed-in panels on the main map (portal climb, lane 0: one plain panel
// that works). loaded by region-map.js only when a session is saved on this
// origin, so a signed-out visitor never fetches it. it talks to the backend
// over convex's http api with the saved bearer token; the backend checks the
// role on every call.
//
// one card, four states: signed out (untouched), contributor ("Suggest a
// change"), reviewer (the open changes on the place, accept or decline),
// lead (accepted changes, release). drafts are kept under the signed-in
// account only, flushed on pagehide, and kept on the device until saved or
// discarded.

const SESSION_KEY = "powConvexAuth:v1";
const DRAFT_PREFIX = "powPanelDraft:v1:";
const RETURN_KEY = "pow:return-place";
const TRADITIONS = ["christian", "muslim", "hindu", "buddhist", "jewish", "sikh", "shinto", "taoist", "other", "unknown"];
const CHECK_NAMES = { C1: "Source", C2: "Reasons", C3: "Location", C4: "Duplicates", C5: "Worship use", C6: "Vocabulary", C7: "Dates", C8: "Personal details", C9: "Sensitivity" };

/** @typedef {{ backend: string, map: any, maplibregl: any, trackPlacePopup: Function, openPlace: Function, placesLayer: string, renderContributeRoutes: Function }} Host */

/** @param {unknown} s */
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] || c);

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
/** @returns {Promise<string>} */
function backendUrl() {
  return BACKEND ? Promise.resolve(BACKEND) : Promise.reject(new Error("no backend configured"));
}

/** @param {"query"|"mutation"} kind @param {string} path @param {object} args */
async function call(kind, path, args) {
  const url = await backendUrl();
  const token = savedToken();
  const res = await fetch(`${url}/api/${kind}`, {
    method: "POST",
    headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify({ path, args, format: "json" }),
  });
  const body = await res.json().catch(() => ({}));
  if (body.status === "success") return body.value;
  const message = String(body.errorMessage || `backend error ${res.status}`);
  // convex wraps a thrown error as "[Request ID: ...] Server Error\nUncaught Error: <message>\n at ..."
  const m = /Uncaught Error: ([^\n]*)/.exec(message);
  throw new Error(m ? m[1] : message);
}

// ---- drafts, kept under the signed-in account -----------------------------
/** @param {string} userKey @param {string} placeKey */
const draftKey = (userKey, placeKey) => `${DRAFT_PREFIX}${userKey}:${placeKey}`;
/** @param {string} userKey */
function purgeOtherAccounts(userKey) {
  try {
    for (let i = localStorage.length - 1; i >= 0; i -= 1) {
      const k = localStorage.key(i);
      if (k && k.startsWith(DRAFT_PREFIX) && !k.startsWith(`${DRAFT_PREFIX}${userKey}:`)) localStorage.removeItem(k);
    }
  } catch {}
}
function purgeAllDrafts() {
  try {
    for (let i = localStorage.length - 1; i >= 0; i -= 1) {
      const k = localStorage.key(i);
      if (k && k.startsWith(DRAFT_PREFIX)) localStorage.removeItem(k);
    }
  } catch {}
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

/** @param {any} change @param {any} session */
function changeHtml(change, session) {
  const rows = change.proposal.map((p) => `<li><strong>${esc(p.facet)}</strong>: ${esc(p.value)} <span class="pow-muted">because ${esc(p.reason)}</span></li>`).join("");
  const checks = change.checklist.map((c) => `<li class="pow-check pow-check-${esc(c.result)}" data-check="${esc(c.check)}" title="${esc(c.note || "")}">${esc(c.check)} ${esc(CHECK_NAMES[c.check] || "")}: ${esc(c.result.replace("_", " "))}</li>`).join("");
  const canDecide = change.state === "open" && !change.mine && (session.roles.includes("reviewer") || session.roles.includes("pi"));
  const canRelease = change.state === "accepted" && session.roles.includes("pi");
  // a change with a failed check is in no lane: it cannot be accepted until fixed
  const failed = change.checklist.filter((/** @type {any} */ c) => c.result === "fail").map((/** @type {any} */ c) => `${c.check} ${CHECK_NAMES[c.check] || ""}`.trim());
  const laneText = failed.length || change.lane == null ? `cannot be accepted: ${failed.join(", ") || "a check failed"}` : `lane ${change.lane}`;
  const actions = canDecide
    ? `<label class="pow-field">Note<input class="pow-note" type="text" maxlength="2000"></label><div class="pow-row"><button type="button" class="pow-btn" data-act="accept">Accept</button><button type="button" class="pow-btn pow-btn-quiet" data-act="decline">Decline</button></div>`
    : canRelease
      ? `<div class="pow-row"><button type="button" class="pow-btn" data-act="release">Release</button></div>`
      : "";
  return `<article class="pow-change" data-serial="${change.serial}" data-state="${esc(change.state)}">
    <h3>Change ${change.serial} <span class="pow-state">${esc(change.state)}</span> <span class="pow-muted pow-lane">${esc(laneText)}${change.mine ? " · yours" : ""}</span></h3>
    <ul class="pow-proposal">${rows}</ul>
    <ul class="pow-checks" aria-label="Checks">${checks}</ul>
    ${actions}
    <p class="pow-error" role="alert" hidden></p>
  </article>`;
}

/** @param {Host} host */
export async function start(host) {
  BACKEND = host.backend;
  const token = savedToken();
  if (!token) return null;
  /** @type {{ user_key: string, roles: string[] }} */
  let session;
  try {
    session = await call("query", "placeChanges:session", {});
  } catch (err) {
    console.warn("signed-in panel: the backend refused this session", err);
    return null;
  }
  /** @type {any[]} */
  let candidates = [];
  const map = host.map;
  // drafts of any other account on this browser are never shown, and are cleared
  purgeOtherAccounts(session.user_key);
  document.body.classList.add("pow-signed-in");
  document.body.dataset.powRoles = session.roles.join(" ");
  const css = document.createElement("link");
  css.rel = "stylesheet";
  css.href = new URL("./panel.css", import.meta.url).href;
  document.head.appendChild(css);

  // contribute panel: who is signed in, sign out, and the cases with no location
  const signOut = () => {
    purgeAllDrafts();
    try { localStorage.removeItem(SESSION_KEY); } catch {}
    location.reload();
  };
  function decorateContribute() {
    const minor = document.getElementById("contribute-minor");
    if (!minor || minor.querySelector("#pow-account")) return;
    const box = document.createElement("div");
    box.id = "pow-account";
    box.className = "pow-account";
    box.innerHTML = `<p>Signed in as <strong>${esc(session.user_key)}</strong> (${esc(session.roles.join(", "))})</p><button type="button" class="pow-btn pow-btn-quiet" id="pow-sign-out">Sign out</button><div id="pow-no-location"></div>`;
    minor.prepend(box);
    box.querySelector("#pow-sign-out")?.addEventListener("click", signOut);
    renderNoLocation();
  }
  const contributePanel = document.getElementById("contribute-panel");
  if (contributePanel) new MutationObserver(() => decorateContribute()).observe(contributePanel, { childList: true, subtree: true, attributes: true, attributeFilter: ["hidden"] });
  decorateContribute();

  // ---- the candidate layer: what waits for review and is absent from the tiles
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
      // the candidate mark: a dashed-looking amber ring under the tradition shape
      map.addLayer({ id: "pow-candidates-ring", type: "circle", source: "pow-candidates", paint: { "circle-radius": 11, "circle-color": "rgba(0,0,0,0)", "circle-stroke-color": "#f2a900", "circle-stroke-width": 2.5 } });
      map.addLayer({ id: "pow-candidates-shape", type: "symbol", source: "pow-candidates", layout: { "icon-image": ["coalesce", ["image", ["get", "icon"]], ["image", "trad-shape-other"]], "icon-size": 0.55, "icon-allow-overlap": true } });
      for (const id of ["pow-candidates-ring", "pow-candidates-shape"]) {
        map.on("click", id, (/** @type {any} */ e) => {
          const f = e.features && e.features[0];
          if (!f) return;
          const c = candidates.find((x) => x.place_key === f.properties.place_key);
          if (c) openCandidateCard(c, e.lngLat);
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
      if (c) openCandidateCard(c, map.getCenter());
    }));
  }
  /** @param {any} c @param {any} lngLat */
  function openCandidateCard(c, lngLat) {
    const html = `<div class="popup-header" data-drag-handle="true"><h2 class="popup-title" dir="auto">${esc(c.label)}</h2></div><div class="card-scroll"><p class="place-status pow-candidate-line">Candidate · not on the public map${c.tradition ? ` · ${esc(c.tradition)}` : ""}${c.location ? "" : " · no location yet"}</p><div class="pow-slot"></div></div>`;
    const popup = new host.maplibregl.Popup({ closeButton: true, maxWidth: "360px", className: "place-popup pow-candidate-popup" }).setLngLat(lngLat).setHTML(html).addTo(map);
    host.trackPlacePopup(popup, {});
    const slot = popup.getElement().querySelector(".pow-slot");
    renderPlacePanel(slot, { placeKey: c.place_key, label: c.label, location: c.location });
  }
  try { await loadCandidates(); } catch (err) { console.warn("signed-in panel: candidates did not load", err); }

  // ---- the place panel inside a card ----------------------------------------
  /** @param {Element} slot @param {{ placeKey: string, label: string, location: { lat: number, lon: number } | null }} place */
  async function renderPlacePanel(slot, place) {
    slot.classList.add("pow-panel");
    slot.innerHTML = `<div class="pow-row"><button type="button" class="pow-btn" data-act="suggest">Suggest a change</button><button type="button" class="pow-btn pow-btn-quiet" data-act="history">History</button></div><div class="pow-body"></div><div class="pow-changes" aria-live="polite"></div>`;
    const body = /** @type {HTMLElement} */ (slot.querySelector(".pow-body"));
    const list = /** @type {HTMLElement} */ (slot.querySelector(".pow-changes"));
    let version = "v0";
    async function refresh() {
      try {
        const res = await call("query", "placeChanges:forPlace", { placeKey: place.placeKey });
        version = res.version;
        const visible = res.changes.filter((/** @type {any} */ c) => c.state !== "released" || c.mine);
        list.innerHTML = visible.length ? `<h3 class="pow-h">Changes on this place</h3>${visible.map((/** @type {any} */ c) => changeHtml(c, session)).join("")}` : "";
        list.querySelectorAll(".pow-change").forEach((el) => wireChange(/** @type {HTMLElement} */ (el)));
      } catch (err) {
        list.innerHTML = `<p class="pow-error" role="alert">${esc(err instanceof Error ? err.message : err)}</p>`;
      }
    }
    /** @param {HTMLElement} el */
    function wireChange(el) {
      const serial = Number(el.dataset.serial);
      const errorEl = /** @type {HTMLElement} */ (el.querySelector(".pow-error"));
      el.querySelectorAll("button[data-act]").forEach((b) => b.addEventListener("click", async () => {
        const act = /** @type {HTMLElement} */ (b).dataset.act;
        const note = /** @type {HTMLInputElement | null} */ (el.querySelector(".pow-note"))?.value || "";
        errorEl.hidden = true;
        try {
          if (act === "accept" || act === "decline") await call("mutation", "placeChanges:decide", { expectedUserKey: session.user_key, serial, outcome: act === "accept" ? "accepted" : "declined", note });
          if (act === "release") {
            const res = await call("mutation", "placeChanges:release", { expectedUserKey: session.user_key, serial, note: "" });
            body.innerHTML = `<p class="pow-saved" role="status" data-released="${serial}" data-bundle="${esc(res.bundle_id)}">Released change ${serial}. Frozen as export bundle ${esc(res.bundle_id)}.</p>`;
          }
          await refresh();
        } catch (err) {
          errorEl.textContent = err instanceof Error ? err.message : String(err);
          errorEl.hidden = false;
        }
      }));
    }
    const key = draftKey(session.user_key, place.placeKey);
    function openEditor() {
      const uid = Math.random().toString(36).slice(2, 8);
      const restored = readDraft(key);
      const draft = restored || { submissionId: newSubmissionId(), tradition: "", reason: "", basis: "", startedAt: Date.now() };
      body.innerHTML = `<form class="pow-form" novalidate>
        ${restored ? '<p class="pow-note-line">Your unsaved draft is restored. It stays on this device until you save or discard it.</p>' : ""}
        <label class="pow-field">Tradition<select name="tradition"><option value="">Choose</option>${TRADITIONS.map((t) => `<option value="${t}"${draft.tradition === t ? " selected" : ""}>${t}</option>`).join("")}</select></label>
        <label class="pow-field">Reason<textarea name="reason" rows="3" maxlength="2000" aria-describedby="pow-hint-reason-${uid}">${esc(draft.reason)}</textarea></label>
        <p class="pow-hint" id="pow-hint-reason-${uid}" data-for="reason" hidden>This change cannot be accepted until a reason is given. Say why in a few words.</p>
        <label class="pow-field">What you saw or read (a link, a document, a visit)<input name="basis" type="text" maxlength="2000" value="${esc(draft.basis)}" aria-describedby="pow-hint-basis-${uid}"></label>
        <p class="pow-hint" id="pow-hint-basis-${uid}" data-for="basis" hidden>This change cannot be accepted until a source is given: a link, a document or a visit.</p>
        <div class="pow-row"><button type="submit" class="pow-btn">Save</button><button type="button" class="pow-btn pow-btn-quiet" data-act="discard">Discard</button></div>
        <p class="pow-error" role="alert" hidden></p>
      </form>`;
      const form = /** @type {HTMLFormElement} */ (body.querySelector("form"));
      const errorEl = /** @type {HTMLElement} */ (form.querySelector(".pow-error"));
      const read = () => ({ ...draft, tradition: form.tradition.value, reason: form.reason.value, basis: form.basis.value });
      // the rules' c2 and c1, told beside each field before saving; saving
      // stays open (entry at openstreetmap's bar), but such a change waits
      const hints = () => {
        const d = read();
        /** @type {HTMLElement} */ (form.querySelector('[data-for="reason"]')).hidden = d.reason.trim().length >= 3;
        /** @type {HTMLElement} */ (form.querySelector('[data-for="basis"]')).hidden = d.basis.trim().length >= 3;
      };
      hints();
      form.addEventListener("input", hints);
      let timer = 0;
      const flush = () => { clearTimeout(timer); timer = 0; writeDraft(key, read()); };
      form.addEventListener("input", () => { clearTimeout(timer); timer = window.setTimeout(flush, 150); });
      // the last keystroke survives leaving or reloading at once
      const onHide = () => { if (timer) flush(); };
      window.addEventListener("pagehide", onHide);
      document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") onHide(); });
      form.querySelector('[data-act="discard"]')?.addEventListener("click", () => {
        clearTimeout(timer); timer = 0;
        try { localStorage.removeItem(key); } catch {}
        body.innerHTML = "";
      });
      form.addEventListener("submit", async (event) => {
        event.preventDefault();
        flush();
        const d = read();
        errorEl.hidden = true;
        if (!d.tradition) { errorEl.textContent = "Choose a tradition."; errorEl.hidden = false; return; }
        const button = /** @type {HTMLButtonElement} */ (form.querySelector('button[type="submit"]'));
        button.disabled = true;
        try {
          const res = await call("mutation", "placeChanges:propose", {
            expectedUserKey: session.user_key,
            clientSubmissionId: d.submissionId,
            placeKey: place.placeKey,
            placeLabel: place.label || undefined,
            ...(place.location ? { location: place.location } : {}),
            baseVersion: version,
            basis: d.basis,
            proposal: [{ facet: "tradition", value: d.tradition, reason: d.reason }],
          });
          try { localStorage.removeItem(key); } catch {}
          body.innerHTML = `<p class="pow-saved" role="status" data-serial="${res.serial}">Saved as change ${res.serial}${res.repeated ? " (already saved)" : ""}.</p>`;
          await refresh();
        } catch (err) {
          errorEl.textContent = err instanceof Error ? err.message : String(err);
          errorEl.hidden = false;
          button.disabled = false;
        }
      });
    }
    async function showHistory() {
      body.innerHTML = '<p class="pow-muted">Loading history…</p>';
      try {
        const { entries: rows } = await call("query", "placeChanges:history", { placeKey: place.placeKey });
        body.innerHTML = rows.length
          ? `<h3 class="pow-h">History</h3><ol class="pow-history">${rows.map((/** @type {any} */ r) => {
            if (r.origin === "portal") return `<li data-task="${esc(r.task_id)}">${esc(r.summary)} · ${new Date(r.at).toISOString().slice(0, 10)}</li>`;
            const accepted = r.events.find((/** @type {any} */ e) => e.kind === "accepted");
            const fails = r.checklist.filter((/** @type {any} */ c) => c.result !== "pass").length;
            return `<li data-serial="${r.serial}">Change ${r.serial}: ${r.proposal.map((/** @type {any} */ p) => `${esc(p.facet)} ${esc(p.value)}`).join(", ")} · by ${esc(r.author)} · ${new Date(r.created_at).toISOString().slice(0, 10)} · checks ${fails ? `${fails} not passed` : "all passed"} · accepted by ${esc(accepted ? accepted.by : "?")} · released ${new Date(r.release.at).toISOString().slice(0, 10)}</li>`;
          }).join("")}</ol>`
          : '<p class="pow-muted">No released changes on this place yet.</p>';
      } catch (err) {
        body.innerHTML = `<p class="pow-error" role="alert">${esc(err instanceof Error ? err.message : err)}</p>`;
      }
    }
    slot.querySelector('[data-act="suggest"]')?.addEventListener("click", openEditor);
    slot.querySelector('[data-act="history"]')?.addEventListener("click", showHistory);
    if (readDraft(key)) openEditor();
    await refresh();
  }

  /** @param {any} popup @param {any[] | null} reviseArgs */
  function onCard(popup, reviseArgs) {
    const el = popup.getElement && popup.getElement();
    if (!el || !reviseArgs) return;
    const [name, lat, lng, props] = reviseArgs;
    if (!props || !props.id) return;
    // the card may fill or refill its content after it opens: the panel goes
    // in whenever the correction route is there and the panel is not
    const apply = () => { if (!el.querySelector(".pow-panel") && el.querySelector(".revise-group")) fill(el, name, lat, lng, props); };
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
    renderPlacePanel(slot, { placeKey: `osm:${props.id}`, label: name || "", location: { lat: Number(lat), lon: Number(lng) } });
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
