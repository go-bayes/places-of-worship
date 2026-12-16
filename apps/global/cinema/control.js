// Cinema identifiers persist across changes to film names and map features.
export const places = {
  "NZ-12-88-89369": {"place": "Knox Church", "films": ["knox"], "precision": "place", "way": "632074828"},
  "IN-71-39-44297": {"place": "Chennakesava Temple", "films": ["belur"], "precision": "place", "way": "365150042"},
  "VU-49-38-79510": {"place": "Cathédrale du Sacré-Cœur", "films": ["port-vila"], "precision": "place", "way": "319762684"},
  "NZ-51-58-39278": {"place": "Kohekohe Presbyterian Church", "films": ["kohekohe"], "precision": "area"},
  "NZ-74-23-78133": {"place": "Linwood Islamic Centre", "films": ["linwood"], "precision": "area"},
  "NZ-85-24-33594": {"place": "Masjid Al Noor", "films": ["al-noor"], "precision": "area"},
  "MX-01-58-57092": {"place": "Templo Mayor", "films": ["mexico"], "collection": "world", "precision": "place"},
  "MX-21-26-91895": {"place": "Metropolitan Cathedral", "films": ["mexico"], "collection": "world", "precision": "place", "destination": "cathedral"},
  "TR-66-71-81216": {"place": "Hagia Sophia", "films": ["istanbul"], "collection": "world", "precision": "place"},
  "JP-58-69-07498": {"place": "Gekū", "films": ["ise"], "collection": "world", "precision": "area"},
  "NG-93-67-45105": {"place": "Osun-Osogbo Sacred Grove", "films": ["osogbo"], "collection": "world", "precision": "area"},
  "BR-66-76-47161": {"place": "Casa Branca do Engenho Velho", "films": ["salvador"], "collection": "world", "precision": "area"}
};

// Keep the world map and its current filters in place while a film plays.
(() => {
  const map = window.map;
  const bar = document.getElementById("counts-bar");
  if (!map || !bar || document.getElementById("cinema-start")) return;

  const style = document.createElement("style");
  style.textContent = `
body.world-map #cinema-start {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 7px;
  min-height: 44px;
  flex: none;
  width: auto;
  color: var(--ink);
  padding: 0 13px;
  cursor: pointer;
  white-space: nowrap;
  font: 600 13px var(--font);
}
.cinema-from-dot { cursor:pointer; min-height:44px; color:#ffdb92; background:#151616; border:0; font:14px var(--font); }
#cinema-start::before {
  content: "";
  border-block: 6px solid transparent;
  border-left: 10px solid #f2bf61;
}

@media (forced-colors: none) {
  body.world-map :is(#counts-bar, #onboard, .cinema-control) #cinema-start {
    color: #fff; background: #101111;
  }
}
@media (forced-colors: active) { #cinema-start::before { border-left-color: ButtonText; } }
#cinema-start:focus-visible { outline: 2px solid currentColor; outline-offset: -4px; }
#onboard #cinema-start {
  background: transparent;
  border: 0;
  border-left: 1px solid var(--chrome-line);
  box-shadow: none;
}
#onboard #cinema-start:hover { background: var(--chrome-wash); }
.cinema-control:empty { display: none; }
@media (max-height: 560px) {
  /* Leave room for the controls above on short screens. */
  .cinema-control { position: absolute; right: 56px; bottom: 0; }
}
@media (max-height: 340px) {
  /* Reload sits alongside Info at this height. */
  .cinema-control { right: 108px; }
}
@media (max-width: 640px) and (max-height: 480px) {
  body.world-map #onboard:has(#start-choices[hidden]) { top: auto; }
}
@media (min-width: 641px) and (max-width: 1140px) and (pointer: fine),
       (min-width: 641px) and (max-width: 1140px) and (min-height: 481px) {
  body.world-map:has(#map-banner:not([hidden])) #onboard {
    top: calc(var(--safe-top) + var(--banner-clear, 130px));
  }
}
`;
  document.head.append(style);
  const banner = document.getElementById("map-banner");
  const onboard = document.getElementById("onboard");
  if (banner && onboard && window.ResizeObserver) {
    const layout = new ResizeObserver(() => {
      onboard.style.setProperty("--banner-clear", (banner.offsetHeight + 64) + "px");
    });
    layout.observe(banner);
  }
  let loading = false;
  let superseded = false;
  let cinema;
  let attempt = 0;
  const player = "./player.js?v=20261216ac";

  const button = document.createElement("button");
  button.type = "button";
  button.id = "cinema-start";
  button.className = "shell-pill";
  button.title = "Cinema";
  button.setAttribute("aria-label", "Cinema");
  button.setAttribute("aria-haspopup", "dialog");
  button.textContent = "Cinema";
  button.addEventListener("click", async () => {
    if (loading) return;
    if (requestedPlace && !requestedPlace.current()) requestedPlace = null;
    loading = true;
    superseded = false;
    button.setAttribute("aria-busy", "true");
    try {
      // Chromium remembers failed module URLs for the life of the page.
      if (!cinema) cinema = await import(attempt ? player + "&retry=" + attempt : player);
      button.title = "Cinema";
      button.setAttribute("aria-label", "Cinema");
      button.textContent = "Cinema";
    } catch {
      attempt++;
      button.title = "Retry Cinema";
      button.setAttribute("aria-label", button.title);
      button.textContent = "Retry Cinema";
      return;
    } finally {
      button.removeAttribute("aria-busy");
      loading = false;
    }
    if (superseded) return;
    if (requestedPlace) {
      const { key, current } = requestedPlace;
      requestedPlace = null;
      if (current()) await cinema.explorePlace(key, current);
    } else cinema.openCinema();
  });
  // Keep the count and its filters readable when the top row is short.
  const group = document.createElement("div");
  group.className = "maplibregl-ctrl cinema-control";
  map.addControl({ onAdd: () => group, onRemove: () => group.remove() }, "bottom-right");
  const compact = matchMedia("(max-width: 849px)");
  const strip = onboard?.querySelector(".start-strip");
  function placeButton() {
    const besideExplore = strip && onboard.classList.contains("visible");
    const parent = !compact.matches ? bar : besideExplore ? strip : group;
    if (button.parentElement === parent) return;
    const focused = document.activeElement === button;
    parent.insertBefore(button, parent === strip ? strip.querySelector("#onboard-dismiss") : null);
    if (focused) button.focus({ preventScroll: true });
  }
  if (strip) new MutationObserver(placeButton).observe(onboard, { attributes: true, attributeFilter: ["class"] });
  compact.addEventListener("change", placeButton);
  placeButton();
  // A saved link opens the notes without requesting a film.
  let requestedPlace;
  connectPlaces((key, current) => {
    if (key || requestedPlace) {
      requestedPlace = key ? { key, current } : null;
      superseded = !key;
      if (key) button.click();
    }
  });
})();

export function savedPlace() {
  const params = new URLSearchParams(location.hash.slice(1));
  const key = params.get("cinema");
  return !params.has("place") && key && Object.hasOwn(places, key) ? key : null;
}

// Preserve the map's own encoding of filters and camera coordinates.
export function identify(key) {
  const parts = location.hash.slice(1).split("&").filter(part => {
    const [name] = new URLSearchParams(part).keys();
    return part && name !== "cinema" && !(key && name === "place");
  });
  if (key) parts.push("cinema=" + key);
  const hash = parts.length ? "#" + parts.join("&") : "";
  if (hash !== location.hash) history.replaceState(history.state, "", location.pathname + location.search + hash);
}

// A cached, older controller can load a newer player. Bind the routes once
// whichever module gets here first, without installing a second map button.
export function connectPlaces(requestPlace) {
  const button = document.getElementById("cinema-start");
  if (!button || button.dataset.placeLinks) return;
  button.dataset.placeLinks = "20261216ac";

  function readLink() {
    const key = savedPlace();
    requestPlace(key, () => savedPlace() === key);
  }
  window.addEventListener("hashchange", readLink);

  // Match the exact typed feature on the map card, never a name or nearest dot.
  function connectCard(card) {
    if (!card.matches?.(".place-card-popup")) return;
    const notes = document.getElementById("film-area");
    if (notes) notes.hidden = true;
    requestPlace(null);
    identify(null);
    const ref = card.querySelector("[data-share-place]")?.dataset.sharePlace;
    const key = Object.keys(places).find(k => places[k].way && ref === "way/" + places[k].way);
    if (!key || card.querySelector(".cinema-from-dot")) return;
    const link = document.createElement("button");
    link.type = "button";
    link.className = "cinema-from-dot";
    link.textContent = "Film notes · " + places[key].place;
    link.onclick = () => {
      const href = location.href;
      requestPlace(key, () => card.isConnected && location.href === href);
    };
    card.querySelector(".card-scroll")?.prepend(link);
  }
  const container = window.map.getContainer();
  container.querySelectorAll(".place-card-popup").forEach(connectCard);
  readLink();
  new MutationObserver(changes => {
    for (const change of changes) change.addedNodes.forEach(connectCard);
  }).observe(container, { childList: true });
}
