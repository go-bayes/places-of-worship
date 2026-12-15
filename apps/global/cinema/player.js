// Loaded only on request. The markup is static and contains no map data.
const map = window.map;
const style = document.createElement("style");
style.textContent = `
#cinema {
  position: fixed; inset: 0; width: 100%; height: 100%;
  max-width: none; max-height: none; padding: 0; margin: 0;
  color: #f6f3eb; background: #070808; border: 0;
  overscroll-behavior: contain; font: 16px/1.5 var(--font);
}
#cinema::backdrop { background: transparent; }
#cinema[open] { display: grid; place-items: safe center; }
#cinema button, #cinema summary {
  color: inherit; font: inherit; cursor: pointer;
  min-height: 44px; background: transparent; border: none;
}
#cinema button { padding: 0 12px; }
#cinema :focus-visible { outline: 2px solid currentColor; outline-offset: 2px; }
#cinema header { display: flex; align-items: center; justify-content: space-between; gap: 6px; }
#cinema-list { width: min(92%, 1080px); padding: max(22px, env(safe-area-inset-top)) 0 max(16px, env(safe-area-inset-bottom)); }
#cinema h2 { font: 400 clamp(32px, 4.2vw, 62px)/1.1 Georgia, serif; margin: 0; }
#cinema .films { display: grid; grid-template-columns: 1fr 1fr; gap: clamp(18px, 3vw, 38px); margin: 4vh 0; }
#cinema .films button { text-align: left; padding: 0; }
#cinema img { display: block; width: 100%; height: auto; background: #181a1a; }
#cinema .films span { display: flex; justify-content: space-between; align-items: center; font: 400 clamp(23px, 2.6vw, 36px) Georgia, serif; margin: 12px 0 3px; }
#cinema small { font: 15px/1.45 var(--font); color: #c4c6c4; }
#cinema .films span small::before { content: "▶  "; font-size: 11px; }
#cinema details { max-width: 75ch; color: #c4c6c4; font-size: 15px; }
#cinema a { color: inherit; text-underline-offset: 3px; }
#cinema summary { line-height: 44px; }
#cinema button:hover, #cinema summary:hover, #cinema a:hover { color: white; text-decoration: underline; text-underline-offset: 5px; }
#cinema-screen {
  width: 100%; height: 100vh; height: 100dvh; text-align: center;
  display: grid; grid-template-rows: auto minmax(0, 1fr); position: relative;
}
#cinema-screen header {
  padding: env(safe-area-inset-top) var(--safe-right) 0 var(--safe-left);
  flex-wrap: wrap; gap: 0;
}
#cinema video { width: 100%; height: 100%; display: block; object-fit: contain; }
#cinema-screen p { position: absolute; top: 35%; left: 10%; width: 80%; background: #111; padding: 1em; }
#cinema-screen p:empty { display: none; }
.cinema-arrival {
  width: 40px; height: 40px; border: 2px solid white; border-radius: 50%;
  box-shadow: 0 0 0 2px #242424, inset 0 0 0 2px #242424; pointer-events: none;
}
@media (max-width: 680px) and (orientation: portrait) {
  #cinema .films { grid-template-columns: 1fr; margin: 20px 0; }
  #cinema .films span { margin: 6px 0 0; }
}
@media (max-width: 410px) {
  #cinema-screen button { font-size: 14px; padding: 0 6px; }
}
`;
document.head.append(style);
document.body.insertAdjacentHTML("beforeend", `
  <p id="cinema-arrived" class="sr-only" role="status"></p>
  <dialog id="cinema" aria-labelledby="cinema-title">
    <section id="cinema-list">
      <header>
        <h2 id="cinema-title">Cinema</h2>
        <button type="button" data-close autofocus>Close</button>
      </header>
      <div class="films">
        <button type="button" data-film="belur">
          <img alt="" width="720" height="324" loading="lazy" src="cinema/belur-cover.jpg">
          <span>Belur <small>20 s</small></span>
          <small>From the temple to the world map</small>
        </button>
        <button type="button" data-film="port-vila">
          <img alt="" width="720" height="324" loading="lazy" src="cinema/port-vila-cover.jpg">
          <span>Port Vila <small>24 s</small></span>
          <small>From orbit to the cathedral in Vanuatu</small>
        </button>
      </div>
      <button type="button" id="cinema-return" hidden>Return to previous map view</button>
      <p id="cinema-filter" hidden>Your filters will still apply when the map opens.</p>
      <details>
        <summary>Film descriptions and credits</summary>
        <p><b>Belur.</b> Carved elephants line the wall of Chennakesava Temple in Karnataka, India. The view widens across the courtyard and rises through clouds. Lights appear on a globe.</p>
        <p><b>Port Vila.</b> The view descends across the Pacific to Efate, then down to the streets of Port Vila. Photographs of the Cathédrale du Sacré-Cœur show the exterior in February 2011 and the interior in July 2013.</p>
        <p>Both films have original instrumental music and no speech. The lights represent places of worship recorded in OpenStreetMap on 1 September 2026. Coverage varies. The lights do not measure attendance or historical change. The films exclude New Zealand records.</p>
        <p>Belur photographs by <a href="https://commons.wikimedia.org/wiki/File:A_Close_up_of_decorative_moulding_frieze_on_outer_wall_of_mandapa,_Chennakeshava_Temple,_Belur,_Karnataka.jpg">Shashank Mehendale</a> and <a href="https://commons.wikimedia.org/wiki/File:Channakeshava_Temple,_Belur_2026.jpg">Basavaraj M</a> (<a href="https://creativecommons.org/licenses/by-sa/4.0/">CC BY-SA 4.0</a>). Port Vila photographs by <a href="https://commons.wikimedia.org/wiki/File:Port-Vila_cath_Sacre_Coeur.JPG">Gérard Janot</a> and <a href="https://commons.wikimedia.org/wiki/File:PortVilaCathedral.jpg">Torbenbrinker</a> (<a href="https://creativecommons.org/licenses/by-sa/3.0/">CC BY-SA 3.0</a>). We cropped and colour graded the photographs from Wikimedia Commons.</p>
        <p><a href="https://science.nasa.gov/earth/earth-observatory/blue-marble-next-generation/base-topography/">NASA Blue Marble</a> with simulated lighting and animated clouds adapted from <a href="https://www.solarsystemscope.com/textures/">Solar System Scope</a> (<a href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a>). Map data © <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a> (ODbL).</p>
        <p>Films and cover frames © Places of Worship project, <a href="https://creativecommons.org/licenses/by-sa/4.0/">CC BY-SA 4.0</a>.</p>
      </details>
    </section>
    <section id="cinema-screen" hidden>
      <header>
        <button type="button" id="cinema-back">‹ Films</button>
        <button type="button" id="cinema-skip"></button>
        <button type="button" data-close>Close</button>
      </header>
      <video playsinline controls disablepictureinpicture preload="none"></video>
      <p role="status"></p>
    </section>
  </dialog>
`);

export function openCinema() {
  document.getElementById("cinema-filter").hidden = !document.querySelector("#filters-clear:not([hidden])");
  dialog.showModal();
  dialog.scrollTop = 0;
  document.getElementById("cinema-arrived").textContent = "";
}

const dialog = document.getElementById("cinema");
const list = document.getElementById("cinema-list");
const screen = document.getElementById("cinema-screen");
const back = document.getElementById("cinema-back");
const skip = document.getElementById("cinema-skip");
const status = screen.querySelector('[role="status"]');
const video = screen.querySelector("video");
let selected = null;
let leaving = false;
// Keep only the previous camera in memory for this page.
let previous;
const restore = document.getElementById("cinema-return");
restore.addEventListener("click", () => {
  map.jumpTo(previous);
  previous = null;
  restore.hidden = true;
  dialog.close();
  map.getCanvas().focus({ preventScroll: true });
});

function stop() {
  video.controls = true;
  screen.querySelector("header").style.visibility = "";
  selected = null;
  video.pause();
  video.removeAttribute("src");
  video.load();
  screen.hidden = true;
  list.hidden = false;
  dialog.setAttribute("aria-labelledby", "cinema-title");
  dialog.removeAttribute("aria-label");
  status.textContent = "";
}
function failed() {
  if (selected && !leaving) status.textContent = "The film could not play. Try again or go directly to the map.";
}
for (const choice of list.querySelectorAll("[data-film]")) {
  choice.addEventListener("click", () => {
    selected = choice;
    const belur = choice.dataset.film === "belur";
    const name = belur ? "Belur" : "Port Vila";
    list.hidden = true;
    screen.hidden = false;
    dialog.removeAttribute("aria-labelledby");
    dialog.setAttribute("aria-label", name);
    video.setAttribute("aria-label", name);
    skip.textContent = belur ? "Explore the world map" : "Explore Port Vila";
    video.src = "cinema/" + choice.dataset.film + ".mp4";
    video.play().catch(error => {
      if (error.name !== "AbortError" && video.error) failed();
    });
    dialog.scrollTop = 0;
    back.focus();
  });
}

function arrive() {
  if (!selected || leaving) return;
  leaving = true;
  video.pause();
  previous = { center: map.getCenter(), zoom: map.getZoom(), pitch: map.getPitch(), bearing: map.getBearing() };
  restore.hidden = false;
  video.controls = false;
  screen.querySelector("header").style.visibility = "hidden";
  const explore = document.querySelector('#start-menu[aria-expanded="true"]');
  if (explore) explore.click();
  if (document.fullscreenElement === video) document.exitFullscreen().catch(() => {});
  if (video.webkitDisplayingFullscreen) video.webkitExitFullscreen?.();
  const width = Math.max(1, Math.min(video.clientWidth, video.clientHeight * 1920 / 864));
  const centre = [168.315158, -17.734645];
  // The street sequence uses a 1920-pixel wide viewport at zoom 15.68.
  const vila = selected.dataset.film === "port-vila";
  const zoom = vila ? 15.68 + Math.log2(width / 1920) : Math.log2(width / 512);
  map.jumpTo({
    center: vila ? centre : [105, 21],
    zoom: Math.max(map.getMinZoom(), zoom), bearing: 0, pitch: 0
  });
  // Wait for the new camera, but release the viewer even when tiles fail.
  const timer = setTimeout(reveal, 1600);
  map.once("idle", reveal);
  function reveal() {
    clearTimeout(timer);
    map.off("idle", reveal);
    if (vila) markCathedral(centre);
    fadeToMap(vila);
  }
}

function markCathedral(centre) {
  const ring = document.createElement("div");
  ring.className = "cinema-arrival";
  ring.setAttribute("aria-hidden", "true");
  const marker = new maplibregl.Marker({ element: ring }).setLngLat(centre).addTo(map);
  const timer = setTimeout(remove, 5800);
  map.once("movestart", remove);
  function remove() {
    clearTimeout(timer);
    map.off("movestart", remove);
    marker.remove();
  }
}

function fadeToMap(vila) {
  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const fade = dialog.animate([{ opacity: 1 }, { opacity: 0 }], {
    duration: reduced ? 0 : 850, fill: "forwards"
  });
  fade.onfinish = () => {
    dialog.close();
    fade.cancel();
    document.getElementById("cinema-arrived").textContent = vila
      ? "Port Vila. Map centred on the Cathédrale du Sacré-Cœur." : "World map.";
    map.getCanvas().focus({ preventScroll: true });
  };
}
video.addEventListener("ended", () => { if (video.ended) arrive(); });
video.addEventListener("error", failed);
skip.addEventListener("click", arrive);
back.addEventListener("click", () => {
  if (leaving) return;
  const choice = selected;
  stop();
  choice.focus();
});
for (const button of dialog.querySelectorAll("[data-close]")) {
  button.addEventListener("click", () => { if (!leaving) dialog.close(); });
}
// Escape closes only the film, leaving the underlying map untouched.
dialog.addEventListener("keydown", event => event.stopPropagation());
dialog.addEventListener("click", event => event.stopPropagation());
dialog.addEventListener("cancel", event => { if (leaving) event.preventDefault(); });
dialog.addEventListener("close", () => {
  stop();
  leaving = false;
});
