// heat maps share the point tiles and the active filters. remove the density
// layers before replacing their sources during a basemap change.
function removeWorldDensity(map) {
  for (const id of ["density-overview", "density-places", "density-sparse"]) {
    if (map.getLayer(id)) map.removeLayer(id);
  }
}

function drawWorldDensity(map, focus, LAYERS) {
  for (const [tier, lo, hi] of [
    ["overview", 0, 6],
    ["places", 6, 24],
  ]) {
    const id = "density-" + tier,
      sourceLayer = "pow-" + tier + "-points";
    const dots = map.getLayer(sourceLayer);
    if (!dots) continue;
    const current = map.getFilter(sourceLayer);
    const filter = focus && current ? ["all", current, focus] : focus || current;
    // the quarter-resolution heat texture can lose an isolated place.
    // give each overview point a faint base without saturating dense areas.
    if (tier === "overview") {
      if (map.getLayer("density-sparse")) {
        map.setFilter("density-sparse", filter ?? null);
      } else {
        map.addLayer({
          id: "density-sparse",
          type: "circle",
          source: dots.source,
          "source-layer": dots.sourceLayer,
          ...(filter ? { filter } : {}),
          maxzoom: hi,
          paint: {
            "circle-radius": 1.65,
            "circle-color": "#653478",
            "circle-opacity": 0.1,
            "circle-blur": 0.85,
          },
        }, sourceLayer);
      }
    }
    if (map.getLayer(id)) {
      map.setFilter(id, filter ?? null);
      continue;
    }
    map.addLayer(
      {
        id,
        type: "heatmap",
        source: dots.source,
        "source-layer": dots.sourceLayer,
        ...(filter ? { filter } : {}),
        minzoom: lo,
        maxzoom: hi,
        paint: {
          // at low zoom n counts the mapped places represented by a grid dot.
          "heatmap-weight": ["max", 1, ["to-number", ["get", "n"], 1]],
          "heatmap-radius": ["interpolate", ["linear"], ["zoom"], 0, 3, 2, 4.5, 6, 10, 10, 16, 13, 29],
          // even a single place must clear the kernel threshold.
          "heatmap-intensity": [
            "interpolate",
            ["exponential", 1.65],
            ["zoom"],
            0,
            0.002,
            2,
            0.0025,
            4,
            0.004,
            6,
            0.014,
            8,
            0.045,
            10,
            0.19,
            12,
            0.59,
            14,
            0.98,
          ],
          "heatmap-color": [
            "interpolate",
            ["linear"],
            ["heatmap-density"],
            0,
            "rgba(48,19,70,0)",
            0.02,
            "rgba(80,32,102,.39)",
            0.14,
            "rgba(113,34,120,.81)",
            0.46,
            "#ba3863",
            1,
            "#ffae42",
          ],
          "heatmap-opacity": ["interpolate", ["linear"], ["zoom"], 12, 0.81, 14, 0],
        },
      },
      sourceLayer,
    );
  }

  // preserve the street opacity, including hollow dots and focus.
  // zoom expressions must stay at the top level of a paint property.
  for (const [id, prop] of [
    [LAYERS.overview, "circle-opacity"],
    [LAYERS.overview, "circle-stroke-opacity"],
    [LAYERS.places, "circle-opacity"],
    [LAYERS.places, "circle-stroke-opacity"],
    [LAYERS.shapes, "icon-opacity"],
    [LAYERS.marks, "icon-opacity"],
  ]) {
    if (!map.getLayer(id)) continue;
    const original = map.getPaintProperty(id, prop) ?? 1;
    const street = Array.isArray(original) && original[0] === "interpolate" ? original.at(-1) : original;
    map.setPaintProperty(id, prop, ["interpolate", ["linear"], ["zoom"], 12, 0.001, 14, street]);
  }
}

// loaded only after a visitor asks for density or follows a density link.
export function mountDensity(map, layers, button, state, refresh, announce) {
  const style = document.createElement("style");
  style.textContent = `
body.world-map #world-density[aria-pressed="true"] {
  background: #ffcf79;
  color: #12253b;
}
body.world-map #world-density-key {
  display: flex;
  align-items: center;
  gap: 6px;
  font: 550 11px var(--font);
  padding: 5px 11px;
  min-height: 0;
  pointer-events: none;
}
body.world-map #world-density-key i {
  width: 62px;
  height: 6px;
  border-radius: 4px;
  background: linear-gradient(90deg, #886797, #712278, #ba3863, #ffae42);
}
body.world-map #world-density-key span {
  border-left: 1px solid #ffffff4a;
  padding-left: 8px;
  margin-left: 3px;
}
body.world-map #world-density-key[hidden],
body.world-map #key-wrap:has(#counts-toggle[aria-expanded="true"]) #world-density-key {
  display: none;
}
@media (max-width: 640px) {
  body.world-map #world-density-key {
    align-self: flex-start;
  }
}
@media (min-width: 641px) and (max-width: 1280px) and (min-height: 481px),
       (min-width: 641px) and (max-width: 1280px) and (pointer: fine) {
  body.world-map:has(#world-density-key:not([hidden])) #onboard {
    top: calc(var(--safe-top) + 82px);
  }
}
body.world-map:is(.places-open, .compare-open, .pair-open, .time-on, .census-open, .card-open)
  #world-density-key {
  display: none;
}
`;
  document.head.append(style);
  const key = document.createElement("div");
  key.id = "world-density-key";
  key.className = "shell-pill";
  key.hidden = true;
  key.innerHTML = 'Sparse <i aria-hidden="true"></i> Dense <span>Sep 2026</span>';
  document.getElementById("key-wrap").append(key);
  button.setAttribute("aria-describedby", key.id);
  function toggle() {
    state.density = !state.density;
    const url = new URL(location.href);
    if (state.density) url.searchParams.set("density", "1");
    else url.searchParams.delete("density");
    history.replaceState(history.state, "", url);
    refresh();
    announce(state.density ? button.title : "Place dots");
  }
  button.onclick = toggle;
  return {
    toggle,
    clear: () => removeWorldDensity(map),
    sync(focus) {
      state.densityActive = Boolean(state.density && !button.hidden);
      button.setAttribute("aria-pressed", String(state.densityActive));
      key.hidden = !state.densityActive;
      if (state.densityActive) drawWorldDensity(map, focus, layers);
      else removeWorldDensity(map);
    },
  };
}
