// Loaded only on request. The markup is static and contains no map data.
import { places, connectPlaces, identify, savedPlace } from "./control.js?v=20261216aa";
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
#cinema .film { display:flex; flex-direction:column; min-width:0; }
#cinema .film > button[data-film] { width:100%; flex:1; display:flex; flex-direction:column; }
#cinema .film span { width:100%; }
#cinema .film .watch, #cinema .film .explore {
  display:flex; align-items:center; justify-content:center; width:49%; min-height:44px;
  font:600 14px var(--font); border-radius:6px; box-sizing:border-box;
}
#cinema .film .watch { margin: auto 0 0; background:#f5f2e9; color:#151616; gap:8px; }
#cinema .watch::before { content:""; border-block:5px solid transparent; border-left:8px solid currentColor; }
#cinema .film button > small { padding-bottom:14px; }
#cinema .film .explore { margin:-44px 0 0 auto; border:1px solid #86744f; color:#ffdb92; position:relative; }
#cinema .film .explore:hover { background:#312a1c; }
#cinema .film button[data-film]:hover .watch { background:#ffda92; }
#cinema .film button[data-film]:focus-visible { outline-offset:4px; }
#cinema .film button[data-film]:hover { text-decoration:none; }
#cinema .film button[data-film] > span:first-of-type { font-size:clamp(21px,2vw,28px); }
#film-area {
  position:fixed; inset:calc(var(--safe-top,0px) + 128px) auto auto max(12px,var(--safe-left,0px));
  background:#fffefa; color:#1d2221; box-shadow:0 3px 24px #0003; border-radius:12px;
  width:min(420px,44vw); max-height:calc(100dvh - 278px - var(--safe-top, 0px) - var(--safe-bottom, 0px)); overflow:auto;
  padding:16px; box-sizing:border-box; z-index:11; font:15px/1.45 var(--font);
}
#film-area a { color:inherit; }
#film-area .film-record { display:inline-flex; min-height:44px; align-items:center; }

#film-area h2 { margin:0 38px 6px 0; overflow-wrap:anywhere; font:normal 24px/1.16 Georgia,serif; }
#film-area button:focus-visible, #film-area a:focus-visible { outline:2px solid #684404; outline-offset:1px; }
#film-area button { background:none; color:inherit; border:0; cursor:pointer; min-height:44px; font:inherit; }
#film-area > button:first-child { position:sticky; top:0; background:#fffefa; border-radius:50%; float:right; width:44px; font-size:24px; margin:-10px -10px 0 4px; }
#film-area > button:last-child { padding:0; margin-left:4px; text-decoration:underline; text-underline-offset:3px; }
#film-area .film-history { padding:0; font-weight:600; text-decoration:underline; }
#film-reader { width:min(540px,92vw); max-height:90dvh; padding:20px; box-sizing:border-box; color:#1d2221; background:#fffefa; font:16px/1.5 var(--font); border:none; border-radius:12px; }
#film-reader::backdrop { background:#0008; }
#film-reader h2 { font:normal 24px/1.2 Georgia,serif; margin:0 68px 14px 0; }
#film-reader button { float:right; min-height:44px; font:inherit; padding:0 12px; color:white; background:#121413; border:none; border-radius:8px; cursor:pointer; }
#film-reader a { color:inherit; }
#film-reader p { margin:12px 0; }

#film-nav:not([hidden]) {
  position:fixed; z-index:20; display:flex; gap:1px; left:50%; transform:translateX(-50%);
  top:calc(var(--safe-top, 0px) + 68px); box-shadow:0 2px 10px #0002; border-radius:24px;
}
#film-nav button:not([hidden]) {
  position:static; transform:none; border:none; border-radius:0 24px 24px 0; min-height:44px;
  font:500 14px var(--font); background:#121413; color:white; padding:0 15px; cursor:pointer;
}
#film-nav button:first-child { border-radius:24px 0 0 24px; color:#ffdb92; }
#film-nav button:focus-visible { outline:2px solid #ffdb92; outline-offset:-4px; }
body.world-map:has(#film-nav:not([hidden])) :is(#onboard, .cinema-control) { visibility:hidden; }
body.world-map:has(#film-area:not([hidden])) #corner-refresh { visibility:hidden; }
body.world-map:has(#film-nav:not([hidden])) .cinema-control { display:none; }
/* Keep the attribution disc in the gap between the notes and the phone toolbar. */
body.world-map:has(#film-area:not([hidden])) .map-chrome .maplibregl-ctrl-attrib { visibility:visible; }
@media (max-width:700px), (max-height:480px) {
  body.world-map:has(#film-area:not([hidden])) .map-chrome .maplibregl-ctrl-bottom-right {
    bottom:calc(var(--bar-clear,80px) + 6px);
  }
  body.world-map:has(.maplibregl-ctrl-attrib.maplibregl-compact-show) #film-area { visibility:hidden; }
}
@media (max-width:700px) and (min-height:481px) {
  #film-area {
    inset:auto 12px calc(134px + var(--safe-bottom,0px)) 12px;
    width:calc(100vw - 24px);
    max-height:max(144px,calc(50dvh - 149px - var(--safe-bottom,0px)));
    padding:12px 14px; font-size:14px;
  }
}
@media (max-height:480px) {
  #film-nav:not([hidden]) { left:auto; right:calc(64px + var(--safe-right,0px)); transform:none; }
  #film-area {
    inset:calc(64px + var(--safe-top,0px)) auto auto max(12px,var(--safe-left,0px));
    max-height:calc(100dvh - 198px - var(--safe-top,0px) - var(--safe-bottom,0px));
  }
}
@media (max-height:480px) and (max-width:700px) {
  #film-nav button:not([hidden]) { padding-inline:7px; font-size:12px; }
  #film-area { padding:10px; width:42vw; }
}
@media (max-height:480px) {
  #film-area h2 { font-size:19px; }
}
#film-nav { width:max-content; white-space:nowrap; }
#film-evidence {
  width:min(430px,90vw); max-height:88dvh; box-sizing:border-box; border:none; border-radius:12px;
  padding:20px; font:15px/1.45 var(--font); color:#222; background:#fffdf7;
}
#film-evidence::backdrop { background:#0008; }
#film-evidence h2 { font:26px/1.1 Georgia,serif; max-width:75%; margin:6px 0 14px; }
#film-evidence button { background:#151616; color:#fff; min-height:44px; font:inherit; padding:0 14px; border:0; border-radius:5px; cursor:pointer; }
#film-evidence [type="submit"] { float:right; }
#film-evidence a { color:inherit; }
#film-evidence textarea:not([hidden]) { display:block; width:100%; font:16px/1.4 var(--font); box-sizing:border-box; margin-top:8px; }
@media (max-width:410px) { #film-nav button:not([hidden]) { padding-inline:10px; font-size:13px; } }
.film-pin {
  cursor:pointer; pointer-events:auto; font:600 13px var(--font); background:#111; color:#ffda92;
  min-height:44px; min-width:44px; border:2px solid white; border-radius:26px;
  box-shadow:0 2px 9px #0004; z-index:1;
}
.film-pin[hidden] { display:none; }
.film-pin.place { padding:0 12px; }
@media (min-width:701px) and (max-width:1040px), (max-height:480px) {
  body:has(#film-area:not([hidden])) .film-pin.place { font-size:0; padding:0; }
  body:has(#film-area:not([hidden])) .film-pin.place::before { content:"Film"; font:600 13px var(--font); }
  body:has(#film-area:not([hidden])) .film-pin.area { visibility:hidden; }
  #film-area { max-width:calc(50vw - 40px); }
}
@media (max-width:550px) and (max-height:480px) {
  #film-area { width:calc(100vw - 68px); max-width:none; left:12px; top:124px; max-height:calc(100dvh - 188px); }
  #film-nav:not([hidden]) { right:auto; left:12px; }
  body:has(#film-area:not([hidden])) .film-pin { visibility:hidden; }
}
.film-pin.place::after { content:""; position:absolute; left:calc(50% - 7px); bottom:-9px; border:7px solid transparent; border-top-color:#111; border-bottom:0; }
.film-pin.area { padding:0 14px; border-style:dashed; max-width:66vw; }
.film-pin:focus-visible { outline:3px solid #996614; outline-offset:3px; }
body.world-map .film-actions { display:flex; align-items:center; gap:6px; flex-wrap:wrap; margin:4px 0; }
body.world-map .film-actions a { display:inline-flex; align-items:center; min-height:44px; color:inherit; text-underline-offset:3px; font:13px var(--font); }
#film-area .film-actions button[data-watch] {
  font:600 14px var(--font); min-height:44px; padding:0 11px; background:#ffdb92; color:#101111;
  border:none; border-radius:6px; cursor:pointer;
}
#cinema .film button .film-id { color:#b1b5b4; font:13px/1.45 var(--font); margin:-9px 0 12px; padding:0; }
@media(max-width:700px) {
  body.world-map .film-actions a { font-size:12px; }
  #film-area .film-actions button[data-watch] { padding:0 7px; font-size:13px; }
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
#cinema .films span small::before { content: none; }
#cinema details { max-width: 75ch; color: #c4c6c4; font-size: 15px; }
#cinema a { color: inherit; text-underline-offset: 3px; }
#cinema summary { line-height: 44px; }
#cinema [hidden] { display: none; }
#cinema-title small { white-space: nowrap; }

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
  <nav id="film-nav" aria-label="Cinema" hidden><button id="film-list" type="button">‹ Films</button><button type="button" id="cinema-undo">Return to previous view</button></nav>
  <p id="cinema-arrived" class="sr-only" role="status"></p>
  <section hidden id="film-area" aria-labelledby="film-area-title"></section>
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
  undo.hidden = true;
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
// Place identity is independent of the film slug, map feature and camera.
const byFilm = new Map();
for (const [key, place] of Object.entries(places)) {
  for (const film of place.films) byFilm.set(film, {key,...place});
}
let marker;
let checkZoom;
function removePin() {
  if (checkZoom) map.off("zoom", checkZoom);
  checkZoom = null;
  marker?.remove();
  marker = null;
}
function placeUrl(key) {
  return location.pathname + "#cinema=" + key;
}
function placeActions(id, container) {
  const { key, place, films } = byFilm.get(id);
  const actions = document.createElement("div");
  actions.className = "film-actions";
  const link = document.createElement("a");
  link.href = placeUrl(key);
  link.textContent = "Cinema ID · " + key;
  link.setAttribute("aria-label", place + " · " + link.textContent + " · Open in a new tab");
  link.target = "_blank";
  link.rel = "noopener";
  actions.append(link);
  for (const film of films) {
    const watch = document.createElement("button");
    watch.type = "button";
    watch.textContent = "▶ Watch film";
    watch.dataset.watch = film;
    watch.setAttribute("aria-label", "Watch film · " + place);
    watch.onclick = () => {
      openCinema();
      list.querySelector('[data-film="'+film+'"]').click();
    };
    actions.append(watch);
  }
  container.append(actions);
}
function pinPlace(id, destination) {
  removePin();
  const {key, place, precision} = byFilm.get(id);
  const button = document.createElement("button");
  button.type = "button";
  button.className = "film-pin " + precision;
  button.dataset.placeId = key;
  button.title = place + " · " + key;
  button.setAttribute("aria-label", "Open " + button.title + (precision==="area" ? " · Area only" : ""));
  if (precision === "area") {
    // An area label has no point or stem. It must never identify a building.
    button.textContent = "Area only · " + destination.label;
    button.setAttribute("aria-label", button.textContent + " · Open notes for " + place);
    checkZoom = () => { button.hidden = map.getZoom() > destination.zoom + 0.5; };
    map.on("zoom", checkZoom);
    checkZoom();
  } else {
    button.textContent = "Film notes";
    button.setAttribute("aria-label", "Film notes · " + button.title);
  }
  button.onclick = e => {
    e.stopPropagation();
    explorePlace(key);
  };
  marker = new maplibregl.Marker({element:button,anchor:precision==="area"?"center":"bottom",
    offset:precision==="area"?[0,-40]:[0,-12]}).setLngLat(destination.center).addTo(map);
}
let nextRoute;
export function explorePlace(key, current = () => true) {
  if (leaving) {
    nextRoute = () => { if (current()) explorePlace(key, current); };
    return;
  }
  if (!Object.hasOwn(places,key)) return;
  const {films} = places[key];
  if (!list.querySelector('[data-film="' + films[0] + '"]')) return openCinema();
  return arrive(films[0], true);
}
// Only the map reference travels to the contribution page.
function mapUrl(place) {
  const [lng, lat] = place.center;
  return location.pathname + "#map=" + [place.zoom, lat, lng].join("/") +
    (place.way ? "&place=way/" + place.way : "");
}
const draft = document.createElement("dialog");
draft.id = "film-evidence";
draft.setAttribute("aria-labelledby","draft-title");
draft.innerHTML = `<form method="dialog">
  <button type="submit">Close</button>
  <h2 id="draft-title">Contribute dated evidence</h2>
  <p class="about"></p>
  <label>When did the community meet? Please include your source.
    <textarea autocomplete="off" rows="4" placeholder="A date or period, what happened and how you know"></textarea>
  </label>
  <p>Keep private addresses and personal details out of your note. The draft stays in this tab until you reload or leave.</p>
  <button type="button">Copy draft</button><span role="status"></span>
  <textarea hidden aria-label="Draft with place name and Cinema ID" readonly rows="5"></textarea>
  <p class="route"></p>
  <a target="_blank" rel="noopener noreferrer">Open public map ↗</a>
</form>`;
document.body.append(draft);
const notes = new Map();
window.addEventListener("pagehide", () => {
  notes.clear();
  entry.value = manual.value = "";
  manual.hidden = true;
  message.textContent = "";
  draft.close();
});
const entry = draft.querySelector("textarea");
const manual = draft.querySelector("[readonly]");
const message = draft.querySelector('[role="status"]');
draft.querySelector('[type="button"]').onclick = async () => {
  const copy = draft.querySelector(".about").textContent + "\n" + entry.value;
  try {
    await navigator.clipboard.writeText(copy);
    message.textContent = " Copied";
  } catch {
    if (!draft.open || copy !== draft.querySelector(".about").textContent + "\n" + entry.value) return;
    manual.hidden = false;
    manual.value = copy;
    manual.focus();
    manual.select();
    message.textContent = " Select Copy on your device.";
  }
};
function evidence(place, name, exact) {
  message.textContent = "";
  manual.hidden = true;
  draft.querySelector(".about").textContent = name + " · " + place.key + " · Private draft";
  entry.value = notes.get(place.key) || "";
  entry.oninput = () => { manual.hidden = true; notes.set(place.key,entry.value); message.textContent = ""; };
  const link = draft.querySelector("a");
  link.href = mapUrl(place);
  draft.querySelector(".route").textContent = exact
    ? "To send evidence for review, open the public map, choose Correct this record and sign in. Paste your draft there."
    : "To offer evidence for review, open Contribute on the public map. The link opens the area without selecting a place.";
  draft.showModal();
}
// Escape dismisses just the drafting dialog, leaving the place open.
draft.addEventListener("keydown", event => event.stopPropagation());
draft.addEventListener("click", event => event.stopPropagation());
const city = { label: "Christchurch", center: [172.63,-43.53], zoom: 10 };
const destinations = {
  knox: {
    lead: "The congregation met in the hall after the 2010 earthquake. A wall fell in 2011. The church reopened in 2014.",
    label: "Knox Church", center: [172.628658,-43.521171], zoom: 16,
    history: `<p><b>After September 2010</b> · The congregation worshipped in the hall. The parish recalls gathering around the cross salvaged from the gable. <a href="https://knoxchurch.co.nz/data/knoxlife/201503280000_KNOX%20LIFE%202015.04%20-%20WITH%20SUPPLEMENT.pdf#page=13">Parish account</a></p>
      <p><b>22 February 2011</b> · The wall behind the organ fell in the earthquake. The builders kept the roof and columns. <a href="https://nzopt.org.nz/organinfo/Knox%20Presbyterian%20Church%20Christchurch.pdf#page=3">Organ history</a> · <a href="https://resources.ccc.govt.nz/files/policiesreportsstrategies/natural_and_cultural_heritage_section32_appendix8.3.pdf#page=87">Heritage assessment</a></p>
      <p><b>21 December 2014</b> · The congregation held its first service in the rebuilt church. <a href="https://www.knoxchurch.co.nz/data/knoxlife/202506100000_KNOX%20LIFE%20-%20June%202025.pdf#page=15">Knox Life</a></p>`
  },
  belur: {
    lead: "At Belur the carvings run along the temple wall. When did people gather here to worship?",
    label: "Belur", center: [75.860284,13.162906], zoom: 16,
    history: "The film shows a carved frieze and the temple courtyard. The map identifies the temple within the complex. The photographs leave the dates of worship open."
  },
  "port-vila": {
    lead: "Two photographers recorded the same cathedral two years apart, first outside and then inside.",
    label: "Port Vila", center: [168.315158,-17.734645], zoom: 16,
    history: "<p><b>9 February 2011</b> · Gérard Janot photographed the exterior.</p><p><b>9 July 2013</b> · Torbenbrinker photographed the interior. The two views leave the dates of services open.</p>"
  },
  kohekohe: {
    label: "Āwhitu Peninsula", center: [174.63,-37.13], zoom: 9,
    lead: "The former owner recalls Easter services after 1976, the last year on the plaque. The map shows the peninsula to protect a private home.",
    history: `<p><b>1886–1976</b> · The plaque dates Presbyterian worship at the church.</p>
      <p>The former owner recalls annual Easter services in later years. Photographs show a separate gathering in February 2019. The group lost access in 2021. The date of the last service remains unknown.</p>`
  },
  "al-noor": {
    ...city, lead: "A window connects two views of the mosque, from the courtyard and the prayer hall. The map shows Christchurch.",
    history: "Sarah Rowlands photographed the window from the courtyard and the prayer hall. The film gives no date for the photographs or for services."
  },
  linwood: {
    ...city, lead: "The prayer hall in the film came down in 2023. The map shows Christchurch.",
    history: `<p><b>20 November 2023</b> · <a href="https://www.1news.co.nz/2023/11/20/christchurchs-linwood-mosque-demolished-after-2019-attacks/">1News reported the demolition</a> of the hall. The date of the last service there and where the congregation met afterwards remain open.</p>`
  }
};
for (const [id, destination] of Object.entries(destinations)) {
  const {key,way} = byFilm.get(id);
  Object.assign(destination,{key,way});
}
const restore = document.getElementById("cinema-return");
const undo = document.getElementById("film-nav");
document.getElementById("film-list").onclick = openCinema;
const area = document.getElementById("film-area");
let previous;
function clearCards() {
  reader.close();
  removePin();
  document.querySelector(".place-card-popup .maplibregl-popup-close-button")?.click();
  area.hidden = true;
  area.replaceChildren();
}
function returnToMap() {
  if (!previous || leaving) return;
  clearCards();
  map.stop();
  map.jumpTo(previous);
  previous = null;
  identify(null);
  restore.hidden = undo.hidden = true;
  if (dialog.open) dialog.close();
  map.getCanvas().focus({preventScroll:true});
}
restore.onclick = document.getElementById("cinema-undo").onclick = returnToMap;
const reader = document.createElement("dialog");
reader.id = "film-reader";
reader.setAttribute("aria-labelledby", "film-reader-title");
document.body.append(reader);
reader.addEventListener("keydown", event => event.stopPropagation());
reader.addEventListener("click", event => event.stopPropagation());
function readHistory(place, name) {
  reader.innerHTML = '<button type="button">Close</button><h2 id="film-reader-title"></h2>' + place.history;
  reader.querySelector("h2").textContent = name;
  reader.querySelector("button").onclick = () => reader.close();
  for (const link of reader.querySelectorAll("a")) {
    link.target = "_blank";
    link.rel = "noopener noreferrer";
  }
  reader.showModal();
  reader.scrollTop = 0;
}
function showPlace(id, place, name) {
  if (matchMedia("(max-width:700px), (max-height:480px)").matches) {
    document.querySelector(".maplibregl-ctrl-attrib.maplibregl-compact-show .maplibregl-ctrl-attrib-button")?.click();
  }
  area.innerHTML = `<button type="button" aria-label="Close place notes">×</button>
    <h2 id="film-area-title" tabindex="-1"></h2><div></div>
    <button type="button" class="film-history" aria-haspopup="dialog">Read dates and sources</button>
    <button type="button">Contribute dated evidence</button>`;
  const title = area.querySelector("h2");
  title.textContent = name;
  const context = area.querySelector("div");
  context.textContent = place.lead;
  const history = area.querySelector(".film-history");
  if (id === "belur" || id === "al-noor" || id === "port-vila") history.textContent = "About the photographs";
  history.onclick = () => readHistory(place, name);
  const actions = document.createElement("div");
  history.after(actions);
  placeActions(id, actions);
  if (place.way) {
    const link = document.createElement("a");
    link.className = "film-record";
    link.href = mapUrl(place);
    link.textContent = "Map record ↗";
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    actions.after(link);
  }

  area.firstElementChild.onclick = () => {
    area.hidden = true;
    map.getCanvas().focus();
  };
  area.lastElementChild.onclick = () => evidence(place, name, Boolean(place.way));
  area.hidden = false;
  area.scrollTop = 0;
  title.focus({preventScroll:true});
}
document.addEventListener("keydown", e => {
  if (e.key === "Escape" && (area.contains(e.target) || e.target === map.getCanvas() || e.target === document.body) && !area.hidden && !dialog.open && !draft.open && !reader.open) area.firstElementChild.click();
});
for (const choice of list.querySelectorAll("[data-film]")) {
  const id = choice.dataset.film;
  const place = destinations[id];
  const name = choice.querySelector("span").firstChild.textContent.trim();
  const card = document.createElement("article");
  card.className = "film";
  choice.replaceWith(card);
  const watch = document.createElement("span");
  watch.className = "watch";
  watch.textContent = "Watch film";
  const identity = document.createElement("small");
  identity.className = "film-id";
  identity.textContent = "Cinema ID · " + place.key;
  card.dataset.placeId = place.key;
  identity.id = "cinema-id-" + id;
  choice.setAttribute("aria-describedby", identity.id);
  choice.append(identity,watch);
  choice.setAttribute("aria-label", "Watch film · " + name + " · " +
    choice.querySelector("span small").textContent + " · " + choice.querySelector(":scope > small").textContent);
  const explore = document.createElement("button");
  explore.type = "button";
  explore.dataset.explore = id;
  explore.className = "explore";
  explore.textContent = place.way ? "Explore place" : "Explore area";
  explore.setAttribute("aria-label", explore.textContent + " · " + name);
  card.append(choice, explore);
  explore.onclick = () => arrive(id);
  choice.onclick = () => {
    selected = choice;
    list.hidden = true;
    screen.hidden = false;
    dialog.removeAttribute("aria-labelledby");
    dialog.setAttribute("aria-label",name);
    video.setAttribute("aria-label",name);
    skip.textContent = explore.textContent;
    const nz = !["belur","port-vila"].includes(id);
    const compact = nz && (matchMedia("(max-width: 650px)").matches || navigator.connection?.saveData);
    video.src = (nz ? filmsNZ : "cinema/") + id + (compact ? "-small" : "") + ".mp4";
    video.play().catch(error => {
      if (!["AbortError","NotAllowedError"].includes(error.name) && selected === choice) failed();
    });
    dialog.scrollTop = 0;
    back.focus();
  };
}
async function arrive(id, fromMap = false) {
  if (leaving || (!fromMap && !dialog.open)) return;
  leaving = true;
  try {
    const place = destinations[id];
    const name = byFilm.get(id).place;
    const playing = !!selected && dialog.open;
    if (playing) {
      video.pause();
      video.controls = false;
      screen.querySelector("header").style.visibility = "hidden";
      if (document.fullscreenElement === video) document.exitFullscreen().catch(()=>{});
      if (video.webkitDisplayingFullscreen) video.webkitExitFullscreen?.();
    }
    map.stop();
    previous ??= {center:map.getCenter(), zoom:map.getZoom(), pitch:map.getPitch(), bearing:map.getBearing()};
    restore.hidden = false;
    clearCards();
    document.querySelector('#start-menu[aria-expanded="true"]')?.click();
    map.jumpTo({center:place.center,zoom:place.zoom,bearing:0,pitch:0});
    identify(place.key);
    if (playing && !map.loaded()) await new Promise(resolve => {
      function ready() {
        clearTimeout(timer);
        map.off("idle",ready);
        resolve();
      }
      const timer = setTimeout(ready,1800);
      map.on("idle",ready);
    });
    if (playing && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
      const fade = dialog.animate([{opacity:1},{opacity:0}],{duration:550,fill:"forwards"});
      await fade.finished.catch(()=>{});
      dialog.close();
      fade.cancel();
    } else if (dialog.open) dialog.close();
    // A different map link or card can take over while the film fades.
    if (savedPlace() !== place.key) return;
    pinPlace(id, place);
    showPlace(id, place, name);
    document.getElementById("cinema-arrived").textContent = place.label + ". Return to previous map view is available.";
  } catch {
    if (dialog.open) dialog.close();
    removePin();
    area.hidden = true;
    if (savedPlace() === destinations[id]?.key) identify(null);
    document.getElementById("cinema-arrived").textContent = "Could not open the film notes. Reopen Cinema to try again.";
  } finally {
    leaving = false;
    undo.hidden = !previous;
    const resume = nextRoute;
    nextRoute = null;
    resume?.();
  }
}
function finish() {
  if (selected) arrive(selected.dataset.film);
}
skip.onclick = finish;
video.addEventListener("ended", () => { if (video.ended) finish(); });
video.addEventListener("error", failed);
video.addEventListener("playing", () => { status.textContent = ""; });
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
  if (previous && !leaving) {
    undo.hidden = false;
    if (document.activeElement === document.body) document.getElementById("film-list").focus();
  }
});

// Let the older controller finish opening its dialog before following the link.
let pending;
connectPlaces((key, current) => {
  clearTimeout(pending);
  if (key) pending = setTimeout(() => { if (current()) explorePlace(key, current); }, 0);
});
