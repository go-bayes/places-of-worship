// Keep the world map and its current filters in place while a film plays.
(() => {
  const map = window.map;
  const bar = document.getElementById("counts-bar");
  if (!map || !bar) return;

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
#cinema-start::before {
  content: "";
  border-block: 6px solid transparent;
  border-left: 10px solid currentColor;
}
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
  let cinema;
  let attempt = 0;
  const player = "./player.js?v=20261216h";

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
    loading = true;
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
    cinema.openCinema();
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
})();
