// Loaded only on request. The markup is static and contains no map data.
const map = window.map;
const filmsNZ = "https://pub-7ea3480b1cda47698311dce4dbab438c.r2.dev/cinema/20261216-a/";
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
#cinema-list { width: min(92%, 1170px); padding: max(22px, env(safe-area-inset-top)) 0 max(16px, env(safe-area-inset-bottom)); }
#cinema h2 { font: 400 clamp(32px, 4.2vw, 62px)/1.1 Georgia, serif; margin: 0; }
#cinema .films { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 28px 22px; margin: 28px 0; }
#cinema .films button { text-align: left; padding: 0; align-self: start; }
#cinema img { display: block; width: 100%; aspect-ratio: 20/9; height: auto; object-fit: cover; background: #181a1a; }
#cinema .films span { display: flex; justify-content: space-between; align-items: center; font: 400 clamp(22px, 2.1vw, 30px) Georgia, serif; margin: 9px 0 2px; gap: 6px; }
#cinema small { font: 15px/1.45 var(--font); color: #c4c6c4; }
#cinema-list header { position: sticky; top: env(safe-area-inset-top, 0px); z-index: 1; background: #070808; padding: 6px env(safe-area-inset-right) 6px env(safe-area-inset-left); }
#cinema .films span small { flex: none; font-variant-numeric: tabular-nums; }
#cinema .films span small::before { content: "▶  "; font-size: 11px; }
#cinema details { max-width: 75ch; color: #c4c6c4; font-size: 15px; }
#cinema a { color: inherit; text-underline-offset: 3px; }
#cinema summary { line-height: 44px; }
#cinema [hidden] { display: none !important; }
#cinema-title small { white-space: nowrap; }
#cinema-undo {
  position: fixed; left: 50%; transform: translateX(-50%); bottom: max(22%, 92px);
  z-index: 10; border: 1px solid #ffffff66; border-radius: 24px; padding: 0 18px;
  min-height: 44px; width: max-content; max-width: 85vw; background: #101312;
  color: #fff; font: 15px/1.4 var(--font); cursor: pointer;
}
#cinema-undo:focus-visible { outline: 3px solid white; outline-offset: 2px; }
#cinema-credits { margin-left: auto; }
#cinema details, #cinema .films button { scroll-margin-top: 84px; }
#cinema-return { text-decoration: underline; text-underline-offset: 4px; }
@media (max-width: 410px) {
  #cinema-list header button { padding: 0 5px; font-size: 14px; }
  #cinema-title small { display: block; font-size: 13px; }
}
@media (hover: hover) {
#cinema button:hover, #cinema summary:hover, #cinema a:hover { color: white; text-decoration: underline; text-underline-offset: 5px; }
}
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
@media (max-width: 960px) {
  #cinema .films { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}
@media (max-width: 580px) {
  #cinema .films { grid-template-columns: 1fr; margin: 20px 0; }
  #cinema .films span { margin: 6px 0 0; }
}
@media (max-width: 410px) {
  #cinema-screen button { font-size: 14px; padding: 0 6px; }
}
`;
document.head.append(style);
document.body.insertAdjacentHTML("beforeend", `
  <button type="button" id="cinema-undo" hidden>Return to previous map view</button>
  <p id="cinema-arrived" class="sr-only" role="status"></p>
  <dialog id="cinema" aria-labelledby="cinema-title">
    <section id="cinema-list">
      <header>
        <h2 id="cinema-title">Cinema <small>6 films</small></h2>
        <button type="button" id="cinema-credits" aria-label="Film descriptions and credits">Credits</button>
        <button type="button" data-close autofocus>Close</button>
      </header>
      <button type="button" id="cinema-return" hidden>Return to previous map view</button>
      <div class="films">
        <button type="button" data-film="belur">
          <img alt="" width="720" height="324" loading="lazy" src="cinema/belur-cover.jpg">
          <span>Belur <small>0:20</small></span>
          <small>India · From the temple to the world map</small>
        </button>
        <button type="button" data-film="port-vila">
          <img alt="" width="720" height="324" loading="lazy" src="cinema/port-vila-cover.jpg">
          <span>Port Vila <small>0:24</small></span>
          <small>Vanuatu · From orbit to the cathedral</small>
        </button>
        <button type="button" data-film="kohekohe">
          <img alt="" width="720" height="324" loading="lazy" src="${filmsNZ}kohekohe-cover.jpg">
          <span>Kohekohe <small>1:15</small></span>
          <small>Āwhitu Peninsula · A church becomes a home</small>
        </button>
        <button type="button" data-film="knox">
          <img alt="" width="720" height="324" loading="lazy" src="${filmsNZ}knox-cover.jpg">
          <span>Knox Church <small>1:00</small></span>
          <small>Christchurch · Rebuilding after the earthquake</small>
        </button>
        <button type="button" data-film="al-noor">
          <img alt="" width="720" height="324" loading="lazy" src="${filmsNZ}al-noor-cover.jpg">
          <span>Masjid Al Noor <small>1:01</small></span>
          <small>Christchurch · Two sides of a window</small>
        </button>
        <button type="button" data-film="linwood">
          <img alt="" width="720" height="324" loading="lazy" src="${filmsNZ}linwood-cover.jpg">
          <span>Linwood Islamic Centre <small>0:57</small></span>
          <small>Christchurch · The former prayer hall</small>
        </button>
      </div>
      <p id="cinema-filter" hidden>Your filters will still apply when the map opens.</p>
      <details>
        <summary>Film descriptions and credits</summary>
        <p>Kohekohe, Masjid Al Noor and Linwood Islamic Centre, including their cover images, are shown by permission. Please contact the respective rights holders about reuse. The open licence below excludes these three films and covers.</p>
        <p>Belur, Port Vila and Knox Church films and cover frames © Places of Worship project, <a href="https://creativecommons.org/licenses/by-sa/4.0/">CC BY-SA 4.0</a>.</p>
        <p><b>Belur.</b> Carved elephants line the wall of Chennakesava Temple in Karnataka, India. The view widens across the courtyard and rises through clouds. Lights appear on a globe.</p>
        <p><b>Port Vila.</b> The view descends across the Pacific to Efate, then down to the streets of Port Vila. Photographs of the Cathédrale du Sacré-Cœur show the exterior in February 2011 and the interior in July 2013.</p>
        <p>Belur and Port Vila have original instrumental music and no speech. The lights represent places of worship recorded in OpenStreetMap on 1 September 2026. Coverage varies. The lights do not measure attendance or historical change. The globe in those two films excludes New Zealand records.</p>
        <p>Belur photographs by <a href="https://commons.wikimedia.org/wiki/File:A_Close_up_of_decorative_moulding_frieze_on_outer_wall_of_mandapa,_Chennakeshava_Temple,_Belur,_Karnataka.jpg">Shashank Mehendale</a> and <a href="https://commons.wikimedia.org/wiki/File:Channakeshava_Temple,_Belur_2026.jpg">Basavaraj M</a> (<a href="https://creativecommons.org/licenses/by-sa/4.0/">CC BY-SA 4.0</a>). Port Vila photographs by <a href="https://commons.wikimedia.org/wiki/File:Port-Vila_cath_Sacre_Coeur.JPG">Gérard Janot</a> and <a href="https://commons.wikimedia.org/wiki/File:PortVilaCathedral.jpg">Torbenbrinker</a> (<a href="https://creativecommons.org/licenses/by-sa/3.0/">CC BY-SA 3.0</a>). We cropped and colour graded the photographs from Wikimedia Commons.</p>
        <p><a href="https://science.nasa.gov/earth/earth-observatory/blue-marble-next-generation/base-topography/">NASA Blue Marble</a> with simulated lighting and animated clouds adapted from <a href="https://www.solarsystemscope.com/textures/">Solar System Scope</a> (<a href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a>). Map data © <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a> (ODbL).</p>
        <p><b>Kohekohe.</b> The plaque dates Presbyterian worship to 1886–1976. The former owner recalls local Christians gathering at Easter years later. Photographs from a separate gathering in February 2019 show a paper map and handwritten flags. The group lost access in 2021. The building later became a home. The closing view predates the sale. Photographs and footage from the former owner’s collection, used by permission.</p>
        <p><b>Knox Church.</b> Three gables mark the building before the 2011 earthquake. The roof survived the collapse of the wall behind the organ. Photographs show the rebuilding, copper cladding and restored interior. Kohekohe and Knox Church have original instrumental scores. The four New Zealand films have no speech.</p>
        <p>Knox photographs from Wikimedia Commons, cropped, aligned, colour graded and sequenced. The cover uses Bernard Spragg’s September 2014 photograph (CC0). The project licence covers the adaptation. Each source retains its licence.</p>
        <ul>
          <li>Juan-Carlos Fernandez, <a href="https://commons.wikimedia.org/wiki/File:Dark_Night_-_Knox_Church_2008.jpg">June 2008</a> · <a href="https://creativecommons.org/licenses/by-sa/2.0/">CC BY-SA 2.0</a></li>
          <li>ProtoKiwi, <a href="https://commons.wikimedia.org/wiki/File:Knox_Church_damaged_in_2011_Christchurch_earthquake.jpg">February 2011</a> · <a href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a></li>
          <li>Schwede66, <a href="https://commons.wikimedia.org/wiki/File:Knox_Church,_Aug_2011.jpg">August 2011</a> · <a href="https://creativecommons.org/licenses/by-sa/3.0/">CC BY-SA 3.0</a></li>
          <li>Jocelyn Kinghorn, <a href="https://commons.wikimedia.org/wiki/File:Wonderful_Beams_(13961352135).jpg">April 2014</a> · <a href="https://creativecommons.org/licenses/by-sa/2.0/">CC BY-SA 2.0</a></li>
          <li>Bernard Spragg, <a href="https://commons.wikimedia.org/wiki/File:Copper_coated._Knox_Church._Christchurch._(15285609332).jpg">September 2014</a> · <a href="https://creativecommons.org/publicdomain/zero/1.0/">CC0</a></li>
          <li>GButtersnaps, <a href="https://commons.wikimedia.org/wiki/File:Knox_Church_Christchurch_02.jpg">organ</a> and <a href="https://commons.wikimedia.org/wiki/File:Knox_Church_Christchurch_01.jpg">window</a>, May 2026 · <a href="https://creativecommons.org/licenses/by-sa/4.0/">CC BY-SA 4.0</a></li>
        </ul>
        <p><b>Masjid Al Noor.</b> A crescent rises above a gold dome. Daylight passes through the patterned glass between the courtyard and the prayer hall.</p>
        <p><b>Linwood Islamic Centre.</b> Light filters through curtains onto the carpet in the former prayer hall. The building in the photographs was demolished in 2023.</p>
        <p>Photographs of both mosques © <a href="https://www.sarahrowlands.co.nz/places-of-faith">Sarah Rowlands Photography, Places of Faith</a>. The films use cropped photographs and synthesised ambient sound. All four New Zealand films begin with a simulated flight.</p>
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
  hideUndo();
  document.getElementById("cinema-filter").hidden = !document.querySelector("#filters-clear:not([hidden])");
  dialog.showModal();
  dialog.scrollTop = 0;
  document.getElementById("cinema-arrived").textContent = "";
}

const dialog = document.getElementById("cinema");
const list = document.getElementById("cinema-list");
const screen = document.getElementById("cinema-screen");
const credits = list.querySelector("details");
// A cached map can predate the policy allowing video from the media host.
const policy = document.querySelector('meta[http-equiv="Content-Security-Policy" i]')?.content;
if (policy && !policy.split(";").some(rule =>
  rule.trim().startsWith("media-src ") && rule.includes(new URL("../", filmsNZ).href))) {
  for (const img of list.querySelectorAll(".films img")) {
    if (img.src.startsWith(filmsNZ)) img.closest("button").remove();
  }
  list.querySelector("#cinema-title small").textContent = "2 films";
  const notice = document.createElement("p");
  notice.textContent = "Reload the map while online to see four more films from New Zealand.";
  credits.before(notice);
}
document.getElementById("cinema-credits").addEventListener("click", () => {
  credits.open = true;
  credits.querySelector("summary").focus({ preventScroll: true });
  credits.scrollIntoView({ block: "start" });
});
const back = document.getElementById("cinema-back");
const skip = document.getElementById("cinema-skip");
const status = screen.querySelector('[role="status"]');
const video = screen.querySelector("video");
let selected = null;
let leaving = false;
// A resize fires movement events even when the camera stays put.
function cameraPosition() {
  const { lng, lat } = map.getCenter();
  return [lng, lat, map.getZoom(), map.getPitch(), map.getBearing()];
}
let previous;
let arrivalPosition;
let arrivalWidth;
let arrivalHeight;
function rememberArrival() {
  arrivalPosition = cameraPosition();
  arrivalWidth = map.getCanvas().width;
  arrivalHeight = map.getCanvas().height;
}
const restore = document.getElementById("cinema-return");
const undo = document.getElementById("cinema-undo");
let undoTimer;
function hideUndo() {
  clearTimeout(undoTimer);
  undo.hidden = true;
}
function returnToMap() {
  if (!previous) return;
  hideUndo();
  map.jumpTo(previous);
  previous = null;
  restore.hidden = true;
  if (dialog.open) dialog.close();
  map.getCanvas().focus({ preventScroll: true });
}
restore.addEventListener("click", returnToMap);
undo.addEventListener("click", returnToMap);
undo.addEventListener("focus", () => clearTimeout(undoTimer));
undo.addEventListener("blur", hideUndo);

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
// Use regional views for the New Zealand films. No individual site marker.
const city = { label: "Christchurch", center: [172.63, -43.53], zoom: 10 };
const destinations = {
  belur: { label: "the world map", center: [105, 21] },
  "port-vila": { label: "Port Vila", center: [168.315158, -17.734645] },
  kohekohe: { label: "Āwhitu Peninsula", center: [174.63, -37.13], zoom: 9 },
  knox: city, "al-noor": city, linwood: city
};
for (const choice of list.querySelectorAll("[data-film]")) {
  choice.addEventListener("click", () => {
    selected = choice;
    const id = choice.dataset.film;
    const name = choice.querySelector("span").firstChild.textContent.trim();
    list.hidden = true;
    screen.hidden = false;
    dialog.removeAttribute("aria-labelledby");
    dialog.setAttribute("aria-label", name);
    video.setAttribute("aria-label", name);
    skip.textContent = "Explore " + destinations[id].label;
    const compact = destinations[id].zoom && (matchMedia("(max-width: 650px)").matches || navigator.connection?.saveData);
    video.src = (destinations[id].zoom ? filmsNZ : "cinema/") + id + (compact ? "-small" : "") + ".mp4";
    video.play().catch(error => {
      if (error.name !== "AbortError" && error.name !== "NotAllowedError" && selected === choice) failed();
    });
    dialog.scrollTop = 0;
    back.focus();
  });
}

function arrive() {
  if (!selected || leaving) return;
  leaving = true;
  video.pause();
  previous ??= { center: map.getCenter(), zoom: map.getZoom(), pitch: map.getPitch(), bearing: map.getBearing() };
  restore.hidden = false;
  video.controls = false;
  screen.querySelector("header").style.visibility = "hidden";
  const explore = document.querySelector('#start-menu[aria-expanded="true"]');
  if (explore) explore.click();
  if (document.fullscreenElement === video) document.exitFullscreen().catch(() => {});
  if (video.webkitDisplayingFullscreen) video.webkitExitFullscreen?.();
  const width = Math.max(1, Math.min(video.clientWidth, video.clientHeight * 1920 / 864));
  const destination = destinations[selected.dataset.film];
  // The street sequence uses a 1920-pixel wide viewport at zoom 15.68.
  const vila = selected.dataset.film === "port-vila";
  const zoom = destination.zoom ?? (vila ? 15.68 + Math.log2(width / 1920) : Math.log2(width / 512));
  map.jumpTo({
    center: destination.center,
    zoom: Math.max(map.getMinZoom(), zoom), bearing: 0, pitch: 0
  });
  // Wait for the new camera, but release the viewer even when tiles fail.
  const timer = setTimeout(reveal, 1600);
  map.once("idle", reveal);
  function reveal() {
    clearTimeout(timer);
    map.off("idle", reveal);
    if (vila) markCathedral(destination.center);
    fadeToMap(vila ? "Port Vila. Map centred on the Cathédrale du Sacré-Cœur."
      : destination.zoom ? "Map centred on " + destination.label + "." : "World map.");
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

function fadeToMap(announcement) {
  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const fade = dialog.animate([{ opacity: 1 }, { opacity: 0 }], {
    duration: reduced ? 0 : 850, fill: "forwards"
  });
  fade.onfinish = () => {
    dialog.close();
    leaving = false;
    fade.cancel();
    rememberArrival();
    undo.hidden = false;
    undoTimer = setTimeout(hideUndo, 9500);
    document.getElementById("cinema-arrived").textContent = announcement + " Use the return button or reopen Cinema to return to the previous map view.";
    map.getCanvas().focus({ preventScroll: true });
  };
}
video.addEventListener("ended", () => { if (video.ended) arrive(); });
video.addEventListener("error", failed);
video.addEventListener("playing", () => { status.textContent = ""; });
// Consecutive films share the starting view until the visitor moves the map.
map.on("move", () => {
  if (leaving || !previous) return;
  // At world zoom a changed viewport can also shift the centre.
  const canvas = map.getCanvas();
  if (canvas.width !== arrivalWidth || canvas.height !== arrivalHeight) {
    rememberArrival();
    return;
  }
  if (cameraPosition().some((v, i) => Math.abs(v - arrivalPosition[i]) > 1e-7)) {
    previous = null;
    restore.hidden = true;
    hideUndo();
  }
});
skip.addEventListener("click", arrive);
back.addEventListener("click", () => {
  if (leaving) return;
  const choice = selected;
  stop();
  choice.focus();
  choice.scrollIntoView({block: "center"});
});
for (const button of dialog.querySelectorAll("[data-close]")) {
  button.addEventListener("click", () => { if (!leaving) dialog.close(); });
}
// Escape closes Cinema without changing the map.
dialog.addEventListener("keydown", event => event.stopPropagation());
dialog.addEventListener("click", event => event.stopPropagation());
dialog.addEventListener("cancel", event => { if (leaving) event.preventDefault(); });
dialog.addEventListener("close", () => {
  stop();
  leaving = false;
});
