// Keep the catalogue and image credits off the initial map load.
// Retry the dependency too. Browsers cache unsuccessful module loads by URL.
const programmePath = "./programme.js?v=20261221hd3";
const retry = new URL(import.meta.url).searchParams.get("retry");
import { places, connectPlaces, identify, savedPlace, savedFilm, cinemaValue } from "./control.js?v=20261221hd3";
const map = window.map;
const filmsNZ = "https://pub-7ea3480b1cda47698311dce4dbab438c.r2.dev/cinema/20261216-a/";
const filmsWorld = new URL("../20261216-b/", filmsNZ).href;
const filmsCities = new URL("../20261217-c/", filmsNZ).href;
const filmsContinents = new URL("../20261218-d/", filmsNZ).href;
const filmsRoot = new URL("../", filmsNZ).href;
// Fetch the film index only when someone opens Cinema or follows a film link.
// Longer notes and attributions stay in small files, read on request.
const library = new URL("./library/20261221hd/", import.meta.url);
const recent = filmsRoot + "20261220-h/";
const policy = document.querySelector('meta[http-equiv="Content-Security-Policy" i]')?.content;
const localOnly = policy && !policy.split(";").some(rule =>
  rule.trim().startsWith("media-src ") && rule.includes(filmsRoot));
async function readPage(name) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 30000);
  try {
    const response = await fetch(new URL(name, library), {signal: controller.signal});
    if (!response.ok) throw new Error("Cinema catalogue unavailable");
    return await response.json();
  } finally {
    clearTimeout(timeout);
  }
}
// Let the two independent requests travel together. Handle a failed index
// immediately, even if the other module has yet to return.
const indexLoad = localOnly ? null : readPage("index.json").catch(() => null);
const { programme } = await import(retry ? programmePath + "&retry=" + encodeURIComponent(retry) : programmePath);
const additions = new Map();
let unavailable = false;
if (!localOnly) {
  try {
    const index = await indexLoad;
    const ids = new Set();
    for (const item of index) {
      if (!/^(?:pacific|stories|wellington)-\d{2,4}$/.test(item.id) || ids.has(item.id) ||
          !/^[A-Z]{2}-\d{2}-\d{2}-\d{5}$/.test(item.key) ||
          (item.asset && item.asset !== item.id + "-b") ||
          !Number.isSafeInteger(item.page) || item.page < 0 ||
          !Array.isArray(item.scenes) || item.scenes.length !== 4 ||
          !Array.isArray(item.center) || item.center.length !== 2 || !item.center.every(Number.isFinite) ||
          !["place","area"].includes(item.precision)) throw new Error("Invalid film");
      ids.add(item.id);
    }
    for (const item of index) {
      const { key, id, place, precision, scenes } = item;
      places[key] ??= {place, precision, films: [], collection: "cities"};
      if (!places[key].films.includes(id)) places[key].films.push(id);
      additions.set(id, {...item, lead: item.lead || scenes[0][1], zoom: precision === "area" ? 12 : 16});
    }
  } catch {
    unavailable = true;
  }
}
function titleFor(id, place) {
  return additions.get(id)?.place || place.place;
}
function assetFor(id) {
  return additions.get(id)?.asset || id;
}
const revisedFilms = new Map([
  ["al-noor", recent],
  ["linwood", recent],
  ["world-01", filmsRoot + "20261218-e/"],
  ["world-25", filmsRoot + "20261218-g/"]
]);
function programmeFolder(id) {
  if (additions.has(id)) return recent;
  if (revisedFilms.has(id)) return revisedFilms.get(id);
  return id.startsWith("world-") ? filmsContinents : filmsCities;
}
const style = document.createElement("style");
style.textContent = `
#cinema {
  position: fixed; inset: 0; width: 100%; height: 100%;
  max-width: none; max-height: none; padding: 0; margin: 0;
  color: #f6f3eb; background: #070808; border: 0;
  overscroll-behavior: contain; font: 16px/1.5 var(--font);
}
#cinema .film { --action-height:max(44px,3.15em); position:relative; display:flex; flex-direction:column; min-width:0; }
#cinema .film > button[data-film] { width:100%; flex:1; display:flex; flex-direction:column; }
#cinema .film span { width:100%; }
#cinema .film .watch, #cinema .film .explore {
  display:flex; align-items:center; justify-content:center; width:49%;
  font:600 14px/1.2 var(--font); border-radius:6px; box-sizing:border-box;
  min-height:var(--action-height); text-align:center; overflow-wrap:anywhere;
}
#cinema .film .watch { margin: 0; background:#f5f2e9; color:#151616; gap:8px; }
#cinema .watch::before { content:""; border-block:5px solid transparent; border-left:8px solid currentColor; }
#cinema .film button > small { padding-bottom:0; }
#cinema .film .explore { margin:calc(-1 * var(--action-height)) 0 0 auto; border:1px solid #86744f; color:#ffdb92; position:relative; }
@media (hover: hover) {
#cinema .film .explore:hover { background:#312a1c; }
#cinema .film button[data-film]:hover .watch { background:#ffda92; }
}
#cinema .film button[data-film]:focus-visible { outline:none; }
#cinema .film button[data-film]:focus-visible .watch { outline:2px solid white; outline-offset:2px; }
#cinema .film .read-history {
  position:absolute; right:0; bottom:var(--action-height); min-height:44px; padding:0;
  max-width:39%; font:14px/1.2 var(--font); text-align:right; overflow-wrap:anywhere;
  color:#ffdb92; text-decoration:underline; text-underline-offset:3px;
}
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
#film-reader > button:first-child { float:right; }
#film-reader button { min-height:44px; font:inherit; padding:0 12px; color:white; background:#121413; border:none; border-radius:8px; cursor:pointer; }
#film-reader a { color:inherit; }
#film-reader [role="status"][data-ready] { position:absolute; width:1px; height:1px; overflow:hidden; clip-path:inset(50%); }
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
#cinema .film button .film-id { color:#b1b5b4; font:13px/1.45 var(--font); margin:auto 0 0; display:flex; align-items:center; min-height:44px; box-sizing:border-box; max-width:60%; padding:0; overflow-wrap:anywhere; }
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
#cinema .film-tools { display:flex; align-items:center; justify-content:space-between; flex-wrap:wrap; gap:14px; margin-top:16px; }
#cinema .film-pages:not([hidden]) { display:flex; flex-wrap:wrap; gap:10px; align-items:center; justify-content:center; }
#cinema .films + .film-pages { padding-bottom:18px; }
@media (max-width:580px) {
  #cinema .film-tools .film-pages { width:100%; justify-content:space-between; }
  #cinema .film-pages button { padding:0 9px; }
}
#cinema .film-pages button { color:#ffdb92; border:1px solid #86744f; border-radius:8px; }
#cinema .film-pages button:disabled { opacity:0.45; cursor:default; }
#cinema .film-pages span { font-size:14px; text-align:center; font-variant-numeric:tabular-nums; }
#cinema .catalogue-search { display:flex; gap:12px; align-items:center; flex-wrap:wrap; width:min(100%, 38em); }
#cinema .catalogue-search input { font:inherit; color:inherit; background:#161919; border:1px solid #777; border-radius:6px; padding:10px 12px; min-height:44px; width:min(100%,30em); }
#cinema .catalogue-search input::placeholder { color:#c4c6c4; }
#cinema .catalogue-search output { color:#ffdb92; }
#cinema .film > button[data-film] > span:first-of-type { flex-wrap:wrap; gap:8px; overflow-wrap:anywhere; }
#film-reader, #cinema details { overflow-wrap:anywhere; }
#cinema .films { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 28px 22px; margin: 28px 0; }
#cinema .films button { text-align: left; padding: 0; align-self: start; overflow-wrap:anywhere; }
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
        <h2 id="cinema-title">Cinema <small>Films</small></h2>
        <button type="button" id="cinema-credits" aria-label="Film descriptions and credits">Credits</button>
        <button type="button" data-close autofocus>Close</button>
      </header>
      <button type="button" id="cinema-return" hidden>Return to previous map view</button>
      <div class="catalogue-search" role="search">
        <input id="cinema-query" type="search" aria-label="Search films" placeholder="Country, city, place, story or ID">
        <output for="cinema-query" aria-live="polite"></output>
      </div>
      <div class="films">
        <button type="button" data-film="mexico">
          <img alt="" width="720" height="324" loading="lazy" src="${filmsWorld}mexico-cover.jpg">
          <span>Mexico City <small>0:45</small></span>
          <small>Mexico · Templo Mayor and Metropolitan Cathedral</small>
        </button>
        <button type="button" data-film="istanbul">
          <img alt="" width="720" height="324" loading="lazy" src="${filmsWorld}istanbul-cover.jpg">
          <span>Hagia Sophia <small>0:45</small></span>
          <small>Istanbul, Türkiye · The journey to Friday prayers</small>
        </button>
        <button type="button" data-film="ise">
          <img alt="" width="720" height="324" loading="lazy" src="${filmsWorld}ise-cover.jpg">
          <span>Gekū <small>0:45</small></span>
          <small>Ise, Japan · The next generation of carpenters</small>
        </button>
        <button type="button" data-film="osogbo">
          <img alt="" width="720" height="324" loading="lazy" src="${filmsWorld}osogbo-cover.jpg">
          <span>Osun-Osogbo <small>0:45</small></span>
          <small>Osogbo, Nigeria · A town walks to the river</small>
        </button>
        <button type="button" data-film="salvador">
          <img alt="" width="720" height="324" loading="lazy" src="${filmsWorld}salvador-cover.jpg">
          <span>Casa Branca <small>0:45</small></span>
          <small>Salvador, Brazil · The land beneath the boat</small>
        </button>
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
          <span>Kohekohe Church <small>1:15</small></span>
          <small>Āwhitu Peninsula · A church becomes a home</small>
        </button>
        <button type="button" data-film="knox">
          <img alt="" width="720" height="324" loading="lazy" src="${filmsNZ}knox-cover.jpg">
          <span>Knox Church <small>1:00</small></span>
          <small>Christchurch · Rebuilding after the earthquake</small>
        </button>
        <button type="button" data-film="al-noor">
          <img alt="" width="720" height="324" loading="lazy" src="${recent}al-noor-cover.jpg">
          <span>Masjid Al Noor <small>1:01</small></span>
          <small>Christchurch · How a welcome becomes a lament</small>
        </button>
        <button type="button" data-film="linwood">
          <img alt="" width="720" height="324" loading="lazy" src="${recent}linwood-cover.jpg">
          <span>Linwood Islamic Centre <small>0:57</small></span>
          <small>Christchurch · The prayer hall at Linwood</small>
        </button>
      </div>
      <p id="cinema-filter" hidden>Your filters will still apply when the map opens.</p>
      <details>
        <summary>Film descriptions and credits</summary>
        <p>The project uses the Kohekohe Church photographs and footage and Sarah Rowlands’s photographs of Masjid Al Noor and Linwood Islamic Centre by permission. This includes the covers. Please contact the respective rights holders about reuse. The open licence below excludes these three films and covers.</p>
        <p>Belur, Port Vila and Knox Church films and cover frames © Places of Worship project, <a href="https://creativecommons.org/licenses/by-sa/4.0/">CC BY-SA 4.0</a>.</p>
        <p><b>Belur.</b> Carved elephants line the wall of Chennakesava Temple in Karnataka, India. The view widens across the courtyard and rises through clouds. Lights appear on a globe.</p>
        <p><b>Port Vila.</b> The view descends across the Pacific to Efate, then down to the streets of Port Vila. Photographs of the Cathédrale du Sacré-Cœur show the exterior in February 2011 and the interior in July 2013.</p>
        <p>Belur and Port Vila have original instrumental music and no speech. The lights represent places of worship recorded in OpenStreetMap on 1 September 2026. Coverage varies. The lights do not measure attendance or historical change. The globe in those two films excludes New Zealand records.</p>
        <p>Belur photographs by <a href="https://commons.wikimedia.org/wiki/File:A_Close_up_of_decorative_moulding_frieze_on_outer_wall_of_mandapa,_Chennakeshava_Temple,_Belur,_Karnataka.jpg">Shashank Mehendale</a> and <a href="https://commons.wikimedia.org/wiki/File:Channakeshava_Temple,_Belur_2026.jpg">Basavaraj M</a> (<a href="https://creativecommons.org/licenses/by-sa/4.0/">CC BY-SA 4.0</a>). Port Vila photographs by <a href="https://commons.wikimedia.org/wiki/File:Port-Vila_cath_Sacre_Coeur.JPG">Gérard Janot</a> and <a href="https://commons.wikimedia.org/wiki/File:PortVilaCathedral.jpg">Torbenbrinker</a> (<a href="https://creativecommons.org/licenses/by-sa/3.0/">CC BY-SA 3.0</a>). We cropped and colour graded the photographs from Wikimedia Commons.</p>
        <p><a href="https://science.nasa.gov/earth/earth-observatory/blue-marble-next-generation/base-topography/">NASA Blue Marble</a> with simulated lighting and animated clouds adapted from <a href="https://www.solarsystemscope.com/textures/">Solar System Scope</a> (<a href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a>). Map data © <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a> (ODbL).</p>
        <p><b>Kohekohe Church.</b> The plaque dates Presbyterian worship to 1886–1976. The former owner recalls local Christians gathering at Easter years later. Photographs from a separate gathering in February 2019 show a paper map and handwritten flags. The group lost access in 2021. The building later became a home. The closing view predates the sale. Photographs and footage from the former owner’s collection, used by permission.</p>
        <p><b>Knox Church.</b> Three gables mark the building before the 2011 earthquake. The roof survived the collapse of the wall behind the organ. Photographs show the rebuilding, copper cladding and restored interior. Kohekohe Church and Knox Church have original instrumental scores. Neither film has speech.</p>
        <p>Knox photographs from Wikimedia Commons, cropped, aligned, colour graded and sequenced. The cover uses Bernard Spragg’s September 2014 photograph (CC0). The project licence covers the adaptation. Each source retains its licence.</p>
        <ul>
          <li>Juan-Carlos Fernandez, <a href="https://commons.wikimedia.org/wiki/File:Dark_Night_-_Knox_Church_2008.jpg">June 2008</a> · <a href="https://creativecommons.org/licenses/by-sa/2.0/">CC BY-SA 2.0</a></li>
          <li>ProtoKiwi, <a href="https://commons.wikimedia.org/wiki/File:Knox_Church_damaged_in_2011_Christchurch_earthquake.jpg">February 2011</a> · <a href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a></li>
          <li>Schwede66, <a href="https://commons.wikimedia.org/wiki/File:Knox_Church,_Aug_2011.jpg">August 2011</a> · <a href="https://creativecommons.org/licenses/by-sa/3.0/">CC BY-SA 3.0</a></li>
          <li>Jocelyn Kinghorn, <a href="https://commons.wikimedia.org/wiki/File:Wonderful_Beams_(13961352135).jpg">April 2014</a> · <a href="https://creativecommons.org/licenses/by-sa/2.0/">CC BY-SA 2.0</a></li>
          <li>Bernard Spragg, <a href="https://commons.wikimedia.org/wiki/File:Copper_coated._Knox_Church._Christchurch._(15285609332).jpg">September 2014</a> · <a href="https://creativecommons.org/publicdomain/zero/1.0/">CC0</a></li>
          <li>GButtersnaps, <a href="https://commons.wikimedia.org/wiki/File:Knox_Church_Christchurch_02.jpg">organ</a> and <a href="https://commons.wikimedia.org/wiki/File:Knox_Church_Christchurch_01.jpg">window</a>, May 2026 · <a href="https://creativecommons.org/licenses/by-sa/4.0/">CC BY-SA 4.0</a></li>
        </ul>
        <p><b>Masjid Al Noor.</b> A gold dome appears through cloud. At the door, Ruby Jones’s words “This is your home” welcome the reader. With “should have been safe here,” the welcome becomes a lament. In her drawing each woman holds the other. Who is comforting whom? Light falls through a patterned window. Men stand shoulder to shoulder in the prayer hall. In the next photograph most have prostrated themselves. Two are seated.</p>
        <p><b>Linwood Islamic Centre.</b> Cloud clears above the white walls of Linwood Islamic Centre. Red curtains frame a window. Daylight filters through a sheer curtain. A prayer rug lies on the patterned carpet. The view widens to show the hall. Two photographs show men standing and then prostrate in prayer. The hall came down in 2023.</p>

        <p>Photographs of both mosques © <a href="https://www.sarahrowlands.co.nz/places-of-faith">Sarah Rowlands Photography, Places of Faith</a>, used with permission. Words and illustration beside the door at Al Noor © <a href="https://www.rubyalicerose.com/about">Ruby Jones</a>. Both films use cropped photographs and synthesised sound.</p>
        <p>The next five films and covers are adaptations by the Places of Worship project under <a href="https://creativecommons.org/licenses/by-sa/4.0/">CC BY-SA 4.0</a>. Each begins with a simulated descent through clouds. We cropped the photographs from Wikimedia Commons, added camera movement and captions, and composed instrumental music. The first photograph listed for each film supplies the cover. The original photographs retain their licences.</p>
        <p><b>Mexico City.</b> Look beyond the stones of the Templo Mayor. The cathedral towers rise behind them. On festival days, the Mexica gathered in the sacred precinct around the Templo Mayor. The Spanish destroyed the temple. Catholics built a cathedral beside its ruins. To pray for rain, Catholics carried an image of Our Lady of Remedies in procession to the cathedral.</p>
        <ul>
          <li><a href="https://commons.wikimedia.org/wiki/File:Ruinas_del_Templo_Mayor_y_Catedral_Metropolitana_-_Ciudad_de_M%C3%A9xico.jpg">Ruinas del Templo Mayor y Catedral Metropolitana - Ciudad de México.jpg</a>, Juan Carlos Fonseca Mata (2020) · <a href="https://creativecommons.org/licenses/by-sa/4.0/">CC BY-SA 4.0</a></li>
          <li><a href="https://commons.wikimedia.org/wiki/File:Templo_Mayor%2C_escaleras.jpg">Templo Mayor, escaleras.jpg</a>, Michel Rudoy (2018) · <a href="https://creativecommons.org/licenses/by-sa/4.0/">CC BY-SA 4.0</a></li>
          <li><a href="https://commons.wikimedia.org/wiki/File:Catedral_y_Sagrario_Metropolitano_de_la_Ciudad_de_M%C3%A9xico.jpg">Catedral y Sagrario Metropolitano de la Ciudad de México.jpg</a>, Patricia Alzuarte Díaz (2016) · <a href="https://creativecommons.org/licenses/by-sa/4.0/">CC BY-SA 4.0</a></li>
        </ul>
        <p><b>Hagia Sophia.</b> For centuries Christians worshipped here. In 1453 Hagia Sophia became a mosque. In 1935 the great hall opened to museum visitors. Where could Muslims gather for prayer? In 1991, Muslims began praying in the adjoining pavilion. The hall remained a museum. A father brought his two children from Germany for the first Friday prayers back in the hall.</p>
        <ul>
          <li><a href="https://commons.wikimedia.org/wiki/File:Exterior_of_Hagia_Sophia_%281%29_-_Istanbul_%282022%29.jpg">Exterior of Hagia Sophia (1) - Istanbul (2022).jpg</a>, ImanFakhri (2022) · <a href="https://creativecommons.org/licenses/by-sa/4.0/">CC BY-SA 4.0</a></li>
          <li><a href="https://commons.wikimedia.org/wiki/File:Hagia_Sophia_Interior.jpg">Hagia Sophia Interior.jpg</a>, A3camero (2010) · <a href="https://creativecommons.org/licenses/by/3.0/">CC BY 3.0</a></li>
          <li><a href="https://commons.wikimedia.org/wiki/File:Interior_of_Hagia_Sophia_%282%29_-_Istanbul_%282022%29.jpg">Interior of Hagia Sophia (2) - Istanbul (2022).jpg</a>, ImanFakhri (2022) · <a href="https://creativecommons.org/licenses/by-sa/4.0/">CC BY-SA 4.0</a></li>
        </ul>
        <p><b>Gekū.</b> Beside the Shinto sanctuary lies an empty plot. The next sanctuary will stand here. Every twenty years, carpenters rebuild the shrine on the neighbouring plot. People travel from across Japan to help residents haul timber to the shrine. When the work begins again, the carpenters who learnt on the last shrine can teach the next generation.</p>
        <ul>
          <li><a href="https://commons.wikimedia.org/wiki/File:Goshoden_and_Kodenchi_-_Geku%2C_Ise_Shrine_-_Ise%2C_Mie%2C_Japan_-_DSC07795.jpg">Goshoden and Kodenchi - Geku, Ise Shrine - Ise, Mie, Japan - DSC07795.jpg</a>, Daderot (2018) · <a href="https://creativecommons.org/publicdomain/zero/1.0/">CC0</a></li>
          <li><a href="https://commons.wikimedia.org/wiki/File:Ise_Shrine_Geku_%28Old_shrine%29.jpg">Ise Shrine Geku (Old shrine).jpg</a>, Thirteen-fri (2014) · <a href="https://creativecommons.org/licenses/by-sa/3.0/">CC BY-SA 3.0</a></li>
          <li><a href="https://commons.wikimedia.org/wiki/File:Ise_Shrine_Geku_%28New_shrine%29.jpg">Ise Shrine Geku (New shrine).jpg</a>, Thirteen-fri (2014) · <a href="https://creativecommons.org/licenses/by-sa/3.0/">CC BY-SA 3.0</a></li>
          <li><a href="https://commons.wikimedia.org/wiki/File:Torii_-_Geku%2C_Ise_Shrine_-_Ise%2C_Mie%2C_Japan_-_DSC07782.jpg">Torii - Geku, Ise Shrine - Ise, Mie, Japan - DSC07782.jpg</a>, Daderot (2018) · <a href="https://creativecommons.org/publicdomain/zero/1.0/">CC0</a></li>
        </ul>
        <p><b>Osun-Osogbo.</b> Each year, people walk from the streets of Osogbo into the forest to honour Osun. A young woman known as the Arugba carries a sacred gourd. She and the king lead the procession. After visiting the main shrine, worshippers bring their offerings to Osun, the river goddess. The priests pray for the town to prosper. Then each person can ask Osun for what they need.</p>
        <ul>
          <li><a href="https://commons.wikimedia.org/wiki/File:Osun_Osogbo_Sacred_Groove_-_The_Forest_Pathway.jpg">Osun Osogbo Sacred Groove - The Forest Pathway.jpg</a>, Tunde Akangbe (2023) · <a href="https://creativecommons.org/licenses/by-sa/4.0/">CC BY-SA 4.0</a></li>
          <li><a href="https://commons.wikimedia.org/wiki/File:Suspension_Bridge_at_Osun_Sacred_Grove_in_Osogbo%2C_Nigeria.jpg">Suspension Bridge at Osun Sacred Grove in Osogbo, Nigeria.jpg</a>, 4toscenethesis (2018) · <a href="https://creativecommons.org/licenses/by-sa/4.0/">CC BY-SA 4.0</a></li>
          <li><a href="https://commons.wikimedia.org/wiki/File:River_Osun%2C_Osogbo.jpg">River Osun, Osogbo.jpg</a>, 4toscenethesis (2020) · <a href="https://creativecommons.org/licenses/by-sa/4.0/">CC BY-SA 4.0</a></li>
        </ul>
        <p><b>Casa Branca.</b> At the entrance to Casa Branca stands the Boat of Oxum. A petrol station once stood on this land. The Candomblé community remembers moving here from Barroquinha, in central Salvador. As the city grew, development threatened the trees and springs that worshippers held sacred. The community won back the land and made it a square in honour of Oxum.</p>
        <ul>
          <li><a href="https://commons.wikimedia.org/wiki/File:Il%C3%AA_Ax%C3%A9_Iy%C3%A1_Nass%C3%B4_Ok%C3%A1_Casa_Branca_Salvador_Barco_de_Oxum_2017-13364.jpg">Ilê Axé Iyá Nassô Oká Casa Branca Salvador Barco de Oxum 2017-13364.jpg</a>, Paul R. Burley (2017) · <a href="https://creativecommons.org/licenses/by-sa/4.0/">CC BY-SA 4.0</a></li>
          <li><a href="https://commons.wikimedia.org/wiki/File:Casa_branca-13893.jpg">Casa branca-13893.jpg</a>, Paul R. Burley (2017) · <a href="https://creativecommons.org/licenses/by-sa/4.0/">CC BY-SA 4.0</a></li>
          <li><a href="https://commons.wikimedia.org/wiki/File:Casa_branca-13436.jpg">Casa branca-13436.jpg</a>, Paul R. Burley (2017) · <a href="https://creativecommons.org/licenses/by-sa/4.0/">CC BY-SA 4.0</a></li>
        </ul>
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
const grid = list.querySelector(".films");
const newCards = document.createDocumentFragment();
const cities = new Map();
for (const [key, place] of Object.entries(places)) {
  if (place.collection === "cities") for (const id of place.films) cities.set(id, { key, place });
}
function filmButton(entry) {
  const { place } = cities.get(entry.id);
  const button = document.createElement("button");
  button.type = "button";
  button.dataset.film = entry.id;
  const image = document.createElement("img");
  image.alt = "";
  image.width = 720;
  image.height = 324;
  image.loading = "lazy";
  image.dataset.src = programmeFolder(entry.id) + assetFor(entry.id) + "-cover.jpg";
  const heading = document.createElement("span");
  const duration = document.createElement("small");
  duration.textContent = "0:45";
  heading.append(titleFor(entry.id, place) + " ", duration);
  const detail = document.createElement("small");
  detail.textContent = entry.label + " · " + entry.title;
  button.append(image, heading, detail);
  return button;
}
for (const entry of programme) newCards.append(filmButton(entry));
grid.prepend(newCards);
if (localOnly) {
  for (const img of list.querySelectorAll(".films img")) {
    if ((img.dataset.src || img.src).startsWith(filmsRoot)) img.closest("button").remove();
  }
  const notice = document.createElement("p");
  notice.textContent = "Reload the map while online to see the other films.";
  credits.before(notice);
} else {
  // Move the original buttons so search, keyboard focus and playback share one order.
  const opening = ["world-01", "city-04", "al-noor", "kohekohe", "port-vila", "world-25"];
  grid.prepend(...opening.map(id => grid.querySelector('[data-film="' + id + '"]')).filter(Boolean));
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
let playbackDestination;
let playbackPlace;
let playbackFilm;
let leaving = null;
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
const byDestination = new Map();
const targets = new Map();
for (const [key, place] of Object.entries(places)) {
  for (const film of place.films) {
    const target = place.destination || film;
    byDestination.set(target, {key, ...place, place:titleFor(film, place)});
    if (!targets.has(film)) targets.set(film, []);
    targets.get(film).push(target);
  }
}
let marker;
let checkZoom;
function removePin() {
  if (checkZoom) map.off("zoom", checkZoom);
  checkZoom = null;
  marker?.remove();
  marker = null;
}
function placeUrl(key, id) {
  return location.pathname + "#cinema=" + cinemaValue(key, id);
}
function placeActions(id, container) {
  const {key, place, films} = byDestination.get(id);
  const actions = element("div");
  actions.className = "film-actions";
  const link = element("a", "Cinema ID · " + key);
  link.href = placeUrl(key, id);
  link.setAttribute("aria-label", place + " · " + link.textContent + " · Open in a new tab");
  link.target = "_blank";
  link.rel = "noopener";
  actions.append(link);
  const related = new Set();
  for (const film of films) {
    const target = places[key].destination || film;
    if (!cards.has(film)) {
      actions.append(element("span", "Reload the map while online to watch this film."));
      continue;
    }
    const label = films.length === 1 ? "Watch film" : "Watch " + destinations[film].title;
    const watch = element("button", "▶ " + label);
    watch.type = "button";
    watch.dataset.watch = film;
    watch.setAttribute("aria-label", label + " · " + byDestination.get(target).place);
    watch.onclick = () => {
      openCinema();
      reveal(film);
      cardFor(film).querySelector("[data-film]").click();
      playbackDestination = target;
    };
    actions.append(watch);
    for (const other of targets.get(film)) if (other !== id) related.add(other);
  }
  for (const other of related) {
    const entry = byDestination.get(other);
    const label = entry.key === key ? destinations[other].title : entry.place;
    const button = element("button", "Explore " + label);
    button.type = "button";
    button.className = "film-history";
    button.onclick = () => arrive(other, true);
    actions.append(button);
  }
  container.append(actions);
}
function pinPlace(id, destination) {
  removePin();
  const {key, place, precision} = byDestination.get(id);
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
    arrive(id, true);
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
  const selectedFilm = savedFilm(key);
  const place = Object.hasOwn(places, key) ? places[key] : null;
  // A saved link can distinguish two histories at the same site. Keep it intact
  // when a partial or older catalogue cannot resolve the requested film.
  if (!place || (selectedFilm !== null && !place.films.includes(selectedFilm))) {
    clearCards();
    if (dialog.open) dialog.close();
    const problem = unavailable || localOnly
      ? "Check your connection and reload the map to try the same link again."
      : "This link does not match a film in the programme. Open Cinema to search by name.";
    readHistory({history: "<p>" + problem + "</p>"}, "Film unavailable");
    return;
  }
  return arrive(place.destination || selectedFilm || place.films[0], true);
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
    if (draft.open && copy === draft.querySelector(".about").textContent + "\n" + entry.value)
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
function evidence(id, place, name, exact) {
  message.textContent = "";
  manual.hidden = true;
  const draftKey = place.key + "/" + id;
  const film = places[place.key].films.length > 1 ? " · " + place.title : "";
  draft.querySelector(".about").textContent = name + film + " · " + place.key + " · Private draft";
  entry.value = notes.get(draftKey) || "";
  manual.value = "";
  entry.oninput = () => { manual.hidden = true; notes.set(draftKey,entry.value); message.textContent = ""; };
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
  mexico: {
    label: "Mexico City", center: [-99.131, 19.435], zoom: 16,
    lead: "The Mexica gathered around the Templo Mayor on festival days. The cathedral towers stand beyond the ruins.",
    history: `<p>Causeways led from the mainland to the Templo Mayor in Tenochtitlan. The Mexica gathered in the sacred precinct for festivals throughout the religious year.</p>
      <p>Two stairways led up to the shrines of Tláloc and Huitzilopochtli. The cathedral towers visible beyond the ruins belong to a later period.</p>
      <ul><li><a href="https://lugares.inah.gob.mx/es/node/4463">INAH · The causeways and twin shrines</a></li>
      <li><a href="https://lugares.inah.gob.mx/es/node/5502">INAH · Festivals in the sacred precinct</a></li>
      <li><a href="https://lugares.inah.gob.mx/es/node/5900">INAH · Neighbouring temple remains</a></li></ul>`
  },
  istanbul: {
    label: "Istanbul", center: [28.98, 41.009], zoom: 16,
    lead: "During the museum years, Muslims prayed in the adjoining pavilion. In 2020, Friday prayers resumed in the main hall.",
    history: `<p><b>Istanbul</b> · For centuries Christians worshipped here. In 1453 Hagia Sophia became a mosque.</p><p><b>Inside the museum</b> · In 1935 the great hall opened to museum visitors. Where could Muslims gather for prayer?</p><p><b>The Sultan’s Pavilion</b> · In 1991, Muslims began praying in the adjoining pavilion. The hall remained a museum.</p><p><b>24 July 2020</b> · A father brought his two children from Germany for the first Friday prayers back in the hall.</p><p>The interior photographs show the main hall. The final photograph dates from 2022, two years after the reopening.</p><ul><li><a href="https://h.aa.com.tr/tr/turkiye/ayasofyada-her-ezan-okudugunda-ilk-gunku-heyecani-yasiyor-/1873252">Anadolu · The pavilion during the museum years</a></li><li><a href="https://f.aa.com.tr/en/turkey/people-of-all-walks-of-life-say-prayers-at-hagia-sophia/1921142">Anadolu · A family’s journey to the reopening</a></li><li><a href="https://www.aa.com.tr/en/turkiye/hagia-sophia-marks-6-years-since-reopening-welcomes-over-30m-visitors/4008032">Anadolu · Hagia Sophia’s history</a></li></ul>`
  },
  ise: {
    label: "Ise", center: [136.7, 34.49], zoom: 11,
    lead: "Carpenters rebuild the Outer Shrine on the plot beside it. A new generation learns the craft.",
    history: `<p><b>The Outer Shrine at Ise</b> · Beside the Shinto sanctuary lies an empty plot. The next sanctuary will stand here.</p><p><b>Old and new  ·  March 2014</b> · Every twenty years, carpenters rebuild the shrine on the neighbouring plot.</p><p><b>The timber festival</b> · People travel from across Japan to help residents haul timber to the shrine.</p><p><b>Passing on the craft</b> · When the work begins again, the carpenters who learnt on the last shrine can teach the next generation.</p><p>Gekū is the Outer Shrine. The two photographs from March 2014 show the old and new sanctuaries.</p><ul><li><a href="https://www.isejingu.or.jp/en/ritual/">Ise Jingū · Rebuilding the shrine</a></li><li><a href="https://www.iseshima-kanko.jp/en/highlights/sengu_eg">Visit Iseshima · The timber festival</a></li><li><a href="https://www.iseshima-kanko.jp/en/highlights/sustainable_iseshima">Visit Iseshima · How shrine carpenters learn</a></li></ul>`
  },
  osogbo: {
    label: "Osogbo", center: [4.55, 7.75], zoom: 10,
    lead: "Each year, worshippers walk from Osogbo into the grove to honour Osun. The map shows the area around the grove.",
    history: `<p><b>The sacred grove</b> · Each year, people walk from the streets of Osogbo into the forest to honour Osun.</p><p><b>The procession</b> · A young woman known as the Arugba carries a sacred gourd. She and the king lead the procession.</p><p><b>The Osun River</b> · After visiting the main shrine, worshippers bring their offerings to Osun, the river goddess.</p><p><b>At the water’s edge</b> · The priests pray for the town to prosper. Then each person can ask Osun for what they need.</p><p>The bridge photograph illustrates the setting. The route of the procession may differ.</p><ul><li><a href="https://whc.unesco.org/en/list/1118/">UNESCO · Osun-Osogbo Sacred Grove</a></li><li><a href="https://whc.unesco.org/uploads/nominations/1118.pdf#page=54">World Heritage nomination · The Arugba and the king</a></li><li><a href="https://whc.unesco.org/uploads/nominations/1118.pdf#page=249">World Heritage nomination · The river procession</a></li></ul>`
  },
  salvador: {
    label: "Salvador", center: [-38.5, -12.98], zoom: 11,
    lead: "Members of this Candomblé community recovered the land where a petrol station once stood. The map shows the neighbourhood.",
    history: `<p><b>Praça de Oxum</b> · At the entrance to Casa Branca stands the Boat of Oxum. A petrol station once stood on this land.</p><p><b>Engenho Velho</b> · The Candomblé community remembers moving here from Barroquinha, in central Salvador.</p><p><b>The struggle for land</b> · As the city grew, development threatened the trees and springs that worshippers held sacred.</p><p><b>The square today</b> · The community won back the land and made it a square in honour of Oxum.</p><p>The photographs show the later grounds at Engenho Velho.</p><ul><li><a href="https://pesquisaescolar.fundaj.gov.br/pt-br/artigo/terreiro-casa-branca-ile-axe-iya-nasso-oka/">Fundação Joaquim Nabuco · Community history and the Boat of Oxum</a></li><li><a href="https://mpt.mp.br/pgt/noticias/livro-awure-interativo-3.pdf#page=165">Projeto Àwúre · Threats to the sacred grounds</a></li><li><a href="https://www.correio24horas.com.br/salvador/terreiro-da-casa-branca-fez-cerca-de-40-denuncias-de-invasao-em-23-anos-0423">Correio · The campaign for Praça de Oxum</a></li><li><a href="https://revistas.unifacs.br/index.php/rde/article/download/8770/5126#page=17">Revista de Desenvolvimento Econômico · The former petrol station</a></li></ul>`
  },
  cathedral: {
    label: "Metropolitan Cathedral", center: [-99.133, 19.434], zoom: 16,
    lead: "Catholics carried an image of Our Lady of Remedies to the cathedral to pray for rain. The Templo Mayor stood nearby.",
    history: `<p>In times of drought, Catholics brought the image of Our Lady of Remedies to the cathedral in procession. Historians have used records of prayers for rain to trace droughts in the Valley of Mexico.</p>
      <p>The cathedral stands beside the ruins of the Templo Mayor. Beneath the Sagrario, the church adjoining the cathedral, archaeologists found part of another building, the Temple of the Sun.</p>
      <ul><li><a href="https://www.igeograf.unam.mx/Geodig/antologia/index.html/pdf/32_garza.pdf#page=6">Garza Merodio · Processions and drought</a></li>
      <li><a href="https://lugares.inah.gob.mx/es/node/5900">INAH · Archaeology beneath the Sagrario</a></li></ul>`
  },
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
    history: `<p><b>9 February 2011</b> · <a href="https://commons.wikimedia.org/wiki/File:Port-Vila_cath_Sacre_Coeur.JPG">Gérard Janot</a> photographed the exterior.</p>
      <p><b>9 July 2013</b> · <a href="https://commons.wikimedia.org/wiki/File:PortVilaCathedral.jpg">Torbenbrinker</a> photographed the interior. The two views leave the dates of services open.</p>
      <p>Both photographs are available under <a href="https://creativecommons.org/licenses/by-sa/3.0/">CC BY-SA 3.0</a>. Map data © <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a> (ODbL).</p>`
  },
  kohekohe: {
    label: "Āwhitu Peninsula", center: [174.63,-37.13], zoom: 9,
    lead: "The former owner recalls Easter services after 1976, the last year on the plaque. The map shows the peninsula to protect a private home.",
    history: `<p><b>1886–1976</b> · The plaque dates Presbyterian worship at the church.</p>
      <p>The former owner recalls annual Easter services in later years. Photographs show a separate gathering in February 2019. The group lost access in 2021. The date of the last service remains unknown.</p>`
  },
  "al-noor": {
    ...city, lead: "At the door of Masjid Al Noor, Ruby Jones turns a welcome into a lament. Sarah Rowlands photographed the entrance and the men at prayer. The map shows Christchurch.",
    history: `<p>Beside the door, two women hold each other. <a href="https://www.rubyalicerose.com/about">Ruby Jones</a> drew them after the attacks on the two Christchurch mosques on 15 March 2019.</p><p>The opening words, “This is your home,” read as a welcome at the door of a mosque. With “should have been safe here,” the picture becomes a lament. Both women have their arms around the other. Which one is offering comfort?</p><p>In <a href="https://www.sarahrowlands.co.nz/places-of-faith">Sarah Rowlands’ photographs</a> the men face away from the camera. At the next cut, most have lowered their foreheads to the carpet. Two pray from chairs.</p><p>Photographs © Sarah Rowlands Photography, Places of Faith. Words and illustration beside the door © Ruby Jones. The film uses these photographs with permission. The soundtrack is synthesised.</p>`
  },
  "linwood": {
    ...city, lead: "Sarah Rowlands photographed men at prayer in a hall that came down in 2023. The map shows Christchurch.",
    history: `<p>A white curtain hangs inside a red one. The light coming through the cloth falls on the carpet. From the back of the room, <a href="https://www.sarahrowlands.co.nz/places-of-faith">Sarah Rowlands</a> photographed the men at prayer.</p><p>On 20 November 2023, <a href="https://www.1news.co.nz/2023/11/20/christchurchs-linwood-mosque-demolished-after-2019-attacks/">1News reported the demolition of the building</a>.</p><p>Photographs © Sarah Rowlands Photography, Places of Faith. The film uses these photographs with permission. The soundtrack is synthesised.</p>`
  }
};
const collectionCredits = document.createElement("section");
collectionCredits.innerHTML = "<h3>Stories from seven continents</h3><p>Each film has its own history, image credits and sources. Choose Explore place to read them on the map.</p>";
for (const entry of programme) {
  const { place } = cities.get(entry.id);
  destinations[entry.id] = entry;
  const details = document.createElement("details");
  const summary = document.createElement("summary");
  summary.textContent = entry.label + " · " + place.place;
  details.append(summary);
  // The same static story is available from Credits and the map pin.
  details.addEventListener("toggle", () => {
    if (details.open && details.children.length === 1) {
      details.insertAdjacentHTML("beforeend", entry.history);
      for (const link of details.querySelectorAll("a")) {
        link.target = "_blank";
        link.rel = "noopener noreferrer";
      }
    }
  });
  collectionCredits.append(details);
}
credits.append(collectionCredits);
for (const [id, film] of additions) destinations[id] = film;
for (const [id, destination] of Object.entries(destinations)) {
  const {key,way} = byDestination.get(id);
  Object.assign(destination,{key,way});
}
const restore = document.getElementById("cinema-return");
const undo = document.getElementById("film-nav");
document.getElementById("film-list").onclick = openCinema;
const area = document.getElementById("film-area");
let previous;
function dismissNotes() {
  draft.close();
  reader.close();
  removePin();
  area.hidden = true;
  area.replaceChildren();
}
function clearCards() {
  dismissNotes();
  document.querySelector(".place-card-popup .maplibregl-popup-close-button")?.click();
}
// browser history has already chosen a new map view. clear only cinema’s overlays.
window.addEventListener("hashchange", event => {
  if (!event.oldURL || savedPlace()) return;
  const from = new URLSearchParams(new URL(event.oldURL).hash.slice(1));
  if (!from.has("cinema")) return;
  // detach pending map work before another film can open.
  leaving?.abort();
  leaving = null;
  nextRoute = null;
  // clear the selection before close fires so a late video event cannot return to the film.
  if (selected) stop();
  if (dialog.open) dialog.close();
  dismissNotes();
  previous = null;
  restore.hidden = undo.hidden = true;
  if (document.activeElement === document.body) map.getCanvas().focus({preventScroll:true});
  document.getElementById("cinema-arrived").textContent = "";
});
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
const pages = new Map();
function creditsFor(page) {
  if (!pages.has(page)) {
    pages.set(page, readPage("credits-" + page + ".json").catch(error => {
      pages.delete(page);
      throw error;
    }));
  }
  return pages.get(page);
}
function element(tag, ...children) {
  const node = document.createElement(tag);
  node.append(...children);
  return node;
}
function reference(name, url) {
  const target = new URL(url);
  if (target.protocol !== "https:" || target.username || target.password) throw new Error("Unexpected link");
  const a = element("a", name);
  a.href = target.href;
  a.target = "_blank";
  a.rel = "noopener noreferrer";
  return a;
}
async function libraryNotes(place, box, notice) {
  box.setAttribute("aria-busy", "true");
  notice.removeAttribute("data-ready");
  notice.textContent = "Loading history and sources…";
  box.replaceChildren();
  try {
    const data = (await creditsFor(place.page))[place.id];
    const section = document.createDocumentFragment();
    if (place.precision === "area") section.append(element("p", "The map shows the surrounding area."));
    for (const text of data.story || []) section.append(element("p", text));
    if (data.story) section.append(element("h3", "In the film"));
    for (const [heading, line] of place.scenes) section.append(element("p", element("b", heading), " · ", line));
    section.append(element("h3", "Sources"), element("ul", ...data.sources.map(pair => element("li", reference(...pair)))));
    const rights = reference("CC BY-SA 4.0", "https://creativecommons.org/licenses/by-sa/4.0/");
    const images = element("ol");
    for (const [i, [page, name, year, licence, url, creditNote]] of data.images.entries()) {
      const image = reference(name, page);
      const permission = reference(licence, url);
      const scene = " · Image " + (i + 1) + ", " + year + " · Scene “" + place.scenes[i][0] + "”";
      image.setAttribute("aria-label", name + scene);
      permission.setAttribute("aria-label", licence + scene);
      const credit = element("li", image, " (" + year + ") · ", permission);
      if (creditNote) credit.append(" · " + creditNote);
      if (data.cover === i + 1) credit.append(" · Cover");
      images.append(credit);
    }
    section.append(element("h3", "Images in order of appearance"),
      element("p", "We cropped and reframed the original images. Some dates on screen refer to a scan or upload. The credits below give the dates we could verify."), images,
      element("p", "Simulated flight with ", reference("NASA Blue Marble",
        "https://science.nasa.gov/earth/earth-observatory/blue-marble-next-generation/base-topography/"),
        " and clouds adapted from ", reference("Solar System Scope", "https://www.solarsystemscope.com/textures/"),
        " (", reference("CC BY 4.0", "https://creativecommons.org/licenses/by/4.0/"), ")."),
      element("p", "Film and cover © Places of Worship project, ", rights, ". Original instrumental music."));
    box.replaceChildren(section);
    notice.setAttribute("data-ready", "");
    requestAnimationFrame(() => {
      if (reader.open && reader.contains(notice)) notice.textContent = "History and sources loaded.";
    });
  } catch {
    const retry = element("button", "Try again");
    retry.type = "button";
    retry.onclick = () => {
      reader.querySelector("button").focus();
      libraryNotes(place, box, notice);
    };
    notice.textContent = "Could not load the sources. Check your connection.";
    box.replaceChildren(retry);
  } finally {
    box.setAttribute("aria-busy", "false");
  }
}
function readHistory(place, name) {
  reader.innerHTML = '<button type="button">Close</button><h2 id="film-reader-title"></h2>' + (place.history || "");
  if (place.scenes) {
    const box = element("div");
    const notice = element("div");
    notice.setAttribute("role", "status");
    reader.append(notice, box);
  }
  reader.querySelector("h2").textContent = name;
  reader.querySelector("button").onclick = () => reader.close();
  for (const link of reader.querySelectorAll("a")) {
    link.target = "_blank";
    link.rel = "noopener noreferrer";
  }
  reader.showModal();
  reader.scrollTop = 0;
  if (place.scenes) libraryNotes(place, reader.lastElementChild, reader.querySelector('[role="status"]'));
}
function showPlace(id, place, name) {
  if (matchMedia("(max-width:700px), (max-height:480px)").matches) {
    document.querySelector(".maplibregl-ctrl-attrib.maplibregl-compact-show .maplibregl-ctrl-attrib-button")?.click();
  }
  area.innerHTML = `<button type="button" aria-label="Close place notes">×</button>
    <h2 id="film-area-title" tabindex="-1"></h2><div></div>
    <button type="button" class="film-history" aria-haspopup="dialog">Read history and sources</button>
    <button type="button">Contribute dated evidence</button>`;
  const title = area.querySelector("h2");
  title.textContent = name;
  const context = area.querySelector("div");
  if (places[place.key].precision === "area") {
    const scope = document.createElement("strong");
    scope.textContent = "Area only · " + place.label;
    context.append(scope, document.createElement("br"));
  }
  context.append(place.lead);
  const history = area.querySelector(".film-history");
  if (id === "belur" || id === "al-noor" || id === "port-vila") history.textContent = "About the photographs";
  if (place.scenes) history.textContent = "History, sources and image credits";
  if (id === "al-noor") history.textContent = "The drawing and the photographs";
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
  area.lastElementChild.onclick = () => evidence(id, place, name, Boolean(place.way));
  area.hidden = false;
  area.scrollTop = 0;
  title.focus({preventScroll:true});
}
document.addEventListener("keydown", e => {
  if (e.key === "Escape" && (area.contains(e.target) || e.target === map.getCanvas() || e.target === document.body) && !area.hidden && !dialog.open && !draft.open && !reader.open) area.firstElementChild.click();
});
function makeCard(choice) {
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
  explore.textContent = places[place.key].precision === "area" ? "Explore area" : "Explore place";
  const description = name + " · " + choice.querySelector(":scope > small").textContent;
  explore.setAttribute("aria-label", explore.textContent + " · " + description);
  const read = element("button", "Read history");
  read.type = "button";
  read.className = "read-history";
  read.setAttribute("aria-haspopup", "dialog");
  read.setAttribute("aria-label", "Read history and sources · " + description);
  read.onclick = () => {
    const target = card.dataset.destination || id;
    readHistory(destinations[target], byDestination.get(target).place);
  };
  card.append(choice, read, explore);
  explore.onclick = () => arrive(card.dataset.destination || id);
  choice.onclick = () => {
    selected = choice;
    playbackPlace = savedPlace();
    playbackFilm = savedFilm(playbackPlace);
    playbackDestination = card.dataset.destination || id;
    list.hidden = true;
    screen.hidden = false;
    dialog.removeAttribute("aria-labelledby");
    dialog.setAttribute("aria-label",name);
    video.setAttribute("aria-label",name);
    skip.textContent = explore.textContent;
    const folder = cities.has(id) || revisedFilms.has(id) || id === "kohekohe" ? programmeFolder(id) :
      places[place.key].collection === "world" ? filmsWorld :
      ["belur", "port-vila"].includes(id) ? "cinema/" : filmsNZ;
    const compact = folder !== "cinema/" && (matchMedia("(max-width: 650px)").matches || navigator.connection?.saveData);
    video.src = folder + assetFor(id) + (compact ? "-small" : "") + ".mp4";
    video.play().catch(error => {
      if (!["AbortError","NotAllowedError"].includes(error.name) && selected === choice) failed();
    });
    dialog.scrollTop = 0;
    back.focus();
  };
  return card;
}
async function arrive(id, fromMap = false) {
  if (leaving || (!fromMap && !dialog.open)) return;
  const arrival = new AbortController();
  leaving = arrival;
  const { signal } = arrival;
  try {
    const place = destinations[id];
    const name = byDestination.get(id).place;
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
    identify(place.key, id);
    if (playing && !map.loaded()) await new Promise(resolve => {
      function ready() {
        clearTimeout(timer);
        map.off("idle",ready);
        signal.removeEventListener("abort",ready);
        resolve();
      }
      const timer = setTimeout(ready,1800);
      signal.addEventListener("abort", ready, {once:true});
      map.on("idle",ready);
    });
    if (signal.aborted) return;
    if (playing && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
      const fade = dialog.animate([{opacity:1},{opacity:0}],{duration:550,fill:"forwards"});
      signal.addEventListener("abort", () => fade.cancel(), {once:true});
      await fade.finished.catch(()=>{});
      if (signal.aborted) return;
      dialog.close();
      fade.cancel();
    } else if (dialog.open) dialog.close();
    // a different map link or card can take over while the film fades.
    if (savedPlace() !== place.key || nextRoute) return;
    pinPlace(id, place);
    showPlace(id, place, name);
    document.getElementById("cinema-arrived").textContent = place.label + ". Return to previous map view is available.";
  } catch {
    if (signal.aborted) return;
    if (dialog.open) dialog.close();
    removePin();
    area.hidden = true;
    if (savedPlace() === destinations[id]?.key) identify(null);
    document.getElementById("cinema-arrived").textContent = "Could not open the film notes. Reopen Cinema to try again.";
  } finally {
    if (leaving === arrival) {
      leaving = null;
      undo.hidden = !previous;
      const resume = nextRoute;
      nextRoute = null;
      resume?.();
    }
  }
}
// Index text once. Keep the results grid small on phones and on slow connections.
const query = document.getElementById("cinema-query");
const normal = value => value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[’']/g, "");
const words = value => value.replace(/[^\p{L}\p{N}]+/gu, " ").trim();
const aliases = {
  AE:["UAE"], CD:["DR Congo","DRC","Democratic Republic of the Congo"], CG:["Republic of the Congo"],
  CI:["Ivory Coast","Côte d’Ivoire"], CN:["PRC","Mainland China","People’s Republic of China","中国","中國"],
  CV:["Cape Verde","Cabo Verde"], CZ:["Czech Republic"], GB:["Britain","Great Britain","UK","United Kingdom"], HK:["Hong Kong","香港"],
  KN:["Saint Kitts and Nevis","St Kitts and Nevis"], LC:["Saint Lucia","St Lucia"],
  VC:["Saint Vincent and the Grenadines","St Vincent and the Grenadines"],
  KR:["South Korea","Republic of Korea"], MM:["Myanmar","Burma"], MO:["Macao","Macau","澳门","澳門"],
  NZ:["New Zealand","Aotearoa"], PS:["Palestine","Palestinian territories"], PG:["Papua New Guinea","PNG"],
  RU:["Russia","Russian Federation","Россия","Российская Федерация"], TR:["Turkey","Türkiye"],
  ST:["São Tomé and Príncipe","São Tomé & Príncipe"],
  TW:["Taiwan","臺灣","台灣"], US:["USA","United States","United States of America"],
  VA:["Vatican City","Holy See"], VN:["Vietnam","Viet Nam"]
};
const regions = typeof Intl.DisplayNames === "function" ? new Intl.DisplayNames(["en"],{type:"region"}) : null;
const countryIndex = new Map();
const names = new Map();
for (const key of Object.keys(places)) {
  const code = key.slice(0,2);
  if (names.has(code) || code === "ZZ") continue;
  const words = [...(aliases[code] || []), regions?.of(code)].filter(Boolean).map(normal);
  names.set(code, words.join(" "));
  for (const word of words) countryIndex.set(word, code);
}
const cards = new Map();
for (const choice of grid.querySelectorAll("[data-film]")) {
  const id = choice.dataset.film;
  const options = targets.get(id).map(target => {
    const {key, place} = byDestination.get(target);
    const destination = destinations[target];
    const story = document.createElement("template");
    story.innerHTML = destination.history.split("<h3>Sources</h3>")[0];
    const narrative = normal([place, destination.label, destination.theme, destination.lead, story.content.textContent].join(" "));
    const search = normal([key, choice.textContent, narrative, names.get(key.slice(0,2))].join(" "));
    return {key, target, name: place, narrative, search};
  });
  const visible = normal([choice.textContent, ...options.map(o => o.narrative)].join(" "));
  const text = options.map(o => o.search).join(" ");
  cards.set(id, {options, text, phrases:" " + words(visible) + " ", card: makeCard(choice)});
}
const order = Array.from(cards.keys());
for (const key of ["linwood", "knox", "belur", "mexico", "bangkok"].reverse()) {
  const i = order.indexOf(key);
  if (i > 6) order.splice(7,0,...order.splice(i,1));
}
for (const f of additions.values()) {
  // Additional mentions of a country must appear in the film, outside the search aliases.
  const visible = normal([f.place, f.label, f.title, f.theme, f.lead, ...f.scenes.flat()].join(" "));
  // the visible text and country aliases have already been normalised.
  const text = [f.key.toLowerCase(), visible, names.get(f.key.slice(0,2))].join(" ");
  cards.set(f.id, {options: [{key:f.key, target:f.id, name:f.place}], text, phrases:" " + words(visible) + " "});
}
// Preserve the opening sequence and interleave older titles with the new films.
const fresh = Array.from(additions.keys());
const sequence = order.slice(0,7);
let j = 0;
for (const [index, id] of fresh.entries()) {
  sequence.push(id);
  if (index % 5 === 4 && j + 7 < order.length) sequence.push(order[7 + j++]);
}
sequence.push(...order.slice(7 + j));
list.querySelector("#cinema-title small").textContent = cards.size.toLocaleString("en") + " films";
if (unavailable) grid.before(element("p", "Only the earlier films are available. Reload the map online to see the full programme."));
const perPage = 48;
let currentPage = 0;
let results = sequence;
function pageControls(position) {
  const nav = element("nav");
  nav.className = "film-pages";
  nav.setAttribute("aria-label", "Film results " + position);
  const prev = element("button", "Previous");
  const next = element("button", "Next");
  const range = element("span");
  prev.type = next.type = "button";
  prev.onclick = () => displayPage(currentPage - 1, true);
  next.onclick = () => displayPage(currentPage + 1, true);
  nav.append(prev, range, next);
  return {nav, prev, next, range};
}
const topPages = pageControls("above the list");
const bottomPages = pageControls("below the list");
const tools = element("div");
tools.className = "film-tools";
grid.before(tools);
tools.append(query.closest(".catalogue-search"), topPages.nav);
grid.after(bottomPages.nav);
function cardFor(id) {
  const item = cards.get(id);
  if (!item.card) item.card = makeCard(filmButton(additions.get(id)));
  return item.card;
}
function displayPage(page, focus = false) {
  currentPage = page;
  const start = currentPage * perPage;
  const visible = results.slice(start,start + perPage);
  grid.replaceChildren(...visible.map(cardFor));
  for (const img of grid.querySelectorAll("img[data-src]")) {
    img.src = img.dataset.src;
    delete img.dataset.src;
  }
  for (const {nav, prev, next, range} of [topPages, bottomPages]) {
    nav.hidden = results.length <= perPage;
    range.textContent = visible.length ? (start + 1) + "–" + (start + visible.length) + " of " + results.length : "";
    prev.disabled = start === 0;
    next.disabled = start + visible.length >= results.length;
  }
  if (focus) {
    dialog.scrollTop = 0;
    const first = grid.querySelector("[data-film]");
    first?.focus({preventScroll:true});
    first?.querySelector(".watch")?.scrollIntoView({block:"nearest"});
  }
}
function reveal(id) {
  if (cards.get(id).card?.isConnected) return;
  let index = results.indexOf(id);
  if (index < 0) {
    query.value = "";
    filterFilms();
    index = results.indexOf(id);
  }
  displayPage(Math.floor(index / perPage));
}
function filterFilms() {
  const value = normal(query.value.trim());
  const prefix = /^[a-z]{2}-$/.test(value);
  const country = prefix ? value.slice(0,2).toUpperCase() : countryIndex.get(value);
  const phrase = " " + words(value) + " ";
  const related = [];
  const terms = value.split(/\s+/);
  results = sequence.filter(id => {
    const {card, options, text, phrases} = cards.get(id);
    const inCountry = country && options.some(o => o.key.startsWith(country + "-"));
    if (country) {
      if (!inCountry && (prefix || !phrases.includes(phrase))) return false;
    } else if (!terms.every(word => text.includes(word))) return false;
    if (options.length > 1) {
      // One film can visit two sites. Keep the selected number and destination together.
      const fragments = terms.filter(term => /\d/.test(term) && options.some(o => normal(o.key).includes(term)));
      const byId = fragments.length ? options.filter(o => fragments.every(term => normal(o.key).includes(term))) : [];
      // A shared synopsis can mention both sites. Prefer words from a single site's name.
      const named = options.filter(o => normal(o.name).split(" ").some(word =>
        terms.some(term => term.length >= 3 && word.startsWith(term))));
      const byText = options.filter(o => terms.every(term => o.search.includes(term)));
      const match = options.find(o => terms.includes(normal(o.key))) ||
        (byId.length === 1 && byId[0]) ||
        options.find(o => value.includes(normal(o.name))) ||
        (byText.length === 1 && byText[0]) ||
        (named.length === 1 && named[0]) || byText[0] || options[0];
      card.dataset.destination = match.target;
      card.dataset.placeId = match.key;
      card.querySelector(".film-id").textContent = "Cinema ID · " + match.key;
      const explore = card.querySelector(".explore");
      const description = match.name + " · " + card.querySelector("[data-film] > small").textContent;
      explore.setAttribute("aria-label", explore.textContent + " · " + description);
      card.querySelector(".read-history").setAttribute("aria-label", "Read history and sources · " + description);
    }
    // A place name may also occur elsewhere, as in Savannah, Georgia.
    if (country && !inCountry) {
      related.push(id);
      return false;
    }
    return true;
  });
  const domestic = results.length;
  results.push(...related);
  displayPage(0);
  const count = results.length;
  let summary = count ? count + (count === 1 ? " film" : " films") : "No films found. Try another name.";
  if (related.length) {
    const countryName = regions?.of(country) || query.value.trim();
    summary = domestic + (domestic === 1 ? " film in " : " films in ") + countryName +
      " · " + related.length + (related.length === 1 ? " other mention" : " other mentions");
  }
  query.nextElementSibling.textContent = value ? summary : "";
}
query.addEventListener("input", filterFilms);
filterFilms();
function finish() {
  if (selected) arrive(playbackDestination);
}
skip.onclick = finish;
// back can deliver an ended event before hashchange. cancel playback on traversal,
// including between histories at one address. map controls also use replaceState
// to update the camera without navigating away from the film.
window.addEventListener("popstate", () => {
  if (!selected || leaving) return;
  const key = savedPlace();
  if (key === playbackPlace && savedFilm(key) === playbackFilm) return;
  stop();
  if (dialog.open) dialog.close();
}, { capture: true });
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
  if (dialog.open) return;
  stop();
  if (previous && !leaving) {
    undo.hidden = false;
    if (document.activeElement === document.body) document.getElementById("film-list").focus();
  }
});

// An older launcher may already handle its own identifiers. In that case
// route only the additional links, leaving its existing listeners intact.
const legacy = document.getElementById("cinema-start")?.dataset.placeLinks === "true";
let pending;
function routeLink(key, current) {
  clearTimeout(pending);
  if (key) pending = setTimeout(() => { if (current()) explorePlace(key, current); }, 0);
}
const older = document.getElementById("cinema-start")?.dataset.placeLinks === "20261216ac";
const cityLauncher = document.getElementById("cinema-start")?.dataset.placeLinks === "20261217cc";
const firstWorld = document.getElementById("cinema-start")?.dataset.placeLinks === "20261218ga";
if (legacy || older || cityLauncher || firstWorld) {
  const read = () => {
    const key = savedPlace();
    const item = places[key];
    const unhandled = item && (firstWorld ? additions.has(item.films[0]) :
      cityLauncher ? item.films[0].startsWith("world-") || additions.has(item.films[0]) :
      item.collection === "cities" || (legacy && item.collection === "world"));
    const film = savedFilm(key);
    if (unhandled || (key && (!item || film !== null))) routeLink(key, () => savedPlace() === key && savedFilm(key) === film);
    else clearTimeout(pending);
  };
  window.addEventListener("hashchange", read);
  read();
} else connectPlaces(routeLink);
