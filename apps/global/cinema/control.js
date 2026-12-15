// Keep the world map and its current filters in place while a film plays.
(() => {
  const map = window.map;
  const strip = document.querySelector("#onboard .start-strip");
  if (!map || !strip) return;

  const style = document.createElement("style");
  style.textContent = `
#onboard #cinema-start {
  border: 0; border-left: 1px solid var(--chrome-line);
  background: transparent; color: var(--ink); font: inherit;
  font-size: var(--fs-chrome); font-weight: 600;
  height: 44px; margin: 0; padding: 0 12px; white-space: nowrap; cursor: pointer;
}
#onboard #cinema-start:hover { background: var(--chrome-wash); }
body:has(#onboard.visible) .cinema-control { display: none; }
@media (min-width: 641px) and (max-width: 1140px) and (pointer: fine),
       (min-width: 641px) and (max-width: 1140px) and (min-height: 481px) {
  body.world-map:has(#map-banner:not([hidden])) #onboard {
    top: calc(var(--safe-top) + var(--banner-clear, 130px));
  }
}
.map-chrome .cinema-control button { color: var(--ink); font-size: 16px; }

`;
  document.head.append(style);
  const banner = document.getElementById("map-banner");
  if (banner && window.ResizeObserver) {
    const layout = new ResizeObserver(() => {
      strip.parentElement.style.setProperty("--banner-clear", (banner.offsetHeight + 64) + "px");
    });
    layout.observe(banner);
  }
  let loading = false;
  let cinema;
  let attempt = 0;
  const player = "./player.js?v=20261216d";

  function control(label) {
    const button = document.createElement("button");
    button.type = "button";
    button.title = "Cinema";
    button.setAttribute("aria-label", "Cinema");
    button.setAttribute("aria-haspopup", "dialog");
    button.textContent = label;
    button.addEventListener("click", async () => {
      if (loading) return;
      loading = true;
      button.setAttribute("aria-busy", "true");
      try {
        // Chromium remembers failed module URLs for the life of the page.
        if (!cinema) cinema = await import(attempt ? player + "&retry=" + attempt : player);
        button.title = "Cinema";
        button.setAttribute("aria-label", "Cinema");
        button.textContent = label;
      } catch {
        attempt++;
        button.title = "Retry Cinema";
        button.setAttribute("aria-label", button.title);
        button.textContent = "Retry";
        return;
      } finally {
        button.removeAttribute("aria-busy");
        loading = false;
      }
      cinema.openCinema();
    });
    return button;
  }
  const entry = control("▶  Cinema");
  entry.id = "cinema-start";
  strip.insertBefore(entry, document.getElementById("onboard-dismiss"));
  // The compact control remains available after Explore is dismissed.
  const group = document.createElement("div");
  group.className = "maplibregl-ctrl maplibregl-ctrl-group cinema-control";
  group.append(control("▶"));
  map.addControl({ onAdd: () => group, onRemove: () => group.remove() }, "bottom-right");
})();
