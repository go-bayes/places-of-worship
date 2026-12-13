// region-map.js — the shared runtime for the country research maps
// (apps/regions/<cc>/). one module, thin per-country pages: all map and
// census logic lives here; the whole country-specific surface arrives in
// window.REGION_CONFIG, and the page chrome is injected into #region-root
// so per-country html carries no structure that can drift. extracted from
// apps/regions/nz/index.html and apps/regions/vu/index.html as the union
// of both forks — behaviour keys on data and config, never on country
// (see docs/development/regional-map-consistency.md and ./DRIFT-REPORT.md).
// loads as a classic script from the page's own directory, so relative
// fetches (data/…, ../../../schemas/…) resolve against the page location.
// the whole country-specific surface: copy, camera, census levels, geocode
// bias, cross-links. everything below reads this and the data products.
const RC = window.REGION_CONFIG;
// contribute routes (jb 2026-09-03): the portal and review links come from
// the page's own wordmark config, so a page without a portal gets the osm
// route alone; a github link, when present, stands in as "about the project"
const CONTRIBUTE_ROUTES = (() => {
  const links = RC.wordmarkLinks || [];
  const byId = (id) => links.find((link) => link && link.id === id) || null;
  return {
    portal: byId("verification-link"),
    review: byId("review-link"),
    repo: links.find((link) => link && /github\.com/.test(String(link.href || ""))) || null,
    // the sources and credits page, when the page names one: the map's
    // credits link it, so a phone visitor reaches it after the first-visit card
    sources: byId("wordmark-sources"),
  };
})();
const CONTRIBUTE_LINK_IDS = new Set(["verification-link", "review-link", "wordmark-repo"]);
// the shared portal (apps/regions/nz/verification.html) opens for any
// country by code (pr-h1); every page routes there when its config names
// no portal of its own (jb ruling r-h1, 2026-09-03)
const PORTAL_BASE = `${RC.regionsBase || "../"}nz/`;
const SHARED_BASE = RC.sharedBase || `${RC.regionsBase || "../"}../shared/`;
// the tiles name a place's country by iso code; the portal keys on the
// project code where the two differ
const PROJECT_CODE_FOR_ISO = { gb: "uk" };
function projectCountryCode(code) {
  const key = String(code || "").toLowerCase();
  return PROJECT_CODE_FOR_ISO[key] || key;
}
if (!RC) {
  throw new Error("REGION_CONFIG missing");
}
document.title = RC.title;

// depth-sensitive bases: country pages sit one level deeper than the
// global map, so every hub/handoff/manifest path rides regionsBase and
// the taxonomy rides schemaBase — no runtime path counting
const REGIONS_BASE = RC.regionsBase || "../";
// the definition guide, and its sentence on how the map's counts relate to
// the project's reviewed criteria
const GUIDES_BASE = SHARED_BASE.replace(/shared\/$/, "guides/");
const COUNTS_ABOUT_HREF = `${GUIDES_BASE}definition.html#map-counts`;
const SCHEMA_BASE = RC.schemaBase || "../../../schemas/";

// @chrome-markup-begin
// the chrome's markup, built from the page config alone: the runtime renders
// it into #region-root, and scripts/build_boot_shell.mjs writes the same
// first screen (the summary pill, the first-visit card and the bar) into each
// page's html, so the page's own controls paint before the map library has
// arrived. pure functions of the config, so the two never drift

// line icons for the phone action bar (ui suggestions item 4): icon over
// label on phones; the desktop sheet hides them, so the row there reads
// as before
function barIcon(paths) {
  return `<svg class="bar-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${paths}</svg>`;
}
const SEARCH_ICON = barIcon('<circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/>');
const CLOSE_ICON = barIcon('<path d="M6 6l12 12M18 6 6 18"/>');
const CONTRIBUTE_ICON = barIcon('<path d="M12 5v14M5 12h14"/>');
const LIST_ICON = barIcon('<path d="M9 6h11M9 12h11M9 18h11"/><circle cx="4.5" cy="6" r="1.2"/><circle cx="4.5" cy="12" r="1.2"/><circle cx="4.5" cy="18" r="1.2"/>');
const DATA_ICON = barIcon('<path d="M4 20V10M10 20V4M16 20v-8M22 20H2"/>');
// the first-visit card is short: a title, one sentence of the page's intro,
// the starts and Got it. the rest of the intro and its bullets belong to the
// page's "About this map", which the card links from its title row; the copy
// itself stays in each page's config, only its arrangement is decided here
function onboardCopy(onboarding) {
  const intro = String((onboarding && onboarding.intro) || "").trim();
  // a sentence ends at . ! or ? followed by space and a capital, a digit,
  // an opening quote or bracket, or markup
  const sentences = intro ? intro.split(/(?<=[.!?])\s+(?=[A-Z0-9<“"‘(])/) : [];
  const about = ((onboarding && onboarding.links) || []).find((link) => link && /^about this map$/i.test(String(link.label || "").trim()));
  return { lead: sentences[0] || "", about: about ? { label: about.label, href: about.href } : null };
}
// the key under which a page remembers its dismissed first-visit card: per
// country, so one country's "got it" does not silence the card everywhere;
// the global map names its own key in config
function onboardStorageKey(rc) {
  return rc.onboardStorageKey || `pow-${String(rc.countryCode || "").toLowerCase()}-onboard-dismissed`;
}
// the first-visit card. config copy is author-controlled html, as elsewhere
// in this file. the boot copy is the same card, shown at once and inert
// until the runtime replaces it
function onboardCardMarkup(rc, opts = {}) {
  const onboarding = rc.onboarding || {};
  const parts = onboardCopy(onboarding);
  const about = parts.about ? `<a class="onboard-about" href="${parts.about.href}">${parts.about.label}</a>` : "";
  const shell = opts.boot
    ? `<div id="onboard" class="visible boot-onboard" inert>`
    : `<div id="onboard" role="region" aria-labelledby="onboard-heading">`;
  if (onboarding.compact) return `${shell}
    <div class="start-strip">
      <button id="start-menu" type="button" aria-expanded="false" aria-controls="start-choices"><span id="onboard-heading">${onboarding.title}</span> <span aria-hidden="true">＋</span></button>
      <button id="onboard-dismiss" type="button" aria-label="Dismiss">×</button>
    </div>
    <div id="start-choices" hidden><div class="onboard-actions"></div>${about}</div>
  </div>`;
  // a card the visitor reads first, not a dialog: it is first in the order
  // of keys and holds no focus
  return `${shell}
    <div class="onboard-body">
      <div class="onboard-head"><h2 id="${opts.boot ? "onboard-heading-boot" : "onboard-heading"}">${onboarding.title}</h2>${about}</div>
      ${parts.lead ? `<p>${parts.lead}</p>` : ""}
    </div>
    <div class="onboard-actions">
      <button type="button" id="onboard-dismiss">${onboarding.dismiss || "Got it"}</button>
    </div>
  </div>`;
}
// the summary pill and its wrapper: the global map keeps its top-centre
// #counts-wrap, country pages #top-left-controls. it opens reading
// "Loading map…" until the map library has drawn
const SUMMARY_LOADING_MAP = "Loading map…";
function summaryWrapOpen(rc) {
  return rc.keyPlacement === "top-centre"
    ? `<div id="counts-wrap" class="shell-top-centre">`
    : `<div id="top-left-controls">`;
}
// the action bar: Search, Near Me, Places, the data maps pill and, on a
// phone, Contribute. a phone shows five cells: the data pill's two zones
// fold into one cell that opens the country list, whose first row is the
// pill's own action (the census switch or the offer of another country)
function bottomBarMarkup(rc, opts = {}) {
  const regionsBase = rc.regionsBase || "../";
  const cellLabel = rc.countryCode ? `${String(rc.countryCode).toUpperCase()} Data` : "Data";
  const shell = opts.boot
    ? `<div id="bottom-actions" class="shell-bottom-centre boot-bar" inert aria-hidden="true">`
    : `<div id="bottom-actions" class="shell-bottom-centre">`;
  return `${shell}
    <button id="dock-toggle" class="shell-pill bar-cell" type="button">${SEARCH_ICON}<span class="bar-label"><span class="bar-label-long">Search &amp; Filters</span><span class="bar-label-short">Search</span></span></button>
    <button id="filters-clear" class="shell-pill" type="button" hidden aria-label="Clear filters"></button>
    <button id="near-me" class="shell-pill bar-cell" type="button" aria-pressed="false"><span class="nm-dot" aria-hidden="true"></span><span class="bar-label">Near Me</span></button>
    <button id="places-toggle" class="shell-pill bar-cell" type="button" aria-expanded="false" aria-controls="places-panel">${LIST_ICON}<span class="bar-label">Places</span></button>
    <div id="datamaps-pill" class="shell-pill">
      <a id="datamaps-go" href="${regionsBase}" title="Country data maps"><span class="dm-label-long">Data Maps</span><span class="dm-label-short">Data</span></a>
      <button id="datamaps-caret" type="button" aria-label="Search all country data maps">${DATA_ICON}<span class="dm-cell-label bar-label">${cellLabel}</span><span class="dm-caret-word">Countries</span><span class="dm-caret-glyph" aria-hidden="true">▴</span></button>
    </div>
    <button id="contribute-go" class="shell-pill bar-cell" type="button" aria-expanded="false" aria-controls="contribute-panel" title="Correct or add a place">${CONTRIBUTE_ICON}<span class="bar-label">Contribute</span></button>
  </div>`;
}
// the first screen written into each page: the pill in its loading state,
// the first-visit card (hidden by the page's head script once dismissed)
// and the bar, all inert until the runtime replaces them
function bootShellMarkup(rc) {
  return `<div id="map" class="boot-map"></div>
  ${summaryWrapOpen(rc)}<div id="key-wrap"><div id="counts-bar"><span id="counts-toggle" class="shell-pill boot-pill" role="status"><span class="key-text">${SUMMARY_LOADING_MAP}</span></span></div></div></div>
  ${onboardCardMarkup(rc, { boot: true })}
  ${bottomBarMarkup(rc, { boot: true })}`;
}
// @chrome-markup-end

// the address service a lookup goes to, and the line under the search field
// for each state of the address-suggestion switch
const ADDRESS_SERVICE = "Photon";
const SEARCH_NOTE_LOCAL = "Suggestions come from this device; your text and the map's rough centre go to the Photon address service (or, failing that, Nominatim) only when you choose “Look up as an address” or press Enter.";
const SEARCH_NOTE_SUGGEST = "Address suggestions are on: what you type goes to the Photon address service as you type, with the map's rough centre. Tradition words stay on this device.";

// ── page chrome ─────────────────────────────────────────────────────
// injected rather than authored per country so the structure cannot
// drift between forks; only the copy (onboarding, wordmark links) comes
// from config. the markup is verbatim from the source pages.
(function renderChrome() {
  const root = document.getElementById("region-root");
  if (!root) {
    throw new Error("#region-root missing");
  }
  // the chrome tokens in map-shell.css are scoped to this class, so the
  // light working tools that link the same sheet keep their own ink
  root.classList.add("map-chrome");
  // the page's one landmark and its one first-level heading
  root.setAttribute("role", "main");
  // a country page keeps a visible way back to the global map on phones,
  // where the wordmark that carries it hides
  const globalLink = (RC.wordmarkLinks || []).find((link) => link && link.id === "wordmark-global");
  const globalBack = globalLink
    ? `<a id="global-back" class="shell-pill" href="${globalLink.href}" aria-label="Global map"><span aria-hidden="true">←</span><span class="global-back-word"> Global map</span></a>`
    : "";
  // wordmark: config links lead; the contribute entry and theme select are
  // shared. the portal and review links move into the contribute panel
  const wordmarkLinks = (RC.wordmarkLinks || [])
    .filter((link) => !CONTRIBUTE_LINK_IDS.has(link.id))
    .map((link) => `<a id="${link.id}" href="${link.href}" ${link.external ? 'target="_blank" rel="noopener" ' : ""}title="${link.title}">${link.label}</a>`)
    .join("\n    ");
  // census chrome renders only where a page declares census or overlay
  // data; tested on RC directly because the chrome renders before
  // CENSUS_LEVELS binds. a censusless page (the global map) gets no
  // census element at all, which is what keeps the census machinery inert
  const hasCensusConfig = Boolean(RC.censusLevels || RC.overlays);
  // the stylesheets seat the onboarding card below the census row
  root.classList.toggle("has-census", hasCensusConfig);
  const censusChrome = hasCensusConfig ? `  <!-- census data control: options, colour key and time slider; front and
       centre (jb 2026-07-09) now the top strip has room. the pill is split:
       the census-data half toggles the panel while the layer is on and turns
       the layer back on while it is off (jb 2026-10-14); the points half is
       the place-dot mode select promoted out of the panel so it cannot be
       missed -->
  <div id="top-center-controls">
  <div id="census-wrap">
    <div id="data-pill" class="shell-pill">
      <button id="census-toggle" type="button" aria-controls="census-panel" aria-expanded="false">
        <span class="census-label-long">Show ${RC.dataNoun || "Census"} Data</span><span class="census-label-short">${RC.dataNoun || "Census"}</span><span class="census-caret" aria-hidden="true">▾</span>
      </button>
      <span id="census-partial-tag" hidden>Partial layer</span>
      <select id="censusPoints" class="shell-pill-select" aria-label="Place dots"></select>
    </div>
    <!-- the folded panel (ui suggestions item 1, 2026-11-03): one bar that
         names what the overlay shows, so the map is legible without
         opening the panel; the whole bar opens it -->
    <div id="census-fold-row" hidden>
    <button id="census-fold" class="shell-pill" type="button" aria-controls="census-panel" aria-expanded="false" hidden>
      <span class="census-fold-dot" aria-hidden="true"></span>
      <span class="census-fold-text"><span class="census-fold-metric"></span><span class="census-fold-frame"></span><span class="census-fold-level"></span></span>
      <span class="census-fold-change"><span class="census-fold-change-long">Change measure or year</span><span class="census-fold-change-short">Change</span> <span aria-hidden="true">▾</span></span>
    </button>
    <button id="census-select-area" class="shell-pill" type="button" aria-controls="census-panel">Select an area</button>
    <button id="census-switch" class="shell-pill" type="button" aria-pressed="true"><span class="layer-check" aria-hidden="true">✓</span><span class="census-switch-text">${RC.dataNoun || "Census"} data</span></button>
    </div>
    <section id="census-panel" hidden aria-labelledby="census-panel-heading">
      <h2 id="census-panel-heading" class="sr-only">${RC.dataNoun || "Census"} data</h2>
      <!-- phone-only dismiss: the panel covers half a phone screen, and
           field-testing (jb 2026-07-16) showed the census button's caret
           is not discovered as the way to clear it; the X collapses via
           the same state as the button, which stays the reopen path -->
      <button id="census-close" type="button" aria-label="Hide the data panel"><span aria-hidden="true">×</span></button>
      <!-- dataset passport: the panel names its own contents — who measured,
           what construct, which geography and wave — with the evidence one
           tap away (design record: docs/development/sidebar-design-space-2026-07.md) -->
      <div id="census-passport" hidden></div>
      <div id="census-options">
        <!-- domain select: hidden until a page declares two or more
             overlay domains (multi-domain-overlay-design.md §3) -->
        <select id="censusDomain" aria-label="Data domain" hidden></select>
        <select id="censusSource" aria-label="Data source" hidden></select>
        <select id="censusMetric" aria-label="${RC.dataNoun || "Census"} metric"></select>
        <select id="censusLevel" aria-label="${RC.dataNoun || "Census"} geography"></select>
      </div>
      <!-- an area by name: the same list the map's areas draw from, so a
           keyboard reaches any area without the map -->
      <div id="census-area-row">
        <label for="census-area-input" class="census-area-label">Find an area</label>
        <input id="census-area-input" type="text" role="combobox" aria-autocomplete="list" aria-expanded="false" aria-controls="census-area-list" autocomplete="off" spellcheck="false" placeholder="Type an area name">
        <ul id="census-area-list" class="suggest-list" role="listbox" aria-label="Areas" hidden></ul>
        <p class="census-area-hint">Or tap an area on the map while this panel is open.</p>
        <button type="button" id="census-area-pick" class="census-area-pick">Choose on map</button>
        <p id="census-area-status" class="sr-only" role="status" aria-live="polite"></p>
      </div>
      <div id="census-points-row">
        <label id="census-points-future" hidden>
          <input id="censusPointsFuture" type="checkbox">
          <span>show later foundations</span>
        </label>
      </div>
      <div id="census-partial-note" hidden></div>
      <div id="census-legend">
        <div id="census-legend-scale"></div>
        <div id="census-time" hidden></div>
      </div>
      <details id="census-evidence" hidden>
        <summary>About these data</summary>
        <div id="census-evidence-body"></div>
      </details>
    </section>
  </div>
  </div>` : "";
  root.innerHTML = `
  <h1 class="sr-only">${escText(RC.title || "religionmap.org")}</h1>
  <div id="map"></div>
  <div id="tile-status" aria-hidden="true">Loading tiles…</div>
  <div id="click-hint" class="shell-toast" role="status" aria-live="polite"></div>
  <!-- one polite line a screen reader hears after an action (a filter, a
       tradition shown alone, a pin placed), and the map's keys -->
  <p id="map-status" class="sr-only" role="status" aria-live="polite"></p>
  <p id="map-keys" class="sr-only">Arrow keys move the map; plus and minus zoom in and out. While reporting a missing place, Enter drops the pin at the centre of the map.</p>
  <!-- standing states: a failure stays on screen with its way out, and the
       pin placement for a missing place says what to do until it is done -->
  <div id="map-banner" class="shell-banner" role="alert" hidden>
    <p id="map-banner-text"></p>
    <button type="button" id="map-banner-retry">Retry</button>
    <button type="button" id="map-banner-dismiss" class="shell-banner-quiet" hidden>Dismiss</button>
  </div>
  <div id="report-banner" class="shell-banner" role="status" hidden>
    <p id="report-banner-text"></p>
    <a id="report-join" class="shell-banner-link" href="#" hidden>Ask to join</a>
    <button type="button" id="report-cancel">Cancel</button>
  </div>
  ${onboardCardMarkup(RC)}
  <div id="wordmark" class="shell-pill shell-top-right shell-divided">
    ${wordmarkLinks}
    <button id="contribute-toggle" type="button" aria-expanded="false" aria-controls="contribute-panel" title="Correct or add a place">Contribute</button>
    <select id="basemapSelect" class="shell-pill-select" aria-label="Map style" title="Map style"></select>
  </div>
  <!-- one way in to correcting and adding, on every layout: the wordmark's
       Contribute opens it under the pill on a desktop, the bar's Contribute
       as a sheet above the bar on a phone. the routes render on open -->
  <section id="contribute-panel" class="shell-panel" hidden aria-labelledby="contribute-heading">
    <div class="panel-head">
      <h2 id="contribute-heading" tabindex="-1">Correct or add a place</h2>
      <button type="button" id="contribute-close" class="panel-close" aria-label="Close"><span aria-hidden="true">×</span></button>
    </div>
    <div id="contribute-osm-route"></div>
    <div id="contribute-routes"></div>
    <!-- a missing place: the invitation comes first, before any pin -->
    <div id="contribute-report" class="panel-invited">
      <h3 id="report-missing-heading" class="panel-sub">Report a missing place</h3>
      <p id="report-missing-note" class="invited-note">Sending a missing place to the project needs an invitation. You can place a pin to try it first.</p>
      <div class="invited-actions"><span id="report-missing-join"></span><button type="button" id="report-missing" class="panel-action" aria-describedby="report-missing-note">Try placing a pin</button></div>
    </div>
    <p class="panel-note">A reviewer checks each submission against evidence before the record changes.</p>
    <div id="contribute-minor"></div>
  </section>
  <button id="corner-reset" class="shell-pill shell-top-right" type="button" aria-label="Set North">
    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path d="M12 3L17 12L7 12L12 3Z" fill="#ef4444"/>
      <path d="M7 12L17 12L12 21L7 12Z" fill="currentColor" opacity="0.45"/>
      <text x="12" y="15" text-anchor="middle" font-size="8.5" font-weight="800" fill="#f8fafc" font-family="system-ui, sans-serif">N</text>
    </svg>
  </button>
  <button id="corner-refresh" class="shell-pill shell-bottom-left" type="button" aria-label="Reset map" title="Reset map">
    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
      <path d="M21 12a9 9 0 1 1-2.64-6.36"/>
      <polyline points="21 3 21 9 15 9"/>
    </svg>
  </button>
  ${bottomBarMarkup(RC)}
  <!-- top-left: the denomination key for the place dots -->
  ${summaryWrapOpen(RC)}
  <div id="key-wrap">
    <div id="counts-bar">
      <button id="counts-toggle" class="shell-pill" type="button" aria-controls="counts" aria-expanded="false">${SUMMARY_LOADING_MAP}</button>
      <button id="counts-retry" class="shell-pill" type="button" hidden aria-label="Retry loading places">Retry</button>
    </div>
    <!-- one tradition shown alone, the others dimmed; the chip clears it -->
    <button id="focus-chip" class="shell-pill" type="button" hidden></button>
    <div id="counts" role="region" aria-labelledby="counts-heading">
      <div class="counts-head">
        <h2 id="counts-heading" tabindex="-1">Traditions in this view</h2>
        <button type="button" id="counts-close" aria-label="Close places summary">
          <svg aria-hidden="true" width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 4l12 12M16 4L4 16"/></svg>
        </button>
      </div>
      <p class="count-total" id="countsTotal">Loading…</p>
      <div id="countsHint">Zoom in to count places</div>
      <div id="countsShare" class="counts-share" aria-hidden="true"></div>
      <ul id="countsList"></ul>
      <div id="countsFocus" class="counts-focus" hidden>
        <button type="button" id="counts-list-focus" class="panel-action">List these places</button>
        <button type="button" id="counts-show-all" class="counts-link">Show all traditions</button>
      </div>
      <p id="countsSample" class="counts-note" hidden></p>
      <!-- the rest folds under one disclosure on a phone (open on a desktop):
           the possible or former places (jb ruling 2026-11-23, "strict +
           flagged extras": off by default and never counted), the traditions
           with none mapped, recorded starts and pinning -->
      <details id="counts-more" class="counts-more">
        <summary>Compare and more</summary>
        <div id="counts-more-body">
          <ul id="countsPossible">
            <li class="count-possible">
              <label class="legend" for="countsPossibleToggle"><span class="dot dot-possible" aria-hidden="true"></span>Possible or former places</label>
              <input id="countsPossibleToggle" type="checkbox" aria-describedby="countsPossibleNote">
              <span class="count-possible-note" id="countsPossibleNote">not counted</span>
            </li>
          </ul>
          <p id="countsNone" class="counts-note" hidden></p>
        </div>
      </details>
      <p id="countsCity" class="counts-city" hidden><button type="button" class="counts-link" id="counts-another-city">Explore another city</button><button type="button" class="counts-link" id="counts-compare-city">Compare with another city</button></p>
      <!-- the definition guide's sentence on how its reviewed criteria relate
           to these unreviewed openstreetmap records -->
      <p id="countsAbout" class="counts-about"><a class="counts-link" href="${escText(COUNTS_ABOUT_HREF)}">About these counts</a></p>
      <p id="countsFooter" class="counts-footer"></p>
    </div>
  </div>
  </div>
${censusChrome}
  <div id="dock">
    <div class="dock-panel" role="region" aria-labelledby="dock-heading">
      <h2 id="dock-heading" class="sr-only">Search and filters</h2>
      <div class="dock-row dock-search-row">
        <div class="search-field">
          <input id="searchInput" type="text" placeholder="Search a place, address or tradition" aria-label="Search a place, address or tradition" role="combobox" aria-autocomplete="list" aria-expanded="false" aria-controls="search-suggest" aria-describedby="search-privacy" autocomplete="off" spellcheck="false">
        </div>
        <button id="searchButton">Search</button>
        <button id="dock-close" type="button" aria-label="Close search and filters">×</button>
      </div>
      <ul id="search-suggest" class="suggest-list" role="listbox" aria-label="Search suggestions" hidden></ul>
      <p id="search-suggest-status" class="sr-only" role="status" aria-live="polite"></p>
      <p id="search-privacy" class="search-note">${SEARCH_NOTE_LOCAL}</p>
      <label id="search-addresses-row" class="search-switch" hidden><input id="search-addresses" type="checkbox"><span>Suggest addresses as I type (sends what you type to ${ADDRESS_SERVICE})</span></label>
      <div class="dock-row search-status-row" id="search-status-row" hidden>
        <p id="search-status" role="status"></p>
        <button type="button" id="search-status-close" aria-label="Dismiss this message"><span aria-hidden="true">×</span></button>
      </div>
      <div class="dock-row dock-cities-row">
        <div class="dock-cities" id="cityChips"></div>
      </div>
      <div class="dock-row dock-filters-row">
        <button id="filters-toggle" type="button" aria-expanded="false" aria-controls="dock-filters">Filters ▾</button>
        <button id="filters-show-all" type="button" hidden>Show all</button>
      </div>
      <div class="dock-filters" id="dock-filters" hidden>
        <div class="filter-group" id="religion-filters" role="group" aria-label="Filter by religion"></div>
        <div class="filter-group" id="denom-filters" role="group" aria-label="Filter Christian denominations" hidden></div>
      </div>
    </div>
  </div>
  <!-- the list of places: a sheet above the bar on a phone, a panel at the
       side on a desktop; built from the place dots already drawn -->
  <section id="places-panel" class="shell-sheet" hidden aria-labelledby="places-heading">
    <div class="sheet-head">
      <div class="sheet-titles">
        <h2 id="places-heading" tabindex="-1">Places in this view</h2>
        <p id="places-count" aria-live="polite"></p>
      </div>
      <button type="button" id="places-close" class="panel-close" aria-label="Close the list of places"><span aria-hidden="true">×</span></button>
    </div>
    <p id="places-privacy" class="sheet-note" hidden>Your location stays on this device. The map loads tiles for the area in view.</p>
    <div id="places-message" class="sheet-message" hidden></div>
    <ol id="places-list"></ol>
  </section>
  ${globalBack}
`;
})();

// guard after the chrome injection, so a blocked or failed maplibre CDN
// load still leaves the wordmark, onboarding, and navigation on screen
// instead of a blank page (the map itself cannot boot either way)
if (!window.maplibregl) {
  // say so in words, with a way to try again, in place of a blank map
  const root = document.getElementById("region-root");
  const notice = document.createElement("div");
  notice.id = "library-failed";
  notice.setAttribute("role", "alert");
  const text = document.createElement("p");
  text.textContent = "The map could not load. Check your connection, then reload the page.";
  const reload = document.createElement("button");
  reload.type = "button";
  reload.textContent = "Reload";
  reload.addEventListener("click", () => window.location.reload());
  notice.append(text, reload);
  if (root) root.append(notice);
  const status = document.getElementById("tile-status");
  if (status) status.remove();
  throw new Error("MapLibre missing");
}


// landing camera. a page may open on the visitor's own country
// (REGION_CONFIG.homeView === "auto", the global map): the device timezone
// names a country without any permission prompt, and the generated table
// window.POW_TZ_HOME (apps/shared/data/tz-home.js, which the global map loads
// inside apps/shared/map-boot-home.js)
// gives that country's camera. a shared link's #map= camera still wins,
// because maplibre applies the hash after the constructor camera; an
// unknown zone, a missing table or a page without the key keeps the page's
// own centre and zoom. the dm-home session key is the switcher's qa override
function homeCamera() {
  if (RC.homeView !== "auto") return null;
  const table = window.POW_TZ_HOME;
  if (!table || !table.zones || !table.cameras) return null;
  let code = null;
  try {
    const forced = window.sessionStorage.getItem("dm-home");
    if (forced && table.cameras[forced]) code = forced;
  } catch (err) {}
  if (!code) {
    try {
      const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
      code = zone ? table.zones[zone] || null : null;
    } catch (err) {}
  }
  const camera = code ? table.cameras[code] : null;
  if (!Array.isArray(camera) || camera.length !== 3 || !camera.every(Number.isFinite)) return null;
  return { center: [camera[0], camera[1]], zoom: camera[2], code };
}
const HOME_CAMERA = homeCamera();

const CONFIG = {
  // camera opens on the country's own centre and zoom (config), or on the
  // visitor's country where the page asks for it
  center: HOME_CAMERA ? HOME_CAMERA.center : RC.center,
  initialZoom: HOME_CAMERA ? HOME_CAMERA.zoom : RC.initialZoom,
  streetViewMinZoom: 14,
  mobileMinZoom: RC.homeView === "world" ? 0 : 3.0,
  desktopMinZoom: RC.homeView === "world" ? 0 : 1.5,
  tiles: {
    // the openstreetmap edition of 2026-09-01 (tools/tiles-r2/README.md,
    // "OpenStreetMap edition build"): in every country the dots and counts
    // hold only objects tagged amenity=place_of_worship, and every record
    // carries its osm key. all three names are immutable versioned archives
    // served by the tiles worker.
    // grid-thinned overview, z0 to 5: one dot per screen-pixel cell, religion
    // and denomination, so every place that would be visible on its own is
    // drawn and only overlapping dots are merged; a dot's `n` is the number of
    // places it stands for, and its `id` the osm key of the place it shows
    overview: "https://tiles.placemap.org/places-overview-v2-20260901-grid/{z}/{x}/{y}",
    // places tier: every place from z8 to 18; z6 and z7 grid-thinned the same
    // way (z6 with the overview's attributes, z7 with the full record). an
    // unnamed place has an empty `name`
    places: "https://tiles.placemap.org/places-v2-20260901-grid/{z}/{x}/{y}",
    // possible or former places (layer places_possible, z8 to 18): buildings
    // osm maps as a church, mosque, temple, synagogue or chapel without the
    // place-of-worship tag, and with no tagged place inside them. never
    // counted, drawn only while the key's possible-or-former switch is on and
    // the dots show the september snapshot, and requested only once a visitor
    // turns the switch on
    possible: "https://tiles.placemap.org/places-v2-20260901-possible/{z}/{x}/{y}",
    // optional overlay: a page names a polygon tileset in its config
    // (REGION_CONFIG.polygonsTileset) or the source is never added and no
    // tile is requested. configuration, not country identity
    polygons: RC.polygonsTileset
      ? `https://tiles.placemap.org/${RC.polygonsTileset}/{z}/{x}/{y}`
      : null,
    // likewise the building footprints: only a page that names the tileset
    // (REGION_CONFIG.buildingsTileset) adds the source
    buildings: RC.buildingsTileset
      ? `https://tiles.placemap.org/${RC.buildingsTileset}/{z}/{x}/{y}`
      : null
  },
  layerDefaults: {
    overview: "places_overview",
    places: "places",
    possible: "places_possible",
    polygons: RC.polygonsTileset || null,
    buildings: "buildings"
  }
};

const urlParams = new URLSearchParams(window.location.search);
const OVERVIEW_LAYER = urlParams.get("overviewLayer") || CONFIG.layerDefaults.overview;
const OVERVIEW_ENABLED = urlParams.get("overview") !== "0";
const PLACES_LAYER = urlParams.get("placesLayer") || CONFIG.layerDefaults.places;
const POSSIBLE_LAYER = CONFIG.layerDefaults.possible;
const POLYGONS_LAYER = urlParams.get("polygonsLayer") || CONFIG.layerDefaults.polygons;
const BUILDINGS_LAYER = urlParams.get("buildingsLayer") || CONFIG.layerDefaults.buildings;
const GOOGLE_MAPS_KEY = window.GOOGLE_MAPS_API_KEY || "";
const MAPTILER_API_KEY = window.MAPTILER_API_KEY || "";
const NOMINATIM_EMAIL = window.NOMINATIM_EMAIL || "";
const BACKDROP_BASEMAP_ID = "backdrop";
// a phone: a narrow screen, or a touch screen on its side (short and coarse),
// which gets the same bar and sheets as a phone held upright
const PHONE_MEDIA = "(max-width: 640px), (pointer: coarse) and (max-height: 480px)";
const IS_MOBILE = window.matchMedia && window.matchMedia(PHONE_MEDIA).matches;
// a finger, not a mouse: bigger hit boxes, no hover labels
const COARSE_POINTER = window.matchMedia("(pointer: coarse)").matches;
const NO_HOVER = IS_MOBILE || window.matchMedia("(hover: none)").matches;
// the first-visit card names the census control a phone shows: the fold
// bar's "Change measure or year", not the desktop's "Show … Data"
if (IS_MOBILE) {
  const noun = RC.dataNoun || "Census";
  document.querySelectorAll("#onboard li, #onboard p").forEach((el) => {
    if (el.innerHTML.includes(`Show ${noun} Data`)) {
      el.innerHTML = el.innerHTML.split(`<strong>Show ${noun} Data</strong> (top centre)`).join("<strong>Change measure or year</strong> (at the top)").split(`Show ${noun} Data`).join("Change measure or year");
    }
  });
}

// the dots' colour: the palette tradition the summary counts a place under,
// so a place counted as Muslim is never a grey dot (dotColourExpression,
// built from the same spellings as the summary once the taxonomy loads)
function dotColourExpression() {
  const aliases = religionTags || religionTagMap(null, KNOWN_RELIGIONS);
  return religionColourExpression(KNOWN_RELIGIONS, aliases, countLabels);
}
// true for a place whose tradition is not recorded: no religion tag, or one
// that names none (the summary counts both as "Tradition not recorded")
function unrecordedExpression(notTraditions = NOT_A_TRADITION) {
  return ["in", ["downcase", ["to-string", ["coalesce", ["get", "religion"], ""]]], ["literal", ["", "unknown", ...notTraditions]]];
}
// a dot's fill opacity: a place without a recorded tradition is a hollow
// ring, so it never reads as one more colour. each zoom stop's output turns to 0 for a place without a recorded tradition
function hollowUnrecorded(expr) {
  if (!Array.isArray(expr) || expr[0] !== "interpolate") return ["case", unrecordedExpression(), 0, expr];
  return expr.map((part, i) => (i > 3 && i % 2 === 0 ? ["case", unrecordedExpression(), 0, part] : part));
}
// the ring is wider round a hollow dot, so it holds the eye on its own; at
// country zoom, where a dot is a few pixels across, the ring thins so the
// fill still reads
// under "Recorded starts" a place started later than the decade is a hollow
// outline: later names those places, whose ring is drawn at least 2 px wide
function dotRingWidthExpression(width, hollow, later = null) {
  const hollowAt = (w) => {
    const ring = ["case", unrecordedExpression(), w, Math.round(w * width / hollow * 100) / 100];
    return later ? ["case", later, Math.max(2, Math.round(w * 1.4 * 100) / 100), ring] : ring;
  };
  return ["interpolate", ["linear"], ["zoom"], 6, hollowAt(hollow * 0.55), 9, hollowAt(hollow * 0.8), 11, hollowAt(hollow)];
}

// development switch: the panels, the map's sign-in control and every backend
// call stay inert unless the configured backend is the evidence kit's
// loopback backend (the kit's server rewrites this address in the copy it
// serves) or a backend named in POW_PANEL_BACKENDS. the committed list is
// empty, and the live backend is refused even when listed. on cloudflare's
// branch preview hosts alone (one label under places-of-worship.pages.dev)
// the panel uses the preview backend, which holds synthetic places only;
// every other host, religionmap.org included, keeps the committed backend
const POW_PANEL_BACKEND = "https://pastel-goshawk-398.convex.cloud";
const POW_PANEL_BACKENDS = [POW_PANEL_BACKEND];
// a branch alias host only: one label under places-of-worship.pages.dev that
// is not an eight-hex deployment hash (cloudflare gives every deployment,
// production included, such a hash host)
const POW_PANEL_PREVIEW = { backend: "https://bold-fly-61.convex.cloud", host: /^(?![0-9a-f]{8}\.)[a-z0-9-]+\.places-of-worship\.pages\.dev$/ };

const basemapSelect = document.getElementById("basemapSelect");
const hasMaptilerKey = Boolean(MAPTILER_API_KEY && !MAPTILER_API_KEY.includes("REPLACE_WITH_MAPTILER_KEY"));
// keyless fallback basemap: openstreetmap standard tiles replaced the
// carto endpoint, which now watermarks every tile with "API KEY REQUIRED";
// the internal id stays "carto-light" so saved basemap preferences and the
// maptiler-failure fallback keep working
const cartoStyle = {
  id: "carto-light",
  label: "OpenStreetMap",
  style: {
    version: 8,
    name: "OpenStreetMap",
    sources: {
      "carto-light": {
        type: "raster",
        tiles: [
          "https://tile.openstreetmap.org/{z}/{x}/{y}.png"
        ],
        tileSize: 256,
        attribution: "© OpenStreetMap contributors"
      }
    },
    layers: [{ id: "carto-light", type: "raster", source: "carto-light" }]
  }
};
const maptilerStyles = hasMaptilerKey
  ? [
      {
        id: "backdrop",
        label: "Backdrop",
        url: `https://api.maptiler.com/maps/backdrop/style.json?key=${encodeURIComponent(MAPTILER_API_KEY)}`
      },
      {
  id: "streets",
  label: "Streets",
  url: `https://api.maptiler.com/maps/streets/style.json?key=${encodeURIComponent(MAPTILER_API_KEY)}`
},
      {
        id: "aquarelle",
        label: "Aquarelle",
        url: `https://api.maptiler.com/maps/aquarelle/style.json?key=${encodeURIComponent(MAPTILER_API_KEY)}`
      },
      {
        id: "dataviz",
        label: "Dataviz",
        url: `https://api.maptiler.com/maps/dataviz/style.json?key=${encodeURIComponent(MAPTILER_API_KEY)}`
      },
      {
        id: "satellite",
        label: "Satellite",
        url: `https://api.maptiler.com/maps/satellite/style.json?key=${encodeURIComponent(MAPTILER_API_KEY)}`
      },
      {
        id: "toner",
        label: "Toner",
        url: `https://api.maptiler.com/maps/toner/style.json?key=${encodeURIComponent(MAPTILER_API_KEY)}`
      },
      {
        id: "topo",
        label: "Topo",
        url: `https://api.maptiler.com/maps/topo/style.json?key=${encodeURIComponent(MAPTILER_API_KEY)}`
      },
      {
  id: "winter",
  label: "Winter",
  url: `https://api.maptiler.com/maps/winter/style.json?key=${encodeURIComponent(MAPTILER_API_KEY)}`
}
  ]
: [];
const basemapOptions = [cartoStyle, ...maptilerStyles];
// keep the opening style in step with map-boot.js
const DEFAULT_BASEMAP_ID = ["toner", "satellite"].includes(RC.defaultBasemap) ? RC.defaultBasemap : "backdrop";
const defaultBasemapId = hasMaptilerKey
  ? (basemapOptions.some((s) => s.id === DEFAULT_BASEMAP_ID) ? DEFAULT_BASEMAP_ID : BACKDROP_BASEMAP_ID)
  : cartoStyle.id;
// Choose once before the first style request, including for street-level links.
const HASH_CAMERA = parseCameraHash(readHashParam("map"));
const contributorMap = hasMaptilerKey && powSessionSaved();
function contributorStyle(zoom, current) {
  // Leave a full zoom level between thresholds to avoid switching on small adjustments.
  return zoom >= 16 || (current === "satellite" && zoom >= 15) ? "satellite" : "backdrop";
}
const POW_BACKDROP_CHOICE_KEY = "powBackdropChoice:v1";
function signedInBasemapId() {
  if (!contributorMap) return null;
  let chosen = null;
  try { chosen = localStorage.getItem(POW_BACKDROP_CHOICE_KEY); } catch {}
  return chosen && basemapOptions.some((s) => s.id === chosen) ? chosen : null;
}
// An explicit Satellite link leaves the saved preference intact.
const fixedBasemap = hasMaptilerKey && DEFAULT_BASEMAP_ID === "satellite" ? "satellite" : signedInBasemapId();
const openingBasemapId = fixedBasemap || (contributorMap
  ? contributorStyle(HASH_CAMERA ? HASH_CAMERA.zoom : CONFIG.initialZoom)
  : defaultBasemapId);
let activeBasemapId = openingBasemapId;

const initialBasemap = basemapOptions.find((s) => s.id === openingBasemapId) || cartoStyle;
const initialStyle = initialBasemap.style || initialBasemap.url || cartoStyle.style;

// the layers of a basemap style that draw an icon or a pattern from its
// sprite sheet. the runtime's own marks are added as images of their own
// (map.addImage), so they never need the sheet
function spriteUsers(style) {
  const keys = { layout: ["icon-image"], paint: ["fill-pattern", "line-pattern", "fill-extrusion-pattern", "background-pattern"] };
  return ((style && style.layers) || []).filter((layer) =>
    Object.entries(keys).some(([part, names]) => names.some((name) => layer[part] && layer[part][name] !== undefined)))
    .map((layer) => layer.id);
}
// a basemap style as the map should load it: the sprite sheet left out when
// no layer draws from it (backdrop's is 340 KB at double density and none
// of its layers uses it), and each source's tile list written in when
// map-boot.js has already fetched it, so the library does not ask again
const TILEJSON_FIELDS = ["tiles", "minzoom", "maxzoom", "attribution", "bounds", "scheme", "tileSize", "encoding", "vector_layers"];
function preparedBasemapStyle(style, tilejsons) {
  if (!style || typeof style !== "object") return style;
  const out = { ...style };
  if (out.sprite && !spriteUsers(out).length) delete out.sprite;
  if (out.sources && tilejsons) {
    out.sources = Object.fromEntries(Object.entries(out.sources).map(([id, source]) => {
      const tj = source && typeof source.url === "string" ? tilejsons[source.url] : null;
      if (!tj || !Array.isArray(tj.tiles)) return [id, source];
      const inline = {};
      TILEJSON_FIELDS.forEach((field) => {
        if (tj[field] !== undefined) inline[field] = tj[field];
      });
      const { url, ...rest } = source;
      return [id, { ...inline, ...rest }];
    }));
  }
  return out;
}
function basemapStyleOptions() {
  const opts = {
    diff: false,
    localIdeographFontFamily: "sans-serif",
  };
  // maplibre runs a transform only after the style before it has loaded, so
  // a style that never loads (a refused basemap key) would hold the next
  // one back for good: the fallback after a failure loads as it is
  if (!map.style || map.style._loaded) opts.transformStyle = (previous, next) => preparedBasemapStyle(next, window.PowBoot && window.PowBoot.tilejson);
  return opts;
}

// the camera a link carries ("#map=zoom/lat/lng[/bearing/pitch]"), or null
function parseCameraHash(value) {
  const parts = String(value || "").split("/").map(Number);
  if (parts.length < 3 || !parts.slice(0, 3).every(Number.isFinite)) return null;
  const [zoom, lat, lng] = parts;
  if (lat < -90 || lat > 90) return null;
  return {
    zoom,
    center: [lng, lat],
    bearing: Number.isFinite(parts[3]) ? parts[3] : 0,
    pitch: Number.isFinite(parts[4]) ? parts[4] : 0
  };
}
// a camera as the fragment writes it: zoom to two decimals and the centre to
// the precision the zoom shows (maplibre's own rule), bearing and pitch only
// when set
function cameraHashValue(view) {
  const zoom = Math.round(view.zoom * 100) / 100;
  const precision = Math.max(0, Math.ceil((zoom * Math.LN2 + Math.log(512 / 360 / 0.5)) / Math.LN10));
  const m = Math.pow(10, precision);
  const lng = Math.round(view.center[0] * m) / m;
  const lat = Math.round(view.center[1] * m) / m;
  const bearing = Math.round((view.bearing || 0) * 10) / 10;
  const pitch = Math.round(view.pitch || 0);
  let out = `${zoom}/${lat}/${lng}`;
  if (bearing || pitch) out += `/${bearing}`;
  if (pitch) out += `/${pitch}`;
  return out;
}
// for the rest of the session after a location fix, a view centred within
// 2 km of any fix reaches the fragment and links rounded to two decimal
// places (about a kilometre), so a short drag by hand from a located view
// cannot carry the device's position
function roundNearFixes(view, fixes) {
  const neighbourhoodMetres = 2000;
  if (!view || !Array.isArray(fixes) || !fixes.some((fix) => haversineMetres(view.center, fix) < neighbourhoodMetres)) return view;
  const round2 = (value) => Math.round(value * 100) / 100;
  return { ...view, center: [round2(view.center[0]), round2(view.center[1])] };
}

const map = new maplibregl.Map({
  container: "map",
  // the style is set straight after, with the transform below
  center: HASH_CAMERA ? HASH_CAMERA.center : CONFIG.center,
  zoom: HASH_CAMERA ? HASH_CAMERA.zoom : CONFIG.initialZoom,
  pitch: HASH_CAMERA ? HASH_CAMERA.pitch : 0,
  bearing: HASH_CAMERA ? HASH_CAMERA.bearing : 0,
  projection: "mercator",
  // the camera rides the fragment (#map=...) beside the filter state
  // (#f=...); this page writes it (see "the camera in the address bar")
  hash: false,
  attributionControl: false,
  maxZoom: 18,
  minZoom: IS_MOBILE ? CONFIG.mobileMinZoom : CONFIG.desktopMinZoom,
  // the first view's labels appear at once rather than fading in over
  // frames the first load can ill afford; the usual fade returns once the
  // map is first idle
  fadeDuration: 0
});
// until the opening style arrives the map has no style object, and
// maplibre's layer and source calls would throw on it (an added layer or
// source would instead build an empty style that the opening style then
// would not replace). until then a lookup finds nothing, and a change waits
// for the style to load
{
  const NONE = { getLayer: undefined, getSource: undefined, getFilter: undefined, getLayoutProperty: undefined, getPaintProperty: undefined, getFeatureState: undefined, getImage: undefined, querySourceFeatures: "list", listImages: "list", getLayersOrder: "list", hasImage: false };
  Object.keys(NONE).forEach((name) => {
    const own = map[name];
    if (typeof own !== "function") return;
    map[name] = function (...args) {
      if (this.style) return own.apply(this, args);
      return NONE[name] === "list" ? [] : NONE[name];
    };
  });
  ["addLayer", "addSource", "removeLayer", "removeSource", "moveLayer", "setFilter", "setPaintProperty", "setLayoutProperty", "setFeatureState", "removeFeatureState", "addImage", "removeImage", "setLayerZoomRange"].forEach((name) => {
    const own = map[name];
    if (typeof own !== "function") return;
    map[name] = function (...args) {
      if (this.style) return own.apply(this, args);
      this.once("style.load", () => {
        const id = args[0] && typeof args[0] === "object" ? args[0].id : args[0];
        // a layer or source the page has added meanwhile stands
        if (name === "addLayer" && this.getLayer(id)) return;
        if (name === "addSource" && this.getSource(id)) return;
        if (name === "addImage" && this.hasImage(id)) return;
        try {
          own.apply(this, args);
        } catch (err) {
          // a change for a layer the new style does not hold has nothing to do
        }
      });
      return this;
    };
  });
}
const LABEL_FADE_MS = 180;
let initialStyleSettled = false;
// controls the first screen does not show (the search dock's city starts and
// filter boxes, the recorded-starts control) are built once the map has
// first drawn, one piece per idle moment, so the start-up task stays short;
// a piece a visitor asks for sooner (by opening its sheet) is built at once
const startupSlices = [];
let startupSlicesOpen = false;
function buildLater(name, run) {
  startupSlices.push({ name, run, done: false });
  if (startupSlicesOpen) nextStartupSlice();
}
function buildNow(name) {
  startupSlices.filter((slice) => slice.name === name && !slice.done).forEach((slice) => {
    slice.done = true;
    slice.run();
  });
}
function nextStartupSlice() {
  const slice = startupSlices.find((s) => !s.done);
  if (!slice) return;
  const go = () => {
    if (!slice.done) {
      slice.done = true;
      try {
        slice.run();
      } catch (err) {
        // one control failing to build leaves the others to build
      }
    }
    nextStartupSlice();
  };
  if ("requestIdleCallback" in window) window.requestIdleCallback(go, { timeout: 1500 });
  else setTimeout(go, 30);
}
map.once("idle", () => {
  startupSlicesOpen = true;
  nextStartupSlice();
});
// the map stays reachable by its name from outside the runtime (the
// minified copy keeps its other names to itself), for measuring tools and the
// browser's console
window.map = map;
// the map uses the opening style from map-boot.js with any tile lists it
// prefetched. it waits up to BOOT_STYLE_WAIT_MS for matching boot work
// before asking for the style by address, as it does for later styles.
function heldOpeningStyle(boot, url) {
  const held = boot && boot.held;
  if (!held || typeof url !== "string" || held.url !== url || !held.style || typeof held.style !== "object") return null;
  return preparedBasemapStyle(held.style, boot.tilejson);
}
const BOOT_STYLE_WAIT_MS = 4000;
function setOpeningStyle() {
  const boot = window.PowBoot;
  const asHeld = () => {
    const held = heldOpeningStyle(boot, initialStyle);
    if (!held) return false;
    map.setStyle(held, { diff: false, localIdeographFontFamily: "sans-serif" });
    return true;
  };
  if (asHeld()) return;
  const coming = Boolean(boot && boot.ready && typeof boot.styleUrl === "function" && hasMaptilerKey && initialStyle === boot.styleUrl(MAPTILER_API_KEY));
  if (!coming) {
    map.setStyle(initialStyle, basemapStyleOptions());
    return;
  }
  // if the style is still coming, MapLibre can load its tile lists.
  boot.runtimeReady = true;
  let done = false;
  const go = () => {
    if (done) return;
    done = true;
    // a style set meanwhile (the fallback) stands
    if (map.style) return;
    if (!asHeld()) map.setStyle(initialStyle, basemapStyleOptions());
  };
  boot.ready.then(go, go);
  setTimeout(go, BOOT_STYLE_WAIT_MS);
}
setOpeningStyle();
// the map region says which keys move it
map.getCanvas().setAttribute("aria-describedby", "map-keys");

// attribution: the standard tap-to-expand disc on every screen (jb
// 2026-11-03: the visitor is drawn into the map, not its text; phones had
// the disc already). maplibre shows the credit open on load and folds it
// to its disc on the first drag, so the credit is seen before it folds.
// the project-licence line rides every page; per-product source terms
// recorded in the manifests prevail where they differ (LICENSE.md)
map.addControl(new maplibregl.AttributionControl({
  compact: true,
  customAttribution: '<strong>Project compilation <a href="https://creativecommons.org/licenses/by-nc-sa/4.0/" target="_blank" rel="noopener">CC BY-NC-SA 4.0</a></strong>' +
    (CONTRIBUTE_ROUTES.sources ? ` · <a id="credits-sources" href="${String(CONTRIBUTE_ROUTES.sources.href).replace(/[&<>"']/g, "")}">Sources and credits</a>` : "")
}), "bottom-right");
// the credit's disc is named and says whether the credit is open, so Enter
// or Space reads as the toggle it is (on a wide screen it starts open, and
// the first press folds it)
{
  const attrib = document.querySelector(".maplibregl-ctrl-attrib");
  const disc = attrib && attrib.querySelector(".maplibregl-ctrl-attrib-button");
  if (attrib && disc) {
    const sync = () => {
      const open = attrib.classList.contains("maplibregl-compact-show") || !attrib.classList.contains("maplibregl-compact");
      if (disc.getAttribute("aria-label") !== "Credits") disc.setAttribute("aria-label", "Credits");
      disc.title = open ? "Hide the credits" : "Show the credits";
      disc.setAttribute("aria-expanded", open ? "true" : "false");
    };
    sync();
    if (typeof MutationObserver === "function") new MutationObserver(sync).observe(attrib, { attributes: true, attributeFilter: ["class"] });
  }
}
// the chrome's sheets (search, contribute, the census
// panel) open over the same corner, so a press anywhere outside the credit
// folds it too (ui suggestions item 4); the disc reopens it
// a short phone screen has no room to spare: the open credit folds to its
// disc a few seconds after the map draws, once it has been seen
// a very short screen (a desktop at 400 per cent) folds it at once: open,
// it would cover the pill and the bar
// (a media query, which reads the window's height without a layout)
if (window.matchMedia("(max-height: 340px)").matches) {
  const foldNow = () => {
    const attrib = document.querySelector(".maplibregl-ctrl-attrib.maplibregl-compact-show");
    if (attrib) attrib.classList.remove("maplibregl-compact-show");
  };
  foldNow();
  map.once("load", foldNow);
  map.once("idle", foldNow);
} else if (IS_MOBILE && window.innerHeight < 700) {
  map.once("load", () => {
    window.setTimeout(() => {
      const attrib = document.querySelector(".maplibregl-ctrl-attrib.maplibregl-compact-show");
      if (attrib) attrib.classList.remove("maplibregl-compact-show");
    }, 5000);
  });
}
document.addEventListener("click", (event) => {
  const attrib = document.querySelector(".maplibregl-ctrl-attrib.maplibregl-compact-show");
  if (!attrib || attrib.contains(event.target)) return;
  attrib.classList.remove("maplibregl-compact-show");
}, true);
// a sheet that opens without a press (the census panel from a start) folds
// the open credit too, so it never shows from under the sheet's foot
function foldCredits() {
  const attrib = document.querySelector(".maplibregl-ctrl-attrib.maplibregl-compact-show");
  if (attrib) attrib.classList.remove("maplibregl-compact-show");
}

// fall back to the free openstreetmap basemap when the keyed maptiler
// style or tiles stop loading: 401/403 key blocked or credit exhausted, 429
// rate-limited, and, while the style itself has not loaded, any failure to
// fetch it (connection refused, offline with nothing kept, a server error)
// or a wait past BASEMAP_STYLE_WAIT_MS. one-shot per chosen style, so a
// flaky tile cannot flip the style repeatedly. a style already drawn keeps
// its own tiles' failures to itself
const BASEMAP_STYLE_WAIT_MS = 4000;
function basemapFailure(e, styleLoaded) {
  const err = e && e.error;
  if (!err) return null;
  const url = String(err.url || "");
  if (url && !url.includes("api.maptiler.com")) return null;
  if ([401, 402, 403, 429].includes(err.status)) return "refused";
  // before the style has loaded, an error that names no source is the
  // style's own: its document could not be fetched
  if (!styleLoaded && !(e && e.sourceId)) return "unreachable";
  return null;
}
let maptilerFallbackDone = false;
let basemapFellBackFrom = null;
let retryAutomatic = false;
let basemapWatch = null;
function fallBackToPlainBasemap() {
  if (maptilerFallbackDone || activeBasemapId === cartoStyle.id) return false;
  maptilerFallbackDone = true;
  basemapFellBackFrom = activeBasemapId;
  retryAutomatic = contributorMap && (basemapSelect?.value === "auto" || (!basemapSelect?.value && !fixedBasemap));
  activeBasemapId = cartoStyle.id;
  if (basemapSelect) {
    basemapSelect.value = cartoStyle.id;
    basemapSelect.dispatchEvent(new Event("pow-style"));
  }
  if (basemapWatch) clearTimeout(basemapWatch);
  map.setStyle(cartoStyle.style, basemapStyleOptions());
  // the banner says a plainer background map is showing, once it has loaded
  map.once("style.load", () => {
    if (typeof showBasemapFallback === "function") showBasemapFallback(true);
  });
  return true;
}
// a keyed style that neither loads nor fails within the wait takes the
// fallback too, so a hung request never leaves a blank map
// the wait runs from the opening (or from a style chosen later): a map
// with no style yet at its end (the opening style still held by the boot
// script) takes the fallback as a style set but not loaded does, and the
// opening style, if it comes later, leaves the fallback standing
function watchBasemapStyle() {
  if (basemapWatch) clearTimeout(basemapWatch);
  if (activeBasemapId === cartoStyle.id) return;
  basemapWatch = setTimeout(() => {
    basemapWatch = null;
    if (!map.style || !map.style._loaded) fallBackToPlainBasemap();
  }, BASEMAP_STYLE_WAIT_MS);
}
watchBasemapStyle();
map.on("error", (e) => {
  if (maptilerFallbackDone || activeBasemapId === cartoStyle.id) return;
  const failure = basemapFailure(e, Boolean(map.style && map.style._loaded));
  if (!failure) return;
  // the error belongs to the chosen style, not to the fallback after it
  e.basemapFellBack = fallBackToPlainBasemap();
});

if (!IS_MOBILE) {
  map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), "bottom-right");
  map.addControl(new maplibregl.FullscreenControl({ container: document.body }), "bottom-right");
}

if (RC.showTiltControl) {
  const tilt = document.createElement("button");
  tilt.id = "map-tilt";
  tilt.type = "button";
  function syncTilt() {
    const pitched = map.getPitch() > 1;
    tilt.textContent = pitched ? "2D" : "3D";
    tilt.title = pitched ? "Return to overhead view" : "Tilt map";
    tilt.setAttribute("aria-label", tilt.title);
  }
  tilt.addEventListener("click", () => {
    map.easeTo({ pitch: map.getPitch() > 1 ? 0 : 52, duration: 620 });
  });
  map.on("pitchend", syncTilt);
  syncTilt();
  document.getElementById("region-root").appendChild(tilt);
}

// blue-dot location for all devices: permission-gated by the browser and
// computed client-side, so coordinates never leave the page. tracking
// keeps the dot following the user, the main mobile use case.
// a phone indoors can take well over the library's own 6 s for a precise
// fix: the request waits 20 s, and a position from the last minute answers
// at once
const geolocate = new maplibregl.GeolocateControl({
  positionOptions: { enableHighAccuracy: true, timeout: 20000, maximumAge: 60000 },
  // the control's own move on the first fix is Near Me's one camera move:
  // straight to the visitor, no closer than a town's worth of places
  fitBoundsOptions: { maxZoom: 14, duration: 0 },
  trackUserLocation: true,
  showAccuracyCircle: true
});
map.addControl(geolocate, "bottom-right");

// labelled primary control for locating; the stock geolocate icon is
// hidden in css. trigger() follows the control's state machine:
// off → locate, following → off (dot removed), background → recentre.
const nearMe = document.getElementById("near-me");
function locateWatching() {
  // _watchState is private maplibre api: if an upgrade removes it, the
  // pill degrades to never showing active rather than crashing
  return Boolean(geolocate._watchState && geolocate._watchState !== "OFF");
}
// after a refusal the bar's Near Me reads plainly as off (a struck ring),
// and a press asks for location again
let nearMeRefused = false;
function syncNearMe() {
  if (!nearMe) return;
  // a watch in an error state has no fix to show: the cell reads as off
  const watching = locateWatching() && !/ERROR/.test(String(geolocate._watchState));
  if (watching) nearMeRefused = false;
  nearMe.setAttribute("aria-pressed", watching ? "true" : "false");
  nearMe.classList.toggle("active", watching);
  nearMe.classList.toggle("nm-refused", nearMeRefused && !watching);
  if (nearMeRefused && !watching) nearMe.setAttribute("aria-description", "Location is off");
  else nearMe.removeAttribute("aria-description");
}
// Near Me never goes quiet: a press that brings neither a fix nor an error
// within about 10 seconds says it is still looking, with the ways on
const LOCATION_WAIT_MS = 10000;
let locationWaitTimer = 0;
// the wait passed with no fix and no error: the request may never answer
let locationWaitPassed = false;
// a coarse position has been asked for this request (see askCoarseLocation)
let coarseLocationAsked = false;
// one Near Me request at a time: the token changes whenever a request starts
// or ends, and an answer that comes later (the coarse position, the wait,
// the list once the places draw) acts only for the request it was made for
let nearMeToken = 0;
function startNearMeRequest() {
  nearMeToken += 1;
  nearMeIntent = true;
  armLocationWait();
  return nearMeToken;
}
// every way out of a pending request ends it here: the cell, Stop looking,
// Search an address, Choose a point, closing the sheet while it waits, a
// refusal, Reset map and turning location off. a request no fix has
// answered (the control waiting, or in error) turns location fully off, so
// the cell reads off and no late fix moves the map
let endingNearMe = false;
function endNearMeRequest({ off = true } = {}) {
  if (endingNearMe) return;
  endingNearMe = true;
  try {
    nearMeToken += 1;
    nearMeIntent = false;
    clearLocationWait();
    coarseLocationAsked = false;
    const state = geolocate._watchState;
    if (off && (state === "WAITING_ACTIVE" || state === "ACTIVE_ERROR" || state === "BACKGROUND_ERROR")) geolocate.trigger();
    if (placesIsOpen() && placesContext && placesContext.kind === "user" && placesContext.waiting) closePlacesPanel(false);
    syncNearMe();
  } finally {
    endingNearMe = false;
  }
}
function clearLocationWait() {
  if (locationWaitTimer) clearTimeout(locationWaitTimer);
  locationWaitTimer = 0;
}
function armLocationWait() {
  clearLocationWait();
  locationWaitPassed = false;
  // each new request may ask once for a coarse position
  coarseLocationAsked = false;
  const token = nearMeToken;
  locationWaitTimer = setTimeout(() => {
    locationWaitTimer = 0;
    locationWaitPassed = true;
    if (token !== nearMeToken || !nearMeIntent || !locateWatching()) return;
    const words = locationErrorWords("waiting");
    openPlacesPanel({ kind: "user", waiting: true, message: { text: words, action: locationActions() } });
  }, LOCATION_WAIT_MS);
}
// what Try again does from each state of the location control (maplibre's
// trigger() steps through them, and a second call from the background state
// would turn location off): OFF asks once; WAITING_ACTIVE is asking already,
// and the "Still looking" line stays, until that wait has passed with no
// answer, when the request ends and is asked afresh; BACKGROUND and BACKGROUND_ERROR lock
// on to the watch that is running and recentre, without turning it off;
// ACTIVE_LOCK and ACTIVE_ERROR end the watch and ask afresh
function locationRetryStep(state, waitPassed = false) {
  if (!state || state === "OFF") return "ask";
  if (state === "WAITING_ACTIVE") return waitPassed ? "restart" : "wait";
  if (state === "BACKGROUND" || state === "BACKGROUND_ERROR") return "lock";
  return "restart";
}
function retryLocation() {
  const step = locationRetryStep(geolocate._watchState, locationWaitPassed);
  // a watch to restart ends first: its end clears the intent, which the new
  // request then sets
  if (step === "restart") geolocate.trigger();
  nearMeToken += 1;
  nearMeIntent = true;
  nearMeRefused = false;
  setSummaryArea(null);
  if (step === "wait") {
    openPlacesPanel({ kind: "user", waiting: true, message: { text: locationErrorWords("waiting"), action: locationActions() } });
  } else if (step === "lock") {
    openPlacesPanel({ kind: "user", waiting: true });
    // from the background state one trigger() locks on and recentres on the
    // last fix; the running watch is kept
    geolocate._watchState = "BACKGROUND";
    geolocate.trigger();
    if (userLocation) {
      nearMeIntent = false;
      void nearMeFit(userLocation);
    } else {
      armLocationWait();
    }
  } else {
    openPlacesPanel({ kind: "user", waiting: true });
    geolocate.trigger();
    armLocationWait();
  }
  setTimeout(syncNearMe, 60);
}
if (nearMe) {
  if (!(navigator && "geolocation" in navigator)) {
    nearMe.style.display = "none";
  } else {
    nearMe.addEventListener("click", () => {
      // a pending request (finding the location, or still looking after a
      // slow or failed fix): the press ends it
      if (nearMeIntent) {
        endNearMeRequest();
        setTimeout(syncNearMe, 60);
        return;
      }
      // after a refusal or a failed fix, a press is a fresh request
      const state = geolocate._watchState;
      if (nearMeRefused || state === "ACTIVE_ERROR" || state === "BACKGROUND_ERROR") {
        retryLocation();
        return;
      }
      // turning location on opens the list of nearest places once the
      // first fix lands; turning it off ends that wait
      const turningOn = !locateWatching();
      if (turningOn) startNearMeRequest();
      else endNearMeRequest({ off: false });
      setSummaryArea(null);
      if (turningOn) openPlacesPanel({ kind: "user", waiting: true });
      // strict toggle: when watching in any state, a tap turns location
      // fully off. stock trigger() would recentre from the background
      // state instead, which on phones reads as the pill being stuck —
      // it keeps zooming to the user and never switches off.
      if (locateWatching() && geolocate._watchState === "BACKGROUND") {
        geolocate._watchState = "ACTIVE_LOCK";
      }
      geolocate.trigger();
      // off/lock transitions settle synchronously but the first fix
      // arrives async; a short delay covers both
      setTimeout(syncNearMe, 60);
    });
    geolocate.on("trackuserlocationstart", syncNearMe);
    geolocate.on("trackuserlocationend", () => {
      if (!locateWatching()) clearLocationWait();
      syncNearMe();
    });
    geolocate.on("geolocate", () => {
      clearLocationWait();
      syncNearMe();
    });
    geolocate.on("error", syncNearMe);
    // location allowed in the browser's settings while the page is open:
    // a refused Near Me tries again by itself
    if (navigator.permissions && typeof navigator.permissions.query === "function") {
      navigator.permissions.query({ name: "geolocation" }).then((status) => {
        if (!status) return;
        const onChange = () => {
          if (status.state === "granted" && nearMeRefused) retryLocation();
          else if (status.state !== "denied" && nearMeRefused) {
            nearMeRefused = false;
            syncNearMe();
          }
        };
        if (typeof status.addEventListener === "function") status.addEventListener("change", onChange);
        else status.onchange = onChange;
      }).catch(() => {});
    }
  }
}

// one way in to correcting and adding, on every layout: the wordmark's
// Contribute (desktop) and the bar's Contribute (phone) open the same panel.
// its routes render when it opens, so a moving map never rewrites a panel
// the visitor is reading, and the openstreetmap route follows the view. a
// phone gets no link to the openstreetmap editor, which works on a computer:
// its route opens the same view on openstreetmap.org instead. escape and a
// press outside close the panel; focus moves to its heading when it opens
const contributeToggle = document.getElementById("contribute-toggle");
const contributePanel = document.getElementById("contribute-panel");
const contributeGo = document.getElementById("contribute-go");
const contributeEscape = (value) => String(value).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
// the portal route as the panel shows it, or the zoom note when the view
// names no country (ids are prefixed so the markup can be reused)
function contributePortalMarkup(decision, idPrefix) {
  if (decision.kind === "config" || decision.kind === "country") {
    const named = decision.name ? ` · ${contributeEscape(decision.name)}` : "";
    return `<a id="${idPrefix}-portal" class="panel-route" href="${escText(decision.portal)}"><span class="route-text"><strong>Send evidence to the project${named}</strong><span>For invited contributors: sign in, or ask to join.</span></span><span class="route-go" aria-hidden="true">›</span></a>`;
  }
  return `<span id="${idPrefix}-note" class="shell-panel-note" role="note">Zoom to a country to send evidence to the project.</span>`;
}
// the openstreetmap route for a view ({ zoom, lat, lng }, already rounded
// for links): the view's map page on every device. no route opens the
// openstreetmap editor: contributors correct a record through the project
function contributeOsmRouteMarkup(view, minor) {
  const href = escText(`https://www.openstreetmap.org/#map=${view.zoom}/${view.lat}/${view.lng}`);
  const title = "View on OpenStreetMap";
  return `<a id="contribute-osm" class="${minor ? "shell-panel-minor" : "panel-route"}" href="${href}" target="_blank" rel="noopener">${minor ? `${title} ↗` : `<span class="route-text"><strong>${title}</strong><span>The places on this map come from OpenStreetMap. This opens the same view on openstreetmap.org.</span></span><span class="route-go" aria-hidden="true">↗</span>`}</a>`;
}
let contributeOpener = null;
// the portal a hand-off goes to for the view now, or "" where none applies
function contributePortalHref() {
  try {
    const decision = contributeDecision();
    return decision.kind === "config" || decision.kind === "country" ? decision.portal || "" : "";
  } catch (err) {
    return "";
  }
}
function contributeIsOpen() {
  return Boolean(contributePanel) && !contributePanel.hidden;
}
function renderContributeRoutes() {
  const osmHost = document.getElementById("contribute-osm-route");
  const routesHost = document.getElementById("contribute-routes");
  const reportBlock = document.getElementById("contribute-report");
  const minorHost = document.getElementById("contribute-minor");
  const view = viewForLinks();
  const about = CONTRIBUTE_ROUTES.repo
    ? `<a id="contribute-about" class="shell-panel-minor" href="${escText(CONTRIBUTE_ROUTES.repo.href)}" target="_blank" rel="noopener">About the project</a>`
    : "";
  if (powPanelOn()) {
    if (osmHost) osmHost.innerHTML = "";
    if (reportBlock) reportBlock.hidden = true;
    if (routesHost) routesHost.innerHTML = powSessionSaved() ? "" : `<a id="contribute-sign-in" href="${escText(powSignInHref())}">Join or Sign in</a>`;
    if (minorHost) minorHost.innerHTML = about;
    return;
  }
  if (osmHost) osmHost.innerHTML = contributeOsmRouteMarkup(view);
  const decision = contributeDecision();
  if (routesHost) routesHost.innerHTML = contributePortalMarkup(decision, "contribute");
  // "Ask to join" sits beside the report button, before any pin is placed
  const joinHost = document.getElementById("report-missing-join");
  if (joinHost) {
    const portal = decision.kind === "config" || decision.kind === "country" ? decision.portal : "";
    joinHost.innerHTML = portal ? `<a id="report-missing-join-link" href="${escText(portal)}">Ask to join</a>` : "";
  }
  if (minorHost) {
    const review = (decision.kind === "config" || decision.kind === "country") && decision.review
      ? `<a id="contribute-review" class="shell-panel-minor" href="${escText(decision.review)}">Review evidence</a>`
      : "";
    minorHost.innerHTML = review + about;
  }
}
function setContributeOpen(open, opener = null) {
  if (!contributePanel) return;
  contributePanel.hidden = !open;
  [contributeToggle, contributeGo].forEach((button) => {
    if (button) button.setAttribute("aria-expanded", open ? "true" : "false");
  });
  if (open) {
    claimPanelSide("contribute");
    if (timeState.on && typeof setTimeOn === "function") setTimeOn(false, null, { quiet: true });
    contributeOpener = opener;
    // on a phone the sheet would cover an open card, so the card closes
    if (IS_MOBILE && activePlacePopup) activePlacePopup.remove();
    if (reportMode) endReportMode();
    void loadExactRegions();
    renderContributeRoutes();
    const heading = document.getElementById("contribute-heading");
    if (heading) heading.focus();
  }
}
function closeContribute(returnFocus) {
  if (!contributeIsOpen()) return;
  setContributeOpen(false);
  const back = contributeOpener || (IS_MOBILE ? contributeGo : contributeToggle);
  contributeOpener = null;
  if (returnFocus && back && back.focus) back.focus();
}
if (contributePanel) {
  if (contributeToggle) contributeToggle.addEventListener("click", () => (contributeIsOpen() ? closeContribute(false) : setContributeOpen(true, contributeToggle)));
  if (contributeGo) contributeGo.addEventListener("click", () => (contributeIsOpen() ? closeContribute(false) : setContributeOpen(true, contributeGo)));
  const contributeClose = document.getElementById("contribute-close");
  if (contributeClose) contributeClose.addEventListener("click", () => closeContribute(true));
  const reportMissing = document.getElementById("report-missing");
  if (reportMissing) reportMissing.addEventListener("click", () => {
    closeContribute(false);
    startReportMode();
  });
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && contributeIsOpen()) closeContribute(true);
  });
  document.addEventListener("pointerdown", (event) => {
    if (!contributeIsOpen()) return;
    const target = event.target;
    if (contributePanel.contains(target)) return;
    if ([contributeToggle, contributeGo].some((button) => button && button.contains(target))) return;
    if (target instanceof Element && target.closest(".onboard-fix")) return;
    closeContribute(false);
  });
}
// the first-visit card's "How to fix data" closes the card, then opens the
// panel, so the two never stand over each other
document.querySelectorAll("#onboard .onboard-fix").forEach((button) => {
  button.addEventListener("click", () => {
    hideOnboard(false);
    setContributeOpen(true, contributeGo && contributeGo.getClientRects().length ? contributeGo : contributeToggle);
  });
});

// ---- measuring point ---------------------------------------------------
// every distance answers from one reference: the planning pin when down
// (ported in a later step), otherwise the blue dot.
let userLocation = null;   // [lng, lat] from the last geolocate fix
const sessionFixes = [];   // every distinct fix this session, kept on this device only
const sessionFixKeys = new Set();
function sessionFixKey(fix) {
  return `${Number(fix[0]).toFixed(4)},${Number(fix[1]).toFixed(4)}`;
}
// every fix this session, the current one included: the 2 km rule for any
// view that leaves this device (pins, links, the address, the resume record)
// is judged against all of them
function allSessionFixes() {
  const here = typeof userLocation !== "undefined" && userLocation ? [userLocation] : [];
  return [...sessionFixes, ...here];
}
let pinLocation = null;    // [lng, lat] of the planning pin, once ported
// the name of the place a search put the pin on, until the pin is moved by
// hand; cards then measure "From <place>" rather than "From pin"
let pinLabel = null;
let focusedPlace = null;   // coords the guide line is held on
let focusedKey = null;     // its osm identity, for the click-again toggle
const NEAREST_LINE_SOURCE = "nearest-line";
const NEAREST_LINE_LAYER = "nearest-line";

function referencePoint() {
  return pinLocation || userLocation;
}

// great-circle distance in metres; ample precision for a popup readout
function haversineMetres(a, b) {
  const toRad = (deg) => (deg * Math.PI) / 180;
  const earthRadius = 6371000;
  const dLat = toRad(b[1] - a[1]);
  const dLng = toRad(b[0] - a[0]);
  const h = Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(a[1])) * Math.cos(toRad(b[1])) * Math.sin(dLng / 2) ** 2;
  return 2 * earthRadius * Math.asin(Math.sqrt(h));
}

geolocate.on("geolocate", (event) => {
  const firstFix = !userLocation;
  userLocation = [event.coords.longitude, event.coords.latitude];
  // every fix at a new place (to four decimals) is kept, so the 2 km rule
  // is measured from where the visitor was
  const fixKey = sessionFixKey(userLocation);
  if (!sessionFixKeys.has(fixKey)) {
    sessionFixKeys.add(fixKey);
    sessionFixes.push(userLocation);
  }
  // a pinned view kept on this device near the new fix is rounded as well
  try {
    if (pinnedView) keepPinnedView(pinnedView);
  } catch (err) {
    // the pin's state is not set up yet: nothing is pinned
  }
  // a held guide line tracks the moving dot
  ensureNearestLine();
  // the fix answers the pending request, from whichever source it came
  if (nearMeIntent) {
    nearMeToken += 1;
    nearMeIntent = false;
    void nearMeFit(userLocation);
  }
});

// a refused or failed fix leaves a standing message in the places sheet
// with a way on (search or a pin), not a toast that vanishes
geolocate.on("error", (err) => onLocationError(err));

geolocate.on("trackuserlocationend", () => {
  // fires when dropping to the background state too; only clear once the
  // watch is fully off (blue dot removed). _watchState is private, so an
  // api change degrades to keeping the line rather than crashing.
  if (geolocate._watchState && geolocate._watchState !== "OFF") return;
  userLocation = null;
  endNearMeRequest({ off: false });
  // the pin, if down, remains the measuring point; otherwise the line
  // loses its start and clears
  ensureNearestLine();
});

// a new measuring point releases any held guide line
function referenceChanged() {
  focusedPlace = null;
  focusedKey = null;
  ensureNearestLine();
}

// dashed guide line from the measuring point to a place the user has
// tapped — never drawn unbidden to the nearest place: this is a
// browsing map, and nobody is busting for church the way they are for
// a loo. re-added after every basemap switch because setStyle drops
// custom sources and layers.
function ensureNearestLine() {
  // places-source presence proxies "style initialised"; isStyleLoaded()
  // is false during any pending repaint and would skip updates silently
  if (!map.getSource(SOURCES.places)) return;
  if (!map.getSource(NEAREST_LINE_SOURCE)) {
    map.addSource(NEAREST_LINE_SOURCE, {
      type: "geojson",
      data: { type: "FeatureCollection", features: [] }
    });
  }
  if (!map.getLayer(NEAREST_LINE_LAYER)) {
    // insert beneath the place points so dots stay tappable
    map.addLayer({
      id: NEAREST_LINE_LAYER,
      type: "line",
      source: NEAREST_LINE_SOURCE,
      paint: {
        "line-color": "#3b82f6",
        "line-width": 3,
        "line-dasharray": [1.5, 1.5],
        "line-opacity": 0.85
      }
    }, map.getLayer(LAYERS.places) ? LAYERS.places : undefined);
  }
  const ref = referencePoint();
  const target = focusedPlace;
  const features = (ref && target)
    ? [{
        type: "Feature",
        geometry: { type: "LineString", coordinates: [ref, target] },
        properties: {}
      }]
    : [];
  map.getSource(NEAREST_LINE_SOURCE).setData({ type: "FeatureCollection", features });
}

// ---- escaping and link checks for markup built from data ----------------
// tile properties (osm names, tags), fetched json and contributor records all
// reach popups, tooltips and panels as html strings; escape each value with
// escText before it enters markup. RC config strings stay author-controlled
// html as elsewhere in this file
function escText(value) {
  return String(value).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}
// one polite line for a screen reader after an action (a filter ticked, a
// tradition shown alone, a pin dropped): the line is cleared first, so the
// same words said twice are heard twice
let announceTimer = null;
function announce(text) {
  const el = typeof document !== "undefined" ? document.getElementById("map-status") : null;
  if (!el) return;
  el.textContent = "";
  if (announceTimer) clearTimeout(announceTimer);
  announceTimer = setTimeout(() => { el.textContent = String(text || ""); }, 60);
}
// an href only when the value parses as an http or https url; else ""
function safeHttpUrl(value) {
  if (typeof value !== "string" || !value.trim()) return "";
  try {
    const url = new URL(value.trim());
    return url.protocol === "http:" || url.protocol === "https:" ? url.href : "";
  } catch (err) {
    return "";
  }
}
// an openstreetmap object link only for node, way or relation with a digit id
function osmObjectUrl(type, id) {
  const t = String(type === undefined || type === null ? "" : type).toLowerCase();
  const n = String(id === undefined || id === null ? "" : id);
  return (t === "node" || t === "way" || t === "relation") && /^[0-9]+$/.test(n)
    ? `https://www.openstreetmap.org/${t}/${n}`
    : "";
}
// the openstreetmap editor opened on one object, under the same check as
// the object link. whoever follows it edits under their own account
function osmEditUrl(type, id) {
  const t = String(type === undefined || type === null ? "" : type).toLowerCase();
  const n = String(id === undefined || id === null ? "" : id);
  return (t === "node" || t === "way" || t === "relation") && /^[0-9]+$/.test(n)
    ? `https://www.openstreetmap.org/edit?editor=id&${t}=${n}`
    : "";
}
// the popup's edit link, only where the tile names the object. phones get
// none, because the editor does not work on them
function osmEditLinkHtml(props, isMobile) {
  const p = props || {};
  const href = isMobile ? "" : osmEditUrl(p.osm_type, p.osm_id);
  return href
    ? `<a href="${escText(href)}" target="_blank" rel="noopener" title="Edit this record in OpenStreetMap. You need an OpenStreetMap account. Edits reach this map at the next annual audit.">Edit in OSM</a>`
    : "";
}
// the name of a place record: its name as its community writes it (the
// tile's name), else its english name, else the unnamed wording. the
// 2026-09-01 tiles give an unnamed place an empty name, so no popup, label or
// link may show the raw value
const UNNAMED_PLACE = "Unnamed place";
function placeDisplayName(props) {
  const p = props || {};
  return p.name || p["name:en"] || p.name_en || UNNAMED_PLACE;
}
// @place-record-begin
// a touch screen without hover (a phone, also on its side) gets no
// OpenStreetMap editor link: the editor needs a mouse and a wide screen
const TOUCH_ONLY = IS_MOBILE || Boolean(globalThis.matchMedia && globalThis.matchMedia("(hover: none)").matches);
// ---- the place record in plain words ------------------------------------
// shared by the place card, the list of places and the summary of
// traditions in view. an unknown value reads "Not recorded", in words
const NOT_RECORDED = "Not recorded";
// the card's title is the name its community writes (the tile's name); an
// english name the tile also carries shows beneath it when it differs
function placeTitles(props) {
  const p = props || {};
  const local = String(p.name || "").trim();
  const english = String(p["name:en"] || p.name_en || "").trim();
  if (!local) return { title: english || UNNAMED_PLACE, subtitle: "" };
  return { title: local, subtitle: english && english !== local ? english : "" };
}
// the key a place answers to when one tradition is shown alone: a named
// tradition, "other" (recorded, outside the palette) or "unrecorded"
function focusKeyFor(religion, knownKeys, aliases = religionTags) {
  const key = religionReading(religion, aliases);
  if (!key) return "unrecorded";
  return knownKeys.includes(key) ? key : "other";
}
// an openstreetmap tag value as words: underscores as spaces, a capital first
function tagWords(value) {
  const text = String(value === undefined || value === null ? "" : value).trim().replace(/_/g, " ").replace(/\s+/g, " ");
  return text ? text.charAt(0).toUpperCase() + text.slice(1) : "";
}
// traditions outside the palette that have a name of their own, keyed by the
// folded tag (no diacritics or apostrophes, spaces as underscores); other
// spellings of the same tag point to the key. a value with no name reads as
// the tag in plain words
const OTHER_TRADITION_NAMES = {
  bahai: "Bahá'í", maori: "Māori", jain: "Jain", zoroastrian: "Zoroastrian", spiritualist: "Spiritualist",
  unitarian_universalist: "Unitarian Universalist", pagan: "Pagan", druze: "Druze", yazidi: "Yazidi",
  mandaean: "Mandaean", rastafarian: "Rastafari", tenrikyo: "Tenrikyo", caodaism: "Cao Đài",
  confucian: "Confucian", scientologist: "Scientology", chinese_folk: "Chinese folk religion",
  multifaith: "Shared or multi-faith", animist: "Animist", voodoo: "Vodou", eckankar: "Eckankar",
  theosophy: "Theosophy", humanist: "Humanist", cheondoism: "Cheondoism", wicca: "Wicca"
};
const OTHER_TRADITION_SPELLINGS = {
  bahai_faith: "bahai", jainism: "jain", zoroastrianism: "zoroastrian", parsi: "zoroastrian", spiritualism: "spiritualist",
  paganism: "pagan", rastafari: "rastafarian", scientology: "scientologist", confucianism: "confucian",
  animism: "animist", vodou: "voodoo", vodun: "voodoo", multi_faith: "multifaith", interfaith: "multifaith", interreligious: "multifaith", all_faiths: "multifaith", multireligious: "multifaith", multi_religious: "multifaith", various: "multifaith",
  theosophical: "theosophy", theosophist: "theosophy", humanism: "humanist", wiccan: "wicca", maori_religion: "maori"
};
// the key a tag outside the palette is gathered and named under
function otherTraditionKey(value, spellings = OTHER_TRADITION_SPELLINGS) {
  const folded = String(value === undefined || value === null ? "" : value).normalize("NFD").replace(/\p{M}/gu, "")
    .toLowerCase().trim().replace(/['ʼ’`]/g, "").replace(/[\s-]+/g, "_");
  return (spellings && spellings[folded]) || folded;
}
// the name a tradition outside the palette is shown by, or "" for none
function otherTraditionName(key, names = OTHER_TRADITION_NAMES) {
  return (names && Object.prototype.hasOwnProperty.call(names, key) && names[key]) || "";
}
// the spellings the palette folds (religionTagMap: tag → palette key, or ""
// for a value that names no tradition), set when the taxonomy loads
let religionTags = null;
// a religion tag as the palette reads it: lower case, another spelling of a
// palette tradition as that tradition, a value that names none as ""
function religionReading(religion, aliases = religionTags) {
  const raw = String(religion === undefined || religion === null ? "" : religion).trim().toLowerCase();
  if (!raw || raw === "unknown") return "";
  const folded = aliases && typeof aliases.get === "function" ? aliases.get(raw.replace(/\s+/g, "_")) : undefined;
  return folded === undefined ? raw : folded;
}
// a denomination tag in plain words: the taxonomy's label where the tag is
// one of its openstreetmap aliases, else the tag as words; several values
// (openstreetmap separates them with ;) each in turn. never a raw tag
function denominationWords(tag, labelByAlias) {
  const parts = String(tag === undefined || tag === null ? "" : tag).split(";").map((s) => s.trim()).filter(Boolean)
    .filter((s) => s.toLowerCase() !== "unknown");
  if (!parts.length) return NOT_RECORDED;
  const words = parts.map((part) => {
    const label = labelByAlias && typeof labelByAlias.get === "function" ? labelByAlias.get(part.toLowerCase()) : null;
    return label || tagWords(part);
  });
  return [...new Set(words)].join(", ");
}
// the palette key a religion tag draws in: one of the named traditions, or
// "unknown" (unrecorded, or a tradition outside the palette)
function traditionKey(religion, knownKeys, aliases = religionTags) {
  const key = religionReading(religion, aliases);
  return knownKeys.includes(key) ? key : "unknown";
}
// the tradition in words: the palette's word, the name of a tradition
// outside the palette where it has one, else the tag as words, or unrecorded
function traditionWords(religion, labels, aliases = religionTags) {
  const key = religionReading(religion, aliases);
  if (!key) return NOT_RECORDED;
  const entry = (labels || []).find((c) => c.key === key);
  return entry ? entry.label : (otherTraditionName(otherTraditionKey(key)) || tagWords(key));
}
// a small mark of its own for each tradition, drawn beside its colour in the
// summary, the list and the card, so no tradition is told by colour alone.
// shapes on a 12 px grid; currentColor takes the tradition's colour
const TRADITION_MARK_SHAPES = {
  christian: '<path d="M5 0.6h2v3.4h3.4v2H7v5.4H5V6H1.6V4H5z"/>',
  muslim: '<path d="M8.2 1.1a5.1 5.1 0 1 0 0 9.8a4 4 0 1 1 0-9.8z"/>',
  hindu: '<path d="M6 0.8l5.4 9.6H0.6z"/>',
  buddhist: '<circle cx="6" cy="6" r="5.2"/><circle cx="6" cy="6" r="1.8" fill="#0f172a"/>',
  jewish: '<path d="M6 0.4L10.9 8.8H1.1zM6 11.6L1.1 3.2h9.8z"/>',
  sikh: '<path d="M6 0.4L11.6 6L6 11.6L0.4 6z"/>',
  shinto: '<path d="M1.4 1.4h9.2v9.2H1.4z"/>',
  taoist: '<circle cx="6" cy="6" r="4.6" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M6 1.4a4.6 4.6 0 0 1 0 9.2z"/>',
  unknown: '<circle cx="6" cy="6" r="3.9" fill="none" stroke="currentColor" stroke-width="2.2"/>',
  // another tradition: a neutral filled disc, as its dot is drawn
  other: '<circle cx="6" cy="6" r="4.6"/>'
};
// the same marks drawn on the dots from street zoom: path data on the 12 unit
// grid, with the fill rule each needs, in an ink that reads on the dot
const DOT_MARK_PATHS = {
  christian: [["M5 0.6h2v3.4h3.4v2H7v5.4H5V6H1.6V4H5z"]],
  muslim: [["M8.2 1.1a5.1 5.1 0 1 0 0 9.8a4 4 0 1 1 0-9.8z"]],
  hindu: [["M6 0.8l5.4 9.6H0.6z"]],
  buddhist: [["M0.8 6a5.2 5.2 0 1 0 10.4 0a5.2 5.2 0 1 0-10.4 0zM4.2 6a1.8 1.8 0 1 0 3.6 0a1.8 1.8 0 1 0-3.6 0z", "evenodd"]],
  jewish: [["M6 0.4L10.9 8.8H1.1zM6 11.6L1.1 3.2h9.8z"]],
  sikh: [["M6 0.4L11.6 6L6 11.6L0.4 6z"]],
  shinto: [["M1.4 1.4h9.2v9.2H1.4z"]],
  taoist: [["M0.6 6a5.4 5.4 0 1 0 10.8 0a5.4 5.4 0 1 0-10.8 0zM2.2 6a3.8 3.8 0 1 0 7.6 0a3.8 3.8 0 1 0-7.6 0z", "evenodd"], ["M6 1.4a4.6 4.6 0 0 1 0 9.2z"]],
  unknown: [["M1 6a5 5 0 1 0 10 0a5 5 0 1 0-10 0zM3.2 6a2.8 2.8 0 1 0 5.6 0a2.8 2.8 0 1 0-5.6 0z", "evenodd"]],
  // another tradition's neutral dot carries a small centre point
  other: [["M3.8 6a2.2 2.2 0 1 0 4.4 0a2.2 2.2 0 1 0-4.4 0z"]]
};
// white or near-black, whichever holds the higher contrast on a dot colour
function markInk(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || ""));
  if (!m) return "#0b0c10";
  const channel = (i) => {
    const c = parseInt(m[1].slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  };
  const lum = 0.2126 * channel(0) + 0.7152 * channel(2) + 0.0722 * channel(4);
  const onWhite = 1.05 / (lum + 0.05);
  const onDark = (lum + 0.05) / 0.0546;
  return onWhite >= onDark ? "#ffffff" : "#0b0c10";
}
// a tradition's colour as the dark chrome shows it (marks, swatches, the
// summary's bar, list rows): each is lifted toward white, keeping its hue,
// until it holds 4.5:1 on the lightest dark surface a mark sits on (a pill
// over a white basemap, or a row under the pointer: the default ground)
function chromeInk(hex, ground = "#3a4255") {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || ""));
  if (!m) return hex;
  const lin = (c) => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
  const enc = (c) => (c <= 0.0031308 ? 12.92 * c : 1.055 * Math.pow(c, 1 / 2.4) - 0.055);
  const rgb = [0, 2, 4].map((i) => lin(parseInt(m[1].slice(i, i + 2), 16) / 255));
  const g = /^#?([0-9a-f]{6})$/i.exec(ground)[1];
  const groundRgb = [0, 2, 4].map((i) => lin(parseInt(g.slice(i, i + 2), 16) / 255));
  const surface = 0.2126 * groundRgb[0] + 0.7152 * groundRgb[1] + 0.0722 * groundRgb[2];
  for (let t = 0; t <= 1.0001; t += 0.02) {
    const mixed = rgb.map((c) => c + (1 - c) * t);
    const lum = 0.2126 * mixed[0] + 0.7152 * mixed[1] + 0.0722 * mixed[2];
    if ((lum + 0.05) / (surface + 0.05) >= 4.5) {
      return "#" + mixed.map((c) => Math.round(enc(c) * 255).toString(16).padStart(2, "0")).join("");
    }
  }
  return "#ffffff";
}
// a tradition's swatch beside its words (summary rows, cards, lists, the
// pill): the dot as the map draws it, in the map's fill colour with the glyph
// it carries, set off the dark chrome by a thin light ring; "not recorded" is
// the map's hollow ring. the pale tints (chromeInk) are for words only
const DOT_MARK_INK = { muslim: "#ffffff" };
function dotMarkInk(key, colour) {
  return DOT_MARK_INK[key] || markInk(colour);
}
function traditionMarkSvg(key, colour) {
  const ring = '<circle cx="6" cy="6" r="5.6" fill="none" stroke="rgba(248,250,252,0.85)" stroke-width="0.8"/>';
  if (key === "unknown" || key === "unrecorded") {
    return `<svg class="trad-mark" viewBox="0 0 12 12" width="12" height="12" aria-hidden="true" focusable="false"><circle cx="6" cy="6" r="4.6" fill="none" stroke="${colour}" stroke-width="1.8"/>${ring}</svg>`;
  }
  const paths = (DOT_MARK_PATHS[key] || []).map((p) => {
    const [d, rule] = Array.isArray(p) ? p : [p];
    return `<path d="${d}"${rule ? ` fill-rule="${rule}"` : ""}/>`;
  }).join("");
  const glyph = paths ? `<g fill="${dotMarkInk(key, colour)}">${paths}</g>` : "";
  return `<svg class="trad-mark" viewBox="0 0 12 12" width="12" height="12" aria-hidden="true" focusable="false"><circle cx="6" cy="6" r="5.2" fill="${colour}"/>${glyph}${ring}</svg>`;
}
// the snapshot the place tiles were built from, read from the tile address
// the runtime already uses (places-v2-YYYYMMDD-…), so the date is written in
// one place; null when the address names none
function placeSnapshotDate(tilesUrl) {
  const m = /\/places-v2-(\d{4})(\d{2})(\d{2})-[^/]+\//.exec(String(tilesUrl || ""));
  if (!m) return null;
  const months = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
  const month = Number(m[2]);
  const day = Number(m[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  return { iso: `${m[1]}-${m[2]}-${m[3]}`, words: `${day} ${months[month - 1]} ${m[1]}` };
}
const PLACE_SNAPSHOT = placeSnapshotDate(CONFIG.tiles.places);
// the status line under a card's facts
function recordStatusLine(snapshot) {
  return snapshot
    ? `From OpenStreetMap, snapshot ${snapshot.words}. Not reviewed by the project.`
    : "From OpenStreetMap. Not reviewed by the project.";
}
// a straight-line distance in rounded words (about 270 m, about 2.5 km,
// about 14 km); the list and the card give no walking time
function roundedDistanceWords(metres) {
  if (!Number.isFinite(metres) || metres < 0) return "";
  if (metres < 950) return `about ${Math.max(10, Math.round(metres / 10) * 10)} m`;
  if (metres < 9950) {
    const km = Math.round(metres / 100) / 10;
    return `about ${Number.isInteger(km) ? km : km.toFixed(1)} km`;
  }
  return `about ${Math.round(metres / 1000)} km`;
}
// the english labels of the denomination taxonomy by openstreetmap alias,
// filled when the taxonomy loads; until then a tag shows as words
let denominationLabelByAlias = new Map();
function traditionColour(key) {
  const entry = countLabels.find((c) => c.key === key);
  return entry ? entry.color : "#9ca3af";
}
// one row of a card's description list
function factRowHtml(label, valueHtml) {
  return `<div class="place-attr"><dt class="place-attr-key">${label}</dt><dd class="place-attr-val">${valueHtml}</dd></div>`;
}
// the facts table: always three rows, in this order, unknowns in words
function placeFactsHtml(props) {
  const p = props || {};
  const key = traditionKey(p.religion, KNOWN_RELIGIONS);
  const tradition = traditionWords(p.religion, countLabels);
  const denomination = denominationWords(p.denomination, denominationLabelByAlias);
  const start = String(p.start_date === undefined || p.start_date === null ? "" : p.start_date).trim();
  const words = (text) => (text === NOT_RECORDED ? `<span class="fact-missing">${NOT_RECORDED}</span>` : escText(text));
  return `<dl class="place-attrs place-facts">` +
    factRowHtml("Tradition", `${traditionMarkSvg(key, traditionColour(key))}${words(tradition)}`) +
    factRowHtml("Denomination", words(denomination)) +
    factRowHtml("Recorded start", start ? `${escText(start)} <span class="fact-source">OpenStreetMap tag</span>` : words(NOT_RECORDED)) +
    `</dl>`;
}
// the card's ways on, from the places drawn now: the next nearest place and
// the others of the same tradition nearby. rows are the list's rows
// ({ key, coords, props, metres }) measured from this place, nearest first,
// this place left out
// this place left out. "Next nearest" also passes over the places already
// visited on this walk (trail), so it never leads back to the card just left
function onwardPlaces(rows, selfKey, tradition, knownKeys, trail = []) {
  const others = (rows || []).filter((row) => row && row.key !== selfKey);
  const visited = new Set(trail || []);
  // an approximate place is never "Next nearest": its distance would be finer
  // than its area
  const next = others.find((row) => !visited.has(row.key) && !isApproximatePlace(row.props)) || null;
  const same = others.filter((row) => focusKeyFor((row.props || {}).religion, knownKeys) === tradition);
  return { next, same };
}
// the card's onward block: a button to the next nearest place's card and,
// where others of its tradition are drawn nearby, one to list them
function onwardHtml(onward, traditionWord) {
  if (!onward || (!onward.next && !onward.same.length)) return "";
  const parts = [];
  if (onward.next) {
    const p = onward.next.props || {};
    const distance = roundedDistanceWords(onward.next.metres);
    parts.push(`<button type="button" class="card-onward-next" data-way="next"><span class="onward-label">Next nearest</span><span class="onward-name">${escText(placeDisplayName(p))}</span>${distance ? `<span class="onward-meta">${escText(distance)}</span>` : ""}</button>`);
  }
  if (onward.same.length) {
    const n = onward.same.length;
    parts.push(`<button type="button" class="card-onward-same" data-way="same"><span class="onward-label">Others of this tradition nearby</span><span class="onward-name">${n.toLocaleString("en-NZ")} ${escText(traditionWord)} ${n === 1 ? "place" : "places"} in view</span></button>`);
  }
  return `<nav class="card-onward" aria-label="Nearby places">${parts.join("")}</nav>`;
}
// outside links name where they go
const LINK_TO_GOOGLE = '<span class="link-dest">Google Maps ↗</span>';
const LINK_OUT = '<span class="link-dest" aria-hidden="true">↗</span>';
function streetViewPageUrl(latFixed, lngFixed) {
  return `https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=${latFixed},${lngFixed}`;
}
// the card's actions, after its facts: directions, street view, the record
// on openstreetmap, its editor (desktop only) and the portal route. a place
// whose location is approximate gets only the correction route, carrying its
// published area: a link to six decimal places or to the source record would
// contradict it. coords is [lng, lat]
function placeActionsHtml(props, coords, opts = {}) {
  const latFixed = coords[1].toFixed(6);
  const lngFixed = coords[0].toFixed(6);
  const parts = [];
  if (opts.approximate) {
    // shown as an area: no link carries the point or the source record, and
    // nothing shares it; only the correction route, with the published area
    const href = opts.revise ? portalAreaReviseHref(opts.name, coords, opts.radius, props) : "";
    if (href) parts.push(reviseLinkHtml(opts.name, null, null, props, href));
    return parts.length ? `<div class="popup-actions">${parts.join("")}</div>` : "";
  }
  if (opts.compact) return placeMoreActionsHtml(props, latFixed, lngFixed, opts);
  // a desktop card: Street View (in the card, where the card has room for
  // it) and the correction route in view; Directions, the record on
  // openstreetmap, the coordinates and Share under one "More". no card links
  // to the openstreetmap editor: contributors correct a record here
  parts.push(opts.streetViewPanel
    ? `<button type="button" class="sv-toggle" aria-expanded="false" aria-controls="${opts.streetViewPanel}">Street View</button>`
    : `<a href="${escText(streetViewPageUrl(latFixed, lngFixed))}" target="_blank" rel="noopener">Street View${LINK_TO_GOOGLE}</a>`);
  if (opts.revise) parts.push(reviseLinkHtml(opts.name, latFixed, lngFixed, props));
  const more = [];
  more.push(`<a href="${escText(directionsUrl(latFixed, lngFixed))}" target="_blank" rel="noopener">Directions${LINK_TO_GOOGLE}</a>`);
  const osm = opts.osmHref !== undefined ? opts.osmHref : osmLinkHref(props, latFixed, lngFixed);
  if (osm) more.push(`<a href="${escText(osm)}" target="_blank" rel="noopener">Open in OpenStreetMap${LINK_OUT}</a>`);
  if (opts.copy) more.push(`<button type="button" data-copy="${latFixed},${lngFixed}">Copy coords</button>`);
  more.push(placeShareButtonHtml(props));
  return `<div class="popup-actions">${parts.join("")}</div>` +
    `<details class="card-more"><summary>More<span class="card-more-what">Directions, OpenStreetMap, Share</span></summary><div class="popup-actions">${more.filter(Boolean).join("")}</div></details>`;
}
// a phone's card keeps its facts and ways on in reach: Street View
// beside "Next nearest" in its first row, the correction route on
// its own row, and the other outside services (directions, the record on
// openstreetmap) with Share under one "More" row. no link to the editor
function placeMoreActionsHtml(props, latFixed, lngFixed, opts = {}) {
  const more = [];
  more.push(`<a href="${escText(directionsUrl(latFixed, lngFixed))}" target="_blank" rel="noopener">Directions${LINK_TO_GOOGLE}</a>`);
  const osm = opts.osmHref !== undefined ? opts.osmHref : osmLinkHref(props, latFixed, lngFixed);
  if (osm) more.push(`<a href="${escText(osm)}" target="_blank" rel="noopener">View on OpenStreetMap${LINK_OUT}</a>`);
  more.push(placeShareButtonHtml(props));
  const revise = opts.revise ? reviseLinkHtml(opts.name, latFixed, lngFixed, props) : "";
  return (revise ? `<div class="popup-actions card-revise">${revise}</div>` : "") +
    `<details class="card-more"><summary>More<span class="card-more-what">Directions, OpenStreetMap, Share</span></summary><div class="popup-actions">${more.filter(Boolean).join("")}</div></details>`;
}
// a phone card's first row: the way on to the next nearest place and, for a
// precisely located place, Street View (google's page) beside it. onward is
// the html of the card's ways on (or ""); coords is [lng, lat], or null for
// no Street View. the link keeps the card-directions class, whose style is
// the first row's outside link
function cardFirstRowHtml(onward, coords, panel = "") {
  if (panel && Array.isArray(coords)) {
    return `<div class="card-first-row">${onward || ""}<button type="button" class="sv-toggle card-directions card-streetview" aria-expanded="false" aria-controls="${escText(panel)}">Street View</button></div>`;
  }
  const streetView = Array.isArray(coords)
    ? `<a class="card-directions card-streetview" href="${escText(streetViewPageUrl(coords[1].toFixed(6), coords[0].toFixed(6)))}" target="_blank" rel="noopener">Street View${LINK_TO_GOOGLE}</a>`
    : "";
  if (!onward && !streetView) return "";
  return `<div class="card-first-row">${onward || ""}${streetView}</div>`;
}
// "Share": a link that reopens this card, for a place with an openstreetmap
// identity only
function placeShareButtonHtml(props) {
  const p = props || {};
  const type = String(p.osm_type || "");
  const id = String(p.osm_id === undefined || p.osm_id === null ? "" : p.osm_id);
  if (!/^(node|way|relation)$/.test(type) || !/^\d+$/.test(id)) return "";
  return `<button type="button" data-share-place="${type}/${id}">Share</button>`;
}
// the whole card for a place from the tiles. the title row drags the card;
// the rest scrolls when a short screen cannot hold it
function placeCardHtml(props, coords, opts = {}) {
  const { title, subtitle } = placeTitles(props);
  // On a phone the whole panorama should fit before the scrollable facts.
  const preview = opts.compact && opts.streetViewPanel && !opts.approximate
    ? cardFirstRowHtml(opts.onwardHtml || "", coords, opts.streetViewPanel) +
      `<div class="streetview sv-compact" id="${escText(opts.streetViewPanel)}" hidden></div>`
    : "";
  // a name may be in any script: its direction follows its own text; the
  // english name under it is marked as english
  return `<div class="popup-header" data-drag-handle="true"><h2 class="popup-title" dir="auto">${escText(title)}</h2></div>` +
    (subtitle ? `<div class="popup-subtitle" lang="en" dir="ltr">${escText(subtitle)}</div>` : "") +
    `<div class="card-scroll">` + preview +
    placeFactsHtml(props) +
    distanceRowsHtml(coords) +
    `<p class="place-status">${escText(recordStatusLine(PLACE_SNAPSHOT))}</p>` +
    (opts.compact
      ? (preview ? "" : cardFirstRowHtml(opts.onwardHtml || "", opts.approximate ? null : coords)) +
        (opts.fromList ? `<button type="button" class="card-back">Back to the list</button>` : "") +
        placeActionsHtml(props, coords, { revise: true, name: opts.name, streetViewPanel: opts.streetViewPanel, compact: true, approximate: opts.approximate, radius: opts.radius }) +
        `</div>`
      : placeCardActionsHtml(props, coords, opts));
}
function placeCardActionsHtml(props, coords, opts) {
  return placeActionsHtml(props, coords, { revise: true, name: opts.name, copy: opts.copy, streetViewPanel: opts.streetViewPanel, approximate: opts.approximate, radius: opts.radius }) +
    (opts.streetViewPanel && !opts.approximate ? `<div class="streetview" id="${opts.streetViewPanel}" hidden></div>` : "") +
    (opts.onwardHtml || "") +
    (opts.fromList ? `<button type="button" class="card-back">Back to the list</button>` : "") +
    `</div>`;
}
// @place-record-end

// the popup's openstreetmap link: the record itself where the tile names
// it (every 2026-09-01 record does), else the map at the point
function osmLinkHref(props, latFixed, lngFixed) {
  const p = props || {};
  return osmObjectUrl(p.osm_type, p.osm_id) ||
    `https://www.openstreetmap.org/?mlat=${latFixed}&mlon=${lngFixed}#map=18/${latFixed}/${lngFixed}`;
}
// the one-line name label of the hover and pinned popups
function placeLabelHtml(name) {
  return `<div style="font-weight:600;color:inherit;">${escText(name)}</div>`;
}
// the title row of a census area popup
function censusAreaHeaderHtml(name) {
  return `<div class="popup-header"><h2 class="popup-title" dir="auto">${escText(name)}</h2></div>`;
}
// the mapped places of worship in a census area, once, with the snapshot
// they come from (a { words } date, or a label string from the product)
// the area card's count of places, said for a visitor: "137 places of worship
// mapped in OpenStreetMap on 1 September 2026: today's map, the same for
// every census year." dateWords is the snapshot's date in words
function censusPlaceTotalHtml(count, per10k, dateWords) {
  const n = Number(count) || 0;
  const rate = Number.isFinite(per10k) ? ` That is ${per10k.toFixed(1)} per 10,000 residents.` : "";
  const when = dateWords ? ` on ${dateWords}` : "";
  return `<p class="census-place-total"><strong>${escText(`${n.toLocaleString("en-NZ")} ${n === 1 ? "place" : "places"} of worship mapped in OpenStreetMap${when}`)}</strong>` +
    `${escText(`: today's map, the same for every census year.${rate}`)}</p>`;
}
// the census area hover popup: area name, then the metric line
function censusHoverHtml(name, metricLabel, year, valueText) {
  return `<div style="font-weight:600;">${escText(name)}</div>` +
    `<div>${escText(metricLabel)} (${escText(year)}): ${escText(valueText)}</div>`;
}
// the dated-place popup. every record string is escaped; the osm link needs a
// valid object type and id; coords is [lng, lat]
function datedPlacePopupHtml(pr, coords, opts = {}) {
  const [lng, lat] = coords;
  const name = pr.name || UNNAMED_PLACE;
  const reviewed = pr.source === "reviewed_occupancy";
  // a v2 place's annual record stands for one counted year: its start_year
  // and end_year are that year, so the dated span and the founding are read
  // from the cited period and the place's founding_year instead
  const annual = reviewed && Number.isFinite(pr.target_year);
  const shownStart = annual ? pr.period_start_year : pr.start_year;
  const shownEnd = annual ? pr.period_end_year : pr.end_year;
  // a reviewed period states its windows: "1899–1901 to 1960" reads
  // as a start somewhere in 1899–1901 and an end in 1960
  const startWords = reviewed && Number.isFinite(pr.start_lower) && Number.isFinite(pr.start_upper) && pr.start_lower !== pr.start_upper
    ? `${pr.start_lower}–${pr.start_upper}`
    : reviewed && !Number.isFinite(pr.start_lower) && Number.isFinite(pr.start_upper)
      ? `by ${pr.start_upper}`
      : `${shownStart || "?"}`;
  const endWords = reviewed && pr.end_unknown
    ? "end undated"
    : reviewed && Number.isFinite(pr.end_lower) && Number.isFinite(pr.end_upper) && pr.end_lower !== pr.end_upper
      ? `${pr.end_lower}–${pr.end_upper}`
      : reviewed && Number.isFinite(pr.end_lower) && !Number.isFinite(pr.end_upper)
        ? `after ${pr.end_lower}`
        : reviewed && pr.still_active_asof
          ? `in use as of ${pr.still_active_asof}`
          : `${shownEnd || "present"}`;
  const founded = annual ? pr.founding_year : pr.start_year;
  const prospective = censusState.enabled &&
    Number.isFinite(founded) && founded > censusState.year;
  const approximate = isApproximatePlace(pr);
  const key = traditionKey(pr.religion, KNOWN_RELIGIONS);
  const words = (text) => (text === NOT_RECORDED ? `<span class="fact-missing">${NOT_RECORDED}</span>` : escText(text));
  const row = factRowHtml;
  // the same table, plain words, status line and correction route as the
  // snapshot card; a location shown as an area keeps its radius row and
  // gets no pinpoint links
  return `<div class="popup-header"><h2 class="popup-title" dir="auto">${escText(name)}</h2></div>` +
    `<div class="card-scroll">` +
    `<dl class="place-attrs place-facts">` +
    row("Tradition", `${traditionMarkSvg(key, traditionColour(key))}${words(traditionWords(pr.religion, countLabels))}`) +
    row("Denomination", words(denominationWords(pr.denomination, denominationLabelByAlias))) +
    datedRowsHtml(pr, reviewed, startWords, endWords) +
    (annual ? row("Counted", `in use in ${escText(pr.target_year)}`) : "") +
    (approximate ? row("Location", `approximate, within ${areaRadiusWords(pr.radius_m)}`) : "") +
    (reviewed && pr.end_reason ? row("Ended", escText(String(pr.end_reason).replace(/_/g, " "))) : "") +
    `</dl>` +
    (prospective ? `<div class="place-note">Founded after ${censusState.year} — shown because "show later foundations" is on.</div>` : "") +
    (reviewed
      ? (approximate
        // plain words: who checked it, and why the map shows no point
        ? `<div class="place-note">A reviewer checked this record against evidence. Its location is published only as an area, so the map gives no point or distance for it.</div>`
        : `<div class="place-note">A period of use recorded from evidence and accepted by a reviewer; a dashed ring means ${censusState.year} falls inside a start or end window.</div>`)
      : `<p class="place-status">${escText(recordStatusLine(PLACE_SNAPSHOT))}</p>`) +
    placeActionsHtml(pr, [lng, lat], { approximate, radius: pr.radius_m, osmHref: osmObjectUrl(pr.osm_type, pr.osm_id), revise: true, name }) +
    (opts.onwardHtml || "") +
    (opts.fromList ? `<button type="button" class="card-back">Back to the list</button>` : "") +
    `</div>`;
}
// the dated card's start and end in the snapshot card's words: "Recorded
// start" and, where the record has one, "Recorded end"; a tag-dated place
// marks both as OpenStreetMap tags, a reviewed period gives its windows
function datedRowsHtml(pr, reviewed, startWords, endWords) {
  const tag = reviewed ? "" : ' <span class="fact-source">OpenStreetMap tag</span>';
  const start = reviewed ? startWords : `${pr.start_year || "?"}`;
  const rows = [factRowHtml("Recorded start", `${escText(start)}${tag}`)];
  if (reviewed && pr.still_active_asof && endWords === `in use as of ${pr.still_active_asof}`) {
    rows.push(factRowHtml("Still in use", `as of ${escText(pr.still_active_asof)}`));
  } else if (reviewed ? endWords !== "present" : Boolean(pr.end_year)) {
    rows.push(factRowHtml("Recorded end", `${escText(reviewed ? endWords : pr.end_year)}${tag}`));
  }
  return rows.join("");
}

// holding focus keys on osm identity so the line survives popup close
// (useful for planning); clicking the same place again, or changing the
// measuring point, releases the line back to the nearest place
// deep link into the portal's revise flow for a public-map place (jb
// 2026-09-03): the portal reads ?revise=1 and opens the same card a click
// on the place's dot would. empty on pages without a portal
let placeCountryOverrides = new Map();
// the rules this script accepts for each tile edition, as "tile code>portal country" and its number of places; a list with another rule, another count, a malformed key or a repeated key is ignored whole
const PLACE_COUNTRY_OVERRIDE_RULES = { "20260901": { "IL>ps": 302 } };
async function loadPlaceCountryOverrides() {
  const edition = CONFIG.tiles.places.match(/\/places-v2-(\d{8})-[^/]+\//)?.[1];
  const expected = PLACE_COUNTRY_OVERRIDE_RULES[edition];
  try {
    const res = await fetch(`${SHARED_BASE}data/place-country-overrides.json`);
    const doc = res.ok ? await res.json() : null;
    if (!expected || doc?.schema_version !== 1 || doc.tiles_edition !== edition ||
        !Array.isArray(doc.rules) || doc.rules.length !== Object.keys(expected).length) return;
    const overrides = new Map();
    const seenRules = new Set();
    for (const rule of doc.rules) {
      if (typeof rule?.portal_country !== "string" || !/^[a-z]{2}$/.test(rule.portal_country) ||
          typeof rule.tile_country !== "string" || !/^[A-Z]{2}$/.test(rule.tile_country) ||
          !Array.isArray(rule.ids) || rule.count !== rule.ids.length ||
          new Set(rule.ids).size !== rule.ids.length ||
          !rule.ids.every((id) => typeof id === "string" && /^[nwr][1-9][0-9]*$/.test(id))) return;
      const ruleKey = `${rule.tile_country}>${rule.portal_country}`;
      if (expected[ruleKey] !== rule.ids.length || seenRules.has(ruleKey) || rule.ids.some((id) => overrides.has(id))) return;
      seenRules.add(ruleKey);
      const override = { portalCountry: rule.portal_country, tileCountry: rule.tile_country };
      for (const id of rule.ids) overrides.set(id, override);
    }
    placeCountryOverrides = overrides;
    if (activePlaceReviseArgs && activePlacePopup?.isOpen()) {
      const link = activePlacePopup.getElement()?.querySelector(".popup-revise");
      if (link) link.href = portalReviseHref(...activePlaceReviseArgs);
    }
  } catch {
    // the revise link can still use the tile code or the country under the point
  }
}

// revise-link country: the page's country, then an edition-specific override
// or tile code supported by the portal, then the country under the point
function countryForPlace(props, lat, lng) {
  if (RC.countryCode) return { code: RC.countryCode };
  const registry = window.POW_COUNTRY_REGISTRY?.countries || [];
  const override = placeCountryOverrides.get(props?.id);
  if (override && typeof props?.country_code === "string" && props.country_code === override.tileCountry &&
      registry.some((entry) => entry.code === override.portalCountry)) {
    return { code: override.portalCountry };
  }
  const tileCode = projectCountryCode(props?.country_code);
  if (tileCode && registry.some((entry) => entry.code === tileCode)) return { code: tileCode };
  if (Number.isFinite(lat) && Number.isFinite(lng)) {
    const region = countryUnderPoint(lng, lat);
    if (region) return { code: region.code, name: region.name };
  }
  return { code: "zz" };
}
// one builder for the portal's two deep links. "revise" (the default) opens a
// place's card, and the name and osm identity ride along; "nominate" opens the
// nomination flow at a hand-placed map pin and carries only the flag and the
// point. a page config's own portal is used as it stands; otherwise the shared
// portal opens for the country the place belongs to. a nominate link needs a
// country under the point, so at sea (the "zz" fallback) it gets no link
function portalReviseHref(name, latFixed, lngFixed, props, mode = "revise") {
  if (typeof powPanelOn === "function" && powPanelOn() && !powSessionSaved()) return powSignInHref();
  const configPortal = CONTRIBUTE_ROUTES.portal;
  let base = configPortal ? configPortal.href : "";
  if (!base) {
    const country = countryForPlace(props, Number(latFixed), Number(lngFixed));
    if (mode === "nominate" && (!country || country.code === "zz")) return "";
    base = `${PORTAL_BASE}verification.html?country=${encodeURIComponent(String(country.code).toLowerCase())}`;
  }
  const params = new URLSearchParams(mode === "nominate" ? { nominate: "1" } : { revise: "1" });
  params.set("lat", latFixed);
  params.set("lng", lngFixed);
  if (mode !== "nominate") {
    if (name && name !== UNNAMED_PLACE) params.set("name", name);
    const osmId = props && props.osm_id !== undefined && props.osm_id !== null ? String(props.osm_id) : "";
    if (osmId) {
      params.set("osm_type", String(props.osm_type || "node"));
      params.set("osm_id", osmId);
    }
  }
  return `${base}${base.includes("?") ? "&" : "?"}${params.toString()}`;
}
// the pin's coordinates for the card and the link. maplibre reports unwrapped
// longitudes after a long pan (wellington can read 534.7762), and the portal
// accepts only -180 to 180, so the longitude is wrapped first; the link
// carries six decimals and the card label five
function pinLinkCoords(lngLat) {
  const lng = normaliseLng(Number(lngLat.lng));
  const lat = Number(lngLat.lat);
  return { latFixed: lat.toFixed(6), lngFixed: lng.toFixed(6), latLabel: lat.toFixed(5), lngLabel: lng.toFixed(5) };
}
// the correction route and its guidance: corrections come from invited
// contributors, so "Ask to join" (the portal without the record) and the short
// guide's examples of evidence sit beside it. presetHref is a route already
// built (an approximate place's, which carries its area)
function reviseLinkHtml(name, latFixed, lngFixed, props, presetHref = null) {
  const href = presetHref || portalReviseHref(name, latFixed, lngFixed, props);
  if (!href) return "";
  const at = href.indexOf("revise=1");
  const join = at > 0 ? href.slice(0, at - 1) : "";
  const guides = typeof SHARED_BASE === "string" ? SHARED_BASE.replace(/shared\/$/, "guides/") : "../guides/";
  // "Correct this record" with who it is for beside it, and its two ways
  // on in one line under it
  return `<span class="revise-group"><a class="popup-revise" href="${escText(href)}">Correct this record</a>` +
    `<span class="invited-tag">For invited contributors</span>` +
    `<span class="invited-tag revise-links">${join ? `<a class="revise-join" href="${escText(join)}">Ask to join</a>` : ""}` +
    `<a class="revise-guide" href="${escText(`${guides}ra.html#evidence-examples`)}">What evidence looks like</a></span></span>`;
}
// a place shown at an approximate location is published as an area: its
// centre to the precision its radius allows (0.1° for 10 km or more, 0.01°
// for 1 km or more, 0.001° below) and the radius. coords is [lng, lat]
function publishedArea(coords, radiusM) {
  const radius = Math.max(0, Math.round(Number(radiusM)));
  const decimals = radius >= 10000 ? 1 : radius >= 1000 ? 2 : 3;
  const round = (v) => Number(Number(v).toFixed(decimals));
  return { lat: round(coords[1]), lng: round(normaliseLng(coords[0])), radius, decimals };
}
// a place shown at an approximate location: a positive radius on its record
function isApproximatePlace(props) {
  const r = props ? props.radius_m : null;
  return r !== null && r !== undefined && r !== "" && Number.isFinite(Number(r)) && Number(r) > 0;
}
// the radius in words (300 m, 2 km)
function areaRadiusWords(radiusM) {
  const r = Math.round(Number(radiusM));
  return r >= 1000 ? `${Math.round(r / 100) / 10} km` : `${r} m`;
}
// the distance to an approximate place, never finer than its area: "within
// about 2 km" from inside the area, and from outside it the distance to the
// area's centre rounded to whole radii
function approxDistanceWords(metres, radiusM) {
  const r = Math.round(Number(radiusM));
  if (!Number.isFinite(metres) || metres < 0 || !(r > 0)) return "";
  if (metres <= r) return `within about ${areaRadiusWords(r)}`;
  return roundedDistanceWords(Math.max(r, Math.round(metres / r) * r));
}
// a dated feature as the map draws it: an approximate place stands at its
// published area's centre, so no layer, list or card measures from its point
function datedAreaFeature(feature) {
  const props = feature && feature.properties;
  const geom = feature && feature.geometry;
  if (!geom || geom.type !== "Point" || !isApproximatePlace(props)) return feature;
  const area = publishedArea(geom.coordinates, props.radius_m);
  return { ...feature, geometry: { type: "Point", coordinates: [area.lng, area.lat] } };
}
// the correction route of an approximate place: the portal of its country,
// the name and the published area only; no point and no source identity
function portalAreaReviseHref(name, coords, radiusM, props) {
  const area = publishedArea(coords, radiusM);
  const configPortal = CONTRIBUTE_ROUTES.portal;
  let base = configPortal ? configPortal.href : "";
  if (!base) {
    const country = countryForPlace({ country_code: props && props.country_code }, area.lat, area.lng);
    if (!country || country.code === "zz") return "";
    base = `${PORTAL_BASE}verification.html?country=${encodeURIComponent(String(country.code).toLowerCase())}`;
  }
  const params = new URLSearchParams({ revise: "1" });
  if (name && name !== UNNAMED_PLACE) params.set("name", name);
  params.set("area", `${area.lat.toFixed(area.decimals)},${area.lng.toFixed(area.decimals)},${area.radius}`);
  return `${base}${base.includes("?") ? "&" : "?"}${params.toString()}`;
}
function placeKey(props, coords) {
  return props && props.osm_id ? `${props.osm_type || "node"}/${props.osm_id}` : coords.join(",");
}
function focusPlace(props, coords) {
  if (!referencePoint() || !coords) return;
  const key = placeKey(props, coords);
  if (focusedKey === key) {
    focusedPlace = null;
    focusedKey = null;
  } else {
    focusedPlace = coords;
    focusedKey = key;
  }
  ensureNearestLine();
}

// ---- nearest place of worship -------------------------------------------
// walking directions to a place: its point as the destination and nothing
// else, so google starts from wherever the visitor's own device says. a pin
// is sent as the origin only from the pin's own card ("Directions from this
// pin"), which says that the pin's position goes with it; even then, never a
// pin within 2 km of a location fix this session, so the link never carries
// the visitor's own position
function directionsOrigin(pin, fixes) {
  if (!Array.isArray(pin) || (fixes || []).some((fix) => haversineMetres(fix, pin) < 2000)) return "";
  return `&origin=${pin[1].toFixed(6)},${pin[0].toFixed(6)}`;
}
function directionsUrl(latFixed, lngFixed, origin = "") {
  return `https://www.google.com/maps/dir/?api=1&destination=${latFixed},${lngFixed}&travelmode=walking${origin || ""}`;
}
// the pin card's directions: from the pin to the place whose card was open
// last, else the nearest named place loaded around the pin (within 20 km), or
// null. place is { name, coords }
function pinDirectionsTarget(pin, lastPlace, items) {
  if (!Array.isArray(pin)) return null;
  if (lastPlace && Array.isArray(lastPlace.coords) && lastPlace.name) return lastPlace;
  let best = null;
  (items || []).forEach((item) => {
    if (!item || !Array.isArray(item.coords)) return;
    const name = placeDisplayName(item.props || {});
    if (!name || isApproximatePlace(item.props || {})) return;
    const metres = haversineMetres(pin, item.coords);
    if (metres <= 20000 && (!best || metres < best.metres)) best = { name, coords: item.coords, metres };
  });
  return best ? { name: best.name, coords: best.coords } : null;
}
// the place whose card was opened last, for the pin card's directions
let lastCardPlace = null;


// distance rows for popups: from the blue dot and the planning pin;
// both rows show when both exist, which is the planning case that
// motivates the pin. each figure names itself as the crow flies, and
// the footnote points at Directions for a real route.
function distanceRowsHtml(coords) {
  if (!coords) return "";
  const rows = [];
  if (userLocation) {
    rows.push(["From you", escText(distanceSummary(haversineMetres(userLocation, coords)))]);
  }
  if (pinLocation) {
    rows.push([pinLabel ? `From ${escText(pinLabel)}` : "From pin", escText(distanceSummary(haversineMetres(pinLocation, coords)))]);
  }
  if (!rows.length) return "";
  const items = rows
    .map(([k, v]) => `<div class="place-attr"><span class="place-attr-key">${k}</span><span class="place-attr-val">${v}</span></div>`)
    .join("");
  return `<div class="place-attrs">${items}</div>` +
    `<div class="place-note">Directions gives a real route.</div>`;
}

// a rounded straight-line distance; the card, like the list, gives no
// walking time (hills and harbours ignore the haversine)
function distanceSummary(metres) {
  return `${roundedDistanceWords(metres)}, in a straight line`;
}

// ---- planning pin --------------------------------------------------------
// right-click (mouse) or press-and-hold (touch) drops a draggable amber
// pin; while present it replaces the blue dot as the measuring point, so
// the banner and directions answer "from the pin". the × on the banner
// removes it, or a tap on the pin opens its card (coordinates, a link to
// nominate a missing place there, and a remove button).
let pinMarker = null;
let pinDragging = false;
let pinCard = null;
// the card's content node, kept so a refresh can update it in place
let pinCardContent = null;
// the card's offset from the pin for each side maplibre may place it on:
// above clears the 41 px marker, beside clears its half width
const PIN_CARD_OFFSETS = {
  top: [0, 0],
  "top-left": [0, 0],
  "top-right": [0, 0],
  bottom: [0, -42],
  "bottom-left": [0, -42],
  "bottom-right": [0, -42],
  left: [14, -21],
  right: [-14, -21],
  center: [0, -21]
};
// a finger lifting after a press-and-hold can click the pin that has just
// appeared under it, which would open the card the drop meant to keep closed.
// the guard holds from the drop until the finger lifts, however long the
// hold, and for a short window after the release
const PIN_HOLD_CLICK_GUARD_MS = 700;
let pinHoldDown = false;
let pinHoldReleaseAt = -Infinity;

// the card's content, built from dom nodes and text only. the coordinates
// are the wrapped five-decimal label; the link appears only where a portal
// resolves, so at sea the card offers the coordinates and removal alone
function pinCardElement(lngLat, doc = document) {
  const { latFixed, lngFixed, latLabel, lngLabel } = pinLinkCoords(lngLat);
  const card = doc.createElement("div");
  card.className = "pin-card";
  // the heading names where the pin is; the coordinates follow on a line
  // of their own
  const named = typeof map !== "undefined" && map && map.getStyle ? basemapPartsAt(lngLat) : { street: "", place: "" };
  const heading = doc.createElement("h3");
  heading.className = "pin-card-heading";
  heading.textContent = pinHeadingWords(named.street, named.place);
  card.append(heading);
  const coords = doc.createElement("div");
  coords.className = "pin-card-coords";
  coords.textContent = `${latLabel}, ${lngLabel}`;
  card.append(coords);
  const actions = doc.createElement("div");
  actions.className = "popup-actions";
  const href = portalReviseHref("", latFixed, lngFixed, null, "nominate");
  if (href) {
    // the hand-off says first that reporting needs a contributor account
    const note = doc.createElement("p");
    note.className = "pin-card-note";
    // the link carries the pin's position to the portal, and the note says so
    note.textContent = "For invited contributors: the portal asks you to sign in, or to ask to join. Signing in opens the contributor portal with this pin's position.";
    card.append(note);
    const link = doc.createElement("a");
    link.className = "pin-card-link";
    link.setAttribute("href", href);
    // the next step is the portal's sign-in, and the action says so
    link.textContent = "Sign in to report a place here";
    actions.append(link);
  }
  // directions from the pin, named with what goes to google: the pin's
  // position and the place
  const pin = [lngLat.lng, lngLat.lat];
  const fixes = allSessionFixes();
  const target = typeof map !== "undefined" && map && map.getSource ? pinDirectionsTarget(pin, lastCardPlace, loadedPlaceItems()) : null;
  const origin = directionsOrigin(pin, fixes);
  let goGroup = null;
  // a phone's card for a missing place being reported keeps to that step
  const reporting = typeof reportFollowUp !== "undefined" && reportFollowUp && IS_MOBILE;
  if (target && origin && !reporting) {
    // the directions and what they send, together: the note sits directly
    // under the link it describes
    goGroup = doc.createElement("div");
    goGroup.className = "popup-actions pin-card-go";
    const go = doc.createElement("a");
    go.className = "pin-card-directions";
    go.setAttribute("href", directionsUrl(target.coords[1].toFixed(6), target.coords[0].toFixed(6), origin));
    go.setAttribute("target", "_blank");
    go.setAttribute("rel", "noopener");
    go.textContent = `Directions from this pin to ${target.name}`;
    goGroup.append(go);
    const sends = doc.createElement("p");
    sends.className = "pin-card-note pin-card-sends";
    sends.textContent = `Choosing Directions sends this pin's position (${latLabel}, ${lngLabel}) and ${target.name} to Google Maps.`;
    goGroup.append(sends);
  }
  const remove = doc.createElement("button");
  remove.setAttribute("type", "button");
  remove.textContent = "Remove pin";
  // the button and the pin leave together, so focus moves to the map
  remove.addEventListener("click", () => {
    clearPin();
    if (typeof map !== "undefined" && map && map.getCanvas) map.getCanvas().focus();
  });
  if (actions.childNodes.length) card.append(actions);
  if (goGroup) card.append(goGroup);
  const foot = doc.createElement("div");
  foot.className = "popup-actions";
  foot.append(remove);
  card.append(foot);
  return card;
}

// one card at a time, at the pin. opening it closes any place popup, and a
// place popup opening closes it (trackPlacePopup), so the two never stack
function openPinCard() {
  if (!pinMarker) return;
  // a pin's card names the country under it exactly
  void loadExactRegions();
  closePinCard();
  if (activePlacePopup) activePlacePopup.remove();
  // no fixed anchor: maplibre turns the card below or beside the pin when
  // above it would leave the viewport; the offsets clear the marker's head
  const popup = new maplibregl.Popup({ closeButton: false, closeOnClick: true, offset: PIN_CARD_OFFSETS, maxWidth: "280px", className: "pin-card-popup" })
    .setLngLat(pinMarker.getLngLat())
    .setDOMContent((pinCardContent = pinCardElement(pinMarker.getLngLat())))
    .addTo(map);
  pinCard = popup;
  setPinExpanded(true);
  // the card's text is not covered by the pin's passing note, and the card
  // keeps between the top controls and the bar (a phone on its side), its
  // last action within reach as it scrolls inside
  hideClickHint();
  requestAnimationFrame(() => {
    if (pinCard === popup) clampPopupToViewport(popup);
  });
  popup.on("close", () => {
    if (pinCard === popup) {
      pinCard = null;
      setPinExpanded(false);
    }
  });
}
// the pin button tells assistive technology whether its card is open
function setPinExpanded(open) {
  const element = pinMarker && pinMarker.getElement ? pinMarker.getElement() : null;
  if (element && element.setAttribute) element.setAttribute("aria-expanded", open ? "true" : "false");
}
// country outlines that land while the card is open can give it the link it
// lacked (the global map reads them after load), so the open card is rebuilt
function refreshPinCard() {
  if (!pinCard || !pinMarker || !pinCardContent) return;
  // updated in place: setDOMContent would move focus into the card. a
  // keyboard user inside the card keeps the control they were on
  const focused = pinCardContent.contains(document.activeElement) ? document.activeElement.textContent : "";
  const fresh = pinCardElement(pinMarker.getLngLat());
  pinCardContent.replaceChildren(...Array.from(fresh.childNodes));
  // the card may now be wider; placing it again lets maplibre choose an
  // anchor that keeps it inside the map
  pinCard.setLngLat(pinMarker.getLngLat());
  if (focused && pinCardContent.querySelectorAll) {
    const again = Array.from(pinCardContent.querySelectorAll("a, button")).find((node) => node.textContent === focused);
    if (again) again.focus();
  }
}
function closePinCard() {
  if (!pinCard) return;
  const popup = pinCard;
  pinCard = null;
  popup.remove();
  setPinExpanded(false);
}
// Escape closes the card; focus inside it returns to the pin, so a keyboard
// user is not left on a removed element
document.addEventListener("keydown", (event) => {
  if (event.key !== "Escape" || !pinCard) return;
  const cardElement = pinCard.getElement ? pinCard.getElement() : null;
  const focusInCard = Boolean(cardElement && cardElement.contains(document.activeElement));
  closePinCard();
  if (focusInCard && pinMarker) pinMarker.getElement().focus();
});

// the click on the pin: toggles its card, except while a drag settles or
// while the press-and-hold that dropped the pin under the finger is still
// down or has just lifted. the clock is a parameter so a test can inject it
function onPinClick(event, now = Date.now()) {
  event.stopPropagation();
  if (pinDragging) return;
  if (pinHoldDown || now - pinHoldReleaseAt < PIN_HOLD_CLICK_GUARD_MS) return;
  if (pinCard) closePinCard();
  else openPinCard();
}

// where the pin started for its keyboard moves: where it was dropped, or
// where a drag left it, as [lng, lat]
let pinKeyOrigin = null;
// the eight compass points, for a bearing in degrees clockwise from north
const COMPASS_POINTS = ["north", "north-east", "east", "south-east", "south", "south-west", "west", "north-west"];
function compassPoint(bearing) {
  const b = ((Number(bearing) % 360) + 360) % 360;
  return COMPASS_POINTS[Math.round(b / 45) % 8];
}
// the initial bearing from a to b ([lng, lat]), degrees clockwise from north
function bearingDegrees(a, b) {
  const rad = Math.PI / 180;
  const p1 = a[1] * rad;
  const p2 = b[1] * rad;
  const dl = (b[0] - a[0]) * rad;
  const y = Math.sin(dl) * Math.cos(p2);
  const x = Math.cos(p1) * Math.sin(p2) - Math.sin(p1) * Math.cos(p2) * Math.cos(dl);
  return ((Math.atan2(y, x) / rad) + 360) % 360;
}
// a distance said plainly: metres to the nearest 5 under a kilometre (to the
// nearest metre under 20), kilometres to one decimal place above
function distanceWords(metres) {
  const m = Math.max(0, Number(metres) || 0);
  if (m < 20) return `${Math.round(m)} m`;
  if (m < 1000) return `${Math.round(m / 5) * 5} m`;
  return `${(m / 1000).toFixed(m < 10000 ? 1 : 0)} km`;
}
// what a screen reader hears after the pin moves by keys: how far and which
// way from where it started, and the street or suburb under it when the
// background map names one ("Pin moved 40 m north-east, on Cuba Street.")
function pinMoveWords(from, to, nameWords = "") {
  if (!Array.isArray(from) || !Array.isArray(to)) return "";
  const metres = haversineMetres(from, to);
  const where = nameWords ? `, ${nameWords}` : "";
  if (metres < 1) return `Pin back where it started${where}.`;
  return `Pin moved ${distanceWords(metres)} ${compassPoint(bearingDegrees(from, to))}${where}.`;
}
// the street or suburb the background map names at a point: "on Cuba
// Street", "in Kilbirnie", or "" where it names none
// the name of the nearest line in lines ([{ name, coords: [[lng, lat], …] }]
// or a GeoJSON feature with a LineString or MultiLineString) within metres of
// at ([lng, lat]), or ""; distances on a local flat projection, fine at street
// scale
function nearestLineName(lines, at, metres) {
  const k = Math.cos((at[1] * Math.PI) / 180) * 111320;
  const xy = (p) => [(p[0] - at[0]) * k, (p[1] - at[1]) * 110540];
  const segment = (a, b) => {
    const [ax, ay] = xy(a);
    const [bx, by] = xy(b);
    const dx = bx - ax;
    const dy = by - ay;
    const t = dx || dy ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / (dx * dx + dy * dy))) : 0;
    return Math.hypot(ax + t * dx, ay + t * dy);
  };
  let best = "";
  let bestDistance = metres;
  (lines || []).forEach((line) => {
    const props = (line && line.properties) || {};
    const name = (line && line.name) || props["name:en"] || props.name || "";
    const geometry = line && line.geometry;
    const paths = line && line.coords ? [line.coords]
      : geometry && geometry.type === "LineString" ? [geometry.coordinates]
        : geometry && geometry.type === "MultiLineString" ? geometry.coordinates : [];
    if (!name) return;
    paths.forEach((path) => {
      for (let i = 1; i < path.length; i++) {
        const d = segment(path[i - 1], path[i]);
        if (d < bestDistance) {
          bestDistance = d;
          best = name;
        }
      }
    });
  });
  return best;
}
// the street a point lies on, or failing that the suburb or town it lies in,
// read from the background map's loaded tiles (not only the labels drawn
// near it): "on Cuba Street", "in Te Aro", or ""
function basemapNameAt(lngLat) {
  const parts = basemapPartsAt(lngLat);
  return parts.street ? `on ${parts.street}` : parts.place ? `in ${parts.place}` : "";
}
// the pin card's heading: the street and the suburb or town the background
// map names there, "Pin on Cuba Street, Te Aro", or "Dropped pin"
function pinHeadingWords(street, place) {
  const s = String(street || "").trim();
  const p = String(place || "").trim();
  if (s && p && s.toLowerCase() !== p.toLowerCase()) return `Pin on ${s}, ${p}`;
  if (s) return `Pin on ${s}`;
  if (p) return `Pin in ${p}`;
  return "Dropped pin";
}
// the street and the suburb or town at a point, each "" where none is named
function basemapPartsAt(lngLat) {
  try {
    const at = Array.isArray(lngLat) ? lngLat : [lngLat.lng, lngLat.lat];
    const style = map.getStyle();
    const read = (kind) => {
      const sources = [...new Set(((style && style.layers) || []).filter((layer) => layer["source-layer"] === kind && layer.source).map((layer) => layer.source))];
      const out = [];
      sources.forEach((source) => {
        if (map.getSource(source)) out.push(...map.querySourceFeatures(source, { sourceLayer: kind }));
      });
      return out;
    };
    const street = nearestLineName(read("transportation_name"), at, 60);
    const places = read("place").filter((f) => f.geometry && f.geometry.type === "Point" && ["suburb", "quarter", "neighbourhood", "village", "town", "city", "hamlet"].includes((f.properties || {}).class));
    let place = "";
    let nearest = 3000;
    places.forEach((f) => {
      const d = haversineMetres(at, f.geometry.coordinates);
      const name = (f.properties["name:en"] || f.properties.name || "");
      if (name && d < nearest) {
        nearest = d;
        place = name;
      }
    });
    return { street, place };
  } catch (err) {
    return { street: "", place: "" };
  }
}
// where the pin is, in words a screen reader can say: five decimal places
// (about a metre), latitude first, as the pin's card shows it
function pinPlaceWords(lead, lngLat) {
  if (!lngLat || !Number.isFinite(lngLat.lng) || !Number.isFinite(lngLat.lat)) return "";
  return `${lead} ${lngLat.lat.toFixed(5)}, ${lngLat.lng.toFixed(5)}.`;
}
// an arrow key moves the focused pin a short step on screen (Shift: a long
// one) and says where it now is, once the keys rest
const PIN_KEY_STEP_PX = 10;
const PIN_KEY_STEP_LONG_PX = 50;
const PIN_ARROWS = { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] };
let pinMoveSayTimer = null;
function movePinByKey(event) {
  const dir = PIN_ARROWS[event.key];
  if (!dir || !pinMarker) return false;
  event.preventDefault();
  event.stopPropagation();
  const step = event.shiftKey ? PIN_KEY_STEP_LONG_PX : PIN_KEY_STEP_PX;
  const at = map.project(pinMarker.getLngLat());
  const next = map.unproject([at.x + dir[0] * step, at.y + dir[1] * step]);
  closePinCard();
  pinMarker.setLngLat(next);
  pinLocation = [next.lng, next.lat];
  pinLabel = null;
  referenceChanged();
  if (pinMoveSayTimer) clearTimeout(pinMoveSayTimer);
  pinMoveSayTimer = setTimeout(() => {
    if (!pinMarker) return;
    const now = pinMarker.getLngLat();
    announce(pinMoveWords(pinKeyOrigin || [now.lng, now.lat], [now.lng, now.lat], basemapNameAt(now)));
  }, 400);
  return true;
}
// Enter or Space on the focused pin toggles its card, as a click does; a
// keyboard press has no press-and-hold or drag to guard against
function onPinKeydown(event) {
  if (movePinByKey(event)) return;
  if (event.key !== "Enter" && event.key !== " ") return;
  event.preventDefault();
  event.stopPropagation();
  if (event.repeat) return;
  if (pinCard) {
    closePinCard();
  } else {
    // the key that opened the card is still down; until it lifts, its
    // repeats and its release must not act on the card's first control
    pinKeyHeld = event.key;
    openPinCard();
  }
}
let pinKeyHeld = "";
document.addEventListener("keydown", (event) => {
  if (pinKeyHeld && event.key === pinKeyHeld) {
    event.preventDefault();
    event.stopPropagation();
  }
}, true);
document.addEventListener("keyup", (event) => {
  if (pinKeyHeld && event.key === pinKeyHeld) {
    pinKeyHeld = "";
    event.preventDefault();
    event.stopPropagation();
  }
}, true);
// a release outside the tab never arrives; leaving the window ends the hold
window.addEventListener("blur", () => { pinKeyHeld = ""; });

function setPin(lngLat, opts = {}) {
  const coords = [lngLat.lng, lngLat.lat];
  if (!pinMarker) {
    pinMarker = new maplibregl.Marker({ color: "#f59e0b", draggable: true })
      .setLngLat(coords)
      .addTo(map);
    pinMarker.on("dragstart", () => {
      pinDragging = true;
      closePinCard();
    });
    pinMarker.on("dragend", () => {
      const moved = pinMarker.getLngLat();
      pinLocation = [moved.lng, moved.lat];
      pinKeyOrigin = pinLocation.slice();
      pinLabel = null;
      referenceChanged();
      // let the post-drag click slip past before re-arming tap-for-options
      setTimeout(() => { pinDragging = false; }, 80);
    });
    // tap the pin itself for its card: click on, click off
    const pinElement = pinMarker.getElement();
    pinElement.addEventListener("click", (event) => onPinClick(event));
    // keyboard: the pin is a button, and Enter or Space toggles its card
    pinElement.setAttribute("tabindex", "0");
    pinElement.setAttribute("role", "button");
    pinElement.setAttribute("aria-label", "Planning pin: show options. Arrow keys move it");
    pinElement.setAttribute("aria-expanded", "false");
    pinElement.addEventListener("keydown", (event) => onPinKeydown(event));
    if (!opts.quiet) showClickHint("Measuring from pin — tap it for options", { durationMs: 2400 });
  } else {
    // an open card holds the old point; close it, as a drag does
    closePinCard();
    pinMarker.setLngLat(coords);
  }
  pinLocation = coords;
  pinKeyOrigin = coords.slice();
  pinLabel = opts.label ? String(opts.label).split(",")[0].trim() || null : null;
  referenceChanged();
}

function clearPin() {
  closePinCard();
  if (pinMarker) {
    pinMarker.remove();
    pinMarker = null;
  }
  pinLocation = null;
  pinLabel = null;
  pinKeyOrigin = null;
  referenceChanged();
  if (typeof endReportFollowUp === "function") endReportFollowUp();
}

map.on("contextmenu", (e) => {
  if (e.originalEvent && e.originalEvent.preventDefault) e.originalEvent.preventDefault();
  if (typeof powPanelOn === "function" && powPanelOn() && !powSessionSaved()) return;
  pinLocation ? clearPin() : setPin(e.lngLat);
});

// long-press for touch, cancelled by panning or a second finger
let pressTimer = null;
let pressPoint = null;
function cancelLongPress() {
  if (pressTimer) clearTimeout(pressTimer);
  pressTimer = null;
  pressPoint = null;
}
// the finger lifting from a completed long-press starts the click guard's
// window; a touch that dropped nothing starts none
function releasePinHold() {
  if (!pinHoldDown) return;
  pinHoldDown = false;
  pinHoldReleaseAt = Date.now();
}
map.on("touchstart", (e) => {
  // a hold whose release never arrived does not block later taps
  pinHoldDown = false;
  if (typeof powPanelOn === "function" && powPanelOn() && !powSessionSaved()) return;
  if (!e.lngLat || (e.points && e.points.length > 1)) {
    cancelLongPress();
    return;
  }
  pressPoint = e.point;
  const lngLat = e.lngLat;
  if (pressTimer) clearTimeout(pressTimer);
  pressTimer = setTimeout(() => {
    pressTimer = null;
    pinHoldDown = true;
    setPin(lngLat);
  }, 600);
});
map.on("touchmove", (e) => {
  if (pressPoint && e.point &&
      Math.hypot(e.point.x - pressPoint.x, e.point.y - pressPoint.y) > 12) {
    cancelLongPress();
  }
});
map.on("touchend", () => {
  releasePinHold();
  cancelLongPress();
});
map.on("touchcancel", () => {
  releasePinHold();
  cancelLongPress();
});
map.on("move", cancelLongPress);

let pinnedLabel = null;
let pinnedTimer = null;
function showPinnedLabel(name, coords) {
  if (!pinnedLabel) {
    pinnedLabel = new maplibregl.Popup({
      closeButton: false,
      closeOnClick: false,
      maxWidth: "260px",
      className: "pinned-label"
    });
  }
  // the label popup instance is reused across shows: reset any dragged
  // offset and any drag-pinned anchor so every show opens at its anchor.
  // the drag call below is guard-safe — setHTML retains the content
  // element, so the module wires it once and only resets gesture state
  // on repeat calls
  pinnedLabel.setOffset([0, 0]);
  pinnedLabel.options.anchor = undefined;
  pinnedLabel
    .setLngLat(coords)
    .setHTML(placeLabelHtml(name))
    .addTo(map);
  if (pinnedTimer) clearTimeout(pinnedTimer);
  pinnedTimer = setTimeout(() => pinnedLabel.remove(), 2200);
}

function initBasemapSelect(followZoom = false) {
  basemapSelect.innerHTML = "";
  const first = ["backdrop", "satellite", "toner"];
  const rank = (style) => first.includes(style.id) ? first.indexOf(style.id) : first.length;
  [...basemapOptions].sort((a, b) => rank(a) - rank(b)).forEach((style) => {
    const option = document.createElement("option");
    option.value = style.id;
    option.textContent = style.label;
    basemapSelect.appendChild(option);
  });
  basemapSelect.value = activeBasemapId;
  const applyStyle = (id) => {
    const selected = basemapOptions.find((style) => style.id === id);
    if (selected && (!followZoom || activeBasemapId !== id)) {
      activeBasemapId = selected.id;
      map.setStyle(selected.style || selected.url, basemapStyleOptions());
      // a style chosen by hand gets its own chance, and its own fallback
      maptilerFallbackDone = false;
      if (typeof showBasemapFallback === "function") showBasemapFallback(false);
      watchBasemapStyle();
    }
  };
  const automatic = followZoom ? document.createElement("option") : null;
  const follow = () => {
    if (!automatic || basemapSelect.value !== "auto" || maptilerFallbackDone) return;
    const id = contributorStyle(map.getZoom(), activeBasemapId);
    automatic.textContent = id === "backdrop" ? "Auto · Backdrop" : "Auto · Satellite";
    automatic.dataset.style = id;
    applyStyle(id);
    basemapSelect.dispatchEvent(new Event("pow-style"));
  };
  if (automatic) {
    automatic.value = "auto";
    automatic.textContent = "Automatic";
    basemapSelect.appendChild(automatic);
    if (!fixedBasemap && !maptilerFallbackDone) basemapSelect.value = "auto";
    map.on("zoomend", follow);
    follow();
  }
  basemapSelect.addEventListener("change", (event) => {
    const id = event.target.value;
    if (automatic && !event.powAuto) {
      // A manual setting also works before the account panel has loaded.
      try {
        if (id === "auto") localStorage.removeItem(POW_BACKDROP_CHOICE_KEY);
        else localStorage.setItem(POW_BACKDROP_CHOICE_KEY, id);
      } catch {}
      automatic.textContent = "Automatic";
      if (id === "auto") {
        maptilerFallbackDone = false;
        follow();
        return;
      }
    }
    applyStyle(id);
    if (automatic) basemapSelect.dispatchEvent(new Event("pow-style"));
  });
  basemapSelect.disabled = basemapOptions.length <= 1;
}

// street view comes from google's maps embed iframe, so google's script never
// runs on this origin and the content security policy names no google script
// host (the maps javascript loader echoes its callback parameter, which would
// let any injected script tag through). embed loads are not billed. one
// search: the nearest outdoor panorama within 100 m, facing north
function streetViewEmbedUrl(lat, lng) {
  const params = new URLSearchParams({
    key: GOOGLE_MAPS_KEY,
    location: `${lat},${lng}`,
    radius: "100",
    source: "outdoor",
    heading: "0",
    pitch: "0"
  });
  return `https://www.google.com/maps/embed/v1/streetview?${params.toString()}`;
}

const SOURCES = {
  overview: "pow-overview",
  places: "pow-places",
  possible: "pow-possible",
  polygons: "pow-polygons",
  buildings: "pow-buildings"
};
const LAYERS = {
  overview: "pow-overview-points",
  places: "pow-places-points",
  // each tradition's mark on its dot, from street zoom
  marks: "pow-places-marks",
  // each tradition's shape in place of its dot, at city zoom
  shapes: "pow-places-shapes",
  // possible or former places: the white inner ring and the slate ring that
  // carries the hit area and the handlers
  possibleHalo: "pow-possible-halo",
  possible: "pow-possible-rings",
  polygonsFill: "pow-polygons-fill",
  polygonsLine: "pow-polygons-line",
  buildingsFill: "pow-buildings-fill",
  buildingsLine: "pow-buildings-line"
};
const OVERLAY_SOURCES = new Set(Object.values(SOURCES));

function coordsFromFeature(feature, fallbackLngLat) {
  const props = feature?.properties || {};
  const hasProps = props.lat !== undefined && props.lng !== undefined;
  const propCoords = hasProps ? [Number(props.lng), Number(props.lat)] : null;
  const geomCoords = feature?.geometry?.coordinates;
  const isValid = (coords) => {
    if (!Array.isArray(coords) || coords.length < 2) return false;
    const x = Number(coords[0]);
    const y = Number(coords[1]);
    if (!Number.isFinite(x) || !Number.isFinite(y)) return false;
    return Math.abs(x) <= 180 && Math.abs(y) <= 90;
  };
  if (isValid(geomCoords)) return [Number(geomCoords[0]), Number(geomCoords[1])];
  if (isValid(propCoords)) return propCoords;
  if (fallbackLngLat) return [fallbackLngLat.lng, fallbackLngLat.lat];
  return null;
}

// signed-in panels (one interface, roles as panels): a session saved on this
// origin, by the contributor portal or the map's own sign-in page, loads the
// panel module once the map is idle. signed out, nothing more loads and no
// request is made; the card and its links stay as they are
// (the development switch, POW_PANEL_BACKEND and the preview host, sit
// above the basemaps, which read the saved session before the first style)
// the session the map's panel keeps: on a branch preview host, its own key,
// which the contributor portals (powConvexAuth:v1) never read, so a preview
// token never reaches a portal page and the portals open signed out there
function powSessionKey() {
  const host = typeof location === "undefined" ? "" : location.hostname;
  return POW_PANEL_PREVIEW.host.test(host) ? "powConvexAuth:preview:v1" : "powConvexAuth:v1";
}
function powPanelBackend() {
  const host = typeof location === "undefined" ? "" : location.hostname;
  return POW_PANEL_PREVIEW.host.test(host) ? POW_PANEL_PREVIEW.backend : POW_PANEL_BACKEND;
}
function powPanelOn() {
  const url = powPanelBackend();
  return /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(url) || POW_PANEL_BACKENDS.includes(url) || url === POW_PANEL_PREVIEW.backend;
}
function powSessionSaved() {
  if (!powPanelOn()) return false;
  try { return Boolean(localStorage.getItem(powSessionKey())); } catch { return false; }
}
let powPanelLoad = null;
let powLastPlace = null;
function powPanel() {
  if (!powPanelLoad && powSessionSaved()) {
    powPanelLoad = import(new URL("../global/panel/panel.js?v=20261213o", new URL(SHARED_BASE, location.href)).href)
      .then((m) => m.start({ backend: powPanelBackend(), sessionKey: powSessionKey(), map, maplibregl, trackPlacePopup, openPlace: handlePlaceFeatureClick, placesLayer: LAYERS.places, renderContributeRoutes }))
      // a card already open when the panel arrives (one restored with the
      // page, say) gets its panel too
      .then((panel) => { if (panel && activePlacePopup && activePlaceReviseArgs) panel.onCard(activePlacePopup, activePlaceReviseArgs); return panel; })
      .catch((err) => { console.warn("signed-in panel did not load", err); return null; });
  }
  return powPanelLoad;
}
function powSignInHref() {
  return `${new URL("../global/sign-in.html", new URL(SHARED_BASE, location.href)).href}?return=${encodeURIComponent(location.href)}`;
}
// the open place rides through sign-in, so the person returns to it
document.addEventListener("click", (event) => {
  if (!(event.target instanceof Element) || !event.target.closest("#contribute-sign-in")) return;
  const args = activePlaceReviseArgs || powLastPlace;
  const props = args && args[3];
  try {
    if (props && props.id) sessionStorage.setItem("pow:return-place", JSON.stringify({ id: props.id, lat: Number(args[1]), lng: Number(args[2]), zoom: map.getZoom() }));
  } catch {}
});

// only one place popup at a time: repeated opens were stacking
// translucent copies on the same spot, each needing its own close
let activePlacePopup = null;
let activePlaceReviseArgs = null;
let activePossiblePopup = null;
// a hover label never shows over the open popup of the place it names
function popupOpenAt(coords) {
  if (!activePlacePopup || !activePlacePopup.isOpen() || !coords) return false;
  const at = activePlacePopup.getLngLat();
  return Math.abs(at.lng - coords[0]) < 1e-9 && Math.abs(at.lat - coords[1]) < 1e-9;
}
// a card is a non-modal dialog named by its title, so a screen reader
// a resize observer whose callback measures in the next animation frame, at
// most once a frame: a change it makes to the layout then reaches the next
// round of observations, not this one, so the browser never reports a loop
// with notifications left undelivered
function framedResizeObserver(callback) {
  let frame = 0;
  return new ResizeObserver(() => {
    if (frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      callback();
    });
  });
}
// announces what opened
let cardTitleCount = 0;
function labelCard(popup) {
  const el = popup && typeof popup.getElement === "function" ? popup.getElement() : null;
  if (!el || typeof el.querySelector !== "function") return;
  const title = el.querySelector(".popup-title");
  if (typeof document !== "undefined" && document.body) document.body.classList.add("card-open");
  el.setAttribute("role", "dialog");
  el.setAttribute("aria-modal", "false");
  if (title) {
    if (!title.id) title.id = `card-title-${++cardTitleCount}`;
    el.setAttribute("aria-labelledby", title.id);
  } else {
    el.setAttribute("aria-label", "Place card");
  }
}
function trackPlacePopup(popup, { possibleProps, reviseArgs = null } = {}) {
  if (activePlacePopup && activePlacePopup !== popup) activePlacePopup.remove();
  closePinCard();
  activePlacePopup = popup;
  activePlaceReviseArgs = reviseArgs;
  // a desktop's open summary sits where a card opens: it closes, so the card
  // is never drawn under it (the pill reopens it)
  if (typeof IS_MOBILE !== "undefined" && !IS_MOBILE && typeof countsUserEnabled !== "undefined" && countsUserEnabled && typeof closeSummary === "function") closeSummary();
  // a phone's pair sheet gives way to the card
  if (typeof IS_MOBILE !== "undefined" && IS_MOBILE && typeof pairOpen !== "undefined" && pairOpen && typeof closePairSheet === "function") closePairSheet(false);
  activePossiblePopup = possibleProps ? { popup, props: possibleProps } : null;
  labelCard(popup);
  makePopupDraggable(popup);
  // the signed-in panel, when loaded, fills its slot in the card (a test
  // that lifts this function out of the module has neither binding)
  if (typeof powPanelLoad !== "undefined") {
    if (reviseArgs) powLastPlace = reviseArgs;
    if (powPanelLoad) powPanelLoad.then((panel) => panel && panel.onCard(popup, reviseArgs));
  }
  // a card opens whole on screen: the camera move that follows its opening
  // (a search, a list row brought into view) and a window resize keep it
  // there; a move by hand afterwards carries it with the map as before
  const reclamp = (event) => {
    if (event && event.originalEvent) return;
    if (!popup.isOpen()) return;
    clampPopupToViewport(popup);
    // a card moved by hand holds the place the clamp gave it
    if (cardContent && typeof cardContent._powRepin === "function") cardContent._powRepin();
  };
  const onResize = () => reclamp();
  const watchesResize = typeof window !== "undefined" && typeof window.addEventListener === "function";
  if (typeof map.once === "function") map.once("moveend", reclamp);
  if (watchesResize) window.addEventListener("resize", onResize);
  // a card that grows (its "More" opened, Street View loaded, larger text
  // spacing) is kept above the bar again and scrolls inside
  const cardEl = typeof popup.getElement === "function" ? popup.getElement() : null;
  const cardContent = cardEl && typeof cardEl.querySelector === "function" ? cardEl.querySelector(".maplibregl-popup-content") : null;
  const sizeWatch = cardContent && typeof ResizeObserver === "function" ? framedResizeObserver(() => onResize()) : null;
  if (sizeWatch) sizeWatch.observe(cardContent);
  if (cardEl && typeof cardEl.addEventListener === "function") {
    cardEl.addEventListener("toggle", () => requestAnimationFrame(() => onResize()), true);
  }
  popup.on("close", () => {
    if (sizeWatch) sizeWatch.disconnect();
    if (watchesResize) window.removeEventListener("resize", onResize);
    if (activePlacePopup === popup) {
      activePlacePopup = null;
      activePlaceReviseArgs = null;
      if (typeof document !== "undefined" && document.body) document.body.classList.remove("card-open");
    }
    if (activePossiblePopup?.popup === popup) activePossiblePopup = null;
  });
}

// ── popup offset helpers ────────────────────────────────────────────
// the popup's current anchor: the configured one, or the auto-chosen
// one read from the wrapper element's anchor class
function popupAnchorOf(popup) {
  if (popup.options.anchor) return popup.options.anchor;
  const el = popup.getElement ? popup.getElement() : null;
  const m = el ? /maplibregl-popup-anchor-([a-z-]+)/.exec(el.className) : null;
  return m ? m[1] : "center";
}
// pin the auto-chosen anchor before applying an offset that must hold:
// a map pan re-chooses the auto anchor, and an anchor flip mirrors any
// held offset (an offset change alone never re-anchors in 3.6.1)
function pinPopupAnchor(popup) {
  if (popup.options.anchor) return;
  const el = popup.getElement ? popup.getElement() : null;
  const m = el ? /maplibregl-popup-anchor-([a-z-]+)/.exec(el.className) : null;
  if (m) popup.options.anchor = m[1];
}
// maplibre popup offsets take three forms — a number (radial, resolved
// per anchor), a PointLike, or a per-anchor object. resolve the
// effective x/y for the popup's current anchor so drags and clamps
// compose with a pre-set offset instead of discarding it
function resolvePopupOffset(popup) {
  const anchor = popupAnchorOf(popup);
  let o = popup.options.offset;
  if (o && typeof o === "object" && !Array.isArray(o) && o.x === undefined) {
    o = o[anchor] !== undefined ? o[anchor] : 0; // per-anchor object
  }
  if (typeof o === "number") {
    // maplibre's radial convention: the offset points away from the
    // anchored edge, with corners at sqrt(1/2) of the distance
    const c = Math.round(Math.sqrt(0.5 * o * o));
    const byAnchor = {
      center: [0, 0],
      top: [0, o], "top-left": [c, c], "top-right": [-c, c],
      bottom: [0, -o], "bottom-left": [c, -c], "bottom-right": [-c, -c],
      left: [o, 0], right: [-o, 0]
    };
    o = byAnchor[anchor] || [0, 0];
  }
  if (Array.isArray(o)) return { x: o[0] || 0, y: o[1] || 0 };
  if (o && typeof o === "object") return { x: o.x || 0, y: o.y || 0 };
  return { x: 0, y: 0 };
}

// popups drag like the pills (same start threshold, all pointer types,
// and trailing-click suppression), but by adjusting the maplibre offset,
// so the popup stays anchored to its feature: it pans and zooms with the
// map, displaced by the drag, and may leave the viewport — no clamping.
// touch works because the popup content carries touch-action: none, so
// the browser hands the gesture to us instead of claiming it for panning.
// nothing persists: every popup opens fresh at its anchor. the anchor
// is pinned when a real drag begins, leaving undragged popups on stock
// auto-anchor behaviour.
const POPUP_DRAG_WIRED = new WeakSet();
function makePopupDraggable(popup) {
  const el = popup.getElement ? popup.getElement() : null;
  const content = el ? el.querySelector(".maplibregl-popup-content") : null;
  if (!content) return;
  // maplibre's setHTML retains the content element and clears only its
  // children, so a reused popup (the pinned label) presents the same
  // element on every show: wire once, and only reset the gesture state
  // on repeat calls — rewiring would stack listeners and multiply drags
  if (POPUP_DRAG_WIRED.has(content)) {
    if (content._powDragReset) content._powDragReset();
    return;
  }
  POPUP_DRAG_WIRED.add(content);
  let startX = 0, startY = 0, baseX = 0, baseY = 0;
  let pointerId = null, captureEl = null;
  let dragging = false, moved = false, suppressClick = false;
  let dragThreshold = 4;
  // shared cleanup: end any gesture WITHOUT arming click suppression (a
  // cancelled pointer fires no trailing click, so arming would swallow
  // the next legitimate one) and always restore text selection
  const abortDrag = () => {
    if (captureEl) { try { captureEl.releasePointerCapture(pointerId); } catch (_) { /* already released */ } }
    captureEl = null;
    dragging = false; moved = false;
    document.body.style.userSelect = "";
  };
  content._powDragReset = () => { abortDrag(); suppressClick = false; };
  // the pinned label's timer can remove the popup mid-drag: end the
  // gesture and restore the page then too
  popup.on("close", abortDrag);
  // a dragged card stays where it was put on the screen while the map moves
  // under it (a pan, a zoom, a change of backdrop), so a contributor can look
  // round the map while working in its form; an undragged card follows its
  // place as before
  let pinned = null;
  const holdPlace = () => {
    if (!pinned || !popup.isOpen()) return;
    const r = content.getBoundingClientRect();
    const dx = pinned.left - r.left, dy = pinned.top - r.top;
    if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) return;
    const base = resolvePopupOffset(popup);
    popup.setOffset([base.x + dx, base.y + dy]);
  };
  // a card moved for another reason (kept on the screen as it grows) holds
  // its new place from then on
  content._powRepin = () => {
    if (!pinned) return;
    const r = content.getBoundingClientRect();
    pinned = { left: r.left, top: r.top };
  };
  if (typeof map !== "undefined" && map && typeof map.on === "function") {
    map.on("move", holdPlace);
    popup.on("close", () => { if (typeof map.off === "function") map.off("move", holdPlace); });
  }
  // the room a drag may use: the card stays on the screen, its whole width
  // and, where it fits, its whole height (its header always)
  let room = null;
  content.addEventListener("pointerdown", (e) => {
    if (e.button !== 0) return;
    const t = e.target;
    if (!(t instanceof Element)) return;
    // links, controls and the street view pane keep their own gestures
    if (t.closest("a, button, select, input, textarea, .streetview")) return;
    // a finger in a card's body scrolls it; the title row still drags
    if (e.pointerType === "touch" && t.closest(".card-scroll")) return;
    // a signed-in card on a phone is a sheet, and a card in Focus fills the
    // screen: neither moves
    if (el.classList.contains("pow-focus")) return;
    if (document.body.classList.contains("pow-signed-in") && typeof IS_MOBILE !== "undefined" && IS_MOBILE) return;
    // finger jitter overshoots the mouse threshold, so touch gets more slack
    dragThreshold = e.pointerType === "touch" ? 10 : 4;
    startX = e.clientX; startY = e.clientY;
    dragging = true; moved = false; suppressClick = false;
    pointerId = e.pointerId;
    captureEl = t;
    try { t.setPointerCapture(e.pointerId); } catch (_) { /* capture unsupported */ }
    // the popup sits inside the map container: keep the press from
    // arming the map's own drag-pan
    e.stopPropagation();
  });
  content.addEventListener("pointermove", (e) => {
    if (!dragging || e.pointerId !== pointerId) return;
    const dx = e.clientX - startX, dy = e.clientY - startY;
    if (!moved && Math.hypot(dx, dy) < dragThreshold) return; // under threshold: still a click
    if (!moved) {
      moved = true;
      // pin the anchor, then resolve whatever offset the popup already
      // carries (number, PointLike, or per-anchor object) as the base
      // the drag composes with — resolved against the pinned anchor
      pinPopupAnchor(popup);
      const base = resolvePopupOffset(popup);
      baseX = base.x; baseY = base.y;
      document.body.style.userSelect = "none";
      // the same room the card is kept in as it opens and grows (between
      // the top and bottom chrome), so a drag and that clamp agree
      const r = content.getBoundingClientRect();
      const safe = typeof chromeSafeRect === "function" ? chromeSafeRect(12) : { left: 8, top: 8, right: window.innerWidth - 8, bottom: window.innerHeight - 8 };
      const tall = Math.min(r.height, safe.bottom - safe.top);
      room = {
        minX: safe.left - r.left,
        maxX: Math.max(safe.left - r.left, r.width <= safe.right - safe.left ? safe.right - r.right : safe.left - r.left),
        minY: safe.top - r.top,
        maxY: Math.max(safe.top - r.top, safe.bottom - tall - r.top),
      };
    }
    const cx = room ? Math.min(Math.max(dx, room.minX), room.maxX) : dx;
    const cy = room ? Math.min(Math.max(dy, room.minY), room.maxY) : dy;
    popup.setOffset([baseX + cx, baseY + cy]);
  });
  content.addEventListener("pointerup", (e) => {
    if (!dragging || e.pointerId !== pointerId) return;
    if (moved) {
      const r = content.getBoundingClientRect();
      pinned = { left: r.left, top: r.top };
      suppressClick = true; // a real drag: swallow the click it fires
      // a mouse drag fires its trailing click at once, but a touch or pen
      // drag fires none at all — disarm shortly after, or the stale flag
      // would swallow the next legitimate tap on the popup
      setTimeout(() => { suppressClick = false; }, 150);
    }
    abortDrag();
  });
  // a cancelled pointer produces no trailing click: end without arming
  content.addEventListener("pointercancel", (e) => {
    if (!dragging || e.pointerId !== pointerId) return;
    abortDrag();
  });
  // capture loss (element leaving the DOM, OS-level grabs) ends the
  // drag too; after a normal release this is a no-op
  content.addEventListener("lostpointercapture", (e) => {
    if (!dragging || e.pointerId !== pointerId) return;
    abortDrag();
  });
  // capture-phase so the click dies before any inner button/link handler runs
  content.addEventListener("click", (e) => {
    if (!suppressClick) return;
    suppressClick = false;
    e.stopPropagation();
    e.preventDefault();
  }, true);
}

// the part of the screen a card may use: inside the window, below the top
// row of pills and above the bottom bar, and beside an open list panel, so a
// card never sits under the chrome on a phone (upright or on its side) or a
// desktop
function chromeSafeRect(padding = 12) {
  const rect = { top: padding, left: padding, right: window.innerWidth - padding, bottom: window.innerHeight - padding };
  const shown = (el) => el && !el.hidden && el.getClientRects().length > 0;
  const bar = document.getElementById("bottom-actions");
  if (shown(bar)) {
    const r = bar.getBoundingClientRect();
    if (r.height && r.top > window.innerHeight / 2) rect.bottom = Math.min(rect.bottom, r.top - 8);
  }
  ["counts-bar", "wordmark", "data-pill", "global-back"].forEach((id) => {
    const el = document.getElementById(id);
    if (!shown(el)) return;
    const r = el.getBoundingClientRect();
    if (r.height && r.bottom < window.innerHeight / 3) rect.top = Math.max(rect.top, r.bottom + 8);
  });
  // the folded census bar sits under the top row: a card starts below it
  const fold = document.getElementById("census-fold-row") || document.getElementById("census-fold");
  if (shown(fold)) {
    const r = fold.getBoundingClientRect();
    if (r.height && r.top < window.innerHeight / 3) rect.top = Math.max(rect.top, r.bottom + 8);
  }
  // an open census panel at the top: a card keeps beside it where a card
  // fits there, else below it where enough room is left
  const census = document.getElementById("census-panel");
  if (!IS_MOBILE && shown(census)) {
    const r = census.getBoundingClientRect();
    if (r.height && r.top < window.innerHeight / 3) {
      if (r.left - 8 - rect.left >= 300) rect.right = Math.min(rect.right, r.left - 8);
      else if (rect.right - (r.right + 8) >= 300) rect.left = Math.max(rect.left, r.right + 8);
      else if (rect.bottom - (r.bottom + 8) >= 200) rect.top = Math.max(rect.top, r.bottom + 8);
    }
  }
  const panel = document.getElementById("places-panel");
  if (!IS_MOBILE && shown(panel)) {
    const r = panel.getBoundingClientRect();
    if (r.left > window.innerWidth / 2) rect.right = Math.min(rect.right, r.left - 8);
  }
  // a card keeps above the report banner, which stands above the bar while
  // a missing place is reported, on a desktop as on a phone
  const banner = document.getElementById("report-banner");
  if (shown(banner)) {
    const r = banner.getBoundingClientRect();
    if (r.height && r.top > window.innerHeight / 2) rect.bottom = Math.min(rect.bottom, r.top - 8);
  }
  return rect;
}

function clampPopupToViewport(popup, padding = 12) {
  const popupEl = popup && popup.getElement ? popup.getElement() : null;
  if (!popupEl || !map) return;
  // a card opens at its top: its title, then its facts
  const scroller = popupEl.querySelector(".card-scroll");
  if (scroller && !popupEl.dataset.opened) {
    scroller.scrollTop = 0;
    popupEl.dataset.opened = "1";
  }
  const safe = chromeSafeRect(padding);
  // a card's facts take one column when its text is large for its width (a
  // larger text setting), so no value is cut short
  popupEl.querySelectorAll(".place-facts").forEach((facts) => {
    const em = parseFloat(getComputedStyle(facts).fontSize) || 16;
    facts.classList.toggle("place-facts-stacked", facts.clientWidth > 0 && facts.clientWidth < 18 * em);
  });
  // a card is no taller than the room between the top and bottom chrome
  const content = popupEl.querySelector(".maplibregl-popup-content");
  if (content && safe.bottom - safe.top > 0) content.style.maxHeight = `${Math.max(120, Math.floor(safe.bottom - safe.top - 12))}px`;
  const popupRect = popupEl.getBoundingClientRect();
  if (!Number.isFinite(popupRect.width) || !Number.isFinite(popupRect.height)) return;
  let dx = 0;
  let dy = 0;
  if (popupRect.width <= safe.right - safe.left) {
    if (popupRect.left < safe.left) dx = safe.left - popupRect.left;
    if (popupRect.right > safe.right) dx = safe.right - popupRect.right;
  } else {
    // wider than the room: its left edge stays in view
    dx = safe.left - popupRect.left;
  }
  // a card taller than the room scrolls inside (its css height cap follows
  // the same room), so its top is what stays in view
  if (popupRect.top < safe.top) dy = safe.top - popupRect.top;
  else if (popupRect.bottom > safe.bottom) dy = Math.max(safe.bottom - popupRect.bottom, safe.top - popupRect.top);
  if (!dx && !dy) return;
  // keep the popup on-screen by adjusting its offset, never its lngLat:
  // it stays anchored to its feature and pans with the map. pin the
  // anchor first so a later auto re-anchor cannot mirror the shift, and
  // compose with any offset already applied (a preset in any maplibre
  // form, or a drag's) instead of clobbering it
  pinPopupAnchor(popup);
  const base = resolvePopupOffset(popup);
  popup.setOffset([base.x + dx, base.y + dy]);
}

// a grid-thinned dot (the overview tier, and the places tier at zoom 6)
// stands for every place in its screen-pixel cell and carries no name and no
// osm_id (only `id`, the osm key of the one place it shows), so a popup could
// name nothing. a tap on one zooms the map in on it, to where the places tier
// draws named places
function isRepresentativeDot(props) {
  // from zoom 8 every record carries its osm_id
  if (map.getZoom() >= SAMPLED_BELOW_ZOOM) return false;
  return !(props && (props.name || props["name:en"] || props.name_en || props.osm_id));
}
function zoomToRepresentative(coords) {
  map.flyTo({ center: coords, zoom: Math.max(9, Math.floor(map.getZoom()) + 2), speed: 1.2, curve: 1.4 });
}

async function handlePlaceFeatureClick(feature, fallbackLngLat, opts = {}) {
  if (!feature) return;
  const props = feature?.properties || {};
  const name = placeDisplayName(props);
  const coords = coordsFromFeature(feature, fallbackLngLat);
  if (!coords) return;
  if (isRepresentativeDot(props)) {
    zoomToRepresentative(coords);
    return;
  }
  // generalised records use the area card and never request imagery
  if (isApproximatePlace(props)) {
    openDatedPlaceCard(feature, opts);
    return;
  }
  foldCensusOnPhone();
  // a place opened while a decade's list is showing offers the way back to
  // recorded starts at that decade
  const startsBack = timeState.on && timeState.only !== null ? { decade: timeState.decade, only: timeState.only, span: timeState.onlySpan } : null;
  // one sheet at a time on a phone: a dot tapped while the list is open
  // takes the same path as a row, so the list steps aside, keeping its
  // place, and the card offers the way back to it
  const fromList = Boolean(opts.fromList) || (IS_MOBILE && placesIsOpen());
  if (IS_MOBILE && placesIsOpen()) stepAsideFromList(placeListKey(props, coords));
  // hold or release the guide line on this place (no-op without a
  // measuring point); survives popup close by design
  focusPlace(props, coords);
  markSelectedPlace(coords);
  if (!isApproximatePlace(props) && name) lastCardPlace = { name, coords };
  const latFixed = coords[1].toFixed(6);
  const lngFixed = coords[0].toFixed(6);
  // the ways on from this card, from the places drawn now
  const selfKey = placeListKey(props, coords);
  const tradition = focusKeyFor(props.religion, KNOWN_RELIGIONS);
  const trail = Array.isArray(opts.trail) ? opts.trail : [];
  const onward = onwardPlaces(collectPlaceRows(coords, { allTraditions: true, limit: Infinity }).rows, selfKey, tradition, KNOWN_RELIGIONS, trail);
  // short screens keep the link out so imagery cannot block the controls
  const roomForView = !IS_MOBILE || (window.innerHeight >= 620 && window.innerWidth >= 320);
  const panoId = roomForView && GOOGLE_MAPS_KEY ? `pano-${Date.now()}` : "";
  const popup = new maplibregl.Popup({ maxWidth: IS_MOBILE ? "340px" : "480px", closeOnClick: true, className: "place-card-popup" })
    .setLngLat(coords)
    // a phone's card keeps "Next nearest" alone as its way on, so it fits the screen
    .setHTML(placeCardHtml(props, coords, { name, copy: !IS_MOBILE, compact: IS_MOBILE, streetViewPanel: panoId, fromList, onwardHtml: onwardHtml(IS_MOBILE && onward ? { ...onward, same: [] } : onward, traditionWords(props.religion, countLabels)) }))
    .addTo(map);
  addCensusAreaAction(popup, coords);
  trackPlacePopup(popup, { reviseArgs: [name, latFixed, lngFixed, props] });
  popup.on("close", () => {
    if (selectedPlaceCoords === coords) markSelectedPlace(null);
  });
  requestAnimationFrame(() => clampPopupToViewport(popup));
  const popupEl = popup.getElement();
  const title = popupEl.querySelector(".popup-title");
  if (title) {
    title.setAttribute("tabindex", "-1");
    if (opts.focus) title.focus({ preventScroll: true });
  }
  if (startsBack) {
    const scroll = popupEl.querySelector(".card-scroll") || popupEl.querySelector(".maplibregl-popup-content");
    if (scroll) {
      const back = document.createElement("button");
      back.type = "button";
      back.className = "card-starts-back";
      back.textContent = "Back to recorded starts";
      back.addEventListener("click", () => backToStartsDecade(startsBack));
      scroll.insertBefore(back, scroll.firstChild);
    }
  }
  wireCardWays(popup, onward, tradition, props, coords, fromList, [...trail, selfKey].slice(-30));
  notePlaceInAddress(popup, props, coords, false);
  const copyButton = popupEl.querySelector("[data-copy]");
  if (copyButton) {
    copyButton.addEventListener("click", async () => {
      const value = copyButton.getAttribute("data-copy");
      try {
        await navigator.clipboard.writeText(value || "");
        copyButton.textContent = "Copied";
      } catch (error) {
        copyButton.textContent = "Copy failed";
      }
      setTimeout(() => {
        copyButton.textContent = "Copy coords";
      }, 1200);
    });
  }
  if (!panoId) return;
  const toggle = popupEl.querySelector(".sv-toggle");
  const pane = popupEl.querySelector(`#${panoId}`);
  if (!toggle || !pane) return;
  let svStarted = false;
  function setStreetViewOpen(open) {
    pane.hidden = !open;
    const fallback = pane.nextElementSibling;
    if (fallback && fallback.classList.contains("sv-fallback")) fallback.hidden = !open;
    toggle.setAttribute("aria-expanded", open ? "true" : "false");
    toggle.textContent = open ? "Hide Street View" : "Street View";
    if (open && !svStarted) {
      svStarted = true;
      startStreetView();
    }
    requestAnimationFrame(() => clampPopupToViewport(popup));
  }
  toggle.addEventListener("click", () => setStreetViewOpen(pane.hidden));
  setStreetViewOpen(!opts.restored);

  function attachResizeHandle(target, frame) {
    if (!target || target.querySelector(".sv-resize-handle")) return;
    const handle = document.createElement("div");
    handle.className = "sv-resize-handle";
    handle.textContent = "↘";
    handle.title = "Drag to resize";
    target.appendChild(handle);
    // maps embed needs at least 200 x 200 css px
    const MIN_W = 260;
    const MIN_H = 200;
    handle.addEventListener("mousedown", (event) => {
      event.preventDefault();
      event.stopPropagation();
      handle.style.cursor = "nwse-resize";
      // the iframe would swallow mousemove once the pointer crosses it
      frame.style.pointerEvents = "none";
      // the popup's width cap and the panel's max-width: 100% would clamp
      // a wider drag, so both lift once the visitor takes the corner;
      // setMaxWidth re-runs the popup layout, which would re-choose an auto
      // anchor and make an undragged popup jump, so the anchor is pinned first
      pinPopupAnchor(popup);
      popup.setMaxWidth("none");
      target.style.maxWidth = "none";
      const startX = event.clientX;
      const startY = event.clientY;
      const rect = target.getBoundingClientRect();
      const startW = rect.width;
      const startH = rect.height;
      function onMove(e) {
        const nextW = Math.min(window.innerWidth * 0.9, Math.max(MIN_W, startW + e.clientX - startX));
        const nextH = Math.min(window.innerHeight * 0.72, Math.max(MIN_H, startH + e.clientY - startY));
        target.style.width = `${nextW}px`;
        target.style.height = `${nextH}px`;
      }
      function onUp() {
        window.removeEventListener("mousemove", onMove);
        window.removeEventListener("mouseup", onUp);
        frame.style.pointerEvents = "";
        requestAnimationFrame(() => clampPopupToViewport(popup));
      }
      window.addEventListener("mousemove", onMove);
      window.addEventListener("mouseup", onUp);
    });
  }

  function startStreetView() {
    const frame = document.createElement("iframe");
    frame.title = `Street View near ${name}`;
    frame.src = streetViewEmbedUrl(latFixed, lngFixed);
    frame.allowFullscreen = true;
    frame.allow = "accelerometer; gyroscope";
    // google's frame may run its own scripts and open "view on google maps"
    // in a new tab, but may not navigate this page
    frame.setAttribute("sandbox", "allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox");
    frame.style.cssText = "display:block;width:100%;height:100%;border:0;";
    pane.textContent = "";
    pane.appendChild(frame);
    if (!IS_MOBILE && !TOUCH_ONLY) attachResizeHandle(pane, frame);
    // google's embed answers with its own error page where its key does not
    // allow this address, which this page cannot detect: google's own street
    // view page is always one tap away beside it
    if (!pane.nextElementSibling || !pane.nextElementSibling.classList.contains("sv-fallback")) {
      const fallback = document.createElement("div");
      fallback.className = "popup-actions sv-fallback";
      fallback.innerHTML = `<a href="${escText(streetViewPageUrl(latFixed, lngFixed))}" target="_blank" rel="noopener">Open in Google${LINK_TO_GOOGLE}</a>`;
      pane.after(fallback);
    }
  }
}

let overviewHandlersAttached = false;
function addOverviewLayer() {
  map.addSource(SOURCES.overview, {
    type: "vector",
    tiles: [CONFIG.tiles.overview],
    minzoom: 0,
    // the sample's last native zoom; the layer below still draws to zoom 6
    // from overzoomed z5 tiles
    maxzoom: 5,
    // the places data is odbl: credit is required, not courtesy
    attribution: '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> contributors'
  });
  map.addLayer({
    id: LAYERS.overview,
    type: "circle",
    source: SOURCES.overview,
    "source-layer": OVERVIEW_LAYER,
    maxzoom: 6,
    paint: {
      "circle-radius": [
        "interpolate",
        ["linear"],
        ["zoom"],
        0, 1.4,
        6, 3.5,
        9, 4.2
      ],
      "circle-color": dotColourExpression(),
      "circle-stroke-width": 0.6,
      "circle-stroke-color": activeBasemapId === "satellite" ? "rgba(255, 255, 255, 0.7)" : "rgba(10, 11, 14, 0.6)",
      // a country whose OSM dot density would bury the census choropleth
      // at national zoom can fade the overview tier via config; the
      // detailed places tier still ramps in on zoom as everywhere else
      "circle-opacity": [
        "interpolate",
        ["linear"],
        ["zoom"],
        0, RC.overviewDotOpacity ?? 0.75,
        5, RC.overviewDotOpacity ?? 0.75,
        6, 0.0
      ]
    }
  });

  if (!IS_MOBILE && !overviewHandlersAttached) {
    overviewHandlersAttached = true;
    map.on("mouseenter", LAYERS.overview, () => { map.getCanvas().style.cursor = "pointer"; });
    map.on("mouseleave", LAYERS.overview, () => { map.getCanvas().style.cursor = ""; });
  }
}

let placeHover = null;
// each tradition's mark on its dot from street zoom (DOT_MARK_MIN_ZOOM), the
// same marks as the list and the card, so the map is not read by colour
// alone. the marks are small images drawn once per style; a symbol layer
// that ignores placement keeps panning as cheap as the dots themselves
const DOT_MARK_MIN_ZOOM = 13;
function ensureDotMarkImages() {
  if (typeof Path2D !== "function") return false;
  const size = 24;
  try {
    countLabels.forEach((c) => {
      const id = `trad-mark-${c.key}`;
      if (map.hasImage(id)) return;
      const canvas = document.createElement("canvas");
      canvas.width = size;
      canvas.height = size;
      const ctx = canvas.getContext("2d");
      ctx.scale(2, 2);
      // the crescent is white on its green dot, as the summary's swatch shows it
      ctx.fillStyle = dotMarkInk(c.key, c.color);
      // "unknown" draws another tradition's dot: a neutral fill with a centre point
      (DOT_MARK_PATHS[c.key === "unknown" ? "other" : c.key] || DOT_MARK_PATHS.other).forEach(([d, rule]) => ctx.fill(new Path2D(d), rule || "nonzero"));
      map.addImage(id, ctx.getImageData(0, 0, size, size), { pixelRatio: 2 });
    });
    return true;
  } catch (err) {
    return false;
  }
}
function dotMarkImageExpression() {
  return ["concat", "trad-mark-", religionKeyExpression(KNOWN_RELIGIONS, religionTags || religionTagMap(null, KNOWN_RELIGIONS))];
}
function addDotMarksLayer() {
  if (map.getLayer(LAYERS.marks) || !map.getSource(SOURCES.places) || !ensureDotMarkImages()) return;
  map.addLayer({
    id: LAYERS.marks,
    type: "symbol",
    source: SOURCES.places,
    "source-layer": PLACES_LAYER,
    minzoom: dotMarkZoom,
    layout: {
      "icon-image": dotMarkImageExpression(),
      "icon-size": ["interpolate", ["linear"], ["zoom"], dotMarkZoom, 0.82, 16, 0.95],
      "icon-allow-overlap": true,
      "icon-ignore-placement": true,
      "icon-padding": 0
    }
  });
}
// ---- shapes at city zoom ----------------------------------------------------
// from city zoom (SHAPE_MIN_ZOOM) until the marks appear, each palette
// tradition's dot is a silhouette of its own in its colour, of the same family
// as its mark (a cross, a crescent, a triangle, an eight-sided wheel with a
// dark hub, a star, a diamond, a square, a half-dark disc), so a dense view is
// not read by
// colour alone. another tradition keeps its neutral disc, and a place with no
// recorded tradition its hollow ring. where a view holds more than
// SHAPE_MAX_DENSITY places per 100 × 100 px the shapes would crowd, and the
// plain dots return. the dots stay underneath, unseen, for the counts, the
// clicks and the hover label
const SHAPE_MIN_ZOOM = 11;
const SHAPE_MAX_DENSITY = 12;
const SHAPED_TRADITIONS = ["christian", "muslim", "hindu", "buddhist", "jewish", "sikh", "shinto", "taoist"];
function regularPolygonPath(sides, radius, turn = 0, centre = 6) {
  const points = Array.from({ length: sides }, (_, i) => {
    const a = (turn + i / sides) * 2 * Math.PI - Math.PI / 2;
    return `${(centre + radius * Math.cos(a)).toFixed(2)} ${(centre + radius * Math.sin(a)).toFixed(2)}`;
  });
  return `M${points.join("L")}z`;
}
const DOT_SHAPE_PATHS = {
  christian: [["M4.3 0.8h3.4v3.5h3.5v3.4H7.7v3.5H4.3V7.7H0.8V4.3h3.5z"]],
  muslim: [["M7.1 1.08A5.2 5.2 0 1 0 10.17 8.07A3.9 3.9 0 1 1 7.1 1.08z"]],
  hindu: [["M6 0.6l5.6 10H0.4z"]],
  buddhist: [[regularPolygonPath(8, 5.5, 1 / 16)]],
  jewish: [["M6 0.2L11.1 9H0.9zM6 11.8L0.9 3h10.2z"]],
  sikh: [["M6 0.2L11.8 6L6 11.8L0.2 6z"]],
  shinto: [["M1.2 1.2h9.6v9.6H1.2z"]],
  taoist: [["M0.6 6a5.4 5.4 0 1 0 10.8 0a5.4 5.4 0 1 0-10.8 0z"]]
};
// the dark part a shape carries: the taoist disc's second half, the
// buddhist wheel's hub
const DOT_SHAPE_DARK = {
  taoist: "M6 0.6a5.4 5.4 0 0 1 0 10.8z",
  buddhist: "M4.1 6a1.9 1.9 0 1 0 3.8 0a1.9 1.9 0 1 0-3.8 0z"
};
// whether the view shows shapes: allowed, not under recorded starts, and the
// view not denser than SHAPE_MAX_DENSITY places per 100 × 100 px. total is the
// places counted in view, area the view in square pixels
function dotShapesWanted(total, area, opts = {}) {
  if (opts.allowed === false || opts.timeOn || opts.mode && opts.mode !== "all") return false;
  if (!Number.isFinite(total) || !Number.isFinite(area) || area <= 0) return false;
  return total / (area / 10000) <= SHAPE_MAX_DENSITY;
}
// a colour (a constant, a data expression or a step on zoom) made clear from
// zoom `from` up to `to` where cond holds: the dots under the shapes. a step
// on zoom is read at the tile's whole zoom, so the gap starts and ends
// exactly where the shapes do
const SHAPE_GAP_CLEAR = "rgba(0, 0, 0, 0)";
function withShapeGap(expr, from, to, cond) {
  const stepped = Array.isArray(expr) && expr[0] === "step" && Array.isArray(expr[1]) && expr[1][0] === "zoom";
  const base = stepped ? expr[2] : expr;
  const stops = [];
  if (stepped) for (let i = 3; i < expr.length; i += 2) stops.push([expr[i], expr[i + 1]]);
  const valueAt = (z) => {
    let v = base;
    stops.forEach(([zz, vv]) => { if (zz <= z) v = vv; });
    return v;
  };
  const kept = stops.filter(([z]) => z < from || z >= to);
  const inside = stops.filter(([z]) => z >= from && z < to);
  const gap = [[from, valueAt(from)], ...inside].map(([z, v]) => [z, ["case", cond, SHAPE_GAP_CLEAR, v]]);
  const all = [...kept, ...gap];
  if (!stops.some(([z]) => z === to)) all.push([to, valueAt(to)]);
  all.sort((a, b) => a[0] - b[0]);
  const out = ["step", ["zoom"], base];
  all.forEach(([z, v]) => out.push(z, v));
  return out;
}
let dotShapesAllowed = true;
let dotShapesOn = false;
function shapedCondition() {
  return ["match", religionKeyExpression(KNOWN_RELIGIONS, religionTags || religionTagMap(null, KNOWN_RELIGIONS)), SHAPED_TRADITIONS, true, false];
}
function ensureDotShapeImages() {
  if (typeof Path2D !== "function") return false;
  const size = 32;
  const ring = dotRingColour();
  try {
    countLabels.forEach((c) => {
      const paths = DOT_SHAPE_PATHS[c.key];
      if (!paths) return;
      const id = `trad-shape-${c.key}`;
      if (map.hasImage(id)) map.removeImage(id);
      const canvas = document.createElement("canvas");
      canvas.width = size;
      canvas.height = size;
      const ctx = canvas.getContext("2d");
      ctx.translate(2, 2);
      ctx.scale(28 / 12, 28 / 12);
      ctx.lineJoin = "round";
      ctx.lineWidth = 1.05;
      ctx.strokeStyle = ring;
      paths.forEach(([d, rule]) => {
        const path = new Path2D(d);
        ctx.fillStyle = c.color;
        ctx.fill(path, rule || "nonzero");
        if (DOT_SHAPE_DARK[c.key]) {
          ctx.fillStyle = ring;
          ctx.fill(new Path2D(DOT_SHAPE_DARK[c.key]));
        }
        ctx.stroke(path);
      });
      map.addImage(id, ctx.getImageData(0, 0, size, size), { pixelRatio: 2 });
    });
    return true;
  } catch (err) {
    return false;
  }
}
function addDotShapesLayer() {
  if (map.getLayer(LAYERS.shapes) || !map.getSource(SOURCES.places) || !ensureDotShapeImages()) return;
  map.addLayer({
    id: LAYERS.shapes,
    type: "symbol",
    source: SOURCES.places,
    "source-layer": PLACES_LAYER,
    minzoom: SHAPE_MIN_ZOOM,
    maxzoom: Math.max(SHAPE_MIN_ZOOM, dotMarkZoom),
    filter: shapedCondition(),
    layout: {
      visibility: "none",
      "icon-image": ["concat", "trad-shape-", religionKeyExpression(KNOWN_RELIGIONS, religionTags || religionTagMap(null, KNOWN_RELIGIONS))],
      "icon-size": ["interpolate", ["linear"], ["zoom"], SHAPE_MIN_ZOOM, 0.72, 13, 0.86],
      "icon-allow-overlap": true,
      "icon-ignore-placement": true,
      "icon-padding": 0
    }
  }, map.getLayer(LAYERS.marks) ? LAYERS.marks : undefined);
}
// the shapes follow the view: on where it is not too dense, off under
// recorded starts, where the marks begin, or when switched off
function syncDotShapes(summary = summaryState) {
  if (!map || !map.getLayer || !map.getLayer(LAYERS.shapes)) return;
  let next = dotShapesOn;
  if (summary && summary.state === "ready" && !summary.partial && summary.total > 0) {
    const canvas = map.getCanvas();
    const area = canvas ? canvas.clientWidth * canvas.clientHeight : 0;
    next = dotShapesWanted(summary.total, area, { allowed: dotShapesAllowed, timeOn: timeState.on, mode: effectiveDotMode() }) && dotMarkZoom > SHAPE_MIN_ZOOM;
  }
  if (!dotShapesAllowed || timeState.on || effectiveDotMode() !== "all") next = false;
  if (next === dotShapesOn && syncDotShapes.zoom === dotMarkZoom) return;
  dotShapesOn = next;
  syncDotShapes.zoom = dotMarkZoom;
  map.setLayerZoomRange(LAYERS.shapes, SHAPE_MIN_ZOOM, Math.max(SHAPE_MIN_ZOOM, dotMarkZoom));
  map.setLayoutProperty(LAYERS.shapes, "visibility", dotShapesOn ? "visible" : "none");
  syncPlaceDotEra();
  syncShapesKey();
}
// the first time the shapes show, a one-time key says what they are and
// opens the summary, which lists each tradition beside its shape; the
// device remembers it was shown
const SHAPES_KEY_SEEN = "pow-shapes-key-seen";
map.on("idle", () => syncShapesKey());
function shapesKeyWanted(shapesOn, zoom, seen, summaryOpen, drawn = true) {
  return Boolean(shapesOn) && zoom >= SHAPE_MIN_ZOOM && !seen && !summaryOpen && Boolean(drawn);
}
// the note waits for a shape on screen, so an empty view never shows it
function shapesDrawn() {
  try {
    return map.getLayer(LAYERS.shapes) ? map.queryRenderedFeatures({ layers: [LAYERS.shapes] }).length > 0 : false;
  } catch (err) {
    return false;
  }
}
// a panel open beside the note: the note has done its work, and goes
const NOTE_PANEL_CLASSES = ["summary-open", "places-open", "dock-open", "card-open", "compare-open", "pair-open", "countries-open"];
function notePanelOpen() {
  if (NOTE_PANEL_CLASSES.some((name) => document.body.classList.contains(name))) return true;
  return ["contribute-panel", "census-panel"].some((id) => {
    const el = document.getElementById(id);
    return Boolean(el && !el.hidden);
  });
}
if (typeof MutationObserver === "function") {
  new MutationObserver(() => {
    const key = document.getElementById("shapes-key");
    if (key && !key.hidden && notePanelOpen()) key.hidden = true;
  }).observe(document.body, { attributes: true, attributeFilter: ["class"] });
}
function syncShapesKey() {
  let key = document.getElementById("shapes-key");
  const showing = Boolean(key && !key.hidden);
  if (showing && notePanelOpen()) {
    key.hidden = true;
    return;
  }
  if (!showing && notePanelOpen()) return;
  if (!showing && (!dotShapesOn || storedFlag(SHAPES_KEY_SEEN) || !shapesKeyWanted(dotShapesOn, map.getZoom(), false, countsUserEnabled, shapesDrawn()))) return;
  if (showing) {
    // it goes when the shapes do, or when the summary opens
    if (!dotShapesOn || map.getZoom() < SHAPE_MIN_ZOOM || countsUserEnabled) key.hidden = true;
    return;
  }
  if (!key) {
    key = document.createElement("div");
    key.id = "shapes-key";
    key.className = "shell-pill";
    key.setAttribute("role", "note");
    const marks = ["christian", "muslim", "buddhist"].map((k) => traditionMarkSvg(k, traditionColour(k))).join("");
    key.innerHTML = `<button type="button" class="shapes-key-open"><span class="shapes-key-marks" aria-hidden="true">${marks}</span>Shapes mark each tradition</button>` +
      `<button type="button" class="shapes-key-close" aria-label="Dismiss the note on shapes"><span aria-hidden="true">×</span></button>`;
    const anchor = document.getElementById("focus-chip");
    if (anchor && anchor.parentNode) anchor.parentNode.insertBefore(key, anchor.nextSibling);
    else (document.querySelector(".map-chrome") || document.body).appendChild(key);
    key.querySelector(".shapes-key-open").addEventListener("click", () => {
      key.hidden = true;
      openSummary();
    });
    key.querySelector(".shapes-key-close").addEventListener("click", () => {
      key.hidden = true;
      if (countsToggle) countsToggle.focus({ preventScroll: true });
    });
  }
  key.hidden = false;
  storeFlag(SHAPES_KEY_SEEN, true);
}
// the taxonomy's spellings arrive after the first draw: the dots, their marks
// and the filters take them up, so every view agrees with the summary
function refreshTraditionSpellings() {
  if (!map || !map.getStyle || !map.getStyle()) return;
  const colour = dotColourExpression();
  [LAYERS.overview, LAYERS.places, DATED.layer].forEach((id) => {
    if (map.getLayer(id)) map.setPaintProperty(id, "circle-color", colour);
  });
  if (map.getLayer(LAYERS.marks)) map.setLayoutProperty(LAYERS.marks, "icon-image", dotMarkImageExpression());
  if (map.getLayer(LAYERS.shapes)) map.setLayoutProperty(LAYERS.shapes, "icon-image", ["concat", "trad-shape-", religionKeyExpression(KNOWN_RELIGIONS, religionTags || religionTagMap(null, KNOWN_RELIGIONS))]);
  applyFilters();
  syncPlaceDotEra();
}
// while the census shading is on, the dots at country zoom are one neutral
// colour, so the shading carries the reading there; each tradition's colour
// returns from CENSUS_DOT_COLOUR_ZOOM, where the places themselves are read
const CENSUS_NEUTRAL_DOT = "#f1f5f9";
const CENSUS_DOT_COLOUR_ZOOM = 9;
function censusDotColour(censusOn) {
  return censusOn ? ["step", ["zoom"], CENSUS_NEUTRAL_DOT, CENSUS_DOT_COLOUR_ZOOM, dotColourExpression()] : dotColourExpression();
}
// marks appear from zoom 11 where a view holds few places (fewer than
// SPARSE_MARK_PLACES), where they cannot crowd, and from street zoom (13)
// everywhere else
const SPARSE_MARK_PLACES = 150;
const SPARSE_MARK_ZOOM = 11;
function dotMarkZoomFor(summary, current = DOT_MARK_MIN_ZOOM) {
  if (!summary || summary.state !== "ready" || summary.sampled || summary.partial || !(summary.total > 0)) return current;
  return summary.total < SPARSE_MARK_PLACES ? SPARSE_MARK_ZOOM : DOT_MARK_MIN_ZOOM;
}
// the dot's radius: from the zoom its mark appears it grows to carry it
function dotRadiusExpression(markZoom = DOT_MARK_MIN_ZOOM) {
  const out = ["interpolate", ["linear"], ["zoom"], 6, 2.1, 10, 3.85];
  if (markZoom > 10.5) out.push(markZoom - 0.5, markZoom === DOT_MARK_MIN_ZOOM ? 5.2 : 4.6);
  out.push(markZoom, 7.5);
  if (markZoom < 16) out.push(16, 8.5);
  return out;
}
let dotMarkZoom = DOT_MARK_MIN_ZOOM;
function syncDotMarkZoom(summary) {
  const next = dotMarkZoomFor(summary, dotMarkZoom);
  if (next === dotMarkZoom || !map) return;
  dotMarkZoom = next;
  if (map.getLayer(LAYERS.places)) map.setPaintProperty(LAYERS.places, "circle-radius", dotRadiusExpression(dotMarkZoom));
  if (map.getLayer(LAYERS.marks)) {
    map.setLayerZoomRange(LAYERS.marks, dotMarkZoom, 24);
    map.setLayoutProperty(LAYERS.marks, "icon-size", ["interpolate", ["linear"], ["zoom"], dotMarkZoom, 0.82, 16, 0.95]);
  }
}
// the dot's ring: near-black on the light themes, white on Satellite, whose
// dark imagery would swallow a dark ring
function dotRingColour() {
  return activeBasemapId === "satellite" ? "#ffffff" : "#0b0c10";
}
let dotSymbolsWait = true;
function addPlacesLayer() {
  map.addSource(SOURCES.places, {
    type: "vector",
    tiles: [CONFIG.tiles.places],
    minzoom: 6,
    maxzoom: 18,
    attribution: '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> contributors'
  });
  map.addLayer({
    id: LAYERS.places,
    type: "circle",
    source: SOURCES.places,
    "source-layer": PLACES_LAYER,
    paint: {
      // from street zoom the dot grows to carry its tradition's mark
      "circle-radius": dotRadiusExpression(dotMarkZoom),
      "circle-color": dotColourExpression(),
      "circle-stroke-width": dotRingWidthExpression(1.1, 1.8),
      "circle-stroke-color": dotRingColour(),
      "circle-opacity": hollowUnrecorded(["interpolate", ["linear"], ["zoom"], 6, 0.2, 9, 0.95, 18, 0.95])
    }
  });

  // build the symbol images once detail tiles are needed, or after the
  // first draw when opening at detail zoom. later styles add them at once
  if (dotSymbolsWait) {
    dotSymbolsWait = false;
    const draw = () => {
      if (!map.getSource(SOURCES.places)) return;
      addDotMarksLayer();
      addDotShapesLayer();
      applyFilters();
      syncPlaceDotEra();
      syncDotShapes();
    };
    if (map.getZoom() < 6) {
      const onZoom = () => {
        if (map.getZoom() < 6) return;
        map.off("zoom", onZoom);
        if (!map.getLayer(LAYERS.marks)) draw();
      };
      map.on("zoom", onZoom);
    } else {
      buildLater("dot-symbols", draw);
    }
  } else {
    addDotMarksLayer();
    addDotShapesLayer();
  }

  // a touch screen has no hover: a label there would only catch the tap
  // meant for the dot, so the card opens instead
  if (placeHover || NO_HOVER) return;
  const hoverPopup = placeHover = new maplibregl.Popup({
    closeButton: false,
    closeOnClick: false,
    maxWidth: "260px",
    // a label is read, never pressed: a click passes through it to the dot
    className: "hover-label"
  });

  map.on("mousemove", LAYERS.places, (e) => {
    map.getCanvas().style.cursor = "pointer";
    const feature = e.features && e.features[0];
    if (!feature) return;
    const props = feature.properties || {};
    const coords = coordsFromFeature(feature, e.lngLat);
    if (!coords) return;
    if (isRepresentativeDot(props)) {
      // a zoom-6 dot names nothing; say what a tap does
      hoverPopup
        .setLngLat(coords)
        .setHTML('<div style="font-weight:600;color:inherit;">Zoom in for places</div>')
        .addTo(map);
      return;
    }
    if (popupOpenAt(coords)) {
      hoverPopup.remove();
      return;
    }
    const name = placeDisplayName(props);
    hoverPopup
      .setLngLat(coords)
      .setHTML(placeLabelHtml(name))
      .addTo(map);
    showPinnedLabel(name, coords);
  });

  map.on("mouseleave", LAYERS.places, () => {
    map.getCanvas().style.cursor = "";
    hoverPopup.remove();
  });
}

// ---- possible or former places -------------------------------------------
// the principal investigator's ruling of 2026-11-23 ("strict + flagged
// extras"): the dots and counts hold only places tagged
// amenity=place_of_worship, and the buildings osm maps as a church, mosque,
// temple, synagogue or chapel without that tag form a separate set, off by
// default and never counted. one checkbox row in the key, on every page,
// switches them on; they draw from zoom 8, beside the "all" snapshot dots
// only, as hollow rings beneath the place dots, so a counted place
// always wins the eye and the click: no fill, and no religion colour (most
// carry no religion tag, and colour would make them read as places). the
// ring is two strokes, a white inner ring and a dark slate outer one, so one
// of them holds at least 3:1 against any basemap (docs/ui-style-guide.md
// records the figures); its outer edge stays inside a place dot's at the
// same zoom. the source and its layers are added only when a visitor first
// turns the switch on, so no other view requests the archive
const POSSIBLE_MIN_ZOOM = 8;
const POSSIBLE_RING_COLOUR = "#334155";
const POSSIBLE_HALO_COLOUR = "#ffffff";
const POSSIBLE_RING_WIDTH = 1.5;
const POSSIBLE_HALO_WIDTH = 1.25;
// the slate ring's inner radius by zoom; the white ring sits just inside it
const POSSIBLE_RING_RADII = [8, 2, 10, 2.6, 13, 3.3, 16, 4];
const POSSIBLE_KIND_LABEL = "Possible or former place of worship";
const POSSIBLE_KIND_NOTE = "OpenStreetMap maps a church, mosque, temple, synagogue or chapel building here without tagging it as a place of worship, so it may be a former, converted or unconfirmed place, and it is not counted in the totals.";
const POSSIBLE_ZOOM_QUALIFIER = "appear when you zoom in";
const POSSIBLE_COUNT_QUALIFIER = "not counted";
function possibleRadiusExpression(offset = 0) {
  const stops = [];
  for (let i = 0; i < POSSIBLE_RING_RADII.length; i += 2) {
    stops.push(POSSIBLE_RING_RADII[i], Math.max(0, POSSIBLE_RING_RADII[i + 1] + offset));
  }
  return ["interpolate", ["linear"], ["zoom"], ...stops];
}
// the two ring layers; visible says whether the mode is on now
function possibleLayerSpecs(visible) {
  const layout = { visibility: visible ? "visible" : "none" };
  const base = { type: "circle", source: SOURCES.possible, "source-layer": POSSIBLE_LAYER, minzoom: POSSIBLE_MIN_ZOOM, layout };
  return [
    {
      ...base,
      id: LAYERS.possibleHalo,
      paint: {
        "circle-radius": possibleRadiusExpression(-POSSIBLE_HALO_WIDTH),
        "circle-color": "rgba(0, 0, 0, 0)",
        "circle-stroke-width": POSSIBLE_HALO_WIDTH,
        "circle-stroke-color": POSSIBLE_HALO_COLOUR
      }
    },
    {
      ...base,
      id: LAYERS.possible,
      paint: {
        "circle-radius": possibleRadiusExpression(0),
        "circle-color": "rgba(0, 0, 0, 0)",
        "circle-stroke-width": POSSIBLE_RING_WIDTH,
        "circle-stroke-color": POSSIBLE_RING_COLOUR
      }
    }
  ];
}
// the popup of a possible or former place: the place popup's structure,
// with the kind and one sentence under the title. coords is [lng, lat];
// every record string is escaped
function possiblePlacePopupHtml(props, coords) {
  const p = props || {};
  const { title, subtitle } = placeTitles(p);
  return `<div class="popup-header"><h2 class="popup-title" dir="auto">${escText(title)}</h2></div>` +
    (subtitle ? `<div class="popup-subtitle">${escText(subtitle)}</div>` : "") +
    `<div class="card-scroll">` +
    `<div class="place-note"><strong>${POSSIBLE_KIND_LABEL}</strong></div>` +
    `<div class="place-note">${POSSIBLE_KIND_NOTE}</div>` +
    placeFactsHtml(p) +
    `<p class="place-status">${escText(recordStatusLine(PLACE_SNAPSHOT))}</p>` +
    placeActionsHtml(p, coords) +
    `</div>`;
}
function openPossiblePopup(feature, fallbackLngLat) {
  const coords = coordsFromFeature(feature, fallbackLngLat);
  if (!coords) return;
  const props = feature.properties || {};
  // the popup takes over from the hover label
  if (possibleHover) possibleHover.remove();
  const popup = new maplibregl.Popup({ maxWidth: "340px", closeOnClick: true })
    .setLngLat(coords)
    .setHTML(possiblePlacePopupHtml(props, coords))
    .addTo(map);
  trackPlacePopup(popup, { possibleProps: props });
  requestAnimationFrame(() => clampPopupToViewport(popup));
}
let possibleHover = null;
let possibleHoverProps = null;
function clearPossibleHover() {
  possibleHover?.remove();
  if (possibleHoverProps) map.getCanvas().style.cursor = "";
  possibleHoverProps = null;
}
function clearPossiblePopups() {
  activePossiblePopup?.popup.remove();
  clearPossibleHover();
}
map.on("zoom", () => {
  if (map.getZoom() < POSSIBLE_MIN_ZOOM && (activePossiblePopup || possibleHoverProps)) clearPossiblePopups();
});

function addPossibleLayers(visible) {
  if (!CONFIG.tiles.possible || map.getLayer(LAYERS.possible)) return;
  if (!map.getSource(SOURCES.possible)) {
    map.addSource(SOURCES.possible, {
      type: "vector",
      tiles: [CONFIG.tiles.possible],
      minzoom: POSSIBLE_MIN_ZOOM,
      maxzoom: 18,
      attribution: '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> contributors'
    });
  }
  // beneath the place dots, whether they are drawn already or follow
  const beforeId = map.getLayer(LAYERS.places) ? LAYERS.places : undefined;
  possibleLayerSpecs(visible).forEach((layer) => map.addLayer(layer, beforeId));
  // the religion filters narrow the rings as they narrow the dots
  const clauses = currentFilterClauses();
  map.setFilter(LAYERS.possibleHalo, clauses);
  map.setFilter(LAYERS.possible, clauses);
  if (IS_MOBILE || possibleHover) return;
  // the label stands clear of the ring, so the press that follows the
  // hover lands on the map and not on the label
  const hover = new maplibregl.Popup({ closeButton: false, closeOnClick: false, maxWidth: "260px", offset: 10 });
  possibleHover = hover;
  map.on("mousemove", LAYERS.possible, (e) => {
    const feature = e.features && e.features[0];
    if (!feature || featuresAt(e.point, [LAYERS.places, LAYERS.overview, ...historicalPointLayers()]).length) {
      clearPossibleHover();
      return;
    }
    map.getCanvas().style.cursor = "pointer";
    possibleHoverProps = feature.properties || {};
    const coords = coordsFromFeature(feature, e.lngLat);
    if (!coords) return;
    if (popupOpenAt(coords)) {
      hover.remove();
      return;
    }
    hover
      .setLngLat(coords)
      .setHTML(placeLabelHtml(placeDisplayName(feature.properties)) + `<div class="place-note">Possible or former place</div>`)
      .addTo(map);
  });
  map.on("mouseleave", LAYERS.possible, clearPossibleHover);
}
// show or hide the rings for the points mode in force. the first show adds
// the source; until then nothing is requested. stale (a historical census
// year) steps the rings down with the dots
function syncPossiblePlaces(show, stale = false) {
  if (!show) clearPossiblePopups();
  if (show && !map.getLayer(LAYERS.possible)) addPossibleLayers(true);
  [LAYERS.possibleHalo, LAYERS.possible].forEach((id) => {
    if (!map.getLayer(id)) return;
    map.setLayoutProperty(id, "visibility", show ? "visible" : "none");
    map.setPaintProperty(id, "circle-stroke-opacity", stale ? 0.45 : 1);
  });
}
// the rings are switched on, but the camera is below their first zoom
function possibleWaitingForZoom(on, zoom) {
  return Boolean(on) && zoom < POSSIBLE_MIN_ZOOM;
}

const POLYGONS_MIN_ZOOM = 10;
function addPolygonsLayer() {
  // no polygonsTileset in the page config: no source, no layers, no requests
  if (!CONFIG.tiles.polygons) return;
  map.addSource(SOURCES.polygons, { type: "vector", tiles: [CONFIG.tiles.polygons], minzoom: 2, maxzoom: 14 });
  // the outlines read only close in; below that their tiles are never asked for
  map.addLayer({
    id: LAYERS.polygonsFill,
    type: "fill",
    source: SOURCES.polygons,
    "source-layer": POLYGONS_LAYER,
    minzoom: POLYGONS_MIN_ZOOM,
    paint: { "fill-color": "rgba(125, 211, 252, 0.10)", "fill-outline-color": "rgba(255,255,255,0.05)" }
  });
  map.addLayer({
    id: LAYERS.polygonsLine,
    type: "line",
    source: SOURCES.polygons,
    "source-layer": POLYGONS_LAYER,
    minzoom: POLYGONS_MIN_ZOOM,
    paint: { "line-color": "rgba(255,255,255,0.25)", "line-width": 0.6 }
  });
}

function addBuildingsLayer() {
  if (!CONFIG.tiles.buildings) return;
  map.addSource(SOURCES.buildings, { type: "vector", tiles: [CONFIG.tiles.buildings], minzoom: 10, maxzoom: 18 });
  map.addLayer({
    id: LAYERS.buildingsFill,
    type: "fill",
    source: SOURCES.buildings,
    "source-layer": BUILDINGS_LAYER,
    minzoom: 10,
    paint: {
      "fill-color": "rgba(15, 23, 42, 0.12)",
      "fill-outline-color": "rgba(15, 23, 42, 0.25)"
    }
  });
  map.addLayer({
    id: LAYERS.buildingsLine,
    type: "line",
    source: SOURCES.buildings,
    "source-layer": BUILDINGS_LAYER,
    minzoom: 10,
    paint: {
      "line-color": "rgba(15, 23, 42, 0.35)",
      "line-width": 0.6
    }
  });
}

// ---- home country shade --------------------------------------------------
// the opening view of a country page should say which country it is about
// (ui review item 9, jb ruling 2026-11-03, replacing #215's per-dot
// recession): one fill of the world with this country's outline cut out,
// in the basemap's background tone and drawn above the place dots, so the
// neighbours' dots and land fade under it, and the home outline as a line
// above it. both fade out between zooms 6 and 7, where the manifest
// outline's 0.03-degree simplification strays from the coast. the outline
// comes from the boundary manifest the border handoff reads after load
// (readRegionManifest), so both layers arrive after the map has drawn;
// the dot paint is untouched. a page whose country has no outline in the
// manifest, and the global map, draw as before
const HOME_SHADE = {
  source: "pow-home-shade",
  fill: "pow-home-shade-fill",
  outline: "pow-home-shade-outline"
};
const HOME_SHADE_OPACITY = 0.5;
const HOME_SHADE_FADE_ZOOMS = [6, 7];
// the tone for basemaps without a background layer (satellite and the
// openstreetmap fallback). a dark tone on satellite imagery left the
// neighbours' dots as vivid as the home dots; a light veil reads on both
const HOME_SHADE_TONE = "#ffffff";
const HOME_OUTLINE_COLOUR = "#1e293b";
// the shade and outline as one feature collection, null until the
// manifest names this page's country with an outline
let homeShadeData = null;

// the world with this country's outline cut out, and the outline itself,
// from a manifest entry; null for an entry without rings. the shade's
// exterior runs along the antimeridian and the poles, so the world copies
// meet edge to edge (the fill draws without its antialiasing outline,
// which would mark the meeting as a seam); the country's polygons become
// its holes, and an enclave (a hole in a home polygon) is shaded again as
// a polygon of its own. a ring cut at the antimeridian (fiji) keeps its
// cut edge out of the outline
function homeShadeFeatures(region) {
  if (!region || !Array.isArray(region.rings) || !region.rings.length) return null;
  const polygons = window.RegionResolve.regionFeature(region).geometry.coordinates;
  if (!polygons.length) return null;
  const world = [[-180, -90], [180, -90], [180, 90], [-180, 90], [-180, -90]];
  const shade = [[world, ...polygons.map((polygon) => polygon[0])]];
  polygons.forEach((polygon) => polygon.slice(1).forEach((hole) => shade.push([hole])));
  const onSeam = (a, b) => Math.abs(a[0]) >= 180 && Math.abs(b[0]) >= 180;
  const lines = [];
  polygons.forEach((polygon) => polygon.forEach((ring) => {
    let line = [ring[0]];
    for (let i = 1; i < ring.length; i++) {
      if (onSeam(ring[i - 1], ring[i])) {
        if (line.length > 1) lines.push(line);
        line = [ring[i]];
      } else {
        line.push(ring[i]);
      }
    }
    if (line.length > 1) lines.push(line);
  }));
  return {
    type: "FeatureCollection",
    features: [
      { type: "Feature", properties: { part: "shade" }, geometry: { type: "MultiPolygon", coordinates: shade } },
      { type: "Feature", properties: { part: "outline" }, geometry: { type: "MultiLineString", coordinates: lines } }
    ]
  };
}

// the basemap's background tone: its background layer's colour (the first
// stop of a zoom function), or the light veil for a basemap that has none
function homeShadeTone() {
  const style = map.getStyle();
  const background = style && (style.layers || []).find((layer) => layer.type === "background");
  let colour = background && background.paint && background.paint["background-color"];
  if (colour && Array.isArray(colour.stops) && colour.stops.length) colour = colour.stops[0][1];
  return typeof colour === "string" ? colour : HOME_SHADE_TONE;
}

// the two layers. each holds to zoom 6 and fades to nothing by zoom 7,
// where the layer stops drawing (and its source stops loading tiles)
function homeShadeLayers(tone) {
  const [fadeFrom, fadeTo] = HOME_SHADE_FADE_ZOOMS;
  return [{
    id: HOME_SHADE.fill,
    type: "fill",
    source: HOME_SHADE.source,
    maxzoom: fadeTo,
    filter: ["==", ["get", "part"], "shade"],
    paint: {
      // the antialiasing outline would draw the exterior's edge along the
      // antimeridian as a seam; the coast's edge lies under the outline
      "fill-antialias": false,
      "fill-color": tone,
      "fill-opacity": ["interpolate", ["linear"], ["zoom"], fadeFrom, HOME_SHADE_OPACITY, fadeTo, 0]
    }
  }, {
    id: HOME_SHADE.outline,
    type: "line",
    source: HOME_SHADE.source,
    maxzoom: fadeTo,
    filter: ["==", ["get", "part"], "outline"],
    layout: { "line-join": "round" },
    paint: {
      "line-color": HOME_OUTLINE_COLOUR,
      "line-width": ["interpolate", ["linear"], ["zoom"], 2, 1.6, 6, 2.4],
      "line-opacity": ["interpolate", ["linear"], ["zoom"], fadeFrom, 0.85, fadeTo, 0]
    }
  }];
}

// the shade sits directly above the place dots, so the layers added over
// them later (dated places, pulotu points) stay above it. the shade has no
// handlers, and every click and hover handler names its own layers, so a
// neighbour's dot under the shade answers as before. fadeIn starts both
// layers transparent and eases them to their curves after one frame
function addHomeShadeLayers(fadeIn = false) {
  if (!homeShadeData || !map.getLayer(LAYERS.places) || map.getLayer(HOME_SHADE.fill)) return;
  if (!map.getSource(HOME_SHADE.source)) {
    map.addSource(HOME_SHADE.source, { type: "geojson", data: homeShadeData, maxzoom: 6 });
  }
  const order = map.getStyle().layers.map((layer) => layer.id);
  const beforeId = order[order.indexOf(LAYERS.places) + 1];
  const layers = homeShadeLayers(homeShadeTone());
  const opacity = { fill: "fill-opacity", line: "line-opacity" };
  layers.forEach((layer) => {
    const key = opacity[layer.type];
    const paint = fadeIn ? { ...layer.paint, [key]: 0, [`${key}-transition`]: { duration: 400, delay: 0 } } : layer.paint;
    map.addLayer({ ...layer, paint }, beforeId);
  });
  if (!fadeIn) return;
  map.once("render", () => layers.forEach((layer) => {
    if (map.getLayer(layer.id)) map.setPaintProperty(layer.id, opacity[layer.type], layer.paint[opacity[layer.type]]);
  }));
}

// the manifest has arrived: find this page's country and draw its shade,
// replacing the first shade drawn from the registry's rectangle
let homeShadeExact = false;
function applyHomeShade(doc) {
  if (!HANDOFF_HOME || !doc || !Array.isArray(doc.regions)) return;
  const exact = homeShadeFeatures(doc.regions.find((r) => r.code === HANDOFF_HOME));
  if (!exact) return;
  homeShadeExact = true;
  homeShadeData = exact;
  const source = map.getSource(HOME_SHADE.source);
  if (source && typeof source.setData === "function") source.setData(homeShadeData);
  else addHomeShadeLayers(true);
}
function addCustomLayers() {
  Object.values(LAYERS).forEach((id) => {
    if (map.getLayer(id)) {
      map.removeLayer(id);
    }
  });
  Object.values(SOURCES).forEach((id) => {
    if (map.getSource(id)) {
      map.removeSource(id);
    }
  });
  [HOME_SHADE.fill, HOME_SHADE.outline].forEach((id) => {
    if (map.getLayer(id)) map.removeLayer(id);
  });
  // the census layers go by their one removal list (the hatches read the
  // census source too), so the source can go after them
  removeCensusLayers();
  // census fill first so the choropleth sits beneath every point layer
  addCensusLayers();
  if (OVERVIEW_ENABLED) {
    addOverviewLayer();
  }
  addPolygonsLayer();
  addBuildingsLayer();
  // a basemap switch drops every custom layer: the rings come back beneath
  // the dots when their mode is in force, and stay unrequested otherwise
  if (possibleRingsWanted()) addPossibleLayers(true);
  addPlacesLayer();
  // the home shade over the dots, once the manifest has named the country
  addHomeShadeLayers();
}

function rebuildCustomLayers() {
  addCustomLayers();
  applyFilters();
  syncPlaceDotEra();
}

function ensureCustomLayers() {
  if (!map.isStyleLoaded()) return;
  if (!map.getLayer(LAYERS.places) && !map.getLayer(LAYERS.overview)) {
    rebuildCustomLayers();
  }
}

map.on("style.load", () => {
  // maplibre 3.6 exposes the stylesheet and live label fade through these
  // internal fields. keep paint transitions on opening at detail zoom.
  // for the overview opening and later styles, restore them after one frame.
  const sheet = map.style?.stylesheet;
  if (sheet && (initialStyleSettled || map.getZoom() < 6)) {
    const transition = sheet.transition;
    sheet.transition = { duration: 0, delay: 0 };
    map.once("render", () => {
      if (transition === undefined) delete sheet.transition;
      else sheet.transition = transition;
    });
  }
  map._fadeDuration = 0;
  map.once("idle", () => {
    if (!initialStyleSettled) {
      map.once("movestart", () => {
        if (map._fadeDuration !== 0) map._fadeDuration = LABEL_FADE_MS;
      });
    }
    map._fadeDuration = initialStyleSettled ? LABEL_FADE_MS : 300;
    initialStyleSettled = true;
  });
  rebuildCustomLayers();
  ensureNearestLine();
});

// the first time the overview source finishes loading its visible tiles, tell
// the data-maps switcher that speculative prefetches may start (they would
// otherwise compete with the overview tiles for bandwidth)
let overviewLoadedAnnounced = false;
map.on("sourcedata", (event) => {
  if (!event || !event.isSourceLoaded || !event.sourceId) return;
  if (!OVERLAY_SOURCES.has(event.sourceId)) return;
  if (!overviewLoadedAnnounced && event.sourceId === SOURCES.overview) {
    overviewLoadedAnnounced = true;
    window.__DATAMAP_OVERVIEW_LOADED__ = true;
    document.dispatchEvent(new CustomEvent("datamap:overview-loaded"));
  }
  map.triggerRepaint();
});

if (!RC.countryCode) void loadPlaceCountryOverrides();

map.on("load", () => {
  initBasemapSelect(contributorMap);
  updateCounts();
  map.once("idle", ensureCustomLayers);
  const firstIdle = new Promise((resolve) => map.once("idle", resolve));
  // census is on by default so the map opens already oriented in the
  // country. its boundary and summary have been loading since script
  // evaluation (see the startup fetch after loadCensusDataInto); load fires
  // after style.load has run addCustomLayers, so the point layers exist and
  // the choropleth inserts beneath them rather than over the dots
  void (async () => {
    if (HAS_CENSUS) await setCensusEnabled(true);
    if (HAS_CENSUS) restoreCompareFromAddress();
    if (HAS_CENSUS) await restoreAreaFromAddress();
    if (HAS_CENSUS) nameReadyCompare();
    // a foreign fix judged before this default enable must still fold the
    // census the default has just switched on
    if (lastFixWasAbroad) foldCensusForAbroad();
    // navigation prefetch starts only after the map's first idle and after
    // the default boundary and summary have completed, so speculative
    // requests never contend with map data
    await firstIdle;
    window.__DATAMAP_FIRST_IDLE__ = true;
    document.dispatchEvent(new CustomEvent("datamap:first-idle"));
  })();
});

function featuresAt(pointOrBox, layerIds) {
  const layers = layerIds.filter((id) => map.getLayer(id));
  return layers.length ? map.queryRenderedFeatures(pointOrBox, { layers }) : [];
}

function historicalPointLayers() {
  return [DATED.layer, DATED.futureLayer, DATED.windowLayer, PULOTU.layer];
}

function handleMapPlaceClick(e) {
  const target = e.originalEvent?.target;
  if (target instanceof Element && target.closest(
    "button, a, input, select, textarea, label, #dock, #counts-wrap, #key-wrap, #census-wrap, #wordmark, #corner-refresh, .maplibregl-ctrl"
  )) return;

  // choosing an area: the press picks the area under it, whatever else is there
  if (areaPick) {
    markTapTaken(e);
    pickAreaAt(e);
    return;
  }
  // a comparison waiting for its second area: the press chooses the area
  // under it, over a dot too, and never opens a place's card
  if (choosingSecondArea()) {
    markTapTaken(e);
    chooseSecondAreaAt(e);
    return;
  }

  // reporting a missing place: the press places the pin and opens its card
  if (reportMode) {
    markTapTaken(e);
    dropReportPin(e.lngLat, "press");
    return;
  }

  // while the census panel is open a press chooses the area under it, even
  // over a dot: the visitor is reading areas
  if (censusPanelOpen && censusState.enabled && !censusLayerOff()) {
    const openArea = featuresAt(e.point, [CENSUS.fill])[0];
    if (openArea) {
      openCensusPopup(openArea, e.lngLat);
      return;
    }
  }

  // dated places and pulotu cultures handle direct hits on their own layers
  if (featuresAt(e.point, historicalPointLayers()).length) return;

  // prefer a direct hit, then search a box around the press: 12 px for a
  // mouse, 20 px for a finger, so a tap at a dot's edge still opens its card
  const padding = COARSE_POINTER ? 20 : 12;
  const bbox = [
    [e.point.x - padding, e.point.y - padding],
    [e.point.x + padding, e.point.y + padding]
  ];
  const placeLayers = [LAYERS.places, LAYERS.overview];
  const direct = featuresAt(e.point, placeLayers);
  const places = direct.length ? direct : featuresAt(bbox, placeLayers);
  if (places.length) {
    placeHover?.remove();
    pinnedLabel?.remove();
    clearPossibleHover();
    const place = places.find((feature) => feature.layer?.id === LAYERS.places) || places[0];
    void handlePlaceFeatureClick(place, e.lngLat);
    return;
  }

  const ring = featuresAt(e.point, [LAYERS.possible])[0] || featuresAt(bbox, [LAYERS.possible])[0];
  if (ring) {
    openPossiblePopup(ring, e.lngLat);
    return;
  }

  const area = censusState.enabled && featuresAt(e.point, [CENSUS.fill])[0];
  if (area) {
    openCensusPopup(area, e.lngLat);
  } else if (!IS_MOBILE && map.getLayer(LAYERS.places) && map.getZoom() >= CONFIG.streetViewMinZoom) {
    showClickHint("Move Closer and Center on a Place");
  }
}

map.on("click", handleMapPlaceClick);
if (powSessionSaved()) map.once("idle", () => powPanel());

const cityChips = document.getElementById("cityChips");
const searchInput = document.getElementById("searchInput");
// a narrow phone shows the field's placeholder in fewer words; its label
// keeps the whole phrase
const SEARCH_PLACEHOLDER_NARROW = "Place, address or tradition";
if (searchInput && typeof window.matchMedia === "function") {
  const narrow = window.matchMedia("(max-width: 420px)");
  const full = searchInput.getAttribute("placeholder");
  const syncPlaceholder = () => searchInput.setAttribute("placeholder", narrow.matches ? SEARCH_PLACEHOLDER_NARROW : full);
  syncPlaceholder();
  if (typeof narrow.addEventListener === "function") narrow.addEventListener("change", syncPlaceholder);
}
const searchButton = document.getElementById("searchButton");
const resetButton = document.getElementById("corner-reset");
const dock = document.getElementById("dock");
const dockToggle = document.getElementById("dock-toggle");
const tileStatus = document.getElementById("tile-status");
const clickHint = document.getElementById("click-hint");
const cornerInfo = document.getElementById("corner-info");
const onboard = document.getElementById("onboard");
const onboardDismiss = document.getElementById("onboard-dismiss");
// what waits for the first-visit card to go: the resume offer is held back
// while the card shows, so the two never stand one over the other, and
// comes once the card is put away, unless a start already chose a place
let afterOnboard = null;
let onboardStartTaken = false;
// per-country dismissal key, so one country's "got it" does not
// silence the card everywhere; the global map overrides via config to
// keep its pre-convergence dismissals (short-circuit leaves countryCode
// unread on a homeless config)
const ONBOARD_STORAGE_KEY = onboardStorageKey(RC);
// quick-jump chips in the search dock (config)
const cityPresets = RC.cityPresets;

function flyTo(coords, zoom) {
  map.flyTo({ center: coords, zoom: zoom || 10, speed: 1.2, curve: 1.4 });
}

function normalizePresetTerm(value) {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, "");
}

function findCityPresetMatch(query) {
  const normalizedQuery = normalizePresetTerm(query);
  if (!normalizedQuery) return null;
  for (const city of cityPresets) {
    const terms = [city.label, city.shortLabel, ...(city.aliases || [])].filter(Boolean);
    for (const term of terms) {
      const normalizedTerm = normalizePresetTerm(term);
      if (normalizedQuery === normalizedTerm || normalizedQuery.startsWith(normalizedTerm)) {
        return city;
      }
    }
  }
  // a misspelt city ("welington") is answered here too, so Enter sends nothing
  return cityPresets.find((city) => [city.label, city.shortLabel, ...(city.aliases || [])].filter(Boolean).some((term) => nearMiss(query, term) && fuzzyFold(query).length >= fuzzyFold(term).length - 1)) || null;
}

buildLater("dock", () => {
  cityPresets.forEach((city) => {
    const chip = document.createElement("button");
    chip.className = "dock-chip";
    chip.textContent = city.shortLabel || city.label;
    chip.addEventListener("click", () => startAtCity(city));
    cityChips.appendChild(chip);
  });
});

if (cityChips) {
  let isDragging = false;
  let dragStartX = 0;
  let dragStartScroll = 0;
  let dragMoved = false;
  let pointerId = null;
  let hasPointerCapture = false;
  const dragThreshold = 6;

  const stopDrag = (event) => {
    if (!isDragging) return;
    isDragging = false;
    cityChips.classList.remove("dragging");
    if (hasPointerCapture && cityChips.releasePointerCapture && pointerId !== null) {
      cityChips.releasePointerCapture(pointerId);
    }
    hasPointerCapture = false;
    pointerId = null;
    if (dragMoved) {
      setTimeout(() => {
        dragMoved = false;
      }, 0);
    }
  };

  cityChips.addEventListener("pointerdown", (event) => {
    if (event.button !== undefined && event.button !== 0) return;
    isDragging = true;
    dragMoved = false;
    pointerId = event.pointerId !== undefined ? event.pointerId : null;
    dragStartX = event.clientX;
    dragStartScroll = cityChips.scrollLeft;
    cityChips.classList.add("dragging");
    hasPointerCapture = false;
  });

  cityChips.addEventListener("pointermove", (event) => {
    if (!isDragging) return;
    const deltaX = event.clientX - dragStartX;
    if (Math.abs(deltaX) > dragThreshold) {
      if (!dragMoved) {
        dragMoved = true;
        if (!hasPointerCapture && cityChips.setPointerCapture && pointerId !== null) {
          cityChips.setPointerCapture(pointerId);
          hasPointerCapture = true;
        }
      }
    }
    cityChips.scrollLeft = dragStartScroll - deltaX;
  });

  cityChips.addEventListener("pointerup", stopDrag);
  cityChips.addEventListener("pointercancel", stopDrag);
  cityChips.addEventListener("pointerleave", stopDrag);

  cityChips.addEventListener("click", (event) => {
    if (!dragMoved) return;
    event.preventDefault();
    event.stopPropagation();
  }, true);
}

resetButton.addEventListener("click", () => {
  map.resetNorth();
});

// compass on demand: the set-north badge appears only when the map is
// rotated off north, on phone and desktop alike (the url hash can
// restore a bearing, so sync on load too)
function syncCompassVisibility() {
  if (!resetButton) return;
  resetButton.classList.toggle("rotated", Math.abs(map.getBearing()) > 0.5);
}
map.on("rotate", syncCompassVisibility);
map.on("rotateend", syncCompassVisibility);
map.on("load", syncCompassVisibility);
syncCompassVisibility();

// one tap back to a clean slate: pin, guide line, popup, search text,
// dock, default view — without dumping the tile cache the way a reload
// would. the blue dot survives; location is the user's own toggle.
const cornerRefresh = document.getElementById("corner-refresh");
function resetSite() {
  endNearMeRequest();
  setSummaryArea(null);
  clearPin();
  if (activePlacePopup) activePlacePopup.remove();
  if (searchInput) searchInput.value = "";
  setDockOpen(false);
  clearFiltersIfAny();
  // one tradition shown alone returns to all of them
  if (traditionFocus) setTraditionFocus(null);
  map.flyTo({ center: CONFIG.center, zoom: CONFIG.initialZoom, bearing: 0, pitch: 0, speed: 1.6 });
  clearDragTransforms(); // reset also snaps any dragged pills back home
  // reset restores the whole initial state (jb 2026-07-16): any travel
  // offer drops at once (not at the flight's end) and the census layer
  // returns if it was toggled off. the toggle renders only where the
  // offer engine is armed — an unarmed pill stays the panel trigger
  handoffTapTarget = null;
  if (handoffRegions) setOffer(HANDOFF_HOME && HAS_CENSUS ? "toggle" : "resting", null);
  if (!censusState.enabled) void setCensusEnabled(true);
  // resurface the onboarding card (jb 2026-07-09): reset is how a visitor
  // recovers the how-to and the about-this-map link after dismissing it
  showOnboard();
  resetPageZoom();
  showClickHint("Map reset");
}
// while the page is pinch-zoomed the button is "Reset zoom": one tap
// returns the page scale to 1 and leaves open whatever the visitor was
// reading; the whole reset applies only at the page's own scale
function pageZoomed() {
  const vv = window.visualViewport;
  return Boolean(vv) && vv.scale > PAGE_ZOOMED_SCALE;
}
const PAGE_ZOOMED_SCALE = 1.02;
if (cornerRefresh) cornerRefresh.addEventListener("click", (event) => {
  if (pageZoomed()) {
    event.stopPropagation();
    resetPageZoom();
    return;
  }
  resetSite();
});

// page pinch-zoom is distinct from the map's own zoom: it scales the
// layout viewport, stranding the fixed chrome outside the visible area
// with no obvious way back (jb 2026-07-17). two recoveries: the reset
// button follows the visible corner while the page is zoomed, and reset
// itself re-clamps the page scale to 1 by briefly pinning the viewport
// meta — then restores it, so pinch zoom (an accessibility affordance)
// stays available.
function resetPageZoom() {
  const vv = window.visualViewport;
  if (!vv || vv.scale <= 1.02) return;
  const meta = document.querySelector('meta[name="viewport"]');
  if (!meta) return;
  const original = meta.getAttribute("content");
  const pinned = "width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no";
  // a width the page does not ask for makes chromium work the viewport out
  // afresh at scale 1; two frames on, the pinned scale holds it there for
  // safari, then the page's own setting returns
  const width = (document.documentElement.clientWidth || window.innerWidth) + 1;
  meta.setAttribute("content", `width=${width}, initial-scale=1.0, maximum-scale=1.0`);
  const settle = typeof requestAnimationFrame === "function" ? requestAnimationFrame : (fn) => window.setTimeout(fn, 16);
  settle(() => settle(() => {
    meta.setAttribute("content", pinned);
    window.setTimeout(() => meta.setAttribute("content", original), 300);
  }));
  window.scrollTo(0, 0);
}
if (window.visualViewport && cornerRefresh) {
  const vv = window.visualViewport;
  let followRaf = 0;
  // while zoomed the root carries "page-zoomed": the button stays in sight
  // above every sheet and card, reads "Reset zoom", and is drawn at the
  // screen's own size (scaled back by the zoom) in the visible corner
  const label = document.createElement("span");
  label.className = "reset-zoom-label";
  label.textContent = "Reset zoom";
  cornerRefresh.appendChild(label);
  const followViewport = () => {
    followRaf = 0;
    const zoomed = vv.scale > PAGE_ZOOMED_SCALE;
    const was = document.documentElement.classList.contains("page-zoomed");
    document.documentElement.classList.toggle("page-zoomed", zoomed);
    if (zoomed !== was) {
      const words = zoomed ? "Reset zoom" : "Reset map";
      cornerRefresh.setAttribute("aria-label", words);
      cornerRefresh.title = words;
    }
    if (zoomed) {
      const inset = 10 / vv.scale;
      cornerRefresh.style.transform = `scale(${1 / vv.scale})`;
      cornerRefresh.style.left = (vv.offsetLeft + inset) + "px";
      cornerRefresh.style.top = (vv.offsetTop + vv.height - cornerRefresh.offsetHeight - inset) + "px";
      cornerRefresh.style.right = "auto";
      cornerRefresh.style.bottom = "auto";
    } else {
      cornerRefresh.style.transform = "";
      cornerRefresh.style.left = "";
      cornerRefresh.style.top = "";
      cornerRefresh.style.right = "";
      cornerRefresh.style.bottom = "";
    }
  };
  const queueFollow = () => { if (!followRaf) followRaf = requestAnimationFrame(followViewport); };
  vv.addEventListener("resize", queueFollow);
  vv.addEventListener("scroll", queueFollow);
}

// draggable floating pills: mouse, pen and touch (the pill chrome carries
// touch-action: none, so a touch drag reaches us instead of being claimed by
// the browser; the flanks around the pills still pan the map). the wrap
// carries the inline transform so its drop-down panel travels with it. a
// start threshold (4px mouse/pen, 10px touch) keeps a tap a click; past it
// the gesture is a drag and its trailing click is swallowed so the pill
// never toggles on release. a touch drop glides to the nearest screen edge
// (free placement strands pills over the map centre on phones); mouse and
// pen keep free placement. double-tapping a displaced pill sends just that
// pill home without resetting the rest of the map.
// the search dock joins the drag roster (jb 2026-07-17): its input and
// selects never start drags, and the width-only resize guard keeps the
// phone keyboard from snapping a moved dock home
const DRAG_SELECTORS = ["#census-wrap", "#key-wrap", "#wordmark", "#dock"];
const DRAG_MARGIN = 8; // keep dragged boxes at least this far inside the viewport

// snap every pill home by dropping its inline transform (reset + resize)
function clearDragTransforms() {
  DRAG_SELECTORS.forEach((sel) => {
    const el = document.querySelector(sel);
    if (el) { el.style.transition = ""; el.style.transform = ""; }
  });
}

// one teaching toast per session, shown on the first press-and-hold of a
// pill; a completed drag also marks it seen — that user needs no teaching
const PILL_HINT_KEY = "pow-pill-drag-hint";
function pillHintPending() {
  try { return !sessionStorage.getItem(PILL_HINT_KEY); } catch (_) { return false; }
}
function markPillHintSeen() {
  try { sessionStorage.setItem(PILL_HINT_KEY, "1"); } catch (_) { /* private mode */ }
}

// ease an inline-transform change, then drop the transition so the next
// live drag stays 1:1 (pointermove writes transforms directly)
function glideTo(el, transform) {
  el.style.transition = "transform 220ms ease";
  el.style.transform = transform;
  setTimeout(() => { el.style.transition = ""; }, 260);
}

// wire one wrap for pointer dragging; closes over its own gesture state
function makeDraggable(el) {
  if (!el) return;
  let startX = 0, startY = 0, baseX = 0, baseY = 0;
  let layoutLeft = 0, layoutTop = 0, boxW = 0, boxH = 0;
  let pointerId = null, captureEl = null;
  let dragging = false, moved = false, suppressClick = false;
  let dragThreshold = 4;
  let touchDrag = false;
  let holdTimer = null;
  let lastTapAt = 0, lastTapX = 0, lastTapY = 0;

  // read the offset already applied so a second drag continues from there
  const readOffset = () => {
    const m = /translate\(([-\d.]+)px,\s*([-\d.]+)px\)/.exec(el.style.transform || "");
    return m ? { x: parseFloat(m[1]), y: parseFloat(m[2]) } : { x: 0, y: 0 };
  };

  const clearHoldTimer = () => {
    if (holdTimer) clearTimeout(holdTimer);
    holdTimer = null;
  };

  // after a touch drop, glide along one axis to the nearest screen edge;
  // the layout values captured at pointerdown make this transform-agnostic
  const snapToNearestEdge = () => {
    const off = readOffset();
    const left = layoutLeft + off.x, top = layoutTop + off.y;
    const dLeft = left - DRAG_MARGIN;
    const dRight = window.innerWidth - DRAG_MARGIN - boxW - left;
    const dTop = top - DRAG_MARGIN;
    const dBottom = window.innerHeight - DRAG_MARGIN - boxH - top;
    let nx = off.x, ny = off.y;
    const nearest = Math.min(dLeft, dRight, dTop, dBottom);
    if (nearest === dLeft) nx = DRAG_MARGIN - layoutLeft;
    else if (nearest === dRight) nx = window.innerWidth - DRAG_MARGIN - boxW - layoutLeft;
    else if (nearest === dTop) ny = DRAG_MARGIN - layoutTop;
    else ny = window.innerHeight - DRAG_MARGIN - boxH - layoutTop;
    glideTo(el, `translate(${nx}px, ${ny}px)`);
  };

  el.addEventListener("pointerdown", (e) => {
    if (e.button !== 0) return;
    const t = e.target;
    if (!(t instanceof Element)) return;
    // native selects/inputs open on mousedown, so never drag from them
    if (t.closest("select, input")) return;
    // the key list scrolls on phones: a touch there scrolls, never drags
    // (the key still moves by its pill; mouse drags keep working anywhere)
    if (e.pointerType === "touch" && t.closest("#counts")) return;
    // a drag must track the pointer 1:1, never ease after a snap
    el.style.transition = "";
    touchDrag = e.pointerType === "touch";
    // finger jitter overshoots the mouse threshold, so touch gets more slack
    dragThreshold = touchDrag ? 10 : 4;
    const off = readOffset();
    const rect = el.getBoundingClientRect();
    // layout position with zero transform, so clamping is transform-agnostic
    layoutLeft = rect.left - off.x;
    layoutTop = rect.top - off.y;
    boxW = rect.width; boxH = rect.height;
    baseX = off.x; baseY = off.y;
    startX = e.clientX; startY = e.clientY;
    dragging = true; moved = false; suppressClick = false;
    pointerId = e.pointerId;
    // capture on the hit element (it has pointer-events; the wrap may not)
    captureEl = t;
    try { t.setPointerCapture(e.pointerId); } catch (_) { /* capture unsupported */ }
    if (pillHintPending()) {
      clearHoldTimer();
      holdTimer = setTimeout(() => {
        holdTimer = null;
        if (!dragging || moved) return;
        markPillHintSeen();
        showClickHint("Drag to move — double-tap sends it home", { durationMs: 2600 });
      }, 450);
    }
  });

  el.addEventListener("pointermove", (e) => {
    if (!dragging || e.pointerId !== pointerId) return;
    const dx = e.clientX - startX, dy = e.clientY - startY;
    if (!moved && Math.hypot(dx, dy) < dragThreshold) return; // under threshold: still a click
    if (!moved) {
      moved = true;
      clearHoldTimer();
      markPillHintSeen();
    }
    let nx = baseX + dx, ny = baseY + dy;
    nx = Math.min(Math.max(nx, DRAG_MARGIN - layoutLeft), window.innerWidth - DRAG_MARGIN - boxW - layoutLeft);
    ny = Math.min(Math.max(ny, DRAG_MARGIN - layoutTop), window.innerHeight - DRAG_MARGIN - boxH - layoutTop);
    el.style.transform = `translate(${nx}px, ${ny}px)`;
  });

  const endDrag = (e) => {
    if (!dragging || e.pointerId !== pointerId) return;
    dragging = false;
    clearHoldTimer();
    if (captureEl) { try { captureEl.releasePointerCapture(pointerId); } catch (_) { /* already released */ } }
    captureEl = null;
    if (moved) {
      suppressClick = true; // a real drag: swallow the click it fires
      // a mouse drag fires its trailing click at once, but a touch or pen
      // drag fires none at all — disarm shortly after, or the stale flag
      // would swallow the next legitimate tap on the pill
      setTimeout(() => { suppressClick = false; }, 150);
      // a cancelled pointer keeps the pill where the gesture left it
      if (touchDrag && e.type === "pointerup") snapToNearestEdge();
      return;
    }
    if (e.type !== "pointerup") return;
    // double-tap on a displaced pill sends just that pill home; the taps
    // still toggle the pill's panel twice, which nets to no change
    const now = Date.now();
    if (el.style.transform && now - lastTapAt < 350 &&
        Math.hypot(e.clientX - lastTapX, e.clientY - lastTapY) < 30) {
      glideTo(el, "");
      lastTapAt = 0;
    } else {
      lastTapAt = now; lastTapX = e.clientX; lastTapY = e.clientY;
    }
  };
  el.addEventListener("pointerup", endDrag);
  el.addEventListener("pointercancel", endDrag);

  // capture-phase so the click dies before any inner button/link handler runs
  el.addEventListener("click", (e) => {
    if (!suppressClick) return;
    suppressClick = false;
    e.stopPropagation();
    e.preventDefault();
  }, true);
}

DRAG_SELECTORS.forEach((sel) => makeDraggable(document.querySelector(sel)));
// a resize can strand a dragged pill off-screen, so snap them all home —
// but only when the width changes (rotation, a real window resize): on
// phones the on-screen keyboard fires a height-only resize, and opening
// search must not discard the user's arrangement
let lastViewportWidth = window.innerWidth;
window.addEventListener("resize", () => {
  if (window.innerWidth === lastViewportWidth) return;
  lastViewportWidth = window.innerWidth;
  clearDragTransforms();
});

let clickHintTimer = null;
function showClickHint(message, options = {}) {
  if (!clickHint) return;
  clickHint.textContent = message;
  clickHint.classList.add("visible");
  if (clickHintTimer) clearTimeout(clickHintTimer);
  if (options.sticky) return;
  const durationMs = options.durationMs || 1600;
  clickHintTimer = setTimeout(hideClickHint, durationMs);
}

// a faded message leaves no text behind for a screen reader or a later
// check to find; the text clears once the fade has run
function hideClickHint() {
  if (!clickHint) return;
  if (clickHintTimer) clearTimeout(clickHintTimer);
  clickHint.classList.remove("visible");
  clickHintTimer = setTimeout(() => {
    clickHintTimer = null;
    if (!clickHint.classList.contains("visible")) clickHint.textContent = "";
  }, 350);
}


// one card at a time (ui suggestions item 1, accepted 2026-11-03): while
// the onboarding card shows, the census panel stays folded to its bar, and
// the card's dismissal is remembered per country across visits
// (localStorage; it was per session). reset still resurfaces the card
function showOnboard() {
  if (!onboard) return;
  onboard.classList.add("visible");
  foldCensusForOnboard();
  // on a phone the card stands over the credits' corner: they fold to
  // their disc, which shows again once the card goes
  if (IS_MOBILE) foldCredits();
}

function hideOnboard(persist) {
  if (!onboard) return;
  const wasVisible = onboard.classList.contains("visible");
  onboard.classList.remove("visible");
  if (wasVisible) restoreCensusAfterOnboard();
  if (wasVisible && afterOnboard) {
    const next = afterOnboard;
    afterOnboard = null;
    if (!onboardStartTaken) next();
  }
  if (!persist) return;
  try {
    localStorage.setItem(ONBOARD_STORAGE_KEY, "1");
  } catch (error) {
    // Ignore storage failures (private mode, etc).
  }
}

function shouldShowOnboard() {
  try {
    return !localStorage.getItem(ONBOARD_STORAGE_KEY);
  } catch (error) {
    return true;
  }
}

function syncInfoPosition() {
  if (!cornerInfo) return;
  cornerInfo.style.top = "";
  cornerInfo.style.bottom = "";
}

// escape still dismisses the onboarding card (this lived in the old
// info-menu wiring; the menu is gone, the behaviour stays)
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape") hideOnboard(false);
});
// on a phone a sheet and the first-visit card never stand one over the
// other: a sheet that opens (the summary, the list, search, a card, the
// pair, a comparison, the countries, Contribute or the census panel) puts
// the card away for this visit, marking nothing as seen and no start as
// used
if (onboard && IS_MOBILE && typeof MutationObserver === "function") {
  const SHEET_PANELS = ["contribute-panel", "census-panel"];
  const sheetOpen = () => document.body.matches(".summary-open, .places-open, .dock-open, .card-open, .compare-open, .pair-open, .countries-open") ||
    SHEET_PANELS.some((id) => {
      const el = document.getElementById(id);
      return Boolean(el) && !el.hidden && el.getClientRects().length > 0;
    });
  const putAway = () => {
    if (onboard.classList.contains("visible") && sheetOpen()) hideOnboard(false);
  };
  const watch = new MutationObserver(putAway);
  watch.observe(document.body, { attributes: true, attributeFilter: ["class"] });
  const watchPanels = () => SHEET_PANELS.forEach((id) => {
    const el = document.getElementById(id);
    if (el && !el.dataset.onboardWatched) {
      el.dataset.onboardWatched = "1";
      watch.observe(el, { attributes: true, attributeFilter: ["hidden"] });
    }
  });
  watchPanels();
  map.once("load", watchPanels);
}

if (onboard) {
  // the page painted the card before the map library arrived; it stays put.
  // every census panel opens folded, so there is nothing for it to fold yet
  if (shouldShowOnboard()) onboard.classList.add("visible");
  const startMenu = document.getElementById("start-menu");
  const choices = document.getElementById("start-choices");
  if (startMenu && choices) {
    function expand(open) {
      choices.hidden = !open;
      startMenu.setAttribute("aria-expanded", String(open));
      startMenu.lastElementChild.textContent = open ? "−" : "＋";
    }
    startMenu.addEventListener("click", () => expand(choices.hidden));
    onboard.addEventListener("keydown", (event) => {
      if (event.key !== "Escape" || choices.hidden) return;
      event.stopPropagation();
      expand(false);
      startMenu.focus();
    });
  }
  if (onboardDismiss) {
    onboardDismiss.addEventListener("click", () => {
      hideOnboard(true);
    });
  }
}
// on a phone the first-visit card stands over the credits' corner: while it
// shows, the credits fold to their disc, which shows again once it goes
if (onboard && IS_MOBILE && onboard.classList.contains("visible")) {
  const foldUnderCard = () => {
    if (onboard.classList.contains("visible")) foldCredits();
  };
  foldUnderCard();
  map.once("load", foldUnderCard);
  map.once("idle", foldUnderCard);
}

function syncDockToggleLabel(isOpen) {
  if (!dockToggle) return;
  // the long label overflows the phone row; the icon shows in the phone
  // bar only
  const label = isOpen ? "Close" : (IS_MOBILE ? "Search" : "Search & Filters");
  dockToggle.innerHTML = `${isOpen ? CLOSE_ICON : SEARCH_ICON}<span class="bar-label">${label}</span>`;
}

function dockIsOpen() {
  return Boolean(dock) && dock.style.display !== "none";
}
// single open/close path shared by the toggle, the panel ×, escape, and
// reset. filters survive close: filtering is the analytical act here,
// and closing the panel is how you look at the result. the indicator
// chip beside the toggle keeps closed-panel filters visible (and one
// tap clears them), so persistence carries no invisible state.
function setDockOpen(open) {
  if (!dock) return;
  if (open) {
    buildNow("dock");
    buildNow("filters");
  }
  // one sheet at a time above a phone's bar: the dock replaces the list of
  // places or the correct-or-add panel
  if (open && IS_MOBILE) {
    // the summary, the pair, a comparison, the list, the correct-or-add
    // panel and the country list give way, by the one rule the panels share
    claimPanelSide("dock");
    if (timeState.on) setTimeOn(false, null, { quiet: true });
    if (activePlacePopup) activePlacePopup.remove();
  }
  dock.style.display = open ? "flex" : "none";
  document.body.classList.toggle("dock-open", Boolean(open));
  const filtersWrap = document.getElementById("dock-filters");
  if (!open) {
    if (searchInput) searchInput.blur();
    if (filtersWrap) filtersWrap.hidden = true;
  } else if (filtersWrap && filtersOffCount() > 0) {
    // reopen with active filters in view, spare otherwise
    filtersWrap.hidden = false;
  }
  syncFiltersToggleLabel();
  syncDockToggleLabel(open);
  requestAnimationFrame(syncInfoPosition);
}
if (dockToggle) {
  if (dock) {
    dock.style.display = "none";
    syncDockToggleLabel(false);
  }
  dockToggle.addEventListener("click", () => setDockOpen(!dockIsOpen()));
}
const dockClose = document.getElementById("dock-close");
if (dockClose) dockClose.addEventListener("click", () => setDockOpen(false));
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && dockIsOpen()) setDockOpen(false);
});

window.addEventListener("resize", () => {
  requestAnimationFrame(() => {
    syncInfoPosition();
    map.resize();
    updateCounts();
  });
});

const GEOCODE_FAILED = "failed";
// each address service is given 5 s, its answer read in full within them
const LOOKUP_TIMEOUT_MS = 5000;
// a json answer within the time given, or GEOCODE_FAILED: the timer runs
// until the body is read, and the caller's own signal (Cancel) still stops it
async function fetchJsonWithin(url, options = {}, timeoutMs = LOOKUP_TIMEOUT_MS) {
  if (typeof AbortController === "undefined") {
    const response = await fetch(url, options);
    return response.ok ? response.json() : GEOCODE_FAILED;
  }
  const controller = new AbortController();
  const outer = options.signal;
  const stop = () => controller.abort();
  if (outer) {
    if (outer.aborted) controller.abort();
    else outer.addEventListener("abort", stop, { once: true });
  }
  const timer = setTimeout(stop, timeoutMs);
  try {
    const response = await fetch(url, { ...options, signal: controller.signal });
    if (!response.ok) return GEOCODE_FAILED;
    return await response.json();
  } catch (err) {
    return GEOCODE_FAILED;
  } finally {
    clearTimeout(timer);
    if (outer) outer.removeEventListener("abort", stop);
  }
}

// ---- search candidates -------------------------------------------------------
// one field. after three characters, and again on submit, up to five labelled
// candidates: a tradition or denomination word as a filter, place names
// among the loaded place tiles, then addresses and areas from photon (whose
// usage policy allows lookups as the visitor types). nominatim, whose policy
// does not, is asked only on submit and only when photon finds nothing or
// cannot be reached. each lookup is biased to the map's centre rounded to one
// decimal (about 10 km), never the visitor's own position
const SEARCH_MIN_CHARS = 3;
const SEARCH_LIMIT = 5;
const SEARCH_DEBOUNCE_MS = 350;
// text compared without case or accents ("Māori" finds "maori")
function searchFold(text) {
  return String(text || "").normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim();
}
// the same, with "saint" and "st." read as "st" and punctuation as space, for
// matching a misspelt name
function fuzzyFold(text) {
  return searchFold(text).replace(/[’'.,()-]+/g, " ").replace(/\bsaint\b/g, "st").replace(/\bste\b/g, "st").replace(/\s+/g, " ").trim();
}
// the edit distance between two strings, counting a swap of neighbours as
// one edit; it stops early once past max
function editDistance(a, b, max = 3) {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev2 = null;
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i += 1) {
    const row = [i];
    let best = i;
    for (let j = 1; j <= b.length; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let v = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + cost);
      if (prev2 && i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, prev2[j - 2] + 1);
      row.push(v);
      if (v < best) best = v;
    }
    if (best > max) return max + 1;
    prev2 = prev;
    prev = row;
  }
  return prev[b.length];
}
// whether typed text is a near miss for a name: within one edit for five to
// eight letters, two from nine, against the whole name or its opening; text
// under five letters must match exactly
function nearMiss(query, name) {
  const q = fuzzyFold(query);
  const n = fuzzyFold(name);
  if (q.length < 5 || !n) return false;
  const allowed = q.length >= 9 ? 2 : 1;
  if (editDistance(q, n, allowed) <= allowed) return true;
  // the opening of the name, a letter either way, for text still being typed
  for (const len of [q.length - 1, q.length, q.length + 1]) {
    if (len > 0 && len < n.length && editDistance(q, n.slice(0, len), allowed) <= allowed) return true;
  }
  // a word of the name ("jospeh" in "st joseph's church")
  return n.split(" ").some((word) => word.length >= 5 && editDistance(q, word, allowed) <= allowed);
}
// the kind of a geocoded result in a word, from photon's type or osm tags
const GEOCODE_KIND_WORDS = {
  house: "Address", building: "Address", street: "Street", road: "Street",
  locality: "Locality", district: "Suburb", suburb: "Suburb", neighbourhood: "Suburb",
  city: "City", town: "Town", village: "Village", hamlet: "Village",
  county: "District", state: "Region", country: "Country"
};
function geocodeKindWord(type, osmKey, osmValue) {
  const t = String(type || "").toLowerCase();
  const value = String(osmValue || "").toLowerCase();
  if (osmKey === "place" && GEOCODE_KIND_WORDS[value]) return GEOCODE_KIND_WORDS[value];
  if (t && t !== "other" && GEOCODE_KIND_WORDS[t]) return GEOCODE_KIND_WORDS[t];
  if (osmKey === "highway") return "Street";
  if (osmKey === "building") return "Address";
  return value ? tagWords(value) : "Place";
}
// the camera zoom a candidate of each kind opens at
function geocodeZoom(kind) {
  if (kind === "Address") return 17;
  if (kind === "Street") return 16;
  if (kind === "Suburb" || kind === "Locality" || kind === "Village") return 14;
  if (kind === "City" || kind === "Town") return 12;
  if (kind === "District") return 10;
  if (kind === "Region") return 8;
  if (kind === "Country") return 5;
  return 15;
}
// a geocoded result as a candidate: its name, a label of kind, locality and
// country, and the name the list's heading uses ("Cuba Street, Te Aro,
// Wellington"). parts is { name, housenumber, street, district, locality,
// city, county, state, country, type, osmKey, osmValue, lng, lat, source }
function geocodeCandidate(parts) {
  const p = parts || {};
  const street = [p.housenumber, p.street].filter(Boolean).join(" ");
  const name = String(p.name || street || p.locality || p.city || "").trim();
  if (!name || !Number.isFinite(p.lng) || !Number.isFinite(p.lat)) return null;
  const kind = geocodeKindWord(p.type, p.osmKey, p.osmValue);
  const seen = new Set([searchFold(name)]);
  const place = [];
  [p.district || p.locality, p.city || p.county].forEach((part) => {
    const text = String(part || "").trim();
    if (!text || seen.has(searchFold(text))) return;
    seen.add(searchFold(text));
    place.push(text);
  });
  const detailParts = [...place];
  const country = String(p.country || "").trim();
  if (country && !seen.has(searchFold(country))) detailParts.push(country);
  return {
    kind: "address",
    label: name,
    detail: [kind, detailParts.join(", ")].filter(Boolean).join(" · "),
    heading: [name, ...place].join(", "),
    coords: [p.lng, p.lat],
    zoom: geocodeZoom(kind),
    areaKind: kind,
    extent: Array.isArray(p.extent) && p.extent.length === 4 && p.extent.every(Number.isFinite) ? p.extent : null,
    source: p.source || ""
  };
}
// a photon feature's parts
function photonParts(feature) {
  const props = (feature && feature.properties) || {};
  const coords = feature && feature.geometry && feature.geometry.coordinates;
  return {
    name: props.name, housenumber: props.housenumber, street: props.street,
    district: props.district, locality: props.locality, city: props.city || props.town || props.village,
    county: props.county, state: props.state, country: props.country,
    countryCode: String(props.countrycode || "").toLowerCase(),
    type: props.type, osmKey: props.osm_key, osmValue: props.osm_value,
    // photon's extent is [west, north, east, south]; parts keep [west, south, east, north]
    extent: Array.isArray(props.extent) && props.extent.length === 4 ? [Number(props.extent[0]), Number(props.extent[3]), Number(props.extent[2]), Number(props.extent[1])] : null,
    lng: coords ? Number(coords[0]) : NaN, lat: coords ? Number(coords[1]) : NaN, source: "photon"
  };
}
// a nominatim (jsonv2, addressdetails) result's parts
function nominatimParts(result) {
  const r = result || {};
  const a = r.address || {};
  return {
    name: r.name, housenumber: a.house_number, street: a.road,
    district: a.suburb || a.neighbourhood || a.city_district, locality: a.hamlet,
    city: a.city || a.town || a.village, county: a.county, state: a.state, country: a.country,
    countryCode: String(a.country_code || "").toLowerCase(),
    type: r.addresstype || r.type, osmKey: r.category || r.class, osmValue: r.type,
    // nominatim's boundingbox is [south, north, west, east] as strings
    extent: Array.isArray(r.boundingbox) && r.boundingbox.length === 4 ? [Number(r.boundingbox[2]), Number(r.boundingbox[0]), Number(r.boundingbox[3]), Number(r.boundingbox[1])] : null,
    lng: Number(r.lon), lat: Number(r.lat), source: "nominatim"
  };
}
// candidates from geocoded parts: the page's own country first, then the
// rest, each once by its name and label
// the page's own country first, then what lies in the view (bounds is
// [west, south, east, north]) or within 2,000 km of its centre, then the
// rest, each group in the service's own order
function geocodeCandidates(partsList, countryCode, view = null) {
  const home = String(countryCode || "").toLowerCase();
  const nearness = (parts) => {
    if (!view) return 0;
    const b = view.bounds;
    const lng = parts.lng;
    const inside = b && parts.lat >= b[1] && parts.lat <= b[3] && (b[0] <= b[2] ? lng >= b[0] && lng <= b[2] : lng >= b[0] || lng <= b[2]);
    if (inside) return 2;
    return view.centre && haversineMetres(view.centre, [parts.lng, parts.lat]) <= 2000000 ? 1 : 0;
  };
  const ranked = (partsList || []).map((parts, index) => ({ parts, index, near: nearness(parts) }))
    .sort((a, b) => (home ? (b.parts.countryCode === home) - (a.parts.countryCode === home) : 0) || b.near - a.near || a.index - b.index);
  const seen = new Set();
  const out = [];
  ranked.forEach(({ parts }) => {
    const candidate = geocodeCandidate(parts);
    if (!candidate) return;
    const key = `${searchFold(candidate.label)}|${searchFold(candidate.detail)}`;
    if (seen.has(key)) return;
    seen.add(key);
    out.push(candidate);
  });
  return out;
}
// place names among the loaded place tiles: a name that starts with the text
// first, then one that contains it, nearer the centre first. items are
// { key, props, coords, feature }; distance is a function of two points
function placeNameCandidates(query, items, centre, distance, limit) {
  const q = searchFold(query);
  // kanji, kana and hangul: one character can be a whole word
  if (q.length < SEARCH_MIN_CHARS && !/[\u3040-\u30ff\u3400-\u9fff\uf900-\ufaff\uac00-\ud7af]/.test(q)) return [];
  const seen = new Set();
  const found = [];
  (items || []).forEach((item) => {
    if (!item || !item.coords || seen.has(item.key)) return;
    const props = item.props || {};
    const raw = [props.name, props["name:en"], props.name_en].filter(Boolean);
    const names = raw.map(searchFold).filter(Boolean);
    const starts = names.some((n) => n.startsWith(q) || n.includes(` ${q}`));
    const holds = starts || names.some((n) => n.includes(q));
    // a misspelt name ("st jospeh") ranks after every exact match
    const near = !holds && raw.some((n) => nearMiss(query, n));
    if (!holds && !near) return;
    seen.add(item.key);
    found.push({ item, rank: starts ? 0 : holds ? 1 : 2, metres: centre ? distance(centre, item.coords) : 0 });
  });
  found.sort((a, b) => a.rank - b.rank || a.metres - b.metres);
  return found.slice(0, limit).map(({ item }) => {
    const props = item.props || {};
    return {
      kind: "place",
      label: placeDisplayName(props),
      // a name in another script carries its english name under it
      labelEn: placeTitles(props).subtitle,
      detail: `Mapped place · ${traditionWords(props.religion, countLabels)}`,
      coords: item.coords,
      feature: item.feature,
      key: item.key
    };
  });
}
// the five shown: a filter word first, then places, then addresses, with
// at least two places left for addresses when both are found
function mergeSearchCandidates(filter, places, rawAddresses, limit = SEARCH_LIMIT) {
  // a mapped place found again as an address (the same name within 500 m)
  // shows once, as the mapped place
  const addresses = rawAddresses.filter((a) => !places.some((p) =>
    searchFold(p.label) === searchFold(a.label) && p.coords && a.coords && haversineMetres(p.coords, a.coords) <= 500));
  const out = filter ? [filter] : [];
  const room = limit - out.length;
  const addressRoom = Math.min(addresses.length, Math.max(2, room - places.length));
  const placeRoom = Math.max(0, room - addressRoom);
  out.push(...places.slice(0, placeRoom));
  out.push(...addresses.slice(0, limit - out.length));
  return out.slice(0, limit);
}
// the map's centre rounded to one decimal, from the view the visitor last
// chose by hand while a located view is showing
function searchBias() {
  const centre = handChosenCentre();
  if (!centre) return null;
  return { lng: Math.round(normaliseLng(centre[0]) * 10) / 10, lat: Math.round(centre[1] * 10) / 10 };
}
async function photonLookup(query, signal) {
  const bias = searchBias();
  const biasParams = bias ? `&lat=${bias.lat}&lon=${bias.lng}` : "";
  const url = `https://photon.komoot.io/api/?q=${encodeURIComponent(query)}&limit=8${biasParams}`;
  try {
    const payload = await fetchJsonWithin(url, { headers: { "Accept": "application/json" }, signal });
    if (payload === GEOCODE_FAILED) return GEOCODE_FAILED;
    return ((payload && payload.features) || []).map(photonParts);
  } catch (error) {
    return GEOCODE_FAILED;
  }
}
async function nominatimLookup(query, signal) {
  const emailParam = NOMINATIM_EMAIL ? `&email=${encodeURIComponent(NOMINATIM_EMAIL)}` : "";
  const nominatimCountry = RC.geocode && RC.geocode.country ? `&countrycodes=${RC.geocode.country}` : "";
  const bias = searchBias();
  // a viewbox of about half a degree round the rounded centre prefers, but
  // does not require, results near the view
  const viewbox = bias ? `&viewbox=${bias.lng - 0.5},${bias.lat + 0.5},${bias.lng + 0.5},${bias.lat - 0.5}` : "";
  const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&limit=5&addressdetails=1${nominatimCountry}${viewbox}&q=${encodeURIComponent(query)}${emailParam}`;
  try {
    const results = await fetchJsonWithin(url, { headers: { "Accept": "application/json" }, signal });
    if (results === GEOCODE_FAILED) return GEOCODE_FAILED;
    return (Array.isArray(results) ? results : []).map(nominatimParts);
  } catch (error) {
    return GEOCODE_FAILED;
  }
}

// typing a tradition, a denomination or a kind of place of worship into the
// search box ("Hindu temple", "Catholic church", "Baha'i", "Quaker",
// "temple") expresses a filter, not an address: it is read on this device
// and never sent to an address service. a query with any other word in it
// ("Church Street") is an address
//
// a query folded to plain words: accents and apostrophes dropped, anything
// else that is not a letter or digit a space ("Bahá'í" and "Baha'i" are
// "bahai")
function searchWordsFold(text) {
  return String(text === undefined || text === null ? "" : text).normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "").toLowerCase()
    .replace(/['\u2018\u2019\u02bc`]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
}
// the words of a query that carry meaning: "of" and "the" are dropped, so
// "Church of the Nazarene" is "church nazarene" on both sides
function searchWordTokens(text) {
  const stop = ["the", "of", "a", "an", "and"];
  const folded = searchWordsFold(text);
  return folded ? folded.split(" ").filter((t) => !stop.includes(t)) : [];
}
// the vocabulary: folded phrase → { kind, target }. kind is "denomination",
// "tradition" or "venue"; a target names what the map shows ({ kind:
// "religion" | "bucket" | "other-christian" | "other" | "all", ... }) and
// the tradition it belongs to (religion), so words that disagree can be told
// apart. groups: [{ kind, target, words: [...] }], later groups never
// replace a phrase an earlier one gave
function searchVocabulary(groups) {
  const vocab = new Map();
  (groups || []).forEach((group) => {
    (group.words || []).forEach((word) => {
      const phrase = searchWordTokens(word).join(" ");
      if (phrase && !vocab.has(phrase)) vocab.set(phrase, { kind: group.kind, target: group.target });
    });
  });
  return vocab;
}
// a plural read as its singular: "churches", "mosques", "Quakers"
function searchSingular(word) {
  if (/(ch|sh|ss|x)es$/.test(word)) return word.slice(0, -2);
  if (/[^s]s$/.test(word) && word.length > 3) return word.slice(0, -1);
  return word;
}
// a query to its filter target, or null for an address. every word must be
// one the vocabulary knows; a denomination outranks a tradition, which
// outranks a kind of place, except where a place's own tradition disagrees
// ("Orthodox synagogue" is Jewish). while typing (prefix), the last word may
// be the start of a known one, and a short last word after known words
// waits for more letters rather than going out
function searchWordsTarget(query, vocab, opts = {}) {
  const tokens = searchWordTokens(query);
  if (!tokens.length || !vocab || !vocab.size) return null;
  const minChars = opts.minChars || 3;
  let longest = 1;
  vocab.forEach((value, phrase) => { longest = Math.max(longest, phrase.split(" ").length); });
  const found = [];
  let i = 0;
  while (i < tokens.length) {
    let hit = null;
    for (let n = Math.min(longest, tokens.length - i); n >= 1 && !hit; n -= 1) {
      const words = tokens.slice(i, i + n);
      const exact = vocab.get(words.join(" "));
      const single = exact ? null
        : vocab.get(words.slice(0, -1).concat(searchSingular(words[n - 1])).join(" ")) || vocab.get(words.map(searchSingular).join(" "));
      if (exact || single) hit = { entry: exact || single, n };
    }
    if (!hit && opts.prefix) {
      const rest = tokens.slice(i).join(" ");
      let best = null;
      if (rest.length >= (i ? 1 : minChars)) {
        vocab.forEach((value, phrase) => {
          if (phrase.startsWith(rest) && (!best || phrase.length < best.phrase.length)) best = { phrase, value };
        });
      }
      if (best) hit = { entry: best.value, n: tokens.length - i };
      else if (i && i === tokens.length - 1 && rest.length < minChars) break;
    }
    if (!hit) return null;
    found.push(hit.entry);
    i += hit.n;
  }
  if (!found.length) return null;
  const venues = found.filter((f) => f.kind === "venue" && f.target.religion).map((f) => f.target.religion);
  const agrees = (f) => !f.target.religion || venues.every((r) => r === f.target.religion);
  for (const kind of ["denomination", "tradition", "venue"]) {
    const pick = found.find((f) => f.kind === kind && agrees(f));
    if (pick) return pick.target;
  }
  return found.find((f) => f.kind === "venue").target;
}
// the place-of-worship words: each kind of place and the tradition it
// implies. a word several traditions use (temple, shrine, monastery, chapel,
// meeting house) stands for any tradition, never one
const SEARCH_VENUE_WORDS = {
  christian: ["church", "cathedral", "basilica", "kingdom hall"],
  muslim: ["mosque", "masjid", "musalla", "musallah"],
  jewish: ["synagogue", "shul"],
  sikh: ["gurdwara", "gurudwara"],
  hindu: ["mandir"],
  buddhist: ["pagoda", "stupa", "vihara"],
  "": ["temple", "shrine", "monastery", "chapel", "meeting house", "meetinghouse", "place of worship", "house of worship", "worship"]
};
// more ways of naming the palette's traditions than its tag aliases hold
const SEARCH_RELIGION_WORDS = {
  christian: ["christianity", "protestant"], muslim: ["islam", "islamic", "moslem"],
  hindu: ["hinduism"], buddhist: ["buddhism"], jewish: ["judaism", "jew"], sikh: ["sikhism"],
  shinto: ["shintoism"], taoist: ["taoism", "daoist", "daoism"]
};
let searchVocab = null;
let searchTaxonomy = null;
// the vocabulary for this page, built once the denomination taxonomy has
// arrived (and again then, if it was built before)
function pageSearchVocabulary() {
  if (searchVocab) return searchVocab;
  const religionLabel = (key) => (countLabels.find((c) => c.key === key) || {}).label || key;
  const religionTarget = (key) => ({ kind: "religion", key, label: religionLabel(key), religion: key });
  const otherTarget = (key) => ({ kind: "other", key, label: OTHER_TRADITION_NAMES[key] || key, religion: key });
  const groups = [];
  const english = (entry) => {
    const en = ((entry && entry.labels) || []).find((l) => l.lang === "en");
    return en && en.label ? en.label : "";
  };
  // denominations: a bucket of the key, or Other Christian for the rest; a
  // denomination of another tradition shows that tradition
  ((searchTaxonomy && searchTaxonomy.denominations) || []).forEach((d) => {
    const [religion, tail] = String(d.code || "").split(".");
    if (!religion || !tail) return;
    const label = english(d).replace(/\s*\(.*\)$/, "");
    const words = [label, english(d), tail, ...(d.osm_aliases || [])].filter(Boolean);
    let target = null;
    const bucket = religion === "christian" && christianBuckets ? christianBuckets.find((b) => b.code === d.code) : null;
    if (bucket) target = { kind: "bucket", code: bucket.code, label: bucket.label, religion };
    else if (religion === "christian" && christianBuckets) target = { kind: "other-christian", label: "Other Christian", named: label || tail, religion };
    else if (KNOWN_RELIGIONS.includes(religion)) target = religionTarget(religion);
    else if (OTHER_TRADITION_NAMES[religion]) target = otherTarget(religion);
    if (target) groups.push({ kind: "denomination", target, words });
  });
  (christianBuckets || []).forEach((b) => {
    groups.push({ kind: "denomination", target: { kind: "bucket", code: b.code, label: b.label, religion: "christian" }, words: [b.label, b.code.split(".")[1], ...b.aliases] });
  });
  // traditions: the palette's, then the others the summary names
  KNOWN_RELIGIONS.forEach((key) => {
    const aliases = [];
    if (religionTags) religionTags.forEach((code, alias) => { if (code === key) aliases.push(alias); });
    Object.entries(RELIGION_TAG_TABLE).forEach(([alias, code]) => { if (code === key) aliases.push(alias); });
    groups.push({ kind: "tradition", target: religionTarget(key), words: [key, religionLabel(key), ...aliases, ...(SEARCH_RELIGION_WORDS[key] || [])] });
  });
  Object.keys(OTHER_TRADITION_NAMES).forEach((key) => {
    const spellings = Object.entries(OTHER_TRADITION_SPELLINGS).filter(([, to]) => to === key).map(([from]) => from);
    const taxonomy = ((searchTaxonomy && searchTaxonomy.religions) || []).find((r) => r.code === key);
    groups.push({ kind: "tradition", target: otherTarget(key), words: [key, OTHER_TRADITION_NAMES[key], ...spellings, ...((taxonomy && taxonomy.osm_aliases) || [])] });
  });
  // kinds of place
  Object.entries(SEARCH_VENUE_WORDS).forEach(([religion, words]) => {
    const target = religion ? religionTarget(religion) : { kind: "all", label: "every", religion: null };
    groups.push({ kind: "venue", target, words });
  });
  searchVocab = searchVocabulary(groups);
  return searchVocab;
}
function searchFilterTarget(query, opts = {}) {
  return searchWordsTarget(query, pageSearchVocabulary(), { prefix: Boolean(opts.prefix), minChars: SEARCH_MIN_CHARS });
}

function applySearchFilter(target) {
  countLabels.forEach((c) => { religionFilterState[c.key] = false; });
  if (christianBuckets) {
    christianBuckets.forEach((b) => { denomFilterState[b.code] = false; });
    denomFilterState.__other = false;
  }
  if (target.kind === "religion") {
    religionFilterState[target.key] = true;
    if (target.key === "christian" && christianBuckets) {
      christianBuckets.forEach((b) => { denomFilterState[b.code] = true; });
      denomFilterState.__other = true;
    }
  } else if (target.kind === "other-christian") {
    denomFilterState.__other = true;
    religionFilterState.christian = true;
  } else {
    denomFilterState[target.code] = true;
    religionFilterState.christian = true;
  }
  buildFilterUi();
  applyFilters();
}

// a search message that stays in the dock until it is dismissed or the
// next search runs: no results, offline, or no geocoder reachable
const searchStatusRow = document.getElementById("search-status-row");
const searchStatus = document.getElementById("search-status");
function showSearchStatus(message) {
  if (!searchStatusRow || !searchStatus) return;
  searchStatus.textContent = message;
  searchStatusRow.hidden = false;
  if (!dockIsOpen()) setDockOpen(true);
}
function clearSearchStatus() {
  if (!searchStatusRow || !searchStatus) return;
  searchStatusRow.hidden = true;
  searchStatus.textContent = "";
}
{
  const close = document.getElementById("search-status-close");
  if (close) close.addEventListener("click", () => {
    clearSearchStatus();
    if (searchInput) searchInput.focus();
  });
}
// while an address lookup runs, the search's status line names the service
// asked (and the fallback, when it is tried) and offers Cancel
const FALLBACK_SERVICE = "OpenStreetMap Nominatim";
let lookupController = null;
function lookupStage(words) {
  showSearchStatus(words);
  if (!searchStatusRow) return;
  let cancel = document.getElementById("search-lookup-cancel");
  if (!cancel) {
    cancel = document.createElement("button");
    cancel.type = "button";
    cancel.id = "search-lookup-cancel";
    cancel.className = "search-lookup-cancel";
    cancel.textContent = "Cancel";
    cancel.addEventListener("click", () => {
      if (lookupController) lookupController.abort();
      lookupController = null;
      hideClickHint();
      showSearchStatus("Lookup cancelled. Nothing more was sent.");
      cancel.hidden = true;
      if (searchInput) searchInput.focus();
    });
    const close = document.getElementById("search-status-close");
    if (close && close.parentNode === searchStatusRow) searchStatusRow.insertBefore(cancel, close);
    else searchStatusRow.appendChild(cancel);
  }
  cancel.hidden = false;
}
function lookupDone() {
  const cancel = document.getElementById("search-lookup-cancel");
  if (cancel && !cancel.hidden) {
    cancel.hidden = true;
    clearSearchStatus();
  }
}
function newLookupSignal() {
  if (lookupController) lookupController.abort();
  lookupController = typeof AbortController === "function" ? new AbortController() : null;
  return lookupController ? lookupController.signal : undefined;
}
const OFFLINE_SEARCH_MESSAGE = "You appear to be offline. Search needs a connection; the map keeps the places it has already loaded.";

// ---- search that sends nothing until asked --------------------------------
// while typing, suggestions come from this device only: loaded place names,
// traditions and denominations, the page's cities and the countries. the last
// row looks the text up as an address, and Enter does the same for text that
// is not wholly a tradition word: only then does the text leave the device,
// once. after a first lookup a switch, off by default and kept on this
// device, brings address suggestions back while typing
const SEARCH_ADDRESSES_KEY = "pow-search-suggest-addresses";
const SEARCH_LOOKED_UP_KEY = "pow-search-address-looked-up";
function storedFlag(key) {
  try { return localStorage.getItem(key) === "1"; } catch (err) { return false; }
}
function storeFlag(key, on) {
  try {
    if (on) localStorage.setItem(key, "1");
    else localStorage.removeItem(key);
  } catch (err) { /* the choice lasts this visit only */ }
}
function addressSuggestOn() {
  return storedFlag(SEARCH_ADDRESSES_KEY);
}
// the line under the field, for the switch's state
function searchNoteText(suggestOn) {
  return suggestOn ? SEARCH_NOTE_SUGGEST : SEARCH_NOTE_LOCAL;
}
function syncSearchSwitch() {
  const row = document.getElementById("search-addresses-row");
  const box = document.getElementById("search-addresses");
  const note = document.getElementById("search-privacy");
  const on = addressSuggestOn();
  if (row) row.hidden = !(on || storedFlag(SEARCH_LOOKED_UP_KEY));
  if (box) box.checked = on;
  if (note) note.textContent = searchNoteText(on);
}
{
  const box = document.getElementById("search-addresses");
  if (box) box.addEventListener("change", () => {
    storeFlag(SEARCH_ADDRESSES_KEY, box.checked);
    syncSearchSwitch();
  });
  syncSearchSwitch();
}
// the cities of this page whose name or other name starts with the text
function cityCandidates(query, presets, limit = 2) {
  const q = searchFold(query);
  if (q.length < SEARCH_MIN_CHARS) return [];
  const names = (city) => [city.label, city.shortLabel, ...(city.aliases || [])].filter(Boolean);
  const exact = (presets || []).filter((city) => names(city).some((name) => searchFold(name).startsWith(q)));
  // a misspelt city ("welington") is matched on this device too
  const found = exact.length ? exact : (presets || []).filter((city) => names(city).some((name) => nearMiss(query, name)));
  return found
    .slice(0, limit)
    .map((city) => ({ kind: "address", label: city.label, detail: "City", heading: city.label, coords: city.coords, zoom: Math.max(city.zoom || 10, 10) }));
}
// the countries whose name starts with the text (or holds it as a word);
// countries is the registry's list
function countryCandidates(query, countries, limit = 2) {
  const q = searchFold(query);
  if (q.length < SEARCH_MIN_CHARS) return [];
  return (countries || [])
    .filter((c) => c && c.name && Array.isArray(c.bbox) && c.bbox.length === 4)
    .map((c) => ({ c, n: searchFold(c.name) }))
    .filter(({ c, n }) => n.startsWith(q) || n.includes(` ${q}`) || nearMiss(query, c.name))
    .sort((a, b) => (b.n.startsWith(q) - a.n.startsWith(q)) || a.n.localeCompare(b.n))
    .slice(0, limit)
    .map(({ c }) => ({ kind: "country", label: c.name, detail: "Country", bbox: c.bbox, code: c.code }));
}
// the census areas of a country page whose name holds the text, or nearly
// does, at the level shown; read on this device
function censusSearchCandidates(query, limit = 2) {
  if (typeof HAS_CENSUS === "undefined" || !HAS_CENSUS || !censusState.enabled) return [];
  const store = censusActive();
  const def = censusLevelDef();
  if (!store || !store.geojson || !def) return [];
  return censusAreaMatches(store.geojson.features, def.nameProp, query, limit)
    .map((m) => ({ kind: "census-area", label: m.name, detail: `${def.label} · census area`, feature: m.feature, code: m.feature.properties[def.codeProp] }));
}
// ---- census areas of country pages this device already holds ----------------
// the census levels a country page's own text declares: [{ level, label,
// boundaries, codeProp, nameProp }], read from its censusLevels block
function censusLevelsFromPage(html) {
  const text = String(html || "");
  const start = text.indexOf("censusLevels:");
  if (start < 0) return [];
  const block = text.slice(start, start + 6000);
  const out = [];
  const levelRe = /([a-z][a-z0-9_]*):\s*\{([^{}]*)\}/g;
  let m;
  while ((m = levelRe.exec(block))) {
    const body = m[2];
    const field = (name) => {
      const hit = body.match(new RegExp(`${name}:\\s*"([^"]+)"`));
      return hit ? hit[1] : null;
    };
    const level = { level: m[1], label: field("label"), boundaries: field("boundaries"), codeProp: field("codeProp"), nameProp: field("nameProp") };
    if (level.label && level.boundaries && level.codeProp && level.nameProp) out.push(level);
  }
  return out;
}
// the areas of one cached boundary file as search entries: name, country,
// area type and the link that opens the area's card on its country page
function cachedAreaEntries(features, level, country, pageHref) {
  const out = [];
  (features || []).forEach((feature) => {
    const props = (feature && feature.properties) || {};
    const name = String(props[level.nameProp] || "").trim();
    const code = props[level.codeProp];
    if (!name || code === undefined || code === null || code === "") return;
    out.push({ name, code: String(code), kind: level.label, country, href: `${pageHref}#area=${encodeURIComponent(level.level)}:${encodeURIComponent(String(code))}` });
  });
  return out;
}
// the entries whose name starts with the text (or holds it as a word, or
// nearly matches), as suggestions
function cachedAreaCandidates(query, entries, limit = 2) {
  const q = searchFold(query);
  if (q.length < SEARCH_MIN_CHARS) return [];
  return (entries || [])
    .map((e) => ({ e, n: searchFold(e.name) }))
    .map(({ e, n }) => ({ e, rank: n.startsWith(q) ? 0 : n.includes(` ${q}`) ? 1 : nearMiss(query, e.name) ? 2 : -1 }))
    .filter(({ rank }) => rank >= 0)
    .sort((a, b) => a.rank - b.rank || a.e.name.localeCompare(b.e.name))
    .slice(0, limit)
    .map(({ e }) => ({ kind: "cached-area", label: e.name, detail: `${e.kind} · ${e.country} · opens its census card`, href: e.href }));
}
// read once, on the global map only: the census boundary files this device
// keeps for the country pages it has opened, with nothing sent anywhere
let cachedAreaIndex = null;
let cachedAreaList = [];
function loadCachedAreas() {
  if (cachedAreaIndex) return cachedAreaIndex;
  if (HAS_CENSUS || typeof caches === "undefined" || !caches.keys) {
    cachedAreaIndex = Promise.resolve([]);
    return cachedAreaIndex;
  }
  cachedAreaIndex = (async () => {
    const names = await caches.keys();
    const dataName = names.find((n) => /^pow-map-data-/.test(n));
    if (!dataName) return [];
    const data = await caches.open(dataName);
    const slugs = new Set();
    (await data.keys()).forEach((request) => {
      const hit = new URL(request.url).pathname.match(/\/regions\/([a-z][a-z0-9-]*)\/data\/[^/]+\.geojson$/);
      if (hit && hit[1] !== "_shared") slugs.add(hit[1]);
    });
    const countries = registryCountries();
    const entries = [];
    for (const slug of slugs) {
      const pageHref = new URL(`${REGIONS_BASE}${slug}/`, window.location.href).href;
      const page = await caches.match(`${pageHref}index.html`);
      if (!page) continue;
      const levels = censusLevelsFromPage(await page.text());
      const country = ((countries || []).find((c) => c && c.code === slug) || {}).name || slug.toUpperCase();
      for (const level of levels) {
        const file = await data.match(new URL(level.boundaries, pageHref).href, { ignoreSearch: true });
        if (!file) continue;
        try {
          const doc = await file.json();
          entries.push(...cachedAreaEntries(doc && doc.features, level, country, pageHref));
        } catch (err) {
          // an unreadable file offers nothing
        }
      }
    }
    cachedAreaList = entries;
    return entries;
  })().catch(() => []);
  return cachedAreaIndex;
}
// the places a lookup's first name could mean: results with that same name,
// each 1 km or more from every earlier one and with its own heading (Cuba
// Street in Te Aro and in Petone); a street that only starts with the name
// does not make the text ambiguous
function distinctAddresses(addresses) {
  const list = (addresses || []).filter((a) => a && Array.isArray(a.coords));
  if (!list.length) return [];
  const name = searchFold(list[0].label);
  const out = [];
  list.forEach((a) => {
    if (searchFold(a.label) !== name) return;
    if (out.some((b) => b.heading === a.heading || haversineMetres(b.coords, a.coords) < 1000)) return;
    out.push(a);
  });
  return out;
}
// the row that sends the text: always last, and after a city found on this
// device it reads as the other way ("Or look up …"), with what it sends
// beneath it
function lookupCandidate(query, after = false) {
  return { kind: "lookup", label: `${after ? "Or look up" : "Look up"} “${query}” as an address`, detail: `Sends this text to ${ADDRESS_SERVICE}`, query };
}
// with address suggestions on, a city found on this device still leads: the
// cities first, then the service's matches that are not the same city again
function cityLedCandidates(cities, merged, limit = SEARCH_LIMIT) {
  const lead = (cities || []).slice(0, 2);
  const same = (a) => lead.some((c) => searchFold(c.label) === searchFold(a.label) && (!a.coords || !c.coords || haversineMetres(a.coords, c.coords) < 30000));
  return lead.concat((merged || []).filter((a) => a.kind === "filter" || !same(a))).slice(0, limit);
}
// the suggestions made on this device: a tradition filter first, then
// places, cities and countries, with the lookup row last
// a typed city or country ranks above the places of worship whose names
// hold the text ("welington" offers Wellington first), then the suburbs and
// towns the background map draws in view, then census areas, then places
function localSearchCandidates({ filter, places, cities, countries, areas, labels, filterLeads = true }, query, limit = SEARCH_LIMIT) {
  // a tradition filter leads when the text is the whole word; a city found
  // on this device leads a part word ("christ": Christchurch, then Christian)
  const cityFirst = Boolean(filter) && !filterLeads && (cities || []).length > 0;
  const out = filter && !cityFirst ? [filter] : [];
  const take = (list, most = Infinity) => out.push(...(list || []).slice(0, Math.max(0, Math.min(most, limit - out.length))));
  take(cities, 2);
  if (cityFirst) out.push(filter);
  take(countries, 2);
  // places keep at least two rows where they match
  const keep = Math.min(2, (places || []).length);
  take(labels, Math.max(0, limit - out.length - keep));
  take(areas, Math.max(0, limit - out.length - keep));
  take(places);
  out.push(lookupCandidate(query, Boolean((cities || []).length)));
  return out;
}
// the suburbs, towns and cities the background map draws in view whose
// name starts with the text (or nearly does), read on this device. features
// are the basemap's place labels; centre ranks equals by distance
const LABEL_KIND_WORD = { city: "City", town: "Town", village: "Village", suburb: "Suburb", quarter: "Suburb", neighbourhood: "Suburb", hamlet: "Locality", island: "Island" };
function basemapLabelCandidates(query, features, centre, limit = 2) {
  const q = searchFold(query);
  if (q.length < SEARCH_MIN_CHARS) return [];
  const best = new Map();
  (features || []).forEach((feature) => {
    const props = (feature && feature.properties) || {};
    const kind = LABEL_KIND_WORD[String(props.class || "")];
    const name = String(props["name:en"] || props["name:latin"] || props.name || "").trim();
    const coords = feature && feature.geometry && feature.geometry.type === "Point" ? feature.geometry.coordinates.slice(0, 2) : null;
    if (!kind || !name || !coords) return;
    const n = searchFold(name);
    const rank = n.startsWith(q) ? 0 : n.includes(` ${q}`) ? 1 : nearMiss(query, name) ? 2 : -1;
    if (rank < 0) return;
    const metres = Array.isArray(centre) ? haversineMetres(centre, coords) : 0;
    const key = `${n}|${kind}`;
    const was = best.get(key);
    if (!was || rank < was.rank || (rank === was.rank && metres < was.metres)) best.set(key, { name, kind, coords, rank, metres });
  });
  return [...best.values()]
    .sort((a, b) => a.rank - b.rank || a.metres - b.metres || a.name.localeCompare(b.name))
    .slice(0, limit)
    .map((b) => ({ kind: "address", label: b.name, detail: `${b.kind} · on the map`, heading: b.name, coords: b.coords, zoom: geocodeZoom(b.kind === "Island" ? "Town" : b.kind), areaKind: b.kind === "Island" ? "Town" : b.kind }));
}
// the background map's place names this device holds: every city, town and
// suburb in the place layer of the tiles already loaded, whether or not its
// label is drawn at this zoom (read from the tiles, not from the labels)
function basemapPlaceLabels() {
  try {
    const style = map.getStyle();
    const sources = [...new Set(((style && style.layers) || [])
      .filter((layer) => layer["source-layer"] === "place" && layer.source)
      .map((layer) => layer.source))];
    const out = [];
    sources.forEach((source) => {
      if (!map.getSource(source)) return;
      out.push(...map.querySourceFeatures(source, { sourceLayer: "place" }));
    });
    return out;
  } catch (err) {
    return [];
  }
}
// the background map's places less those the page's own cities already
// offer: one row per place, the city list's row kept
function withoutCityRepeats(labels, cities, metres = 30000) {
  return (labels || []).filter((label) => !(cities || []).some((city) =>
    Array.isArray(city.coords) && Array.isArray(label.coords) &&
    searchFold(city.label) === searchFold(label.label) &&
    haversineMetres(city.coords, label.coords) < metres));
}
// the address matches a lookup offers before the map moves: those whose name
// holds the text or nearly does (all of them when none does), with only true
// duplicates (one name, one kind, one place) folded together
function plausibleAddresses(addresses, query, limit = 5) {
  const q = searchFold(query);
  const first = q.split(" ")[0] || q;
  const list = (addresses || []).filter((a) => a && Array.isArray(a.coords));
  // a match that holds every word typed ("Cuba Street, Wellington") is the
  // one meant; failing that, those whose name holds the first word
  const words = q.split(/[\s,;.]+/).filter(Boolean);
  const whole = list.filter((a) => {
    const hay = searchFold(`${a.label} ${a.detail || ""}`);
    return words.every((w) => hay.includes(w));
  });
  const fits = whole.length ? whole : list.filter((a) => {
    const n = searchFold(a.label);
    return n.includes(first) || n.includes(q) || nearMiss(query, a.label);
  });
  const out = [];
  (fits.length ? fits : list).forEach((a) => {
    const same = out.some((b) => searchFold(b.label) === searchFold(a.label) && searchFold(b.detail) === searchFold(a.detail) && haversineMetres(b.coords, a.coords) < 1000);
    if (!same) out.push(a);
  });
  // the places named exactly as typed (before any comma) are the ones meant:
  // one of them moves the map; several are offered side by side
  const head = searchFold(String(query || "").split(",")[0]).trim();
  // a name misspelt by a letter or two ("Kilbirnee") counts as named as typed
  let exact = out.filter((a) => searchFold(a.label) === head);
  if (!exact.length && head.length >= 5) exact = out.filter((a) => editDistance(searchFold(a.label), head, 2) <= (head.length >= 8 ? 2 : 1));
  // of those, two within 2 km of each other (a suburb and an address in it)
  // are one place, the first named
  const places = [];
  exact.forEach((a) => {
    if (!places.some((b) => haversineMetres(b.coords, a.coords) < 2000)) places.push(a);
  });
  return (places.length ? places : out).slice(0, limit);
}
let searchCountries = null;
function registryCountries() {
  if (window.POW_COUNTRY_REGISTRY && window.POW_COUNTRY_REGISTRY.countries) return window.POW_COUNTRY_REGISTRY.countries;
  if (!searchCountries) {
    searchCountries = [];
    // the site's own list of countries, read once; nothing typed goes with it
    fetch(`${SHARED_BASE}data/country-registry.json`)
      .then((res) => (res.ok ? res.json() : null))
      .then((doc) => { if (doc && Array.isArray(doc.countries)) searchCountries = doc.countries; })
      .catch(() => {});
  }
  return searchCountries;
}

// words that name a tradition, a denomination or a kind of place of worship,
// as a filter candidate: whole words, or, while typing, the start of one
// the note under "Show every place of worship", fitted to the word typed:
// each of these words is used by several traditions
function venueWordNote(query) {
  const q = String(query || "").toLowerCase();
  const notes = [
    [/monaster/, "Monasteries"], [/chapel/, "Chapels"], [/meeting ?house/, "Meeting houses"],
    [/shrine/, "Shrines"], [/temple/, "Temples"]
  ];
  const hit = notes.find(([re]) => re.test(q));
  return hit ? `${hit[1]} are drawn under their own tradition` : "Each place is drawn under its own tradition";
}
function searchFilterLabel(target, query = "") {
  if (target.kind === "all") return { label: "Show every place of worship", detail: venueWordNote(query) };
  if (target.kind === "other-christian") return { label: "Show Other Christian places only", detail: `${target.named} is counted under Other Christian` };
  return { label: `Show ${target.label} places only`, detail: "Filter the map" };
}
function searchFilterCandidate(query, opts = {}) {
  const target = searchFilterTarget(query, { prefix: Boolean(opts.prefix) });
  return target ? { kind: "filter", ...searchFilterLabel(target, query), target } : null;
}
// the places loaded in the place tiles, as list items, for name matches
function loadedPlaceItems() {
  if (!map.getSource(SOURCES.places)) return [];
  let features = [];
  try {
    features = map.querySourceFeatures(SOURCES.places, { sourceLayer: PLACES_LAYER });
  } catch (err) {
    return [];
  }
  const items = [];
  features.forEach((feature) => {
    const props = feature.properties || {};
    if (isRepresentativeDot(props) || !(props.name || props["name:en"] || props.name_en)) return;
    const coords = feature.geometry && feature.geometry.type === "Point" ? feature.geometry.coordinates.slice(0, 2) : null;
    if (!coords) return;
    items.push({ key: placeListKey(props, coords), props, coords, feature });
  });
  return items;
}
// the candidates for a query: on submit, nominatim joins when photon has
// nothing or cannot be reached
const searchCache = new Map();
// the cached areas, waited for briefly the first time they are read
function cachedAreasSoon(ms = 1200) {
  if (HAS_CENSUS) return Promise.resolve([]);
  if (cachedAreaList.length) return Promise.resolve(cachedAreaList);
  return Promise.race([loadCachedAreas(), new Promise((resolve) => setTimeout(() => resolve(cachedAreaList), ms))]);
}
async function searchCandidates(query, opts = {}) {
  const filter = opts.lookup ? null : searchFilterCandidate(query, { prefix: !opts.submit });
  const centre = map.getCenter();
  const places = placeNameCandidates(query, loadedPlaceItems(), [centre.lng, centre.lat], haversineMetres, SEARCH_LIMIT);
  const local = {
    filter,
    places,
    // the page's cities and the further cities it names answer at any zoom
    cities: opts.lookup ? [] : cityCandidates(query, cityPresets.concat(RC.searchCities || [])),
    countries: opts.lookup ? [] : countryCandidates(query, registryCountries()),
    areas: opts.lookup ? [] : censusSearchCandidates(query).concat(HAS_CENSUS ? [] : cachedAreaCandidates(query, await cachedAreasSoon())),
    labels: [],
    filterLeads: !filter || Boolean(searchFilterCandidate(query, { prefix: false }))
  };
  if (!opts.lookup) local.labels = withoutCityRepeats(basemapLabelCandidates(query, basemapPlaceLabels(), [centre.lng, centre.lat]), local.cities);
  // Enter on text that is wholly a tradition word applies that filter here
  if (opts.submit && filter) return { candidates: [filter], unreachable: false };
  // while typing, nothing leaves this device unless the visitor has switched
  // address suggestions on; a tradition word never does
  if (!opts.submit && !opts.lookup && (filter || !addressSuggestOn())) {
    return { candidates: localSearchCandidates(local, query), unreachable: false };
  }
  const cacheKey = `${searchFold(query)}|${JSON.stringify(searchBias())}`;
  let parts = searchCache.get(cacheKey);
  let unreachable = false;
  // the services asked and what each answered, for the words when nothing
  // is found
  const askedServices = [];
  if (!parts) {
    if (navigator.onLine === false) {
      parts = GEOCODE_FAILED;
    } else {
      const asked = opts.submit || opts.lookup;
      if (asked) lookupStage(lookupStageWords(query, ADDRESS_SERVICE));
      parts = await photonLookup(query, opts.signal);
      if (opts.signal && opts.signal.aborted) return { candidates: [], unreachable: false, cancelled: true };
      askedServices.push({ service: ADDRESS_SERVICE, failed: parts === GEOCODE_FAILED });
      if (asked && (parts === GEOCODE_FAILED || !parts.length)) {
        lookupStage(lookupStageWords(query, FALLBACK_SERVICE, askedServices[0]));
        const fallback = await nominatimLookup(query, opts.signal);
        if (opts.signal && opts.signal.aborted) return { candidates: [], unreachable: false, cancelled: true };
        askedServices.push({ service: FALLBACK_SERVICE, failed: fallback === GEOCODE_FAILED });
        if (fallback !== GEOCODE_FAILED) parts = fallback;
      }
    }
    if (parts !== GEOCODE_FAILED) searchCache.set(cacheKey, parts);
  }
  if (parts === GEOCODE_FAILED) {
    unreachable = true;
    parts = [];
  }
  const bounds = map.getBounds();
  const addresses = geocodeCandidates(parts, RC.geocode && RC.geocode.country, {
    centre: [centre.lng, centre.lat],
    bounds: [bounds.getWest(), bounds.getSouth(), bounds.getEast(), bounds.getNorth()]
  });
  if (opts.submit || opts.lookup) {
    // the visitor asked for an address: from now on the switch is offered
    storeFlag(SEARCH_LOOKED_UP_KEY, true);
    syncSearchSwitch();
    // several distinct places by that name: the visitor chooses before the
    // map moves, each named with its suburb and city
    const matches = plausibleAddresses(addresses, query);
    const several = !places.some((p) => searchFold(p.label) === searchFold(query)) && matches.length > 1;
    return { candidates: (several ? matches : addresses.concat(places)).slice(0, SEARCH_LIMIT), unreachable, several, asked: askedServices };
  }
  const cityFirst = local.cities.length ? cityLedCandidates(local.cities, mergeSearchCandidates(filter, places, addresses)) : mergeSearchCandidates(filter, places, addresses);
  return { candidates: cityFirst.concat([lookupCandidate(query, Boolean(local.cities.length))]), unreachable };
}

// ---- a list of suggestions under a field --------------------------------------
// shared by the search field and the census area chooser. the field is an
// aria combobox: the list opens as the visitor types, arrow keys move
// through it, enter chooses (the first when none is marked), escape closes
// it, and the number of suggestions is announced
function attachSuggestions({ input, list, status, minChars = SEARCH_MIN_CHARS, debounceMs = SEARCH_DEBOUNCE_MS, lookup, onChoose, onSubmitEmpty, enterChoosesFirst = true }) {
  if (!input || !list) return null;
  let options = [];
  let active = -1;
  let timer = null;
  let token = 0;
  let shownFor = "";
  const idPrefix = `${list.id}-opt`;
  function announce(text) {
    if (status && status.textContent !== text) status.textContent = text;
  }
  function close() {
    list.hidden = true;
    input.setAttribute("aria-expanded", "false");
    input.removeAttribute("aria-activedescendant");
    active = -1;
  }
  function mark(index) {
    active = index;
    Array.from(list.children).forEach((li, i) => li.setAttribute("aria-selected", i === index ? "true" : "false"));
    if (index >= 0 && list.children[index]) {
      input.setAttribute("aria-activedescendant", list.children[index].id);
      list.children[index].scrollIntoView({ block: "nearest" });
    } else {
      input.removeAttribute("aria-activedescendant");
    }
  }
  function render(found, query) {
    options = found;
    shownFor = query;
    list.innerHTML = found.map((option, i) =>
      `<li id="${idPrefix}-${i}" role="option" aria-selected="false" class="suggest-option suggest-${escText(option.kind || "item")}" data-index="${i}">` +
      `<span class="suggest-label" dir="auto">${escText(option.label)}</span>` +
      (option.labelEn ? `<span class="suggest-en" lang="en" dir="ltr">${escText(option.labelEn)}</span>` : "") +
      (option.detail ? `<span class="suggest-detail">${escText(option.detail)}</span>` : "") +
      `</li>`).join("");
    list.hidden = !found.length;
    input.setAttribute("aria-expanded", found.length ? "true" : "false");
    active = -1;
    input.removeAttribute("aria-activedescendant");
    announce(found.length
      ? `${found.length} ${found.length === 1 ? "suggestion" : "suggestions"}. Use the up and down arrows to review, Enter to choose.`
      : "");
  }
  async function refresh(opts = {}) {
    const query = input.value.trim();
    const mine = ++token;
    // one character of a script written without spaces (kanji, kana, hangul)
    // can be a whole word, so it is enough to suggest from
    if (query.length < minChars && !/[\u3040-\u30ff\u3400-\u9fff\uf900-\ufaff\uac00-\ud7af]/.test(query)) {
      close();
      options = [];
      announce("");
      return { candidates: [] };
    }
    const result = await lookup(query, opts);
    if (mine !== token) return null;
    render(result.candidates || [], query);
    if (!result.candidates || !result.candidates.length) {
      announce(result.unreachable ? "Suggestions could not load." : "No suggestions.");
    }
    return result;
  }
  function schedule() {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = null;
      void refresh();
    }, debounceMs);
  }
  function choose(index) {
    const option = options[index];
    if (!option) return;
    close();
    onChoose(option, input.value.trim());
  }
  // enter with no choice takes the first candidate, looked up afresh when
  // the list on screen is for other text
  async function submit() {
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
    const query = input.value.trim();
    if (!query) return;
    if (active >= 0 && options[active]) {
      choose(active);
      return;
    }
    if (enterChoosesFirst && options.length && shownFor === query) {
      choose(0);
      return;
    }
    // a list for other text leaves while the lookup runs
    if (shownFor !== query) close();
    const result = await refresh({ submit: true });
    if (!result || result.cancelled) return;
    // several distinct addresses: the list stays open to choose from, and
    // the map waits
    if (result.several && options.length > 1) {
      announce(`${options.length} places match. Choose one; the map moves when you do.`);
      input.focus();
      return;
    }
    if (options.length) choose(0);
    else if (onSubmitEmpty) onSubmitEmpty(query, result);
  }
  // a list made elsewhere (the lookup row's several matches), shown here
  function show(found, query, words) {
    input.value = query;
    render(found, query);
    if (words) announce(words);
  }
  // editing the text clears any suggestion marked for the earlier text
  input.addEventListener("input", () => {
    if (active >= 0) mark(-1);
    schedule();
  });
  input.addEventListener("keydown", (event) => {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      if (list.hidden) {
        if (options.length && shownFor === input.value.trim()) {
          list.hidden = false;
          input.setAttribute("aria-expanded", "true");
        } else {
          return;
        }
      }
      event.preventDefault();
      const n = options.length;
      if (!n) return;
      mark(event.key === "ArrowDown" ? (active + 1) % n : (active <= 0 ? n - 1 : active - 1));
    } else if (event.key === "Enter") {
      // Enter that ends a composition (Japanese, Chinese, Korean input) only
      // confirms the characters; it never searches
      if (event.isComposing || event.keyCode === 229) return;
      event.preventDefault();
      void submit();
    } else if (event.key === "Escape" && !list.hidden) {
      event.preventDefault();
      event.stopPropagation();
      close();
    }
  });
  // a press on a suggestion keeps focus in the field until it is chosen
  list.addEventListener("mousedown", (event) => event.preventDefault());
  list.addEventListener("click", (event) => {
    const li = event.target instanceof Element ? event.target.closest("[data-index]") : null;
    if (li) choose(Number(li.getAttribute("data-index")));
  });
  input.addEventListener("blur", () => setTimeout(() => {
    if (document.activeElement !== input) close();
  }, 150));
  return { close, refresh, submit, show };
}

// choosing a search candidate: a filter shows that tradition; a place opens
// its card; an address or area closes the dock, drops the pin there, names
// the match above the list and opens the list
function chooseSearchCandidate(option) {
  clearSearchStatus();
  if (option.kind === "lookup") {
    void lookUpAddress(option.query);
    return;
  }
  // a new search drops an earlier area's name
  setSummaryArea(null);
  if (option.kind === "filter") {
    searchInput.value = "";
    setDockOpen(false);
    const target = option.target;
    if (target.kind === "religion") {
      setTraditionFocus(target.key);
    } else if (target.kind === "other") {
      setTraditionFocus(`other:${target.key}`);
    } else if (target.kind === "all") {
      SHOW_ALL_PLACES.run();
      showClickHint(`Showing every place of worship. ${option.detail || venueWordNote("")}.`, { durationMs: 3600 });
    } else {
      applySearchFilter(target);
      const named = target.kind === "other-christian" ? ` (${target.named} is counted there)` : "";
      showClickHint(`Showing ${target.label} places only${named} — tap ✕ to clear`, { durationMs: 3600 });
    }
    // the search has closed: focus goes to the summary pill, which names
    // what the map now shows
    if (countsToggle && countsToggle.offsetParent !== null) countsToggle.focus({ preventScroll: true });
    return;
  }
  setDockOpen(false);
  // a new search starts afresh: the card of an earlier place closes and a
  // tradition shown alone shows all again
  if (activePlacePopup) activePlacePopup.remove();
  if (traditionFocus) setTraditionFocus(null);
  if (option.kind === "place") {
    choosePlaceRow({ key: option.key, coords: option.coords, feature: option.feature, dated: false });
    return;
  }
  if (option.kind === "cached-area") {
    // the area's census card, on its country page
    window.location.assign(option.href);
    return;
  }
  if (option.kind === "census-area") {
    const box = geometryBounds(option.feature.geometry);
    // the area's card opens once the map has arrived, with focus on its name;
    // its "Compare with…" is the way into a comparison
    const opener = dockToggle && dockToggle.getClientRects().length ? dockToggle : null;
    const openCard = () => {
      const centre = map.getCenter();
      const inside = pointInGeometry([centre.lng, centre.lat], option.feature.geometry);
      const at = inside ? centre : (box ? { lng: (box[0][0] + box[1][0]) / 2, lat: (box[0][1] + box[1][1]) / 2 } : centre);
      openCensusPopup(option.feature, at, { focus: true, opener });
    };
    if (box) {
      const fit = { padding: chromePadding(), maxZoom: 13 };
      const camera = map.cameraForBounds(box, fit);
      let opened = false;
      const once = () => {
        if (opened) return;
        opened = true;
        openCard();
      };
      map.once("moveend", once);
      map.fitBounds(box, { ...fit, duration: IS_MOBILE || prefersReducedMotion() ? 0 : 900 });
      // a map already there may not move at all
      setTimeout(once, IS_MOBILE || prefersReducedMotion() ? 400 : 1400);
      setSummaryArea(option.label, [box[0][0], box[0][1], box[1][0], box[1][1]], camera && Number.isFinite(camera.zoom) ? camera.zoom : null);
    } else {
      openCard();
    }
    hideClickHint();
    return;
  }
  if (option.kind === "country") {
    const [west, south, east, north] = option.bbox;
    // a country across the antimeridian is fitted on its own side
    map.fitBounds([[west, south], [west <= east ? east : east + 360, north]], { padding: chromePadding(), duration: IS_MOBILE || prefersReducedMotion() ? 0 : 900 });
    hideClickHint();
    if (countsToggle && countsToggle.offsetParent !== null) countsToggle.focus({ preventScroll: true });
    announce(`Showing ${option.label}.`);
    return;
  }
  const [lon, lat] = option.coords;
  const bounds = searchFitBounds(option);
  // an area (a suburb, a town) names the summary and its pill until the map
  // is moved by hand; an address or a street clears an earlier name
  const areaName = searchAreaName(option);
  let arrivalZoom = option.zoom;
  if (bounds) {
    // an area with an extent is fitted whole
    const fit = { padding: chromePadding(), maxZoom: Math.max(option.zoom || 14, 12) };
    const camera = map.cameraForBounds(bounds, fit);
    if (camera && Number.isFinite(camera.zoom)) arrivalZoom = camera.zoom;
    map.fitBounds(bounds, { ...fit, duration: IS_MOBILE || prefersReducedMotion() ? 0 : 900 });
  } else if (IS_MOBILE || prefersReducedMotion()) {
    map.jumpTo({ center: [lon, lat], zoom: option.zoom });
  } else {
    flyTo([lon, lat], option.zoom);
  }
  // named after the camera starts, so the end of an earlier move cannot drop
  // it; it holds while the view stays on the area
  if (areaName) {
    const extent = bounds ? [bounds[0][0], bounds[0][1], bounds[1][0], bounds[1][1]] : areaPointExtent([lon, lat], arrivalZoom);
    setSummaryArea(areaName, extent, arrivalZoom);
  }
  hideClickHint();
  setPin({ lng: lon, lat }, { quiet: true, label: option.heading || option.label });
  openPlacesPanel({ kind: "search", label: option.heading || option.label, origin: [lon, lat], area: Boolean(areaName) }, { focusHeading: true });
  if (areaName && HAS_CENSUS) offerCompareAt([lon, lat]);
}
// the box a chosen area is fitted to: its extent, for an area kind only and
// only when the extent holds its point; null for an address or a street
function searchFitBounds(option) {
  const b = option && option.extent;
  if (!b || b.length !== 4 || !b.every(Number.isFinite)) return null;
  if (!["Suburb", "Locality", "Village", "Town", "City", "District", "Region"].includes(option.areaKind)) return null;
  const [west, south, east, north] = b;
  if (!(west < east && south < north)) return null;
  const [lng, lat] = option.coords || [];
  if (!(lng >= west && lng <= east && lat >= south && lat <= north)) return null;
  return [[west, south], [east, north]];
}
// the status while a service is asked: which one, and how long it is given
function lookupStageWords(query, service, before = null) {
  const lead = before ? `${before.service} ${before.failed ? "could not be reached" : "found nothing"}. ` : "";
  return `${lead}Asking ${service} for “${query}” (up to ${LOOKUP_TIMEOUT_MS / 1000} s)…`;
}
// what the search says when nothing was found: each service asked, and
// whether it answered
function noResultWords(query, asked, unreachable) {
  const list = Array.isArray(asked) ? asked : [];
  if (!list.length) {
    return unreachable
      ? "Search could not reach its address service. Check your connection, then try again."
      : `Nothing found for “${query}”. Try a street, a suburb or a town.`;
  }
  const answered = list.filter((a) => !a.failed).map((a) => a.service);
  const silent = list.filter((a) => a.failed).map((a) => a.service);
  if (!answered.length) return `${silent.join(" and ")} could not be reached. Check your connection, then try again.`;
  const tail = silent.length ? ` ${silent.join(" and ")} could not be reached.` : "";
  return `Nothing found for “${query}”: ${answered.join(" and ")} ${answered.length > 1 ? "have" : "has"} no match.${tail} Try a street, a suburb or a town.`;
}
function searchFoundNothing(query, result) {
  hideClickHint();
  setSummaryArea(null);
  if (navigator.onLine === false) showSearchStatus(OFFLINE_SEARCH_MESSAGE);
  else showSearchStatus(noResultWords(query, result && result.asked, result && result.unreachable));
}
const searchSuggest = attachSuggestions({
  input: searchInput,
  list: document.getElementById("search-suggest"),
  status: document.getElementById("search-suggest-status"),
  lookup: async (query, opts = {}) => {
    // a city preset answers at once, as before
    const preset = opts.submit ? findCityPresetMatch(query) : null;
    if (preset) {
      return { candidates: [{ kind: "address", label: preset.label, detail: "City", heading: preset.label, coords: preset.coords, zoom: preset.zoom || 10 }], unreachable: false };
    }
    const signal = opts.submit ? newLookupSignal() : undefined;
    const result = await searchCandidates(query, { ...opts, signal });
    if (opts.submit && !result.cancelled) lookupDone();
    if (result.cancelled) return { candidates: [], unreachable: false, cancelled: true };
    return result;
  },
  onChoose: chooseSearchCandidate,
  onSubmitEmpty: searchFoundNothing,
  // Enter with no suggestion chosen looks the text up (a tradition word
  // filters, on this device); it never takes an earlier match
  enterChoosesFirst: false
});
// the lookup row: the text goes to the address service once, and the first
// address found is chosen
async function lookUpAddress(query) {
  if (!query) return;
  const result = await searchCandidates(query, { lookup: true, signal: newLookupSignal() });
  if (result.cancelled) return;
  lookupDone();
  if (result.several && searchSuggest) {
    setDockOpen(true);
    searchSuggest.show(result.candidates, query, `${result.candidates.length} places match. Choose one; the map moves when you do.`);
    if (searchInput) searchInput.focus();
    return;
  }
  const first = (result.candidates || [])[0];
  if (first) chooseSearchCandidate(first);
  else searchFoundNothing(query, result);
}
async function runSearch() {
  if (searchSuggest) await searchSuggest.submit();
}


searchButton.addEventListener("click", () => void runSearch());
// the button says when pressing it sends the text to the address service
function searchButtonWords(query, answeredHere) {
  const q = String(query || "").trim();
  return q.length >= SEARCH_MIN_CHARS && !answeredHere ? "Look up address" : "Search";
}
function syncSearchButton() {
  const q = searchInput ? searchInput.value : "";
  const here = Boolean(searchFilterTarget(q, { prefix: false }) || findCityPresetMatch(q));
  const words = searchButtonWords(q, here);
  if (searchButton.textContent !== words) searchButton.textContent = words;
}
if (searchInput) searchInput.addEventListener("input", syncSearchButton);

const countsPanel = document.getElementById("counts");
const countsHint = document.getElementById("countsHint");
const countsList = document.getElementById("countsList");
const countsTotal = document.getElementById("countsTotal");
const countsToggle = document.getElementById("counts-toggle");
const keyWrap = document.getElementById("key-wrap");
// set by syncKeyToDots when "Points: off" leaves the key describing
// nothing; updateCounts folds it into the toggle's disabled state
let keyDotsOff = false;
// the tradition palette, recorded here once: clean, bright colours in each
// tradition's own family (crimson, green, saffron, clear yellow, blue,
// violet, plum, a blue-leaning teal), with a neutral grey for a tradition
// outside the palette. a dot's dark ring (white on Satellite, dotRingColour)
// carries its contrast against every basemap, so the fill is free to be
// light. every pair stays apart (CIEDE2000 10 or more) in ordinary vision and
// under simulated protanopia, deuteranopia and tritanopia, which matters
// most where a dot has no mark. a place whose tradition is not recorded draws
// as a hollow ring, one with another tradition as a neutral filled dot, so
// neither reads as one more tradition. dark surfaces (the summary, cards,
// lists and pills) show each colour through chromeInk, lifted to 4.5:1.
// palette.test.cjs checks all of it against colours sampled from the themes
const countLabels = [
  { key: "christian", label: "Christian", color: "#c8143a" },
  { key: "muslim", label: "Muslim", color: "#12a361" },
  { key: "hindu", label: "Hindu", color: "#f0900a" },
  { key: "buddhist", label: "Buddhist", color: "#fbe36a" },
  { key: "jewish", label: "Jewish", color: "#1f3fef" },
  { key: "sikh", label: "Sikh", color: "#8f7df7" },
  { key: "shinto", label: "Shinto", color: "#b4467f" },
  { key: "taoist", label: "Taoist", color: "#45c8e8" },
  { key: "unknown", label: "Unknown", color: "#a4a6aa" }
];
// one tradition shown alone (its key), or null for all; and why the place
// dots could not load (tiles, offline or basemap), or null
let traditionFocus = null;
let placesLoadProblem = null;
// the name of an area chosen in search, while the view is still that area's
let summaryArea = null;
// two census areas side by side: the pinned area { code, name }, the second,
// and the level they belong to; and whether a tap on the map chooses an area
// ("compare" for the second area, "open" for the census panel's "Choose on
// map"), or null
let compareState = { a: null, b: null, level: null };
let areaPick = null;
// "Recorded starts": off by default; on, a decade from the start dates of
// the places drawn, whether it is playing, and the decades on offer
const timeState = { on: false, decade: null, playing: false, timer: null, decades: [], ended: null, only: null, onlySpan: 10 };
// the chosen area's extent and the zoom the map arrives at: { extent:
// [west, south, east, north], zoom }
let summaryAreaView = null;
let summaryAreaIsCity = false;

// ---- search-panel filters ----------------------------------------------
// one clause builder feeds the layer filters, the counts key (which reads
// rendered features, so it follows the layer filter), and the nearest
// search. religion chips cover the palette; christian denominations group
// raw osm values through the taxonomy's alias table. the christian chip
// is the tri-state master of its denomination row, so the subtype
// relation is structural: picking anglican alone shows christian as
// partially on, and there is no way to select anglican without christian.
const KNOWN_RELIGIONS = countLabels.filter((c) => c.key !== "unknown").map((c) => c.key);
const CHRISTIAN_BUCKET_CODES = [
  "christian.anglican", "christian.catholic", "christian.presbyterian",
  "christian.methodist", "christian.baptist", "christian.pentecostal",
  "christian.orthodox", "christian.latter_day_saints"
];
const religionFilterState = {};
countLabels.forEach((c) => { religionFilterState[c.key] = true; });
const denomFilterState = { __other: true };
let christianBuckets = null; // [{ code, label, aliases }] from the taxonomy

// the taxonomy's english labels keyed by lower-case openstreetmap alias and
// by code tail; a label's bracketed gloss is dropped
function denominationLabelMap(tax) {
  const byAlias = new Map();
  ((tax && tax.denominations) || []).forEach((entry) => {
    const en = (entry.labels || []).find((l) => l.lang === "en");
    if (!en || !en.label) return;
    const label = String(en.label).replace(/\s*\(.*\)$/, "");
    (entry.osm_aliases || []).forEach((alias) => byAlias.set(String(alias).toLowerCase(), label));
    const tail = String(entry.code || "").split(".").pop();
    if (tail && !byAlias.has(tail)) byAlias.set(tail, label);
  });
  return byAlias;
}

async function loadDenominationBuckets() {
  try {
    // the schema base absorbs the page-depth difference: country pages
    // sit three up from schemas/, the global map two up (config)
    // reuse a successful prefetch and retry once if it failed
    let tax = await window.PowBoot?.taxonomy;
    if (!tax) {
      const res = await fetch(SCHEMA_BASE + "denomination-taxonomy.json");
      if (!res.ok) throw new Error(`taxonomy fetch ${res.status}`);
      tax = await res.json();
    }
    // every denomination's english label by its openstreetmap aliases, so a
    // card names a denomination in words rather than as its tag
    denominationLabelByAlias = denominationLabelMap(tax);
    // the summary folds the taxonomy's religion aliases into their tradition
    religionTags = religionTagMap(tax, KNOWN_RELIGIONS);
    // the search box reads denominations from the same taxonomy
    searchTaxonomy = tax;
    try { refreshTraditionSpellings(); } catch (err) { /* the map draws them on its next style load */ }
    christianBuckets = CHRISTIAN_BUCKET_CODES.map((code) => {
      const entry = (tax.denominations || []).find((d) => d.code === code);
      if (!entry) return null;
      const en = (entry.labels || []).find((l) => l.lang === "en");
      return {
        code,
        label: en ? en.label.replace(/\s*\(.*\)$/, "") : code.split(".")[1],
        aliases: (entry.osm_aliases || []).map((a) => a.toLowerCase())
      };
    }).filter(Boolean);
    christianBuckets.forEach((b) => { denomFilterState[b.code] = true; });
    searchVocab = null;
  } catch (error) {
    // religion filters still work without the taxonomy
    christianBuckets = null;
  }
  // a shared link's filters apply once the bucket vocabulary is known
  const fromHash = readHashParam("f");
  if (fromHash) applyTokensToFilterState(fromHash.split(","));
  filtersBootstrapped = true;
  buildFilterUi();
  if (fromHash) applyFilters();
}

// christian participation derives from the denomination boxes
function christianTotals() {
  if (!christianBuckets) return null;
  const total = christianBuckets.length + 1; // + other christian
  const on = christianBuckets.filter((b) => denomFilterState[b.code]).length +
    (denomFilterState.__other ? 1 : 0);
  return { on, total };
}

function allFiltersOn() {
  const others = countLabels.every((c) => c.key === "christian" || religionFilterState[c.key]);
  const totals = christianTotals();
  const christianOn = totals ? totals.on === totals.total : Boolean(religionFilterState.christian);
  return others && christianOn;
}

// partially-selected christianity: an alias of a selected bucket passes, an
// alias of a deselected bucket does not, and a denomination outside every
// bucket follows the "Other Christian" checkbox (state.__other). taxonomy
// aliases are unique across entries, as match labels must be
function denominationMatch(denom, buckets, state) {
  const selected = [];
  const deselected = [];
  buckets.forEach((b) => {
    (state[b.code] ? selected : deselected).push(...b.aliases);
  });
  const other = Boolean(state.__other);
  if (typeof denom === "string") {
    if (selected.includes(denom)) return true;
    if (deselected.includes(denom)) return false;
    return other;
  }
  const arms = [];
  if (selected.length) arms.push(selected, true);
  if (deselected.length) arms.push(deselected, false);
  return arms.length ? ["match", denom, ...arms, other] : other;
}

function placeFilterSelection() {
  const totals = christianTotals();
  const christianFull = totals ? totals.on === totals.total : Boolean(religionFilterState.christian);
  const christianNone = totals ? totals.on === 0 : !religionFilterState.christian;
  const fullReligions = KNOWN_RELIGIONS.filter((k) =>
    k === "christian" ? christianFull : religionFilterState[k]);
  return {
    fullReligions,
    otherChecked: Boolean(religionFilterState.unknown),
    christianPartial: Boolean(totals && !christianFull && !christianNone)
  };
}

function currentFilterClauses(selection = placeFilterSelection()) {
  if (allFiltersOn()) return null;
  const { fullReligions, otherChecked, christianPartial } = selection;
  // the tradition the summary counts a place under, so the filters, the dots'
  // colours and the counts agree on every spelling
  const rel = religionKeyExpression(KNOWN_RELIGIONS, religionTags || religionTagMap(null, KNOWN_RELIGIONS));
  const parts = [
    fullReligions.length ? ["match", rel, fullReligions, true, false] : false,
    otherChecked ? ["==", rel, "unknown"] : false
  ];
  if (christianPartial) {
    // partially-selected christianity: only the chosen buckets pass
    const denom = ["downcase", ["to-string", ["coalesce", ["get", "denomination"], ""]]];
    parts.push(["all", ["==", rel, "christian"],
      denominationMatch(denom, christianBuckets, denomFilterState)]);
  }
  return ["any", ...parts];
}

function placePassesFilters(props, selection) {
  const religion = traditionKey(props.religion, KNOWN_RELIGIONS);
  if (selection.fullReligions.includes(religion)) return true;
  if (religion === "unknown") return selection.otherChecked;
  if (religion === "christian" && selection.christianPartial) {
    const denom = String(props.denomination ?? "").toLowerCase();
    return denominationMatch(denom, christianBuckets, denomFilterState);
  }
  return false;
}

function applyFilters() {
  const selection = placeFilterSelection();
  const clauses = currentFilterClauses(selection);
  if (map.getLayer(LAYERS.places)) map.setFilter(LAYERS.places, clauses);
  if (map.getLayer(LAYERS.marks)) map.setFilter(LAYERS.marks, clauses);
  if (map.getLayer(LAYERS.shapes)) map.setFilter(LAYERS.shapes, clauses ? ["all", clauses, shapedCondition()] : shapedCondition());
  if (map.getLayer(LAYERS.overview)) map.setFilter(LAYERS.overview, clauses);
  if (map.getLayer(LAYERS.possible)) map.setFilter(LAYERS.possible, clauses);
  if (map.getLayer(LAYERS.possibleHalo)) map.setFilter(LAYERS.possibleHalo, clauses);
  if (activePossiblePopup && !placePassesFilters(activePossiblePopup.props, selection)) {
    activePossiblePopup.popup.remove();
  }
  if (possibleHoverProps && !placePassesFilters(possibleHoverProps, selection)) clearPossibleHover();
  updateCounts();
  // no hash writes until the boot parse has run, or an early style.load
  // would erase a shared link's filter param before it is read
  if (filtersBootstrapped) writeHashParam("f", filterStateToTokens().join(","));
}
let filtersBootstrapped = false;

// ---- filters in the url ------------------------------------------------
// the fragment carries the off-list (#f=muslim,catholic,other) beside the
// camera, so a filtered view is shareable and citable. helpers handle the
// fragment as raw segments because the camera value contains slashes that
// urlsearchparams would re-encode.
function readHashParam(key) {
  const seg = location.hash.slice(1).split("&").find((s) => s.startsWith(key + "="));
  if (!seg) return null;
  // a malformed escape (#f=%ZZ) is treated as an absent parameter
  try {
    return decodeURIComponent(seg.slice(key.length + 1));
  } catch (err) {
    return null;
  }
}
function writeHashParam(key, value) {
  const segs = location.hash.slice(1).split("&").filter((s) => s && !s.startsWith(key + "="));
  if (value) segs.push(key + "=" + value);
  const next = segs.length ? "#" + segs.join("&") : "#";
  if (next !== location.hash) history.replaceState(null, "", next);
}
function filterStateToTokens() {
  const off = countLabels.filter((c) => c.key !== "christian" && !religionFilterState[c.key]).map((c) => c.key);
  if (christianBuckets) {
    christianBuckets.forEach((b) => { if (!denomFilterState[b.code]) off.push(b.code.split(".")[1]); });
    if (!denomFilterState.__other) off.push("other");
  } else if (!religionFilterState.christian) {
    off.push("christian");
  }
  return off;
}
function applyTokensToFilterState(tokens) {
  const set = new Set(tokens.filter(Boolean));
  countLabels.forEach((c) => { if (c.key !== "christian") religionFilterState[c.key] = !set.has(c.key); });
  if (christianBuckets) {
    const wholeChristianOff = set.has("christian");
    christianBuckets.forEach((b) => {
      denomFilterState[b.code] = !(wholeChristianOff || set.has(b.code.split(".")[1]));
    });
    denomFilterState.__other = !(wholeChristianOff || set.has("other"));
    religionFilterState.christian = christianTotals().on > 0;
  } else {
    religionFilterState.christian = !set.has("christian");
  }
}

function clearFiltersIfAny() {
  if (allFiltersOn()) return;
  countLabels.forEach((c) => { religionFilterState[c.key] = true; });
  denomFilterState.__other = true;
  if (christianBuckets) christianBuckets.forEach((b) => { denomFilterState[b.code] = true; });
  buildFilterUi();
  applyFilters();
}

function filterChip(group, key, label, colour, state, onChange) {
  const chip = document.createElement("label");
  chip.className = "filter-chip" + (state[key] ? "" : " unchecked");
  const box = document.createElement("input");
  box.type = "checkbox";
  box.checked = Boolean(state[key]);
  box.dataset.filter = key;
  box.addEventListener("change", () => {
    state[key] = box.checked;
    chip.classList.toggle("unchecked", !box.checked);
    onChange();
    announce(`${label} ${box.checked ? "shown" : "hidden"} on the map.`);
  });
  chip.appendChild(box);
  if (colour) {
    const dot = document.createElement("span");
    dot.className = "dot";
    dot.style.background = colour;
    chip.appendChild(dot);
  }
  chip.appendChild(document.createTextNode(label));
  group.appendChild(chip);
}

// the row-leading box selects or clears everything, denominations
// included; the indeterminate dash shows a mixed state at a glance
function religionMasterChip(group) {
  const chip = document.createElement("label");
  chip.className = "filter-chip filter-chip-all";
  const box = document.createElement("input");
  box.type = "checkbox";
  const totals = christianTotals();
  let on = countLabels.filter((c) => c.key !== "christian" && religionFilterState[c.key]).length;
  let total = countLabels.length;
  if (totals) {
    on += totals.on > 0 ? (totals.on === totals.total ? 1 : 0.5) : 0;
  } else if (religionFilterState.christian) {
    on += 1;
  }
  box.checked = on === total;
  box.indeterminate = on > 0 && on < total;
  chip.classList.toggle("unchecked", on === 0);
  box.dataset.filter = "__all";
  box.addEventListener("change", () => {
    const target = box.checked;
    announce(target ? "Every tradition shown on the map." : "Every tradition hidden from the map.");
    countLabels.forEach((c) => { religionFilterState[c.key] = target; });
    if (christianBuckets) {
      christianBuckets.forEach((b) => { denomFilterState[b.code] = target; });
      denomFilterState.__other = target;
    }
    buildFilterUi();
    applyFilters();
  });
  chip.appendChild(box);
  chip.appendChild(document.createTextNode("All"));
  group.appendChild(chip);
}

// the christian chip doubles as the master of the denomination row
function christianMasterChip(group) {
  const c = countLabels.find((x) => x.key === "christian");
  const chip = document.createElement("label");
  chip.className = "filter-chip";
  const box = document.createElement("input");
  box.type = "checkbox";
  const totals = christianTotals();
  box.checked = totals.on === totals.total;
  box.indeterminate = totals.on > 0 && totals.on < totals.total;
  chip.classList.toggle("unchecked", totals.on === 0);
  box.dataset.filter = "__christian";
  box.addEventListener("change", () => {
    const target = box.checked;
    announce(`${c.label} ${target ? "shown" : "hidden"} on the map.`);
    christianBuckets.forEach((b) => { denomFilterState[b.code] = target; });
    denomFilterState.__other = target;
    religionFilterState.christian = target;
    buildFilterUi();
    applyFilters();
  });
  chip.appendChild(box);
  const dot = document.createElement("span");
  dot.className = "dot";
  dot.style.background = c.color;
  chip.appendChild(dot);
  chip.appendChild(document.createTextNode(c.label));
  group.appendChild(chip);
}

function onDenomChange() {
  // mirror any-on into the stored flag, then refresh so the christian
  // chip and the all box show the new mix
  religionFilterState.christian = christianTotals().on > 0;
  buildFilterUi();
  applyFilters();
}

function buildFilterUi() {
  const religionGroup = document.getElementById("religion-filters");
  const denomGroup = document.getElementById("denom-filters");
  if (!religionGroup || !denomGroup) return;
  // the box in focus is focused again once the boxes are rebuilt
  const focused = document.activeElement && document.activeElement.dataset ? document.activeElement.dataset.filter : null;
  const inDenoms = Boolean(focused && denomGroup.contains(document.activeElement));
  try {
    buildFilterBoxes(religionGroup, denomGroup);
  } finally {
    if (focused) {
      const again = Array.from((inDenoms ? denomGroup : religionGroup).querySelectorAll("input[data-filter]")).find((b) => b.dataset.filter === focused);
      if (again) again.focus({ preventScroll: true });
    }
  }
}
function buildFilterBoxes(religionGroup, denomGroup) {
  filterUiBuilt = true;
  religionGroup.innerHTML = "";
  denomGroup.innerHTML = "";
  religionMasterChip(religionGroup);
  countLabels.forEach((c) => {
    if (c.key === "christian" && christianBuckets) {
      christianMasterChip(religionGroup);
      return;
    }
    filterChip(religionGroup, c.key, c.label, c.color, religionFilterState, () => {
      buildFilterUi();
      applyFilters();
    });
  });
  if (christianBuckets) {
    christianBuckets.forEach((b) => {
      filterChip(denomGroup, b.code, b.label, null, denomFilterState, onDenomChange);
    });
    filterChip(denomGroup, "__other", "Other Christian", null, denomFilterState, onDenomChange);
  }
  syncDenomVisibility();
  syncFiltersToggleLabel();
}

function syncDenomVisibility() {
  const denomGroup = document.getElementById("denom-filters");
  if (!denomGroup) return;
  const totals = christianTotals();
  denomGroup.hidden = !(totals && totals.on > 0);
}

// collapsed by default so the panel stays spare; the label carries a
// count whenever anything is filtered, so collapsed filters are never
// invisible state
const filtersToggle = document.getElementById("filters-toggle");
// what the filters hide, as names: a tradition switched off whole, or
// "some Christian" when only some denominations are off. christianity
// switched off whole counts once, not once per denomination
function filtersHiddenNames() {
  const names = [];
  const totals = christianTotals();
  countLabels.forEach((c) => {
    if (c.key === "christian") {
      if (totals) {
        if (totals.on === 0) names.push(c.label);
        else if (totals.on < totals.total) names.push(`some ${c.label}`);
      } else if (!religionFilterState.christian) {
        names.push(c.label);
      }
      return;
    }
    if (!religionFilterState[c.key]) names.push(c.key === "unknown" ? "other or not recorded" : c.label);
  });
  return names;
}
function filtersOffCount() {
  return filtersHiddenNames().length;
}
// the words for what is hidden: one or two names, or a count
function filterChipLabel(names) {
  if (!names.length) return "";
  if (names.length === 1) return `${names[0]} hidden`;
  if (names.length === 2) return `${names[0]} and ${names[1]} hidden`;
  return `${names.length} filters on`;
}
function syncFiltersToggleLabel() {
  if (!filtersToggle) return;
  const wrap = document.getElementById("dock-filters");
  const open = wrap && !wrap.hidden;
  const names = filtersHiddenNames();
  const words = filterChipLabel(names);
  filtersToggle.textContent = `Filters${words ? `: ${words}` : ""} ${open ? "▴" : "▾"}`;
  filtersToggle.setAttribute("aria-expanded", open ? "true" : "false");
  const showAll = document.getElementById("filters-show-all");
  if (showAll) showAll.hidden = !names.length;
  // the indicator chip carries closed-panel filter state
  const clearChip = document.getElementById("filters-clear");
  if (clearChip) {
    const show = names.length > 0 && !dockIsOpen();
    clearChip.hidden = !show;
    if (show) {
      clearChip.textContent = `${words} ✕`;
      clearChip.setAttribute("aria-label", `${words}. Show all traditions`);
    }
  }
}
{
  const showAll = document.getElementById("filters-show-all");
  if (showAll) showAll.addEventListener("click", () => {
    clearFiltersIfAny();
    showClickHint("Showing all traditions");
  });
}
const filtersClearChip = document.getElementById("filters-clear");
if (filtersClearChip) {
  filtersClearChip.addEventListener("click", () => {
    clearFiltersIfAny();
    showClickHint("Showing all traditions");
  });
}
if (filtersToggle) {
  filtersToggle.addEventListener("click", () => {
    const wrap = document.getElementById("dock-filters");
    if (!wrap) return;
    wrap.hidden = !wrap.hidden;
    syncFiltersToggleLabel();
  });
}

// religion chips are built once the map has first drawn (or when the dock
// opens); the denomination row joins when the taxonomy fetch lands, so a
// quick first tap never finds an empty panel on a slow connection
let filterUiBuilt = false;
buildLater("filters", () => {
  if (!filterUiBuilt) buildFilterUi();
});
loadDenominationBuckets();

const COUNTS_MIN_INTERVAL_MS = 160;
let countsUserEnabled = false;
let countsLastUpdate = 0;
let countsScheduled = false;

// the summary of traditions in view. collapsed, on every width, the pill
// gives the total and the number of traditions ("212 mapped places · 6
// traditions") after the marks of the three that lead the view; opened, the
// panel gives a proportional bar, one row per tradition present, the
// traditions none of whose places are mapped here, and the source. every
// state is said in words: loading, unavailable, zoom in, or dots off; a
// count of zero appears only for a view that loaded and holds no places
let countsTopThree = null; // [{ key, label, color, count }], or null
let countsSampled = false; // the counts are an approximation (below zoom 8)
let summaryState = { state: "loading" };
// the collapsed line for a measured view
// (a partial count, while tiles are still arriving, says so; a sample, at
// low zoom, says so beside the number; one tradition shown alone is named)
function summaryCollapsedText(summary, opts = {}) {
  const s = summary || {};
  if (s.state === "loading") return "Loading…";
  if (s.state === "unavailable") return "Counts unavailable";
  if (s.state === "zoom") return "Zoom in to count places";
  if (s.state === "off") return "Place dots are off";
  const total = Number(s.total) || 0;
  if (!total) return s.partial ? "Counting places…" : "No mapped places in view";
  const number = total.toLocaleString("en-NZ");
  const noun = total === 1 ? "place" : "places";
  // some place tiles failed: the count covers only what loaded
  if (s.coverage === "partial") return `Partial coverage · ${number} ${noun} loaded`;
  if (s.focus) {
    const shown = (Number(s.focus.count) || 0).toLocaleString("en-NZ");
    return `Showing ${s.focus.word}: ${shown} of ${number}${s.sampled ? " (sample)" : ""}`;
  }
  if (s.partial) return `${number} ${noun} so far, still loading`;
  // under "Recorded starts" the count is of places started by the decade
  const places = s.timeEnd ? timeFiguresLine(s, total)
    : s.sampled ? `${number} ${noun} (sample)` : `${number} mapped ${noun}`;
  // under "Recorded starts" the two figures are the whole line
  if (s.timeEnd) return places;
  if (opts.lead) {
    const lead = summaryLeadText(s);
    if (lead) return `${s.sampled ? places : `${number} ${noun}`} · ${lead}`;
  }
  const traditions = Number(s.traditions) || 0;
  const tags = Number(s.otherTags) || 0;
  const parts = [places];
  if (traditions) parts.push(`${traditions} ${traditions === 1 ? "tradition" : "traditions"}`);
  if (tags) parts.push(`${tags} other ${tags === 1 ? "tag" : "tags"}`);
  return parts.join(" · ");
}
// the leading traditions in words for a phone's pill: "mostly Christian, 6
// Muslim" when one holds two thirds of three or more places, else the two
// largest with their counts ("40 Christian, 31 Hindu", or "1 Christian")
function summaryLeadText(summary) {
  const s = summary || {};
  const counts = s.counts || {};
  const labels = s.labels || [];
  const ranked = labels
    .filter((c) => c.key !== "unknown" && (counts[c.key] || 0) > 0)
    .sort((a, b) => (counts[b.key] || 0) - (counts[a.key] || 0));
  if (!ranked.length || !s.total) return "";
  const [first, second] = ranked;
  const head = s.total >= 3 && (counts[first.key] || 0) * 3 >= s.total * 2
    ? `mostly ${first.label}`
    : `${(counts[first.key] || 0).toLocaleString("en-NZ")} ${first.label}`;
  return second ? `${head}, ${(counts[second.key] || 0).toLocaleString("en-NZ")} ${second.label}` : head;
}
// "None mapped in view: Sikh, Shinto, Taoist": the named traditions with no
// place in the view; empty when every tradition has one
function noneMappedLine(counts, labels) {
  const none = (labels || []).filter((c) => c.key !== "unknown" && !(counts && counts[c.key] > 0)).map((c) => c.label);
  return none.length ? `None mapped in view: ${none.join(", ")}` : "";
}
// what the summary may say of the traditions it did not find: nothing while
// places load or when some failed to load, "Not shown in this sample" for a
// sample, else "None mapped in view"
function absenceLine(summary, labels) {
  const s = summary || {};
  if (s.state !== "ready" || !s.total || s.partial || s.coverage === "partial") return "";
  // under "Recorded starts" a tradition whose places are only faded is drawn,
  // so absence is judged on every place drawn, not on those started
  const line = noneMappedLine(s.timeEnd && s.drawnCounts ? s.drawnCounts : s.counts, labels);
  return line && s.sampled ? line.replace("None mapped in view", "Not shown in this sample") : line;
}
// rendered features to counts: one count per place (a grid-thinned dot adds
// the places it stands for, its n), each openstreetmap object once however
// many tile buffers repeat it, and religions outside the palette gathered as
// "other or not recorded" while each is still counted as a tradition
// "unknown" keeps both for the dots' colour; otherCounts names each
// tradition outside the palette and unrecorded counts the places with none.
// traditions is the number of traditions the opened panel names
// tag values that name no tradition count as "Tradition not recorded"; a
// spelling the palette does not list folds into the tradition it names. the
// taxonomy's religion aliases cover most spellings; this table covers the
// ones it does not. keys are lower case with spaces as underscores
const RELIGION_TAG_TABLE = { islamic: "muslim", moslem: "muslim", christianity: "christian", hinduism: "hindu", sikhism: "sikh", judaism: "jewish", buddhism: "buddhist", shintoism: "shinto", taoism: "taoist" };
const NOT_A_TRADITION = ["none", "no", "yes", "other", "others", "place_of_worship", "religious", "religion", "unspecified", "undefined", "n/a",
  "neutral", "secular", "non_religious", "nonreligious", "not_applicable", "unknown_religion", "none_specified"];
function religionTagKey(value) {
  return String(value === undefined || value === null ? "" : value).trim().toLowerCase().replace(/\s+/g, "_");
}
// tag value → palette key, or "" for a value that names no tradition
function religionTagMap(taxonomy, knownKeys) {
  const out = new Map();
  ((taxonomy && taxonomy.religions) || []).forEach((r) => {
    if (!r || !knownKeys.includes(r.code)) return;
    (r.osm_aliases || []).forEach((alias) => {
      const key = religionTagKey(alias);
      if (key && key !== r.code) out.set(key, r.code);
    });
  });
  Object.entries(RELIGION_TAG_TABLE).forEach(([alias, code]) => {
    if (knownKeys.includes(code) && !out.has(alias)) out.set(alias, code);
  });
  NOT_A_TRADITION.forEach((value) => out.set(value, ""));
  return out;
}
// the palette key a place draws, counts and filters under, as a style
// expression: its religion tag in lower case, each spelling the summary folds
// (aliases: tag → palette key, or "" for a value that names none) read as its
// tradition, anything else "unknown"
function religionKeyExpression(knownKeys, aliases) {
  const rel = ["downcase", ["to-string", ["coalesce", ["get", "religion"], ""]]];
  const groups = new Map(knownKeys.map((key) => [key, [key]]));
  (aliases || new Map()).forEach((code, tag) => {
    if (!code || !groups.has(code) || knownKeys.includes(tag)) return;
    groups.get(code).push(tag, tag.replace(/_/g, " "));
  });
  const out = ["match", rel];
  const used = new Set();
  groups.forEach((spellings, key) => {
    const list = spellings.filter((s) => s && !used.has(s) && used.add(s));
    if (list.length) out.push(list.length === 1 ? list[0] : list, key);
  });
  out.push("unknown");
  return out;
}
// the dot colour of each palette key, grey for the rest
function religionColourExpression(knownKeys, aliases, labels) {
  const out = ["match", religionKeyExpression(knownKeys, aliases)];
  knownKeys.forEach((key) => {
    const entry = (labels || []).find((c) => c.key === key);
    if (entry) out.push(key, entry.color);
  });
  const unknown = (labels || []).find((c) => c.key === "unknown");
  out.push(unknown ? unknown.color : "#9ca3af");
  return out;
}
// the raw spellings seen in the tiles for each tradition outside the palette,
// so one shown alone can be picked out on the map by its own tags
const otherTagSpellings = new Map();
// opts.single: each dot counts as one place, whatever it stands for (a
// stand-in from a wider zoom where a tile failed stands for places that did
// not load)
function traditionTally(features, knownKeys, aliases = new Map(), opts = {}) {
  const counts = { unknown: 0 };
  knownKeys.forEach((key) => { counts[key] = 0; });
  const otherCounts = {};
  const otherRaw = {};
  let unrecorded = 0;
  const seen = new Set();
  let total = 0;
  (features || []).forEach((feature) => {
    const p = (feature && feature.properties) || {};
    // a place drawn twice (two tiles, or a tile and its stand-in from a
    // wider zoom) counts once: by its id, else by where it stands, as the
    // list keys its rows
    const point = feature && feature.geometry && feature.geometry.type === "Point" ? feature.geometry.coordinates : null;
    const identity = p.osm_type && p.osm_id !== undefined && p.osm_id !== null && p.osm_id !== ""
      ? `${p.osm_type}/${p.osm_id}`
      : (p.id !== undefined && p.id !== null && p.id !== "" ? `id/${p.id}`
        : (point ? `at/${Number(point[0]).toFixed(6)},${Number(point[1]).toFixed(6)}` : null));
    if (identity) {
      if (seen.has(identity)) return;
      seen.add(identity);
    }
    const n = Number(p.n);
    const places = !opts.single && Number.isFinite(n) && n > 1 ? n : 1;
    const raw = String(p.religion === undefined || p.religion === null ? "" : p.religion).trim().toLowerCase();
    const folded = aliases.size ? aliases.get(raw.replace(/\s+/g, "_")) : undefined;
    const religion = folded === undefined ? raw : folded;
    total += places;
    if (knownKeys.includes(religion)) {
      counts[religion] += places;
    } else {
      counts.unknown += places;
      if (religion && religion !== "unknown") {
        const key = otherTraditionKey(religion);
        otherCounts[key] = (otherCounts[key] || 0) + places;
        if (!otherRaw[key]) otherRaw[key] = [];
        if (!otherRaw[key].includes(raw)) otherRaw[key].push(raw);
      } else {
        unrecorded += places;
      }
    }
  });
  const others = Object.keys(otherCounts).sort();
  // a tradition is a palette tradition or another with a name of its own;
  // the other tags are counted apart ("6 traditions · 11 other tags")
  const named = others.filter((key) => otherTraditionName(key));
  const traditions = knownKeys.filter((key) => counts[key] > 0).length + named.length;
  return { counts, total, traditions, others, otherCounts, otherRaw, otherTags: others.length - named.length, unrecorded };
}
// the summary's name for assistive technology, with the verb its press does
function countsToggleName(text) {
  return `${countsUserEnabled ? "Hide" : "Show"} the summary of mapped places: ${text}`;
}
// the list opened from a comparison, while it is open with its tradition
// shown: the comparison's count and total, else null
function pairListHold() {
  const pair = placesContext && placesContext.pair;
  if (!pair || !placesIsOpen() || traditionFocus !== pair.focus) return null;
  return pair;
}
function summaryForPill() {
  const s = { ...summaryState, labels: countLabels };
  // the pill reads the comparison's count while its list is open, so the
  // sentence, the list and the pill give one number however the map moved
  const held = pairListHold();
  if (held) {
    return { ...s, state: "ready", total: held.total, sampled: false, partial: false, coverage: null, focus: { word: held.word, count: held.count } };
  }
  if (traditionFocus && s.state === "ready") {
    s.focus = { word: traditionWordFor(traditionFocus), count: focusCountOf(s, traditionFocus) };
  }
  return s;
}
function focusCountOf(s, key) {
  if (!s || !s.counts) return 0;
  if (key === "other") return Object.values(s.otherCounts || {}).reduce((a, b) => a + b, 0);
  if (String(key).startsWith("other:")) return (s.otherCounts || {})[String(key).slice(6)] || 0;
  if (key === "unrecorded") return s.unrecorded || 0;
  return s.counts[key] || 0;
}
function renderCountsToggle() {
  const s = summaryForPill();
  const retry = document.getElementById("counts-retry");
  // the map's banner carries its own Retry; the pill's waits until it is gone
  const banner = document.getElementById("map-banner");
  const bannerShown = Boolean(banner && !banner.hidden);
  if (retry) retry.hidden = bannerShown || !((s.state === "ready" && s.coverage === "partial") || (s.state === "unavailable" && placesLoadProblem));
  const marks = (countsTopThree || []).map((c) => traditionMarkSvg(c.key, c.color)).join("");
  const draw = (text) => {
    countsToggle.innerHTML =
      (marks ? `<span class="key-marks" aria-hidden="true">${marks}</span>` : "") +
      `<span class="key-text">${escText(text)}</span>` +
      `<span class="key-caret" aria-hidden="true">${countsUserEnabled ? "▴" : "▾"}</span>`;
    countsToggle.setAttribute("aria-label", countsToggleName(text));
  };
  // a phone's pill names the leading traditions when its width allows: the
  // longer line stays only if it makes the pill no taller
  const area = s.state === "ready" ? summaryArea : null;
  let plain = pillAreaText(area, summaryCollapsedText(s));
  // the same words at the same width fit as they did last time: the pill is
  // left as it is, with no measuring
  const fitKey = [plain, IS_MOBILE ? summaryCollapsedText(s, { lead: true }) : "", area || "", marks, countsUserEnabled, window.innerWidth, window.innerHeight, countsToggle.parentElement ? countsToggle.parentElement.clientWidth : 0].join("|");
  if (pillFit.key === fitKey && pillFit.html === countsToggle.innerHTML) return;
  try {
    fitCountsToggle(s, area, plain, draw);
  } finally {
    pillFit.key = fitKey;
    pillFit.html = countsToggle.innerHTML;
  }
}
// the last fitted pill: its words, width and markup
const pillFit = { key: null, html: null };
const PILL_MAX_LINES = 2;
function fitCountsToggle(s, area, plain, draw) {
  // under 300 px (a phone at 200 per cent) the pill keeps to two lines: the
  // count alone, the traditions in its spoken name and the opened summary
  if (window.innerWidth < 300) {
    const short = pillAreaText(area, String(summaryCollapsedText(s)).split(" · ")[0]);
    if (short !== plain) {
      draw(short);
      countsToggle.setAttribute("aria-label", countsToggleName(plain));
      return;
    }
  }
  // under 300 px (a phone at 200 per cent) the pill keeps to the short line
  const lead = IS_MOBILE && window.innerWidth >= 300 ? pillAreaText(area, summaryCollapsedText(s, { lead: true })) : plain;
  // the pill keeps to PILL_MAX_LINES lines: the traditions' clause goes first
  const overLines = () => {
    const text = countsToggle.querySelector(".key-text");
    if (!text) return false;
    const style = getComputedStyle(text);
    const line = parseFloat(style.lineHeight) || (parseFloat(style.fontSize) || 16) * 1.25;
    return text.getBoundingClientRect().height > line * PILL_MAX_LINES + 2;
  };
  draw(plain);
  if (lead !== plain) {
    const plainHeight = countsToggle.getBoundingClientRect().height;
    draw(lead);
    const text = countsToggle.querySelector(".key-text");
    const taller = countsToggle.getBoundingClientRect().height > plainHeight + 1;
    if (taller || overLines() || (text && text.scrollWidth > text.clientWidth + 1)) draw(plain);
    else return;
  }
  // a line the pill would clip, or one over its lines, is shortened by whole
  // clauses, never by an ellipsis; its spoken name keeps the whole line
  const clipped = () => {
    const text = countsToggle.querySelector(".key-text");
    return Boolean(text) && (text.scrollWidth > text.clientWidth + 1 || text.scrollHeight > text.clientHeight + 1 || overLines());
  };
  if (!clipped()) return;
  for (const shorter of pillShortForms(plain)) {
    draw(shorter);
    countsToggle.setAttribute("aria-label", countsToggleName(plain));
    if (!clipped()) return;
  }
}
function syncCountsToggleLabel() {
  if (!countsToggle) return;
  countsToggle.setAttribute("aria-expanded", countsUserEnabled ? "true" : "false");
  renderCountsToggle();
}

// "Explore another city": the search opens on its row of cities
{
  const another = document.getElementById("counts-another-city");
  if (another) another.addEventListener("click", () => {
    closeSummary();
    setDockOpen(true);
    const chip = document.querySelector("#cityChips .dock-chip");
    const target = chip && chip.offsetParent !== null ? chip : searchInput;
    if (target) target.focus({ preventScroll: true });
  });
  // "Compare with another city": this city's view is pinned and the pair
  // opens on its cities, so the next city chosen reads beside it
  const compare = document.getElementById("counts-compare-city");
  if (compare) compare.addEventListener("click", () => {
    if (!pinnedView) {
      const pin = document.querySelector('#countsPin [data-pin="pin"]');
      if (pin) pin.click();
    }
    if (!pinnedView) return;
    openPairSheet(compare);
    showPairCities(compare);
  });
}
// "Compare and more" starts open on a desktop, folded on a phone: open, it
// takes a 375 px phone's summary sheet to its full height (about four
// fifths of the screen against three fifths folded), covering the map
{
  const more = document.getElementById("counts-more");
  if (more && !IS_MOBILE) more.open = true;
}
if (countsToggle) {
  // the pill reads "Loading map…" from the page's own first screen; its first
  // fitting waits for the next frame, so the start-up task forces no layout
  requestAnimationFrame(syncCountsToggleLabel);
  countsToggle.addEventListener("click", () => {
    if (countsToggle.disabled) return;
    countsUserEnabled = !countsUserEnabled;
    // each later opening shows the next of the view's facts
    if (countsUserEnabled) {
      if (countsOpenedBefore) countsFactCursor += 1;
      countsOpenedBefore = true;
      countsDatedCursor = null;
    }
    // on a phone the summary replaces an open card, and on a desktop the
    // two would overlap at the top left
    if (countsUserEnabled && activePlacePopup) activePlacePopup.remove();
    // a phone shows one sheet at a time: recorded starts close too
    if (countsUserEnabled && IS_MOBILE && timeState.on) setTimeOn(false, null, { quiet: true });
    // the other dark panels give way in syncSummaryOpen
    syncSummaryOpen();
    syncCountsToggleLabel();
    updateCounts();
    if (countsUserEnabled) {
      // shown at once, so its heading can take focus before the counts
      // redraw
      if (countsPanel) countsPanel.style.display = "block";
      const heading = document.getElementById("counts-heading");
      if (heading) heading.focus({ preventScroll: true });
    }
  });
}
{
  const retry = document.getElementById("counts-retry");
  if (retry) retry.addEventListener("click", () => retryMapLoad());
}
// the open summary and the census bar share a phone's top: the summary folds
// the census panel and its bar while it is open, and the census panel, opened,
// closes the summary
// the country list (apps/shared/datamaps-switcher.js) is a sheet of its own on
// a phone: opening another sheet closes it, and its opening closes the others
function closeCountriesList() {
  if (typeof document === "undefined" || !document.body || !document.body.classList.contains("countries-open")) return;
  document.dispatchEvent(new CustomEvent("pow:countries-close"));
}
// one dark panel at a time, on a desktop as on a phone: every panel's opener
// calls this first, and each other panel that is open closes without taking
// focus; the opening panel then focuses its own heading, and its own close
// returns focus to the control that opened it
function darkPanels() {
  return [
    { name: "pair", isOpen: () => pairOpen, close: () => closePairSheet(false) },
    { name: "compare", isOpen: () => Boolean(compareState.a), close: () => endCompare() },
    { name: "summary", isOpen: () => countsUserEnabled, close: () => closeSummary() },
    { name: "places", isOpen: () => placesIsOpen(), close: () => closePlacesPanel(false) },
    { name: "contribute", isOpen: () => contributeIsOpen(), close: () => setContributeOpen(false) },
    { name: "countries", isOpen: () => Boolean(document.body && document.body.classList.contains("countries-open")), close: () => closeCountriesList() },
    // on a phone the search dock is a sheet of its own
    { name: "dock", isOpen: () => IS_MOBILE && dockIsOpen(), close: () => setDockOpen(false) },
    // and so is the census panel, which folds
    { name: "census", isOpen: () => IS_MOBILE && censusPanelOpen && Boolean(censusPanel && !censusPanel.hidden), close: () => foldCensusOnPhone() },
  ];
}
// the names of the panels that gave way; a panel whose state is not yet set
// up during start-up cannot be open
function claimPanelSide(name, panels = darkPanels()) {
  const closed = [];
  panels.forEach((panel) => {
    let open = false;
    try { open = panel.name !== name && Boolean(panel.isOpen()); } catch (err) { open = false; }
    if (!open) return;
    panel.close();
    closed.push(panel.name);
  });
  return closed;
}
document.addEventListener("pow:countries", (event) => {
  if (!event.detail || !event.detail.open) return;
  claimPanelSide("countries");
  if (!IS_MOBILE) return;
  if (activePlacePopup) activePlacePopup.remove();
  foldCensusOnPhone();
  if (timeState.on) setTimeOn(false, null, { quiet: true });
  if (dockIsOpen()) setDockOpen(false);
});
function syncSummaryOpen() {
  if (countsUserEnabled && !document.body.classList.contains("summary-open")) claimPanelSide("summary");
  // Dismiss immediately, even when a recount is waiting for the next frame.
  if (!countsUserEnabled && countsPanel) countsPanel.style.display = "none";
  document.body.classList.toggle("summary-open", countsUserEnabled);
  if (countsUserEnabled) foldCensusOnPhone();
  if (typeof syncCensusPanel === "function") syncCensusPanel();
  if (typeof syncShapesKey === "function" && map && map.getZoom) syncShapesKey();
}
// open the summary as its pill does, focus on its heading
function openSummary() {
  if (!countsToggle) return;
  if (!countsUserEnabled) countsToggle.click();
  const heading = document.getElementById("counts-heading");
  if (heading) heading.focus({ preventScroll: true });
}
function closeSummary() {
  if (!countsUserEnabled) return;
  countsUserEnabled = false;
  syncSummaryOpen();
  syncCountsToggleLabel();
  updateCounts();
}

// below zoom 8 the dots are grid-thinned representatives (the overview below
// zoom 6, the places tier's z6 and z7 from 6): the panel sums the places each
// dot stands for, but dots repeated in neighbouring tile buffers and the
// thinning itself keep it an approximation, so the line says "places shown"
// and not a total
const SAMPLED_BELOW_ZOOM = 8;
// the camera zoom alone cannot say which tiles supplied the rendered features:
// while a z8 tile loads or fails, the map keeps drawing the sampled z6 or z7
// parent. the places counts are a total only when every tile the places source
// is drawing is at or above SAMPLED_BELOW_ZOOM. tileZooms lists the canonical
// zoom of each drawn tile; an empty list (nothing drawn, or the source cache is
// unreachable) counts as sampled, the safe label
function placesCountsSampled(zoom, tileZooms) {
  if (zoom < SAMPLED_BELOW_ZOOM) return true;
  if (!tileZooms || !tileZooms.length) return true;
  return tileZooms.some((z) => z < SAMPLED_BELOW_ZOOM);
}
// canonical zooms of the tiles the places source is drawing now. maplibre does
// not expose this publicly, so the lookup is defensive and returns null when
// the internal source cache is not where it is expected
function drawnPlacesTileZooms() {
  try {
    const cache = map.style && map.style.sourceCaches && map.style.sourceCaches[SOURCES.places];
    if (!cache || typeof cache.getVisibleCoordinates !== "function") return null;
    return cache.getVisibleCoordinates().map((id) => id.canonical.z);
  } catch (err) {
    return null;
  }
}
// the quiet qualifier beside the key's possible-or-former switch: switched
// on below the rings' first zoom it says where they appear, otherwise that
// they are not counted
function possibleQualifier(on, zoom) {
  return possibleWaitingForZoom(on, zoom) ? POSSIBLE_ZOOM_QUALIFIER : POSSIBLE_COUNT_QUALIFIER;
}
function syncPossibleQualifier() {
  const note = document.getElementById("countsPossibleNote");
  if (!note) return;
  // the row shows and hides with the list it sits under
  const row = document.getElementById("countsPossible");
  if (row && countsList) row.style.display = countsList.style.display === "none" ? "none" : "";
  const text = possibleQualifier(placesDotState.possible, map.getZoom());
  if (note.textContent !== text) note.textContent = text;
}
// a screen under SUMMARY_SHORT_PX high, which a desktop at 200 per cent is
// too: the summary's footer scrolls with it and its coverage sentence folds
const SUMMARY_SHORT_QUERY = "(max-height: 480px)";
function summaryFoldsScope() {
  return Boolean(window.matchMedia && window.matchMedia(SUMMARY_SHORT_QUERY).matches);
}
// "About these counts": a link to the guide's sentence, or on a short screen
// a disclosure with the coverage sentence and that link
function renderCountsAbout(coverage) {
  const about = document.getElementById("countsAbout");
  if (!about) return;
  const key = coverage ? `fold|${coverage}` : "link";
  if (about.dataset.shown === key) return;
  const open = Boolean(about.querySelector("details[open]"));
  about.dataset.shown = key;
  about.innerHTML = coverage
    ? `<details class="counts-about-fold"${open ? " open" : ""}><summary>About these counts</summary><span class="count-scope">${escText(coverage)}</span>` +
      `<a class="counts-link" href="${escText(COUNTS_ABOUT_HREF)}">How the counts are made</a></details>`
    : `<a class="counts-link" href="${escText(COUNTS_ABOUT_HREF)}">About these counts</a>`;
}
if (window.matchMedia) {
  const short = window.matchMedia(SUMMARY_SHORT_QUERY);
  const again = () => { if (countsUserEnabled) updateCounts(); };
  if (short.addEventListener) short.addEventListener("change", again);
}
// the rows of the opened summary, from a measured view
function renderCounts(summary) {
  const s = summary || { state: "loading" };
  const ready = s.state === "ready";
  const counts = ready ? s.counts : null;
  const total = ready ? s.total : 0;
  const share = document.getElementById("countsShare");
  const none = document.getElementById("countsNone");
  const sample = document.getElementById("countsSample");
  const footer = document.getElementById("countsFooter");
  // the row in focus is focused again once the rows are rebuilt
  const focusedRow = document.activeElement && countsList.contains(document.activeElement) ? document.activeElement : null;
  const focusKey = focusedRow ? (focusedRow.classList.contains("count-row-other") ? "__other" : focusedRow.getAttribute("data-key")) : null;
  countsList.innerHTML = "";
  if (share) share.innerHTML = "";
  if (countsHint) {
    const message = ready
      ? (total ? "" : s.partial ? "Counting places…" : "No mapped places in this view. An area without dots may be unmapped.")
      : summaryCollapsedText(s);
    countsHint.textContent = message;
    countsHint.style.display = message ? "block" : "none";
  }
  // tradition rows, largest first; then "Other traditions (n)", which opens
  // to name each with its count, and "Tradition not recorded" last
  const rows = ready ? summaryRows(s, countLabels) : [];
  // the other traditions, opened, each offer one named place in view
  // a group of one named tradition reads as that tradition, its place offered
  const singleOther = (row) => row.key === "other" && row.names.length === 1 && row.names[0].named;
  countsOtherPlaces = ready && (countsOthersOpen || rows.some(singleOther)) ? otherTraditionPlaces(otherPlaceItems(), map.getCenter()) : new Map();
  rows.forEach((c) => {
    const value = c.count;
    if (share) {
      const part = document.createElement("span");
      part.style.flexGrow = String(value);
      // the map's own fill colour; a thin light ring sets it off the dark card
      part.style.background = c.color;
      share.appendChild(part);
    }
    const item = document.createElement("li");
    const pressed = traditionFocus === c.key;
    const dimmed = traditionFocus && !pressed ? " dimmed" : "";
    if (singleOther(c)) {
      const o = c.names[0];
      const place = countsOtherPlaces.get(o.key);
      const key = `other:${o.key}`;
      const on = traditionFocus === key;
      item.className = "count-other count-other-single";
      item.innerHTML =
        `<button type="button" class="count-row${traditionFocus && !on ? " dimmed" : ""}" data-key="${escText(key)}" aria-pressed="${on ? "true" : "false"}" aria-label="${escText(countRowName(o.word, o.count))}">` +
        `<span class="legend">${traditionMarkSvg("other", c.color)}<span dir="auto">${escText(o.word)}</span></span>` +
        `<span class="count-value">${o.count.toLocaleString("en-NZ")}</span></button>` +
        (place ? `<button type="button" class="count-other-place" data-other-place="${escText(o.key)}" aria-label="${escText(`Open ${place.name}, a ${o.word} place in view`)}"><span class="count-other-place-lead" aria-hidden="true">Open </span><span dir="auto">${escText(place.name)}</span></button>` : "");
    } else if (c.key === "other") {
      item.className = "count-other";
      item.innerHTML =
        `<button type="button" class="count-row count-row-other${dimmed}" aria-expanded="${countsOthersOpen ? "true" : "false"}" aria-controls="countsOthers">` +
        `<span class="legend">${traditionMarkSvg("other", c.color)}${escText(c.word)}<span class="count-caret" aria-hidden="true">${countsOthersOpen ? "▾" : "▸"}</span></span>` +
        `<span class="count-value">${value.toLocaleString("en-NZ")}</span></button>` +
        `<div id="countsOthers" class="count-others"${countsOthersOpen ? "" : " hidden"}><p class="count-others-note">As tagged in OpenStreetMap</p><ul>` +
        c.names.map((o) => {
          // one named place of this tradition in view, to open
          const place = countsOtherPlaces.get(o.key);
          const open = place ? `<button type="button" class="count-other-place" data-other-place="${escText(o.key)}" aria-label="${escText(`Open ${place.name}, a ${o.word} place in view`)}"><span class="count-other-place-lead" aria-hidden="true">Open </span><span dir="auto">${escText(place.name)}</span></button>` : "";
          return o.named
            ? `<li><button type="button" class="count-row count-other-row" data-key="other:${escText(o.key)}" aria-pressed="${traditionFocus === `other:${o.key}` ? "true" : "false"}" aria-label="${escText(countRowName(o.word, o.count))}"><span dir="auto">${escText(o.word)}</span><span class="count-value" aria-hidden="true">${o.count.toLocaleString("en-NZ")}</span></button>${open}</li>`
            : `<li class="count-other-tag"><span class="count-other-tag-line"><span dir="auto">${escText(o.word)}</span><span class="sr-only">: </span><span class="count-value">${o.count.toLocaleString("en-NZ")}</span><span class="sr-only"> ${o.count === 1 ? "place" : "places"}</span></span>${open}</li>`;
        }).join("") +
        `</ul><button type="button" class="counts-link" data-key="other" aria-pressed="${pressed ? "true" : "false"}">Show these alone</button></div>`;
    } else {
      item.innerHTML =
        `<button type="button" class="count-row${dimmed}" data-key="${c.key}" aria-pressed="${pressed ? "true" : "false"}" aria-label="${escText(countRowName(c.word, value))}">` +
        `<span class="legend">${traditionMarkSvg(c.key === "unrecorded" ? "unknown" : c.key, c.color)}${escText(c.word)}</span>` +
        `<span class="count-value">${value.toLocaleString("en-NZ")}</span></button>`;
    }
    countsList.appendChild(item);
  });
  countsList.style.display = rows.length ? "grid" : "none";
  if (share) share.hidden = !rows.length;
  if (focusKey) {
    const again = focusKey === "__other"
      ? countsList.querySelector(".count-row-other")
      : Array.from(countsList.querySelectorAll("[data-key]")).find((el) => el.getAttribute("data-key") === focusKey);
    if (again) again.focus({ preventScroll: true });
  }
  // one changing line under the rows, labelled as recorded in openstreetmap
  let factEl = document.getElementById("countsFact");
  if (!factEl && countsList.parentNode) {
    factEl = document.createElement("p");
    factEl.id = "countsFact";
    factEl.className = "count-fact";
    // a short phone (under 700 px tall) keeps "Compare and more" above the
    // footer, so the fact line follows the disclosure there
    const moreEl = document.getElementById("counts-more");
    if (IS_MOBILE && window.innerHeight < 700 && moreEl) moreEl.after(factEl);
    else countsList.after(factEl);
  }
  if (factEl) {
    const facts = ready && !s.sampled && !s.partial && !s.coverage && s.facts ? s.facts : { facts: [], dated: [] };
    const fact = countsDatedCursor !== null && facts.dated.length
      ? datedFactLine(facts.dated, countsDatedCursor)
      : (facts.facts.length ? facts.facts[countsFactCursor % facts.facts.length] : null);
    factEl.hidden = !fact;
    // the place's name is a button that opens its card
    countsFactPlace = fact && fact.place && fact.place.feature ? fact.place.feature : null;
    // the punctuation after a name rides inside its button, so no line starts
    // with it however the name wraps
    const punct = fact ? (fact.tail.match(/^[,;:.]/) || [""])[0] : "";
    const name = countsFactPlace
      ? `<button type="button" class="count-fact-name">${nameWithPunctHtml(fact.name, punct ? `<span class="count-fact-punct" aria-hidden="true">${escText(punct)}</span>` : "")}</button>`
      : (fact ? `<span dir="auto">${escText(fact.name)}</span>${escText(punct)}` : "");
    const steps = [];
    if (facts.dated.length > 1) steps.push(`<button type="button" class="counts-link count-fact-step" data-step="dated">Next dated place</button>`);
    if (facts.facts.length > 1) steps.push(`<button type="button" class="counts-link count-fact-step" data-step="fact">Another fact</button>`);
    // on a phone, stepping through dated places shrinks the summary to this
    // line, so the ringed dot shows above it; one press brings the rest back
    const stepping = IS_MOBILE && countsDatedCursor !== null && Boolean(fact);
    if (stepping) steps.push(`<button type="button" class="counts-link count-fact-step" data-step="whole">Show all counts</button>`);
    if (countsPanel) countsPanel.classList.toggle("counts-stepping", stepping);
    const keep = document.activeElement && factEl.contains(document.activeElement) ? document.activeElement.getAttribute("data-step") : null;
    factEl.innerHTML = fact
      ? `<span class="count-fact-line">${escText(fact.lead)} ${name}${escText(fact.tail.slice(punct.length))} <span class="fact-source">as recorded in OpenStreetMap</span></span>` +
        (steps.length ? `<span class="count-fact-steps">${steps.join("")}</span>` : "")
      : "";
    if (keep) {
      const again = factEl.querySelector(`[data-step="${keep}"]`);
      if (again) again.focus();
    }
  }
  // the way into "Recorded starts": a row of the summary, from city zoom
  let startsEl = document.getElementById("countsStarts");
  const moreBody = document.getElementById("counts-more-body");
  if (!startsEl && moreBody) {
    startsEl = document.createElement("p");
    startsEl.id = "countsStarts";
    startsEl.className = "counts-starts";
    startsEl.innerHTML = '<button type="button" class="counts-link" id="countsStartsGo">See places by recorded start</button>';
    moreBody.appendChild(startsEl);
    startsEl.querySelector("button").addEventListener("click", () => {
      closeSummary();
      setTimeOn(true, countsToggle);
    });
  }
  if (startsEl) {
    startsEl.hidden = !(ready && total && !s.sampled && typeof timeAvailable === "function" && !timeState.on && timeAvailable());
  }
  if (none) {
    const line = absenceLine(s, countLabels);
    none.textContent = line;
    none.hidden = !line;
  }
  // one label for the total; a sampled view says so and how to see all
  const totalWords = ready
    ? (s.timeEnd ? timeFiguresLine(s, total) : s.sampled ? `${total.toLocaleString("en-NZ")} shown at this zoom` : summaryTotalLine(total, summaryArea, summaryAreaIsCity))
    : "";
  // the scope and coverage sit under the figure, so the figure is never read
  // without them
  const coverageWords = ready && total && !s.timeEnd ? summaryCoverageWords(s) : "";
  // on a short screen (a phone on its side, or 200 per cent and more) the
  // coverage sentence folds behind "About these counts", so the rows show
  const folded = summaryFoldsScope();
  // possible or former rings on the map are never in the total, and it says so
  const ringsWords = ready && total && typeof possibleRingsWanted === "function" && possibleRingsWanted() ? "; possible or former places shown, not counted" : "";
  countsTotal.innerHTML = totalWords
    ? `<span class="count-total-figure">${escText(totalWords + ringsWords)}</span>${coverageWords && !folded ? `<span class="count-scope">${escText(coverageWords)}</span>` : ""}`
    : "";
  renderCountsAbout(folded ? coverageWords : "");
  countsTotal.style.display = ready && total ? "block" : "none";
  if (sample) {
    const notes = [];
    // loading, partial and sampled counts are named beside the total
    if (ready && s.partial && !total) notes.push("Places are still loading; the count will grow.");
    if (ready && s.timeEnd) notes.push(s.timePresent ? `Lists every place; ${timeCountLine(s.timeUndated, s.timeDrawn)}.` : `Counts places whose OpenStreetMap record gives a start by ${s.timeEnd}; ${timeCountLine(s.timeUndated, s.timeDrawn)}.`);
    if (filtersOffCount()) notes.push(`Filters are on: ${filterChipLabel(filtersHiddenNames())}.`);
    sample.textContent = notes.join(" ");
    sample.hidden = !notes.length;
  }
  // a city's summary ends with the way to another city
  const another = document.getElementById("countsCity");
  if (another) another.hidden = !(ready && summaryArea && summaryAreaIsCity && cityPresets && cityPresets.length > 1);
  if (footer) {
    // the short line shows; the whole sentence is what a screen reader hears
    const whole = `OpenStreetMap${PLACE_SNAPSHOT ? `, snapshot ${PLACE_SNAPSHOT.words}` : ""}. An area without dots may be unmapped, not without worship.`;
    footer.innerHTML = `<span aria-hidden="true">${escText(summaryFooterLine(PLACE_SNAPSHOT))}</span><span class="sr-only">${escText(whole)}</span>`;
    footer.title = whole;
  }
  renderPinSection(s);
  // the possible or former rings are never counted; their row sits below
  // the list and says so, or, switched on further out, where they appear
  syncPossibleQualifier();
  const ranked = rows.filter((c) => c.key !== "other" && c.key !== "unrecorded").slice(0, 3);
  countsTopThree = ranked.length ? ranked : null;
  countsSampled = Boolean(ready && s.sampled);
  syncCountsToggleLabel();
}

// the summary's changing line, from the places in view as recorded in
// openstreetmap: the earliest recorded start, the most recent and the only
// place of a tradition, in turn, and the dated places in order of their
// recorded start. places is [{ name, religion, start }]; keyFor and wordFor
// read a religion tag. facts is empty when nothing in view supports a line
function summaryFacts(places, keyFor, wordFor, thisYear = new Date().getFullYear()) {
  const dated = [];
  const seen = new Set();
  const byKey = new Map();
  (places || []).forEach((place) => {
    // a place shown as an area is counted but named in no line
    if (place.approximate) return;
    const name = String(place.name || "").trim();
    const match = /^\s*(\d{3,4})(?:\b|-)/.exec(String(place.start === undefined || place.start === null ? "" : place.start));
    const year = match ? Number(match[1]) : NaN;
    // a place drawn by two tiles counts once
    const id = `${name}|${year}|${place.religion || ""}`;
    if (name && Number.isFinite(year) && year <= thisYear && !seen.has(id)) {
      seen.add(id);
      dated.push({ name, year, place });
    }
    const key = keyFor(place.religion);
    if (!key || key === "unknown" || key === "other" || !name) return;
    const list = byKey.get(key) || new Map();
    list.set(name, place);
    byKey.set(key, list);
  });
  dated.sort((a, b) => a.year - b.year || a.name.localeCompare(b.name));
  const facts = [];
  // the place itself goes with each line, so its name can open its card
  if (dated.length) {
    const first = dated[0];
    facts.push({ kind: "earliest", lead: "Earliest recorded start here:", name: first.name, tail: `, ${first.year}`, place: first.place });
  }
  if (dated.length > 1) {
    const last = dated[dated.length - 1];
    facts.push({ kind: "latest", lead: "Most recent recorded start here:", name: last.name, tail: `, ${last.year}`, place: last.place });
  }
  if (byKey.size >= 2) {
    [...byKey.entries()]
      .filter(([, list]) => list.size === 1)
      .sort((a, b) => String(wordFor(a[0])).localeCompare(String(wordFor(b[0]))))
      .forEach(([key, list]) => {
        const [[name, place]] = [...list.entries()];
        facts.push({ kind: "only", lead: `The only ${wordFor(key)} place in view:`, name, tail: "", place });
      });
  }
  return { facts, dated };
}
// the line for the dated place at index, stepping through them in order of
// their recorded start
function datedFactLine(dated, index) {
  if (!dated || !dated.length) return null;
  const i = ((index % dated.length) + dated.length) % dated.length;
  const d = dated[i];
  return { kind: "dated", lead: `Recorded start ${i + 1} of ${dated.length} here:`, name: d.name, tail: `, ${d.year}`, place: d.place, index: i };
}
// the earlier single-line reading, kept for the first line shown
function summaryFact(places, keyFor, wordFor, thisYear = new Date().getFullYear()) {
  const { facts } = summaryFacts(places, keyFor, wordFor, thisYear);
  return facts[0] || null;
}
// which line shows: the visitor steps the facts with "Another fact" (and each
// opening of the summary shows the next), or the dated places with "Next
// dated place"; a move of the map starts the stepping afresh
let countsFactCursor = 0;
let countsDatedCursor = null;
let countsOpenedBefore = false;
// the place the summary's changing line names; a click on its name opens
// its card, as a row of the list does
let countsFactPlace = null;
document.addEventListener("click", (event) => {
  const step = event.target && event.target.closest ? event.target.closest(".count-fact-step") : null;
  if (!step) return;
  const facts = summaryState && summaryState.facts;
  if (!facts) return;
  if (step.getAttribute("data-step") === "whole") {
    // back from stepping through dated places to the whole summary
    countsDatedCursor = null;
    renderCounts(summaryState);
    ringDatedStep(null);
    const again = document.querySelector('#countsFact [data-step="dated"]');
    if (again) again.focus({ preventScroll: true });
    return;
  }
  if (step.getAttribute("data-step") === "dated") {
    if (countsDatedCursor === null) {
      // from the line showing, the next place in order of recorded start
      const at = facts.dated.findIndex((d) => d.place && d.place.feature === countsFactPlace);
      countsDatedCursor = at >= 0 ? at + 1 : 0;
    } else {
      countsDatedCursor += 1;
    }
  } else {
    countsDatedCursor = null;
    countsFactCursor += 1;
  }
  renderCounts(summaryState);
  if (countsDatedCursor !== null) ringDatedStep(datedFactLine(facts.dated, countsDatedCursor));
  else ringDatedStep(null);
});
// "Next dated place" rings the place on the map and, where the summary or
// the screen's edge hides it, brings it into view
let datedStepMarker = null;
let datedStepMoving = false;
function ringDatedStep(line) {
  const feature = line && line.place && line.place.feature;
  const coords = feature && feature.geometry && feature.geometry.type === "Point" ? feature.geometry.coordinates.slice(0, 2) : null;
  if (!coords) {
    if (datedStepMarker) datedStepMarker.remove();
    return;
  }
  if (!datedStepMarker) {
    const ring = document.createElement("div");
    ring.className = "selected-place-ring dated-step-ring";
    ring.setAttribute("aria-hidden", "true");
    datedStepMarker = new maplibregl.Marker({ element: ring });
  }
  datedStepMarker.setLngLat(coords).addTo(map);
  const point = map.project(coords);
  const canvas = map.getCanvas().getBoundingClientRect();
  const cover = countsPanel && countsPanel.offsetParent !== null ? countsPanel.getBoundingClientRect() : null;
  const x = canvas.left + point.x;
  const y = canvas.top + point.y;
  const hidden = x < canvas.left + 24 || x > canvas.right - 24 || y < canvas.top + 24 || y > canvas.bottom - 24 ||
    (cover && x >= cover.left - 12 && x <= cover.right + 12 && y >= cover.top - 12 && y <= cover.bottom + 12);
  if (!hidden) return;
  datedStepMoving = true;
  const padding = cover && cover.width < canvas.width * 0.7
    ? { left: cover.left < canvas.width / 2 ? Math.round(cover.right - canvas.left) : 0, right: cover.left >= canvas.width / 2 ? Math.round(canvas.right - cover.left) : 0, top: 0, bottom: 0 }
    : { top: 0, bottom: cover ? Math.round(Math.max(0, cover.bottom - canvas.top) / 2) : 0, left: 0, right: 0 };
  map.easeTo({ center: coords, padding, duration: 500 });
  map.once("moveend", () => { datedStepMoving = false; });
}
map.on("moveend", () => {
  if (datedStepMoving) return;
  countsDatedCursor = null;
  if (countsPanel) countsPanel.classList.remove("counts-stepping");
  if (datedStepMarker) datedStepMarker.remove();
});
document.addEventListener("click", (event) => {
  const button = event.target && event.target.closest ? event.target.closest(".count-fact-name") : null;
  if (!button || !countsFactPlace) return;
  const feature = countsFactPlace;
  const coords = feature.geometry && feature.geometry.type === "Point" ? feature.geometry.coordinates.slice(0, 2) : null;
  if (!coords) return;
  const props = feature.properties || {};
  // the summary closes first, so it covers no part of the card
  closeSummary();
  choosePlaceRow({ key: placeListKey(props, coords), coords, feature, dated: Boolean(feature.layer && feature.layer.id !== LAYERS.places) });
});
// a chosen area's name heads the summary and its pill until the map is
// moved by hand (summaryArea is declared with the summary's other state)
function summaryHeading(area, city = false) {
  if (area && city) return `Traditions in ${area}`;
  return area ? `Traditions near ${area}` : "Traditions in this view";
}
// the total under the heading, with what it covers: "126 mapped places in
// this view", "30 mapped places in view near Kilbirnie"
function summaryTotalLine(total, area = null, city = false) {
  const n = Number(total) || 0;
  const places = `${n.toLocaleString("en-NZ")} mapped ${n === 1 ? "place" : "places"}`;
  if (area && city) return `${places} in this view of ${area}`;
  return area ? `${places} in view near ${area}` : `${places} in this view`;
}
// what the total covers, in a line beside it: every place drawn in view, a
// sample, a partial count or one still loading; always that the places are
// openstreetmap records the project has not reviewed
function summaryCoverageWords(s) {
  if (!s || s.state !== "ready") return "";
  if (s.coverage === "partial") return "Partial: some places in view could not load. OpenStreetMap records, not reviewed by the project.";
  if (s.partial) return "Still loading; the count will grow. OpenStreetMap records, not reviewed by the project.";
  if (s.sampled) return "A sample drawn at this zoom; zoom in to count every place. OpenStreetMap records, not reviewed by the project.";
  if (s.period) return "Dated places drawn for the census year, in view.";
  return "Every place drawn in view. OpenStreetMap records, not reviewed by the project.";
}
// the summary's last line: the snapshot's date and that an empty area may be
// unmapped, wrapping to a second line where it does not fit
function summaryFooterLine(snapshot) {
  const m = snapshot && /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(snapshot.iso || ""));
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const short = m && Number(m[2]) >= 1 && Number(m[2]) <= 12 ? `${Number(m[3])} ${months[Number(m[2]) - 1]} ${m[1]}` : "";
  return `${short ? `Snapshot ${short}` : "OpenStreetMap"} · blank areas may be unmapped`;
}
function setSummaryArea(name, extent = null, zoom = null, opts = {}) {
  const was = summaryArea;
  summaryArea = name || null;
  summaryAreaIsCity = Boolean(summaryArea && opts.city);
  summaryAreaView = summaryArea && Array.isArray(extent) ? { extent, zoom: Number.isFinite(zoom) ? zoom : null } : null;
  // the list measured from an area it no longer shows measures from the view
  if (was && !summaryArea && placesContext && placesContext.kind === "search" && placesContext.area) {
    placesContext = { kind: pinLocation ? "pin" : "view" };
    refreshPlacesPanel(true);
  }
  const heading = document.getElementById("counts-heading");
  if (heading) heading.textContent = summaryHeading(summaryArea, summaryAreaIsCity);
  if (countsToggle) renderCountsToggle();
}
// shorter forms of the pill's line, each ending on a whole word, tried in turn
// until one fits: the trailing clauses go first (the other tags, then the
// traditions), then the area's name, "mapped" and last the noun; the part
// that holds the count, the count itself and "(sample)" beside it are never
// cut
function pillShortForms(text) {
  const out = [];
  let parts = String(text || "").split(" · ");
  const counted = Math.max(0, parts.findIndex((part) => /\d/.test(part)));
  while (parts.length > counted + 1) {
    parts = parts.slice(0, -1);
    out.push(parts.join(" · "));
  }
  let head = parts[parts.length - 1];
  const lead = parts.slice(0, -1);
  [/ in view near .+$/, /(?<=^\d[\d,]*) mapped(?= places?\b)/, /(?<=^\d[\d,]*) places?(?= \(sample\)$|$)/].forEach((cut) => {
    const next = head.replace(cut, "");
    if (next !== head) {
      head = next;
      out.push([...lead, head].join(" · "));
    }
  });
  return out;
}
// the pill's line with the chosen area's name after the count it qualifies:
// "30 mapped places in view near Kilbirnie · 3 traditions", never a form that
// reads as the area's own total
function pillAreaText(area, text) {
  if (!area) return text;
  const near = ` in view near ${area}`;
  const parts = String(text).split(" · ");
  const head = parts[0];
  // the count's phrase takes the qualifier; a focused count ("Showing X: 3
  // of 30") and a sample ("3,366 places (sample)") take it at their end
  parts[0] = /^\d[\d,]* (?:mapped )?places?$/.test(head) || /^\d[\d,]* (?:mapped )?places? \(sample\)$/.test(head) || /^Showing /.test(head)
    ? head + near : head;
  return parts[0] === head ? text : parts.join(" · ");
}
// the box an area without an extent of its own stands for: about a screen's
// width round its point at the zoom it opens at
function areaPointExtent(coords, zoom) {
  const d = 360 / Math.pow(2, Math.max(0, Number(zoom) || 0));
  const [lng, lat] = coords;
  return [lng - d, lat - d * 0.7, lng + d, lat + d * 0.7];
}
// whether the view is still the chosen area's: its centre inside the area's
// extent and the zoom no more than a step out from where the map arrived.
// area is { extent: [west, south, east, north], zoom }; view is { centre:
// [lng, lat], zoom }
function areaViewHolds(area, view) {
  if (!area || !view || !Array.isArray(view.centre) || !Array.isArray(area.extent)) return false;
  if (Number.isFinite(area.zoom) && view.zoom < area.zoom - 0.75) return false;
  const [lng, lat] = view.centre;
  const [west, south, east, north] = area.extent;
  return lng >= west && lng <= east && lat >= south && lat <= north;
}
// the name a chosen search result gives the summary: an area's (a suburb, a
// town), never an address's or a street's
function searchAreaName(option) {
  if (!option || !["Suburb", "Locality", "Village", "Town", "City", "District", "Region"].includes(option.areaKind)) return null;
  return String(option.label || "").trim() || null;
}
// the name goes the moment the view stops being the area's: any pan or zoom
// beyond the area drops it
map.on("moveend", () => {
  if (!summaryArea) return;
  const centre = map.getCenter();
  if (!areaViewHolds(summaryAreaView, { centre: [centre.lng, centre.lat], zoom: map.getZoom() })) setSummaryArea(null);
});
// a row of the summary shows that tradition alone; pressing it again, or
// the chip, shows them all. the other-traditions row opens its names
let countsOthersOpen = false;
if (countsList) {
  countsList.addEventListener("click", (event) => {
    const target = event.target instanceof Element ? event.target : null;
    if (!target) return;
    const otherPlace = target.closest("[data-other-place]");
    if (otherPlace) {
      const place = countsOtherPlaces.get(otherPlace.getAttribute("data-other-place"));
      if (!place) return;
      if (IS_MOBILE) closeSummary();
      void handlePlaceFeatureClick(place.feature, { lng: place.coords[0], lat: place.coords[1] }, { focus: true });
      return;
    }
    if (target.closest(".count-row-other")) {
      countsOthersOpen = !countsOthersOpen;
      renderCounts(summaryState);
      const again = countsList.querySelector(".count-row-other");
      if (again) again.focus();
      return;
    }
    const row = target.closest("[data-key]");
    if (!row) return;
    const key = row.getAttribute("data-key");
    setTraditionFocus(traditionFocus === key ? null : key);
  });
}
// a name with the punctuation after it held to its last word, so the
// punctuation never starts a line of its own: html
function nameWithPunctHtml(name, punctHtml) {
  const text = String(name === undefined || name === null ? "" : name);
  if (!punctHtml) return `<span dir="auto">${escText(text)}</span>`;
  const cut = text.search(/\S+\s*$/);
  const head = cut > 0 ? text.slice(0, cut) : "";
  const tail = cut > 0 ? text.slice(cut) : text;
  return `<span dir="auto">${escText(head)}<span class="nowrap">${escText(tail)}${punctHtml}</span></span>`;
}
// the places the summary counts now, as items for the other traditions'
// named places
let countsOtherPlaces = new Map();
function otherPlaceItems() {
  try {
    const layers = summaryLayers(map.getZoom(), effectiveDotMode()).filter((id) => map.getLayer(id));
    return (layers.length ? map.queryRenderedFeatures({ layers }) : []).map((feature) => {
      const props = feature.properties || {};
      const coords = feature.geometry && feature.geometry.type === "Point" ? feature.geometry.coordinates.slice(0, 2) : null;
      return { props, coords, feature };
    });
  } catch (err) {
    return [];
  }
}
// for each tradition outside the palette, the named place nearest the
// centre (never one shown only as an area): key → { name, coords, feature }
function otherTraditionPlaces(items, centre) {
  const out = new Map();
  const at = centre && Number.isFinite(centre.lng) ? [centre.lng, centre.lat] : centre;
  (items || []).forEach((item) => {
    const props = (item && item.props) || {};
    const raw = String(props.religion === undefined || props.religion === null ? "" : props.religion).trim().toLowerCase();
    if (!raw || raw === "unknown" || !item.coords || isApproximatePlace(props) || isRepresentativeDot(props)) return;
    const folded = religionTags && typeof religionTags.get === "function" ? religionTags.get(raw.replace(/\s+/g, "_")) : undefined;
    const reading = folded === undefined ? raw : folded;
    if (!reading || KNOWN_RELIGIONS.includes(reading)) return;
    const name = placeDisplayName(props);
    if (!props.name || !name) return;
    const key = otherTraditionKey(reading);
    const metres = Array.isArray(at) ? haversineMetres(at, item.coords) : 0;
    const was = out.get(key);
    if (!was || metres < was.metres) out.set(key, { name, coords: item.coords, feature: item.feature, metres });
  });
  return out;
}
// Escape anywhere in the open summary (a tradition row, a link, the
// disclosure) closes it, and focus goes back to the pill that opened it
if (countsPanel) {
  const dismiss = () => {
    closeSummary();
    if (countsToggle && countsToggle.getClientRects().length) countsToggle.focus({ preventScroll: true });
  };
  document.getElementById("counts-close")?.addEventListener("click", dismiss);
  countsPanel.addEventListener("keydown", (event) => {
    if (event.key !== "Escape" || event.defaultPrevented || !countsUserEnabled) return;
    event.preventDefault();
    event.stopPropagation();
    dismiss();
  });
}
// a summary row's name for a screen reader, the count apart from the word:
// "Theosophy: 1 place"
function countRowName(word, count) {
  const n = Number(count) || 0;
  return `${word}: ${n.toLocaleString("en-NZ")} ${n === 1 ? "place" : "places"}`;
}
// the opened summary's rows, from a measured view: the named traditions
// present, largest first, then the other traditions (with their names) and
// the places whose tradition is not recorded
function summaryRows(s, labels) {
  const counts = (s && s.counts) || {};
  const rows = (labels || [])
    .filter((c) => c.key !== "unknown" && (counts[c.key] || 0) > 0)
    .sort((a, b) => (counts[b.key] || 0) - (counts[a.key] || 0))
    .map((c) => ({ key: c.key, word: c.label, color: c.color, label: c.label, count: counts[c.key] || 0 }));
  const unknown = (labels || []).find((c) => c.key === "unknown");
  const grey = unknown ? unknown.color : "#9ca3af";
  const otherCounts = (s && s.otherCounts) || {};
  const names = Object.keys(otherCounts)
    .map((key) => {
      const name = otherTraditionName(key);
      return { key, word: name || tagWords(key), named: Boolean(name), count: otherCounts[key] };
    })
    .sort((a, b) => b.named - a.named || b.count - a.count || a.word.localeCompare(b.word));
  if (names.length) {
    rows.push({ key: "other", word: `Other traditions (${names.length})`, color: grey, count: names.reduce((sum, o) => sum + o.count, 0), names });
  }
  if (s && s.unrecorded > 0) rows.push({ key: "unrecorded", word: "Tradition not recorded", color: grey, count: s.unrecorded });
  return rows;
}

// ---- "Pin this view" ------------------------------------------------------
// the summary's counts for one view, pinned on this device so a second view
// can be read beside it: each tradition's count and share in both, with what
// each count covers. a link carries both cameras and reopens the pair; no
// count leaves the device. a view near a location fix is never pinned
// each record also keeps the snapshot it was counted from and, under
// "Recorded starts", the year its count stops at (by), so each column says
// what it counts
function pinnedViewRecord(s, label, centre, zoom, snapshot = null, censusYear = null, bounds = null) {
  const counts = {};
  summaryRows(s, countLabels).forEach((row) => { counts[row.key] = row.count; });
  // on a country page, the places layer counted (all mapped, or the dated
  // places drawn for a census year) and that year, so the column keeps its
  // own rule and its link restores it
  const period = Boolean(s.period);
  return {
    label: String(label || "Pinned view"),
    c: [Number(Number(centre[0]).toFixed(4)), Number(Number(centre[1]).toFixed(4))],
    z: Number(Number(zoom).toFixed(2)),
    total: Number(s.total) || 0,
    counts,
    sampled: Boolean(s.sampled),
    partial: Boolean(s.partial || s.coverage === "partial"),
    snap: snapshot ? String(snapshot) : null,
    by: s.timeEnd && !s.timePresent ? Number(s.timeEnd) : null,
    layer: period ? "period" : "all",
    year: period && Number.isFinite(Number(censusYear)) && Number(censusYear) > 0 ? Number(censusYear) : null,
    // the view's extent [west, south, east, north], so "Show both views" can
    // outline it
    b: Array.isArray(bounds) && bounds.length === 4 && bounds.every(Number.isFinite) ? bounds.map((v) => Number(Number(v).toFixed(4))) : null
  };
}
// what a column counts: its snapshot, its scope and its rule
function pinColumnFacts(rec, snapshotWords = null) {
  const period = rec && rec.layer === "period";
  return {
    snapshot: period ? "dated places for the census year" : snapshotWords ? `OpenStreetMap snapshot ${snapshotWords}` : "OpenStreetMap",
    scope: rec && rec.partial ? "partial: some places could not load" : rec && rec.sampled ? "a sample drawn at this zoom" : "every mapped place in its view",
    rule: period
      ? (Number.isFinite(rec.year) && rec.year > 0 ? `only places with a recorded start by ${rec.year}, the census year` : "only places with a recorded start by the census year")
      : rec && Number.isFinite(rec.by) && rec.by > 0 ? `only places with a recorded start by ${rec.by}` : "all places, dated or not"
  };
}
// what the two columns count, said once beneath both: the facts they share
// in one sentence, then each column's own where they differ. names are the
// columns' names; words is each record's snapshot in words
function pinSharedFacts(recA, recB, names, words = [null, null]) {
  const a = pinColumnFacts(recA, words[0]);
  const b = pinColumnFacts(recB, words[1]);
  const shared = [];
  const own = [[], []];
  ["snapshot", "scope", "rule"].forEach((part) => {
    if (a[part] === b[part]) shared.push(a[part]);
    else {
      own[0].push(a[part]);
      own[1].push(b[part]);
    }
  });
  const cap = (text) => text.charAt(0).toUpperCase() + text.slice(1);
  const out = [];
  if (shared.length) out.push(`Both: ${shared.join("; ")}.`);
  if (own[0].length) out.push(`${cap(names[0])}: ${own[0].join("; ")}.`, `${cap(names[1])}: ${own[1].join("; ")}.`);
  return out.join(" ");
}
// how the pair is read, decided once for its sentence and its rows: by
// counts alone when either view holds fewer than PAIR_MIN_TOTAL places (no
// share or share bar anywhere); otherwise by shares, the sentence led by the
// largest difference among the traditions with PAIR_MIN_EACH places in each
// view, or PAIR_MIN_ONE in one and shares PAIR_MIN_GAP points apart; alike
// when no tradition qualifies or none differs. rows are pinCompareRows'
// rows, totals each view's count
const PAIR_MIN_TOTAL = 20;
const PAIR_MIN_EACH = 10;
const PAIR_MIN_ONE = 10;
const PAIR_MIN_GAP = 10;
// the leading tradition's shares must differ by at least this many points
// for the sentence to name it; closer than this the views read as alike
const PAIR_ALIKE_GAP = 3;
// a tradition may lead the pair's sentence
function pairRowCanLead(r) {
  if (!r || r.key === "unrecorded") return false;
  if (r.a >= PAIR_MIN_EACH && r.b >= PAIR_MIN_EACH) return true;
  return (r.a >= PAIR_MIN_ONE || r.b >= PAIR_MIN_ONE) && Math.abs(r.aShare - r.bShare) >= PAIR_MIN_GAP;
}
// the places a column counts, in words: "all mapped places", "places with a
// recorded start by 1950" or "dated places for the 2018 census"
function pinRuleWhat(rec) {
  if (rec && rec.layer === "period") return Number.isFinite(rec.year) && rec.year > 0 ? `dated places for the ${rec.year} census` : "dated places for the census year";
  return rec && Number.isFinite(rec.by) && rec.by > 0 ? `places with a recorded start by ${rec.by}` : "all mapped places";
}
// a column's counting rule for the line under its heading: the places
// counted, the snapshot and, when not every place was counted, why
function pinColumnRuleLine(rec, snapshotWords = null, withSource = true) {
  const what = pinRuleWhat(rec);
  const parts = [what.charAt(0).toUpperCase() + what.slice(1)];
  if (withSource) parts.push(snapshotWords ? `snapshot ${snapshotWords}` : "OpenStreetMap");
  if (rec && rec.partial) parts.push("partial: some places could not load");
  else if (rec && rec.sampled) parts.push("a sample drawn at this zoom");
  return parts.join(" · ");
}
// what the two columns count, said once when they count the same thing:
// shared is said in the sheet's first line, each under the columns' names
// (null when the two agree); a snapshot both share is said once, in shared
function pairRuleLines(recs, words = [null, null]) {
  const full = recs.map((rec, i) => pinColumnRuleLine(rec, words[i]));
  if (full[0] === full[1]) return { shared: full[0], each: null };
  if (words[0] && words[0] === words[1]) return { shared: `Snapshot ${words[0]}`, each: recs.map((rec) => pinColumnRuleLine(rec, null, false)) };
  return { shared: null, each: full };
}
// the sheet's first line, under its title: what is read and, when the two
// columns agree, what both count
function pairLeadLine(small, shared) {
  const reads = small ? "Counts" : "Shares";
  if (!shared) return `${reads} by tradition`;
  if (/^Snapshot /.test(shared)) return `${reads} by tradition · ${shared.charAt(0).toLowerCase()}${shared.slice(1)}`;
  return `${reads} of ${shared.charAt(0).toLowerCase()}${shared.slice(1)}`;
}
// a column's short name, for the label beside its count when the rows
// stack: the part before the first comma, unless the two would then match
function pairShortNames(names) {
  const short = names.map((name) => String(name).split(", ")[0]);
  return short[0].toLowerCase() === short[1].toLowerCase() ? names.slice() : short;
}
// what keeps two columns from being compared by share: another places
// layer, census year or recorded-start cut-off (rule; "Use the same rule
// for both" mends it), another snapshot, or a column that is a sample or
// only partly loaded ([pinned, current] each)
function pinRuleGaps(a, b) {
  const rule = (r) => `${r && r.layer === "period" ? `period:${r.year || ""}` : "all"}|${r && Number.isFinite(r.by) && r.by > 0 ? r.by : ""}`;
  return {
    rule: rule(a) !== rule(b),
    snapshot: Boolean(a && b && a.snap && b.snap && a.snap !== b.snap),
    sampled: [Boolean(a && a.sampled), Boolean(b && b.sampled)],
    partial: [Boolean(a && a.partial), Boolean(b && b.partial)]
  };
}
// the first reason the columns are read as counts, or null when both count
// the same thing in full
function pinGapReason(gaps) {
  if (!gaps) return null;
  if (gaps.rule) return "rule";
  if (gaps.snapshot) return "snapshot";
  if ((gaps.partial || []).some(Boolean)) return "partial";
  if ((gaps.sampled || []).some(Boolean)) return "sampled";
  return null;
}
function pinPairReading(rows, totals = [null, null], gaps = null) {
  const why = pinGapReason(gaps);
  if (why) return { mode: "counts", best: null, why };
  const [ta, tb] = totals.map((t) => Number(t) || 0);
  if (ta < PAIR_MIN_TOTAL || tb < PAIR_MIN_TOTAL) return { mode: "counts", best: null, why: "small" };
  const best = (rows || [])
    .filter(pairRowCanLead)
    .reduce((top, r) => (!top || Math.abs(r.aShare - r.bShare) > Math.abs(top.aShare - top.bShare) ? r : top), null);
  if (!best) return { mode: "alike", best: null };
  // the widest gap is still narrow: no tradition is named as the difference
  if (Math.abs(best.aShare - best.bShare) < PAIR_ALIKE_GAP - 1e-9) return { mode: "alike", best: null, close: true };
  return { mode: "shares", best };
}
// the one sentence under the pair. names are the columns' names; totals
// each view's count; gaps what pinRuleGaps found, with recs the two records
// and words their snapshots in words; "" when nothing is counted. a
// difference between the columns' rules comes first, so a difference in
// what was counted never reads as a difference between places
function pinLargestDifference(rows, names, totals = [null, null], gaps = null, recs = [null, null], words = [null, null]) {
  if (!(rows || []).length) return "";
  const [a, b] = names;
  const [ta, tb] = totals.map((t) => Number(t) || 0);
  const n = (v) => Number(v).toLocaleString("en-NZ");
  const of = (count, total) => (total ? `${n(count)} of ${n(total)}` : n(count));
  const cap = (text) => text.charAt(0).toUpperCase() + text.slice(1);
  const reading = pinPairReading(rows, totals, gaps);
  if (reading.why === "rule") {
    // what each counts is said under its name
    return "The two views count different places, so the sheet gives counts only, not shares.";
  }
  if (reading.why === "snapshot") {
    return `${cap(a)} was counted from the snapshot of ${words[0] || recs[0].snap}, ${b} from ${words[1] || recs[1].snap}. So the sheet gives counts only: pin ${a} again to compare shares.`;
  }
  if (reading.why === "partial" || reading.why === "sampled") {
    const flags = reading.why === "partial" ? gaps.partial : gaps.sampled;
    const which = flags[0] && flags[1] ? "both views" : flags[0] ? a : b;
    return reading.why === "partial"
      ? `Some places in ${which} could not load, so the sheet gives counts only.`
      : `${cap(which)} ${flags[0] && flags[1] ? "are samples" : "is a sample"} drawn at the zoom shown, so the sheet gives counts only. Zoom in to count every place.`;
  }
  if (reading.mode === "counts") {
    const holds = [[a, ta], [b, tb]].filter(([, t]) => t < PAIR_MIN_TOTAL)
      .map(([name, t]) => `${name} holds ${n(t)} mapped ${t === 1 ? "place" : "places"}`);
    return `Counts only: ${holds.join(" and ")}, and a share means little under ${PAIR_MIN_TOTAL} places.`;
  }
  if (reading.mode === "alike" && reading.close) {
    return `The two views are alike in what can be compared: each tradition with enough places to compare has shares within ${PAIR_ALIKE_GAP} points of each other in ${a} and ${b}.`;
  }
  if (reading.mode === "alike") {
    return `The two views are alike in what can be compared: no tradition with ${PAIR_MIN_EACH} places in each view, or ${PAIR_MIN_ONE} in one and shares ${PAIR_MIN_GAP} points apart, differs in share between ${a} and ${b}.`;
  }
  const best = reading.best;
  // a row outside the rule for leading may show a wider gap: the sentence
  // then says it speaks of the traditions with enough places
  const wider = (rows || []).some((r) => r.key !== best.key && Math.abs(r.aShare - r.bShare) > Math.abs(best.aShare - best.bShare) + 1e-9);
  const lead = wider ? "Among traditions with enough places to compare, the largest difference is" : "The largest difference is";
  return `${lead} ${best.word}: ${of(best.a, ta)} mapped places in ${a} (${best.aShare}%), ${of(best.b, tb)} in ${b} (${best.bShare}%).`;
}
// the rows in the order they are read: by the size of the difference in
// share, the row the sentence names first; by size alone when the columns
// are read as counts
function pinOrderedRows(rows, reading) {
  const list = (rows || []).slice();
  if (!reading || reading.mode === "counts") return list;
  const gap = (r) => Math.abs(r.aShare - r.bShare);
  list.sort((x, y) => gap(y) - gap(x) || Math.max(y.a, y.b) - Math.max(x.a, x.b) || x.word.localeCompare(y.word));
  const at = reading.best ? list.findIndex((r) => r.key === reading.best.key) : -1;
  if (at > 0) list.unshift(list.splice(at, 1)[0]);
  return list;
}
// the rows of the pair: every tradition counted in either view, largest first
function pinCompareRows(pinned, current, wordFor) {
  const keys = new Set([...Object.keys(pinned.counts || {}), ...Object.keys(current.counts || {})]);
  const share = (n, total) => (total ? Math.round((1000 * n) / total) / 10 : 0);
  return [...keys]
    .map((key) => {
      const a = (pinned.counts || {})[key] || 0;
      const b = (current.counts || {})[key] || 0;
      return { key, word: wordFor(key), a, b, aShare: share(a, pinned.total), bShare: share(b, current.total) };
    })
    .filter((row) => row.a || row.b)
    .sort((x, y) => Math.max(y.a, y.b) - Math.max(x.a, x.b) || x.word.localeCompare(y.word));
}
// what a pinned or current count covers, in words
function pinCoverageWords(rec) {
  if (rec.partial) return "partial: some places could not load";
  if (rec.sampled) return "a sample drawn at this zoom";
  return "every mapped place in view";
}
// what a view may write anywhere that outlasts the screen (a link, the
// address bar, this device's storage), by the address bar's rule: nothing
// for a view Near me chose, and a view within 2 km of a location fix rounded
// to two decimal places
function shareableView(view, fromLocation, fixes) {
  if (fromLocation || !view || !Array.isArray(view.center)) return null;
  return roundNearFixes(view, fixes || []);
}
// a pinned record as this device keeps it: its centre under the same rule,
// and near a fix no extent of its own either (an extent gives back its
// centre), so "Show both views" draws the box round the rounded centre
function pinStoredRecord(rec, fixes, rawCentre = null) {
  if (!rec || !Array.isArray(rec.c)) return rec;
  const view = roundNearFixes({ center: rec.c, zoom: rec.z }, fixes || []);
  // nearness is judged once, from the camera as it was (a centre already
  // rounded can land beyond 2 km of the fix it was rounded for), from the
  // kept centre and from the middle of the kept box
  const points = [rec.c];
  if (Array.isArray(rawCentre) && rawCentre.every(Number.isFinite)) points.push(rawCentre);
  if (Array.isArray(rec.b) && rec.b.length === 4) points.push([(rec.b[0] + rec.b[2]) / 2, (rec.b[1] + rec.b[3]) / 2]);
  const near = view.center[0] !== rec.c[0] || view.center[1] !== rec.c[1] ||
    (fixes || []).some((fix) => points.some((p) => haversineMetres(p, fix) < 2000));
  const kept = { ...rec, c: [Number(Number(view.center[0]).toFixed(4)), Number(Number(view.center[1]).toFixed(4))] };
  if (near) kept.b = null;
  return kept;
}
// the cameras a link to the pair may carry: the pinned view's, and this
// view's unless it came from Near me (then the link offers the pinned view
// alone). keep is the address's other parts (filters, census, place)
function pinLinkHash(pinned, current, fromLocation, fixes, keep = []) {
  const there = roundNearFixes({ center: pinned.c, zoom: pinned.z, bearing: 0, pitch: 0 }, fixes || []);
  const here = shareableView(current, fromLocation, fixes);
  const parts = (keep || []).filter((part) => part && !/^(map|pin|pinby|by|places|pinplaces)=/.test(part));
  // a count stopped at a recorded-start year carries that year, so the link
  // restores the count the column showed
  const cut = (name, year) => (Number.isFinite(year) && year > 0 ? [`${name}=${year}`] : []);
  // a column of a census year's dated places carries its layer and year
  const layer = (name, rec, withYear) => (rec && rec.layer === "period"
    ? [`${name}=period${withYear && Number.isFinite(rec.year) && rec.year > 0 ? `:${rec.year}` : ""}`] : []);
  if (!here) return { pair: false, hash: [`map=${cameraHashValue(there)}`, ...parts, ...cut("by", pinned.by), ...layer("places", pinned, true)].join("&") };
  return { pair: true, hash: [`map=${cameraHashValue({ ...here, bearing: 0, pitch: 0 })}`, ...parts, ...cut("by", current.by), ...layer("places", current, true), `pin=${cameraHashValue(there)}`, ...cut("pinby", pinned.by), ...layer("pinplaces", pinned, true)].join("&") };
}
// a places layer from a link: "period:1996" or "period" (the dated places
// for a census year) or null (all mapped places)
function parsePlacesLayer(value) {
  const m = /^period(?::(\d{4}))?$/.exec(String(value || ""));
  return m ? { layer: "period", year: m[1] ? Number(m[1]) : null } : null;
}
// the name of the place a view shows, from the place labels the background
// map draws in it: the largest kind of place (a city before a town before a
// suburb), the one nearest the centre among equals; "" when none is drawn
const PLACE_LABEL_RANK = ["city", "town", "village", "suburb", "quarter", "neighbourhood", "hamlet", "island"];
function placeLabelNear(features, centre) {
  let best = null;
  (features || []).forEach((feature) => {
    const props = (feature && feature.properties) || {};
    const rank = PLACE_LABEL_RANK.indexOf(String(props.class || ""));
    const name = String(props["name:en"] || props["name:latin"] || props.name || "").trim();
    const coords = feature && feature.geometry && feature.geometry.type === "Point" ? feature.geometry.coordinates : null;
    if (rank < 0 || !name || !Array.isArray(coords)) return;
    const metres = haversineMetres(coords, centre);
    if (!best || rank < best.rank || (rank === best.rank && metres < best.metres)) best = { rank, metres, name };
  });
  return best ? best.name : "";
}
// the name a view goes by in the pair: its suburb and city ("Te Aro,
// Wellington") or its city, as the background map names them; "Pinned view"
// and "This view" when no place is named
function pinViewName(label, fallback) {
  const name = nameWithoutRepeats(label);
  if (!name || name === "Pinned view" || name === "This view") return fallback;
  return name;
}
// a name's repeated parts said once: "San Nicolás, Buenos Aires, Buenos
// Aires" reads "San Nicolás, Buenos Aires"
function nameWithoutRepeats(name) {
  const seen = new Set();
  return String(name || "").split(",").map((part) => part.trim()).filter((part) => {
    const key = part.toLowerCase();
    if (!part || seen.has(key)) return false;
    seen.add(key);
    return true;
  }).join(", ");
}
// a view at national zoom is named by the country or region it shows (the
// country under its centre, else the page's country), never by a town near
// its centre; a view of most of the world is "World"
const REGION_NAME_ZOOM = 7;
const WORLD_NAME_ZOOM = 3;
function wideViewName(zoom, under = "", home = "") {
  if (!(zoom < REGION_NAME_ZOOM)) return "";
  if (zoom < WORLD_NAME_ZOOM) return "World";
  return String(under || home || "").trim();
}
// two records of one view: the pair has nothing to compare yet
function samePairView(a, b) {
  if (!a || !b || !Array.isArray(a.c) || !Array.isArray(b.c)) return false;
  return haversineMetres(a.c, b.c) < 50 && Math.abs(Number(a.z) - Number(b.z)) < 0.05 &&
    (a.layer || "all") === (b.layer || "all") && (a.year || null) === (b.year || null) && (a.by || null) === (b.by || null);
}
// the same name inside a sentence, as a view and not the whole place: "the
// Wellington view", "the pinned view"
function pinViewPhrase(name) {
  const text = String(name || "").trim();
  if (!text || /^(pinned|this) view$/i.test(text)) return /^this/i.test(text) ? "this view" : "the pinned view";
  const tail = /^(.*?)( \((?:pinned|now)\))$/.exec(text);
  return tail ? `the ${tail[1]} view${tail[2]}` : `the ${text} view`;
}
// the columns' names; two views with one name are told apart
function pinColumnLabels(pinnedLabel, currentLabel) {
  const a = pinViewName(pinnedLabel, "Pinned view");
  const b = pinViewName(currentLabel, "This view");
  if (a.toLowerCase() !== b.toLowerCase()) return [a, b];
  return [`${a} (pinned)`, `${b} (now)`];
}
// the pair's title: the two names alone
function pinPairTitle(names) {
  return `${names[0]} · ${names[1]}`;
}
// a column's count under its name: "34 places"
function pinColumnTitle(name, total) {
  const n = Number(total) || 0;
  return `${name} (${n.toLocaleString("en-NZ")} ${n === 1 ? "place" : "places"})`;
}
// a column's total as a map view with its width: "View about 6 km across:
// 126 places". box is the view's [west, south, east, north]; without one,
// the total alone
function pairViewTotalWords(box, total) {
  const n = Number(total) || 0;
  const places = `${n.toLocaleString("en-NZ")} ${n === 1 ? "place" : "places"}`;
  if (!Array.isArray(box) || box.length !== 4 || !box.every(Number.isFinite)) return places;
  const mid = (box[1] + box[3]) / 2;
  const metres = haversineMetres([box[0], mid], [box[2], mid]);
  if (!(metres > 0)) return places;
  const km = metres / 1000;
  const words = km < 10 ? Math.max(0.1, Math.round(km * 10) / 10).toLocaleString("en-NZ") : Math.round(km).toLocaleString("en-NZ");
  return `View about ${words} km across: ${places}`;
}
// a square box km across round a centre, [west, south, east, north]: the
// fixed extent a ready pair counts, the same on every screen
function boxAround(centre, km) {
  const half = km / 2;
  const dLat = half / 111.32;
  const dLng = half / (111.32 * Math.max(0.01, Math.cos((centre[1] * Math.PI) / 180)));
  const r = (v) => Number(v.toFixed(5));
  return [r(centre[0] - dLng), r(centre[1] - dLat), r(centre[0] + dLng), r(centre[1] + dLat)];
}
// a view's name from the place labels the background map draws in it: the
// suburb nearest the centre with its city ("City Centre, Auckland") once the
// view is a few streets across (SUBURB_NAME_ZOOM and closer), else the city.
// city is the built-in city in view, spelt out, when there is one
const SUBURB_NAME_ZOOM = 13;
const SUBURB_CLASSES = ["suburb", "quarter", "neighbourhood"];
const TOWN_CLASSES = ["city", "town", "village"];
function suburbCityName(features, centre, zoom, city = "") {
  let suburb = null;
  let town = null;
  (features || []).forEach((feature) => {
    const props = (feature && feature.properties) || {};
    const kind = String(props.class || "");
    const name = String(props["name:en"] || props["name:latin"] || props.name || "").trim();
    const coords = feature && feature.geometry && feature.geometry.type === "Point" ? feature.geometry.coordinates : null;
    if (!name || !Array.isArray(coords)) return;
    const metres = haversineMetres(coords, centre);
    if (SUBURB_CLASSES.includes(kind) && (!suburb || metres < suburb.metres)) suburb = { name, metres };
    const rank = TOWN_CLASSES.indexOf(kind);
    if (rank >= 0 && (!town || rank < town.rank || (rank === town.rank && metres < town.metres))) town = { name, metres, rank };
  });
  const place = String(city || "").trim() || (town ? town.name : "");
  if (zoom >= SUBURB_NAME_ZOOM && suburb && suburb.name.toLowerCase() !== place.toLowerCase()) return place ? `${suburb.name}, ${place}` : suburb.name;
  return place || (suburb ? suburb.name : "");
}
const PIN_KEY = `pow-pin-${String(RC.countryCode || "global").toLowerCase()}`;
let pinnedView = null;
let pairOpen = false;
let pairReturn = null;
try {
  const kept = JSON.parse(localStorage.getItem(PIN_KEY) || "null");
  if (kept && Array.isArray(kept.c) && kept.counts) pinnedView = kept;
} catch (err) {
  pinnedView = null;
}
function pinFixes() {
  return allSessionFixes();
}
// true while the view on screen is one Near me chose
function viewCameFromNearMe() {
  try {
    return Boolean(viewFromLocation);
  } catch (err) {
    return false;
  }
}
function keepPinnedView(rec, rawCentre = null) {
  rec = pinStoredRecord(rec, pinFixes(), rawCentre);
  pinnedView = rec;
  try {
    if (rec) localStorage.setItem(PIN_KEY, JSON.stringify(rec));
    else localStorage.removeItem(PIN_KEY);
  } catch (err) {
    // storage refused: the pin lasts this visit only
  }
}
// the name a view takes in the pair: the searched area, the city start in
// view nearest the centre, else the place label the background map draws
// (read from the map on this device; nothing is looked up)
// the built-in city a view sits in: the nearest within CITY_NAME_METRES of
// its centre, by its full name
const CITY_NAME_METRES = 30000;
function nearestBuiltInCity(centre) {
  const cities = [...(cityPresets || []), ...(RC.searchCities || [])].filter((city) => Array.isArray(city.coords));
  let best = null;
  cities.forEach((city) => {
    const metres = haversineMetres(city.coords, centre);
    if (metres <= CITY_NAME_METRES && (!best || metres < best.metres)) best = { metres, label: city.label };
  });
  return best ? best.label : "";
}
// the page's own country, for a country page's wide views
function homeCountryName() {
  if (!RC.countryCode) return "";
  const entry = typeof handoffRegions !== "undefined" && handoffRegions ? handoffRegions.find((r) => r.code === HANDOFF_HOME) : null;
  if (entry && entry.name) return entry.name;
  const titled = String(RC.title || "").split(" · ")[1];
  return titled ? titled.trim() : "";
}
function viewPlaceName() {
  if (summaryArea) return nameWithoutRepeats(summaryArea);
  const c = map.getCenter();
  const centre = [c.lng, c.lat];
  const wide = wideViewName(map.getZoom(), (() => {
    try {
      const under = countryUnderPoint(c.lng, c.lat);
      return under ? under.name : "";
    } catch (err) {
      return "";
    }
  })(), homeCountryName());
  if (wide) return wide;
  const city = nearestBuiltInCity(centre);
  try {
    const style = map.getStyle();
    const layers = ((style && style.layers) || [])
      .filter((layer) => layer.type === "symbol" && layer["source-layer"] === "place")
      .map((layer) => layer.id);
    const features = layers.length ? map.queryRenderedFeatures({ layers }) : [];
    return nameWithoutRepeats(suburbCityName(features, centre, map.getZoom(), city) || placeLabelNear(features, centre));
  } catch (err) {
    return city;
  }
}
function pinLabelNow() {
  return viewPlaceName() || "Pinned view";
}
// a view pinned before the background map has drawn its place labels takes
// the name they give once they arrive, while the map still shows that view;
// so a pin's name does not depend on how soon after loading it was made
function renamePinnedWhenNamed(rec, centre, zoom) {
  if (!rec) return;
  const rename = () => {
    if (pinnedView !== rec || !map) return;
    const c = map.getCenter();
    if (haversineMetres([c.lng, c.lat], centre) > 5 || Math.abs(map.getZoom() - zoom) > 0.01) return;
    const now = viewPlaceName();
    if (!now || now === rec.label) return;
    rec.label = now;
    try {
      localStorage.setItem(PIN_KEY, JSON.stringify(rec));
    } catch (err) {
      // storage refused: the new name lasts this visit only
    }
    renderPinSection(summaryState);
  };
  map.once("idle", rename);
  setTimeout(rename, 1500);
  setTimeout(rename, 4000);
}
// a short line under the pair, in the summary itself, so it is never drawn
// behind it; it clears after a few seconds
let pinStatusTimer = null;
function pinStatus(text) {
  let el = document.getElementById("countsPinStatus");
  const pin = document.getElementById("countsPin");
  if (!el && pin) {
    el = document.createElement("p");
    el.id = "countsPinStatus";
    el.className = "counts-pin-status";
    el.setAttribute("role", "status");
    pin.after(el);
  }
  if (!el) return;
  el.textContent = text;
  if (pinStatusTimer) clearTimeout(pinStatusTimer);
  pinStatusTimer = setTimeout(() => {
    el.textContent = "";
  }, 6000);
}
// the summary's way into the pair: pin this view, or, with one pinned,
// open the pair in its own sheet
function pinSectionHtml(s) {
  if (!s || s.state !== "ready" || !s.total) return "";
  if (!pinnedView) {
    return `<button type="button" class="counts-link" data-pin="pin">Compare this view with another</button>` +
      `<span class="counts-pin-note">keeps this view's counts on this device; then move the map to the other view</span>`;
  }
  return `<button type="button" class="counts-link" data-pin="open">Compare with ${escText(pinViewPhrase(pinViewName(pinnedView.label, "Pinned view")))}</button>` +
    `<button type="button" class="counts-link" data-pin="unpin">Unpin</button>`;
}
// the record the current column reads: the view on screen, or the view held
// while "Show both views" has the map stepped out to show both
let pairHeldCurrent = null;
// a ready pair's second view, counted inside its fixed box, read while the
// map stays where the pair put it
let pairFixed = null;
// the sheet's last sentence, for a copied link; the phone's folded actions;
// two views too far apart to outline together ({ camera, name } of this view)
let pairSentenceNow = "";
let pairMoreOpen = false;
let pairFar = null;
function cameraStillAt(camera) {
  if (!camera || !map) return false;
  const c = map.getCenter();
  return haversineMetres([c.lng, c.lat], camera.center) < 5 && Math.abs(map.getZoom() - camera.zoom) < 0.01;
}
function currentPairRecord(s) {
  if (pairHeldCurrent) return pairHeldCurrent.rec;
  if (pairFixed && cameraStillAt(pairFixed.camera)) return pairFixed.rec;
  const c = map.getCenter();
  const b = map.getBounds();
  return pinnedViewRecord(s, viewPlaceName() || "This view", [c.lng, c.lat], map.getZoom(), PLACE_SNAPSHOT ? PLACE_SNAPSHOT.iso : null, HAS_CENSUS ? censusState.year : null,
    [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()]);
}
// the pair in its own sheet: the two names as its title, each column's
// count and counting rule under its name, one sentence (the difference in
// rules first, when the columns count different things), and a row per
// tradition, by the size of the difference, each side opening that view's
// places of the tradition
function pairSheetHtml(s) {
  if (!pinnedView || !s || s.state !== "ready") return "";
  const current = currentPairRecord(s);
  // the view on screen is still the pinned one: the sheet names the pinned
  // view and asks for the second, with nothing compared yet
  if (samePairView(pinnedView, current)) return pairChooseHtml(pinViewName(pinnedView.label, "The pinned view"));
  const [pinnedName, currentName] = pinColumnLabels(pinnedView.label, current.label);
  const snapWords = (rec) => {
    if (!rec.snap) return PLACE_SNAPSHOT ? PLACE_SNAPSHOT.words : null;
    const kept = placeSnapshotDate(`/places-v2-${String(rec.snap).replace(/-/g, "")}-x/`);
    return kept ? kept.words : rec.snap;
  };
  const words = [snapWords(pinnedView), snapWords(current)];
  const gaps = pinRuleGaps(pinnedView, current);
  const totals = [pinnedView.total, current.total];
  const rows = pinCompareRows(pinnedView, current, traditionWordFor);
  const reading = pinPairReading(rows, totals, gaps);
  const ordered = pinOrderedRows(rows, reading);
  // counts alone when the columns count different things, either is a sample
  // or partial, or either is too small for a share to mean much
  const small = reading.mode === "counts";
  const phrases = [pinViewPhrase(pinnedName), pinViewPhrase(currentName)];
  const sentence = pinLargestDifference(rows, phrases, totals, gaps, [pinnedView, current], words);
  // a different layer or cut-off is mended here: this view takes the pinned
  // view's rule. a sample or another snapshot is not
  const sameRule = gaps.rule ? `<button type="button" class="pair-same" data-pin="same">Use the same rule for both</button>` : "";
  // a view Near me chose stays out of links: the link offers the pinned view alone
  const alone = viewCameFromNearMe();
  const linkButton = alone
    ? `<button type="button" data-pin="link">Copy a link to the pinned view alone</button>`
    : `<button type="button" data-pin="link" aria-label="Copy link to these map views">Copy link</button>`;
  const linkNote = alone
    ? `<p class="counts-pin-note">This view came from Near me, so no link carries it.</p>`
    : `<p class="counts-pin-note">A link opens the same map views; their totals depend on how much of the map is on screen, so another screen may count more or fewer places.</p>`;
  const n = (v) => Number(v).toLocaleString("en-NZ");
  // the names and counts stay in view as the rows scroll where the screen
  // has the height; what each column counts is said once when the two
  // agree, and under each name only when they differ
  // a short or narrow screen heads each column by its name alone and gives
  // the totals under the rows, so the rows show on opening
  const compact = pairCompactScreen();
  const head = (name, rec) => `<div class="pair-head"><span class="pair-head-name" dir="auto">${escText(name)}</span>` +
    (compact ? "" : `<span class="pair-head-count">${escText(pairViewTotalWords(rec.b, rec.total))}</span>`) + `</div>`;
  const totalsLine = `<p class="pair-totals">${[[pinnedName, pinnedView], [currentName, current]].map(([name, rec]) => `<span><span dir="auto">${escText(name)}</span>: ${escText(pairViewTotalWords(rec.b, rec.total))}</span>`).join("")}</p>`;
  const ruleLines = pairRuleLines([pinnedView, current], words);
  const rule = (line) => `<span class="pair-head-rule">${escText(line)}</span>`;
  const shortNames = pairShortNames([pinnedName, currentName]);
  const bar = (pct, colour) => `<span class="pair-track" aria-hidden="true"><span class="pair-bar" style="width:${Math.max(pct > 0 ? 2 : 0, Math.min(100, pct))}%;background:${colour}"></span></span>`;
  const named = reading.best ? reading.best.key : null;
  const side = (which, r, count, share, name, colour) => {
    const label = `${r.word} in ${phrases[which === "a" ? 0 : 1]}: ${n(count)}${small ? "" : `, ${share}%`}${count ? ". List these places" : ""}`;
    // the column's short name shows beside the count when the rows stack
    const inner = `<span class="pair-side-name" aria-hidden="true" dir="auto">${escText(shortNames[which === "a" ? 0 : 1])}</span>` +
      `<span class="pair-num">${n(count)}${small ? "" : ` · ${share}%`}</span>${small ? "" : bar(share, colour)}`;
    return count
      ? `<button type="button" class="pair-side" data-pair-side="${which}" data-key="${escText(r.key)}" aria-label="${escText(label)}">${inner}</button>`
      : `<span class="pair-side" aria-label="${escText(label)}">${inner}</span>`;
  };
  const rowHtml = (r) => {
    const colour = r.key === "unrecorded" ? "#a4a6aa" : traditionColour(r.key);
    const isNamed = r.key === named;
    return `<li${isNamed ? ' class="pair-named"' : ""}><span class="pair-word">${traditionMarkSvg(r.key === "unrecorded" ? "unknown" : r.key, colour)}<span class="pair-word-text" dir="auto">${escText(r.word)}</span>` +
      (isNamed ? `<span class="pair-flag">largest difference</span>` : "") + `</span>` +
      side("a", r, r.a, r.aShare, pinnedName, colour) + side("b", r, r.b, r.bShare, currentName, colour) + `</li>`;
  };
  // the finding a copied link carries, in front of the link
  pairSentenceNow = sentence;
  // a phone offers another pair from the city starts, in place of panning
  const another = cityPresets && cityPresets.length > 1 ? `<button type="button" data-pin="another">Try another pair</button>` : "";
  // two views too far apart to outline together: the sheet says so and
  // offers each view in turn, in place of "Show both views"
  const far = pairFar
    ? `<div class="pair-far"><p>These views are too far apart to show together.</p>` +
      `<button type="button" data-pin="far-a">${escText(`Go to ${pinnedName}`)}</button><button type="button" data-pin="far-b">${escText(`Go to ${currentName}`)}</button></div>`
    : "";
  const extent = pairFar ? "" : pairHeldCurrent
    ? `<button type="button" data-pin="extent" aria-pressed="true">Back to this view</button>`
    : `<button type="button" data-pin="extent" aria-pressed="false">Show both views</button>`;
  const rest = `${linkButton}<button type="button" data-pin="swap">Swap</button><button type="button" data-pin="unpin">Unpin</button><button type="button" data-pin="back">Go to the pinned view</button>`;
  // a phone keeps two actions in sight and folds the rest under More, so
  // more of the rows show above them
  const actions = IS_MOBILE
    ? `${far}${extent}${another}<button type="button" class="pair-more-toggle" data-pin="more" aria-expanded="${pairMoreOpen ? "true" : "false"}" aria-controls="pair-more">More</button>` +
      `<div id="pair-more" class="pair-more"${pairMoreOpen ? "" : " hidden"}>${rest}</div>`
    : `${far}${extent}${rest}${another}`;
  const sub = ruleLines.each ? "" : `<p class="pair-sub">${escText(pairLeadLine(small, ruleLines.shared))}</p>`;
  // the places the sentence names, listed and framed in this view, offered
  // at the sentence's end
  const finding = `<p class="pair-sentence">${escText(sentence)}` +
    (reading.best && reading.best.b > 0 ? ` <button type="button" class="pair-show" data-pair-side="b" data-key="${escText(reading.best.key)}" data-frame>Show these places</button>` : "") +
    `</p>${sameRule}`;
  const table = `<div class="pair-heads"><span class="pair-heads-lead" aria-hidden="true"></span>${head(pinnedName, pinnedView)}${head(currentName, current)}</div>` +
    (ruleLines.each ? `<div class="pair-rules"><span class="pair-heads-lead" aria-hidden="true"></span>${rule(ruleLines.each[0])}${rule(ruleLines.each[1])}</div>` : "") +
    `<ul class="pair-rows" aria-label="Traditions, ${small ? "by size" : "by the size of the difference"}">${ordered.map(rowHtml).join("")}</ul>`;
  // a short or narrow screen (under 480 px high: a phone on its side, 200
  // and 400 per cent; or 360 px wide and under) reads the names and the rows
  // first, then the rule line, the totals and the sentence, so rows show on
  // opening
  // the title and close button are the sheet's fixed head; everything under
  // them scrolls as one where the screen is short
  return `<div class="sheet-head"><div class="sheet-titles"><h2 id="pair-heading" tabindex="-1" dir="auto">${escText(pinPairTitle([pinnedName, currentName]))}</h2></div>` +
    `<button type="button" class="panel-close" data-pin="close" aria-label="Close the pair"><span aria-hidden="true">×</span></button></div>` +
    `<div class="pair-scroll"><div class="pair-body${compact ? " pair-compact" : ""}">` +
    (compact ? table + sub + totalsLine + finding : sub + finding + table) +
    `<p class="pair-note">Choose a number to list that view's places of the tradition.${ruleLines.each && ruleLines.shared ? ` Both views: ${escText(ruleLines.shared.charAt(0).toLowerCase() + ruleLines.shared.slice(1))}.` : ""} The pinned counts stay on this device.${pairHeldCurrent ? " The outlines show each view: solid and dark with a white dot for this view, dashed and amber with an amber dot for the pinned view." : ""}</p>` +
    linkNote + `</div>` +
    // the actions are the sheet's foot, outside the part that scrolls, so no
    // line of the pair ever sits under them
    `<div class="pair-actions">${actions}` +
    `<p id="pair-status" class="counts-pin-status" role="status"></p></div></div>`;
}
// a screen under 480 px high, where the pair reads its rows first
function pairCompactScreen() {
  return typeof window.matchMedia === "function" && window.matchMedia("(max-height: 480px), (max-width: 360px)").matches;
}
// the pair before its second view is chosen
function pairChooseHtml(name) {
  const cities = cityPresets && cityPresets.length > 1;
  return `<div class="sheet-head"><div class="sheet-titles"><h2 id="pair-heading" tabindex="-1" dir="auto">${escText(`Compare ${name} with…`)}</h2></div>` +
    `<button type="button" class="panel-close" data-pin="close" aria-label="Close the pair"><span aria-hidden="true">×</span></button></div>` +
    `<div class="pair-scroll"><div class="pair-body pair-choosing">` +
    `<p class="pair-sentence">${escText(`${name} is pinned. ${cities ? "Choose a city for the other view, or move the map to another place." : "Move the map to another place to read it beside the pinned view."}`)}</p></div>` +
    `<div class="pair-actions">${pairFar ? `<button type="button" data-pin="far-b">${escText(`Go to ${pairFar.name}`)}</button>` : ""}<button type="button" data-pin="unpin">Unpin</button>` +
    `<p id="pair-status" class="counts-pin-status" role="status"></p></div></div>`;
}
function renderPinSection(s) {
  let el = document.getElementById("countsPin");
  const moreBody = document.getElementById("counts-more-body");
  if (!el && moreBody) {
    el = document.createElement("div");
    el.id = "countsPin";
    el.className = "counts-pin";
    moreBody.appendChild(el);
  }
  if (el) {
    const keep = document.activeElement && el.contains(document.activeElement) ? document.activeElement.getAttribute("data-pin") : null;
    el.innerHTML = pinSectionHtml(s);
    el.hidden = !el.innerHTML;
    if (keep) {
      const again = el.querySelector(`[data-pin="${keep}"]`) || el.querySelector("[data-pin]");
      if (again) {
        // the button that took focus is brought into the summary's view
        again.focus({ preventScroll: true });
        // with its status line under it, when there is one
        const last = document.getElementById("countsPinStatus") || again;
        if (typeof last.scrollIntoView === "function") last.scrollIntoView({ block: "nearest" });
      }
    }
  }
  if (pairOpen) renderPairSheet(s);
}
// the pair's sheet: beside the map on a desktop, above the bar on a phone,
// where it is the one sheet showing
function pairSheet() {
  let sheet = document.getElementById("pin-pair");
  if (!sheet) {
    sheet = document.createElement("section");
    sheet.id = "pin-pair";
    sheet.className = "shell-sheet pin-pair";
    sheet.setAttribute("role", "region");
    sheet.setAttribute("aria-labelledby", "pair-heading");
    sheet.hidden = true;
    sheet.addEventListener("keydown", (event) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      event.preventDefault();
      closePairSheet(true);
    });
    (document.getElementById("region-root") || document.body).appendChild(sheet);
  }
  return sheet;
}
function renderPairSheet(s, opts = {}) {
  const sheet = pairSheet();
  const html = pairSheetHtml(s || summaryState);
  if (!html) {
    if (!pinnedView) closePairSheet(false);
    return;
  }
  const active = document.activeElement && sheet.contains(document.activeElement) ? document.activeElement : null;
  const keep = active ? active.getAttribute("data-pin") : null;
  const onHeading = Boolean(active && active.id === "pair-heading");
  const inCities = Boolean(active && active.closest && active.closest(".pair-cities"));
  const status = sheet.querySelector("#pair-status");
  const said = status ? status.textContent : "";
  sheet.innerHTML = html;
  // the outlined line belongs to one press on one pair: it stays only while
  // both views are outlined, and never beside the too-far offer
  const stale = said === PAIR_OUTLINED_WORDS && (!pairHeldCurrent || pairFar);
  if (said && !stale) sheet.querySelector("#pair-status").textContent = said;
  // while both views are outlined a phone's sheet keeps its title and
  // actions only, so the map shows the outlines above it
  sheet.classList.toggle("pair-outlined", Boolean(pairHeldCurrent));
  sheet.hidden = false;
  document.body.classList.add("pair-open");
  if (keep) {
    const again = sheet.querySelector(`[data-pin="${keep}"]`);
    if (again) again.focus({ preventScroll: true });
  } else if (opts.focus || onHeading) {
    const heading = sheet.querySelector("#pair-heading");
    if (heading) heading.focus({ preventScroll: true });
  }
  // before a second view is chosen the cities are offered at once
  if (!pairCitiesWanted && sheet.querySelector(".pair-choosing") && cityPresets && cityPresets.length > 1) pairCitiesWanted = true;
  if (pairCitiesWanted) showPairCities(null, { focus: inCities || pairCitiesWanted === "focus" });
}
function openPairSheet(opener = null) {
  pairReturn = opener;
  claimPanelSide("pair");
  pairOpen = true;
  // a phone shows one sheet: a card gives way too
  if (IS_MOBILE) {
    if (activePlacePopup) activePlacePopup.remove();
    foldCensusOnPhone();
    // recorded starts stays on, so the cut-off still counts, with its panel
    // out of the way under the pair
  }
  renderPairSheet(summaryState, { focus: true });
}
function closePairSheet(giveFocusBack) {
  const was = pairOpen;
  if (pairHeldCurrent) hidePairExtents(false);
  pairOpen = false;
  pairCitiesWanted = false;
  pairMoreOpen = false;
  pairFar = null;
  const sheet = document.getElementById("pin-pair");
  // a closed sheet keeps no line of its own for the next pair it opens on
  const status = sheet ? sheet.querySelector("#pair-status") : null;
  if (status) status.textContent = "";
  if (sheet) sheet.hidden = true;
  document.body.classList.remove("pair-open");
  const back = pairReturn && document.contains(pairReturn) && pairReturn.offsetParent !== null ? pairReturn : countsToggle;
  pairReturn = null;
  if (was && giveFocusBack && back) back.focus({ preventScroll: true });
}
// the view on screen as [west, south, east, north]
function viewBoundsNow() {
  const b = map.getBounds();
  return [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()];
}
// the extent of a view of width × height css pixels at a centre and zoom,
// for a pinned record kept before records held their own extent
function viewBoundsAround(centre, zoom, width, height) {
  const world = 512 * Math.pow(2, zoom);
  const halfLng = (width / 2 / world) * 360;
  const y = (lat) => {
    const sin = Math.sin((Math.max(-85.05, Math.min(85.05, lat)) * Math.PI) / 180);
    return (0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)) * world;
  };
  const lat = (py) => (Math.atan(Math.sinh(Math.PI * (1 - (2 * py) / world))) * 180) / Math.PI;
  const cy = y(centre[1]);
  return [centre[0] - halfLng, lat(cy + height / 2), centre[0] + halfLng, lat(cy - height / 2)];
}
// two extents as one box the camera can fit, taking the shorter way round
// the world between them
function unionAcrossWorld(a, b) {
  const widths = [0, 360, -360].map((shift) => {
    const w = Math.min(a[0], b[0] + shift);
    const e = Math.max(a[2], b[2] + shift);
    return { shift, box: [w, Math.min(a[1], b[1]), e, Math.max(a[3], b[3])], width: e - w };
  });
  return widths.reduce((best, c) => (c.width < best.width ? c : best)).box;
}
// "Show both views": each view's extent outlined on the map (solid for this
// view, dashed for the pinned one) and the map stepped out to show both; the
// current column keeps the view it was reading until "Back to this view"
const PAIR_OUTLINED_WORDS = "Both views outlined: solid with a white dot for this view, dashed amber for the pinned view. The counts are the ones you compared.";
const PAIR_EXTENTS = { source: "pair-extents", line: "pair-extents-line", pinnedLine: "pair-extents-pinned", dot: "pair-extents-dot" };
function togglePairExtents() {
  if (pairHeldCurrent) {
    hidePairExtents(true);
    pairStatus("Back to this view.");
    return;
  }
  const rec = currentPairRecord(summaryState);
  const c = map.getCenter();
  const canvas = map.getCanvas();
  const pinnedBox = pinnedView.b || viewBoundsAround(pinnedView.c, pinnedView.z, canvas.clientWidth, canvas.clientHeight);
  const currentBox = rec.b || viewBoundsNow();
  pairHeldCurrent = { rec, camera: { center: [c.lng, c.lat], zoom: map.getZoom() } };
  const ring = (box, shift = 0) => [[box[0] + shift, box[1]], [box[2] + shift, box[1]], [box[2] + shift, box[3]], [box[0] + shift, box[3]], [box[0] + shift, box[1]]];
  const union = unionAcrossWorld(currentBox, pinnedBox);
  // the pinned box drawn on the side of the world the union chose
  const shift = [0, 360, -360].find((s) => pinnedBox[0] + s >= union[0] - 1e-6 && pinnedBox[2] + s <= union[2] + 1e-6) || 0;
  const data = { type: "FeatureCollection", features: [
    { type: "Feature", properties: { which: "current" }, geometry: { type: "LineString", coordinates: ring(currentBox) } },
    { type: "Feature", properties: { which: "pinned" }, geometry: { type: "LineString", coordinates: ring(pinnedBox, shift) } },
    // a ringed dot at each view's centre, so a view a few streets across
    // still shows when the map steps out to a whole country
    { type: "Feature", properties: { which: "current" }, geometry: { type: "Point", coordinates: [(currentBox[0] + currentBox[2]) / 2, (currentBox[1] + currentBox[3]) / 2] } },
    { type: "Feature", properties: { which: "pinned" }, geometry: { type: "Point", coordinates: [(pinnedBox[0] + pinnedBox[2]) / 2 + shift, (pinnedBox[1] + pinnedBox[3]) / 2] } }
  ] };
  const source = map.getSource(PAIR_EXTENTS.source);
  if (source) source.setData(data);
  else map.addSource(PAIR_EXTENTS.source, { type: "geojson", data });
  if (!map.getLayer(PAIR_EXTENTS.line)) {
    const line = ["==", ["geometry-type"], "LineString"];
    map.addLayer({ id: PAIR_EXTENTS.line, type: "line", source: PAIR_EXTENTS.source, filter: ["all", line, ["==", ["get", "which"], "current"]], paint: { "line-color": "#0f172a", "line-width": 3 } });
    map.addLayer({ id: PAIR_EXTENTS.pinnedLine, type: "line", source: PAIR_EXTENTS.source, filter: ["all", line, ["==", ["get", "which"], "pinned"]], paint: { "line-color": "#b45309", "line-width": 3, "line-dasharray": [2, 1.5] } });
    map.addLayer({ id: PAIR_EXTENTS.dot, type: "circle", source: PAIR_EXTENTS.source, filter: ["==", ["geometry-type"], "Point"],
      paint: { "circle-radius": 8, "circle-color": ["match", ["get", "which"], "pinned", "#fbbf24", "#f8fafc"], "circle-stroke-color": ["match", ["get", "which"], "pinned", "#b45309", "#0f172a"], "circle-stroke-width": 3 } });
  }
  renderPairSheet(summaryState);
  const sheet = document.getElementById("pin-pair");
  // the sheet is measured holding the line it will say once both views show,
  // so the fit leaves room for it; the line is put back in the same task, so
  // nothing is announced early
  const statusEl = document.getElementById("pair-status");
  const before = statusEl ? statusEl.textContent : "";
  if (statusEl) statusEl.textContent = PAIR_OUTLINED_WORDS;
  const box = sheet && !sheet.hidden ? sheet.getBoundingClientRect() : null;
  const chrome = pairChromeRects();
  if (statusEl) statusEl.textContent = before;
  // the ringed dots stand 11 px out from each view's centre, clear of the
  // sheet, the pill, the bar and the map's buttons
  const pad = pairFitPadding(chrome, window.innerWidth, window.innerHeight, IS_MOBILE && box ? box : null);
  const bounds = [[union[0], union[1]], [union[2], union[3]]];
  let camera = null;
  try {
    camera = map.cameraForBounds(bounds, { padding: pad, maxZoom: Math.min(pinnedView.z, pairHeldCurrent.camera.zoom) });
  } catch (err) {
    camera = null;
  }
  // too far apart for the map's widest view: the map stays, and the sheet
  // offers each view in turn
  if (!camera || !(camera.zoom >= map.getMinZoom() - 1e-6)) {
    pairTooFar(false);
    return;
  }
  const centres = data.features.filter((f) => f.geometry.type === "Point").map((f) => f.geometry.coordinates);
  let checked = false;
  const check = () => {
    if (checked || !pairHeldCurrent) return;
    checked = true;
    // both marks on screen and clear of the pill, the sheet and the bar, or
    // the sheet says they are too far apart to show together
    const canvas = map.getCanvas();
    const points = centres.map((c) => {
      const p = map.project(c);
      return [p.x, p.y];
    });
    if (!marksClear(points, pairChromeRects(), canvas.clientWidth, canvas.clientHeight, 12)) {
      pairTooFar(true);
      return;
    }
    pairStatus(PAIR_OUTLINED_WORDS);
  };
  map.once("moveend", () => setTimeout(check, 0));
  setTimeout(check, prefersReducedMotion() ? 300 : 1200);
  map.fitBounds(bounds, { padding: pad, duration: prefersReducedMotion() ? 0 : 600, maxZoom: Math.min(pinnedView.z, pairHeldCurrent.camera.zoom) });
}
// the chrome a mark of "Show both views" must stay clear of: the summary
// pill, a country page's census row, the pair's sheet and the bar
function pairChromeRects() {
  return ["#counts-bar", "#top-center-controls", "#pin-pair", "#bottom-actions", "#global-back", ".map-chrome .maplibregl-ctrl-bottom-right", "#corner-refresh"]
    .map((sel) => document.querySelector(sel))
    .filter((el) => el && !el.hidden && getComputedStyle(el).visibility !== "hidden" && getComputedStyle(el).display !== "none")
    .map((el) => el.getBoundingClientRect())
    .filter((r) => r.width > 0 && r.height > 0);
}
// the room round a fitted pair of views: each piece of chrome (rects of
// { left, top, right, bottom }) pads the side of the screen it stands on;
// a phone's sheet (sheet) pads the foot
function pairFitPadding(rects, width, height, sheet = null) {
  const pad = { top: 60, bottom: 80, left: 40, right: 40 };
  (rects || []).forEach((r) => {
    if (sheet && r.top === sheet.top && r.left === sheet.left) pad.bottom = Math.max(pad.bottom, height - r.top + 24);
    else if (r.left > width * 0.6) pad.right = Math.max(pad.right, width - r.left + 24);
    else if (r.right < width * 0.4 && r.bottom > height * 0.5) pad.left = Math.max(pad.left, r.right + 24);
    else if (r.bottom < height * 0.5) pad.top = Math.max(pad.top, r.bottom + 24);
    else if (r.top > height * 0.5) pad.bottom = Math.max(pad.bottom, height - r.top + 24);
  });
  return pad;
}
// every point [x, y] lies on a width × height screen, radius clear of its
// edges and of each rect ({ left, top, right, bottom })
function marksClear(points, rects, width, height, radius = 0) {
  return (points || []).every(([x, y]) => x >= radius && y >= radius && x <= width - radius && y <= height - radius &&
    !(rects || []).some((r) => x >= r.left - radius && x <= r.right + radius && y >= r.top - radius && y <= r.bottom + radius));
}
// the outlines go, the map returns to this view (when it had moved), and the
// sheet says the two cannot be shown together
function pairTooFar(moved) {
  const held = pairHeldCurrent;
  const rec = held ? held.rec : currentPairRecord(summaryState);
  const names = pinColumnLabels(pinnedView.label, rec.label);
  pairFar = { camera: held ? held.camera : { center: [map.getCenter().lng, map.getCenter().lat], zoom: map.getZoom() }, name: names[1] };
  hidePairExtents(moved);
  const sheet = document.getElementById("pin-pair");
  const first = sheet ? sheet.querySelector("[data-pin='far-a']") : null;
  if (first) first.focus({ preventScroll: true });
  announce("These views are too far apart to show together.");
}
function hidePairExtents(restore) {
  const held = pairHeldCurrent;
  pairHeldCurrent = null;
  [PAIR_EXTENTS.dot, PAIR_EXTENTS.line, PAIR_EXTENTS.pinnedLine].forEach((id) => { if (map.getLayer(id)) map.removeLayer(id); });
  if (map.getSource(PAIR_EXTENTS.source)) map.removeSource(PAIR_EXTENTS.source);
  if (restore && held) map.jumpTo(held.camera);
  if (pairOpen) renderPairSheet(summaryState);
}
// a tradition's number in either column lists that view's named places of
// the tradition; the list offers the way back to the same comparison
let pairBack = null;
function openPairTradition(which, key, opener, frame = false) {
  if (!pinnedView || !key) return;
  const rec = currentPairRecord(summaryState);
  const camera = pairHeldCurrent ? pairHeldCurrent.camera : { center: [map.getCenter().lng, map.getCenter().lat], zoom: map.getZoom() };
  const [pinnedName, currentName] = pinColumnLabels(pinnedView.label, rec.label);
  pairBack = { camera, layer: rec.layer, year: rec.year, by: rec.by, focus: traditionFocus };
  if (pairHeldCurrent) hidePairExtents(false);
  closePairSheet(false);
  if (which === "a") {
    map.jumpTo({ center: pinnedView.c, zoom: pinnedView.z });
    applyPlacesLayer(pinnedView.layer, pinnedView.year);
    applyStartsCutoff(pinnedView.by);
  } else {
    map.jumpTo(camera);
  }
  const focus = key === "unrecorded" ? "unknown" : key;
  setTraditionFocus(focus);
  const word = traditionWordFor(key);
  // the list holds the places that view counted, inside its extent, so a
  // map framed round them, or stepped out for the open list, recounts none
  const box = which === "a" ? pinnedView.b : rec.b;
  // and it, and the pill, give the comparison's count
  const counted = which === "a" ? pinnedView : rec;
  const pair = { focus, word, count: Number((counted.counts || {})[key]) || 0, total: Number(counted.total) || 0, frozen: null };
  openPlacesPanel({ kind: "view", box: Array.isArray(box) ? box : null, pair, message: { text: `${word} places in ${pinViewPhrase(which === "a" ? pinnedName : currentName)}, from the comparison.`, action: { label: "Back to the comparison", run: backToPair } } }, { opener, focusHeading: true });
  if (frame) frameListedPlaces();
}
// the box round a list's places, for "Show these places"; a single place,
// or places close together, get a box at least minDeg across. null for none
function placesFrame(coordsList, minDeg = 0.004) {
  const pts = (coordsList || []).filter((c) => Array.isArray(c) && Number.isFinite(c[0]) && Number.isFinite(c[1]));
  if (!pts.length) return null;
  let [w, s, e, n] = [pts[0][0], pts[0][1], pts[0][0], pts[0][1]];
  pts.forEach(([x, y]) => { w = Math.min(w, x); e = Math.max(e, x); s = Math.min(s, y); n = Math.max(n, y); });
  const padX = Math.max(0, (minDeg - (e - w)) / 2);
  const padY = Math.max(0, (minDeg - (n - s)) / 2);
  return [w - padX, s - padY, e + padX, n + padY];
}
// once the list has drawn, the map frames the places it lists, clear of the
// open list
function frameListedPlaces() {
  setTimeout(() => {
    const box = placesFrame((placesRows || []).map((row) => row.coords));
    if (!box) return;
    const panel = placesIsOpen() ? placesPanel.getBoundingClientRect() : null;
    const pad = { top: 70, bottom: 90, left: 40, right: 40 };
    if (panel && IS_MOBILE) pad.bottom = Math.max(pad.bottom, window.innerHeight - panel.top + 16);
    else if (panel) pad.left = Math.max(pad.left, panel.right + 16);
    try {
      map.fitBounds([[box[0], box[1]], [box[2], box[3]]], { padding: pad, maxZoom: 16, duration: prefersReducedMotion() ? 0 : 500 });
    } catch (err) {
      // a list taller than the screen leaves no room: frame without padding
      map.fitBounds([[box[0], box[1]], [box[2], box[3]]], { maxZoom: 16, duration: 0 });
    }
  }, 60);
}
function backToPair() {
  const back = pairBack;
  pairBack = null;
  if (!back) return;
  if (activePlacePopup) activePlacePopup.remove();
  if (placesIsOpen()) closePlacesPanel(false);
  setTraditionFocus(back.focus || null);
  map.jumpTo(back.camera);
  applyPlacesLayer(back.layer, back.year);
  applyStartsCutoff(back.by);
  measureWhenReady(() => {
    updateCounts();
    setTimeout(() => {
      if (pinnedView) openPairSheet(countsToggle);
    }, COUNTS_MIN_INTERVAL_MS + 50);
  });
}
document.addEventListener("click", (event) => {
  const cell = event.target && event.target.closest ? event.target.closest("#pin-pair [data-pair-side]") : null;
  if (!cell) return;
  openPairTradition(cell.getAttribute("data-pair-side"), cell.getAttribute("data-key"), cell, cell.hasAttribute("data-frame"));
});
function pinPairUrl() {
  const url = new URL(window.location.href);
  const c = map.getCenter();
  const now = summaryState && summaryState.state === "ready" && summaryState.timeEnd && !summaryState.timePresent ? Number(summaryState.timeEnd) : null;
  const period = Boolean(summaryState && summaryState.state === "ready" && summaryState.period);
  let current = { center: [normaliseLng(c.lng), c.lat], zoom: map.getZoom(), by: now, layer: period ? "period" : "all", year: period ? censusState.year : null };
  // while "Show both views" holds the view the sheet reads, the link carries
  // that view and its counting rule, not the stepped-out map
  if (pairHeldCurrent && pairHeldCurrent.camera && pairHeldCurrent.rec) {
    const rec = pairHeldCurrent.rec;
    current = { center: [normaliseLng(pairHeldCurrent.camera.center[0]), pairHeldCurrent.camera.center[1]], zoom: pairHeldCurrent.camera.zoom,
      by: Number.isFinite(rec.by) && rec.by > 0 ? rec.by : null, layer: rec.layer === "period" ? "period" : "all", year: rec.layer === "period" ? rec.year : null };
  }
  const link = pinLinkHash(pinnedView, current, viewCameFromNearMe(), pinFixes(), url.hash.slice(1).split("&"));
  url.hash = link.hash;
  return { href: url.href, pair: link.pair };
}
// what "Copy link" puts on the clipboard: the sentence, then the link
function pairCopyText(sentence, href) {
  const words = String(sentence || "").trim();
  return words ? `${words}\n${href}` : String(href);
}
function pairStatus(text) {
  const el = document.getElementById("pair-status");
  if (el) el.textContent = text;
  else pinStatus(text);
}
document.addEventListener("click", (event) => {
  const button = event.target && event.target.closest ? event.target.closest("#countsPin [data-pin], #pin-pair [data-pin]") : null;
  if (!button) return;
  const act = button.getAttribute("data-pin");
  const inSheet = Boolean(button.closest("#pin-pair"));
  let status = "";
  // the outlines go, and the map is the one the pair reads again, before any
  // step that moves the map or changes what is pinned
  if (pairHeldCurrent && ["back", "swap", "same", "another", "unpin", "pin", "far-a", "far-b"].includes(act)) hidePairExtents(act === "same");
  // a step that changes what is pinned, or where this view is, ends the
  // too-far offer
  if (["back", "swap", "same", "another", "unpin", "pin"].includes(act)) pairFar = null;
  if (["swap", "same", "unpin", "pin"].includes(act)) pairFixed = null;
  if (act === "more") {
    // the phone's folded actions open and close in place
    pairMoreOpen = button.getAttribute("aria-expanded") !== "true";
    button.setAttribute("aria-expanded", pairMoreOpen ? "true" : "false");
    const more = document.getElementById("pair-more");
    if (more) more.hidden = !pairMoreOpen;
    if (pairMoreOpen && more && typeof more.scrollIntoView === "function") more.scrollIntoView({ block: "nearest" });
    return;
  }
  if (act === "far-a" && pinnedView) {
    map.jumpTo({ center: pinnedView.c, zoom: pinnedView.z });
    applyPlacesLayer(pinnedView.layer, pinnedView.year);
    applyStartsCutoff(pinnedView.by);
    renderPinSection(summaryState);
    return;
  }
  if (act === "far-b" && pairFar) {
    map.jumpTo(pairFar.camera);
    renderPinSection(summaryState);
    return;
  }
  if (act === "pin") {
    const c = map.getCenter();
    const view = shareableView({ center: [normaliseLng(c.lng), c.lat], zoom: map.getZoom() }, viewCameFromNearMe(), pinFixes());
    if (!view) {
      status = "This view came from Near me, so it is not kept for a comparison. Move the map by hand, then compare.";
    } else {
      const label = pinLabelNow();
      keepPinnedView(pinnedViewRecord(summaryState, label, view.center, view.zoom, PLACE_SNAPSHOT ? PLACE_SNAPSHOT.iso : null, HAS_CENSUS ? censusState.year : null, viewBoundsNow()), [c.lng, c.lat]);
      renamePinnedWhenNamed(pinnedView, [c.lng, c.lat], map.getZoom());
      status = `Pinned ${pinViewPhrase(pinViewName(label, "This view"))}. Move the map to read another view beside it.`;
    }
  } else if (act === "open" && pinnedView) {
    openPairSheet(countsToggle);
    return;
  } else if (act === "close") {
    closePairSheet(true);
    return;
  } else if (act === "unpin") {
    keepPinnedView(null);
    if (inSheet) closePairSheet(true);
    status = "Unpinned.";
  } else if (act === "back" && pinnedView) {
    map.jumpTo({ center: pinnedView.c, zoom: pinnedView.z });
    applyPlacesLayer(pinnedView.layer, pinnedView.year);
    applyStartsCutoff(pinnedView.by);
  } else if (act === "swap" && pinnedView) {
    // this view is pinned in its place and the map goes to the pinned one
    const c = map.getCenter();
    const view = shareableView({ center: [normaliseLng(c.lng), c.lat], zoom: map.getZoom() }, viewCameFromNearMe(), pinFixes());
    if (!view) {
      status = "This view came from Near me, so it cannot be pinned. Move the map by hand first.";
    } else {
      const old = pinnedView;
      keepPinnedView(pinnedViewRecord(summaryState, pinLabelNow(), view.center, view.zoom, PLACE_SNAPSHOT ? PLACE_SNAPSHOT.iso : null, HAS_CENSUS ? censusState.year : null, viewBoundsNow()), [c.lng, c.lat]);
      map.jumpTo({ center: old.c, zoom: old.z });
      applyPlacesLayer(old.layer, old.year);
      applyStartsCutoff(old.by);
      status = `Swapped: ${pinViewPhrase(pinViewName(pinnedView.label, "This view"))} is pinned, and the map shows ${pinViewPhrase(pinViewName(old.label, "Pinned view"))}.`;
    }
  } else if (act === "another" && pinnedView) {
    // another pair: the city starts, the pinned view kept
    showPairCities(button);
    return;
  } else if (act === "same" && pinnedView) {
    // this view takes the pinned view's rule (its places layer, census year
    // and recorded-start cut-off), so both columns count the same thing
    applyPlacesLayer(pinnedView.layer, pinnedView.year);
    applyStartsCutoff(pinnedView.by);
    measureWhenReady(() => {
      updateCounts();
      setTimeout(() => {
        if (!pairOpen) return;
        renderPairSheet(summaryState);
        pairStatus(`Both columns now count ${pinRuleWhat(pinnedView)}.`);
        const heading = document.getElementById("pair-heading");
        if (heading) heading.focus({ preventScroll: true });
      }, COUNTS_MIN_INTERVAL_MS + 50);
    });
    return;
  } else if (act === "extent" && pinnedView) {
    togglePairExtents();
    return;
  } else if (act === "link" && pinnedView) {
    const link = pinPairUrl();
    // from the sheet, the pair's one-sentence finding goes in front of the link
    const sentence = inSheet && link.pair ? pairSentenceNow : "";
    const what = link.pair ? (sentence ? "The finding and a link to these map views copied." : "Link to these map views copied.") : "Link to the pinned view copied; this view stays out of it.";
    const say = inSheet ? pairStatus : pinStatus;
    const failed = () => say("Could not copy the link.");
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(pairCopyText(sentence, link.href)).then(() => say(what), failed);
    else failed();
  }
  renderPinSection(summaryState);
  if (status) (inSheet && pairOpen ? pairStatus : pinStatus)(status);
});
// a column's places layer, put back on a country page: the dated places for
// its census year, or all mapped places
function applyPlacesLayer(layer, year) {
  if (typeof HAS_CENSUS === "undefined" || !HAS_CENSUS) return;
  if (layer === "period" && RC.datedPlaces) {
    const go = () => {
      if (timeState.on) setTimeOn(false, null, { quiet: true });
      if (Number.isFinite(year) && year > 0) setCensusYear(year);
      placesDotState.mode = "period";
      applyCensusPaint();
    };
    if (censusState.enabled) go();
    else Promise.resolve(setCensusEnabled(true)).then(go).catch(() => {});
    return;
  }
  if (placesDotState.mode && placesDotState.mode !== "all") {
    placesDotState.mode = "all";
    applyCensusPaint();
  }
}
// the summary measured once the map has drawn what it was asked: a dated
// layer may still be loading at the first idle
// the camera at the idle that starts a settle wait: a move since then means
// another view is drawn, which is not counted under this one's name
let mapMoveCount = 0;
map.on("movestart", () => { mapMoveCount += 1; });
function cameraMark() {
  const c = map.getCenter();
  return { lng: c.lng, lat: c.lat, zoom: map.getZoom(), moves: mapMoveCount };
}
function movedSince(mark) {
  const now = cameraMark();
  return now.moves !== mark.moves || now.zoom !== mark.zoom || now.lng !== mark.lng || now.lat !== mark.lat;
}
function measureWhenReady(done, tries = 8) {
  map.once("idle", () => {
    const s = measureSummary();
    // a ready count is read again once a failed tile has had time to raise
    // the coverage flag; a map moved meanwhile waits for its next idle
    if ((s.state === "ready" && !s.partial) || tries <= 0) {
      const mark = cameraMark();
      setTimeout(() => (movedSince(mark) ? measureWhenReady(done, Math.max(0, tries - 1)) : done(measureSummary())), TILE_ERROR_SETTLE_MS);
    } else setTimeout(() => measureWhenReady(done, tries - 1), 300);
  });
  map.triggerRepaint();
}
// a count stopped at a recorded-start year: "Recorded starts" opens at the
// decade holding that year (from city zoom); none closes it
function applyStartsCutoff(by) {
  if (!Number.isFinite(by) || by <= 0) {
    if (timeState.on) setTimeOn(false, null, { quiet: true });
    return;
  }
  if (!timeAvailable()) return;
  if (!timeState.on) setTimeOn(true, null);
  const decade = Math.floor(by / 10) * 10;
  const list = timeState.decades;
  const chosen = list.includes(decade) ? decade : [...list].reverse().find((d) => d <= decade);
  if (Number.isFinite(chosen) && chosen !== timeState.decade) setTimeDecade(chosen);
}
// a link with pin= reopens the pair: the pinned camera is measured first
// (with its recorded-start year, pinby=), then the map returns to the link's
// own view (and its year, by=) and the pair opens
function restorePinFromAddress() {
  const camera = parseCameraHash(readHashParam("pin"));
  const yearOf = (name) => {
    const n = Number(readHashParam(name));
    return Number.isFinite(n) && n > 0 ? n : null;
  };
  const nowBy = yearOf("by");
  const nowLayer = parsePlacesLayer(readHashParam("places"));
  if (!camera) {
    // a link to one view with a recorded-start year or a census year's places
    if (nowBy || nowLayer) {
      map.once("idle", () => {
        if (nowLayer) applyPlacesLayer(nowLayer.layer, nowLayer.year);
        applyStartsCutoff(nowBy);
        writeHashParam("places", null);
      });
      // this runs at idle, so ask for a frame to reach the next idle
      map.triggerRepaint();
    }
    return;
  }
  const pinBy = yearOf("pinby");
  const pinLayer = parsePlacesLayer(readHashParam("pinplaces"));
  const back = { center: map.getCenter(), zoom: map.getZoom() };
  // the live column's census year, as the link's d= set it before the pinned
  // column's own year was applied
  const nowYear = HAS_CENSUS ? censusState.year : null;
  map.jumpTo({ center: camera.center, zoom: camera.zoom });
  map.once("idle", () => {
    // the pinned column is measured with its own places layer and year
    applyPlacesLayer(pinLayer ? pinLayer.layer : "all", pinLayer ? pinLayer.year : null);
    applyStartsCutoff(pinBy);
    measureWhenReady((s) => {
      if (s && s.state === "ready" && s.total) {
        keepPinnedView(pinnedViewRecord(s, pinLabelNow(), camera.center, camera.zoom, PLACE_SNAPSHOT ? PLACE_SNAPSHOT.iso : null, HAS_CENSUS ? censusState.year : null));
      }
      map.jumpTo(back);
      applyPlacesLayer(nowLayer ? nowLayer.layer : "all", nowLayer ? nowLayer.year : null);
      if (!nowLayer && Number.isFinite(nowYear) && censusState.year !== nowYear) {
        setCensusYear(nowYear);
        writeCensusHash();
      }
      map.once("idle", () => {
        applyStartsCutoff(nowBy);
        ["pin", "pinby", "by", "places", "pinplaces"].forEach((name) => writeHashParam(name, null));
        updateCounts();
        if (pinnedView) openPairSheet(countsToggle);
      });
    });
  });
}
map.once("idle", restorePinFromAddress);

// the point layers the summary counts: the dated tier in period mode, the
// overview below zoom 6, the snapshot places from there
function summaryLayers(zoom, mode) {
  if (mode === "off") return [];
  if (mode === "period") return [DATED.layer, DATED.windowLayer, DATED.areaLayer];
  const preferredLayer = zoom < 6 ? LAYERS.overview : LAYERS.places;
  return [preferredLayer];
}
function sourceSettled(sourceId) {
  try {
    return Boolean(map.getSource(sourceId)) && map.isSourceLoaded(sourceId);
  } catch (err) {
    return false;
  }
}
function measureSummary() {
  const zoom = map.getZoom();
  const mode = effectiveDotMode();
  if (mode === "off") return { state: "off" };
  if (zoom < 4) return { state: "zoom" };
  const layers = summaryLayers(zoom, mode).filter((id) => map.getLayer(id));
  const features = layers.length ? map.queryRenderedFeatures({ layers }) : [];
  if (!features.length) {
    if (placesLoadProblem) return { state: "unavailable" };
    const sourceId = mode === "period" ? DATED.source : zoom < 6 ? SOURCES.overview : SOURCES.places;
    if (!layers.length || !sourceSettled(sourceId)) return { state: "loading" };
  }
  // some tiles failed while others drew: the counts are a partial coverage
  const coverage = (placesLoadProblem === "tiles" || placesLoadProblem === "offline") && features.length ? "partial" : null;
  // where the zoom draws every place, a dot from a failed tile's stand-in
  // counts as itself alone, as the list shows it
  const single = Boolean(coverage) && mode !== "period" && zoom >= SAMPLED_BELOW_ZOOM;
  // under "Recorded starts" the summary counts the places started by the
  // decade, and says how many in view have no recorded start
  const time = timeSummaryPart(features, mode, zoom);
  const counted = time ? time.features : features;
  const tally = traditionTally(counted, KNOWN_RELIGIONS, religionTags || (religionTags = religionTagMap(null, KNOWN_RELIGIONS)), { single });
  Object.entries(tally.otherRaw || {}).forEach(([key, raws]) => {
    const seen = otherTagSpellings.get(key) || new Set();
    raws.forEach((raw) => seen.add(raw));
    otherTagSpellings.set(key, seen);
  });
  // a sample is a zoom's doing: where the zoom draws every place, a failed
  // tile's stand-in from a wider zoom is a gap the coverage line names, not
  // a sample
  const sampled = mode === "period" ? false : zoom < 6 ? true
    : coverage && zoom >= SAMPLED_BELOW_ZOOM ? false : placesCountsSampled(zoom, drawnPlacesTileZooms());
  // tiles still arriving: the count so far is labelled as partial
  const sourceId = mode === "period" ? DATED.source : zoom < 6 ? SOURCES.overview : SOURCES.places;
  const partial = !placesLoadProblem && layers.length > 0 && !sourceSettled(sourceId);
  // the changing line reads only a whole count: not a sample, not while
  // places load, not with tiles missing
  const facts = sampled || partial || coverage ? null : summaryFacts(
    counted.map((f) => ({ name: (f.properties || {}).name, religion: (f.properties || {}).religion, start: (f.properties || {}).start_date, approximate: isApproximatePlace(f.properties), feature: f })),
    (religion) => traditionKey(religion, KNOWN_RELIGIONS),
    (key) => traditionWords(key, countLabels)
  );
  const drawnCounts = time ? traditionTally(features, KNOWN_RELIGIONS, religionTags, { single }).counts : null;
  return { state: "ready", ...tally, sampled, partial, coverage, facts, period: mode === "period", ...(time ? { timeEnd: time.end, timeUndated: time.undated, timeDrawn: time.drawn, timeStarted: time.started, timePresent: time.present, drawnCounts } : {}) };
}

function updateCounts() {
  // no isStyleLoaded() gate: it skips UI sync during repaints; the
  // rendered-feature query already guards on layer presence
  if (countsScheduled) return;
  const now = performance.now();
  const elapsed = now - countsLastUpdate;
  if (elapsed < COUNTS_MIN_INTERVAL_MS) {
    countsScheduled = true;
    setTimeout(() => {
      countsScheduled = false;
      updateCounts();
    }, COUNTS_MIN_INTERVAL_MS - elapsed);
    return;
  }
  countsScheduled = true;
  requestAnimationFrame(() => {
    countsScheduled = false;
    countsLastUpdate = performance.now();
    if (countsToggle) {
      countsToggle.style.display = "inline-flex";
      countsToggle.disabled = false;
      countsToggle.setAttribute("aria-disabled", "false");
      countsToggle.title = "";
    }
    summaryState = measureSummary();
    syncDotMarkZoom(summaryState);
    syncDotShapes(summaryState);
    countsPanel.style.display = countsUserEnabled ? "block" : "none";
    renderCounts(summaryState);
    refreshPlacesPanel();
    if (timeState.on) renderTimeControl();
  });
}

// "Loading tiles…" sits above the bar, not over the map's centre, and only
// when loading outlasts a short wait; it goes when the map settles
let tileTimer = null;
let tileFailsafe = null;
function showTileStatus() {
  if (tileTimer) clearTimeout(tileTimer);
  tileTimer = setTimeout(() => {
    tileTimer = null;
    if (map.loaded()) return;
    // an open card on a phone keeps its last action clear: the line waits
    if (IS_MOBILE && activePlacePopup) return;
    tileStatus.classList.add("visible");
    tileStatus.removeAttribute("aria-hidden");
    if (tileFailsafe) clearTimeout(tileFailsafe);
    tileFailsafe = setTimeout(hideTileStatus, 12000);
  }, 450);
}
function hideTileStatus() {
  if (tileTimer) clearTimeout(tileTimer);
  if (tileFailsafe) clearTimeout(tileFailsafe);
  tileTimer = null;
  tileFailsafe = null;
  tileStatus.classList.remove("visible");
  // idle, the line is not read out
  tileStatus.setAttribute("aria-hidden", "true");
}

// ── census overlay: area choropleths ────────────────────────────────
// consumes the governed area-summary products declared in
// REGION_CONFIG.censusLevels: each level joins a summary (rows keyed on
// area_code x year) to its boundary file on the level's codeProp. a
// level whose summary carries no metric values yet renders the
// boundaries-only scaffold instead of a choropleth.
const CENSUS = {
  source: "nz-census",
  fill: "nz-census-fill",
  hatch: "nz-census-hatch",
  // a change measure at the first census: every area hatched, since there
  // is no earlier census to compare
  firstHatch: "nz-census-first-hatch",
  line: "nz-census-line",
  hover: "nz-census-hover"
};
// ---- overlay domains -------------------------------------------------
// the overlay registry (design: docs/development/multi-domain-overlay-
// design.md; build record: overlay-registry-phase1-2026-07-17.md).
// RC.overlays maps domain id -> block; when absent, the PERMANENT legacy
// shim builds a single religion domain from the top-level keys, so all
// existing pages derive byte-identical values and never migrate.
function normaliseOverlayDomains(rc) {
  if (rc.overlays && typeof rc.overlays === "object" && Object.keys(rc.overlays).length) {
    const out = {};
    for (const [id, block] of Object.entries(rc.overlays)) {
      if (!block || typeof block !== "object" || !block.levels) continue;
      out[id] = block;
    }
    if (Object.keys(out).length) return out;
  }
  return {
    religion: {
      label: "Religion",
      levels: rc.censusLevels,
      defaultLevel: rc.defaultLevel,
      defaultMetric: rc.defaultMetric,
      defaultYear: rc.defaultYear,
      timeline: rc.timeline,
      metricLabels: rc.metricLabels,
      metricsAvailable: rc.metricsAvailable
    }
  };
}
const OVERLAY_DOMAINS = normaliseOverlayDomains(RC);
// religion leads when present (it carries the place dots); otherwise the
// config's first declared domain opens
let activeDomainId = OVERLAY_DOMAINS.religion ? "religion" : Object.keys(OVERLAY_DOMAINS)[0];
function activeDomain() {
  return OVERLAY_DOMAINS[activeDomainId];
}

// each level is a governed area-summary product plus its boundary file;
// join key and display name are properties of that boundary set.
// domain-scoped: rebound by setOverlayDomain when a page declares more
// than one domain; under the legacy shim these never rebind
let CENSUS_LEVELS = activeDomain().levels;
// the census absence key: a page with no censusLevels and no overlays (the
// global map) forecloses every census entry point through this one
// predicate; every live country page declares non-empty levels, so the
// guards keyed on it are unreachable there
const HAS_CENSUS = Boolean(CENSUS_LEVELS && Object.keys(CENSUS_LEVELS).length);
// base metric definitions are shared across every country; a country whose
// construct differs (for example, adherents reported by religious bodies
// rather than a census self-identification question) overrides label/note
// text per metric via RC.metricLabels, and can hide metrics that make no
// sense for its construct via RC.metricsAvailable — the metric key, kind,
// and value formatting never change, so existing countries are unaffected
// when neither config field is present.
// counts-only products (a source that publishes member counts but no area
// denominator, for example Norway's SSB diocese series) opt in to the two
// count metrics by listing religious_affiliation_count and, when the series
// is annual, religious_affiliation_count_change in RC.metricsAvailable —
// both are optIn, so a page that does not list them is byte-identical to
// the pre-count runtime; the count change is a difference of counts and is
// never labelled in percentage points
const CENSUS_METRICS_BASE = {
  religious_affiliation_percent: {
    label: "Religious affiliation %",
    kind: "seq",
    format: (v) => `${v.toFixed(1)}%`,
    note: "share of the stated religion-response denominator"
  },
  no_religion_percent: {
    label: "No religion %",
    kind: "seq",
    format: (v) => `${v.toFixed(1)}%`,
    note: "share of the stated religion-response denominator"
  },
  places_per_10000_residents: {
    label: "Places per 10,000",
    kind: "seq",
    format: (v) => v.toFixed(1),
    note: "current place counts repeated across census years"
  },
  place_density_per_sq_km: {
    label: "Places per km²",
    kind: "seq",
    format: (v) => v.toFixed(2),
    note: "current place counts repeated across census years"
  },
  religious_change: {
    label: "Religious affiliation change",
    kind: "div",
    format: (v) => `${v > 0 ? "+" : ""}${v.toFixed(1)} pt`,
    note: "percentage-point change since the previous census"
  },
  // denomination shares (opt-in: shown only for a country that lists them in
  // metricsAvailable, so countries without a denomination breakdown are
  // unaffected). Vanuatu carries all five back to the 1967 first census
  customary_beliefs_percent: {
    label: "Customary beliefs %", kind: "seq", optIn: true,
    format: (v) => `${v.toFixed(1)}%`,
    note: "share reporting customary (kastom) beliefs"
  },
  presbyterian_percent: {
    label: "Presbyterian %", kind: "seq", optIn: true,
    format: (v) => `${v.toFixed(1)}%`,
    note: "share affiliated with the Presbyterian Church"
  },
  anglican_percent: {
    label: "Anglican %", kind: "seq", optIn: true,
    format: (v) => `${v.toFixed(1)}%`,
    note: "share affiliated with the Anglican Church"
  },
  catholic_percent: {
    label: "Catholic %", kind: "seq", optIn: true,
    format: (v) => `${v.toFixed(1)}%`,
    note: "share affiliated with the Roman Catholic Church"
  },
  seventh_day_adventist_percent: {
    label: "Seventh-day Adventist %", kind: "seq", optIn: true,
    format: (v) => `${v.toFixed(1)}%`,
    note: "share affiliated with the Seventh-day Adventist Church"
  },
  // Saint Vincent's division tables print eleven Christian-denomination
  // share columns; the seven below join the opt-in family for them.
  // Presbyterian/Congregational is the table's own combined category and
  // stays distinct from the plain presbyterian_percent above
  baptist_spiritual_percent: {
    label: "Baptist (Spiritual) %", kind: "seq", optIn: true,
    format: (v) => `${v.toFixed(1)}%`,
    note: "share affiliated with the Baptist (Spiritual) denomination"
  },
  evangelical_percent: {
    label: "Evangelical %", kind: "seq", optIn: true,
    format: (v) => `${v.toFixed(1)}%`,
    note: "share affiliated with Evangelical churches"
  },
  jehovahs_witness_percent: {
    label: "Jehovah's Witness %", kind: "seq", optIn: true,
    format: (v) => `${v.toFixed(1)}%`,
    note: "share affiliated with Jehovah's Witnesses"
  },
  methodist_percent: {
    label: "Methodist %", kind: "seq", optIn: true,
    format: (v) => `${v.toFixed(1)}%`,
    note: "share affiliated with the Methodist Church"
  },
  pentecostal_percent: {
    label: "Pentecostal %", kind: "seq", optIn: true,
    format: (v) => `${v.toFixed(1)}%`,
    note: "share affiliated with Pentecostal churches"
  },
  presbyterian_congregational_percent: {
    label: "Presbyterian/Congregational %", kind: "seq", optIn: true,
    format: (v) => `${v.toFixed(1)}%`,
    note: "share affiliated with Presbyterian or Congregational churches"
  },
  salvation_army_percent: {
    label: "Salvation Army %", kind: "seq", optIn: true,
    format: (v) => `${v.toFixed(1)}%`,
    note: "share affiliated with the Salvation Army"
  },
  other_christian_percent: {
    label: "Other Christian %", kind: "seq", optIn: true,
    format: (v) => `${v.toFixed(1)}%`,
    note: "share affiliated with other Christian denominations"
  },
  // count metrics (opt-in): for products whose source publishes counts with
  // no area denominator, so no share metric would be honest. The count is
  // the row's religious_affiliation_count; the change is a difference of
  // counts between consecutive years in the series, never percentage points
  religious_affiliation_count: {
    label: "Membership (count)", kind: "seq", optIn: true,
    format: (v) => Math.round(v).toLocaleString("en"),
    note: "administrative membership count; the source publishes no area population denominator"
  },
  religious_affiliation_count_change: {
    label: "Membership change (count)", kind: "div", optIn: true,
    format: (v) => `${v > 0 ? "+" : ""}${Math.round(v).toLocaleString("en")}`,
    note: "change in the membership count since the previous year in the series"
  },
  // building-register count (opt-in): for products whose only indicator is a
  // register of places (Bhutan's dzongkhag institutions), where mapping the
  // count onto a membership field would misstate the construct. The value is
  // the row's place_count as published; no denominator exists, so no share
  place_count: {
    label: "Places (count)", kind: "seq", optIn: true,
    format: (v) => Math.round(v).toLocaleString("en"),
    note: "register count of places; the source publishes no population denominator"
  }
};
// when a country sets metricsAvailable, its order also sets the dropdown
// order (so a country can lead with its most informative metric); otherwise
// the base order stands and opt-in metrics stay hidden
function buildCensusMetrics() {
  const domain = activeDomain();
  const allow = Array.isArray(domain.metricsAvailable) ? domain.metricsAvailable : null;
  const overrides = domain.metricLabels || {};
  const withOverride = (id) => {
    const def = CENSUS_METRICS_BASE[id];
    if (!def) return null;
    const override = overrides[id];
    return override ? { ...def, ...override } : def;
  };
  const out = {};
  if (allow) {
    for (const id of allow) {
      const def = withOverride(id);
      if (def) out[id] = def;
    }
  } else {
    for (const [id, def] of Object.entries(CENSUS_METRICS_BASE)) {
      if (def.optIn) continue;
      const override = overrides[id];
      out[id] = override ? { ...def, ...override } : def;
    }
  }
  return out;
}
let CENSUS_METRICS = buildCensusMetrics();
const censusState = {
  enabled: false,
  // the active overlay domain; single-domain pages never change it
  domain: activeDomainId,
  // the level, metric and year the overlay opens on (config): a country
  // opens on whichever metric carries data today
  level: activeDomain().defaultLevel,
  metric: activeDomain().defaultMetric,
  year: activeDomain().defaultYear,
  // per-level stores: { geojson, rows, byAreaYear, years, domains, hasFlags, loading }
  levels: {}
};

// ---- census view in the url ----------------------------------------
// the fragment carries the census view (#d=metric:year) beside the
// camera and the filters, so a border handoff — and any shared link —
// lands on the construct and wave the traveller was reading (roam v1,
// design record: docs/development/datamaps-pill-review-2026-07.md).
// an unknown metric falls back to this country's default; a year the
// arrival level lacks clamps to the nearest available wave on load.
// geography level never carries: levels do not correspond across
// countries, so the arrival keeps its own default.
(function applyCarriedCensusView() {
  const carried = readHashParam("d");
  if (!carried) return;
  const [metric, year] = carried.split(":");
  if (metric && CENSUS_METRICS[metric]) censusState.metric = metric;
  const y = Number(year);
  if (Number.isInteger(y) && y >= 1000 && y <= 9999) censusState.year = y;
})();
function writeCensusHash() {
  const carriable = censusState.enabled && !pulotuState.active;
  writeHashParam("d", carriable ? `${censusState.metric}:${censusState.year}` : null);
}

const censusToggle = document.getElementById("census-toggle");
const censusPanel = document.getElementById("census-panel");
const censusLevelSelect = document.getElementById("censusLevel");
const censusMetricSelect = document.getElementById("censusMetric");
const censusSourceSelect = document.getElementById("censusSource");
const censusYearSelect = document.getElementById("censusYear");
const censusLegend = document.getElementById("census-legend");
const censusFold = document.getElementById("census-fold");

// census is on by default; the centre Census button opens and closes its
// data panel (options, colour key, slider) rather than toggling the layer.
// folded, the panel is one bar under the button that names the overlay's
// metric, year and geography, and the whole bar opens it (ui suggestions
// item 1, accepted 2026-11-03). every screen opens the panel folded (jb
// 2026-11-03: the visitor is drawn into the map, not its text; phones had
// opened folded since earlier that day), which replaces the per-session
// dismissal memory of the tribunal (2026-07-17 item 4): the coloured map
// and the bar say what is shown, and the panel's options and notes are one
// tap away
let censusPanelOpen = false;
// the census button follows the layer (jb 2026-10-14). while the layer is
// off (the data maps pill's toggle, a failed load, a foreign location fix)
// the panel and its folded bar stay hidden, because they would describe
// a layer the map is not drawing, and the button turns the layer back on
// instead of folding the panel. censusPanelOpen is left as it was, so the
// layer's return restores the panel as the visitor left it. until the
// first enable or disable (the default enable runs at map load) the button
// reads as on, so the panel does not show the off state while the map loads
let censusLayerSettled = false;
function censusLayerOff() {
  return HAS_CENSUS && censusLayerSettled && !censusState.enabled;
}
// the open panel scrolls inside the room between its top and the bottom
// bar, so a short screen (a phone on its side) keeps every control in reach
function fitCensusPanel() {
  if (typeof requestAnimationFrame !== "function" || !censusPanel || typeof censusPanel.getBoundingClientRect !== "function") return;
  requestAnimationFrame(() => {
    if (censusPanel.hidden) return;
    censusPanel.style.maxHeight = "";
    const top = censusPanel.getBoundingClientRect().top;
    const barClear = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--bar-clear")) || 76;
    censusPanel.style.maxHeight = `${Math.max(120, Math.floor(window.innerHeight - barClear - top - 8))}px`;
  });
}
if (typeof window !== "undefined") window.addEventListener("resize", fitCensusPanel);

// on a phone the census panel, opening, takes the screen by the rule the
// other sheets share (a comparison stays: it reads the census areas)
let censusSheetShown = false;
function syncCensusPanel() {
  const off = censusLayerOff();
  if (censusPanel) censusPanel.hidden = off || !censusPanelOpen;
  const sheetShown = Boolean(IS_MOBILE && censusPanel && !censusPanel.hidden);
  const opening = sheetShown && !censusSheetShown;
  censusSheetShown = sheetShown;
  if (opening) {
    claimPanelSide("census", darkPanels().filter((panel) => panel.name !== "compare"));
    // and an open card closes, as it does for the other sheets
    if (activePlacePopup) activePlacePopup.remove();
  }  if (censusPanel && !censusPanel.hidden) fitCensusPanel();
  if (censusPanel && !censusPanel.hidden && IS_MOBILE) foldCredits();
  // the open summary takes the bar's place, so the bar folds away
  if (censusFold) censusFold.hidden = off || censusPanelOpen || countsUserEnabled;
  const foldRow = document.getElementById("census-fold-row");
  // every screen keeps the row for its on and off switch in both states, so
  // the census layer is one tap from off and one tap from on again
  if (foldRow && censusFold) foldRow.hidden = censusFold.hidden && countsUserEnabled;
  const selectArea = document.getElementById("census-select-area");
  if (selectArea) selectArea.hidden = Boolean(censusFold && censusFold.hidden);
  syncCensusSwitch(off);
  // a phone shows the data pill only while the layer is off (its press turns
  // it on); with the layer on, the folded bar is the census row
  if (typeof document !== "undefined" && document.body) {
    document.body.classList.toggle("census-on", !off);
    const shown = Boolean(censusPanel && !censusPanel.hidden);
    document.body.classList.toggle("census-open", shown);
    placeCensusSwitch(shown);
    if (shown && typeof closeCountriesList === "function") closeCountriesList();
  }
  if (!censusToggle) return;
  // the pill names the source on screen, census or pulotu
  const noun = dataSourceNoun();
  const caret = censusToggle.querySelector(".census-caret");
  const shortLabel = censusToggle.querySelector(".census-label-short");
  const longLabel = censusToggle.querySelector(".census-label-long");
  if (longLabel) longLabel.textContent = `Show ${noun} Data`;
  censusToggle.classList.toggle("census-off", off);
  if (off) {
    // an action, not a disclosure: no expanded state and no controlled
    // panel, and the accessible name keeps both visible labels
    censusToggle.removeAttribute("aria-expanded");
    censusToggle.removeAttribute("aria-controls");
    censusToggle.setAttribute("aria-label", `Show ${noun} Data on the map`);
    if (caret) caret.hidden = true;
    if (shortLabel) shortLabel.textContent = `Show ${noun}`;
    return;
  }
  censusToggle.removeAttribute("aria-label");
  censusToggle.setAttribute("aria-controls", "census-panel");
  censusToggle.setAttribute("aria-expanded", censusPanelOpen ? "true" : "false");
  if (caret) {
    caret.hidden = false;
    caret.textContent = censusPanelOpen ? "▴" : "▾";
  }
  if (shortLabel) shortLabel.textContent = noun;
}

// on a phone the open census panel takes the top of the screen, so the
// switch moves to the head of the panel while it is open, and back to the
// census row when it folds: the layer is one tap from off either way. a
// desktop does the same: the top bar has no room for another pill beside
// the summary on a laptop, so the switch leads the census row under it.
// the data maps pill's toggle at the bottom stays in step with it
function placeCensusSwitch(panelShown) {
  if (typeof document === "undefined") return;
  const button = document.getElementById("census-switch");
  const row = document.getElementById("census-fold-row");
  if (!button || !row || !censusPanel) return;
  const home = panelShown ? censusPanel : row;
  if (button.parentElement === home) return;
  const hadFocus = document.activeElement === button;
  if (panelShown) censusPanel.insertBefore(button, document.getElementById("census-passport") || censusPanel.firstChild);
  else row.appendChild(button);
  if (hadFocus) button.focus({ preventScroll: true });
}
// the name of the source the panel shows: the page's census noun, or Pulotu
// on a page that offers its cultures and has them chosen. lower, the census
// noun in lower case for the middle of a sentence; Pulotu keeps its capital.
// pulotuState is declared further down the runtime; before it is, the
// source is the census
function dataSourceNoun(lower = false) {
  let pulotu = false;
  try {
    pulotu = Boolean(pulotuState.active);
  } catch (err) {
    pulotu = false;
  }
  if (pulotu) return "Pulotu";
  const noun = RC.dataNoun || "Census";
  return lower ? noun.toLowerCase() : noun;
}
// the census switch names the layer; while the layer is drawn the whole
// pill lights in the action colour and carries a check, and its pressed
// state says the same to a screen reader. off, it is the quiet pill. the
// title says what a press does
function syncCensusSwitch(off = censusLayerOff()) {
  const button = typeof document !== "undefined" && document.getElementById("census-switch");
  if (!button) return;
  const noun = dataSourceNoun(true);
  const text = button.querySelector(".census-switch-text");
  if (text) text.textContent = `${dataSourceNoun()} data`;
  const check = button.querySelector(".layer-check");
  if (check) check.hidden = off;
  button.setAttribute("aria-pressed", off ? "false" : "true");
  button.setAttribute("title", `${off ? "Show" : "Hide"} ${noun} data on the map`);
  button.classList.toggle("census-switch-off", off);
}
{
  const button = typeof document !== "undefined" && document.getElementById("census-switch");
  if (button) button.addEventListener("click", () => {
    Promise.resolve(setCensusEnabled(censusLayerOff()))
      .catch(() => {})
      .finally(syncCensusChrome);
  });
}

function censusActive() {
  return censusState.levels[censusState.level] || null;
}
function censusLevelDef() {
  return CENSUS_LEVELS[censusState.level];
}

// one card at a time (ui suggestions item 1): every screen opens folded,
// so the card folds only a panel the visitor opened before it appeared;
// dismissing the card opens that panel again on desktop, unless the
// visitor has opened or folded it in the meantime. phones keep the bar
let censusFoldedForOnboard = false;
function foldCensusForOnboard() {
  if (!censusPanel || !censusPanelOpen) return;
  censusPanelOpen = false;
  censusFoldedForOnboard = true;
  syncCensusPanel();
}
// on a phone the open census panel folds when a card, the list of places or
// the summary opens, since they share the same screen
function foldCensusOnPhone() {
  if (!IS_MOBILE || !censusPanel || !censusPanelOpen) return;
  censusPanelOpen = false;
  syncCensusPanel();
}
function restoreCensusAfterOnboard() {
  if (!censusFoldedForOnboard) return;
  censusFoldedForOnboard = false;
  if (IS_MOBILE) return;
  censusPanelOpen = true;
  syncCensusPanel();
}
// unified timeline: a country whose eras live on different boundary
// levels (the us runs 1850-2020 across six county vintages) declares
// RC.timeline = [{year, level}, ...]. the slider then spans every era
// and switches geography level automatically as the year crosses an
// era boundary. without the config the slider spans the active level's
// years, as before.
let CENSUS_TIMELINE = Array.isArray(activeDomain().timeline)
  ? activeDomain().timeline.slice().sort((a, b) => a.year - b.year)
  : null;
function censusSliderYears() {
  const store = censusActive();
  const all = CENSUS_TIMELINE ? CENSUS_TIMELINE.map((t) => t.year) : store ? store.years : [];
  return changeSliderYears(all, pulotuState.active ? null : censusState.metric);
}
// a change measure offers only the years with an earlier census: the first
// census is never on its slider, and a change measure chosen there moves to
// the census after it (changeYearFor), so the slider never disagrees with
// the map
function changeSliderYears(years, metric) {
  if (!isChangeMetric(metric) || !Array.isArray(years) || years.length < 2) return years;
  const first = Math.min(...years);
  return years.filter((y) => y !== first);
}
// the year a measure can show: a change measure at the first census moves
// to the next census; anything else stays
function changeYearFor(years, metric, year) {
  if (!isChangeMetric(metric) || !Array.isArray(years) || years.length < 2) return year;
  const sorted = [...years].sort((a, b) => a - b);
  return year <= sorted[0] ? sorted[1] : year;
}
// the years the slider was built with: its stops do not move under a drag
let censusSliderBuiltYears = null;
// dragging across an era boundary triggers an async level load; the
// token keeps a stale load from clobbering the latest requested year
let censusYearRequestToken = 0;
function requestCensusYear(year) {
  if (!Number.isFinite(year)) return;
  const token = ++censusYearRequestToken;
  const entry = CENSUS_TIMELINE && CENSUS_TIMELINE.find((t) => t.year === year);
  if (entry && entry.level !== censusState.level) {
    void setCensusLevel(entry.level).then(() => {
      if (token === censusYearRequestToken) setCensusYear(year);
    });
    return;
  }
  setCensusYear(year);
}
// rr3 makes percentages on small denominators volatile, suppressed cells
// carry no value at all, and an unprotected denominator under 100 (the
// ratified small-cell rule, docs/development/small-cell-rule.md) is too
// fragile to colour a unit; all wash out instead of implying precision
const WASH_FLAG_SUBSTRINGS = [
  "suppressed_denominator",
  "rr3_small_denominator",
  "small_denominator",
  "boundary_change_crosswalked",
  "voluntary_survey"
];
function rowWashTokens(row) {
  return flagTokens(row).filter((t) => WASH_FLAG_SUBSTRINGS.some((s) => t.includes(s)));
}
function rowFlagged(row) {
  return rowWashTokens(row).length > 0;
}
// the flat pale wash exists for SCATTERED unreliable rows; a wash flag
// carried by every row of a displayed year would erase that whole
// year's information, so year-universal wash flags surface as a legend
// caveat instead of washing (the same distinguishes-nothing principle
// the popup asterisk uses)
function rowWashes(row, universalForYear) {
  return rowWashTokens(row).some((t) => !(universalForYear && universalForYear.has(t)));
}
// caveats and value quality are different judgements: a distinguishing
// flag earns the popup asterisk and the page's flag note (universe
// breaks, boundary vintages, construct derivations), while only the
// value-quality flags above wash the choropleth — a comparability
// caveat does not make the value itself unreliable
function flagTokens(row) {
  return typeof row?.quality_flag === "string" && row.quality_flag.length > 0
    ? row.quality_flag.split(";")
    : [];
}
// a caveat carried by EVERY row is a product-level fact (the page's
// unconditional copy carries it), not a per-row distinction: asterisking
// every row of every popup would mark nothing. the universal set is
// computed from the data, so no flag vocabulary is hardcoded here.
function computeUniversalFlags(rows) {
  if (!rows.length) return new Set();
  let universal = null;
  for (const row of rows) {
    const tokens = new Set(flagTokens(row));
    if (universal === null) {
      universal = tokens;
    } else {
      for (const t of [...universal]) if (!tokens.has(t)) universal.delete(t);
    }
    if (!universal.size) break;
  }
  return universal || new Set();
}
function rowNoted(row, universalFlags) {
  return flagTokens(row).some((t) => !(universalFlags && universalFlags.has(t)));
}
// the ratified small-cell rule (docs/development/small-cell-rule.md §3-§4)
// carries two numerator/denominator tokens the build scripts emit from the
// published counts. small_denominator_under_100 washes the choropleth (it
// is in WASH_FLAG_SUBSTRINGS above) and marks the popup share as resting on
// a denominator under 100; small_cell_under_10 never washes — it only marks
// a derived share in the popup as resting on fewer than ten people. neither
// alters, redistributes, or hides a value: display emphasis only.
function rowSmallDenominator(row) {
  return flagTokens(row).some((t) => t.includes("small_denominator_under_100"));
}
function rowSmallCell(row) {
  return flagTokens(row).some((t) => t.includes("small_cell_under_10"));
}
function metricUsesDenominator(metric) {
  // the count metrics carry no denominator, so denominator-quality washes
  // do not apply to them (only reachable when a page opts into the counts)
  return metric !== "place_density_per_sq_km" &&
    metric !== "religious_affiliation_count" &&
    metric !== "religious_affiliation_count_change" &&
    metric !== "place_count";
}

// three-stop ramps: sequential blues for levels, orange-to-blue
// diverging for change. interpolation in srgb is fine at this scale.
const SEQ_STOPS = [[224, 242, 254], [59, 130, 246], [30, 58, 138]];
const DIV_STOPS = [[194, 65, 12], [241, 245, 249], [29, 78, 216]];
function rampColour(stops, t) {
  const x = Math.min(1, Math.max(0, t)) * (stops.length - 1);
  const i = Math.min(stops.length - 2, Math.floor(x));
  const f = x - i;
  const mix = stops[i].map((c, k) => Math.round(c + (stops[i + 1][k] - c) * f));
  return `rgb(${mix[0]}, ${mix[1]}, ${mix[2]})`;
}
function rampGradient(stops) {
  return `linear-gradient(to right, ${stops.map((s) => `rgb(${s[0]}, ${s[1]}, ${s[2]})`).join(", ")})`;
}

// the change measures difference two censuses
function isChangeMetric(metric) {
  return metric === "religious_change" || metric === "religious_affiliation_count_change";
}
// the two years a change measure compares at this year ("2013 to 2018"), or
// null at the first census, which has no earlier one
function changeYearWords(years, year) {
  const sorted = [...(years || [])].sort((a, b) => a - b);
  const idx = sorted.indexOf(year);
  return idx > 0 ? `${sorted[idx - 1]} to ${year}` : null;
}
// the measure a change is taken in, for the area card's lines
function changeBaseMetric(metric) {
  if (metric === "religious_change") return "religious_affiliation_percent";
  if (metric === "religious_affiliation_count_change") return "religious_affiliation_count";
  return metric;
}
// one line per pair of censuses for the area card: points is [[year, value
// or null], ...] in the chosen measure (or, for a change measure, its
// change at each year); percent says the measure is a share, so its
// difference reads in points. a pair with a value missing says so
// a point's third element, when given, is its census basis (censusBasisKey):
// across two bases the line keeps both observed values, says "Different
// census basis" beside them and has no change (delta null, so no bar)
function censusChangeLines(points, { change = false, percent = false, format = (v) => String(v) } = {}) {
  const sorted = [...(points || [])].sort((a, b) => a[0] - b[0]);
  const lines = [];
  const shown = (v) => (percent ? `${(Math.round(v * 10) / 10).toFixed(1)}%` : format(v));
  for (let i = 1; i < sorted.length; i += 1) {
    const [from] = sorted[i - 1];
    const [to, now] = sorted[i];
    const before = sorted[i - 1][1];
    if ((sorted[i - 1][2] || "") !== (sorted[i][2] || "")) {
      const values = !change && Number.isFinite(before) && Number.isFinite(now) ? `${shown(before)} and ${shown(now)} · ` : "";
      lines.push({ from, to, delta: null, basis: true, words: `${from} to ${to}: ${values}Different census basis` });
      continue;
    }
    const delta = change ? now : (Number.isFinite(now) && Number.isFinite(before) ? now - before : null);
    if (!Number.isFinite(delta)) {
      lines.push({ from, to, delta: null, words: `${from} to ${to}: not compared` });
      continue;
    }
    const size = Math.abs(delta);
    const amount = percent ? `${size.toFixed(1)} points` : format(size);
    const words = size < (percent ? 0.05 : 1e-9)
      ? `${from} to ${to}: no change`
      : `${from} to ${to}: ${delta > 0 ? "up" : "down"} ${amount}`;
    lines.push({ from, to, delta, words });
  }
  return lines;
}

// what a census row counted, as far as setting it beside another census
// goes: the age it counted from where that was narrower than everyone
// ("aged 15+"), island values for an area's row, else "". two censuses with
// different keys stand on a different census basis
function censusBasisKey(row) {
  return compareYearNote([row]);
}
// change is computed against the previous census; the first year has none
function censusValue(code, year, metric) {
  const store = censusActive();
  if (!store) return null;
  return storeValue(store, code, year, metric);
}

function censusWashed(code, year, metric) {
  if (!metricUsesDenominator(metric)) return false;
  const store = censusActive();
  if (!store) return false;
  if (metric === "religious_change") {
    const idx = store.years.indexOf(year);
    if (idx <= 0) return true;
    const prev = store.years[idx - 1];
    return rowWashes(store.byAreaYear.get(`${code}|${year}`), store.universalFlagsByYear?.get(year)) ||
      rowWashes(store.byAreaYear.get(`${code}|${prev}`), store.universalFlagsByYear?.get(prev));
  }
  return rowWashes(store.byAreaYear.get(`${code}|${year}`), store.universalFlagsByYear?.get(year));
}

// domains span all years so colours stay comparable across the year
// selector, exclude washed rows, and clamp to the 2nd-98th percentile so
// a handful of extreme small-area values cannot compress the national
// palette; the diverging domain is symmetric about zero
function quantileOf(sorted, p) {
  if (!sorted.length) return NaN;
  const pos = (sorted.length - 1) * p;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}

function computeCensusDomains(store) {
  const domains = {};
  const clamped = {};
  for (const metric of Object.keys(CENSUS_METRICS)) {
    const values = [];
    for (const row of store.rows) {
      // skip only rows that actually wash: a year-universal wash flag
      // does not wash, so those rows must still shape the colour domain
      if (metricUsesDenominator(metric) &&
        rowWashes(row, store.universalFlagsByYear?.get(row.year))) continue;
      const v = storeValue(store, row.area_code, row.year, metric);
      if (v !== null) values.push(v);
    }
    if (!values.length) continue;
    values.sort((a, b) => a - b);
    if (CENSUS_METRICS[metric].kind === "div") {
      const magnitudes = values.map(Math.abs).sort((a, b) => a - b);
      const m = quantileOf(magnitudes, 0.98);
      domains[metric] = [-m, m];
      clamped[metric] = magnitudes[magnitudes.length - 1] > m;
    } else {
      const lo = quantileOf(values, 0.02);
      const hi = quantileOf(values, 0.98);
      domains[metric] = [lo, hi];
      clamped[metric] = values[0] < lo || values[values.length - 1] > hi;
    }
  }
  store.domains = domains;
  store.clamped = clamped;
}

// a change_withheld_* flag on either wave nulls the change metrics for
// that area: the product asserts the two waves are not comparable there
// (reclassification, instrument breaks), hence the map must not
// difference them — the area renders as no-data, never as zero change
function changeWithheld(now, prev) {
  return [now, prev].some((row) => row && flagTokens(row).some((t) => t.includes("change_withheld")));
}

// value lookup against an explicit store, usable before the store is
// installed as the active level
function storeValue(store, code, year, metric) {
  if (metric === "religious_change") {
    const idx = store.years.indexOf(year);
    if (idx <= 0) return null;
    const now = store.byAreaYear.get(`${code}|${year}`);
    const prev = store.byAreaYear.get(`${code}|${store.years[idx - 1]}`);
    if (!now || !prev) return null;
    if (changeWithheld(now, prev)) return null;
    const a = now.religious_affiliation_percent;
    const b = prev.religious_affiliation_percent;
    // guard the operands: JS coerces null to 0, so null - null is 0, not
    // NaN — a suppressed denominator must not read as zero change, and a
    // fully-pending level would otherwise fake an all-zero domain
    if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
    return a - b;
  }
  // count change mirrors religious_change but differences the raw counts;
  // the same operand and withhold guards apply — a missing count must not
  // read as zero and a withheld comparison must not paint
  if (metric === "religious_affiliation_count_change") {
    const idx = store.years.indexOf(year);
    if (idx <= 0) return null;
    const now = store.byAreaYear.get(`${code}|${year}`);
    const prev = store.byAreaYear.get(`${code}|${store.years[idx - 1]}`);
    if (!now || !prev) return null;
    if (changeWithheld(now, prev)) return null;
    const a = now.religious_affiliation_count;
    const b = prev.religious_affiliation_count;
    if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
    return a - b;
  }
  const row = store.byAreaYear.get(`${code}|${year}`);
  const v = row ? row[metric] : null;
  return Number.isFinite(v) ? v : null;
}

function syncCensusYearSelect() {
  const store = censusActive();
  if (!censusYearSelect || !store) return;
  const previous = String(censusState.year);
  censusYearSelect.innerHTML = "";
  // a change measure is offered only at years with an earlier census, each
  // named by the two years it compares; the first census stays listed only
  // while it is the year shown, so the select never disagrees with the map
  const change = isChangeMetric(censusState.metric) && !pulotuState.active;
  [...store.years].sort((a, b) => b - a).forEach((y) => {
    const pair = change ? changeYearWords(store.years, y) : null;
    if (change && !pair) return;
    const option = document.createElement("option");
    option.value = String(y);
    option.textContent = change ? (pair || `${y} (no earlier census)`) : String(y);
    censusYearSelect.appendChild(option);
  });
  const wanted = change ? String(changeYearFor(store.years, censusState.metric, censusState.year)) : previous;
  censusYearSelect.value = wanted;
  if (censusYearSelect.value !== wanted) censusYearSelect.selectedIndex = 0;
  censusState.year = Number(censusYearSelect.value);
}

async function loadCensusData(level) {
  const existing = censusState.levels[level];
  if (existing && existing.geojson) return existing.geojson;
  // callers arriving mid-load share the one in-flight promise instead of
  // reading null and treating "still loading" as failure (a rapid census
  // toggle used to lose its on-intent this way)
  if (existing && existing.loading && existing.promise) return existing.promise;
  const def = CENSUS_LEVELS[level];
  const store = { geojson: null, rows: [], byAreaYear: new Map(), years: [], domains: {}, hasFlags: false, loading: true };
  censusState.levels[level] = store;
  store.promise = loadCensusDataInto(store, def);
  return store.promise;
}

// @columnar-transport-begin
// derived columnar transport for large area summaries (schemas/
// area-summary-columns.v1.schema.json). a level opts in with summaryColumns in
// its REGION_CONFIG; the governed product (def.summary) stays canonical and is
// the fallback on any fetch, parse or shape failure, so a missing or damaged
// transport degrades to today's behaviour. configuration, not country logic.
// a deep copy of a value that came from JSON (primitives, arrays, plain objects)
function cloneJsonValue(value) {
  if (value === null || typeof value !== "object") return value;
  if (Array.isArray(value)) {
    const copy = new Array(value.length);
    for (let i = 0; i < value.length; i += 1) copy[i] = cloneJsonValue(value[i]);
    return copy;
  }
  const copy = {};
  for (const key of Object.keys(value)) copy[key] = cloneJsonValue(value[key]);
  return copy;
}

const SHA256_PATTERN = /^[0-9a-f]{64}$/;
const isPlainObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);

// the SHA-256 of fetched bytes as lower-case hex. needs a secure context
// (crypto.subtle); where it is missing this throws and the loader falls back.
async function sha256Hex(bytes) {
  const hash = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(hash), (b) => b.toString(16).padStart(2, "0")).join("");
}

// validate the whole payload before any row is built, so a payload that is
// damaged, from the wrong source or for the wrong product fails here (and
// the loader falls back) rather than altering what the map shows.
// expect: { sourceFile, sourceSha256, domain } from the level's configuration.
function expandSummaryColumns(packed, expect = {}) {
  if (!isPlainObject(packed) || packed.schema_version !== "area-summary-columns.v1") throw new Error("unsupported columnar schema_version");
  const { n, keys, constants, encoded, columns, header } = packed;
  if (typeof packed.source_file !== "string" || !packed.source_file) throw new Error("missing source_file");
  if (typeof packed.source_sha256 !== "string" || !SHA256_PATTERN.test(packed.source_sha256)) throw new Error("missing or malformed source_sha256");
  if (expect.sourceFile !== undefined && packed.source_file !== expect.sourceFile) throw new Error("source_file does not match the configured summary");
  if (expect.sourceSha256 !== undefined && packed.source_sha256 !== expect.sourceSha256) throw new Error("source_sha256 does not match the pinned summary");
  if (!Number.isInteger(n) || n < 1) throw new Error("malformed columnar summary: n");
  if (!isPlainObject(header) || Object.hasOwn(header, "rows")) throw new Error("malformed columnar summary: header");
  if (!isPlainObject(constants) || !isPlainObject(encoded) || !isPlainObject(columns)) throw new Error("malformed columnar summary: groups");
  if (!Array.isArray(keys) || keys.length < 1) throw new Error("malformed columnar summary: keys");
  const keySet = new Set();
  for (const key of keys) {
    if (typeof key !== "string" || !key || key === "__proto__") throw new Error("keys must be non-empty strings");
    if (keySet.has(key)) throw new Error(`duplicate key ${key}`);
    keySet.add(key);
  }
  // the three groups are disjoint and together are exactly the keys
  let grouped = 0;
  for (const group of [constants, encoded, columns]) {
    for (const key of Object.keys(group)) {
      if (!keySet.has(key)) throw new Error(`group key ${key} is not in keys`);
      grouped += 1;
    }
  }
  if (grouped !== keySet.size) throw new Error("keys, constants, encoded and columns disagree");
  for (const key of keys) {
    if (Number(Object.hasOwn(constants, key)) + Number(Object.hasOwn(encoded, key)) + Number(Object.hasOwn(columns, key)) !== 1) {
      throw new Error(`key ${key} is not in exactly one group`);
    }
  }
  // the runtime reads these two keys of every row, and a row is identified by
  // the pair, so the pair must be present and unique
  if (!keySet.has("area_code") || !keySet.has("year")) throw new Error("rows lack area_code or year");
  if (expect.domain !== undefined && (header.domain || "religion") !== expect.domain) throw new Error("overlay domain mismatch");
  const decoded = {};
  for (const key of keys) {
    if (Object.hasOwn(constants, key)) continue;
    let column;
    if (Object.hasOwn(encoded, key)) {
      const entry = encoded[key];
      if (!isPlainObject(entry) || !Array.isArray(entry.values) || !Array.isArray(entry.index) || entry.index.length !== n) throw new Error(`malformed encoded column ${key}`);
      const { values, index } = entry;
      column = index.map((position) => {
        if (!Number.isInteger(position) || position < 0 || position >= values.length) throw new Error(`bad position in column ${key}`);
        return values[position];
      });
    } else if (Array.isArray(columns[key]) && columns[key].length === n) {
      column = columns[key];
    } else {
      throw new Error(`missing or short column ${key}`);
    }
    decoded[key] = column;
  }
  const code = (i) => (Object.hasOwn(constants, "area_code") ? constants.area_code : decoded.area_code[i]);
  const year = (i) => (Object.hasOwn(constants, "year") ? constants.year : decoded.year[i]);
  const seen = new Set();
  for (let i = 0; i < n; i += 1) {
    const id = `${code(i)}|${year(i)}`;
    if (seen.has(id)) throw new Error(`duplicate area_code and year at row ${i}`);
    seen.add(id);
  }
  // per key: a constant, or a decoded column. arrays and objects that come from
  // a constant or a dictionary are shared by every row that holds them, so each
  // row gets its own copy and no two rows alias one value
  const nk = keys.length;
  const isConstant = keys.map((key) => Object.hasOwn(constants, key));
  const source = keys.map((key, k) => (isConstant[k] ? constants[key] : decoded[key]));
  const copies = keys.map((key, k) => isConstant[k] || Object.hasOwn(encoded, key));
  const rows = new Array(n);
  for (let i = 0; i < n; i += 1) {
    const row = {};
    for (let k = 0; k < nk; k += 1) {
      const value = isConstant[k] ? source[k] : source[k][i];
      row[keys[k]] = copies[k] ? cloneJsonValue(value) : value;
    }
    rows[i] = row;
  }
  return { ...header, rows };
}

// the summary for one level: the columnar transport when the level opts in,
// pins both SHA-256 values, and the fetched bytes verify; otherwise the
// governed product. every transport failure (fetch, hash, parse, shape,
// source, domain) takes the fallback. throws only when the governed product
// itself cannot be read. expect.domain is the overlay domain the level loads
// into.
async function fetchColumnarSummary(def, fetchImpl, expect) {
  const pinned = def.summaryColumnsSha256;
  const source = def.summarySha256;
  if (!SHA256_PATTERN.test(pinned || "") || !SHA256_PATTERN.test(source || "")) throw new Error("columnar summary is not pinned");
  const res = await fetchImpl(def.summaryColumns);
  if (!res.ok) return { unavailable: res.status };
  const bytes = await res.arrayBuffer();
  if (await sha256Hex(bytes) !== pinned) throw new Error("columnar summary does not match its pinned SHA-256");
  const packed = JSON.parse(new TextDecoder("utf-8").decode(bytes));
  return {
    summary: expandSummaryColumns(packed, {
      sourceFile: def.summary.split("/").pop(),
      sourceSha256: source,
      domain: expect.domain
    })
  };
}

async function fetchCensusSummary(def, fetchImpl = fetch, expect = {}) {
  if (def.summaryColumns) {
    try {
      const out = await fetchColumnarSummary(def, fetchImpl, expect);
      if (out.summary) return out.summary;
      console.warn(`columnar summary unavailable (${out.unavailable}); using ${def.summary}`);
    } catch (err) {
      console.warn(`columnar summary unreadable (${err && err.message}); using ${def.summary}`);
    }
  }
  const res = await fetchImpl(def.summary);
  if (!res.ok) throw new Error("census fetch failed");
  return res.json();
}
// @columnar-transport-end

// resolves once the first place dots have drawn (or the map is idle, or after
// a few seconds at most): the census boundaries are read and indexed after
// it, so their work does not hold up the first places on a slow device
let placesDrawnPromise = null;
function afterPlacesDrawn(timeoutMs = 6000) {
  if (placesDrawnPromise) return placesDrawnPromise;
  placesDrawnPromise = new Promise((resolve) => {
    let done = false;
    let last = 0;
    const finish = () => {
      if (done) return;
      done = true;
      try { map.off("render", onRender); } catch (err) { /* map not ready */ }
      resolve();
    };
    const onRender = () => {
      const now = performance.now();
      if (now - last < 100) return;
      last = now;
      try {
        const layers = [LAYERS.overview, LAYERS.places].filter((id) => map.getLayer(id));
        if (layers.length && map.queryRenderedFeatures({ layers }).length) finish();
      } catch (err) {
        // the style is still loading
      }
    };
    try {
      map.on("render", onRender);
      map.once("idle", finish);
    } catch (err) {
      finish();
    }
    setTimeout(finish, timeoutMs);
  });
  return placesDrawnPromise;
}
async function loadCensusDataInto(store, def) {
  // the message stays while the boundaries load and goes when they land
  const loadingMessage = `Loading ${(RC.dataNoun || "Census").toLowerCase()} boundaries…`;
  showClickHint(loadingMessage, { sticky: true });
  try {
    const [boundariesRes, summary] = await Promise.all([
      fetch(def.boundaries),
      fetchCensusSummary(def, fetch, { domain: censusState.domain })
    ]);
    if (!boundariesRes.ok) throw new Error("census fetch failed");
    // the files are in hand; reading and indexing them waits for the places
    await afterPlacesDrawn();
    // design §2: a product whose declared domain disagrees with the
    // config slot that loads it fails loudly rather than painting the
    // wrong construct; products without the field default to religion
    const productDomain = summary.domain || "religion";
    if (productDomain !== censusState.domain) {
      console.error(`area summary declares domain "${productDomain}" but the active overlay domain is "${censusState.domain}"`);
      throw new Error("overlay domain mismatch");
    }
    store.geojson = await boundariesRes.json();
    store.rows = summary.rows || [];
    // partial-layer declaration (ruled 2026-07-13): a level whose record is
    // partial — a unit or wave subset, a coarser or percentage-only grain, or
    // a single-denomination register — carries differentiated styling (hatch)
    // and a chrome tag. the level config wins over the summary file; either
    // may carry a plain reason string or an object with a reason field.
    store.partialLayer = normalisePartialLayer(def.partialLayer ?? summary.partial_layer);
    // passport metadata rides the product itself, so the panel can name its
    // contents without hand-written per-page prose (which drifts at 100 pages)
    store.meta = {
      sourceDatasets: Array.isArray(summary.source_datasets) ? summary.source_datasets
        : summary.source ? [summary.source] : [],
      construct: summary.construct || null,
      boundarySet: summary.boundary_set || null,
      // the boundary and place-snapshot datasets are excluded from the
      // passport identity line by their own declared ids
      boundaryId: summary.boundary_set?.source_dataset_id || null,
      snapshotId: summary.site_snapshot?.source_dataset_id || null
    };
    store.byAreaYear = new Map(store.rows.map((r) => [`${r.area_code}|${r.year}`, r]));
    store.years = [...new Set(store.rows.map((r) => r.year))].sort((a, b) => a - b);
    store.hasFlags = store.rows.some(rowFlagged);
    store.universalFlags = computeUniversalFlags(store.rows);
    store.universalFlagsByYear = new Map();
    for (const year of new Set(store.rows.map((r) => r.year))) {
      store.universalFlagsByYear.set(year,
        computeUniversalFlags(store.rows.filter((r) => r.year === year)));
    }
    computeCensusDomains(store);
  } catch (err) {
    store.geojson = null;
    showClickHint(`${RC.dataNoun || "Census"} data failed to load`, { durationMs: 3200 });
  } finally {
    store.loading = false;
    if (clickHint && clickHint.textContent === loadingMessage) hideClickHint();
  }
  return store.geojson;
}

// the default level's boundary and summary start loading during script
// evaluation rather than at the map's first idle: the fetch needs only the
// config and the carried #d= view read above, not the style. the store keeps
// the in-flight promise, so the default enable on map load awaits this same
// load. it sits after the columnar transport so that block's constants are
// initialised before the loader first reads them
if (HAS_CENSUS) void loadCensusData(censusState.level);

// reduce a partial-layer declaration to its display reason, or null when
// the layer is complete. accepts a bare string or {reason}/{note} objects.
function normalisePartialLayer(value) {
  if (!value) return null;
  if (typeof value === "string") return value;
  return value.reason || value.note || "Partial data layer";
}

// the diagonal hatch that marks a partial layer's wash. drawn once onto a
// small canvas and registered as a tiling fill-pattern; the stub strokes at
// the corners keep the 45-degree lines seamless across tile edges.
function ensureHatchImage() {
  if (map.hasImage("partial-hatch")) return;
  const size = 10;
  const canvas = document.createElement("canvas");
  canvas.width = size * 2;
  canvas.height = size * 2;
  const g = canvas.getContext("2d");
  g.strokeStyle = "rgba(15, 23, 42, 0.5)";
  g.lineWidth = 2.4;
  g.lineCap = "square";
  const s = size * 2;
  g.beginPath();
  g.moveTo(0, s); g.lineTo(s, 0);
  g.moveTo(-s / 2, s / 2); g.lineTo(s / 2, -s / 2);
  g.moveTo(s / 2, s * 1.5); g.lineTo(s * 1.5, s / 2);
  g.stroke();
  map.addImage("partial-hatch", g.getImageData(0, 0, s, s), { pixelRatio: 2 });
}

// the first-census hatch shows only for a change measure at the first year
function censusFirstHatchOpacity() {
  const store = censusActive();
  if (!store || pulotuState.active || !isChangeMetric(censusState.metric)) return 0;
  return changeYearWords(store.years, censusState.year) ? 0 : 0.85;
}
// per-feature opacity for the hatch layer: hatch exactly the units the fill
// paints with a value, so no-data washes never read as hatched data.
function censusHatchOpacityExpression() {
  const { metric, year } = censusState;
  const store = censusActive();
  const def = censusLevelDef();
  const expr = ["match", ["get", def.codeProp]];
  for (const feature of store.geojson.features) {
    const code = feature.properties[def.codeProp];
    const v = censusValue(code, year, metric);
    expr.push(code, v === null || censusWashed(code, year, metric) ? 0 : 0.5);
  }
  expr.push(0);
  return expr;
}

function censusFillExpression() {
  const { metric, year } = censusState;
  const store = censusActive();
  const def = censusLevelDef();
  const [min, max] = store.domains[metric] || [0, 1];
  const stops = CENSUS_METRICS[metric].kind === "div" ? DIV_STOPS : SEQ_STOPS;
  const expr = ["match", ["get", def.codeProp]];
  for (const feature of store.geojson.features) {
    const code = feature.properties[def.codeProp];
    const v = censusValue(code, year, metric);
    // no value (change at the first census, suppressed cells) or a
    // flagged denominator washes out instead of implying precision
    expr.push(code, v === null || censusWashed(code, year, metric)
      ? "rgba(148, 163, 184, 0.25)"
      : rampColour(stops, max === min ? 0.5 : Math.min(1, Math.max(0, (v - min) / (max - min)))));
  }
  expr.push("rgba(0, 0, 0, 0)");
  return expr;
}

// where to slot the census choropleth in the layer stack. two constraints:
// (1) it must stay beneath the project's own point/polygon layers so a place
// dot is never buried under the wash; (2) on a vector basemap it must also sit
// beneath streets, buildings, borders, and labels so infrastructure and place
// names draw on top of the fill. previously the fill anchored on the lowest
// point layer only, which on the MapTiler vector styles left it washing over
// the entire basemap (jb 2026-07-09: bahamas islands read as solid blobs).
const CENSUS_POINT_ANCHORS = [
  LAYERS.overview,
  LAYERS.polygonsFill,
  LAYERS.buildingsFill,
  LAYERS.possibleHalo,
  LAYERS.possible,
  LAYERS.places
];
// matches the first basemap layer that carries infrastructure or labels:
// roads, rail, aeroways, tunnels, bridges, buildings, transit, admin borders,
// waterway names, and place/poi symbols. land, water, landcover, and hillshade
// fills fall below this line and stay beneath the wash.
const CENSUS_INFRA_RE = /road|street|highway|motorway|bridge|tunnel|building|transit|rail|aeroway|label|place|poi|waterway[-_ ]?name|boundary|admin/i;
function censusBeforeId() {
  const style = map.getStyle();
  const layers = (style && style.layers) || [];
  // never anchor on our own layers when scanning the basemap
  const ours = new Set([
    ...Object.values(LAYERS),
    CENSUS.fill,
    CENSUS.hatch,
    CENSUS.firstHatch,
    CENSUS.line,
    CENSUS.hover
  ]);
  // vector anchor: first infrastructure/label layer. anchoring on the first
  // match keeps everything from that layer upward (and every label) above the
  // fill. the raster fallback (CARTO: one raster layer, no symbols) yields no
  // match, so this stays -1 and we degrade to the point-layer anchor below.
  let anchorIndex = -1;
  for (let i = 0; i < layers.length; i++) {
    const layer = layers[i];
    if (ours.has(layer.id)) continue;
    const src = layer["source-layer"] || "";
    if (layer.type === "symbol" || CENSUS_INFRA_RE.test(layer.id) || CENSUS_INFRA_RE.test(src)) {
      anchorIndex = i;
      break;
    }
  }
  // lowest project point/polygon layer already in the stack (if any)
  let pointIndex = -1;
  for (let i = 0; i < layers.length; i++) {
    if (CENSUS_POINT_ANCHORS.includes(layers[i].id)) {
      pointIndex = i;
      break;
    }
  }
  // insert before whichever valid anchor sits lower in the stack, so the fill
  // stays beneath both the basemap infrastructure and our own points
  const candidates = [anchorIndex, pointIndex].filter((i) => i >= 0);
  if (candidates.length === 0) return undefined;
  return layers[Math.min(...candidates)].id;
}

let censusHandlersAttached = false;
let censusLayersQueued = false;
function addCensusLayers() {
  // before the opening style there is nowhere to add them: once it loads,
  // the layers are built for the level chosen by then, not the one asked for
  // first
  if (!map.style) {
    if (!censusLayersQueued) {
      censusLayersQueued = true;
      map.once("style.load", () => {
        censusLayersQueued = false;
        addCensusLayers();
      });
    }
    return;
  }
  const store = censusActive();
  if (!censusState.enabled || !store || !store.geojson) return;
  if (map.getLayer(CENSUS.fill)) return;
  if (!map.getSource(CENSUS.source)) {
    map.addSource(CENSUS.source, {
      type: "geojson",
      data: store.geojson,
      attribution: RC.censusSourceAttribution
    });
  }
  const codeProp = censusLevelDef().codeProp;
  const beforeId = censusBeforeId();
  map.addLayer({
    id: CENSUS.fill,
    type: "fill",
    source: CENSUS.source,
    // fill opacity is configurable per country: archipelagos and other
    // small-landmass geographies need a lighter wash so island features
    // stay visible beneath the choropleth (jb 2026-07-09, bahamas)
    paint: { "fill-color": censusFillExpression(), "fill-opacity": RC.censusFillOpacity ?? 0.55 }
  }, beforeId);
  // partial layers carry the ruled diagonal hatch over the same ramp; the
  // layer only exists when the active level declares partiality, so every
  // complete layer's stack is unchanged
  if (store.partialLayer) {
    ensureHatchImage();
    map.addLayer({
      id: CENSUS.hatch,
      type: "fill",
      source: CENSUS.source,
      paint: { "fill-pattern": "partial-hatch", "fill-opacity": censusHatchOpacityExpression() }
    }, beforeId);
  }
  ensureHatchImage();
  map.addLayer({
    id: CENSUS.firstHatch,
    type: "fill",
    source: CENSUS.source,
    paint: { "fill-pattern": "partial-hatch", "fill-opacity": censusFirstHatchOpacity() }
  }, beforeId);
  map.addLayer({
    id: CENSUS.line,
    type: "line",
    source: CENSUS.source,
    paint: { "line-color": "rgba(15, 23, 42, 0.4)", "line-width": 0.8 }
  }, beforeId);
  map.addLayer({
    id: CENSUS.hover,
    type: "line",
    source: CENSUS.source,
    filter: ["==", ["get", codeProp], ""],
    paint: { "line-color": "#0f172a", "line-width": 2.2 }
  }, beforeId);
  attachCensusHandlers();
  // a level switch rebuilds these layers; the active source still rules
  // whether the fill shows
  setCensusFillForSource();
}

function removeCensusLayers() {
  [CENSUS.hover, CENSUS.line, CENSUS.firstHatch, CENSUS.hatch, CENSUS.fill].forEach((id) => {
    if (map.getLayer(id)) map.removeLayer(id);
  });
  if (map.getSource(CENSUS.source)) map.removeSource(CENSUS.source);
}

function attachCensusHandlers() {
  if (censusHandlersAttached) return;
  censusHandlersAttached = true;
  const censusHoverPopup = new maplibregl.Popup({
    closeButton: false,
    closeOnClick: false,
    maxWidth: "280px",
    offset: 10
  });
  map.on("mousemove", CENSUS.fill, (e) => {
    if (!censusState.enabled) return;
    // a touch screen has no hover: a tap's emulated move would leave a
    // see-through label over the area card it opens
    if (NO_HOVER) {
      censusHoverPopup.remove();
      return;
    }
    const feature = e.features && e.features[0];
    if (!feature) return;
    const codeProp = censusLevelDef().codeProp;
    // places win the cursor: clear area affordances under a point
    if (featuresAt(e.point, [LAYERS.places, LAYERS.overview, LAYERS.possible, ...historicalPointLayers()]).length) {
      map.setFilter(CENSUS.hover, ["==", ["get", codeProp], ""]);
      censusHoverPopup.remove();
      return;
    }
    const code = feature.properties[codeProp];
    map.setFilter(CENSUS.hover, ["==", ["get", codeProp], code]);
    const def = CENSUS_METRICS[censusState.metric];
    const v = censusValue(code, censusState.year, censusState.metric);
    const washed = censusWashed(code, censusState.year, censusState.metric);
    const valueText = v === null
      ? "no data"
      : def.format(v) + (washed ? " · small denominator" : "");
    censusHoverPopup
      .setLngLat(e.lngLat)
      .setHTML(
        censusHoverHtml(feature.properties[censusLevelDef().nameProp], def.label, censusState.year, valueText)
      )
      .addTo(map);
  });
  map.on("mouseleave", CENSUS.fill, () => {
    if (map.getLayer(CENSUS.hover)) {
      map.setFilter(CENSUS.hover, ["==", ["get", censusLevelDef().codeProp], ""]);
    }
    censusHoverPopup.remove();
  });
}

function openCensusPopup(feature, lngLat, opts = {}) {
  const store = censusActive();
  const levelDef = censusLevelDef();
  const code = feature.properties[levelDef.codeProp];
  const name = feature.properties[levelDef.nameProp];
  // the snapshot's date in words ("1 September 2026"), from the row
  const placeSnapshotDate = (row) => {
    const date = row && row.site_snapshot_date;
    if (!date) return "";
    const when = new Date(`${date}T00:00:00Z`);
    return Number.isNaN(when.getTime()) ? "" : when.toLocaleDateString("en-NZ", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
  };
  const placeSnapshotLabel = (row) => {
    if (!RC.popupPlaceSnapshotNote || !Number.isFinite(row?.place_count)) return "";
    const basis = row.place_count_basis?.replace(/^current /i, "");
    const date = row.site_snapshot_date;
    const timestamp = date && `${date}T00:00:00Z`;
    const dateLabel = date && new Date(timestamp).toLocaleDateString("en-NZ", {
      day: "numeric", month: "long", year: "numeric", timeZone: "UTC",
    });
    if (timestamp && basis?.includes(timestamp)) return basis.replace(timestamp, dateLabel);
    if (!basis && !dateLabel) return "";
    return `${basis || "OpenStreetMap snapshot"}${dateLabel ? ` as at ${dateLabel}` : ""}`;
  };
  // boundaries-only scaffold: no row for this area carries a population
  // total or a religious-affiliation/no-religion metric (survey products,
  // for example Italy, carry the latter with population_total null by
  // design), so show the area and its pending status rather than a table
  // of dashes
  const hasCountMetric = "religious_affiliation_count" in CENSUS_METRICS;
  // an area has data when any metric THIS PAGE carries holds a value on one
  // of its rows (population_total counts too). generalises the earlier
  // counts-only and place-register special cases to every opt-in product,
  // including share-only pages (VC's denomination percentages). the two
  // OSM-derived density metrics never count: pending-religion rows carry
  // them by design, and they must keep reaching the pending popup below
  const OSM_DERIVED_METRICS = new Set(["places_per_10000_residents", "place_density_per_sq_km"]);
  const productMetrics = Object.keys(CENSUS_METRICS).filter((m) => !OSM_DERIVED_METRICS.has(m));
  const areaHasData = store.years.some((year) => {
    const row = store.byAreaYear.get(`${code}|${year}`);
    return row && (
      Number.isFinite(row.population_total) ||
      productMetrics.some((metric) => Number.isFinite(row[metric]))
    );
  });
  if (!areaHasData) {
    // religion is pending, but place-of-worship density is computed
    const row = store.byAreaYear.get(`${code}|${censusState.year}`);
    const placeInfo = row && Number.isFinite(row.place_count)
      ? `<div class="place-attrs">` +
          `<div class="place-attr"><span class="place-attr-key">Places of worship</span><span class="place-attr-val">${row.place_count}</span></div>` +
          // guard the derived lines: a register product carries the count
          // with no land area, and null.toFixed would throw mid-popup
          (Number.isFinite(row.land_area_sq_km)
            ? `<div class="place-attr"><span class="place-attr-key">Land area</span><span class="place-attr-val">${row.land_area_sq_km.toFixed(0)} km²</span></div>`
            : "") +
          (Number.isFinite(row.place_density_per_sq_km)
            ? `<div class="place-attr"><span class="place-attr-key">Density</span><span class="place-attr-val">${row.place_density_per_sq_km.toFixed(3)} / km²</span></div>`
            : "") +
        `</div>`
      : "";
    // a page whose product carries no OSM place layer overrides the pending
    // wording (a register product's empty area is absent-in-source, not
    // pending) and drops the OSM credit, which only backs placeInfo lines
    const pendingNote = RC.pendingAreaNote ||
      `Place density from OpenStreetMap. ${RC.dataNoun || "Census"} religious-affiliation data are pending for this area.`;
    const snapshot = placeSnapshotLabel(row);
    const html =
      censusAreaHeaderHtml(name) +
      `<div class="card-scroll">` +
      placeInfo +
      `<div class="place-note">${pendingNote}</div>` +
      (snapshot ? `<div class="place-note">Place counts use the ${escText(snapshot)}.</div>` : "") +
      `<div class="place-note">${levelDef.credit}${placeInfo ? " · places © OpenStreetMap (ODbL)" : ""}</div>` +
      `</div>`;
    foldCensusOnPhone();
    const pending = new maplibregl.Popup({ maxWidth: IS_MOBILE ? "calc(100vw - 24px)" : "320px", className: "census-card-popup" }).setLngLat(lngLat).setHTML(html).addTo(map);
    trackPlacePopup(pending);
    requestAnimationFrame(() => clampPopupToViewport(pending));
    return;
  }
  // a blank cell in a row the source has is a figure it did not tabulate
  // (vanuatu's 1967 census has no affiliation or no-religion count); a
  // positive share under 0.05 per cent does not round to zero
  const NOT_TABULATED = '<span class="cell-missing">Not tabulated</span>';
  const fmtPercent = (v) => (Number.isFinite(v) ? escText(shareText(v, true, (x) => `${x.toFixed(1)}%`)) : NOT_TABULATED);
  const fmtRate = (v) => (Number.isFinite(v) ? v.toFixed(1) : "–");
  const fmtCount = (v) => (Number.isFinite(v) ? v : "–");
  // no-religion is a NZ/VU-style census-question construct; a country whose
  // metricsAvailable omits it (for example, the US adherents/congregations
  // construct, where absence of reported adherence is not "no religion")
  // drops the column entirely rather than showing dashes
  const hasNoReligion = "no_religion_percent" in CENSUS_METRICS;
  // the affiliation share column follows the same rule: a counts-only
  // product omits religious_affiliation_percent from metricsAvailable and
  // drops the column rather than showing a column of dashes (every
  // existing page lists the metric, so the column is unchanged for them)
  const hasAffiliationPercent = "religious_affiliation_percent" in CENSUS_METRICS;
  // popup headers keep the original short words unless a country
  // explicitly overrides the metric labels (byte-identical NZ/VU popups)
  const affiliationLabel = RC.metricLabels?.religious_affiliation_percent?.label || "Religious";
  const noReligionLabel = RC.metricLabels?.no_religion_percent?.label || "No religion";
  const countLabel = RC.metricLabels?.religious_affiliation_count?.label || "Membership (count)";
  const countDef = CENSUS_METRICS.religious_affiliation_count;
  // the place columns come from the area summary's OSM-derived counts; a
  // country that hides the place metrics (no extraction pass yet) drops
  // the columns and the OSM credit instead of showing dashes
  const hasPlaces = "places_per_10000_residents" in CENSUS_METRICS ||
    "place_density_per_sq_km" in CENSUS_METRICS;
  // when the map is showing a metric the fixed columns do not carry (a
  // denomination share, for example), lead the table with that metric so the
  // popup answers the same question the choropleth does — and a 1967 row,
  // whose affiliation column is blank by construction, still reads
  const fixedColumnMetrics = ["religious_affiliation_percent", "no_religion_percent",
    "places_per_10000_residents", "place_density_per_sq_km", "religious_affiliation_count"];
  const activeDef = CENSUS_METRICS[censusState.metric];
  const showActive = activeDef && activeDef.kind !== "div" &&
    !fixedColumnMetrics.includes(censusState.metric);
  const activeMetric = censusState.metric;
  const activeIsShareMetric = typeof activeMetric === "string" && activeMetric.endsWith("_percent");
  const fmtActive = (v) => (Number.isFinite(v) ? escText(shareText(v, activeIsShareMetric, activeDef.format)) : NOT_TABULATED);
  // the active-metric column is a derived share only when the metric is a
  // *_percent field; the count metrics render as published and carry no
  // small-cell marker (docs/development/small-cell-rule.md: the count itself
  // renders as published; only derived shares are marked)
  const activeIsShare = typeof activeMetric === "string" && activeMetric.endsWith("_percent");
  let anyFlagged = false;
  let anySmallCell = false;
  let anySmallDenom = false;
  const placeSnapshots = new Set();
  // the small-cell rule marks a derived share where the row's numerator falls
  // under ten people (†) or its denominator under 100 (‡); the markers are
  // byte-absent unless the row carries the token, so no existing product's
  // popup changes and only the numerator/denominator-token rows gain a mark
  const shareMark = (row) => {
    let mark = "";
    if (rowSmallCell(row)) { mark += "†"; anySmallCell = true; }
    if (rowSmallDenominator(row)) { mark += "‡"; anySmallDenom = true; }
    return mark;
  };
  const rowsHtml = store.years.map((year) => {
    const row = store.byAreaYear.get(`${code}|${year}`);
    if (!row) return "";
    const snapshot = hasPlaces && placeSnapshotLabel(row);
    if (snapshot) placeSnapshots.add(snapshot);
    const flagged = rowNoted(row, store.universalFlags);
    if (flagged) anyFlagged = true;
    const selected = year === censusState.year ? ' class="census-year-selected"' : "";
    // each cell carries its column's name, so a narrow card can stack a
    // year's row as labelled lines
    const cell = (label, body) => `<td data-label="${escText(label)}">${body}</td>`;
    return `<tr${selected}>
      <th scope="row">${escText(year)}${flagged ? "*" : ""}</th>
      ${showActive ? cell(activeDef.label, `${fmtActive(row[activeMetric])}${activeIsShare ? shareMark(row) : ""}`) : ""}
      ${hasCountMetric ? cell(countLabel, Number.isFinite(row.religious_affiliation_count) ? countDef.format(row.religious_affiliation_count) : NOT_TABULATED) : ""}
      ${hasAffiliationPercent ? cell(affiliationLabel, `${fmtPercent(row.religious_affiliation_percent)}${shareMark(row)}`) : ""}
      ${hasNoReligion ? cell(noReligionLabel, `${fmtPercent(row.no_religion_percent)}${shareMark(row)}`) : ""}
    </tr>`;
  }).join("");
  // the mapped places are one count from one snapshot, given once below the
  // census years rather than repeated in each year's row
  const placeRow = store.byAreaYear.get(`${code}|${censusState.year}`) ||
    store.years.map((year) => store.byAreaYear.get(`${code}|${year}`)).find((row) => row && Number.isFinite(row.place_count));
  const placeTotalHtml = hasPlaces && placeRow && Number.isFinite(placeRow.place_count)
    ? censusPlaceTotalHtml(placeRow.place_count, placeRow.places_per_10000_residents, placeSnapshotDate(placeRow) || (PLACE_SNAPSHOT ? PLACE_SNAPSHOT.words : ""))
    : "";
  const flagNote = anyFlagged && RC.censusFlagNote
    ? `<div class="place-note">${RC.censusFlagNote}</div>`
    : "";
  // small-cell footnotes: rendered only when a marked row is present, so the
  // popup is byte-identical for every product that carries neither token
  const smallCellNote = anySmallCell
    ? `<div class="place-note">† share rests on fewer than ten people</div>`
    : "";
  const smallDenomNote = anySmallDenom
    ? `<div class="place-note">‡ share rests on a denominator under 100</div>`
    : "";
  // the selected year's structured composition (area-summary.v2): source-
  // verbatim category labels with the percent and/or count exactly as
  // carried — never one derived from the other. absent on every product but
  // vanuatu, so the block is byte-absent elsewhere and the popup is unchanged
  const selectedRow = store.byAreaYear.get(`${code}|${censusState.year}`);
  const composition = Array.isArray(selectedRow?.composition) ? selectedRow.composition : [];
  const compositionHtml = composition.length
    ? `<div class="place-note">Composition (${censusState.year})</div>` +
      `<div class="place-attrs">` +
      composition.map((entry) => {
        const parts = [];
        // render the percent exactly as carried (vu ships two decimals);
        // re-rounding with toFixed would alter a published value
        if (Number.isFinite(entry.percent)) parts.push(`${entry.percent}%`);
        if (Number.isFinite(entry.count)) parts.push(String(entry.count));
        return `<div class="place-attr">` +
          `<span class="place-attr-key">${escText(entry.label_verbatim)}</span>` +
          `<span class="place-attr-val">${parts.join(" · ")}</span>` +
          `</div>`;
      }).join("") +
      `</div>`
    : "";
  const changeHtml = censusChangeHtml(store, code);
  // "Another fact": the largest change in a share between two censuses
  const factMeasures = [];
  if (hasAffiliationPercent) factMeasures.push({ label: affiliationLabel === "Religious" ? "Religious affiliation" : affiliationLabel, key: "religious_affiliation_percent" });
  if (hasNoReligion) factMeasures.push({ label: noReligionLabel, key: "no_religion_percent" });
  if (showActive && activeIsShare) factMeasures.push({ label: activeDef.label, key: activeMetric });
  const factChange = pulotuState.active ? null : censusFactChange(store, code, factMeasures);
  const factWords = censusChangeFactWords(factChange, (RC.dataNoun || "census").toLowerCase() === "census" ? "censuses" : "releases");
  const factHtml = factWords
    ? `<div class="census-fact"><button type="button" class="counts-link census-fact-more" aria-expanded="false">Another fact</button><p class="census-fact-line" hidden>${escText(factWords)}</p></div>`
    : "";
  const html =
    censusAreaHeaderHtml(name) +
    `<div class="card-scroll">` +
    changeHtml +
    `<div class="census-table-wrap"><table class="census-table">` +
    `<thead><tr><th>${RC.dataNoun || "Census"}</th>${showActive ? `<th>${activeDef.label}</th>` : ""}${hasCountMetric ? `<th>${countLabel}</th>` : ""}${hasAffiliationPercent ? `<th>${affiliationLabel}</th>` : ""}${hasNoReligion ? `<th>${noReligionLabel}</th>` : ""}</tr></thead>` +
    `<tbody>${rowsHtml}</tbody></table></div>` +
    placeTotalHtml +
    factHtml +
    compareButtonHtml(code, name) +
    compositionHtml +
    flagNote +
    smallCellNote +
    smallDenomNote +
    `<div class="place-note">${RC.popupDenominatorNote || "Percentages use the stated religion-response denominator."}</div>` +
    `<div class="place-note">${levelDef.credit}${hasPlaces ? " · places © OpenStreetMap (ODbL)" : ""}</div>` +
    `</div>`;
  foldCensusOnPhone();
  // a phone's card takes the screen's width less a margin, and a table too
  // wide for it scrolls inside the card instead of running off screen
  const popup = new maplibregl.Popup({ maxWidth: IS_MOBILE ? "calc(100vw - 24px)" : "380px", className: "census-card-popup" })
    .setLngLat(lngLat)
    .setHTML(html)
    .addTo(map);
  const factButton = popup.getElement().querySelector(".census-fact-more");
  if (factButton) {
    factButton.addEventListener("click", () => {
      const line = factButton.nextElementSibling;
      const open = factButton.getAttribute("aria-expanded") !== "true";
      factButton.setAttribute("aria-expanded", open ? "true" : "false");
      if (line) line.hidden = !open;
      requestAnimationFrame(() => clampPopupToViewport(popup));
    });
  }
  const compareButton = popup.getElement().querySelector(".census-compare-start");
  if (compareButton) {
    compareButton.addEventListener("click", () => {
      popup.remove();
      if (compareState.a && String(compareState.a.code) !== String(code)) {
        if (areaPick === "compare") endAreaPick(false);
        setCompareSecond({ code, name });
      } else {
        startCompare({ code, name });
      }
    });
  }
  trackPlacePopup(popup);
  requestAnimationFrame(() => clampPopupToViewport(popup));
  // the card's heading takes focus, so a keyboard starts at the area's name
  // rather than below its table; escape goes back to what opened it
  const title = popup.getElement().querySelector(".popup-title");
  if (title) title.setAttribute("tabindex", "-1");
  if (opts.opener) cardReturn = { el: opts.opener };
  if (opts.focus && title) {
    requestAnimationFrame(() => {
      title.focus({ preventScroll: true });
      const scroller = popup.getElement().querySelector(".card-scroll");
      if (scroller) scroller.scrollTop = 0;
    });
  }
}

// with census shading on, a place's card offers the census for the area it
// stands in ("Census for Te Aro"), which opens that area's card
function censusAreaForPlace(coords) {
  if (typeof HAS_CENSUS === "undefined" || !HAS_CENSUS || !censusState.enabled || censusLayerOff()) return null;
  const store = censusActive();
  const def = censusLevelDef();
  if (!store || !store.geojson || !def || !Array.isArray(coords)) return null;
  const feature = censusAreaAtPoint(store.geojson.features, coords);
  return feature ? { feature, name: String(feature.properties[def.nameProp] || "") } : null;
}
function censusAreaActionHtml(name) {
  return name ? `<div class="census-card-actions card-census-row"><button type="button" class="card-census">${escText(`Census for ${name}`)}</button></div>` : "";
}
function addCensusAreaAction(popup, coords) {
  const area = censusAreaForPlace(coords);
  const scroller = area && popup.getElement() ? popup.getElement().querySelector(".card-scroll") || popup.getElement().querySelector(".maplibregl-popup-content") : null;
  if (!scroller || !area.name) return;
  scroller.insertAdjacentHTML("beforeend", censusAreaActionHtml(area.name));
  const button = scroller.querySelector(".card-census");
  button.addEventListener("click", () => {
    const opener = document.activeElement;
    popup.remove();
    openCensusPopup(area.feature, { lng: coords[0], lat: coords[1] }, { focus: true, opener: opener && opener !== button ? opener : null });
  });
}

// the area card's "Another fact": the largest change in a share between two
// censuses in a row, among measures given as [{ label, points: [[year,
// value], …] }]; null when no two censuses in a row both hold a value
// the area card's "Another fact" from a store: each point read through
// storeValue, so a missing value (null, empty or not a number) stays missing
// and never reads as zero; a point also says whether its comparison with the
// census before it is withheld. measures are { label, key }
function censusFactChange(store, code, measures) {
  if (!store) return null;
  const years = [...store.years].sort((a, b) => a - b);
  return largestCensusChange((measures || []).map((m) => ({ label: m.label, points: years.map((year, i) => {
    const row = store.byAreaYear.get(`${code}|${year}`);
    const prevRow = i > 0 ? store.byAreaYear.get(`${code}|${years[i - 1]}`) : null;
    return [Number(year), storeValue(store, code, year, m.key), censusBasisKey(row), Boolean(row && prevRow && changeWithheld(row, prevRow))];
  }) })));
}
// a census value as a number, or null when it is missing: null, undefined,
// empty and anything not a finite number are missing, never zero
function censusNumber(v) {
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  if (typeof v === "string" && v.trim() !== "" && Number.isFinite(Number(v))) return Number(v);
  return null;
}
function largestCensusChange(measures) {
  let best = null;
  (measures || []).forEach((m) => {
    // every census year in order, missing values kept in place, so only two
    // adjacent censuses that both hold a value are compared: a missing
    // middle year makes no comparison across it
    const pts = (m.points || []).filter(([year]) => Number.isFinite(year)).map(([year, v, basis, withheld]) => [year, censusNumber(v), basis, withheld]).sort((a, b) => a[0] - b[0]);
    for (let i = 1; i < pts.length; i++) {
      if (pts[i][1] === null || pts[i - 1][1] === null) continue;
      // never across a change of census basis (a point's third element), nor
      // where the census withholds the comparison (its fourth)
      if ((pts[i][2] || "") !== (pts[i - 1][2] || "")) continue;
      if (pts[i][3]) continue;
      const delta = pts[i][1] - pts[i - 1][1];
      if (!best || Math.abs(delta) > Math.abs(best.delta)) best = { label: m.label, from: pts[i - 1][0], to: pts[i][0], a: pts[i - 1][1], b: pts[i][1], delta };
    }
  });
  return best && best.delta !== 0 ? best : null;
}
// the fact in words: "No religion rose from 41.9% in 2013 to 51.6% in 2018,
// the largest change between two censuses here (9.7 points)"
function censusChangeFactWords(change, noun = "censuses") {
  if (!change) return "";
  const pct = (v) => `${(Math.round(v * 10) / 10).toLocaleString("en-NZ")}%`;
  const points = Math.round(Math.abs(change.delta) * 10) / 10;
  return `${change.label} ${change.delta > 0 ? "rose" : "fell"} from ${pct(change.a)} in ${change.from} to ${pct(change.b)} in ${change.to}, the largest change between two ${noun} here (${points.toLocaleString("en-NZ")} ${points === 1 ? "point" : "points"}).`;
}
// the area card's lines for the chosen measure, one per pair of censuses,
// each with a small bar out from the middle (up to the right, down to the
// left); none for place counts, which repeat one snapshot across the years
function censusChangeHtml(store, code) {
  const metric = censusState.metric;
  if (pulotuState.active || !store || store.years.length < 2 || /^place_/.test(metric)) return "";
  const def = CENSUS_METRICS[metric];
  if (!def) return "";
  const change = isChangeMetric(metric);
  const base = changeBaseMetric(metric);
  const baseDef = CENSUS_METRICS[base] || def;
  const points = store.years.map((year) => [year, storeValue(store, code, year, change ? metric : base), censusBasisKey(store.byAreaYear.get(`${code}|${year}`))]);
  const lines = censusChangeLines(points, {
    change,
    percent: metric === "religious_change" || /_percent$/.test(base),
    format: (v) => (baseDef.format ? baseDef.format(v) : String(v)).replace(/%$/, "")
  });
  if (!lines.some((line) => Number.isFinite(line.delta))) return "";
  const largest = Math.max(...lines.map((line) => Math.abs(line.delta || 0))) || 1;
  const items = lines.map((line) => {
    const width = Number.isFinite(line.delta) ? Math.max(2, Math.round(50 * Math.abs(line.delta) / largest)) : 0;
    const bar = width ? `<span class="${line.delta >= 0 ? "up" : "down"}" style="width:${width}%"></span>` : "";
    return `<li><span class="census-change-words">${escText(line.words)}</span><span class="census-change-bar" aria-hidden="true">${bar}</span></li>`;
  }).join("");
  const title = change ? def.label : `${def.label}, change between censuses`;
  // a page whose censuses differ in what they counted says so beside the bars
  const caveat = RC.censusChangeNote ? `<p class="census-change-note">${escText(RC.censusChangeNote)}</p>` : "";
  return `<div class="place-note">${escText(title)}</div><ul class="census-change">${items}</ul>${caveat}`;
}

// the september osm snapshot represents the recent past: when the census
// year sits more than PLACE_SNAPSHOT_HORIZON years back, the dot layers
// fade hard and the legend says why — historical place layers must come
// from accepted events (docs/development/temporal-place-layer.md), not
// from pretending the present is the past
const PLACE_SNAPSHOT_HORIZON = 15;
function placeSnapshotStale() {
  return censusState.enabled &&
    (new Date().getFullYear() - censusState.year) > PLACE_SNAPSHOT_HORIZON;
}
// place-dot visibility modes (docs/development/temporal-place-layer.md):
// period = only dated dots alive at the selected year, undated snapshot
// hidden; all = snapshot plus dated layer (the pre-modes behaviour);
// off = choropleth alone. mode null means the user has not chosen, and
// the page opens in all: every place is on the map at first sight (jb
// 2026-09-21, the bahamas opened on its 2010 wave showing two dated
// places and nothing else once that wave crossed the horizon). period is
// the user's choice, offered where dated data exists; a choice persists
// across year and level changes until they change it again.
// possible: the key's possible-or-former switch, off by default and kept
// for the session only (it is carried in no link or stored state)
const placesDotState = { mode: null, future: false, possible: false };
function effectivePointsMode() {
  return placesDotState.mode || "all";
}
const DATED = {
  source: "pow-dated",
  layer: "pow-dated-points",
  futureLayer: "pow-dated-future-points",
  // PR-C (docs/development/public-map-occupancy-slider-brief-2026-09-02.md):
  // reviewed occupancy features carry start/end windows, a radius, and
  // transition lines; these layers render them beside the OSM-tag dots
  windowLayer: "pow-dated-window-points",
  areaLayer: "pow-dated-area",
  transitionLayer: "pow-dated-transition",
  ringImage: "pow-dashed-ring",
};
const DATED_AMBER = "#d68910";
let datedHandlersAttached = false;
let datedStartYears = null;
// the parsed dated product: fetched once, the first time a dated layer is
// shown, then handed to the source as data and reused after a style swap
let datedGeojson = null;
let datedLoading = null;
// the latest visibility asked of the dated layers, applied when the fetch lands
let datedWanted = { showAlive: false, showFuture: false };
// whether the wired product carries reviewed occupancy features; the
// legend explains the window and transition marks only when it does
let datedHasReviewed = false;
// the amber dashed ring for a year inside a start or end window: circle
// layers cannot dash a stroke, so the ring is a canvas icon on a symbol
// layer. re-added after every style swap (the image dies with the style)
function ensureDashedRingImage() {
  if (map.hasImage(DATED.ringImage)) return;
  const size = 40;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  ctx.strokeStyle = DATED_AMBER;
  ctx.lineWidth = 4;
  ctx.setLineDash([5, 4]);
  ctx.beginPath();
  ctx.arc(size / 2, size / 2, 14, 0, Math.PI * 2);
  ctx.stroke();
  map.addImage(DATED.ringImage, ctx.getImageData(0, 0, size, size), { pixelRatio: 2 });
}
// the predicate for a place alive at year Y (identical on every surface,
// docs/development/temporal-place-layer.md): start_year present and <= Y,
// end_year absent, null, or >= Y. point geometry only: transition lines
// share the source. a v2 place's annual record has start_year and end_year
// both at its counted year, so it passes in exactly the years it is counted
function datedAliveFilter(year) {
  return ["all",
    ["==", ["geometry-type"], "Point"],
    ["has", "start_year"],
    ["<=", ["get", "start_year"], year],
    ["any",
      ["!", ["has", "end_year"]],
      ["==", ["get", "end_year"], null],
      [">=", ["get", "end_year"], year]]
  ];
}
// Y sits inside a window when the start is not yet certain (Y before
// start_upper), the end is no longer certain (Y after end_lower), or the
// end is undated altogether (rule 10) and Y is past the certain start
function datedWindowFilter(year) {
  return ["any",
    ["all", ["has", "start_upper"], ["<", year, ["get", "start_upper"]]],
    ["all", ["has", "end_lower"], [">", year, ["get", "end_lower"]]],
    ["all", ["==", ["get", "end_unknown"], true], ["has", "start_upper"], [">", year, ["get", "start_upper"]]]
  ];
}
// the founding years the later-foundations count reads: a dot's start_year,
// except a v2 place's annual records, whose start_year is the counted year.
// such a place is read once, from the record marked founding_record, at its
// founding_year (the earliest start of its periods)
function datedFoundingYears(features) {
  const out = [];
  for (const f of features) {
    const pr = (f && f.properties) || {};
    if (Number.isFinite(pr.target_year)) {
      if (pr.founding_record === true && Number.isFinite(pr.founding_year)) out.push(pr.founding_year);
    } else if (Number.isFinite(pr.start_year)) {
      out.push(pr.start_year);
    }
  }
  return out;
}
// the later-foundations tier: dots founded after the selected year, with a
// v2 place drawn once, at its founding record, from its founding_year
function datedFutureFilter(year) {
  return ["all",
    ["==", ["geometry-type"], "Point"],
    ["any",
      ["all", ["!", ["has", "target_year"]], ["has", "start_year"], [">", ["get", "start_year"], year]],
      ["all", ["==", ["get", "founding_record"], true], ["has", "founding_year"], [">", ["get", "founding_year"], year]]]
  ];
}
// one fetch serves both the source and the legend's counts; a failed fetch
// clears the in-flight promise so the next show retries
function loadDatedPlaces() {
  if (datedGeojson) return Promise.resolve(datedGeojson);
  if (!datedLoading) {
    datedLoading = fetch(RC.datedPlaces)
      .then((r) => {
        if (!r.ok) throw new Error("dated places fetch failed");
        return r.json();
      })
      .then((geo) => {
        // the future count feeds the legend: an honest "2 places founded
        // after 2018" stops an almost-empty layer reading as a broken control
        // an approximate place moves to its published area's centre before
        // anything reads it
        geo.features = (geo.features || []).map(datedAreaFeature);
        const features = geo.features;
        datedStartYears = datedFoundingYears(features);
        datedHasReviewed = features.some((f) => f.properties && f.properties.source === "reviewed_occupancy");
        datedGeojson = geo;
        return geo;
      })
      .catch((err) => {
        datedLoading = null;
        throw err;
      });
  }
  return datedLoading;
}
// a circle's radius in pixels for a radius in metres: the world is 512
// pixels round at zoom 0, doubling with each zoom, and narrower by cos(lat)
const AREA_PX_PER_M_Z0 = 512 / 40075016.686;
function areaRadiusExpression() {
  const at = (zoom) => ["/", ["*", ["get", "radius_m"], AREA_PX_PER_M_Z0 * Math.pow(2, zoom)], ["coalesce", ["get", "cos_lat"], 1]];
  return ["interpolate", ["exponential", 2], ["zoom"], 0, at(0), 22, at(22)];
}
// the dated tiers draw a dot only for a place with an exact location
const DATED_APPROX = ["all", ["has", "radius_m"], [">", ["to-number", ["get", "radius_m"], 0], 0]];
const DATED_EXACT = ["!", DATED_APPROX];
function addDatedPlacesLayer() {
  if (!RC.datedPlaces || !datedGeojson || map.getSource(DATED.source)) return;
  map.addSource(DATED.source, { type: "geojson", data: datedGeojson });
  map.addLayer({
    id: DATED.layer,
    type: "circle",
    source: DATED.source,
    layout: { visibility: "none" },
    paint: {
      "circle-radius": ["interpolate", ["linear"], ["zoom"], 4, 3.2, 9, 5.2, 16, 7.0],
      "circle-color": dotColourExpression(),
      "circle-opacity": 0.9,
      "circle-stroke-width": 2,
      "circle-stroke-color": "#d68910"
    }
  });
  // prospective tier: dated places founded after the selected year render
  // as hollow rings when "show later foundations" is on — with perfect
  // information one would see where future places were to be built. the
  // stroke is dark slate: the lighter grey vanished on the pale basemap
  map.addLayer({
    id: DATED.futureLayer,
    type: "circle",
    source: DATED.source,
    layout: { visibility: "none" },
    paint: {
      "circle-radius": ["interpolate", ["linear"], ["zoom"], 4, 3.6, 9, 5.6, 16, 7.4],
      "circle-color": "rgba(0, 0, 0, 0)",
      "circle-stroke-width": 2.5,
      "circle-stroke-color": "#334155"
    }
  });
  // approximate places (a radius on the feature) are drawn as their published
  // area and nothing else: a soft disc in the tradition's colour, the stated
  // radius round the rounded centre at every zoom (metres to pixels through
  // cos_lat), under the dots. no dot marks a point inside it
  map.addLayer({
    id: DATED.areaLayer,
    type: "circle",
    source: DATED.source,
    layout: { visibility: "none" },
    paint: {
      "circle-radius": areaRadiusExpression(),
      "circle-color": dotColourExpression(),
      "circle-opacity": 0.16,
      "circle-blur": 0.15,
      "circle-stroke-width": 1.5,
      "circle-stroke-color": dotColourExpression(),
      "circle-stroke-opacity": 0.8
    }
  }, DATED.layer);
  // window tier: amber hollow dashed ring where Y falls inside a start or
  // end window of a reviewed occupancy
  ensureDashedRingImage();
  map.addLayer({
    id: DATED.windowLayer,
    type: "symbol",
    source: DATED.source,
    layout: {
      visibility: "none",
      "icon-image": DATED.ringImage,
      "icon-size": ["interpolate", ["linear"], ["zoom"], 4, 0.6, 9, 0.85, 16, 1.15],
      "icon-allow-overlap": true,
      "icon-ignore-placement": true
    }
  });
  // transition tier: a thin dashed line between the two members of a
  // relocation while Y lies in the transition's years
  map.addLayer({
    id: DATED.transitionLayer,
    type: "line",
    source: DATED.source,
    layout: { visibility: "none", "line-cap": "round" },
    paint: {
      "line-color": DATED_AMBER,
      "line-width": 1.5,
      "line-dasharray": [2, 2],
      "line-opacity": 0.9
    }
  });
  if (!datedHandlersAttached) {
    datedHandlersAttached = true;
    const openDatedPopup = (e) => {
      if (mapTapTaken(e)) return;
      const f = e.features && e.features[0];
      if (f) openDatedPlaceCard(f);
    };
    for (const layerId of [DATED.layer, DATED.futureLayer, DATED.windowLayer]) {
      map.on("click", layerId, openDatedPopup);
      map.on("mouseenter", layerId, () => { map.getCanvas().style.cursor = "pointer"; });
      map.on("mouseleave", layerId, () => { map.getCanvas().style.cursor = ""; });
    }
    // a press inside an area opens its card unless it lands on a dot; of
    // overlapping areas, the smallest
    map.on("click", DATED.areaLayer, (e) => {
      if (mapTapTaken(e)) return;
      const dots = [DATED.layer, DATED.futureLayer, DATED.windowLayer, LAYERS.places].filter((id) => map.getLayer(id));
      if (dots.length && map.queryRenderedFeatures(e.point, { layers: dots }).length) return;
      const areas = (e.features || []).slice().sort((a, b) => Number(a.properties.radius_m) - Number(b.properties.radius_m));
      if (areas[0]) openDatedPlaceCard(areas[0]);
    });
  }
}
// a card's ways on: "Next nearest" opens that place's card (a dated one
// when the row is dated), "Others of this tradition nearby" lists them
function wireCardWays(popup, onward, tradition, props, coords, fromList, trail = []) {
  const popupEl = popup.getElement();
  const nextButton = popupEl.querySelector('[data-way="next"]');
  if (nextButton && onward && onward.next) {
    nextButton.addEventListener("click", () => {
      popup.remove();
      if (onward.next.dated) openDatedPlaceCard(onward.next.feature, { focus: true, fromList, trail });
      else void handlePlaceFeatureClick(onward.next.feature, { lng: onward.next.coords[0], lat: onward.next.coords[1] }, { focus: true, fromList, trail });
    });
  }
  const sameButton = popupEl.querySelector('[data-way="same"]');
  if (sameButton) {
    sameButton.addEventListener("click", () => {
      popup.remove();
      setTraditionFocus(tradition);
      // the others of this tradition: the place itself is not one of them
      openPlacesPanel({ kind: "near", origin: coords, label: placeDisplayName(props), exclude: [placeListKey(props, coords)] });
    });
  }
  const back = popupEl.querySelector(".card-back");
  if (back && !back.dataset.wired) {
    back.dataset.wired = "1";
    back.addEventListener("click", () => {
      popup.remove();
      openPlacesPanel(null, { restore: true });
    });
  }
}
// a dated place's card, from a press on its dot or a row of the list
function openDatedPlaceCard(feature, opts = {}) {
  foldCensusOnPhone();
  const pr = feature.properties || {};
  const coords = datedAreaFeature(feature).geometry.coordinates;
  const fromList = Boolean(opts.fromList) || (IS_MOBILE && placesIsOpen());
  if (IS_MOBILE && placesIsOpen()) stepAsideFromList(placeListKey(pr, coords));
  const tradition = focusKeyFor(pr.religion, KNOWN_RELIGIONS);
  const selfKey = placeListKey(pr, coords);
  const trail = Array.isArray(opts.trail) ? opts.trail : [];
  // a place shown as an area has no ways on: each would measure from a
  // point the record does not publish
  const approximate = isApproximatePlace(pr);
  const onward = approximate ? null : onwardPlaces(collectPlaceRows(coords, { allTraditions: true, limit: Infinity }).rows, selfKey, tradition, KNOWN_RELIGIONS, trail);
  const popup = new maplibregl.Popup({ maxWidth: "340px", className: "place-card-popup" })
    .setLngLat(coords)
    .setHTML(datedPlacePopupHtml(pr, coords, { fromList, onwardHtml: onwardHtml(onward, traditionWords(pr.religion, countLabels)) }))
    .addTo(map);
  wireCardWays(popup, onward, tradition, pr, coords, fromList, [...trail, selfKey].slice(-30));
  notePlaceInAddress(popup, pr, coords, isApproximatePlace(pr));
  trackPlacePopup(popup);
  // an area has no point to mark
  markSelectedPlace(isApproximatePlace(pr) ? null : coords);
  popup.on("close", () => {
    if (selectedPlaceCoords === coords) markSelectedPlace(null);
  });
  requestAnimationFrame(() => clampPopupToViewport(popup));
  const title = popup.getElement().querySelector(".popup-title");
  if (title && opts.focus) {
    title.setAttribute("tabindex", "-1");
    title.focus({ preventScroll: true });
  }
}
function syncDatedPlaces(showAlive, showFuture) {
  if (!RC.datedPlaces) return;
  datedWanted = { showAlive, showFuture };
  if (!map.getSource(DATED.source)) {
    // a hidden layer that does not exist needs no hiding: the product is
    // fetched only when a dated tier is first shown
    if (!showAlive && !showFuture) return;
    if (!datedGeojson) {
      // only the sync that starts the fetch waits on it; later syncs while it
      // is in flight just update datedWanted, which the landing applies
      if (datedLoading) return;
      loadDatedPlaces().then(() => {
        const apply = () => {
          syncDatedPlaces(datedWanted.showAlive, datedWanted.showFuture);
          updateCensusLegend();
        };
        try {
          apply();
        } catch (e) {
          // a style swap in flight refuses new sources; retry once it settles
          map.once("idle", () => { try { apply(); } catch (err) { /* dated layer is optional */ } });
        }
      }).catch(() => { /* the layer and its count stay absent; the next show retries */ });
      return;
    }
    addDatedPlacesLayer();
  }
  if (!map.getLayer(DATED.layer)) return;
  const year = censusState.year;
  const alive = datedAliveFilter(year);
  const window_ = datedWindowFilter(year);
  const setVisible = (layerId, visible) => {
    if (map.getLayer(layerId)) map.setLayoutProperty(layerId, "visibility", visible ? "visible" : "none");
  };
  if (showAlive) {
    // open-ended places carry end_year as an explicit null (the key is
    // present), so ["has","end_year"] is true for them; datedAliveFilter
    // tests the value for null as well, or every still-open place would
    // be filtered out. a year inside a reviewed window moves the place
    // from the solid dot to the dashed ring
    map.setFilter(DATED.layer, ["all", alive, ["!", window_], DATED_EXACT]);
    if (map.getLayer(DATED.windowLayer)) map.setFilter(DATED.windowLayer, ["all", alive, window_, DATED_EXACT]);
    if (map.getLayer(DATED.areaLayer)) map.setFilter(DATED.areaLayer, ["all", alive, DATED_APPROX]);
    if (map.getLayer(DATED.transitionLayer)) {
      map.setFilter(DATED.transitionLayer, ["all",
        ["==", ["geometry-type"], "LineString"],
        ["==", ["get", "kind"], "transition"],
        ["<=", ["get", "year_lower"], year],
        [">=", ["get", "year_upper"], year]
      ]);
    }
  }
  setVisible(DATED.layer, showAlive);
  setVisible(DATED.windowLayer, showAlive);
  setVisible(DATED.areaLayer, showAlive);
  setVisible(DATED.transitionLayer, showAlive);
  if (!map.getLayer(DATED.futureLayer)) return;
  if (showFuture) {
    map.setFilter(DATED.futureLayer, ["all", datedFutureFilter(censusState.year), DATED_EXACT]);
    map.setLayoutProperty(DATED.futureLayer, "visibility", "visible");
  } else {
    map.setLayoutProperty(DATED.futureLayer, "visibility", "none");
  }
}

// ── pulotu cultures layer ──────────────────────────────────────────
// the ratified cultures layer (docs/development/pulotu-cultures-layer.md,
// amended by pi directive 2026-07-12): documented cultural reconstructions
// from the pulotu database, selected as a DATA SOURCE beside the census,
// never blended with place dots or census metrics (the never-merge rule).
// the product is one global geojson; each page filters to its own country
// tag. the census year slider never touches the cultures: selecting the
// pulotu source swaps the whole temporal frame to the dataset's own three
// time points (traditional / post-contact / current), and each culture's
// own calendar anchors stay declared in its popup.
const PULOTU = { source: "pow-pulotu", layer: "pow-pulotu-points" };
let pulotuHandlersAttached = false;
// which source drives the panel: the census (default) or pulotu. time and
// metric are pulotu's own; they survive source flips within a session
const pulotuState = { active: false, time: "traditional", metric: "belief_in_gods" };
// the dataset's temporal model is three time layers carried on the
// variables (68 traditional, 16 post-contact, 4 current); the timeline
// renders exactly those three points — nothing between them exists
const PULOTU_TIME_POINTS = [
  { id: "traditional", label: "Traditional", metrics: ["belief_in_gods", "belief_in_ancestral_spirits", "supernatural_punishment_for_impiety"],
    note: "Values are reconstructed for each culture's own traditional anchor year, between 1521 and 1983; each culture's card gives its year." },
  { id: "postcontact", label: "Post-contact", metrics: ["adoption_world_religion"],
    note: "Values describe change between each culture's traditional anchor year and its contemporary anchor year; each culture's card gives both years." },
  { id: "current", label: "Current", metrics: ["dominant_world_religion"],
    note: "Values describe each culture at its own contemporary anchor year, mostly between 2014 and 2020; each culture's card gives its year." }
];
// the curated set with the record's own code frame: [code, legend label,
// colour]. ordinal scales ride a violet ramp and the nominal dominant-
// world-religion variable carries distinct hues, all outside the census
// blue/orange palettes (the measurement-diversity separation guard).
// legend labels shorten the record's code descriptions; the popup keeps
// the full text
const PULOTU_METRICS = {
  belief_in_gods: { label: "Belief in god(s)", codes: [
    [0, "Absent", "#ede9fe"], [1, "Present, minor focus", "#c4b5fd"],
    [2, "Present, major focus", "#8b5cf6"], [3, "Present, principal focus", "#4c1d95"]] },
  belief_in_ancestral_spirits: { label: "Belief in ancestral spirits", codes: [
    [0, "Absent", "#ede9fe"], [1, "Present, minor focus", "#c4b5fd"],
    [2, "Present, major focus", "#8b5cf6"], [3, "Present, principal focus", "#4c1d95"]] },
  supernatural_punishment_for_impiety: { label: "Supernatural punishment for impiety", codes: [
    [0, "Absent", "#ede9fe"], [1, "Present", "#4c1d95"]] },
  adoption_world_religion: { label: "Adoption of a world religion", codes: [
    [0, "Absent or minimal", "#ede9fe"], [1, "Present but minor", "#c4b5fd"],
    [2, "Present and major", "#8b5cf6"], [3, "Present and predominant", "#4c1d95"]] },
  dominant_world_religion: { label: "Dominant world religion", codes: [
    [1, "Christianity", "#6d28d9"], [2, "Islam", "#0f766e"], [3, "Hinduism / Buddhism", "#b45309"]] }
};
const PULOTU_MISSING_COLOUR = "rgba(148, 163, 184, 0.55)";
// heading order and membership follow the dataset's own organisation;
// each key carries the record's variable name so a missing value still
// names its variable (a null entry has no name of its own to read)
const PULOTU_GROUPS = [
  ["Traditional Culture", [
    ["belief_in_gods", "Belief in god(s)"],
    ["belief_in_ancestral_spirits", "Belief in ancestral spirits"],
    ["supernatural_punishment_for_impiety", "Belief in supernatural punishment for impiety"]
  ]],
  ["Post-Contact History", [["adoption_world_religion", "Adoption of a world religion"]]],
  ["Current Culture", [["dominant_world_religion", "Dominant world religion"]]]
];
// the geojson loads once per session; each feature's curated codes are
// flattened onto top-level properties (code_<metric>, -1 = not documented)
// so paint expressions can match on them — maplibre expressions cannot
// reach into the nested values object
let pulotuStore = null;
let pulotuLoading = null;
async function loadPulotuData() {
  if (pulotuStore) return pulotuStore;
  if (pulotuLoading) return pulotuLoading;
  pulotuLoading = (async () => {
    const res = await fetch(RC.pulotuCultures.data);
    const gj = await res.json();
    for (const f of gj.features) {
      const values = f.properties.values || {};
      for (const key of Object.keys(PULOTU_METRICS)) {
        const v = values[key];
        f.properties[`code_${key}`] = v && v.code !== null && v.code !== undefined ? v.code : -1;
      }
    }
    pulotuStore = {
      data: gj,
      countryFeatures: gj.features.filter((f) => f.properties.country_iso2 === RC.countryCode)
    };
    return pulotuStore;
  })();
  return pulotuLoading;
}
async function addPulotuLayer() {
  if (!RC.pulotuCultures || map.getLayer(PULOTU.layer)) return;
  const store = await loadPulotuData();
  // a source flip can arrive before the style finishes its first load
  // (or right after a basemap switch); adding layers then throws, so
  // wait until the style reports loaded — styledata fires repeatedly
  // through a style load, so this resolves at the earliest safe moment
  // rather than waiting for a full tile idle.
  //
  // the earlier `while (!isStyleLoaded) await once("styledata")` form lost
  // the wakeup when the style finished in the gap between the check and the
  // once-listener registering: an early flip during the INITIAL load then
  // parked here forever, and setDataSource never reached its metric/level
  // select swap, leaving the census selects stale until a second flip cycle
  // (the tonga early-flip defect). registering the listener before the
  // re-check, and polling as a backstop wake, closes the gap. the clean path
  // is unchanged: an already-loaded style skips the wait entirely, exactly
  // as before, so the post-initial-load flip on vu/sb is unaffected.
  if (!map.isStyleLoaded()) {
    await new Promise((resolve) => {
      const settle = () => {
        if (!map.isStyleLoaded()) return;
        map.off("styledata", settle);
        clearInterval(poll);
        resolve();
      };
      const poll = setInterval(settle, 50);
      map.on("styledata", settle);
      settle();
    });
  }
  if (map.getLayer(PULOTU.layer)) return;
  // a basemap switch drops the layer but can leave the source; reuse it
  if (!map.getSource(PULOTU.source)) {
    map.addSource(PULOTU.source, { type: "geojson", data: store.data });
  }
  // points colour by the selected variable's own codes; the heavier white
  // halo keeps the reconstruction points visually apart from enumeration
  // dots (the measurement-diversity separation guard)
  map.addLayer({
    id: PULOTU.layer,
    type: "circle",
    source: PULOTU.source,
    layout: { visibility: "none" },
    filter: ["==", ["get", "country_iso2"], RC.countryCode],
    paint: {
      "circle-radius": ["interpolate", ["linear"], ["zoom"], 4, 5.0, 9, 8.0, 16, 11.0],
      "circle-color": pulotuColourExpression(),
      "circle-opacity": 0.92,
      "circle-stroke-width": 2.5,
      "circle-stroke-color": "#ffffff"
    }
  });
  if (!pulotuHandlersAttached) {
    pulotuHandlersAttached = true;
    map.on("click", PULOTU.layer, (e) => {
      if (mapTapTaken(e)) return;
      const f = e.features && e.features[0];
      if (!f) return;
      const pr = f.properties || {};
      // maplibre stringifies nested feature properties
      let values = {}, timeFocus = {};
      try { values = typeof pr.values === "string" ? JSON.parse(pr.values) : (pr.values || {}); } catch (err) { /* row renders as not documented */ }
      try { timeFocus = typeof pr.time_focus === "string" ? JSON.parse(pr.time_focus) : (pr.time_focus || {}); } catch (err) { /* anchors omitted */ }
      const anchorRow = (key, node) => node && Number.isFinite(node.year)
        ? `<div class="place-attr"><span class="place-attr-key">${key}</span><span class="place-attr-val">${node.year}</span></div>`
        : "";
      // each value renders its label head; the full code definition rides
      // the title attribute, and every documented value cites its sources
      const valueRow = (v) => {
        if (!v || v.code === null || v.code === undefined) {
          return `<span class="pulotu-val pulotu-val-missing">not documented</span>`;
        }
        const full = escText(v.label || "");
        const head = escText(String(v.label || "").split(" (")[0]);
        const src = (v.sources || []).length
          ? ` <span class="pulotu-src">${escText(v.sources.join(", "))}</span>`
          : "";
        return `<span class="pulotu-val" title="${full}">${head}</span>${src}`;
      };
      const groups = PULOTU_GROUPS.map(([heading, keys]) => {
        const rows = keys.map(([k, fallbackName]) => {
          const v = values[k];
          const name = escText(v && v.variable ? v.variable : fallbackName);
          return `<div class="place-attr"><span class="place-attr-key">${name}</span><span class="place-attr-val">${valueRow(v)}</span></div>`;
        }).join("");
        return `<div class="pulotu-group-title">${heading}</div><div class="place-attrs">${rows}</div>`;
      }).join("");
      const popup = new maplibregl.Popup({ maxWidth: "360px" })
        .setLngLat(f.geometry.coordinates)
        .setHTML(
          `<div class="popup-header"><span class="popup-title">${escText(pr.name || pr.culture_id)}</span></div>` +
          `<div class="place-attrs">` +
          anchorRow("Traditional state time focus", timeFocus.traditional_state) +
          anchorRow("Contemporary time focus", timeFocus.contemporary) +
          `</div>` +
          groups +
          `<div class="place-note">A documented cultural reconstruction from the Pulotu database — values cite the database's sources; the full record carries all 88 variables.</div>` +
          (safeHttpUrl(pr.record_url) ? `<div class="popup-actions"><a href="${escText(safeHttpUrl(pr.record_url))}" target="_blank" rel="noopener">Full Pulotu record</a></div>` : "")
        )
        .addTo(map);
      trackPlacePopup(popup);
    });
    map.on("mouseenter", PULOTU.layer, () => { map.getCanvas().style.cursor = "pointer"; });
    map.on("mouseleave", PULOTU.layer, () => { map.getCanvas().style.cursor = ""; });
  }
}
function pulotuTimePoint() {
  return PULOTU_TIME_POINTS.find((t) => t.id === pulotuState.time) || PULOTU_TIME_POINTS[0];
}
// points match on the flattened code properties; an undocumented value
// (code -1 falls through to the default) greys out rather than implying
// an observation the record does not carry
function pulotuColourExpression() {
  const def = PULOTU_METRICS[pulotuState.metric];
  const expr = ["match", ["get", `code_${pulotuState.metric}`]];
  for (const [code, , colour] of def.codes) expr.push(code, colour);
  expr.push(PULOTU_MISSING_COLOUR);
  return expr;
}
function applyPulotuPaint() {
  if (!map.getLayer(PULOTU.layer)) return;
  map.setPaintProperty(PULOTU.layer, "circle-color", pulotuColourExpression());
}
// the pulotu legend is categorical: one swatch per code the country's
// cultures actually carry, with counts, plus the regime declaration the
// measurement-diversity principle requires
// the cultures whose points lie in a view's bounds ({ west, south, east,
// north }, east past 180 when the view crosses the antimeridian); with no
// bounds, every culture
function pulotuCulturesInView(features, bounds) {
  if (!bounds) return features.slice();
  const { west, south, east, north } = bounds;
  if (![west, south, east, north].every(Number.isFinite)) return features.slice();
  const wholeWorld = east - west >= 360;
  return features.filter((f) => {
    const c = f && f.geometry && f.geometry.coordinates;
    if (!c || !Number.isFinite(c[0]) || !Number.isFinite(c[1])) return false;
    if (c[1] < south || c[1] > north) return false;
    return wholeWorld || [c[0], c[0] - 360, c[0] + 360].some((x) => x >= west && x <= east);
  });
}
function pulotuViewBounds() {
  if (typeof map === "undefined" || !map || typeof map.getBounds !== "function") return null;
  const b = map.getBounds();
  return b ? { west: b.getWest(), south: b.getSouth(), east: b.getEast(), north: b.getNorth() } : null;
}
// the panel when the view holds none of the source's cultures: the fact, no
// counts, and the way to the place's own data: when the view rests over
// another data country, a button that takes the data maps pill's offer, so
// a phone, whose bar shows only this country's cell, needs no second step
function pulotuEmptyViewHtml(offer) {
  const lead = `<div class="census-legend-title">No Pulotu cultures in this view</div>`;
  if (offer && offer.name) {
    const name = escText(offer.name);
    return `${lead}<div class="census-legend-note pulotu-empty-next">This view is in ${name}, which has its own data map.</div>` +
      `<button type="button" class="pulotu-empty-go">Open the ${name} data map<span aria-hidden="true">→</span></button>`;
  }
  return `${lead}<div class="census-legend-note pulotu-empty-next">Move the map to the cultures' points to read them again.</div>`;
}
// the button acts through the data maps pill itself, so the hand-off carries
// the view and the return row exactly as the pill does
function wirePulotuEmptyGo(scale) {
  const go = scale.querySelector(".pulotu-empty-go");
  if (!go) return;
  go.addEventListener("click", () => {
    const pill = document.getElementById("datamaps-go");
    if (pill && pulotuViewOffer()) pill.click();
  });
}
// what the panel last drew from, so a move that changes nothing redraws nothing
let pulotuViewKey = "";
function pulotuViewOffer() {
  // the offer's state is declared further down the runtime; before it is,
  // there is no offer
  try {
    return offerMode === "offer" && offerRegion ? offerRegion : null;
  } catch (err) {
    return null;
  }
}
function renderPulotuLegend() {
  if (!censusLegend) return;
  const scale = document.getElementById("census-legend-scale");
  if (!scale) return;
  censusLegend.hidden = false;
  const tp = pulotuTimePoint();
  const def = PULOTU_METRICS[pulotuState.metric];
  // the counts are the cultures in the view, so a view away from them shows
  // no figures rather than the country's
  const feats = pulotuCulturesInView((pulotuStore && pulotuStore.countryFeatures) || [], pulotuViewBounds());
  const offer = pulotuViewOffer();
  pulotuViewKey = pulotuLegendKey(feats, offer);
  if (!feats.length) {
    scale.innerHTML = pulotuEmptyViewHtml(offer);
    wirePulotuEmptyGo(scale);
    return;
  }
  const counts = new Map();
  let missing = 0;
  for (const f of feats) {
    const code = f.properties[`code_${pulotuState.metric}`];
    if (code === -1) missing += 1;
    else counts.set(code, (counts.get(code) || 0) + 1);
  }
  const legendRow = (colour, label, n) =>
    `<div class="pulotu-legend-row"><span class="pulotu-swatch" style="background:${colour}"></span><span class="pulotu-legend-label">${escText(label)}</span><span class="pulotu-legend-count">${n}</span></div>`;
  const rows = def.codes
    .filter(([code]) => counts.has(code))
    .map(([code, label, colour]) => legendRow(colour, label, counts.get(code)))
    .join("");
  const missingRow = missing ? legendRow(PULOTU_MISSING_COLOUR, "not documented", missing) : "";
  scale.innerHTML =
    `<div class="census-legend-title">Pulotu cultures: ${escText(def.label)} (${tp.label})</div>` +
    rows + missingRow +
    `<div class="census-legend-note">${tp.note}</div>` +
    `<div class="census-legend-note">Pulotu cultures are documented cultural reconstructions, not counts — the timeline steps through Pulotu's own three time points, never ${(RC.dataNoun || "census").toLowerCase()} years. © Pulotu (D-PLACE CLDF v1.3.1, CC BY 4.0)</div>`;
}
// the pulotu timeline replaces the census year slider wholesale: three
// stops, worded not numbered, because the dataset's temporal model has
// exactly three points and nothing between them
function syncPulotuTimeStrip() {
  const timeEl = document.getElementById("census-time");
  if (!timeEl) return;
  const idx = Math.max(0, PULOTU_TIME_POINTS.findIndex((t) => t.id === pulotuState.time));
  const panel = document.getElementById("census-panel");
  if (panel) panel.classList.remove("census-long");
  timeEl.hidden = false;
  timeEl.innerHTML =
    `<div class="census-time-row">` +
      `<input id="census-slider" class="census-slider" type="range" min="0" max="${PULOTU_TIME_POINTS.length - 1}" step="1" value="${idx}" aria-label="Pulotu time point">` +
    `</div>` +
    `<div class="census-ticks pulotu-ticks">${PULOTU_TIME_POINTS.map((t) => `<span data-time="${t.id}">${t.label}</span>`).join("")}</div>`;
  const slider = document.getElementById("census-slider");
  if (slider) {
    slider.addEventListener("input", () => {
      const tp = PULOTU_TIME_POINTS[Number(slider.value)];
      if (tp) setPulotuTime(tp.id);
    });
  }
  markPulotuTick();
}
function markPulotuTick() {
  document.querySelectorAll("#census-time .census-ticks span[data-time]").forEach((span) => {
    span.classList.toggle("census-tick-active", span.dataset.time === pulotuState.time);
  });
}
function setPulotuTime(id) {
  const tp = PULOTU_TIME_POINTS.find((t) => t.id === id);
  if (!tp || pulotuState.time === id) return;
  pulotuState.time = id;
  // a metric belongs to exactly one time layer; crossing layers swaps to
  // the new layer's lead metric
  if (!tp.metrics.includes(pulotuState.metric)) pulotuState.metric = tp.metrics[0];
  populateMetricOptions();
  applyPulotuPaint();
  updateCensusLegend();
  markPulotuTick();
}
// one metric select serves both sources; its options swap with the source
// (and, under pulotu, with the active time point)
function populateMetricOptions() {
  if (!censusMetricSelect) return;
  censusMetricSelect.innerHTML = "";
  if (pulotuState.active) {
    for (const id of pulotuTimePoint().metrics) {
      const option = document.createElement("option");
      option.value = id;
      option.textContent = PULOTU_METRICS[id].label;
      censusMetricSelect.appendChild(option);
    }
    censusMetricSelect.value = pulotuState.metric;
  } else {
    for (const [id, def] of Object.entries(CENSUS_METRICS)) {
      const option = document.createElement("option");
      option.value = id;
      option.textContent = def.label;
      censusMetricSelect.appendChild(option);
    }
    censusMetricSelect.value = censusState.metric;
  }
}
// under the pulotu source the census fill and hover hide (never-merge,
// enforced at source level); the boundary line stays for orientation
function setCensusFillForSource() {
  const vis = pulotuState.active ? "none" : "visible";
  for (const id of [CENSUS.fill, CENSUS.hover, CENSUS.firstHatch]) {
    if (map.getLayer(id)) map.setLayoutProperty(id, "visibility", vis);
  }
}
// the source switch: the panel's metric select, timeline, legend, and
// layers all follow. pow place dots stay under the points control's own
// modes in either source (the pi's "retain the pows optionally")
async function setDataSource(src) {
  const wantPulotu = src === "pulotu" && !!RC.pulotuCultures;
  if (pulotuState.active === wantPulotu) return;
  pulotuState.active = wantPulotu;
  if (censusSourceSelect) censusSourceSelect.value = wantPulotu ? "pulotu" : "census";
  if (wantPulotu) {
    try {
      await addPulotuLayer();
    } catch (e) {
      // a failed load must not strand a half-switched panel: revert to
      // the census source and let the user retry
      pulotuState.active = false;
      if (censusSourceSelect) censusSourceSelect.value = "census";
      return;
    }
  }
  // geography has no meaning for a point layer; the select returns with
  // the census source
  if (censusLevelSelect) censusLevelSelect.hidden = wantPulotu;
  const panel = document.getElementById("census-panel");
  if (panel) panel.classList.toggle("pulotu-mode", wantPulotu);
  populateMetricOptions();
  setCensusFillForSource();
  syncPulotuCultures();
  if (wantPulotu) {
    applyPulotuPaint();
    syncPulotuTimeStrip();
    updateCensusLegend();
    // pulotu metrics name another dataset's constructs; the carried
    // census view would mislead a handoff, so the fragment drops it
    writeCensusHash();
  } else {
    syncCensusTimeSlider();
    if (censusState.enabled && censusActive()) applyCensusPaint();
    else updateCensusLegend();
  }
  syncPlaceDotEra();
  // the switch, the data pill and the data maps pill's toggle name the
  // source now on screen
  syncCensusChrome();
}
// redraws the panel after a move when the cultures in view, or the offer
// under the centre, have changed; the person's metric and time stay as set
function pulotuLegendKey(feats, offer) {
  return `${pulotuState.metric}|${pulotuState.time}|${offer ? offer.code : ""}|${feats.map((f) => f.properties && f.properties.culture_id).join(",")}`;
}
function refreshPulotuForView() {
  if (!pulotuState.active || !censusState.enabled || !pulotuStore) return;
  const feats = pulotuCulturesInView(pulotuStore.countryFeatures || [], pulotuViewBounds());
  if (pulotuLegendKey(feats, pulotuViewOffer()) === pulotuViewKey) return;
  renderPulotuLegend();
}
if (RC.pulotuCultures && typeof map !== "undefined" && map && typeof map.on === "function") {
  // after the move's other handlers, the data maps pill's offer among them
  map.on("moveend", () => setTimeout(refreshPulotuForView, 0));
}
function syncPulotuCultures() {
  if (!RC.pulotuCultures) return;
  // a basemap switch drops the layer; rebuild it when the pulotu source
  // is active, then let the rebuilt layer take the current paint and
  // visibility
  if (!map.getLayer(PULOTU.layer)) {
    if (pulotuState.active) {
      void addPulotuLayer().then(() => {
        if (!map.getLayer(PULOTU.layer)) return;
        applyPulotuPaint();
        map.setLayoutProperty(PULOTU.layer, "visibility",
          censusState.enabled && pulotuState.active ? "visible" : "none");
      }).catch(() => { /* the next sync retries */ });
    }
    return;
  }
  const show = censusState.enabled && pulotuState.active;
  map.setLayoutProperty(PULOTU.layer, "visibility", show ? "visible" : "none");
}

// the condition that picks out one tradition's dots ("unknown" stands for
// every religion outside the palette and for none recorded)
function traditionCondition(key, knownKeys, aliases = new Map(), otherSpellings = typeof otherTagSpellings === "undefined" ? null : otherTagSpellings) {
  const rel = ["downcase", ["to-string", ["coalesce", ["get", "religion"], "unknown"]]];
  // one tradition outside the palette ("other:bahai"): the tags seen for it
  if (String(key).startsWith("other:")) {
    const want = String(key).slice(6);
    const seen = otherSpellings && typeof otherSpellings.get === "function" ? otherSpellings.get(want) : null;
    return ["match", rel, [...new Set([want, want.replace(/_/g, " "), ...(seen ? [...seen] : [])])], true, false];
  }
  // the summary's folding (religionTagMap): each tag, with spaces for its
  // underscores, that stands for a palette tradition ("muslim") or for none ("")
  const spellings = (want) => {
    const out = [];
    aliases.forEach((code, tag) => {
      if (want !== undefined && code !== want) return;
      out.push(tag, tag.replace(/_/g, " "));
    });
    return out;
  };
  const unique = (list) => [...new Set(list)];
  const folded = unique(spellings().filter((tag) => !knownKeys.includes(tag)));
  const toTraditions = [];
  aliases.forEach((code, tag) => { if (code) toTraditions.push(tag, tag.replace(/_/g, " ")); });
  if (key === "unknown") return ["!", ["match", rel, unique([...knownKeys, ...toTraditions]), true, false]];
  // "other": recorded outside the palette; "unrecorded": none recorded
  if (key === "other") return ["!", ["match", rel, unique([...knownKeys, "unknown", "", ...folded]), true, false]];
  if (key === "unrecorded") return ["match", rel, unique(["unknown", "", ...spellings("")]), true, false];
  const own = unique(spellings(key));
  return own.length ? ["match", rel, unique([key, ...own]), true, false] : ["==", rel, key];
}
// a zoom ramp of dot opacity ([zoom, opacity, …]); with a tradition shown
// alone, every other dot keeps 15 per cent of its opacity at each stop
function focusOpacityExpression(stops, focusKey, knownKeys, aliases, factor = null) {
  const out = ["interpolate", ["linear"], ["zoom"]];
  const cond = focusKey ? traditionCondition(focusKey, knownKeys, aliases) : null;
  for (let i = 0; i < stops.length; i += 2) {
    const value = stops[i + 1];
    const stop = cond ? ["case", cond, value, Math.round(value * 150) / 1000] : value;
    // "Recorded starts" scales each stop by the place's start against the decade
    out.push(stops[i], factor ? ["*", stop, factor] : stop);
  }
  return out;
}
function focusStrokeExpression(focusKey, knownKeys, aliases, factor = null) {
  const stroke = focusKey ? ["case", traditionCondition(focusKey, knownKeys, aliases), 1, 0.15] : 1;
  return factor ? ["*", stroke, factor] : stroke;
}

function syncPlaceDotEra() {
  const stale = placeSnapshotStale();
  const mode = effectiveDotMode();
  // period mode shows only the dated tier; all mode keeps the pre-modes
  // behaviour where the dated tier joins the faded snapshot on
  // historical years; off shows no dots at all
  const showAlive = censusState.enabled &&
    (mode === "period" || (mode === "all" && stale));
  const showFuture = censusState.enabled && mode === "period" && placesDotState.future;
  try { syncDatedPlaces(showAlive, showFuture); } catch (e) { /* dated layer is optional */ }
  try { syncPulotuCultures(); } catch (e) { /* cultures layer is optional */ }
  // the undated snapshot tiers hide entirely (not fade) in period and
  // off modes; hidden layers also drop out of click hit-testing
  // with the census off only the religion domain's own "off" hides them;
  // other domains keep their census-off behaviour
  const hideSnapshot = censusState.enabled ? mode !== "all" : activeDomainId === "religion" && mode === "off";
  if (map.getLayer(LAYERS.overview)) {
    map.setLayoutProperty(LAYERS.overview, "visibility", hideSnapshot ? "none" : "visible");
  }
  if (map.getLayer(LAYERS.places)) {
    map.setLayoutProperty(LAYERS.places, "visibility", hideSnapshot ? "none" : "visible");
  }
  if (map.getLayer(LAYERS.marks)) {
    map.setLayoutProperty(LAYERS.marks, "visibility", hideSnapshot ? "none" : "visible");
  }
  if (map.getLayer(LAYERS.shapes)) {
    map.setLayoutProperty(LAYERS.shapes, "visibility", hideSnapshot || !dotShapesOn ? "none" : "visible");
  }
  // the dots under the shapes are clear while the shapes show
  const shapeGap = (expr) => (dotShapesOn && !hideSnapshot && dotMarkZoom > SHAPE_MIN_ZOOM ? withShapeGap(expr, SHAPE_MIN_ZOOM, dotMarkZoom, shapedCondition()) : expr);
  // the stale fade is a step down, not a vanishing: the dots stay
  // readable on a historical year and the legend note carries the caveat
  const overviewBase = RC.overviewDotOpacity ?? 0.75;
  const ov = stale ? overviewBase * 0.5 : overviewBase;
  // a tradition shown alone keeps its opacity; the others drop to a trace
  if (map.getLayer(LAYERS.overview)) {
    map.setPaintProperty(LAYERS.overview, "circle-opacity",
      hollowUnrecorded(focusOpacityExpression([0, ov, 5, ov, 6, 0.0], traditionFocus, KNOWN_RELIGIONS, religionTags || undefined)));
    map.setPaintProperty(LAYERS.overview, "circle-color", censusDotColour(censusState.enabled && !stale));
    map.setPaintProperty(LAYERS.overview, "circle-stroke-opacity", focusStrokeExpression(traditionFocus, KNOWN_RELIGIONS, religionTags || undefined));
  }
  if (map.getLayer(LAYERS.places)) {
    const censusFirst = censusState.enabled && !stale;
    // from street zoom a dot is near opaque, so its mark reads on any basemap
    const factor = timeOpacityFactorNow();
    map.setPaintProperty(LAYERS.places, "circle-opacity", hollowUnrecorded(focusOpacityExpression(stale
      ? [6, 0.1, 9, 0.45, 12, 0.4, 18, 0.4]
      : censusFirst
        ? [6, 0.85, 9, 0.95, 18, 0.95]
        : [6, 0.2, 9, 0.95, 18, 0.95], traditionFocus, KNOWN_RELIGIONS, religionTags || undefined, factor)));
    map.setPaintProperty(LAYERS.places, "circle-color", shapeGap(censusDotColour(censusFirst)));
    // a place started after the decade keeps its ring, in its own colour
    const end = factor ? timeEndYear() : null;
    const ringFactor = factor ? timeOpacityFactor(end, TIME_LATER_RING) : null;
    map.setPaintProperty(LAYERS.places, "circle-stroke-opacity", focusStrokeExpression(traditionFocus, KNOWN_RELIGIONS, religionTags || undefined, ringFactor));
    // the ring under a shape is clear too, and put back when the shapes go
    if (!factor && (dotShapesOn || syncPlaceDotEra.shaped)) {
      map.setPaintProperty(LAYERS.places, "circle-stroke-color", shapeGap(dotRingColour()));
      syncPlaceDotEra.shaped = dotShapesOn;
    }
    // set while recorded starts are on, and put back once when they close
    if (factor || syncPlaceDotEra.hollow) {
      map.setPaintProperty(LAYERS.places, "circle-stroke-color", factor ? ["case", timeLaterCondition(end), dotColourExpression(), dotRingColour()] : dotRingColour());
      map.setPaintProperty(LAYERS.places, "circle-stroke-width", dotRingWidthExpression(1.1, 1.8, factor ? timeLaterCondition(end) : null));
      syncPlaceDotEra.hollow = Boolean(factor);
    }
  }
  if (map.getLayer(LAYERS.marks)) {
    const markOpacity = stale ? 0.45 : 1;
    const marks = traditionFocus
      ? ["case", traditionCondition(traditionFocus, KNOWN_RELIGIONS, religionTags || undefined), markOpacity, 0.12]
      : markOpacity;
    const factor = timeOpacityFactorNow();
    // a hollow dot carries no mark
    map.setPaintProperty(LAYERS.marks, "icon-opacity", ["case", unrecordedExpression(), 0, factor ? ["*", marks, factor] : marks]);
  }
  if (map.getLayer(LAYERS.shapes)) {
    const shapeOpacity = stale ? 0.45 : 0.95;
    map.setPaintProperty(LAYERS.shapes, "icon-opacity", traditionFocus
      ? ["case", traditionCondition(traditionFocus, KNOWN_RELIGIONS, religionTags || undefined), shapeOpacity, 0.14]
      : shapeOpacity);
  }
  // the possible or former rings go with the september snapshot dots
  syncPossiblePlaces(possibleRingsWanted(mode), stale);
  syncPointsControl(mode);
  syncKeyToDots(mode);
}

// the points mode the map draws now. dots are religion-domain furniture
// (design §4): under any other overlay domain the place layers hide and
// the points row drops; the user's chosen mode survives in placesDotState
// for religion's return. with the census off the period mode has no census
// year to bound it, so the dots show in full; "off" still applies, which
// keeps the pill's points select working while the layer is off (jb
// 2026-10-14)
function effectiveDotMode() {
  if (activeDomainId !== "religion") return "off";
  const chosen = effectivePointsMode();
  if (censusState.enabled) return chosen;
  return chosen === "off" ? "off" : "all";
}
// the possible or former rings draw only beside the september snapshot dots: the
// key's switch is on and the points mode is all. period shows places that
// dated evidence places in the census year, and a building osm maps today
// says nothing about that year; off shows no places at all
function possibleRingsWanted(mode = effectiveDotMode()) {
  return Boolean(placesDotState.possible) && mode === "all";
}

// the key describes the place dots; "Points: off" leaves it describing
// nothing, so phones drop the pill entirely (phone chrome earns its
// place) while desktop keeps the affordance visible but disabled with
// the reason — hidden affordances are not rediscovered (tribunal
// consensus, docs/development/datamaps-tribunal-2026-07-17.md). any
// mode with dots restores the key at once through the same paint path.
function syncKeyToDots(mode) {
  if (!keyWrap || !countsToggle) return;
  const dotsOff = mode === "off";
  if (dotsOff === keyDotsOff) return;
  keyDotsOff = dotsOff;
  if (dotsOff && countsUserEnabled) {
    countsUserEnabled = false;
    syncCountsToggleLabel();
  }
  keyWrap.hidden = IS_MOBILE && dotsOff;
  updateCounts();
}

// keep the points control in step with the effective mode: the select
// shows what the map is doing even before the user has chosen, and the
// later-foundations checkbox only makes sense inside period mode
function syncPointsControl(mode) {
  const select = document.getElementById("censusPoints");
  const futureRow = document.getElementById("census-points-future");
  if (!select) return;
  // the points control speaks only for religion's place dots; other
  // overlay domains drop the row entirely (design §4)
  select.hidden = activeDomainId !== "religion";
  // period needs the census year, so it is unavailable while the layer is off
  const period = select.querySelector('option[value="period"]');
  if (period) period.disabled = !censusState.enabled;
  // while the decade control is open the menu names it
  const shown = mode === "all" && timeState.on ? "starts" : mode;
  if (select.value !== shown) select.value = shown;
  if (futureRow) futureRow.hidden = mode !== "period" || !RC.datedPlaces;
}

function applyCensusPaint() {
  // a change measure never shows the first census, however it was reached
  // (a link, a resumed view, a level's default year)
  const store = censusActive();
  if (store && !pulotuState.active) {
    const year = changeYearFor(store.years, censusState.metric, censusState.year);
    if (year !== censusState.year) {
      censusState.year = year;
      if (censusYearSelect) censusYearSelect.value = String(year);
      syncCensusTimeSlider();
    }
  }
  if (map.getLayer(CENSUS.fill)) {
    map.setPaintProperty(CENSUS.fill, "fill-color", censusFillExpression());
  }
  if (map.getLayer(CENSUS.hatch)) {
    map.setPaintProperty(CENSUS.hatch, "fill-opacity", censusHatchOpacityExpression());
  }
  if (map.getLayer(CENSUS.firstHatch)) {
    map.setPaintProperty(CENSUS.firstHatch, "fill-opacity", censusFirstHatchOpacity());
  }
  syncPlaceDotEra();
  updateCensusLegend();
  // every metric or wave change funnels through here, so the url's
  // census view stays current for handoffs and shared links
  writeCensusHash();
}

// the partial-layer chrome: the tag rides the data pill (it travels with a
// dragged pill) and the panel note carries the declared reason. both bind to
// the ACTIVE level's declaration, so switching to a complete level clears them.
function updatePartialIndicator() {
  const tag = document.getElementById("census-partial-tag");
  const note = document.getElementById("census-partial-note");
  const store = censusActive();
  const reason = censusState.enabled && !pulotuState.active && store ? store.partialLayer : null;
  if (tag) tag.hidden = !reason;
  if (note) {
    note.hidden = !reason;
    note.textContent = reason || "";
  }
}

// ---- dataset passport ---------------------------------------------------
// (escText, safeHttpUrl and osmObjectUrl are defined with the popup helpers
// near portalReviseHref)

// distinct statistics providers behind the active product; boundary and
// place-snapshot datasets stay in the drawer, off the identity line. two
// providers fit on a line; more would push the frame line off a phone
function passportProviders(meta) {
  const all = (meta.sourceDatasets || []).filter(Boolean);
  const roleTagged = all.some((s) => s.role);
  let candidates = roleTagged
    ? all.filter((s) => s.role === "map_source")
    : all.filter((s) => !meta.snapshotId || s.source_dataset_id !== meta.snapshotId);
  if (!roleTagged && meta.boundaryId) {
    // a boundary that rides the statistics dataset itself (one id for both)
    // must not empty the line; exclude only when other sources remain
    const nonBoundary = candidates.filter((s) => s.source_dataset_id !== meta.boundaryId);
    if (nonBoundary.length) candidates = nonBoundary;
  }
  if (!candidates.length) candidates = all;
  const names = [...new Set(candidates.map((s) => s.provider).filter(Boolean))];
  if (!names.length) return null;
  return names.length <= 2 ? names.join(" · ") : `${names[0]} + ${names.length - 1} more`;
}

// the passport answers "what exactly am I looking at?" with zero
// interaction: source · construct on one line, geography · wave on the
// next. it renders only what the product metadata states — a page whose
// product carries no construct shows none rather than a guessed one.
// the folded panel's bar (ui suggestions item 1) names what the overlay
// shows: the metric without its unit, the year and, on wider screens, the
// geography ("Religious affiliation, 2023 · Territorial authority"). the
// full sentence is also its tooltip, since a short bar ellipsises the
// geography first and then the metric
// a census menu's chosen option as wrapping text over the menu itself, for
// screens too narrow for the menu to show its label whole (a phone at 200
// per cent): the menu stays the control, transparent above its caption
function syncSelectCaptions() {
  document.querySelectorAll("#census-options select").forEach((select) => {
    let wrap = select.parentElement && select.parentElement.classList.contains("select-wrap") ? select.parentElement : null;
    if (!wrap) {
      wrap = document.createElement("span");
      wrap.className = "select-wrap";
      select.before(wrap);
      wrap.appendChild(select);
      const shown = document.createElement("span");
      shown.className = "select-shown";
      shown.setAttribute("aria-hidden", "true");
      wrap.appendChild(shown);
      select.addEventListener("change", syncSelectCaptions);
    }
    const option = select.options[select.selectedIndex];
    const shown = wrap.querySelector(".select-shown");
    if (shown) shown.textContent = option ? option.textContent : "";
    wrap.hidden = select.hidden;
  });
}
// a label too long for its box keeps its first whole words, never a word
// cut short; the box's title keeps the whole label
function wholeWordsPrefixes(text) {
  const words = String(text || "").trim().split(/\s+/).filter(Boolean);
  return words.map((_, i) => words.slice(0, words.length - i).join(" "));
}
function fitWholeWords(el, text) {
  if (!el) return;
  el.dataset.full = text;
  el.textContent = text;
  if (!el.clientWidth || el.scrollWidth <= el.clientWidth + 1) return;
  for (const words of wholeWordsPrefixes(text).slice(1)) {
    el.textContent = words;
    if (el.scrollWidth <= el.clientWidth + 1) return;
  }
}
// the folded bar's measure refits when the bar is shown or resized
if (typeof window !== "undefined" && typeof ResizeObserver === "function") {
  const foldBox = document.getElementById("census-fold-row");
  if (foldBox) {
    let lastWidth = -1;
    framedResizeObserver(() => {
      const width = foldBox.clientWidth;
      if (width === lastWidth) return;
      lastWidth = width;
      const metricEl = foldBox.querySelector(".census-fold-metric");
      if (metricEl && metricEl.dataset.full) fitWholeWords(metricEl, metricEl.dataset.full);
    }).observe(foldBox);
  }
}
function renderCensusFold() {
  syncSelectCaptions();
  if (!censusFold) return;
  const metricEl = censusFold.querySelector(".census-fold-metric");
  const frameEl = censusFold.querySelector(".census-fold-frame");
  const levelEl = censusFold.querySelector(".census-fold-level");
  if (!metricEl || !frameEl || !levelEl) return;
  let metric = RC.dataNoun || "Census";
  let year = "";
  let level = "";
  if (pulotuState.active) {
    metric = "Pulotu cultures";
  } else {
    const def = CENSUS_METRICS[censusState.metric];
    if (def && def.label) metric = String(def.label).replace(/\s*\(?%\)?\s*$/, "");
    // a change measure names its pair of years, as the legend does
    const store = censusActive();
    const pair = isChangeMetric(censusState.metric) && store ? changeYearWords(store.years, censusState.year) : null;
    year = censusState.year ? `, ${pair || censusState.year}` : "";
    const levelDef = censusLevelDef();
    level = levelDef && levelDef.label ? levelDef.label : "";
  }
  metricEl.textContent = metric;
  frameEl.textContent = year;
  fitWholeWords(metricEl, metric);
  // the geography is the first part to give way when the bar is short
  levelEl.textContent = level ? `\u00a0· ${level}` : "";
  censusFold.title = `${metric}${year}${level ? ` · ${level}` : ""}. Change the data shown`;
  // an open comparison follows the measure and year; a new level ends it.
  // while the second area is still to choose, the chooser stays as it is
  if (compareState.a && (compareState.b || compareState.level !== censusState.level)) renderCompare();
}

function updateDataPassport() {
  renderCensusFold();
  const passport = document.getElementById("census-passport");
  const evidence = document.getElementById("census-evidence");
  const hideAll = () => {
    if (passport) passport.hidden = true;
    if (evidence) evidence.hidden = true;
  };
  if (!passport) return;
  if (!censusState.enabled) { hideAll(); return; }
  if (pulotuState.active) {
    passport.hidden = false;
    passport.innerHTML =
      `<div class="passport-line passport-source">Pulotu database of Pacific cultures</div>` +
      `<div class="passport-line passport-frame">curated culture records · Traditional / Post-contact / Current</div>`;
    if (evidence) evidence.hidden = true;
    return;
  }
  const store = censusActive();
  const meta = store && store.meta;
  if (!store || !store.geojson || !meta) { hideAll(); return; }
  const providers = passportProviders(meta) || RC.dataNoun || "Census";
  const level = censusLevelDef();
  const years = store.years || [];
  const waveText = years.length > 1
    ? `${years[0]}–${years[years.length - 1]} · showing ${censusState.year}`
    : `${censusState.year}`;
  passport.hidden = false;
  passport.innerHTML =
    `<div class="passport-line passport-source">${escText(providers)}${meta.construct ? ` · ${escText(meta.construct)}` : ""}</div>` +
    `<div class="passport-line passport-frame">${escText(level.label)} · ${escText(waveText)}</div>`;
  renderEvidenceDrawer(meta);
}

// the collapsed evidence drawer: sources with licences, the boundary
// lineage, provider-mandated reuse text, and the page's full dossier
function renderEvidenceDrawer(meta) {
  const evidence = document.getElementById("census-evidence");
  const body = document.getElementById("census-evidence-body");
  if (!evidence || !body) return;
  const rows = [];
  for (const s of (meta.sourceDatasets || []).slice(0, 6)) {
    if (!s) continue;
    const name = s.name || s.provider || s.source_dataset_id;
    if (!name) continue;
    const sourceUrl = safeHttpUrl(s.url);
    const link = sourceUrl
      ? `<a href="${escText(sourceUrl)}" target="_blank" rel="noopener">${escText(name)}</a>`
      : escText(name);
    const licence = s.licence && (s.licence.name || (typeof s.licence === "string" ? s.licence : null));
    const licenceUrl = safeHttpUrl(s.licence && s.licence.url);
    const licenceHtml = licence
      ? (licenceUrl
        ? ` — <a href="${escText(licenceUrl)}" target="_blank" rel="noopener">${escText(licence)}</a>`
        : ` — ${escText(licence)}`)
      : "";
    rows.push(`<li>${link}${licenceHtml}</li>`);
    if (s.reuse_note) rows.push(`<li class="evidence-reuse">${escText(s.reuse_note)}</li>`);
  }
  const b = meta.boundarySet;
  const boundaryNote = b && (b.source_dataset_id || b.boundary_set_id)
    ? `<p class="evidence-note">Boundaries: ${escText(b.source_dataset_id || b.boundary_set_id)}${b.vintage ? ` (${escText(b.vintage)} vintage)` : ""}</p>`
    : "";
  const flagNote = RC.censusFlagNote ? `<p class="evidence-note">${escText(RC.censusFlagNote)}</p>` : "";
  // attribution is author-controlled html, same trust as the map credit line
  const attribution = RC.censusSourceAttribution
    ? `<p class="evidence-note">${RC.censusSourceAttribution}</p>`
    : "";
  evidence.hidden = false;
  body.innerHTML =
    (rows.length ? `<ul class="evidence-sources">${rows.join("")}</ul>` : "") +
    boundaryNote + flagNote + attribution +
    `<p class="evidence-note"><a href="overview.html">Full data record →</a></p>`;
}

// the year a change measure moved on from, kept for the legend's line while
// that year shows: { year, from }, or null
let censusYearMoved = null;
function censusYearMovedWords(moved) {
  return `Showing ${moved.year}: ${moved.from} is the first census here, with none before it to compare.`;
}
function updateCensusLegend() {
  updatePartialIndicator();
  updateDataPassport();
  if (!censusLegend) return;
  // the pulotu source carries its own categorical legend; the census
  // legend machinery below never speaks for it
  if (pulotuState.active) {
    if (!censusState.enabled) {
      censusLegend.hidden = true;
      return;
    }
    renderPulotuLegend();
    return;
  }
  const scale = document.getElementById("census-legend-scale");
  const store = censusActive();
  const domain = store && store.domains[censusState.metric];
  if (!censusState.enabled || !store || !store.geojson) {
    censusLegend.hidden = true;
    return;
  }
  // boundaries-only state: areas are mapped but no metric has values yet.
  // show the areas and say so, rather than hiding the panel.
  const hasAnyData = Object.keys(store.domains || {}).length > 0;
  // (the years themselves render as inert ticks in the time strip below)
  if (!domain && !hasAnyData) {
    censusLegend.hidden = false;
    scale.innerHTML =
      `<div class="census-legend-title">${censusLevelDef().label} boundaries</div>` +
      `<div class="census-legend-note">${RC.dataNoun || "Census"} religious-affiliation data are pending. ` +
      `The areas are ready to receive it.</div>`;
    return;
  }
  // this metric has no values, but others do (religion metrics can be
  // pending while place density is live): say so for this metric
  if (!domain) {
    const def = CENSUS_METRICS[censusState.metric];
    censusLegend.hidden = false;
    scale.innerHTML =
      `<div class="census-legend-title">${censusLevelDef().label}: ${def.label}</div>` +
      `<div class="census-legend-note">No data for this metric yet — religious-affiliation counts are pending.</div>`;
    return;
  }
  const def = CENSUS_METRICS[censusState.metric];
  const stops = def.kind === "div" ? DIV_STOPS : SEQ_STOPS;
  // a change measure names the two censuses it compares; at the first census
  // there is none to compare, the areas are hatched, and the legend says so
  if (isChangeMetric(censusState.metric)) {
    const pair = changeYearWords(store.years, censusState.year);
    if (!pair) {
      censusLegend.hidden = false;
      scale.innerHTML =
        `<div class="census-legend-title">${censusLevelDef().label}: ${def.label} (${censusState.year})</div>` +
        `<div class="census-legend-none"><span class="census-hatch" aria-hidden="true"></span><span>No earlier census to compare</span></div>` +
        `<div class="census-legend-note">${censusState.year} is the first census here. Choose a later year to see the change since the census before it.</div>`;
      markActiveTick();
      return;
    }
  }
  // the wash legend states why areas are pale from the flags that
  // actually wash (year-universal wash flags do not wash — they get the
  // year-caveat line below instead); naming the wrong reason misleads
  const washTokenClause = (tokens) => {
    const clauses = [];
    if (tokens.some((t) => t.includes("suppressed_denominator") || t.includes("rr3_small_denominator") || t.includes("small_denominator"))) {
      clauses.push("small or suppressed denominators");
    }
    if (tokens.some((t) => t.includes("boundary_change_crosswalked"))) {
      clauses.push("values converted across boundary vintages");
    }
    if (tokens.some((t) => t.includes("voluntary_survey"))) {
      clauses.push("voluntary-survey estimates, not census counts");
    }
    return clauses;
  };
  const washingTokens = [];
  for (const row of store.rows) {
    const uni = store.universalFlagsByYear?.get(row.year);
    for (const t of rowWashTokens(row)) if (!(uni && uni.has(t))) washingTokens.push(t);
  }
  const washReasons = washTokenClause(washingTokens);
  const washNote = washReasons.length && metricUsesDenominator(censusState.metric)
    ? `<div class="census-legend-note">pale areas: ${washReasons.join("; ")}</div>`
    : "";
  // a wash flag on every row of the selected year is a property of the
  // whole wave: say so once, without erasing the wave's colours
  const activeUniversal = [...(store.universalFlagsByYear?.get(censusState.year) || [])]
    .filter((t) => WASH_FLAG_SUBSTRINGS.some((s) => t.includes(s)));
  const yearCaveats = washTokenClause(activeUniversal);
  const yearCaveatNote = yearCaveats.length
    ? `<div class="census-legend-note">${censusState.year}: ${yearCaveats.join("; ")} — details in area popups</div>`
    : "";
  // the dot note tracks the points mode: period explains the dated-only
  // view, all keeps the interim honesty note on historical years, off
  // needs no note because the control itself says so
  const pointsMode = effectivePointsMode();
  const futureCount = placesDotState.future && Array.isArray(datedStartYears)
    ? datedStartYears.filter((y) => y > censusState.year).length
    : null;
  const datedSourceWords = datedHasReviewed
    ? "OpenStreetMap date tags or reviewed evidence"
    : "OpenStreetMap date tags";
  const windowWords = datedHasReviewed
    ? `; a dashed amber ring marks a reviewed place whose start or end is only bounded around ${censusState.year}, a dashed line a relocation in progress, a pale disc an approximate location`
    : "";
  const dotEraNote = pointsMode === "period"
    ? `<div class="census-legend-note">showing places with a recorded start by ${censusState.year} (${datedSourceWords}); a recorded start does not show that a place was still in use in ${censusState.year}, which stays unknown unless its record gives an end or a later year of use — the OpenStreetMap snapshot as at 1 September 2026 is hidden${windowWords}${placesDotState.future ? `; hollow slate rings mark places founded after ${censusState.year}${futureCount !== null ? ` (${futureCount} in this dataset)` : ""}` : ""}</div>`
    : pointsMode === "all" && placeSnapshotStale()
      ? `<div class="census-legend-note">place dots show OpenStreetMap places as at 1 September 2026, not ${censusState.year} places${RC.datedPlaces ? ` — amber-ringed dots carry ${datedSourceWords} saying they existed in ${censusState.year}${windowWords}` : " — historical place layers are being assembled from evidence"}</div>`
      : "";
  // the ramp clamps at the 2nd-98th percentile; mark the ends when
  // values continue beyond them
  const isClamped = store.clamped && store.clamped[censusState.metric];
  const loLabel = (isClamped ? "≤ " : "") + def.format(domain[0]);
  const hiLabel = (isClamped ? "≥ " : "") + def.format(domain[1]);
  censusLegend.hidden = false;
  // only the scale child is rewritten; the time slider below it persists
  // the colour sentence states direction and scale behaviour plainly; the
  // ramp alone tells a first-time reader neither
  const colourNote = def.kind === "div"
    ? `<div class="census-legend-note census-colour-note">orange marks decline, blue marks growth${isClamped ? "; ≤ and ≥ mark the clamped 2nd–98th percentile ends" : ""}</div>`
    : `<div class="census-legend-note census-colour-note">darker blue means a higher value; one colour scale spans every wave${isClamped ? ", clamped at the 2nd–98th percentiles" : ""}</div>`;
  scale.innerHTML =
    `<div class="census-legend-title">${censusLevelDef().label}: ${def.label} (${isChangeMetric(censusState.metric) ? changeYearWords(store.years, censusState.year) : censusState.year})</div>` +
    `<div class="census-legend-bar" style="background:${rampGradient(stops)}"></div>` +
    `<div class="census-legend-range"><span>${loLabel}</span><span>${hiLabel}</span></div>` +
    colourNote +
    // a change measure chosen at the first census moved the year on: the
    // legend says why, in a line of its own
    (censusYearMoved && censusYearMoved.year === censusState.year && isChangeMetric(censusState.metric)
      ? `<div class="census-legend-note census-moved-note">${escText(censusYearMovedWords(censusYearMoved))}</div>`
      : "") +
    `<div class="census-legend-note census-construct-note">${def.note}</div>` +
    washNote +
    yearCaveatNote +
    dotEraNote;
  markActiveTick();
}

// ── census time slider ─────────────────────────────────────────────
// the slider drives censusState.year through setCensusYear, the single
// entry point that keeps the slider thumb and the paint in step
function setCensusYear(year) {
  if (!Number.isFinite(year)) return;
  const store = censusActive();
  if (store && !pulotuState.active) year = changeYearFor(store.years, censusState.metric, year);
  const changed = year !== censusState.year;
  censusState.year = year;
  if (censusYearSelect) censusYearSelect.value = String(year);
  syncCensusTimeValue();
  if (changed) applyCensusPaint();
}

// tick labels for the year strip: every year keeps its span so the flex
// row spreads ticks across the slider's stops, but only a strip-width
// budget of them carries text. an empty span shrinks to nothing while a
// visibility-hidden one keeps its min-content width — which is what let
// sweden's 54 register years push the tick row ~790px past the panel
// edge. first and last years always label; the legend title carries the
// active year, so a skipped label loses nothing.
function censusTicksMarkup(tickYears, timeEl) {
  // panel is open by default so the strip is usually measurable; the
  // fallback approximates the census-long desktop strip
  const stripWidth = (timeEl && timeEl.clientWidth) || 520;
  // ~44px per label fits four digits with breathing room at 11px
  const maxLabels = Math.max(4, Math.floor(stripWidth / 44));
  const stride = Math.ceil(tickYears.length / maxLabels);
  const last = tickYears.length - 1;
  const spans = tickYears.map((y, i) => {
    // the half-stride guard keeps a strided label from crowding the
    // always-labelled final year
    const labelled = stride === 1 || i === last ||
      (i % stride === 0 && last - i >= stride / 2);
    return `<span data-year="${escText(y)}">${labelled ? escText(y) : ""}</span>`;
  });
  return `<div class="census-ticks">${spans.join("")}</div>`;
}

// rebuild the slider structure for the timeline (or the active level's
// year set when no timeline is configured)
function syncCensusTimeSlider() {
  // under the pulotu source the time strip is pulotu's three points
  if (pulotuState.active) {
    syncPulotuTimeStrip();
    return;
  }
  const timeEl = document.getElementById("census-time");
  const store = censusActive();
  if (!timeEl || !store) return;
  const years = censusSliderYears();
  // a slider needs at least two stops, and at least one metric with data
  // to animate — but vanishing without a word made a pending level look
  // broken (the scotland scaffold); the suppressed states now say why:
  // a pending level keeps its year ticks inert under a data-pending note,
  // and a single-wave level shows its one year
  const hasAnyData = Object.keys(store.domains || {}).length > 0;
  if (years.length < 2 || !hasAnyData) {
    const tickYears = hasAnyData ? years : (store.years || []);
    const note = hasAnyData
      ? `single ${(RC.dataNoun || "census").toLowerCase()} year mapped so far`
      : `${RC.dataNoun || "Census"} data for this level is pending — the year control activates when it arrives`;
    timeEl.hidden = false;
    timeEl.innerHTML =
      (tickYears.length ? censusTicksMarkup(tickYears, timeEl) : "") +
      `<div class="census-legend-note">${note}</div>`;
    markActiveTick();
    return;
  }
  censusSliderBuiltYears = years;
  const idx = Math.max(0, years.indexOf(censusState.year));
  const panel = document.getElementById("census-panel");
  if (panel) panel.classList.toggle("census-long", years.length >= 6);
  timeEl.hidden = false;
  timeEl.innerHTML =
    `<div class="census-time-row">` +
      `<input id="census-slider" class="census-slider" type="range" min="0" max="${years.length - 1}" step="1" value="${idx}" aria-label="${RC.dataNoun || "Census"} year" aria-valuetext="${escText(String(years[idx]))}">` +
    `</div>` +
    censusTicksMarkup(years, timeEl);
  attachCensusTimeListeners();
  markActiveTick();
}

// keep the slider thumb on the active year without rebuilding the markup
function syncCensusTimeValue() {
  const store = censusActive();
  const slider = document.getElementById("census-slider");
  if (!store || !slider) return;
  const idx = (censusSliderBuiltYears || censusSliderYears()).indexOf(censusState.year);
  if (idx >= 0 && String(idx) !== slider.value) slider.value = String(idx);
  markActiveTick();
}

function markActiveTick() {
  const ticks = document.querySelectorAll("#census-time .census-ticks span");
  ticks.forEach((span) => {
    span.classList.toggle("census-tick-active", Number(span.dataset.year) === censusState.year);
  });
  // the slider speaks its year, not its position
  const slider = document.getElementById("census-slider");
  // a change measure speaks the two years it compares
  if (slider && !pulotuState.active) {
    const store = censusActive();
    const pair = isChangeMetric(censusState.metric) && store ? changeYearWords(store.years, censusState.year) : null;
    slider.setAttribute("aria-valuetext", pair || (isChangeMetric(censusState.metric) ? `${censusState.year}, no earlier census` : `${censusState.year}`));
  }
}

function attachCensusTimeListeners() {
  const slider = document.getElementById("census-slider");
  if (slider) {
    slider.addEventListener("input", () => {
      requestCensusYear((censusSliderBuiltYears || censusSliderYears())[Number(slider.value)]);
    });
  }
}

// both census controls derive from censusState.enabled: the top pill's
// census button and panel, and the data maps pill's dot when that pill is
// the home toggle. every write of the flag is followed by this call
function syncCensusChrome() {
  syncCensusPanel();
  if (offerMode === "toggle") renderOfferToggle();
}

async function setCensusEnabled(on) {
  // a censusless page has nothing to enable; returning before the state
  // write means the flag can never be left true with no store
  if (!HAS_CENSUS) return;
  censusState.enabled = on;
  censusLayerSettled = true;
  syncCensusChrome();
  if (on) {
    const data = await loadCensusData(censusState.level);
    // a second toggle can land while the load is in flight; the later
    // intent wins, so a stale load must not add layers over it
    if (censusState.enabled !== on) return;
    if (!data) {
      censusState.enabled = false;
      updateCensusLegend();
      syncCensusChrome();
      return;
    }
    // a carried census view (#d=metric:year) can name a wave this
    // country never surveyed; the same nearest-year clamp that guards a
    // level switch guards the first load (earlier wins a tie)
    const store = censusActive();
    if (store && store.years.length && !store.years.includes(censusState.year)) {
      const current = censusState.year;
      censusState.year = store.years.reduce((best, y) => {
        const dy = Math.abs(y - current);
        const db = Math.abs(best - current);
        return dy < db || (dy === db && y < best) ? y : best;
      });
    }
    syncCensusYearSelect();
    syncCensusTimeSlider();
    addCensusLayers();
    applyCensusPaint();
  } else {
    removeCensusLayers();
    syncPlaceDotEra();
    updateCensusLegend();
    writeCensusHash();
  }
  // the data maps pill's home state is the census toggle; its dot
  // follows the layer wherever the enable/disable came from
  syncCensusChrome();
}

// switching geography swaps the source and rejoins; each level's data
// loads once and is cached for the session
async function setCensusLevel(level) {
  if (!CENSUS_LEVELS[level] || level === censusState.level) return;
  censusState.level = level;
  if (censusLevelSelect) censusLevelSelect.value = level;
  if (!censusState.enabled) return;
  removeCensusLayers();
  const data = await loadCensusData(level);
  if (!data) {
    updateCensusLegend();
    return;
  }
  // the year slider keeps its index across a level switch, but the new
  // level's store.years rarely matches the old one's; clamp to the nearest
  // available year in either direction (earlier wins a tie) rather than
  // leaving censusState.year pointing at a year this level has no data for
  // (which paints the choropleth grey). the old not-after rule skipped
  // nearer forward years: 2021 against [2001, 2011, 2022] landed on 2011
  const newStore = censusActive();
  if (newStore && newStore.years.length && !newStore.years.includes(censusState.year)) {
    const current = censusState.year;
    censusState.year = newStore.years.reduce((best, y) => {
      const dy = Math.abs(y - current);
      const db = Math.abs(best - current);
      return dy < db || (dy === db && y < best) ? y : best;
    });
  }
  syncCensusYearSelect();
  syncCensusTimeSlider();
  addCensusLayers();
  applyCensusPaint();
}

// ---- overlay domain switching (design §3, §5) -------------------------
// single-domain pages — every page under the legacy shim — never call
// this; the select that drives it renders only when RC.overlays declares
// two or more domains. switching rebinds the domain-scoped constants,
// clears the level cache (level ids may repeat across domains), snaps to
// the target domain's defaults with the year carrying over when the
// target has it, and repaints.
async function setOverlayDomain(domainId) {
  if (!OVERLAY_DOMAINS[domainId] || domainId === activeDomainId) return;
  activeDomainId = domainId;
  censusState.domain = domainId;
  const domain = activeDomain();
  CENSUS_LEVELS = domain.levels;
  CENSUS_METRICS = buildCensusMetrics();
  CENSUS_TIMELINE = Array.isArray(domain.timeline)
    ? domain.timeline.slice().sort((a, b) => a.year - b.year)
    : null;
  removeCensusLayers();
  censusState.levels = {};
  censusState.level = domain.defaultLevel;
  censusState.metric = domain.defaultMetric;
  const carriedYear = censusState.year;
  censusState.year = domain.defaultYear;
  if (censusLevelSelect) {
    censusLevelSelect.innerHTML = "";
    for (const [id, def] of Object.entries(CENSUS_LEVELS)) {
      const option = document.createElement("option");
      option.value = id;
      option.textContent = def.label;
      censusLevelSelect.appendChild(option);
    }
    censusLevelSelect.value = censusState.level;
  }
  populateMetricOptions();
  // dots are religion furniture: leaving religion hides them, returning
  // restores the remembered points mode through the same paint path
  syncPlaceDotEra();
  if (!censusState.enabled) return;
  const data = await loadCensusData(censusState.level);
  if (!data) {
    updateCensusLegend();
    return;
  }
  // the year carries over when the loaded store has it (design §5);
  // otherwise the nearest available year wins, earlier on a tie
  const store = censusActive();
  if (store && store.years.length) {
    const wanted = store.years.includes(carriedYear) ? carriedYear : censusState.year;
    censusState.year = store.years.includes(wanted) ? wanted : store.years.reduce((best, y) => {
      const dy = Math.abs(y - wanted);
      const db = Math.abs(best - wanted);
      return dy < db || (dy === db && y < best) ? y : best;
    });
  }
  syncCensusYearSelect();
  syncCensusTimeSlider();
  addCensusLayers();
  applyCensusPaint();
}

renderCensusFold();
if (censusToggle) {
  syncCensusPanel();
  censusToggle.addEventListener("click", () => {
    // with the layer off the button is the way back on; the panel returns
    // in whatever open or folded state it was left
    if (censusLayerOff()) {
      Promise.resolve(setCensusEnabled(true))
        .catch(() => {})
        .finally(syncCensusChrome);
      return;
    }
    // the visitor's gesture outranks the onboarding card's fold
    censusFoldedForOnboard = false;
    censusPanelOpen = !censusPanelOpen;
    if (censusPanelOpen && IS_MOBILE) closeSummary();
    if (censusPanelOpen) censusChangedWhileOpen = false;
    syncCensusPanel();
    if (!censusPanelOpen) pickAreaAfterFold();
  });
}
// the folded bar opens the panel through the same state; focus moves to
// the census button, which now reads as expanded, since the bar hides
if (censusFold) {
  censusFold.addEventListener("click", () => {
    censusFoldedForOnboard = false;
    if (IS_MOBILE) closeSummary();
    censusPanelOpen = true;
    syncCensusPanel();
    focusCensusPanel();
  });
}
// focus moves to the census button where it shows, else into the panel
function focusCensusPanel(target) {
  const into = target ? document.getElementById(target) : null;
  if (into) {
    into.focus();
    return;
  }
  if (censusToggle && (typeof censusToggle.getClientRects !== "function" || censusToggle.getClientRects().length)) {
    censusToggle.focus();
    return;
  }
  const first = censusPanel && censusPanel.querySelector("select:not([hidden]), input, button");
  if (first) first.focus();
}
// "Select an area" beside the folded bar opens the panel at its area finder
{
  const selectArea = document.getElementById("census-select-area");
  if (selectArea) selectArea.addEventListener("click", () => {
    censusFoldedForOnboard = false;
    if (IS_MOBILE) closeSummary();
    censusPanelOpen = true;
    syncCensusPanel();
    focusCensusPanel("census-area-input");
  });
}
// the phone X closes through the same state, so the census button's
// aria-expanded and caret stay truthful and remain the reopen path
const censusClose = document.getElementById("census-close");
if (censusClose) {
  censusClose.addEventListener("click", () => {
    censusFoldedForOnboard = false;
    censusPanelOpen = false;
    syncCensusPanel();
    pickAreaAfterFold();
  });
}
// on a phone, a measure or year changed in the panel and then folded away
// means the visitor wants to read an area: the next tap opens the area under
// it, and a line says so
let censusChangedWhileOpen = false;
if (censusPanel) {
  ["change", "input"].forEach((type) => censusPanel.addEventListener(type, (event) => {
    // the places menu changes the dots, not what an area's card says
    if (event.target && event.target.matches && event.target.matches("select:not(#censusPoints), input[type=range]")) censusChangedWhileOpen = true;
  }));
}
function pickAreaAfterFold() {
  const changed = censusChangedWhileOpen;
  censusChangedWhileOpen = false;
  if (!IS_MOBILE || !changed || censusLayerOff() || areaPick) return;
  startAreaPick("open", "Tap an area to open its card");
}
if (censusLevelSelect && HAS_CENSUS) {
  for (const [id, def] of Object.entries(CENSUS_LEVELS)) {
    const option = document.createElement("option");
    option.value = id;
    option.textContent = def.label;
    censusLevelSelect.appendChild(option);
  }
  censusLevelSelect.value = censusState.level;
  censusLevelSelect.addEventListener("change", () => {
    void setCensusLevel(censusLevelSelect.value);
  });
}
if (censusMetricSelect) {
  populateMetricOptions();
  censusMetricSelect.addEventListener("change", () => {
    if (pulotuState.active) {
      pulotuState.metric = censusMetricSelect.value;
      applyPulotuPaint();
      updateCensusLegend();
      return;
    }
    const before = censusState.year;
    censusState.metric = censusMetricSelect.value;
    const store = censusActive();
    if (store) censusState.year = changeYearFor(store.years, censusState.metric, censusState.year);
    syncCensusYearSelect();
    syncCensusTimeSlider();
    applyCensusPaint();
    // a change measure chosen at the first census shows the next one, and
    // says why the year moved
    censusYearMoved = censusState.year !== before && isChangeMetric(censusState.metric) ? { year: censusState.year, from: before } : null;
    updateCensusLegend();
  });
}
// the domain select renders only when the page declares two or more
// overlay domains (design §3); every single-domain page — all pages
// under the legacy shim — keeps no control and no change
const censusDomainSelect = document.getElementById("censusDomain");
if (censusDomainSelect && Object.keys(OVERLAY_DOMAINS).length > 1) {
  for (const [id, block] of Object.entries(OVERLAY_DOMAINS)) {
    const option = document.createElement("option");
    option.value = id;
    option.textContent = block.label || id;
    censusDomainSelect.appendChild(option);
  }
  censusDomainSelect.value = activeDomainId;
  censusDomainSelect.hidden = false;
  censusDomainSelect.addEventListener("change", () => {
    void setOverlayDomain(censusDomainSelect.value);
  });
}
// the data-source select exists only where a page opts into the pulotu
// layer; everywhere else the census is the sole source and the select
// stays hidden
if (censusSourceSelect && RC.pulotuCultures) {
  for (const [value, label] of [["census", RC.dataNoun || "Census"], ["pulotu", "Pulotu cultures"]]) {
    const option = document.createElement("option");
    option.value = value;
    option.textContent = label;
    censusSourceSelect.appendChild(option);
  }
  censusSourceSelect.value = "census";
  censusSourceSelect.hidden = false;
  censusSourceSelect.addEventListener("change", () => {
    void setDataSource(censusSourceSelect.value);
  });
}
{
  // points control: period only exists where the country ships a dated
  // layer; choosing any mode pins it until the user chooses again
  const censusPointsSelect = document.getElementById("censusPoints");
  if (censusPointsSelect) {
    // each choice says what the map then shows
    // "by recorded start" opens the decade control (from city zoom); it and
    // the census's "recorded starts by this year" are never on together
    const modes = RC.datedPlaces
      ? [["all", "Places: all mapped"], ["period", "Places: recorded starts by this year"], ["starts", "Places: recorded starts by decade"], ["off", "Places: hidden"]]
      : [["all", "Places: all mapped"], ["starts", "Places: recorded starts by decade"], ["off", "Places: hidden"]];
    // pulotu is a data source, not a points mode (pi directive
    // 2026-07-12): the points control speaks only for the pow dots,
    // which stay optionally on the map under either source
    for (const [value, label] of modes) {
      const option = document.createElement("option");
      option.value = value;
      option.textContent = label;
      censusPointsSelect.appendChild(option);
    }
    censusPointsSelect.value = "all";
    // a phone keeps two rows of controls at the top: the places menu moves
    // into the census panel, under its own label
    if (IS_MOBILE) {
      const options = document.getElementById("census-options");
      if (options) {
        const row = document.createElement("div");
        row.id = "census-points-moved";
        const label = document.createElement("label");
        label.className = "census-area-label";
        label.setAttribute("for", "censusPoints");
        label.textContent = "Places on the map";
        censusPointsSelect.classList.remove("shell-pill-select");
        row.append(label, censusPointsSelect);
        options.after(row);
      }
    }
    censusPointsSelect.addEventListener("change", () => {
      if (censusPointsSelect.value === "starts") {
        if (placesDotState.mode !== "all") {
          placesDotState.mode = "all";
          applyCensusPaint();
        }
        if (timeAvailable()) setTimeOn(true, censusPointsSelect);
        else {
          map.once("moveend", () => setTimeOn(true, censusPointsSelect));
          map.easeTo({ zoom: TIME_MIN_ZOOM });
        }
        censusPointsSelect.value = "starts";
        return;
      }
      if (timeState.on) setTimeOn(false, null);
      placesDotState.mode = censusPointsSelect.value;
      applyCensusPaint();
    });
    const futureBox = document.getElementById("censusPointsFuture");
    if (futureBox) {
      futureBox.addEventListener("change", () => {
        placesDotState.future = futureBox.checked;
        applyCensusPaint();
      });
    }
  }
}

// the key's possible-or-former switch (every page, the global map too): the
// rings follow it beside the snapshot dots, and its qualifier says where
// they appear or that they are not counted
{
  const possibleToggle = document.getElementById("countsPossibleToggle");
  if (possibleToggle) {
    possibleToggle.checked = false;
    possibleToggle.addEventListener("change", () => {
      placesDotState.possible = possibleToggle.checked;
      syncPossiblePlaces(possibleRingsWanted(), placeSnapshotStale());
      syncPossibleQualifier();
      announce(possibleToggle.checked ? `Possible or former places shown as rings, ${possibleQualifier(true, map.getZoom())}.` : "Possible or former places hidden.");
      // the switch keeps focus whatever the map redraws
      if (document.activeElement !== possibleToggle && typeof possibleToggle.focus === "function") possibleToggle.focus({ preventScroll: true });
    });
  }
}

// a places tile arriving after the last move can turn the counts from a
// sample into a total, or follow a first render, and idle may not fire while
// another source is still loading. so the counts refresh shortly after a
// places tile lands and when the map settles; the debounce lets the render
// that draws the tile come first
let countsSettleTimer = null;
// (at most one refresh is waiting, so a steady stream of tiles on a slow
// connection still turns "Loading…" into a count soon after the first dots)
function scheduleCountsRefresh() {
  if (countsSettleTimer) return;
  countsSettleTimer = setTimeout(() => {
    countsSettleTimer = null;
    updateCounts();
  }, 300);
}
map.on("sourcedata", (event) => {
  if (!event || !event.tile) return;
  if (event.sourceId === SOURCES.places || event.sourceId === SOURCES.overview || event.sourceId === DATED.source) scheduleCountsRefresh();
});
map.on("idle", scheduleCountsRefresh);
map.on("movestart", showTileStatus);
map.on("idle", hideTileStatus);
map.on("moveend", () => {
  updateCounts();
  ensureCustomLayers();
});
map.on("zoomstart", showTileStatus);
map.on("zoomend", () => {
  updateCounts();
  ensureCustomLayers();
});

// ---- border handoff ------------------------------------------------------
// moving from one country's data map to a neighbour's should not need the
// hub (JW request, 2026-07-14). when the map centre leaves this country's
// data extent, a pill offers the country now under the centre — or the way
// home when the centre is over open water — and a handoff carries the
// camera hash so the next page opens on the same view. country extents
// come from a committed manifest generated off the shipped boundary files
// (scripts/build_region_bboxes.py; rerun it when a country launches);
// boxes are [west, south, east, north], west > east wrapping the
// antimeridian. no manifest, no feature: the page behaves as before.
const offerGo = document.getElementById("datamaps-go");
const offerShell = document.getElementById("datamaps-pill");
let offerMode = "resting"; // resting | toggle | hint | offer
let offerRegion = null;    // the manifest entry the mode points at
let offerSavedLabel = null;
// the handoff home key: a country page's own code, or null on the global
// map, which has no home — null switches the engine to global semantics
// (hint state, zoom-driven refresh, deferred manifest fetch)
const HANDOFF_HOME = RC.countryCode ? RC.countryCode.toLowerCase() : null;
// legacy arrival marker from older handoff links; consumed and ignored
const HANDOFF_ORIGIN_PARAM = "handoff-from";
// offers need a country-scale view; below this zoom the centre names
// nothing in particular
const HANDOFF_MIN_ZOOM = 3;
let handoffRegions = null;
// countries without a page, from natural earth 1:110m (world-outlines.json,
// pr-h2), read by the global map after the page manifest: the contribute
// entry names them, the data pill never offers them (they have no page)
let worldRegions = null;
let handoffTapTarget = null; // a tap-made offer outlives programmatic moveends
const handoffPrefetched = new Set();

// geometry lives in the shared resolver (apps/shared/region-resolve.js),
// one implementation for every surface after tribunal review caught the
// global map's duplicate diverging (design record:
// docs/development/country-broadcast-review-2026-07.md)
const normaliseLng = window.RegionResolve.normaliseLng;

// the foreign country under a point, land-verified with the rectangle-only
// fallback for entries without outlines; null over home, over open water,
// and over water inside the home rectangle. shared by the centre-crossing
// detection and the tap-on-a-neighbour offer, so both name the same country
function handoffNeighbourAt(lng, lat) {
  if (!handoffRegions) return null;
  // no homeCode on the global map: every data country resolves, none is home
  return window.RegionResolve.resolveAt(handoffRegions, lng, lat, HANDOFF_HOME ? { homeCode: HANDOFF_HOME } : undefined);
}

// any country under a point for the contribute entry: the page manifest
// first (exact boundaries, the home country included), then the world
// outlines. null over open water or before either manifest arrives
function countryUnderPoint(lng, lat) {
  const x = normaliseLng(lng);
  if (handoffRegions) {
    const page = window.RegionResolve.resolveAt(handoffRegions, x, lat);
    if (page) return page;
  }
  if (worldRegions) {
    const world = window.RegionResolve.resolveAt(worldRegions, x, lat);
    if (world) return world;
  }
  return null;
}

// the contribute panel's project route for this page and view (r-h1 to
// r-h3): config links win; a country page names itself; the global map
// names the country under the centre at offer zoom, and nothing below it
// the correct-or-add panel names a country only once the view is close
// enough to be about one: at world zoom the centre's country (on a phone,
// often a country in the middle of a continent) says nothing of the view
const CONTRIBUTE_NAME_MIN_ZOOM = 5;
function contributeDecision() {
  const configPortal = CONTRIBUTE_ROUTES.portal;
  if (configPortal) {
    return window.RegionResolve.contributeRoutesFor({
      configPortal: configPortal.href,
      configReview: CONTRIBUTE_ROUTES.review ? CONTRIBUTE_ROUTES.review.href : ""
    });
  }
  let country = null;
  if (RC.countryCode) {
    const code = String(RC.countryCode).toLowerCase();
    const entry = handoffRegions ? handoffRegions.find((r) => r.code === code) : null;
    country = { code, name: entry ? entry.name : "" };
  } else if (map.getZoom() >= CONTRIBUTE_NAME_MIN_ZOOM) {
    const centre = map.getCenter();
    country = countryUnderPoint(centre.lng, centre.lat);
  }
  return window.RegionResolve.contributeRoutesFor({
    country,
    zoom: map.getZoom(),
    minZoom: CONTRIBUTE_NAME_MIN_ZOOM,
    portalBase: PORTAL_BASE
  });
}

// the census view a departure carries (roam v1): metric and year are
// valid even before the layer's first load completes (they hold the
// defaults); only the pulotu source withholds them
function handoffCarrySegment() {
  return HAS_CENSUS && !pulotuState.active ? `&d=${censusState.metric}:${censusState.year}` : "";
}

function handoffHref(target) {
  // the camera goes under the one rule the pair's link and the address bar
  // follow: a located view leaves with the last view chosen by hand, a view
  // within 2 km of any fix this session goes rounded, and with no view chosen
  // by hand the country page opens on its own view
  const view = shareableView(viewFromLocation ? lastHandView : currentView(), false, allSessionFixes());
  const parts = [];
  if (view) parts.push(`map=${cameraHashValue({ center: [normaliseLng(view.center[0]), view.center[1]], zoom: view.zoom, bearing: 0, pitch: 0 })}`);
  const carry = handoffCarrySegment().replace(/^&/, "");
  if (carry) parts.push(carry);
  return `${REGIONS_BASE}${target.code}/${parts.length ? `#${parts.join("&")}` : ""}`;
}

// ---- the data maps pill's offer states --------------------------------
// the split pill's main zone follows the map with exactly two working
// states (jb 2026-07-16): the census toggle — "NZ Data" with an on/off
// dot, one tap hides or restores the choropleth — and the travel offer —
// "<Country> Data →" in emerald whenever the centre rests over another
// data country, one tap goes there with the census view carried. each
// offer replaces the last as the user moves; there are no sticky "back"
// states (tracking covers the return, and the reset button restores the
// initial state). resting (before the manifest arrives, or when the
// handoff is disabled) it stays the plain "Data Maps" trigger for the
// switcher panel, whose listener it defers to; the caret zone opens
// that panel in every state.
function renderOfferToggle() {
  const on = censusState.enabled;
  // re-rendering an unchanged toggle would spam the pill's polite live
  // region on every moveend; only a real state change speaks
  const want = on ? "true" : "false";
  // the name follows the source on screen, so a source switch re-renders
  const noun = dataSourceNoun(true);
  const label = `${RC.countryCode.toUpperCase()} Data: ${noun} data on the map`;
  if (offerGo.getAttribute("aria-pressed") === want && offerGo.getAttribute("aria-label") === label && offerGo.querySelector(".dm-check")) return;
  // on: the whole zone lights in the action colour with a check before the
  // name; off: the quiet zone with no check. the name stays the same in both
  // states and the pressed state carries which
  offerGo.innerHTML = `<span class="dm-check" aria-hidden="true"${on ? "" : " hidden"}>✓</span><span>${RC.countryCode.toUpperCase()} Data</span>`;
  offerGo.setAttribute("aria-pressed", want);
  offerGo.setAttribute("aria-label", label);
}

function setOffer(mode, region) {
  if (!offerGo) return;
  // the pulotu panel names the offer when its cultures are out of view
  if (typeof refreshPulotuForView === "function") setTimeout(refreshPulotuForView, 0);
  if (mode === offerMode) {
    if (mode === "toggle") renderOfferToggle();
    if (region && offerRegion && region.code === offerRegion.code) {
      // same offer, new camera: keep modified clicks and copied links
      // honest about where they lead
      if (mode === "offer") offerGo.setAttribute("href", handoffHref(region));
      return;
    }
    if (!region && !offerRegion) return;
  }
  offerMode = mode;
  offerRegion = region || null;
  offerShell.classList.toggle("offering", mode === "offer");
  offerShell.classList.toggle("hinting", mode === "hint");
  if (mode === "resting") {
    if (offerSavedLabel !== null) {
      offerGo.innerHTML = offerSavedLabel;
      offerSavedLabel = null;
    }
    offerGo.setAttribute("href", REGIONS_BASE);
    offerGo.removeAttribute("role");
    offerGo.removeAttribute("tabindex");
    offerGo.removeAttribute("aria-label");
    offerGo.removeAttribute("aria-pressed");
    return;
  }
  if (offerSavedLabel === null) offerSavedLabel = offerGo.innerHTML;
  offerGo.removeAttribute("aria-pressed");
  if (mode !== "toggle") offerGo.removeAttribute("tabindex");
  if (mode === "toggle") {
    // the toggle acts in place, so it carries no destination; an anchor
    // without href leaves the tab order, so tabindex keeps it reachable
    // (enter and space handled below)
    offerGo.removeAttribute("href");
    offerGo.setAttribute("role", "button");
    offerGo.setAttribute("tabindex", "0");
    renderOfferToggle();
  } else if (mode === "offer") {
    // the arrow sits outside the ellipsised name, so a long country
    // never truncates the navigation affordance itself
    // the phone bar's cell takes the short label, the country's code
    // (ui suggestions item 4); the accessible name keeps the full name
    offerGo.innerHTML = `<span class="dm-offer-name"><span class="dm-label-long"></span><span class="dm-label-short"></span></span><span class="dm-offer-arrow" aria-hidden="true">→</span>`;
    offerGo.querySelector(".dm-offer-name .dm-label-long").textContent = `${region.name} Data`;
    offerGo.querySelector(".dm-offer-name .dm-label-short").textContent = `${String(region.code).toUpperCase()} Data`;
    offerGo.setAttribute("href", handoffHref(region));
    offerGo.removeAttribute("role");
    offerGo.setAttribute("aria-label", `Open the ${region.name} data map`);
    prefetchHandoffPage(region.code);
  } else if (mode === "hint") {
    // global-only state: a data country sits under the centre but the
    // view is too far out for a direct offer; the hint promises data on
    // zoom and the click handler delivers the zoom
    offerGo.innerHTML = `<span class="dm-label-long"></span><span class="dm-label-short"></span>`;
    offerGo.querySelector(".dm-label-long").textContent = `Zoom for ${region.name} data`;
    offerGo.querySelector(".dm-label-short").textContent = `${String(region.code).toUpperCase()} Data`;
    offerGo.setAttribute("href", REGIONS_BASE);
    offerGo.removeAttribute("role");
    offerGo.setAttribute("aria-label", `Zoom in for ${region.name} data`);
  }
}

function prefetchHandoffPage(code) {
  // warm the neighbour's page while the user reads the offer
  if (handoffPrefetched.has(code)) return;
  handoffPrefetched.add(code);
  if (typeof window.datamapsPrefetchCountry === "function") {
    window.datamapsPrefetchCountry(code);
    return;
  }
  const link = document.createElement("link");
  link.rel = "prefetch";
  link.href = `${REGIONS_BASE}${code}/`;
  document.head.appendChild(link);
}

function updateBorderHandoff() {
  if (!handoffRegions) return;
  // preserve a tap-made offer when a programmatic move ends over home.
  // a user gesture clears the tap target on movestart
  if (handoffTapTarget) {
    setOffer("offer", handoffTapTarget);
    return;
  }
  if (HANDOFF_HOME && HAS_CENSUS) {
    // country semantics: below the offer zoom the pill is the census
    // toggle, before any resolve; a neighbour under the centre offers.
    // toggle mode needs census data behind it — a dots-only home page
    // (countryCode set, census pending) falls through to the global
    // semantics below so the pill never renders a dead toggle
    if (map.getZoom() < HANDOFF_MIN_ZOOM) { setOffer("toggle"); return; }
    const centre = map.getCenter();
    const lng = normaliseLng(centre.lng);
    const lat = centre.lat;
    const pick = handoffNeighbourAt(lng, lat);
    if (pick) setOffer("offer", pick);
    else setOffer("toggle");
    return;
  }
  // global semantics: no census toggle to fall back to — a data country
  // under the centre offers at offer zoom, hints below it, and open
  // water rests the pill
  const centre = map.getCenter();
  const lng = normaliseLng(centre.lng);
  const lat = centre.lat;
  const pick = handoffNeighbourAt(lng, lat);
  if (pick && map.getZoom() >= HANDOFF_MIN_ZOOM) setOffer("offer", pick);
  else if (pick) setOffer("hint", pick);
  else setOffer("resting", null);
}

// the one read of the boundary manifest, shared by the border handoff and
// the home shade. country pages revalidate it against the host's etag
// (no-cache), so a new country launch reaches every page without a
// cache-pin ceremony; the global map keeps default caching — the etag
// still revalidates. both readers defer it past map load (below) so the
// manifest stays off the critical path
let regionManifestRead = null;
function readRegionManifest() {
  if (!regionManifestRead) {
    regionManifestRead = fetch(`${REGIONS_BASE}_shared/data/region-bboxes.json`, HANDOFF_HOME ? { cache: "no-cache" } : undefined)
      .then((res) => (res.ok ? res.json() : null))
      .catch(() => null);
  }
  return regionManifestRead;
}

// the global map's first offers come from the country registry it already
// holds (each page country's rectangle), so the boundary manifest and the
// outlines of countries without a page load only when something needs a
// country exactly: the correct-or-add panel, a pin's card or a report
function registryRegions(registry) {
  return ((registry && registry.countries) || [])
    .filter((c) => c && c.page && Array.isArray(c.bbox) && c.bbox.length === 4 && c.bbox.every(Number.isFinite))
    .map((c) => {
      const [west, south, east, north] = c.bbox;
      const boxes = west <= east ? [[west, south, east, north]] : [[west, south, 180, north], [-180, south, east, north]];
      return { code: c.code, name: c.name, boxes };
    });
}
let exactRegionsRead = null;
function loadExactRegions() {
  if (HANDOFF_HOME || RC.disableBorderHandoff) return Promise.resolve();
  if (!exactRegionsRead) {
    exactRegionsRead = readRegionManifest()
      .then((doc) => {
        if (doc && Array.isArray(doc.regions)) {
          handoffRegions = doc.regions;
          refreshPinCard();
          if (contributeIsOpen()) renderContributeRoutes();
          if (handoffArmed) updateBorderHandoff();
        }
        return fetch(`${SHARED_BASE}data/world-outlines.json`);
      })
      .then((res) => (res && res.ok ? res.json() : null))
      .then((world) => {
        if (world && Array.isArray(world.regions)) {
          worldRegions = world.regions;
          refreshPinCard();
          if (contributeIsOpen()) renderContributeRoutes();
        }
      })
      .catch(() => {});
  }
  return exactRegionsRead;
}
let handoffArmed = false;

// the manifest is not needed to draw the map, so its readers wait for the
// map's own load and then for an idle slot (setTimeout where
// requestIdleCallback is missing). a page prerendered from the switcher
// (speculation rules) reads it only when the visitor arrives, so an unseen
// prerender never fetches the manifest
// map.loaded() is false again whenever a tile is loading, long after the
// load event has fired once; a first press during such a load waited for a
// load event that had already passed, and the data maps pill never armed
let mapLoadFired = false;
map.once("load", () => { mapLoadFired = true; });
function afterLoadWhenIdle(arm) {
  const armWhenIdle = () => {
    if (document.prerendering) {
      document.addEventListener("prerenderingchange", armWhenIdle, { once: true });
      return;
    }
    if ("requestIdleCallback" in window) window.requestIdleCallback(arm, { timeout: 5000 });
    else window.setTimeout(arm, 1);
  };
  if (mapLoadFired || map.loaded()) armWhenIdle();
  else map.once("load", armWhenIdle);
}

// country pages draw their home shade from the same read
// country pages draw their home shade from the same read; a failure to
// build it leaves the map unshaded rather than raising
// on a country page the boundary manifest waits for the visitor's first
// press, key or wheel (anywhere on the page) or a location fix, so the page
// fetches nothing it does not show at load
function afterFirstInteraction(run) {
  let started = false;
  const start = () => {
    if (started) return;
    started = true;
    ["pointerdown", "keydown", "wheel"].forEach((type) => document.removeEventListener(type, start, true));
    afterLoadWhenIdle(run);
  };
  ["pointerdown", "keydown", "wheel"].forEach((type) => document.addEventListener(type, start, { capture: true, passive: true }));
  geolocate.on("geolocate", start);
}
const afterManifestNeeded = HANDOFF_HOME ? afterFirstInteraction : afterLoadWhenIdle;
// a country page draws its exact outline and shade once the map is idle,
// faded in; until then the country is unshaded, never boxed
// the shade needs only this country's outline: a small file of its own
// (scripts/build_country_outlines.mjs), kept by the browser between visits,
// so the whole manifest waits for the visitor's first press as before
function readHomeOutline() {
  return fetch(`${REGIONS_BASE}_shared/data/outlines/${encodeURIComponent(HANDOFF_HOME)}.json`)
    .then((res) => (res.ok ? res.json() : null))
    .catch(() => null);
}
if (HANDOFF_HOME) afterLoadWhenIdle(() => readHomeOutline().then(applyHomeShade).catch(() => {}));

// near me can land the camera outside this country entirely (the phone
// is in another country); the choropleth has nothing to paint there, so
// the data layer reads off while its panels keep talking about a census
// the viewport no longer shows. make the state honest: turn the census
// off, which also hides its panel (syncCensusPanel) while leaving the
// panel's open or folded state for the layer's return (jb 2026-10-14).
// only the crossing itself acts — a user who
// re-enables the layer while abroad (to browse this map's data from
// afar) is not fought on every subsequent watch fix.
let lastFixWasAbroad = false;
// the manifest now arrives after map load, so a fix can precede it. the
// latest fix is kept and judged when the manifest lands
let latestFix = null;
function foldCensusForAbroad() {
  if (!censusState.enabled) return;
  void setCensusEnabled(false);
}
function judgeFix() {
  if (!handoffRegions || !latestFix) return;
  const lng = normaliseLng(latestFix.longitude);
  const lat = latestFix.latitude;
  const home = handoffRegions.find((r) => r.code === HANDOFF_HOME);
  // home means on home land or over water inside the home rectangle —
  // the same nulls the handoff resolver treats as "not a neighbour"
  const abroad = Boolean(home) &&
    !window.RegionResolve.regionHasPoint(home, lng, lat) &&
    !home.boxes.some((b) => window.RegionResolve.boxContains(b, lng, lat, 0));
  if (abroad && !lastFixWasAbroad) foldCensusForAbroad();
  lastFixWasAbroad = abroad;
}
geolocate.on("geolocate", (event) => {
  if (!event || !event.coords) return;
  latestFix = event.coords;
  judgeFix();
});

if (offerGo && !RC.disableBorderHandoff) {
  const armOffers = () => {
    const regionsRead = HANDOFF_HOME
      ? readRegionManifest()
      : Promise.resolve(window.POW_COUNTRY_REGISTRY ? { regions: registryRegions(window.POW_COUNTRY_REGISTRY) } : null);
    regionsRead
      .then((doc) => {
        if (!doc || !Array.isArray(doc.regions)) return;
        // the exact manifest may have landed first on the global map
        if (!handoffRegions) handoffRegions = doc.regions;
        handoffArmed = true;
        // a fix that arrived before the manifest is judged now
        judgeFix();
        refreshPinCard();
        // consume the legacy arrival marker so older links stay clean
        writeHashParam(HANDOFF_ORIGIN_PARAM, null);
        if (HANDOFF_HOME) {
          // the pill is persistent chrome, so it keeps its state during a
          // gesture and moveend re-derives it. a user gesture drops a
          // tap-made offer; programmatic camera changes preserve it
          map.on("movestart", (e) => {
            if (e && e.originalEvent) handoffTapTarget = null;
          });
        }
        map.on("moveend", updateBorderHandoff);
        if (HANDOFF_HOME) {
          // touching a neighbouring country's territory is a stronger signal
          // than drifting the centre across a border: the tap surfaces the
          // offer on the pill — navigation still takes a tap on the pill, so
          // a stray touch never yanks the user off their map. runs only when
          // the tap hit none of the page's interactive layers, so place
          // dots, census areas, and pulotu points keep every popup
          map.on("click", (e) => {
            if (map.getZoom() < HANDOFF_MIN_ZOOM) return;
            const target = e.originalEvent && e.originalEvent.target;
            if (target instanceof Element && target.closest(
              "button, a, input, select, textarea, label, #dock, #counts-wrap, #key-wrap, #census-wrap, #wordmark, #corner-refresh, .maplibregl-ctrl"
            )) return;
            const interactive = [LAYERS.places, LAYERS.overview, LAYERS.possible, CENSUS.fill, PULOTU.layer]
              .filter((id) => id && map.getLayer(id));
            if (interactive.length && map.queryRenderedFeatures(e.point, { layers: interactive }).length) return;
            const pick = handoffNeighbourAt(normaliseLng(e.lngLat.lng), e.lngLat.lat);
            if (!pick) {
              // tapping home or water dismisses what tapping a neighbour offered
              if (handoffTapTarget) {
                handoffTapTarget = null;
                updateBorderHandoff();
              }
              return;
            }
            handoffTapTarget = pick;
            setOffer("offer", pick);
          });
        } else {
          // the global hint↔offer transition is purely zoom-driven, so
          // moveend alone would freeze a hint until the next pan; on
          // country pages this would double-call per zoom, so global-only
          map.on("zoomend", updateBorderHandoff);
        }
        updateBorderHandoff();
      })
      .catch(() => {});
  };
  // every consumer null-checks handoffRegions, and arming ends in
  // updateBorderHandoff(), so a late arrival only delays the pill
  afterManifestNeeded(armOffers);
  // the offer engine claims the main zone's clicks in every non-resting
  // state; this listener registers before the switcher's (script order),
  // so resting clicks fall through to the panel as usual
  // the toggle is an anchor without href, so enter and space activate it
  // by hand (role=button promises both keys)
  offerGo.addEventListener("keydown", (e) => {
    if (offerMode !== "toggle") return;
    if (e.key !== "Enter" && e.key !== " ") return;
    e.preventDefault();
    offerGo.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, button: 0 }));
  });
  offerGo.addEventListener("click", (e) => {
    if (offerMode === "resting") return;
    // modified activations keep their native new-tab/window behaviour on
    // the href set with the offer
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (offerMode === "toggle") {
      // one tap hides or restores the census choropleth in place; the
      // dot follows the state even if a stalled style delays the paint
      Promise.resolve(setCensusEnabled(!censusState.enabled))
        .catch(() => {})
        .finally(() => {
          if (offerMode === "toggle") renderOfferToggle();
        });
      return;
    }
    if (offerMode === "hint") {
      // the hint promises data on zoom; deliver the zoom. jumpTo by
      // choice, not necessity: the old page's claim that flyTo/zoomTo
      // no-op on the global surface was disproved by hand (reset's
      // flyTo moves the camera; jb 2026-08-14) — the instant jump is
      // simply the promise kept without an animation to wait through
      map.jumpTo({ zoom: HANDOFF_MIN_ZOOM + 0.4 });
      return;
    }
    if (offerMode === "offer") {
      if (HANDOFF_HOME) {
        // remember the country being left, so the switcher panel can pin a
        // one-tap return row (the pill itself keeps no sticky back state);
        // the global map has no home to name, so it writes nothing
        try {
          const homeEntry = handoffRegions && handoffRegions.find((r) => r.code === HANDOFF_HOME);
          window.sessionStorage.setItem("dm-previous", JSON.stringify({
            code: HANDOFF_HOME,
            name: homeEntry ? homeEntry.name : RC.countryCode.toUpperCase()
          }));
        } catch (err) {
          // private-mode storage failures cost only the return row
        }
      }
      // one tap goes there, census view riding along (roam v1); the
      // href rebuilds at click time so the camera is exact
      window.location.href = handoffHref(offerRegion);
    }
  });
}


// ---- the list of places ---------------------------------------------------
// a sheet above the bar on a phone and a panel at the side on a desktop,
// built from the place dots the map has drawn: one row per openstreetmap
// object, at most fifty, nearest first. the origin is the visitor (Near Me),
// the pin, a searched address, or the centre of the view. while open the list
// follows the map, a short while after it stops. choosing a row opens that
// place's card and rings its dot
const PLACES_LIST_LIMIT = 50;
const PLACES_LIST_MIN_ZOOM = 8;
const placesPanel = document.getElementById("places-panel");
const placesToggle = document.getElementById("places-toggle");
const placesList = document.getElementById("places-list");
const placesHeadingEl = document.getElementById("places-heading");
const placesCount = document.getElementById("places-count");
const placesMessage = document.getElementById("places-message");
const placesPrivacy = document.getElementById("places-privacy");
let placesContext = { kind: "view" };
let placesRows = [];
let placesOpener = null;
let placesRefreshTimer = null;
let nearMeIntent = false;
let nearMeBusy = false;
let selectedPlaceMarker = null;
let selectedPlaceCoords = null;

// the identity of a place row: its openstreetmap object, else its id, else
// where it is
function placeListKey(props, coords) {
  const p = props || {};
  if (p.osm_type && p.osm_id !== undefined && p.osm_id !== null && p.osm_id !== "") return `${p.osm_type}/${p.osm_id}`;
  if (p.id !== undefined && p.id !== null && p.id !== "") return `id/${p.id}`;
  return coords ? `at/${coords[0].toFixed(6)},${coords[1].toFixed(6)}` : null;
}
// candidates ({ key, coords, ... }) to the nearest rows: each key once,
// sorted by distance from the origin, at most limit. distance is a function
// of two [lng, lat] points
function nearestPlaces(items, origin, limit, distance) {
  const seen = new Set();
  const rows = [];
  (items || []).forEach((item) => {
    if (!item || !item.coords || seen.has(item.key)) return;
    seen.add(item.key);
    rows.push({ ...item, metres: distance(origin, item.coords) });
  });
  rows.sort((a, b) => a.metres - b.metres);
  return { rows: rows.slice(0, limit), total: rows.length };
}
// the list's heading for its origin, with what narrows it
function placesHeading(kind, label, narrowing) {
  const base = kind === "user" ? "Nearest to you"
    : kind === "pin" ? "Nearest to the pin"
      : kind === "search" ? `Nearest to ${label}`
        : kind === "near" ? `Near ${label}`
          : kind === "comparison" ? label
            : "Places in this view";
  return narrowing ? `${base} · ${narrowing}` : base;
}
// the heading of a list opened from a comparison: its count, the one the
// sentence and the pill give
function pairListHeadingWords(count) {
  const n = Number(count) || 0;
  return `${n.toLocaleString("en-NZ")} ${n === 1 ? "place" : "places"} from the comparison`;
}
// the line under it: how many are listed, when not all are
function pairListCountText(count, shown) {
  const n = Number(count) || 0;
  if (shown < n) return `The ${Number(shown).toLocaleString("en-NZ")} nearest the centre are listed`;
  return "Nearest the centre first";
}
// the line under the heading, read out politely when it changes
function placesCountText(shown, total, kind) {
  if (!total) return "No places listed";
  const noun = total === 1 ? "place" : "places";
  const order = kind === "view" ? "nearest the centre first" : "nearest first";
  return shown < total
    ? `The nearest ${shown} of ${total.toLocaleString("en-NZ")} ${noun} in view, ${order}`
    : `${total.toLocaleString("en-NZ")} ${noun} in view, ${order}`;
}
// the box Near Me fits: the visitor and the places given, or null when
// there are none
function nearMeBounds(user, coordsList) {
  if (!user || !coordsList || !coordsList.length) return null;
  let west = user[0];
  let east = user[0];
  let south = user[1];
  let north = user[1];
  coordsList.forEach(([lng, lat]) => {
    west = Math.min(west, lng);
    east = Math.max(east, lng);
    south = Math.min(south, lat);
    north = Math.max(north, lat);
  });
  return [[west, south], [east, north]];
}
// the camera in the address bar ("#map=zoom/lat/lng[/bearing/pitch]"), kept
// by this page rather than by maplibre's own hash writer, so a view that
// came from the visitor's location never reaches it: the fragment keeps the
// last view the visitor chose by hand until they next move the map by hand.
// a move is by hand when maplibre reports the gesture or the control press
// that caused it (its originalEvent); a move that follows Near Me, the
// location control or a search made from a located view is not
let lastHandView = null;     // { center: [lng, lat], zoom, bearing, pitch }
let movingByHand = false;
let viewFromLocation = false;
function currentView() {
  const centre = map.getCenter();
  return { center: [centre.lng, centre.lat], zoom: map.getZoom(), bearing: map.getBearing(), pitch: map.getPitch() };
}
map.on("movestart", (event) => {
  movingByHand = Boolean(event && event.originalEvent);
});
map.on("move", (event) => {
  if (event && event.originalEvent) movingByHand = true;
});
map.on("moveend", (event) => {
  const byHand = movingByHand || Boolean(event && event.originalEvent);
  movingByHand = false;
  // a list held to the pair's view follows the map again once the visitor
  // moves it
  if (byHand && placesContext && (placesContext.box || placesContext.pair)) {
    placesContext = { ...placesContext, box: null, pair: null };
    refreshPlacesPanel(true);
    renderCountsToggle();
  }
  // a ready pair's view, or the offer of each view in turn, holds only
  // until the visitor moves the map
  if (byHand && (pairFixed || pairFar)) {
    pairFixed = null;
    pairFar = null;
  }
  // both views stay outlined only until the visitor moves the map
  if (byHand && pairHeldCurrent) hidePairExtents(false);
  if (byHand) {
    viewFromLocation = false;
  } else if (userLocation || nearMeBusy || nearMeIntent) {
    // a move the page made while a location fix is held stays out of links
    viewFromLocation = true;
  }
  if (viewFromLocation) return;
  const view = currentView();
  // the opening view stays out of the fragment until the visitor moves the
  // map or opens a link with a camera
  if (!lastHandView && !HASH_CAMERA && openingView && sameView(view, openingView)) return;
  lastHandView = view;
  writeCameraHash(lastHandView);
});
const openingView = currentView();
function sameView(a, b) {
  return Math.abs(a.zoom - b.zoom) < 0.01 && Math.abs(a.center[0] - b.center[0]) < 1e-6 && Math.abs(a.center[1] - b.center[1]) < 1e-6 &&
    Math.abs(a.bearing - b.bearing) < 0.01 && Math.abs(a.pitch - b.pitch) < 0.01;
}
function writeCameraHash(view) {
  writeHashParam("map", cameraHashValue(roundNearFixes(view, allSessionFixes())));
}
// a fix accepted after a view was written: the address and the Data cell's
// link are written again by the functions that build them, so the 2 km rule
// applies to what is already on the page
function rewriteViewsForFix() {
  const camera = parseCameraHash(readHashParam("map"));
  if (camera) writeCameraHash(camera);
  if (offerGo && offerMode === "offer" && offerRegion) offerGo.setAttribute("href", handoffHref(offerRegion));
}
geolocate.on("geolocate", rewriteViewsForFix);
// the centre a lookup or a link may carry: the view now, or the last view
// chosen by hand while a located view is showing; null when there is none
function handChosenCentre() {
  if (!viewFromLocation) {
    const centre = map.getCenter();
    return [centre.lng, centre.lat];
  }
  if (lastHandView) return lastHandView.center;
  return RC.geocode && RC.geocode.biasLngLat ? RC.geocode.biasLngLat : null;
}
// the view as links to other sites carry it: whole zoom, five decimals; a
// located view gives the last view chosen by hand instead
function viewForLinks() {
  const view = roundNearFixes(viewFromLocation ? (lastHandView || { center: CONFIG.center, zoom: CONFIG.initialZoom }) : currentView(), allSessionFixes());
  return {
    zoom: Math.max(1, Math.round(view.zoom)),
    lat: view.center[1].toFixed(5),
    lng: normaliseLng(view.center[0]).toFixed(5)
  };
}
// a visitor editing the address bar's camera by hand moves the map there
window.addEventListener("hashchange", () => {
  const camera = parseCameraHash(readHashParam("map"));
  if (!camera) return;
  const now = currentView();
  if (Math.abs(now.zoom - camera.zoom) < 0.01 && Math.abs(now.center[0] - camera.center[0]) < 1e-5 && Math.abs(now.center[1] - camera.center[1]) < 1e-5) return;
  map.jumpTo(camera);
});

// the ring round the place whose card is open
function markSelectedPlace(coords) {
  selectedPlaceCoords = coords || null;
  if (!coords) {
    if (selectedPlaceMarker) selectedPlaceMarker.remove();
    selectedPlaceMarker = null;
    return;
  }
  if (!selectedPlaceMarker) {
    const ring = document.createElement("div");
    ring.className = "selected-place-ring";
    ring.setAttribute("aria-hidden", "true");
    selectedPlaceMarker = new maplibregl.Marker({ element: ring });
  }
  selectedPlaceMarker.setLngLat(coords).addTo(map);
}

// ---- one tradition at a time ----------------------------------------------
const focusChip = document.getElementById("focus-chip");
function traditionWordFor(key) {
  if (String(key).startsWith("other:")) {
    const tag = String(key).slice(6);
    return otherTraditionName(tag) || tagWords(tag);
  }
  if (key === "unknown") return "Other or not recorded";
  if (key === "other") return "Other traditions";
  if (key === "unrecorded") return "Tradition not recorded";
  const entry = countLabels.find((c) => c.key === key);
  return entry ? entry.label : tagWords(key);
}
function setTraditionFocus(key) {
  traditionFocus = key || null;
  syncPlaceDotEra();
  if (focusChip) {
    focusChip.hidden = !traditionFocus;
    if (traditionFocus) {
      const word = traditionWordFor(traditionFocus);
      focusChip.innerHTML = `${traditionMarkSvg(traditionFocus, traditionColour(traditionFocus))}<span>Showing: ${escText(word)}</span><span class="chip-x" aria-hidden="true">×</span>`;
      // a phone's pill already names the tradition shown: the chip beside it
      // is only the way back to all of them
      focusChip.setAttribute("aria-label", IS_MOBILE ? "Show all traditions" : `Showing ${word} only. Show all traditions`);
    }
  }
  const focusActions = document.getElementById("countsFocus");
  // a button that hides with the change hands focus on: the chip to the
  // summary pill, "Show all traditions" to the summary's heading
  const hiding = document.activeElement && ((focusChip && focusChip.contains(document.activeElement)) || (focusActions && focusActions.contains(document.activeElement))) && !traditionFocus;
  const handTo = hiding ? (focusChip && focusChip.contains(document.activeElement) ? countsToggle : document.getElementById("counts-heading")) : null;
  if (focusActions) focusActions.hidden = !traditionFocus;
  updateCounts();
  refreshPlacesPanel(true);
  if (handTo && handTo.offsetParent !== null) handTo.focus({ preventScroll: true });
  announce(traditionFocus ? `Showing ${traditionWordFor(traditionFocus)} places only. The others are dimmed.` : "Showing every tradition.");
}
if (focusChip) focusChip.addEventListener("click", () => setTraditionFocus(null));
// on a phone the chip sits beside the pill as a single ×
if (focusChip && IS_MOBILE) {
  const bar = document.getElementById("counts-bar");
  if (bar) bar.appendChild(focusChip);
  focusChip.classList.add("focus-chip-compact");
}
{
  const listFocus = document.getElementById("counts-list-focus");
  if (listFocus) listFocus.addEventListener("click", () => {
    closeSummary();
    openPlacesPanel(null, { opener: countsToggle });
  });
  const showAll = document.getElementById("counts-show-all");
  if (showAll) showAll.addEventListener("click", () => setTraditionFocus(null));
}
function placeMatchesFocus(props) {
  if (!traditionFocus) return true;
  const religion = (props || {}).religion;
  if (traditionFocus === "unknown") return traditionKey(religion, KNOWN_RELIGIONS) === "unknown";
  if (traditionFocus.startsWith("other:")) {
    return focusKeyFor(religion, KNOWN_RELIGIONS) === "other" && otherTraditionKey(religionReading(religion)) === traditionFocus.slice(6);
  }
  return focusKeyFor(religion, KNOWN_RELIGIONS) === traditionFocus;
}

// what narrows the list, in words for its heading
function placesNarrowing() {
  const parts = [];
  if (traditionFocus) parts.push(`${traditionWordFor(traditionFocus)} only`);
  else if (filtersOffCount()) parts.push("filters on");
  if (timeState.on && timeState.only !== null) parts.push(`recorded start in the ${decadeSpanWords(timeState.only, timeState.onlySpan)}`);
  else if (timeState.on && timeEndYear() !== null && !timeAtPresent(timeEndYear())) parts.push(`recorded start by ${timeEndYear()}`);
  return parts.join(" · ");
}
function placesIsOpen() {
  return Boolean(placesPanel) && !placesPanel.hidden;
}
// the origin the list measures from, settled against what is still there.
// a pin, a place or the visitor's position that has left the view is not
// measured from: the list measures from the view's centre and says so
function resolvePlacesOrigin(context) {
  const bounds = map.getBounds();
  const box = [bounds.getWest(), bounds.getSouth(), bounds.getEast(), bounds.getNorth()];
  const centre = map.getCenter();
  return settlePlacesOrigin(context, { userLocation, pinLocation, box, centre: [centre.lng, centre.lat] });
}
// the same, from plain values: box is the view [west, south, east, north]
function settlePlacesOrigin(context, { userLocation: user, pinLocation: pin, box, centre }) {
  const inView = (p) => !box || (p[1] >= box[1] && p[1] <= box[3] && (box[0] <= box[2] ? p[0] >= box[0] && p[0] <= box[2] : p[0] >= box[0] || p[0] <= box[2]));
  let where = null;
  if (context.kind === "user" && user) where = { kind: "user", origin: user };
  else if (context.kind === "near" && context.origin) where = { kind: "near", label: context.label, origin: context.origin };
  else if (context.kind === "search" && pin && context.origin &&
      Math.abs(pin[0] - context.origin[0]) < 1e-9 && Math.abs(pin[1] - context.origin[1]) < 1e-9) {
    where = { kind: "search", label: context.label, origin: context.origin };
  } else if ((context.kind === "pin" || context.kind === "search") && pin) where = { kind: "pin", origin: pin };
  if (where && inView(where.origin)) return where;
  return where ? { kind: "view", origin: centre, away: where } : { kind: "view", origin: centre };
}
// the line under the list when its measuring point has left the view, and
// the way back to it
function awayFromOriginWords(away) {
  if (!away) return null;
  if (away.kind === "user") return { text: "Measured from the centre of the view: your position is outside it.", label: "Measure from your position" };
  if (away.kind === "near") return { text: `Measured from the centre of the view: ${away.label || "the place"} is outside it.`, label: `Measure from ${away.label || "the place"}` };
  return { text: "Measured from the centre of the view: the pin is outside it.", label: "Measure from the pin" };
}
function placesListLayers() {
  const mode = effectiveDotMode();
  if (mode === "off") return [];
  if (mode === "period") return [DATED.layer, DATED.windowLayer, DATED.areaLayer].filter((id) => map.getLayer(id));
  return map.getLayer(LAYERS.places) ? [LAYERS.places] : [];
}
function setPlacesMessage(text, action) {
  if (!placesMessage) return;
  placesMessage.innerHTML = "";
  placesMessage.hidden = !text;
  if (!text) return;
  const line = document.createElement("p");
  line.textContent = text;
  placesMessage.appendChild(line);
  // one way on, or several side by side
  (Array.isArray(action) ? action : action ? [action] : []).forEach((one) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "panel-action";
    button.textContent = one.label;
    button.addEventListener("click", one.run);
    placesMessage.appendChild(button);
  });
}
// an empty narrowed list offers the whole list back
const SHOW_ALL_PLACES = {
  label: "Show all",
  run: () => {
    clearFiltersIfAny();
    setTraditionFocus(null);
    if (placesContext.message) placesContext = { ...placesContext, message: null };
    refreshPlacesPanel(true);
  }
};
const RETRY_PLACES = {
  label: "Retry",
  run: () => retryMapLoad()
};
const SEARCH_INSTEAD = {
  label: "Search an address",
  run: () => {
    endNearMeRequest();
    closePlacesPanel(false);
    setDockOpen(true);
    if (searchInput) searchInput.focus();
  }
};
// the widest Look wider step's way on
const SEARCH_FOR_PLACE = { ...SEARCH_INSTEAD, label: "Search for a place" };
// beside it when location is off: the pin route, a press on the map or Enter
// at its centre, to measure from
const CHOOSE_POINT = {
  label: "Choose a point on the map",
  run: () => {
    endNearMeRequest();
    closePlacesPanel(false);
    startReportMode("point");
  }
};
// the rows for the list's origin, from the dots drawn now
// a point inside a [west, south, east, north] box
function lngLatInBox(coords, box) {
  return Array.isArray(box) && box.length === 4 && coords[0] >= box[0] && coords[0] <= box[2] && coords[1] >= box[1] && coords[1] <= box[3];
}
function collectPlaceRows(origin, opts = {}) {
  const layers = placesListLayers();
  const features = layers.length ? map.queryRenderedFeatures({ layers }) : [];
  const items = [];
  features.forEach((feature) => {
    const props = feature.properties || {};
    if (isRepresentativeDot(props) || (!opts.allTraditions && !placeMatchesFocus(props))) return;
    // under "Recorded starts" the list holds the places started by the decade
    if (timeState.on && feature.layer && feature.layer.id === LAYERS.places && !timeAtPresent(timeEndYear()) && !startedBy(props, timeEndYear())) return;
    // the busiest decade's list, after play has ended
    if (timeState.on && timeState.only !== null && !startedInDecade(props, timeState.only, timeState.onlySpan)) return;
    const coords = feature.geometry && feature.geometry.type === "Point" ? feature.geometry.coordinates.slice(0, 2) : null;
    if (!coords) return;
    // a list from the pair holds the places its view counted, and no more
    if (opts.box && !lngLatInBox(coords, opts.box)) return;
    const key = placeListKey(props, coords);
    // the place whose others are listed is not one of them
    if (opts.exclude && opts.exclude.includes(key)) return;
    items.push({ key, coords, props, feature, dated: feature.layer && feature.layer.id !== LAYERS.places });
  });
  return { ...nearestPlaces(items, origin, opts.limit || PLACES_LIST_LIMIT, haversineMetres), drawn: features.length, layers };
}
function renderPlacesPanel() {
  if (!placesIsOpen()) return;
  if (nearMeBusy) {
    renderPlacesWaiting();
    return;
  }
  const where = resolvePlacesOrigin(placesContext);
  placesHeadingEl.textContent = placesContext.pair
    ? placesHeading("comparison", pairListHeadingWords(placesContext.pair.count), placesNarrowing())
    : placesHeading(where.kind, where.label, placesNarrowing());
  if (placesPrivacy) placesPrivacy.hidden = where.kind !== "user";
  const away = awayFromOriginWords(where.away);
  if (placesContext.message) {
    setPlacesMessage(placesContext.message.text, placesContext.message.action);
  } else if (away) {
    setPlacesMessage(away.text, { label: away.label, run: () => map.easeTo({ center: where.away.origin, duration: prefersReducedMotion() ? 0 : 500 }) });
  } else {
    setPlacesMessage("");
  }
  if (placesContext.waiting) {
    renderPlacesWaiting();
    return;
  }
  const mode = effectiveDotMode();
  if (mode === "off") {
    placesList.innerHTML = "";
    setPlacesCount("Places are hidden on the map. Choose Places: all mapped to list them.");
    return;
  }
  if (map.getZoom() < PLACES_LIST_MIN_ZOOM && mode !== "period") {
    placesList.innerHTML = "";
    setPlacesCount("Zoom in to list places. At this zoom the map shows a sample.");
    // or start at a city
    if (cityPresets.length) {
      const item = document.createElement("li");
      item.className = "places-cities-item";
      item.appendChild(cityStartsElement("Or start at a city"));
      placesList.appendChild(item);
    }
    return;
  }
  const pairList = placesContext.pair || null;
  const found = pairList && pairList.frozen ? pairList.frozen : collectPlaceRows(where.origin, { exclude: placesContext.exclude, box: placesContext.box });
  // a list from the comparison is held once its view has loaded, so a map
  // framed round its places, or moved by the list opening, lists the same set
  if (pairList && !pairList.frozen && found.total && sourceSettled(mode === "period" ? DATED.source : SOURCES.places)) {
    pairList.frozen = { rows: found.rows, total: found.total, drawn: found.drawn, layers: found.layers };
  }
  // some place tiles failed: the list says so, with Retry, and claims no absence
  const tilesFailed = placesLoadProblem === "tiles" || placesLoadProblem === "offline";
  if (tilesFailed && !placesContext.message) {
    setPlacesMessage(found.total ? "Partial coverage: some places in this view could not load." : "Places could not load here.", RETRY_PLACES);
  }
  if (!found.total) {
    placesList.innerHTML = "";
    if (placesLoadProblem) setPlacesCount("Places could not load here. This is not an absence of places.");
    else if (!found.layers.length || !sourceSettled(mode === "period" ? DATED.source : SOURCES.places)) setPlacesCount("Loading places…");
    else if (traditionFocus || filtersOffCount()) {
      setPlacesCount("No places in this view match.");
      setPlacesMessage(`No ${traditionFocus ? traditionWordFor(traditionFocus) : "matching"} places in this view.`, SHOW_ALL_PLACES);
    }
    else {
      const wider = ["search", "pin", "user", "near"].includes(where.kind) && Array.isArray(where.origin) && !placesContext.message;
      // the offer below says there are none, with the view's width
      setPlacesCount(wider ? "An area without dots may be unmapped." : "No mapped places in this view. An area without dots may be unmapped.");
      // a searched address, a pin or Near me with nothing around it: each
      // press looks wider around the same point, which stays the list's
      // origin, saying how wide the view now is, to the widest step
      if (wider) {
        const b = map.getBounds();
        const offer = lookWiderOffer(map.getZoom(), haversineMetres([b.getWest(), where.origin[1]], [b.getEast(), where.origin[1]]));
        setPlacesMessage(offer.words, offer.next === null ? SEARCH_FOR_PLACE : { label: lookWiderLabel(where.kind), run: () => lookWiderAround(where.origin, where.kind) });
      }
    }
    return;
  }
  const keep = document.activeElement && placesList.contains(document.activeElement)
    ? document.activeElement.getAttribute("data-key") : null;
  placesRows = found.rows;
  placesList.innerHTML = found.rows.map((row, index) => {
    const p = row.props;
    const key = traditionKey(p.religion, KNOWN_RELIGIONS);
    const denomination = denominationWords(p.denomination, denominationLabelByAlias);
    const meta = traditionWords(p.religion, countLabels) + (denomination !== NOT_RECORDED ? ` · ${denomination}` : "");
    return `<li><button type="button" class="place-row" data-index="${index}" data-key="${escText(row.key)}">` +
      `<span class="place-row-name" dir="auto">${escText(placeDisplayName(p))}` +
      (placeTitles(p).subtitle ? `<span class="place-row-en" lang="en" dir="ltr">${escText(placeTitles(p).subtitle)}</span>` : "") + `</span>` +
      `<span class="place-row-meta">${traditionMarkSvg(key, traditionColour(key))}<span>${escText(meta)}</span></span>` +
      `<span class="place-row-distance">${escText(isApproximatePlace(p) ? approxDistanceWords(row.metres, p.radius_m) : roundedDistanceWords(row.metres))}</span>` +
      `</button></li>`;
  }).join("");
  setPlacesCount(pairList ? pairListCountText(pairList.count, found.rows.length) : placesCountText(found.rows.length, found.total, where.kind));
  if (keep) {
    const again = Array.from(placesList.querySelectorAll(".place-row")).find((b) => b.getAttribute("data-key") === keep);
    if (again) again.focus({ preventScroll: true });
  }
}
// "Look wider around this pin": the map steps out two zooms at a time (to
// zoom 8 at the widest, where the list still lists) centred on the pin, and
// the list keeps measuring from it
const LOOK_WIDER_MIN_ZOOM = 8;
function lookWiderZoom(zoom) {
  return Math.max(LOOK_WIDER_MIN_ZOOM, Math.floor(zoom) - 2);
}
// what an empty list says: the view's width, with the next step out until
// the widest. it names the view's width, never a distance round the point,
// since the view is not a circle. widthMetres is the view's width through
// the point
function lookWiderOffer(zoom, widthMetres) {
  const km = (m) => {
    const v = m / 1000;
    return v < 10 ? Math.max(0.1, Math.round(v * 10) / 10).toLocaleString("en-NZ") : Math.round(v).toLocaleString("en-NZ");
  };
  const next = zoom > LOOK_WIDER_MIN_ZOOM + 0.01 ? lookWiderZoom(zoom) : null;
  // the widest step says plainly that the list looks no wider, and offers
  // a search instead
  const words = `No mapped places in this view, about ${km(widthMetres)} km across.${next === null ? " The list looks no wider than this." : ""}`;
  return { next, words };
}
// the button's words for the point the list measures from
function lookWiderLabel(kind) {
  if (kind === "user") return "Look wider around you";
  if (kind === "near") return "Look wider around this place";
  return "Look wider around this pin";
}
function lookWiderAround(origin, kind = "pin") {
  const zoom = lookWiderZoom(map.getZoom());
  setSummaryArea(null);
  map.easeTo({ center: origin, zoom, duration: IS_MOBILE || prefersReducedMotion() ? 0 : 600 });
  announce(`Looking wider around ${kind === "user" ? "you" : kind === "near" ? "the place" : "the pin"}, at zoom ${zoom}.`);
  map.once("idle", () => refreshPlacesPanel(true));
}
function setPlacesCount(text) {
  if (placesCount && placesCount.textContent !== text) placesCount.textContent = text;
}
// the list follows the map while it is open, a moment after it settles
function refreshPlacesPanel(now = false) {
  if (!placesIsOpen()) return;
  if (placesRefreshTimer) clearTimeout(placesRefreshTimer);
  placesRefreshTimer = setTimeout(() => {
    placesRefreshTimer = null;
    renderPlacesPanel();
  }, now ? 0 : 400);
}
function openPlacesPanel(context, opts = {}) {
  if (!placesPanel) return;
  foldCensusOnPhone();
  claimPanelSide("places");
  if (context) {
    placesContext = context;
  } else if (!opts.restore) {
    placesContext = pinLocation ? { kind: "pin" } : userLocation ? { kind: "user" } : { kind: "view" };
  }
  const wasOpen = placesIsOpen();
  placesPanel.hidden = false;
  if (placesToggle) placesToggle.setAttribute("aria-expanded", "true");
  document.body.classList.add("places-open");
  // one sheet at a time above a phone's bar, and no card under it
  if (IS_MOBILE && dockIsOpen()) setDockOpen(false);
  if (IS_MOBILE && activePlacePopup) activePlacePopup.remove();
  if (!wasOpen) placesOpener = opts.opener || placesOpener || placesToggle;
  renderPlacesPanel();
  // back from a card: the list returns where it was, focus on the row left
  const back = opts.restore ? placesReturn : null;
  placesReturn = null;
  if (back) {
    placesList.scrollTop = back.scrollTop;
    placesPanel.scrollTop = back.panelScrollTop;
    const row = back.key && Array.from(placesList.querySelectorAll(".place-row")).find((b) => b.getAttribute("data-key") === back.key);
    if (row) {
      row.focus({ preventScroll: true });
      return;
    }
  }
  if ((opts.focusHeading || (!wasOpen && !opts.keepFocus)) && placesHeadingEl) placesHeadingEl.focus({ preventScroll: true });
}
// a phone's list steps aside for a card and remembers where it was: its
// scroll and the row of the place whose card opens
let placesReturn = null;
function stepAsideFromList(rowKey = null) {
  if (!placesIsOpen()) return;
  const focused = document.activeElement && placesList.contains(document.activeElement)
    ? document.activeElement.getAttribute("data-key") : null;
  placesReturn = { scrollTop: placesList.scrollTop, panelScrollTop: placesPanel.scrollTop, key: rowKey || focused };
  closePlacesPanel(false);
}
function closePlacesPanel(returnFocus) {
  if (!placesIsOpen()) return;
  placesPanel.hidden = true;
  // a pill held to a comparison's count reads the map again
  if (placesContext && placesContext.pair) renderCountsToggle();
  document.body.classList.remove("places-open");
  if (placesToggle) placesToggle.setAttribute("aria-expanded", "false");
  const back = placesOpener;
  placesOpener = null;
  if (returnFocus && back && back.focus) back.focus();
  // closing the sheet while it waits for a fix, or for the places round
  // it, ends that Near Me request
  if (placesContext && placesContext.kind === "user" && placesContext.waiting) endNearMeRequest();
}
if (placesPanel) {
  if (placesToggle) placesToggle.addEventListener("click", () => {
    if (placesIsOpen()) closePlacesPanel(false);
    else openPlacesPanel(null, { opener: placesToggle });
  });
  const close = document.getElementById("places-close");
  if (close) close.addEventListener("click", () => closePlacesPanel(true));
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && placesIsOpen() && !document.querySelector(".place-card-popup")) closePlacesPanel(true);
  });
  placesList.addEventListener("click", (event) => {
    const button = event.target instanceof Element ? event.target.closest(".place-row") : null;
    if (!button) return;
    const row = placesRows[Number(button.getAttribute("data-index"))];
    if (row) choosePlaceRow(row);
  });
  map.on("moveend", () => refreshPlacesPanel());
}
// a row opens its place's card. on a phone the sheet steps aside and the
// card offers the way back; on a desktop the list stays beside the card
// where a card opened from: a row of the list (by its key, since the list
// redraws) or another control, so escape can take focus back there
let cardReturn = null;
map.on("click", () => { cardReturn = null; });
function choosePlaceRow(row) {
  const from = document.activeElement;
  cardReturn = from && placesList && placesList.contains(from) && from.matches(".place-row")
    ? { key: row.key } : (from && from !== document.body && from.matches && from.matches("button, a") ? { el: from } : null);
  if (IS_MOBILE) stepAsideFromList(row.key);
  const open = () => {
    if (row.dated) openDatedPlaceCard(row.feature, { focus: true });
    else void handlePlaceFeatureClick(row.feature, { lng: row.coords[0], lat: row.coords[1] }, { fromList: IS_MOBILE, focus: true });
  };
  // a place under the side panel or the bar moves into view first
  const point = map.project(row.coords);
  const safe = chromeSafeRect(24);
  if (point.x < safe.left || point.x > safe.right || point.y < safe.top || point.y > safe.bottom) {
    map.once("moveend", open);
    map.easeTo({ center: row.coords, duration: prefersReducedMotion() ? 0 : 400 });
  } else {
    open();
  }
}
function prefersReducedMotion() {
  return Boolean(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
}

// ---- near me ----------------------------------------------------------------
// the first fix after Near Me fits the view to the visitor and the five
// nearest places (no closer than zoom 16, no wider than about 25 km), then
// opens "Nearest to you"
const NEAR_ME_ZOOM = 14;
// resolves once the place tiles for the view now have arrived and drawn, or
// after timeoutMs; the background map need not have finished
function whenPlacesDrawn(timeoutMs = 8000) {
  return new Promise((resolve) => {
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      map.off("render", check);
      resolve();
    };
    const timer = setTimeout(finish, timeoutMs);
    function check() {
      if (map.isMoving()) return;
      if (!map.getSource(SOURCES.places) || placesLoadProblem) {
        finish();
        return;
      }
      if (map.isSourceLoaded(SOURCES.places)) finish();
    }
    map.on("render", check);
    requestAnimationFrame(check);
  });
}
// the first fix: one camera move to the visitor, at a zoom where a town's
// places show, then the list fills as soon as the place tiles there are in
async function nearMeFit(user) {
  const token = nearMeToken;
  nearMeBusy = true;
  placesContext = { kind: "user", waiting: true, located: true };
  renderPlacesWaiting();
  try {
    // the location control has already moved the camera to the visitor; it
    // moves again only when that left the view too far out to list places
    const centre = map.getCenter();
    const atUser = haversineMetres([centre.lng, centre.lat], user) < 50;
    if (!atUser || map.getZoom() < PLACES_LIST_MIN_ZOOM) {
      map.jumpTo({ center: user, zoom: Math.max(map.getZoom(), NEAR_ME_ZOOM - 2) });
    }
    await whenPlacesDrawn();
  } finally {
    nearMeBusy = false;
  }
  // location turned off, the sheet closed or another request begun meanwhile
  if (token !== nearMeToken) return;
  openPlacesPanel({ kind: "user" }, { keepFocus: placesIsOpen() });
}
// the list's line while Near Me waits: first for the fix, then for places
function renderPlacesWaiting() {
  if (!placesIsOpen()) return;
  placesList.innerHTML = "";
  setPlacesCount(placesContext.located ? "Loading nearby places…" : "Finding your location…");
}
// room for the chrome round a fitted view: the top row, the bar and, on a
// phone, the sheet that opens over the lower half
function chromePadding() {
  const safe = chromeSafeRect(16);
  const sheet = IS_MOBILE ? Math.min(window.innerHeight * 0.42, 380) : 0;
  const side = !IS_MOBILE && window.innerWidth >= 900 ? 380 : 24;
  return {
    top: Math.max(24, safe.top + 24),
    bottom: Math.max(24, window.innerHeight - safe.bottom + sheet + 24),
    left: 24,
    right: side
  };
}
// an iPhone or iPad gives location to the browser app as a whole, in the
// Settings app, before any site can ask; elsewhere the browser decides site
// by site. an iPad may call itself a Mac, so a Mac with a touch screen counts
function onAppleTouchDevice() {
  const nav = typeof navigator === "undefined" ? null : navigator;
  const agent = (nav && nav.userAgent) || "";
  return /iPhone|iPad|iPod/.test(agent) || (/Macintosh/.test(agent) && Number(nav && nav.maxTouchPoints) > 1);
}
// the words for each way a location request can end without a fix: refused
// (1, with its own words on an iPhone or iPad), no position to be had (2),
// too slow (3), and no answer yet ("waiting")
const LOCATION_WORDS = {
  1: "Location is off for this site. To use Near Me, allow location for this site in your browser's site settings, then press Try again.",
  apple: "Location is off for this browser or this site. On an iPhone or iPad, open the Settings app, find your browser (Chrome or Safari, under Apps on recent versions), tap Location and choose While Using the App. Then come back, press Try again and allow location when asked.",
  2: "Your device could not tell where you are just now. Check that location is on and that you have a signal, then press Try again, or search an address or choose a point on the map.",
  3: "Finding your location took too long. Press Try again, or search an address or choose a point on the map.",
  waiting: "Still looking for your location… Press Try again, or search an address or choose a point on the map.",
  other: "Your location could not be found. Press Try again, or search an address or choose a point on the map."
};
function locationErrorWords(code, apple = onAppleTouchDevice()) {
  if (code === 1) return apple ? LOCATION_WORDS.apple : LOCATION_WORDS[1];
  return LOCATION_WORDS[code] || LOCATION_WORDS.other;
}
// Try again leads the row, then the two routes that need no location
const TRY_LOCATION_AGAIN = {
  label: "Try again",
  run: () => retryLocation()
};
// while a request is pending, Stop looking ends it
const STOP_LOOKING = {
  label: "Stop looking",
  run: () => {
    endNearMeRequest();
    closePlacesPanel(false);
    if (nearMe) nearMe.focus();
  }
};
function locationActions() {
  return nearMeIntent ? [TRY_LOCATION_AGAIN, STOP_LOOKING, SEARCH_INSTEAD, CHOOSE_POINT] : [TRY_LOCATION_AGAIN, SEARCH_INSTEAD, CHOOSE_POINT];
}
// a refused or failed fix: a standing message in the sheet with ways on.
// only a refusal (1) ends a pending Near Me: after no position (2) or a
// timeout (3) the control's watch runs on, so the request stands, the sheet
// says it is still looking, and the next fix completes Near Me as a first
// fix does. a coarser position is also asked for once, and its answer goes
// the same way as a fix
function onLocationError(err) {
  clearLocationWait();
  const code = err && err.code;
  if (code !== 1 && nearMeIntent && locateWatching()) {
    syncNearMe();
    openPlacesPanel({ kind: "user", waiting: true, message: { text: locationErrorWords("waiting"), action: locationActions() } });
    askCoarseLocation();
    return;
  }
  if (code === 1) {
    nearMeRefused = true;
    endNearMeRequest();
  }
  nearMeIntent = false;
  syncNearMe();
  openPlacesPanel({
    kind: "view",
    message: { text: locationErrorWords(code), action: locationActions() }
  });
}
// one coarse request for each Near Me request: a network position answers
// where a precise one is slow to come indoors. like any fix it stays on this
// device and passes through the control, so the same rules apply to it
const COARSE_LOCATION = { enableHighAccuracy: false, timeout: 15000, maximumAge: 300000 };
function askCoarseLocation() {
  if (coarseLocationAsked || !(navigator && navigator.geolocation)) return;
  coarseLocationAsked = true;
  const token = nearMeToken;
  navigator.geolocation.getCurrentPosition((position) => {
    // a fix from the watch answered first, or the request has ended
    if (token !== nearMeToken || !nearMeIntent || !locateWatching()) return;
    if (typeof geolocate._onSuccess === "function") geolocate._onSuccess(position);
  }, (error) => {
    if (token !== nearMeToken || !nearMeIntent) return;
    const code = error && error.code;
    if (code === 1) {
      // a refusal ends the request and the precise watch with it
      nearMeRefused = true;
      endNearMeRequest();
    }
    // the watch may still answer: a fix then completes Near Me as before
    openPlacesPanel({ kind: code === 1 ? "view" : "user", waiting: code !== 1, message: { text: locationErrorWords(code), action: locationActions() } });
  }, COARSE_LOCATION);
}

// ---- reporting a missing place ---------------------------------------------
// the panel's "Report a missing place" asks for a press on the map; the pin
// lands there and its card offers the hand-off to the portal. the banner
// offers "Ask to join" before the press, since the hand-off needs an account
// the same route chooses a point to measure from when location is off
// ("point"): the press, or Enter at the centre, places the pin and the list
// measures from it; nothing is reported
let reportMode = false;
let reportPurpose = "report";
const reportBanner = document.getElementById("report-banner");
function reportBannerWords(purpose, coarse) {
  if (purpose === "point") {
    return coarse
      ? "Tap the map to choose a point."
      : "Click the map to choose a point, or move the map with the arrow keys and press Enter to place the pin at its centre.";
  }
  return coarse
    ? "Tap the map where the missing place is."
    : "Click the map where the missing place is, or move the map with the arrow keys and press Enter to drop the pin at its centre.";
}
function startReportMode(purpose = "report") {
  // recorded starts gives way to a report, as the other panels do, so the
  // map is there to be tapped
  if (timeState.on && typeof setTimeOn === "function") setTimeOn(false, null, { quiet: true });
  reportMode = true;
  reportPurpose = purpose === "point" ? "point" : "report";
  if (reportPurpose === "report") void loadExactRegions();
  if (reportBanner) {
    document.getElementById("report-banner-text").textContent = reportBannerWords(reportPurpose, COARSE_POINTER);
    const join = document.getElementById("report-join");
    const portal = reportPurpose === "report" ? contributePortalHref() : null;
    if (join) {
      join.hidden = !portal;
      if (portal) join.setAttribute("href", portal);
    }
    reportBanner.hidden = false;
    const cancel = document.getElementById("report-cancel");
    if (cancel) cancel.focus();
  }
  map.getCanvas().style.cursor = "crosshair";
}
function endReportMode() {
  reportMode = false;
  reportPurpose = "report";
  const wasFollowUp = reportFollowUp;
  reportFollowUp = false;
  // the pin stays a pin: its card takes back its directions
  if (wasFollowUp && IS_MOBILE && typeof refreshPinCard === "function") refreshPinCard();
  if (reportBanner) {
    reportBanner.hidden = true;
    reportBanner.classList.remove("is-follow-up");
  }
  const cancel = document.getElementById("report-cancel");
  if (cancel) cancel.textContent = "Cancel";
  map.getCanvas().style.cursor = "";
}
// after the pin drops the banner says what comes next, until Done, or the
// pin goes
let reportFollowUp = false;
function reportNextWords(coarse) {
  return coarse
    ? "Pin dropped. Drag to adjust, then sign in on its card."
    : "Pin dropped. Drag it, or move it with the arrow keys, to the exact spot; then choose “Sign in to report a place here” on its card.";
}
function endReportFollowUp() {
  if (reportFollowUp) endReportMode();
}
// the pin for a missing place, dropped where the press was or, from the
// keyboard, at the map's centre; a screen reader hears where it went
function dropReportPin(lngLat, how) {
  if (reportPurpose === "point") {
    choosePointPin(lngLat, how);
    return;
  }
  reportMode = false;
  map.getCanvas().style.cursor = "";
  setPin(lngLat, { quiet: true });
  if (reportBanner) {
    // the card is built knowing it is a report's, so a phone's card leaves
    // out the directions
    reportFollowUp = true;
    // the next step sits low, clear of the pin's card above the pin
    reportBanner.classList.add("is-follow-up");
    document.getElementById("report-banner-text").textContent = reportNextWords(COARSE_POINTER);
    const cancel = document.getElementById("report-cancel");
    if (cancel) cancel.textContent = "Done";
    reportBanner.hidden = false;
  }
  // the map moves the pin to just above the banner, so its card opens above
  // the pin with every control clear of the banner, and the pin stays in
  // sight to drag rather than under its own card
  {
    const safe = chromeSafeRect();
    const at = map.project(lngLat);
    const target = Math.max(safe.top + 60, safe.bottom - 24);
    if (Math.abs(at.y - target) > 4) map.panBy([0, at.y - target], { duration: 0 });
  }
  openPinCard();
  announce(how === "keys" ? "Pin dropped at the centre of the map. Its card is open; the next step is to sign in." : "Pin dropped. Its card is open; the next step is to sign in.");
}
// a point chosen in place of a location: the pin goes there and the list of
// places measures from it
function choosePointPin(lngLat, how) {
  endReportMode();
  setPin(lngLat, { quiet: true });
  // close enough in for the list to measure whole places, not a sample
  if (map.getZoom() < 13) map.jumpTo({ center: lngLat, zoom: 13 });
  openPlacesPanel({ kind: "pin" }, { focusHeading: true });
  announce(how === "keys" ? "Pin placed at the centre of the map. The list measures from it." : "Pin placed. The list measures from it.");
}
{
  const cancel = document.getElementById("report-cancel");
  if (cancel) cancel.addEventListener("click", endReportMode);
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && (reportMode || reportFollowUp) && !pinCard) endReportMode();
    // the arrow keys move the map under the centre where Enter drops the
    // pin; once the move ends a screen reader hears where that is
    if (reportMode && /^Arrow/.test(event.key)) {
      const on = document.activeElement;
      if (on === map.getCanvas()) {
        map.once("moveend", () => {
          if (!reportMode) return;
          if (pinMoveSayTimer) clearTimeout(pinMoveSayTimer);
          pinMoveSayTimer = setTimeout(() => announce(pinPlaceWords("Enter drops the pin at", map.getCenter())), 400);
        });
      }
    }
    // Enter with the map (or the banner's words) in focus drops the pin at
    // the centre; the banner's buttons keep their own Enter
    if (event.key === "Enter" && reportMode && !event.defaultPrevented) {
      const on = document.activeElement;
      const atMap = on === map.getCanvas() || (on && on.closest && on.closest(".maplibregl-canvas-container"));
      if (!atMap) return;
      event.preventDefault();
      dropReportPin(map.getCenter(), "keys");
    }
  });
}

// ---- places that could not load -----------------------------------------------
// a standing banner, with Retry, when the place tiles fail, the browser is
// offline, or the background map fails with no fallback left. the summary
// and the list say "Counts unavailable" then, never zero
const mapBanner = document.getElementById("map-banner");
const failedPlaceTiles = new Set();
let basemapErrors = 0;
function mapProblemMessage(kind) {
  if (kind === "offline") return "You appear to be offline. The map shows only the places this browser already holds; others may be missing. This is not an absence of places.";
  if (kind === "basemap") return "The background map could not load. The place dots that loaded still show.";
  return kind ? "Some or all places could not load here. This is not an absence of places." : "";
}
// after the chosen background map failed and the plainer one loaded: a
// notice, not a problem, so the counts and the list are untouched
const BASEMAP_FALLBACK_MESSAGE = "The chosen background map could not load, so a plainer one is showing. The places are not affected.";
let basemapFallbackShown = false;
function renderMapBanner() {
  if (!mapBanner) return;
  const notice = !placesLoadProblem && basemapFallbackShown;
  const text = placesLoadProblem ? mapProblemMessage(placesLoadProblem) : notice ? BASEMAP_FALLBACK_MESSAGE : "";
  document.getElementById("map-banner-text").textContent = text;
  mapBanner.setAttribute("role", notice ? "status" : "alert");
  mapBanner.classList.toggle("is-notice", notice);
  const retry = document.getElementById("map-banner-retry");
  if (retry) retry.textContent = notice ? "Try again" : "Retry";
  const dismiss = document.getElementById("map-banner-dismiss");
  if (dismiss) dismiss.hidden = !notice;
  mapBanner.hidden = !text;
}
function showBasemapFallback(on) {
  if (on && navigator.onLine === false) {
    setMapProblem("offline");
    return;
  }
  basemapFallbackShown = Boolean(on);
  renderMapBanner();
}
function setMapProblem(kind) {
  if (placesLoadProblem === kind) return;
  placesLoadProblem = kind;
  renderMapBanner();
  updateCounts();
  refreshPlacesPanel(true);
}
// true when a place tile in view failed with an error (not an empty tile),
// false when none did, null when the tile cache cannot be read
function placeTilesFailing() {
  try {
    let readable = false;
    for (const id of [SOURCES.places, SOURCES.overview]) {
      const cache = map.style && map.style.sourceCaches && map.style.sourceCaches[id];
      if (!cache || !cache._tiles) continue;
      readable = true;
      for (const tile of Object.values(cache._tiles)) {
        if (tile.state === "errored" && failedPlaceTiles.has(`${id}:${tile.tileID.key}`)) return true;
      }
    }
    return readable ? false : null;
  } catch (err) {
    return null;
  }
}
let problemTimer = null;
map.on("error", (e) => {
  const id = e && e.sourceId;
  const err = e && e.error;
  if (id === SOURCES.places || id === SOURCES.overview) {
    if (e.tile && e.tile.tileID) failedPlaceTiles.add(`${id}:${e.tile.tileID.key}`);
    if (problemTimer) clearTimeout(problemTimer);
    problemTimer = setTimeout(() => setMapProblem(navigator.onLine === false ? "offline" : "tiles"), 300);
    return;
  }
  if (id && Object.values(SOURCES).includes(id)) return;
  // the background map: only once the free fallback is the style in use, and
  // never for the chosen style's own failure that brought the fallback in
  if (activeBasemapId !== cartoStyle.id || (e && e.basemapFellBack)) return;
  if (String((err && err.url) || "").includes("api.maptiler.com")) return;
  const status = err && err.status;
  const failed = (Number.isFinite(status) && status >= 400 && status !== 404) || (err && /fetch|network/i.test(String(err.message || "")));
  if (!failed) return;
  basemapErrors += 1;
  if (!id || basemapErrors >= 3) {
    if (!placesLoadProblem) setMapProblem(navigator.onLine === false ? "offline" : "basemap");
  }
});
map.on("idle", () => {
  if (placesLoadProblem !== "tiles" && placesLoadProblem !== "offline") return;
  if (navigator.onLine === false) return;
  if (placeTilesFailing() === false) setMapProblem(null);
});
window.addEventListener("offline", () => setMapProblem("offline"));
// a page opened without a connection (from what this browser kept) says so
// at once, under the same banner
if (navigator.onLine === false) map.once("load", () => setMapProblem("offline"));
window.addEventListener("online", () => {
  if (placesLoadProblem === "offline") retryMapLoad();
});
function retryMapLoad() {
  const kind = placesLoadProblem;
  // the plainer map is showing: try the chosen one again
  if (!kind && basemapFallbackShown) {
    const chosen = basemapOptions.find((style) => style.id === basemapFellBackFrom);
    showBasemapFallback(false);
    if (retryAutomatic && basemapSelect?.querySelector('option[value="auto"]')) {
      basemapSelect.value = "auto";
      basemapSelect.dispatchEvent(new Event("change"));
      return;
    }
    if (chosen) {
      activeBasemapId = chosen.id;
      if (basemapSelect) {
        basemapSelect.value = chosen.id;
        basemapSelect.dispatchEvent(new Event("pow-style"));
      }
      maptilerFallbackDone = false;
      map.setStyle(chosen.style || chosen.url, basemapStyleOptions());
      watchBasemapStyle();
    }
    return;
  }
  failedPlaceTiles.clear();
  basemapErrors = 0;
  setMapProblem(null);
  if (kind === "basemap") {
    const current = basemapOptions.find((style) => style.id === activeBasemapId) || cartoStyle;
    map.setStyle(current.style || current.url, basemapStyleOptions());
    return;
  }
  [SOURCES.places, SOURCES.overview].forEach((id) => {
    const source = map.getSource(id);
    const tiles = source && source._options && source._options.tiles;
    if (source && typeof source.setTiles === "function" && Array.isArray(tiles)) source.setTiles(tiles.slice());
  });
}
{
  const retry = document.getElementById("map-banner-retry");
  if (retry) retry.addEventListener("click", retryMapLoad);
  const dismiss = document.getElementById("map-banner-dismiss");
  if (dismiss) dismiss.addEventListener("click", () => showBasemapFallback(false));
}

// ---- an area by name ----------------------------------------------------------
// the panel's area chooser lists the active level's areas whose name holds
// the typed text (a name that starts with it first); choosing one fits the map
// to it and opens its card
function censusAreaMatches(features, nameProp, query, limit = 8) {
  const q = searchFold(query);
  if (!q) return [];
  const seen = new Set();
  const found = [];
  (features || []).forEach((feature) => {
    const name = String(((feature && feature.properties) || {})[nameProp] || "").trim();
    const folded = searchFold(name);
    if (!name || seen.has(folded)) return;
    const holds = folded.includes(q);
    if (!holds && !nearMiss(query, name)) return;
    seen.add(folded);
    found.push({ name, feature, rank: holds ? (folded.startsWith(q) ? 0 : 1) : 2 });
  });
  found.sort((a, b) => a.rank - b.rank || a.name.localeCompare(b.name));
  return found.slice(0, limit);
}
// the [[west, south], [east, north]] box of a polygon or multipolygon
function geometryBounds(geometry) {
  let west = Infinity;
  let south = Infinity;
  let east = -Infinity;
  let north = -Infinity;
  const visit = (coords) => {
    if (typeof coords[0] === "number") {
      west = Math.min(west, coords[0]);
      east = Math.max(east, coords[0]);
      south = Math.min(south, coords[1]);
      north = Math.max(north, coords[1]);
      return;
    }
    coords.forEach(visit);
  };
  if (geometry && geometry.coordinates) visit(geometry.coordinates);
  return Number.isFinite(west) ? [[west, south], [east, north]] : null;
}
attachSuggestions({
  input: document.getElementById("census-area-input"),
  list: document.getElementById("census-area-list"),
  status: document.getElementById("census-area-status"),
  minChars: 2,
  debounceMs: 120,
  lookup: async (query) => {
    const store = censusActive();
    const def = censusLevelDef();
    if (!store || !store.geojson || !def) return { candidates: [] };
    const candidates = censusAreaMatches(store.geojson.features, def.nameProp, query)
      .map((m) => ({ kind: "area", label: m.name, detail: def.label, feature: m.feature }));
    return { candidates };
  },
  onChoose: (option) => {
    const input = document.getElementById("census-area-input");
    if (input) input.value = "";
    const bounds = geometryBounds(option.feature.geometry);
    if (!bounds) return;
    const centre = { lng: (bounds[0][0] + bounds[1][0]) / 2, lat: (bounds[0][1] + bounds[1][1]) / 2 };
    const open = () => {
      // the card opens at a point inside the area where the map can find one
      const at = map.project([centre.lng, centre.lat]);
      const hit = featuresAt(at, [CENSUS.fill]).find((f) => {
        const def = censusLevelDef();
        return def && f.properties[def.nameProp] === option.label;
      });
      // focus goes to the card's heading; escape brings it back to the finder,
      // or, on a phone where the panel has folded, to "Select an area"
      const finder = document.getElementById("census-area-input");
      const back = finder && finder.getClientRects().length && !IS_MOBILE ? finder : document.getElementById("census-select-area");
      openCensusPopup(hit || option.feature, centre, { focus: true, opener: back });
    };
    let opened = false;
    const once = () => {
      if (opened) return;
      opened = true;
      open();
    };
    map.once("moveend", once);
    map.fitBounds(bounds, { padding: chromePadding(), maxZoom: 13, duration: prefersReducedMotion() ? 0 : 500 });
    setTimeout(once, prefersReducedMotion() ? 300 : 1000);
  }
});

// ---- two areas side by side ---------------------------------------------------
// "Compare with…" on an area's card pins that area; the second is chosen by
// name or by a tap on the map. the two show the chosen measure in every
// census year (or pair of years, for a change), with bars on one scale, the
// mapped places in each and the source. the pair is written in the address
// (compare=<code>~<code>), so a link reopens it
// a share's words: a positive share under 0.05 per cent reads "<0.05%"
// rather than a rounded zero
function shareText(value, percent, format) {
  if (!Number.isFinite(value)) return null;
  if (percent && value > 0 && value < 0.05) return "<0.05%";
  return format(value);
}
// the rows of a comparison: one per year, or one per pair of years for a
// change measure (its first year has no earlier census). points are [[year,
// value or null], ...] for each area; widths share one scale
// basisFor(year), when given, is the census basis of that year's rows
// (censusBasisKey of either area): a year on another basis than the one
// before it is labelled "Different census basis", and a change across the
// two has no value or bar
function compareLines(years, pointsA, pointsB, { change = false, percent = false, format = (v) => String(v), missing = "Not tabulated", noteFor = null, basisFor = null } = {}) {
  const sorted = [...(years || [])].sort((x, y) => x - y);
  const valueAt = (points, year) => {
    const hit = (points || []).find((p) => p[0] === year);
    return hit && Number.isFinite(hit[1]) ? hit[1] : null;
  };
  const rows = sorted
    .map((year, i) => ({ year, label: change ? (i > 0 ? `${sorted[i - 1]} to ${year}` : null) : String(year) }))
    .filter((row) => row.label)
    .map((row) => ({ ...row, a: valueAt(pointsA, row.year), b: valueAt(pointsB, row.year) }));
  // a change reads in words: "up 2.1 points", "down 5.8 points", "no change"
  const changeWords = (v) => {
    if (v === 0) return "no change";
    const size = shareText(Math.abs(v), false, format).replace(/^[+−-]/, "").replace(/\s*pts?$/, "");
    return `${v > 0 ? "up" : "down"} ${size}${percent ? " points" : ""}`;
  };
  const largest = Math.max(0, ...rows.flatMap((row) => [row.a, row.b]).filter(Number.isFinite).map(Math.abs)) || 1;
  const side = (v) => ({
    value: v,
    text: Number.isFinite(v) ? (change ? changeWords(v) : shareText(v, percent, format)) : missing,
    width: Number.isFinite(v) && v !== 0 ? Math.max(2, Math.round(100 * Math.abs(v) / largest)) : 0,
    down: Number.isFinite(v) && v < 0
  });
  const broken = (year) => {
    if (!basisFor) return false;
    const i = sorted.indexOf(year);
    return i > 0 && basisFor(sorted[i - 1]) !== basisFor(year);
  };
  const across = { value: null, text: "Different census basis", width: 0, down: false };
  return rows.map((row) => {
    const note = noteFor ? noteFor(row.year) || "" : "";
    if (!broken(row.year)) return { year: row.year, label: row.label, note, a: side(row.a), b: side(row.b) };
    // a change across two census bases is not drawn; a share keeps its value
    if (change) return { year: row.year, label: row.label, note, a: across, b: across };
    return { year: row.year, label: row.label, note: note ? `${note} · Different census basis` : "Different census basis", a: side(row.a), b: side(row.b) };
  });
}
// whether a point [lng, lat] lies inside a polygon or multipolygon geometry
// (even-odd rule, so a hole is outside)
function pointInGeometry(point, geometry) {
  if (!geometry || !Array.isArray(point)) return false;
  const polygons = geometry.type === "Polygon" ? [geometry.coordinates] : geometry.type === "MultiPolygon" ? geometry.coordinates : [];
  const [x, y] = point;
  return polygons.some((rings) => {
    let inside = false;
    (rings || []).forEach((ring) => {
      for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const [xi, yi] = ring[i];
        const [xj, yj] = ring[j];
        if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
      }
    });
    return inside;
  });
}
// the census area a point falls in, or null
function censusAreaAtPoint(features, point) {
  return (features || []).find((f) => f && pointInGeometry(point, f.geometry)) || null;
}
// a ready comparison for the first-visit card: the two most populous areas
// at the latest census (the name breaks a tie), so a country opens on its two
// largest places (Vanuatu: Shefa and Sanma); null with fewer than two
function readyComparePair(rows, codeProp = "area_code", nameProp = "area_name") {
  const usable = (rows || []).filter((r) => r && r[codeProp] !== undefined && Number.isFinite(r.population_total) && Number.isFinite(r.year));
  if (!usable.length) return null;
  const latest = Math.max(...usable.map((r) => r.year));
  const best = new Map();
  usable.filter((r) => r.year === latest).forEach((r) => {
    if (!best.has(r[codeProp])) best.set(r[codeProp], { code: r[codeProp], name: r[nameProp] || String(r[codeProp]), count: r.population_total });
  });
  const ranked = [...best.values()].sort((a, b) => b.count - a.count || String(a.name).localeCompare(String(b.name)));
  return ranked.length >= 2 ? [ranked[0], ranked[1]] : null;
}
// a census year's note beside it, from the area rows' own record of what
// the census counted: the population it counted when that was narrower than
// everyone (Vanuatu's 1967 census counted adherents aged 15 and over), and
// rows that carry island values
function compareYearNote(rows) {
  for (const row of rows || []) {
    if (!row) continue;
    const basis = String(row.population_total_basis || "");
    const aged = /aged (\d+)\s*(\+|and over)/i.exec(basis);
    if (aged) return `aged ${aged[1]}+`;
    if (/island/i.test(String(row.quality_flag || ""))) return "island values";
  }
  return "";
}
// the address value for a pair of area codes, as written in the fragment,
// and back from the fragment's (once decoded) value. each code is escaped,
// "~" too, and the whole escaped again, since the fragment reader decodes once
function compareAddressValue(codeA, codeB) {
  if (codeA === undefined || codeA === null || codeA === "") return null;
  const joined = [codeA, codeB].filter((c) => c !== undefined && c !== null && c !== "")
    .map((c) => encodeURIComponent(String(c)).replace(/~/g, "%7E")).join("~");
  return encodeURIComponent(joined);
}
function parseCompareAddress(value) {
  if (!value) return null;
  const parts = String(value).split("~").map((part) => {
    try { return decodeURIComponent(part); } catch (err) { return ""; }
  }).filter(Boolean);
  return parts.length ? { a: parts[0], b: parts[1] || null } : null;
}
// a phone's comparison: one row per census year with both areas' values side
// by side, so a year is read across, not by scrolling between two lists
function compareTableHtml(nameA, nameB, lines, placesA, placesB) {
  const cell = (c) => `<td><span class="compare-value${Number.isFinite(c.value) ? "" : " compare-missing"}">${escText(c.text)}</span>` +
    `<span class="compare-track" aria-hidden="true">${c.width ? `<span class="compare-bar${c.down ? " down" : ""}" style="width:${c.width}%"></span>` : ""}</span></td>`;
  return `<table class="compare-table"><thead><tr><th scope="col"><span class="sr-only">Census</span></th><th scope="col" dir="auto">${escText(nameA)}</th><th scope="col" dir="auto">${escText(nameB)}</th></tr></thead><tbody>` +
    lines.map((line) => `<tr><th scope="row">${escText(line.label)}${line.note ? `<span class="compare-year-note">${escText(line.note)}</span>` : ""}</th>${cell(line.a)}${cell(line.b)}</tr>`).join("") +
    `</tbody></table>` +
    (placesA || placesB ? `<p class="compare-places"><strong dir="auto">${escText(nameA)}</strong>: ${escText(placesA || "no count")}. <strong dir="auto">${escText(nameB)}</strong>: ${escText(placesB || "no count")}.</p>` : "");
}
// one column of the comparison: the area's name, its rows, its mapped places
function compareColumnHtml(name, lines, side, placeWords) {
  return `<div class="compare-col"><h3 dir="auto">${escText(name)}</h3><ul class="compare-rows">` +
    lines.map((line) => {
      const cell = line[side];
      const bar = cell.width ? `<span class="compare-bar${cell.down ? " down" : ""}" style="width:${cell.width}%"></span>` : "";
      const note = line.note ? ` <span class="compare-year-note">${escText(line.note)}</span>` : "";
      return `<li><span class="compare-year">${escText(line.label)}${note}</span><span class="compare-value${Number.isFinite(cell.value) ? "" : " compare-missing"}">${escText(cell.text)}</span><span class="compare-track" aria-hidden="true">${bar}</span></li>`;
    }).join("") +
    `</ul>${placeWords ? `<p class="compare-places">${escText(placeWords)}</p>` : ""}</div>`;
}
function areaPickBar() {
  let bar = document.getElementById("area-pick-bar");
  if (!bar) {
    bar = document.createElement("div");
    bar.id = "area-pick-bar";
    bar.className = "area-pick-bar";
    bar.setAttribute("role", "status");
    bar.innerHTML = '<span class="area-pick-words"></span><button type="button" class="area-pick-cancel">Cancel</button>';
    (document.getElementById("region-root") || document.body).appendChild(bar);
    bar.querySelector(".area-pick-cancel").addEventListener("click", () => endAreaPick(true));
  }
  return bar;
}
function startAreaPick(purpose, words) {
  areaPick = purpose;
  const bar = areaPickBar();
  bar.querySelector(".area-pick-words").textContent = words;
  bar.hidden = false;
  document.body.classList.add("area-picking");
  // a phone's sheet covers the map it is to be tapped on
  const sheet = document.getElementById("census-compare");
  if (IS_MOBILE && sheet) sheet.hidden = true;
}
function endAreaPick(cancelled) {
  const purpose = areaPick;
  areaPick = null;
  const bar = document.getElementById("area-pick-bar");
  if (bar) bar.hidden = true;
  document.body.classList.remove("area-picking");
  if (cancelled && purpose === "open" && IS_MOBILE && censusPanel) {
    // back to the panel the visitor came from
    censusPanelOpen = true;
    syncCensusPanel();
  }
  // a desktop chooses the second area with the sheet beside the map, so
  // Cancel there ends the comparison; a phone goes back to the sheet
  if (cancelled && purpose === "compare") {
    if (IS_MOBILE) renderCompare();
    else endCompare();
  }
}
// the area under a press while choosing: the second area of a comparison,
// or the area the census panel's "Choose on map" asked for
function pickAreaAt(e) {
  const area = featuresAt(e.point, [CENSUS.fill])[0];
  if (!area) {
    showClickHint("Tap inside an area, or press Cancel", { durationMs: 2000 });
    return;
  }
  const purpose = areaPick;
  endAreaPick(false);
  if (purpose === "compare") {
    const def = censusLevelDef();
    setCompareSecond({ code: area.properties[def.codeProp], name: area.properties[def.nameProp] });
  } else {
    openCensusPopup(area, e.lngLat);
  }
}
// a comparison of census areas is open and waiting for its second area
function choosingSecondArea() {
  return Boolean(HAS_CENSUS && compareState.a && !compareState.b && censusState.enabled && !censusLayerOff());
}
// a press on the map while the map chooses an area, not a place
function mapTapChoosesArea() {
  return Boolean(areaPick || reportMode || choosingSecondArea());
}
// one press does one thing: the press that chose an area (or dropped a pin)
// is marked, so the layers' own handlers, which run after the choosing has
// ended, open no card for it
function markTapTaken(e) {
  if (e && e.originalEvent) e.originalEvent.powTapTaken = true;
}
function mapTapTaken(e) {
  return mapTapChoosesArea() || Boolean(e && e.originalEvent && e.originalEvent.powTapTaken);
}
function chooseSecondAreaAt(e) {
  const area = featuresAt(e.point, [CENSUS.fill])[0];
  const def = censusLevelDef();
  if (!area || !def) {
    showClickHint("Tap inside an area to compare it", { durationMs: 2000 });
    return;
  }
  const code = area.properties[def.codeProp];
  if (String(code) === String(compareState.a.code)) {
    showClickHint(`Tap another area to compare with ${compareState.a.name}`, { durationMs: 2000 });
    return;
  }
  setCompareSecond({ code, name: area.properties[def.nameProp] });
}
function compareSheet() {
  let sheet = document.getElementById("census-compare");
  if (!sheet) {
    sheet = document.createElement("section");
    sheet.id = "census-compare";
    sheet.className = "shell-sheet census-compare";
    sheet.setAttribute("role", "region");
    sheet.setAttribute("aria-labelledby", "compare-heading");
    // escape closes the comparison, and focus goes back to what opened it
    sheet.addEventListener("keydown", (event) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      const list = sheet.querySelector("#compare-list");
      if (list && !list.hidden) return;
      event.preventDefault();
      closeCompareAndReturn();
    });
    sheet.hidden = true;
    (document.getElementById("region-root") || document.body).appendChild(sheet);
    sheet.addEventListener("click", (event) => {
      const button = event.target instanceof Element ? event.target.closest("button[data-compare]") : null;
      if (!button) return;
      const act = button.dataset.compare;
      if (act === "unpin") closeCompareAndReturn();
      else if (act === "change") {
        compareState.b = null;
        writeHashParam("compare", compareAddressValue(compareState.a.code));
        renderCompare();
      } else if (act === "map") startAreaPick("compare", `Tap an area to compare with ${compareState.a.name}`);
    });
  }
  return sheet;
}
let compareReturn = null;
function closeCompareAndReturn() {
  const back = compareReturn && document.contains(compareReturn) && compareReturn.offsetParent !== null ? compareReturn : null;
  compareReturn = null;
  endCompare();
  const toggle = document.getElementById("census-toggle");
  if (back) back.focus({ preventScroll: true });
  else if (toggle && toggle.offsetParent !== null) toggle.focus({ preventScroll: true });
  else if (map && map.getCanvas) map.getCanvas().focus({ preventScroll: true });
}
function startCompare(area, opener = null) {
  if (!area || area.code === undefined) return;
  const active = document.activeElement;
  compareReturn = opener || (active && active !== document.body && !active.closest(".maplibregl-popup") ? active : null);
  compareState = { a: area, b: null, level: censusState.level };
  writeHashParam("compare", compareAddressValue(area.code));
  foldCensusOnPhone();
  renderCompare({ focus: true });
}
function setCompareSecond(area) {
  if (!compareState.a || !area) return;
  if (areaPick === "compare") endAreaPick(false);
  compareState.b = area;
  writeHashParam("compare", compareAddressValue(compareState.a.code, area.code));
  renderCompare({ focus: true });
}
function endCompare() {
  compareState = { a: null, b: null, level: null };
  if (areaPick === "compare") endAreaPick(false);
  writeHashParam("compare", null);
  const sheet = document.getElementById("census-compare");
  if (sheet) sheet.hidden = true;
  document.body.classList.remove("compare-open");
}
// the comparison for the measure and level now chosen; a level change leaves
// the codes meaningless, so the comparison ends
function renderCompare(opts = {}) {
  if (!compareState.a) return;
  // a comparison on screen answers any offer to start one
  const staleOffer = document.getElementById("compare-offer");
  if (staleOffer) staleOffer.remove();
  const store = censusActive();
  const def = censusLevelDef();
  if (!store || !def || !censusState.enabled || compareState.level !== censusState.level) { endCompare(); return; }
  const sheet = compareSheet();
  const metric = censusState.metric;
  const measure = CENSUS_METRICS[metric];
  const change = isChangeMetric(metric);
  const percent = metric === "religious_change" || /_percent$/.test(metric);
  const head = `<div class="sheet-head"><div class="sheet-titles"><h2 id="compare-heading" tabindex="-1">Compare areas</h2>` +
    `<p class="compare-sub">${escText(measure ? measure.label : metric)}${change ? ", change between censuses" : ""} · ${escText(def.label)}</p></div>` +
    `<button type="button" class="panel-close" data-compare="unpin" aria-label="Unpin ${escText(compareState.a.name)} and close the comparison"><span aria-hidden="true">×</span></button></div>`;
  let body;
  if (!compareState.b) {
    body = `<div class="compare-choose"><p><strong dir="auto">${escText(compareState.a.name)}</strong> is pinned. Choose a second area: type its name, or tap it on the map.</p>` +
      `<label for="compare-input" class="sr-only">Second area</label>` +
      `<input id="compare-input" type="text" role="combobox" aria-autocomplete="list" aria-expanded="false" aria-controls="compare-list" autocomplete="off" spellcheck="false" placeholder="Type an area name">` +
      `<ul id="compare-list" class="suggest-list" role="listbox" aria-label="Areas" hidden></ul>` +
      `<p id="compare-status" class="sr-only" role="status" aria-live="polite"></p>` +
      `<div class="compare-actions"><button type="button" data-compare="map">Choose on map</button><button type="button" data-compare="unpin">Unpin</button></div></div>`;
  } else {
    const points = (code) => store.years.map((year) => [year, storeValue(store, code, year, metric)]);
    const noteFor = (year) => compareYearNote([compareState.a.code, compareState.b.code].map((code) => store.byAreaYear.get(`${code}|${year}`)));
    const basisFor = (year) => [compareState.a.code, compareState.b.code].map((code) => censusBasisKey(store.byAreaYear.get(`${code}|${year}`))).join("|");
    const lines = compareLines(store.years, points(compareState.a.code), points(compareState.b.code), { change, percent, noteFor, basisFor, format: (v) => (measure && measure.format ? measure.format(v) : String(v)) });
    // the mapped totals come from the place snapshot, not the census: each
    // says which
    const snapshot = PLACE_SNAPSHOT ? ` (OpenStreetMap snapshot, ${PLACE_SNAPSHOT.words})` : " (OpenStreetMap)";
    const placesOf = (code) => {
      const row = store.byAreaYear.get(`${code}|${censusState.year}`) ||
        store.years.map((year) => store.byAreaYear.get(`${code}|${year}`)).find((r) => r && Number.isFinite(r.place_count));
      return row && Number.isFinite(row.place_count) ? `${Number(row.place_count).toLocaleString("en-NZ")} mapped ${Number(row.place_count) === 1 ? "place" : "places"} of worship${snapshot}` : "";
    };
    body = `<div class="compare-body">` +
      (IS_MOBILE
        ? compareTableHtml(compareState.a.name, compareState.b.name, lines, placesOf(compareState.a.code), placesOf(compareState.b.code))
        : `<div class="compare-cols">` +
          compareColumnHtml(compareState.a.name, lines, "a", placesOf(compareState.a.code)) +
          compareColumnHtml(compareState.b.name, lines, "b", placesOf(compareState.b.code)) +
          `</div>`) +
      (RC.censusChangeNote && change ? `<p class="compare-note">${escText(RC.censusChangeNote)}</p>` : "") +
      `<p class="compare-note">Bars share one scale${change ? "; a bar in the other colour is a fall" : ""}. ${def.credit || ""}</p>` +
      `<div class="compare-actions"><button type="button" data-compare="change">Change second area</button><button type="button" data-compare="unpin">Unpin ${escText(compareState.a.name)}</button></div></div>`;
  }
  sheet.innerHTML = head + body;
  // opening the comparison: the other dark panels give way
  if (!document.body.classList.contains("compare-open")) claimPanelSide("compare");
  sheet.hidden = false;
  document.body.classList.add("compare-open");
  if (!compareState.b) {
    attachSuggestions({
      input: sheet.querySelector("#compare-input"),
      list: sheet.querySelector("#compare-list"),
      status: sheet.querySelector("#compare-status"),
      minChars: 2,
      debounceMs: 120,
      lookup: async (query) => ({
        candidates: censusAreaMatches(store.geojson.features, def.nameProp, query)
          .filter((m) => String(m.feature.properties[def.codeProp]) !== String(compareState.a.code))
          .map((m) => ({ kind: "area", label: m.name, detail: def.label, feature: m.feature }))
      }),
      onChoose: (option) => setCompareSecond({ code: option.feature.properties[def.codeProp], name: option.label })
    });
    // on a desktop the map is beside the sheet: a click on an area chooses
    // the second without a further step
    if (!IS_MOBILE) startAreaPick("compare", `Click an area to compare with ${compareState.a.name}`);
  }
  if (opts.focus) {
    // focus goes to the heading, as for every dark panel; the area finder
    // is the next stop
    const target = sheet.querySelector("#compare-heading");
    if (target) target.focus({ preventScroll: true });
  }
}
// the area card's way into a comparison: with an area pinned, this area
// becomes the second; otherwise it is pinned
function compareButtonHtml(code, name) {
  if (code === undefined || code === null) return "";
  const pinned = compareState.a && String(compareState.a.code) !== String(code) ? compareState.a.name : null;
  return `<div class="census-card-actions"><button type="button" class="census-compare-start">${pinned ? `Compare with ${escText(pinned)}` : "Compare with…"}</button></div>`;
}
// a link with area=<level>:<code> (from the global map's search) opens that
// census area's card once the census areas have loaded
function parseAreaAddress(value) {
  const m = String(value || "").match(/^([a-z][a-z0-9_]*):(.+)$/);
  return m ? { level: m[1], code: m[2] } : null;
}
async function restoreAreaFromAddress() {
  const wanted = parseAreaAddress(readHashParam("area"));
  if (!wanted) return;
  writeHashParam("area", null);
  if (!CENSUS_LEVELS[wanted.level]) return;
  if (wanted.level !== censusState.level) await setCensusLevel(wanted.level);
  const store = censusActive();
  const def = censusLevelDef();
  if (!store || !store.geojson || !def) return;
  const feature = store.geojson.features.find((f) => String(f.properties[def.codeProp]) === String(wanted.code));
  if (!feature) return;
  hideOnboard(true);
  chooseSearchCandidate({ kind: "census-area", label: feature.properties[def.nameProp], feature, code: wanted.code });
}
// a link with compare= reopens the pair once the census areas have loaded
function restoreCompareFromAddress() {
  const wanted = parseCompareAddress(readHashParam("compare"));
  const store = censusActive();
  const def = censusLevelDef();
  if (!wanted || !store || !store.geojson || !def) return;
  const named = (code) => {
    const hit = store.geojson.features.find((f) => String(f.properties[def.codeProp]) === String(code));
    return hit ? { code: hit.properties[def.codeProp], name: hit.properties[def.nameProp] } : null;
  };
  const a = named(wanted.a);
  if (!a) { writeHashParam("compare", null); return; }
  compareState = { a, b: wanted.b ? named(wanted.b) : null, level: censusState.level };
  renderCompare();
}
// the ready comparison's words: the measure, then the two areas
function readyCompareLabel(measure, nameA, nameB) {
  const what = String(measure || "").replace(/\s*(\([^)]*\)|%)\s*$/, "").trim();
  return what ? `${what} in ${nameA} and ${nameB}` : `Compare ${nameA} and ${nameB}`;
}
// the first-visit card's ready comparison: the census on, the pair compared
// (the rows carry area_code and area_name whatever the boundary file calls
// them, and the comparison keys its rows by area_code)
function readyCompareFromStore() {
  const store = censusActive();
  if (!store || !store.byAreaYear) return null;
  return readyComparePair([...store.byAreaYear.values()]);
}
function openReadyCompare() {
  Promise.resolve(censusState.enabled ? null : setCensusEnabled(true)).catch(() => {}).finally(() => {
    const pair = readyCompareFromStore();
    // without a ready pair the census panel opens with focus in its area
    // finder, where the first area is chosen
    if (!pair) {
      openCensusStart();
      const input = document.getElementById("census-area-input");
      if (input) setTimeout(() => input.focus({ preventScroll: true }), 0);
      return;
    }
    compareState = { a: { code: pair[0].code, name: pair[0].name }, b: null, level: censusState.level };
    compareReturn = null;
    // the comparison takes the list's place, as it does from the offer
    if (placesIsOpen()) closePlacesPanel(false);
    foldCensusOnPhone();
    setCompareSecond({ code: pair[1].code, name: pair[1].name });
  });
}
// the start's label names the pair once the census areas have loaded
function nameReadyCompare() {
  const button = document.querySelector(".onboard-start-compare");
  const pair = button ? readyCompareFromStore() : null;
  // the start names the measure it compares: "Customary beliefs in Shefa and Sanma"
  const measure = CENSUS_METRICS[censusState.metric];
  if (pair) button.textContent = readyCompareLabel(measure ? measure.label : "", pair[0].name, pair[1].name);
}
// after a search for a town or district on a country page, the census area
// it falls in can be compared at once
function offerCompareAt(point, known = null) {
  const old = document.getElementById("compare-offer");
  if (old) old.remove();
  if (!HAS_CENSUS || !censusState.enabled || compareState.a) return;
  const store = censusActive();
  const def = censusLevelDef();
  const area = known || !point || !store || !store.geojson || !def ? null : censusAreaAtPoint(store.geojson.features, point);
  if (!known && !area) return;
  const target = known || { code: area.properties[def.codeProp], name: area.properties[def.nameProp] };
  const offer = document.createElement("div");
  offer.id = "compare-offer";
  offer.className = "shell-pill compare-offer";
  offer.setAttribute("role", "region");
  offer.setAttribute("aria-label", "Compare this area");
  offer.innerHTML = `<button type="button" class="compare-offer-go">Compare ${escText(target.name)} with…</button>` +
    `<button type="button" class="compare-offer-close" aria-label="Dismiss"><span aria-hidden="true">×</span></button>`;
  (document.querySelector(".map-chrome") || document.body).appendChild(offer);
  offer.querySelector(".compare-offer-go").addEventListener("click", () => {
    offer.remove();
    if (placesIsOpen()) closePlacesPanel(false);
    startCompare(target, document.getElementById("census-toggle"));
  });
  offer.querySelector(".compare-offer-close").addEventListener("click", () => offer.remove());
  // the next move by hand answers it, and so does a view that has left the
  // area once the search's own move has ended
  map.once("dragstart", () => offer.remove());
  map.once("idle", () => {
    const leftArea = () => {
      if (!offer.isConnected) { map.off("moveend", leftArea); return; }
      const now = censusActive();
      const nowDef = censusLevelDef();
      const c = map.getCenter();
      const here = now && now.geojson && nowDef ? censusAreaAtPoint(now.geojson.features, [c.lng, c.lat]) : null;
      if (!here || String(here.properties[nowDef.codeProp]) !== String(target.code)) {
        offer.remove();
        map.off("moveend", leftArea);
      }
    };
    map.on("moveend", leftArea);
  });
}
// the census panel's "Choose on map": on a phone the panel covers the map,
// so it folds, and the next tap on an area opens that area's card
{
  const pick = document.getElementById("census-area-pick");
  if (pick) pick.addEventListener("click", () => {
    if (IS_MOBILE && censusPanel) {
      censusPanelOpen = false;
      syncCensusPanel();
    }
    startAreaPick("open", "Tap an area to open its card");
  });
}

// ---- recorded starts -------------------------------------------------------
// from city zoom, a decade slider over the start dates the drawn places carry
// in openstreetmap: places with a recorded start by the decade's end show as
// usual, later ones are empty rings and undated ones are muted and counted. it is off
// by default, labelled as recorded start dates rather than a history, and
// one control leaves it. the summary and the list follow the decade
const TIME_MIN_ZOOM = 11;
const TIME_UNDATED_OPACITY = 0.35;
const TIME_LATER_OPACITY = 0;
const TIME_LATER_RING = 1;
const TIME_STEP_MS = 1400;
// a tile's start_date as a year: its first four characters as a number, the
// rule the map's own expression applies; null where they are not one
function tileStartYear(value) {
  const head = String(value === undefined || value === null ? "" : value).slice(0, 4);
  const year = Number(head);
  return head.trim() !== "" && Number.isFinite(year) && year > 0 ? year : null;
}
// the same year inside the map's paint (0 for none)
const TILE_START_YEAR = ["to-number", ["slice", ["to-string", ["coalesce", ["get", "start_date"], ""]], 0, 4], 0];
// each dot's opacity against the decade's last year: undated muted, later
// drawn as a hollow outline (no fill, a ring in its own colour), since a
// faint fill vanished on the light basemap
function timeOpacityFactor(endYear, later = TIME_LATER_OPACITY) {
  return ["case",
    ["<=", TILE_START_YEAR, 0], TIME_UNDATED_OPACITY,
    ["<=", TILE_START_YEAR, endYear], 1,
    later];
}
// true for a place recorded as started after the decade's last year
function timeLaterCondition(endYear) {
  return [">", TILE_START_YEAR, endYear];
}
// the decades from the earliest recorded start to this year's
function decadeRange(years, thisYear) {
  const dated = (years || []).filter((y) => Number.isFinite(y) && y > 0 && y <= thisYear);
  if (!dated.length) return [];
  const first = Math.floor(Math.min(...dated) / 10) * 10;
  const last = Math.floor(thisYear / 10) * 10;
  const out = [];
  for (let d = first; d <= last; d += 10) out.push(d);
  return out;
}
// the last year a decade covers, never past this year
function decadeEndYear(decade, thisYear) {
  return Math.min(decade + 9, thisYear);
}
// the count under "Recorded starts", in two figures: the places drawn with a
// recorded start by the decade's end, and the rest drawn (later or undated)
function timeTwoFigures(started, drawn, end) {
  const a = Math.max(0, Number(started) || 0);
  const rest = Math.max(0, (Number(drawn) || 0) - a);
  return `${a.toLocaleString("en-NZ")} started by ${end} · ${rest.toLocaleString("en-NZ")} later or undated`;
}
// the summary's figures while the control is open: two figures for a past
// decade, and at present every place with the count that has no start
function timeFiguresLine(s, total) {
  if (s.timePresent) {
    const drawn = Number(s.timeDrawn) || 0;
    const undated = Number(s.timeUndated) || 0;
    return `${drawn.toLocaleString("en-NZ")} ${drawn === 1 ? "place" : "places"} · ${undated.toLocaleString("en-NZ")} with no recorded start`;
  }
  return timeTwoFigures(s.timeStarted ?? total, s.timeDrawn, s.timeEnd);
}
function timeCountLine(undated, total) {
  const n = Number(undated) || 0;
  const t = Number(total) || 0;
  return `${n.toLocaleString("en-NZ")} of ${t.toLocaleString("en-NZ")} ${t === 1 ? "place" : "places"} in view ${n === 1 ? "has" : "have"} no recorded start`;
}
function startedBy(props, endYear) {
  const year = tileStartYear((props || {}).start_date);
  return year !== null && endYear !== null && year <= endYear;
}
function timeEndYear() {
  return timeState.on && Number.isFinite(timeState.decade) ? decadeEndYear(timeState.decade, new Date().getFullYear()) : null;
}
function timeOpacityFactorNow() {
  const end = timeEndYear();
  // at present every place is listed, so every dot is drawn in full
  return end === null || timeAtPresent(end) ? null : timeOpacityFactor(end);
}
// the summary's part: the drawn places started by the decade, the undated
// count and the number drawn, or null when the control is off
function timeSummaryPart(features, mode, zoom) {
  const end = timeEndYear();
  if (end === null || mode !== "all" || zoom < 6) return null;
  const present = timeAtPresent(end);
  const seen = new Set();
  let drawn = 0;
  let undated = 0;
  let started = 0;
  const kept = [];
  features.forEach((f) => {
    if (f.layer && f.layer.id !== LAYERS.places) { kept.push(f); return; }
    const props = f.properties || {};
    const coords = f.geometry && f.geometry.type === "Point" ? f.geometry.coordinates : [0, 0];
    const key = placeListKey(props, coords);
    if (!seen.has(key)) {
      seen.add(key);
      drawn += 1;
      if (tileStartYear(props.start_date) === null) undated += 1;
      if (startedBy(props, end)) started += 1;
    }
    if (present || startedBy(props, end)) kept.push(f);
  });
  return { features: kept, end, undated, drawn, started, present };
}
function timeDrawnYears() {
  if (!map.getLayer(LAYERS.places)) return [];
  return map.queryRenderedFeatures({ layers: [LAYERS.places] })
    .map((f) => tileStartYear((f.properties || {}).start_date))
    .filter((y) => y !== null);
}
function timeRoot() {
  let root = document.getElementById("time-control");
  if (!root) {
    root = document.createElement("div");
    root.id = "time-control";
    root.className = "time-control";
    root.innerHTML =
      '<button type="button" id="time-open" class="shell-pill time-open" aria-expanded="false" aria-controls="time-panel" hidden>Recorded starts</button>' +
      '<section id="time-panel" class="time-panel" role="region" aria-labelledby="time-title" hidden>' +
      '<div class="time-head"><h2 id="time-title">Recorded starts</h2>' +
      '<button type="button" id="time-close" class="panel-close" aria-label="Leave recorded starts"><span aria-hidden="true">×</span></button></div>' +
      '<p id="time-value" class="time-value" aria-live="polite"></p>' +
      // recorded starts by decade, a bar each, above the slider; a tap lists
      // that decade's places (the button under the slider does the same by key)
      '<div id="time-bars" class="time-bars" aria-hidden="true"></div>' +
      '<div class="time-row"><button type="button" id="time-play" class="time-play" aria-label="Play through the decades"><span aria-hidden="true">▶</span></button>' +
      '<input id="time-slider" type="range" min="0" max="0" step="1" value="0" aria-labelledby="time-title"></div>' +
      '<div class="time-ends" aria-hidden="true"><span id="time-first"></span><span id="time-last"></span></div>' +
      '<p id="time-count" class="time-count"></p>' +
      '<button type="button" id="time-list" class="counts-link time-list" hidden></button>' +
      '<button type="button" id="time-next" class="counts-link time-next">Next decade with new places</button>' +
      '<div id="time-ended" class="time-ended" hidden><p id="time-ended-line" role="status"></p><span class="time-ended-actions"><span id="time-ended-list" class="time-ended-lists"></span><button type="button" id="time-ended-place" class="counts-link"></button></span></div>' +
      '<p class="time-note">Start dates as recorded in OpenStreetMap, not a history of the places: a place with no recorded start is muted, and one recorded later is an empty ring.</p>' +
      '</section>';
    (document.getElementById("region-root") || document.body).appendChild(root);
    root.querySelector("#time-open").addEventListener("click", () => setTimeOn(true));
    root.querySelector("#time-close").addEventListener("click", () => setTimeOn(false));
    root.querySelector("#time-next").addEventListener("click", () => {
      const next = nextDecadeWithStarts(timeDrawnYears(), timeState.decade, timeState.decades);
      if (timeState.playing) setTimePlaying(false);
      if (next !== null) setTimeDecade(next);
    });
    // escape leaves the control, and focus goes back to what opened it
    root.querySelector("#time-panel").addEventListener("keydown", (event) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      setTimeOn(false);
    });
    root.querySelector("#time-play").addEventListener("click", () => setTimePlaying(!timeState.playing));
    // a decade's bar, or the button for the decade shown, lists the places
    // whose recorded start falls in it
    root.querySelector("#time-bars").addEventListener("click", (event) => {
      const bar = event.target instanceof Element ? event.target.closest("[data-decade]") : null;
      const decade = bar ? Number(bar.getAttribute("data-decade")) : NaN;
      if (Number.isFinite(decade)) listStartsDecade(decade, root.querySelector("#time-list"), Number(bar.getAttribute("data-span")) || 10);
    });
    root.querySelector("#time-list").addEventListener("click", () => {
      if (timeState.only !== null) listStartsDecade(timeState.only, root.querySelector("#time-list"), timeState.onlySpan || 10);
      else if (Number.isFinite(timeState.decade)) listStartsDecade(timeState.decade, root.querySelector("#time-list"));
    });
    // the busiest decade's places as a list, and one of them to open
    root.querySelector("#time-ended-list").addEventListener("click", (event) => {
      const button = event.target instanceof Element ? event.target.closest("[data-decade]") : null;
      const decade = button ? Number(button.getAttribute("data-decade")) : NaN;
      if (!timeState.ended || !Number.isFinite(decade)) return;
      timeState.only = decade;
      timeState.onlySpan = 10;
      openPlacesPanel(null, { opener: button, focusHeading: true });
      refreshPlacesPanel(true);
      frameListedPlaces();
    });
    root.querySelector("#time-ended-place").addEventListener("click", () => {
      const row = timeEndedPlace();
      if (row) choosePlaceRow(row);
    });
    root.querySelector("#time-slider").addEventListener("input", (event) => {
      const decade = timeState.decades[Number(event.target.value)];
      if (timeState.playing) setTimePlaying(false);
      if (Number.isFinite(decade)) setTimeDecade(decade);
    });
  }
  return root;
}
// the recorded starts in each decade on offer, from the start years of the
// places drawn: [{ decade, count }], one per decade, in order
function decadeTally(years, decades) {
  const tally = new Map((decades || []).map((d) => [d, 0]));
  (years || []).forEach((y) => {
    const d = Math.floor(y / 10) * 10;
    if (tally.has(d)) tally.set(d, tally.get(d) + 1);
  });
  return [...tally.entries()].map(([decade, count]) => ({ decade, count }));
}
// one decade's places as a list: the slider moves to the decade, so every
// place started in it is drawn, and the list holds those places alone
function listStartsDecade(decade, opener = null, span = 10) {
  if (timeState.playing) setTimePlaying(false);
  // decades listed together show the last of them on the slider, so all are
  // drawn
  const width = Math.max(10, Math.round((Number(span) || 10) / 10) * 10);
  const shown = [...timeState.decades].reverse().find((d) => d >= decade && d < decade + width) || decade;
  if (timeState.decade !== shown) setTimeDecade(shown);
  timeState.only = decade;
  timeState.onlySpan = width;
  openPlacesPanel(null, { opener, focusHeading: true });
  refreshPlacesPanel(true);
  renderTimeControl();
}
// back from a place opened from a decade's list: recorded starts at that
// decade, its list open again
function backToStartsDecade(back) {
  if (!back) return;
  if (activePlacePopup) activePlacePopup.remove();
  if (!timeState.on) setTimeOn(true, null, { quiet: true });
  if (Number.isFinite(back.decade) && timeState.decades.includes(back.decade)) setTimeDecade(back.decade);
  if (Number.isFinite(back.only)) {
    timeState.only = back.only;
    timeState.onlySpan = back.span || 10;
    openPlacesPanel(null, { restore: true, focusHeading: true });
    refreshPlacesPanel(true);
  }
  renderTimeControl();
  announce(`Recorded starts: the ${Number.isFinite(back.only) ? decadeSpanWords(back.only, back.span) : `${back.decade}s`}.`);
}
// the decade chosen, with the map, the summary and the list following it
function setTimeDecade(decade) {
  timeState.decade = decade;
  if (!timeState.playing) timeState.ended = null;
  if (timeState.only !== null) {
    timeState.only = null;
    refreshPlacesPanel(true);
  }
  applyTime();
}
function applyTime() {
  syncPlaceDotEra();
  updateCounts();
  renderPlacesPanel();
  renderTimeControl();
}
// the control shows only while in use: it opens from the summary's "See
// places by recorded start" or, on a country page, the places menu, and
// focus returns there when it closes
let timeOpener = null;
function setTimeOn(on, opener = null, opts = {}) {
  if (timeState.on === on) return;
  timeState.on = on;
  setTimePlaying(false);
  if (on) {
    closeCountriesList();
    timeOpener = opener || (document.activeElement && document.activeElement !== document.body ? document.activeElement : null);
    // one dated-place control at a time: the census's recorded starts by
    // year give way
    if (placesDotState.mode === "period") {
      placesDotState.mode = "all";
      if (typeof applyCensusPaint === "function" && HAS_CENSUS) applyCensusPaint();
    }
    timeState.decades = decadeRange(timeDrawnYears(), new Date().getFullYear());
    // it opens on the latest decade: every recorded start shows, and the
    // slider goes back from there
    timeState.decade = timeState.decades.length ? timeState.decades[timeState.decades.length - 1] : null;
  } else {
    timeState.decade = null;
    timeState.ended = null;
    timeState.only = null;
  }
  applyTime();
  if (on) {
    const slider = document.getElementById("time-slider");
    if (slider) slider.focus({ preventScroll: true });
    return;
  }
  const back = timeOpener && document.contains(timeOpener) && timeOpener.offsetParent !== null ? timeOpener : null;
  timeOpener = null;
  // closed by another sheet opening: focus stays where the visitor is
  if (opts.quiet) return;
  if (back) back.focus({ preventScroll: true });
  else if (map && map.getCanvas) map.getCanvas().focus({ preventScroll: true });
}
// the first decade after the one shown in which a drawn place's recorded
// start falls, or null when none is later
function nextDecadeWithStarts(years, decade, decades) {
  const list = (decades || []).filter((d) => d > decade);
  const starts = new Set((years || []).map((y) => Math.floor(y / 10) * 10));
  return list.find((d) => starts.has(d)) ?? null;
}
// the decade with the most recorded starts among the places in view, from
// the start years of the places drawn; a tie names every decade that shares
// the most (the earliest is the one listed); null when none is dated. years
// is a list of start years, one per place
function busiestDecade(years, thisYear = new Date().getFullYear()) {
  const tally = new Map();
  (years || []).forEach((y) => {
    if (!Number.isFinite(y) || y <= 0 || y > thisYear) return;
    const decade = Math.floor(y / 10) * 10;
    tally.set(decade, (tally.get(decade) || 0) + 1);
  });
  let best = null;
  [...tally.entries()].sort((a, b) => a[0] - b[0]).forEach(([decade, count]) => {
    if (!best || count > best.count) best = { decade, count, tied: [decade] };
    else if (count === best.count) best.tied.push(decade);
  });
  return best;
}
// the sentence when play ends: the decade that added the most recorded
// starts here (or the decades that tie), then of the places in view, how
// many have a recorded start and how many have none: "The 2000s added the
// most recorded starts here (3). Of 28 places, 17 have a recorded start and
// 11 have none."
function busiestDecadeSentence(best, dated = null, undated = null) {
  if (!best) return "";
  const n = (v) => Number(v).toLocaleString("en-NZ");
  const decades = (best.tied || [best.decade]).map((d) => `${d}s`);
  const named = decades.length === 1 ? decades[0] : `${decades.slice(0, -1).join(", ")} and ${decades[decades.length - 1]}`;
  const lead = decades.length === 1
    ? `The ${named} added the most recorded starts here (${n(best.count)}).`
    : `The ${named} tie for the most recorded starts here (${n(best.count)} each).`;
  const total = Number.isFinite(dated) && Number.isFinite(undated) ? dated + undated : null;
  const counts = total
    ? ` Of ${n(total)} ${total === 1 ? "place" : "places"}, ${n(dated)} ${dated === 1 ? "has" : "have"} a recorded start and ${n(undated)} ${undated === 1 ? "has" : "have"} none.`
    : "";
  return lead + counts;
}
// the recorded starts in a decade, or in span years of decades from it,
// from a decadeTally
function listedStartsCount(tally, decade, span = 10) {
  const width = Math.max(10, Math.round((Number(span) || 10) / 10) * 10);
  return (tally || []).filter((t) => t.decade >= decade && t.decade < decade + width).reduce((sum, t) => sum + (Number(t.count) || 0), 0);
}
// whether a place's recorded start falls inside a decade
function startedInDecade(props, decade, span = 10) {
  const year = tileStartYear((props || {}).start_date);
  const width = Math.max(10, Math.round((Number(span) || 10) / 10) * 10);
  return year !== null && Number.isFinite(decade) && year >= decade && year <= decade + width - 1;
}
// "the 1840s", or "the 1840s and 1850s" for two decades listed together
function decadeSpanWords(decade, span = 10) {
  if (!(span > 10)) return `${decade}s`;
  return span === 20 ? `${decade}s and ${decade + 10}s` : `${decade}s to ${decade + span - 10}s`;
}
// what a bar's target says on hover and focus: its decades and their
// recorded starts, "1840s and 1850s: 12 recorded starts"
function decadeTargetWords(group) {
  const starts = (group.bars || []).reduce((sum, t) => sum + (Number(t.count) || 0), 0);
  return `${decadeSpanWords(group.decade, group.span)}: ${starts.toLocaleString("en-NZ")} recorded ${starts === 1 ? "start" : "starts"}`;
}
// the decade bars' tap targets: one per decade, or, where a decade's share of
// the row is narrower than minWidth px, one per two decades (the later one
// alone at the end). tally is [{ decade, count }]; width the row's px
function decadeBarTargets(tally, width, minWidth = 24, gap = 2) {
  const list = tally || [];
  const one = (t) => ({ decade: t.decade, span: 10, bars: [t] });
  if (!list.length || !(width > 0)) return list.map(one);
  // each decade's share of the row with its gap; neighbouring decades share a
  // target until it is minWidth wide, and a short last group joins the one
  // before it
  const per = (width + gap) / list.length;
  const size = Math.max(1, Math.ceil((minWidth + gap) / per));
  const groups = [];
  for (let i = 0; i < list.length; i += size) groups.push(list.slice(i, i + size));
  if (groups.length > 1 && groups[groups.length - 1].length * per - gap < minWidth) {
    const last = groups.pop();
    groups[groups.length - 1] = groups[groups.length - 1].concat(last);
  }
  return groups.map((bars) => ({ decade: bars[0].decade, span: 10 * bars.length, bars }));
}
// "at present": the latest decade, where every place is listed and the
// count says how many have no recorded start
function timeAtPresent(endYear, thisYear = new Date().getFullYear()) {
  return endYear !== null && endYear >= thisYear;
}
// play steps a decade at a time from the first (or on from the one shown)
// and stops at the last; it never starts by itself
function setTimePlaying(playing) {
  if (timeState.timer) clearInterval(timeState.timer);
  timeState.timer = null;
  timeState.playing = Boolean(playing) && timeState.on && timeState.decades.length > 1;
  if (timeState.playing) {
    const list = timeState.decades;
    if (timeState.decade === list[list.length - 1]) setTimeDecade(list[0]);
    timeState.ended = null;
    timeState.timer = setInterval(() => {
      const i = list.indexOf(timeState.decade);
      if (i < 0 || i >= list.length - 1) {
        // play has reached the present: name the decade with the most
        // recorded starts
        timeState.ended = busiestDecade(timeDrawnYears());
        setTimePlaying(false);
        return;
      }
      setTimeDecade(list[i + 1]);
    }, TIME_STEP_MS);
  }
  renderTimeControl();
}
// the button shows from city zoom while the snapshot dots are drawn; zooming
// out past it leaves the control
function syncTimeAvailable() {
  const root = timeRoot();
  const able = map.getZoom() >= TIME_MIN_ZOOM && effectiveDotMode() === "all" && Boolean(map.getLayer(LAYERS.places));
  if (!able && timeState.on && map.getZoom() < TIME_MIN_ZOOM - 0.5) setTimeOn(false);
  if (timeState.on) {
    // the decades follow the places drawn; the chosen one stays where it can
    const decades = decadeRange(timeDrawnYears(), new Date().getFullYear());
    if (decades.length && decades.join() !== timeState.decades.join()) {
      timeState.decades = decades;
      if (!decades.includes(timeState.decade)) timeState.decade = decades[decades.length - 1];
      applyTime();
      return;
    }
  }
  // no pill waits on the map: the control is offered in the summary and the
  // places menu, and leaves when the map zooms out past city zoom
  root.querySelector("#time-open").hidden = true;
  renderTimeControl();
  if (!timeState.on && summaryState) renderCounts(summaryState);
}
// whether the control can be offered at this zoom and with these dots
function timeAvailable() {
  return map.getZoom() >= TIME_MIN_ZOOM && effectiveDotMode() === "all" && Boolean(map.getLayer(LAYERS.places));
}
// one named place from the busiest decade: the earliest recorded start in it
// among the places drawn, as a row the list could open
function timeEndedPlace() {
  if (!timeState.ended || !map.getLayer(LAYERS.places)) return null;
  const decade = timeState.ended.decade;
  let best = null;
  map.queryRenderedFeatures({ layers: [LAYERS.places] }).forEach((feature) => {
    const props = feature.properties || {};
    if (!startedInDecade(props, decade) || !props.name || isApproximatePlace(props)) return;
    const coords = feature.geometry && feature.geometry.type === "Point" ? feature.geometry.coordinates.slice(0, 2) : null;
    if (!coords) return;
    const year = tileStartYear(props.start_date);
    if (!best || year < best.year || (year === best.year && String(props.name).localeCompare(String(best.props.name)) < 0)) {
      best = { year, props, coords, feature };
    }
  });
  return best ? { key: placeListKey(best.props, best.coords), coords: best.coords, props: best.props, feature: best.feature, dated: false } : null;
}
function renderTimeControl() {
  const root = timeRoot();
  const panel = root.querySelector("#time-panel");
  const open = root.querySelector("#time-open");
  panel.hidden = !timeState.on;
  open.setAttribute("aria-expanded", timeState.on ? "true" : "false");
  open.hidden = true;
  document.body.classList.toggle("time-on", timeState.on);
  const pointsSelect = document.getElementById("censusPoints");
  const startsOption = pointsSelect && pointsSelect.querySelector('option[value="starts"]');
  if (startsOption) {
    if (timeState.on) pointsSelect.value = "starts";
    else if (pointsSelect.value === "starts") pointsSelect.value = placesDotState.mode || "all";
  }
  if (!timeState.on) return;
  const slider = root.querySelector("#time-slider");
  const list = timeState.decades;
  const end = timeEndYear();
  const value = root.querySelector("#time-value");
  const play = root.querySelector("#time-play");
  if (!list.length || end === null) {
    if (value.textContent !== "No place in view has a recorded start") value.textContent = "No place in view has a recorded start";
    slider.disabled = true;
    play.disabled = true;
  } else {
    slider.disabled = false;
    play.disabled = list.length < 2;
    slider.max = String(list.length - 1);
    slider.value = String(Math.max(0, list.indexOf(timeState.decade)));
    const present = timeAtPresent(end);
    const words = present ? "At present: every place, dated or not" : `${timeState.decade}s: places with a recorded start by ${end}`;
    slider.setAttribute("aria-valuetext", words);
    // the live line speaks only when its words change
    const said = present ? "At present" : `By ${end}`;
    if (value.textContent !== said) value.textContent = said;
    root.querySelector("#time-first").textContent = `${list[0]}s`;
    root.querySelector("#time-last").textContent = `${list[list.length - 1]}s`;
  }
  // the bar of recorded starts by decade, the decade shown marked
  const bars = root.querySelector("#time-bars");
  const tally = list.length ? decadeTally(timeDrawnYears(), list) : [];
  const most = Math.max(1, ...tally.map((t) => t.count));
  const listed = (d) => timeState.only !== null && d >= timeState.only && d < timeState.only + (timeState.onlySpan || 10);
  const barHtml = (t) => `<span class="time-bar${t.decade === timeState.decade ? " time-bar-on" : ""}${listed(t.decade) ? " time-bar-listed" : ""}"><span style="height:${t.count ? Math.max(8, Math.round((100 * t.count) / most)) : 0}%"></span></span>`;
  // each tap target at least 24 px wide, the bars it lists inside it
  // each a button that names its decades and count on hover and focus
  const targets = decadeBarTargets(tally, bars.clientWidth);
  const barsHtml = targets.map((g, i) => {
    const tip = decadeTargetWords(g);
    const edge = i < targets.length / 3 ? " tip-start" : i >= (2 * targets.length) / 3 ? " tip-end" : "";
    return `<button type="button" class="time-bar-target${edge}" style="flex-grow:${g.bars.length}" data-decade="${g.decade}" data-span="${g.span}" data-tip="${escText(tip)}" aria-label="${escText(`${tip}. List these places`)}">${g.bars.map(barHtml).join("")}</button>`;
  }).join("");
  if (bars.innerHTML !== barsHtml) bars.innerHTML = barsHtml;
  bars.hidden = !tally.length;
  const listButton = root.querySelector("#time-list");
  // it names what a bar last listed (decades listed together included) while
  // that list holds, else the decade the slider shows
  const listedNow = timeState.only !== null ? { decade: timeState.only, span: timeState.onlySpan || 10 } : { decade: timeState.decade, span: 10 };
  const shown = listedStartsCount(tally, listedNow.decade, listedNow.span);
  listButton.hidden = !shown;
  if (shown) {
    const words = `List the ${shown.toLocaleString("en-NZ")} ${shown === 1 ? "place" : "places"} started in the ${decadeSpanWords(listedNow.decade, listedNow.span)}`;
    if (listButton.textContent !== words) listButton.textContent = words;
  }
  // the ending: the decade with the most recorded starts, its list and one place
  const ended = root.querySelector("#time-ended");
  const endedPlace = timeState.ended && !timeState.playing ? timeEndedPlace() : null;
  ended.hidden = !(timeState.ended && !timeState.playing);
  if (!ended.hidden) {
    const sNow = summaryState && summaryState.state === "ready" && summaryState.timeEnd ? summaryState : null;
    const line = busiestDecadeSentence(timeState.ended, sNow ? Math.max(0, (sNow.timeDrawn || 0) - (sNow.timeUndated || 0)) : null, sNow ? sNow.timeUndated || 0 : null);
    const lineEl = root.querySelector("#time-ended-line");
    if (lineEl.textContent !== line) lineEl.textContent = line;
    // a link for each decade that ties for the most
    // "Show these places" lists and frames the decade the sentence names
    const tied = timeState.ended.tied || [timeState.ended.decade];
    const endedHtml = tied.map((d) => `<button type="button" class="counts-link" data-decade="${d}">${tied.length > 1 ? `Show the ${d}s places` : "Show these places"}</button>`).join("");
    const endedLists = root.querySelector("#time-ended-list");
    if (endedLists.innerHTML !== endedHtml) endedLists.innerHTML = endedHtml;
    const placeButton = root.querySelector("#time-ended-place");
    placeButton.hidden = !endedPlace;
    if (endedPlace) placeButton.textContent = `Open ${placeDisplayName(endedPlace.props)}`;
  }
  play.setAttribute("aria-label", timeState.playing ? "Pause" : "Play through the decades");
  play.querySelector("span").textContent = timeState.playing ? "❚❚" : "▶";
  const s = summaryState && summaryState.state === "ready" && summaryState.timeEnd ? summaryState : null;
  root.querySelector("#time-count").textContent = s ? `${timeCountLine(s.timeUndated, s.timeDrawn)}.` : "";
  const next = root.querySelector("#time-next");
  next.hidden = nextDecadeWithStarts(timeDrawnYears(), timeState.decade, list) === null;
}
map.on("moveend", syncTimeAvailable);
buildLater("starts", syncTimeAvailable);

// ---- room for the chrome ------------------------------------------------------
// the height the bottom bar takes from the window, kept in a css variable so
// sheets, cards and the map's controls sit above it however the bar wraps
{
  const bar = document.getElementById("bottom-actions");
  const root = document.documentElement;
  const measure = () => {
    if (!bar) return;
    const rect = bar.getBoundingClientRect();
    if (!rect.height) return;
    root.style.setProperty("--bar-clear", `${Math.max(0, Math.round(window.innerHeight - rect.top))}px`);
  };
  // a resize observer measures once as it starts, after the first layout,
  // so the opening script forces no layout of its own
  if (typeof ResizeObserver !== "function") measure();
  if (bar && typeof ResizeObserver === "function") framedResizeObserver(measure).observe(bar);
  window.addEventListener("resize", measure);
}

// the wordmark's width, kept in a css variable so a desktop's census
// controls sit just left of it on the top row
{
  const wordmark = document.getElementById("wordmark");
  const root = document.documentElement;
  const measure = () => {
    if (!wordmark) return;
    const rect = wordmark.getBoundingClientRect();
    if (!rect.width) return;
    root.style.setProperty("--wordmark-w", `${Math.round(window.innerWidth - rect.left - (parseFloat(getComputedStyle(root).getPropertyValue("--safe-right")) || 12))}px`);
  };
  // a resize observer measures once as it starts, after the first layout,
  // so the opening script forces no layout of its own
  if (typeof ResizeObserver !== "function") measure();
  if (wordmark && typeof ResizeObserver === "function") framedResizeObserver(measure).observe(wordmark);
  window.addEventListener("resize", measure);
}

// the census bar's lower edge (its pill, or the folded bar under it), kept in
// a css variable so a desktop's offline and failure banners sit below it
// rather than over it
{
  const parts = ["data-pill", "census-fold-row"].map((id) => document.getElementById(id)).filter(Boolean);
  const root = document.documentElement;
  const measure = () => {
    const bottom = Math.max(0, ...parts.filter((el) => el.offsetParent !== null).map((el) => Math.round(el.getBoundingClientRect().bottom)));
    root.style.setProperty("--census-bottom", `${bottom}px`);
    root.classList.toggle("census-bar-shown", bottom > 0);
  };
  if (parts.length) {
    if (typeof ResizeObserver !== "function") measure();
    // the census row moves without changing size when the summary pill above
    // it grows (a long line at 320 px): measured again a frame after the pill
    // resizes, and whenever the map's banner shows, so the banner is placed by
    // where the row is now
    const later = () => requestAnimationFrame(measure);
    const pill = document.getElementById("counts-toggle");
    const banner = document.getElementById("map-banner");
    if (typeof ResizeObserver === "function") {
      parts.forEach((el) => framedResizeObserver(measure).observe(el));
      if (pill) framedResizeObserver(later).observe(pill);
    }
    if (typeof MutationObserver === "function") {
      parts.forEach((el) => new MutationObserver(measure).observe(el, { attributes: true, attributeFilter: ["hidden", "class", "style"] }));
      if (banner) new MutationObserver(later).observe(banner, { attributes: true, attributeFilter: ["hidden"] });
    }
    window.addEventListener("resize", measure);
  }
}

// the summary pill's lower edge, kept in a css variable so a phone's census
// row keeps below it when the pill's text takes two lines
{
  const pill = document.getElementById("counts-toggle");
  const root = document.documentElement;
  const measure = () => {
    if (!pill) return;
    const rect = pill.getBoundingClientRect();
    if (!rect.height) return;
    root.style.setProperty("--pill-bottom", `${Math.round(rect.bottom)}px`);
  };
  // a resize observer measures once as it starts, after the first layout,
  // so the opening script forces no layout of its own
  if (typeof ResizeObserver !== "function") measure();
  if (pill && typeof ResizeObserver === "function") framedResizeObserver(measure).observe(pill);
  window.addEventListener("resize", measure);
}

// the room between the open summary's top and the bar, kept in a css
// variable: a tradition's chip above the summary moves it down, and its foot
// still ends above the bar
{
  const panel = document.getElementById("counts");
  const bar = document.getElementById("bottom-actions");
  const chip = document.getElementById("focus-chip");
  const root = document.documentElement;
  const measure = () => {
    if (!panel || !bar) return;
    const top = panel.getBoundingClientRect().top;
    const barRect = bar.getBoundingClientRect();
    if (!barRect.height || !panel.getClientRects().length) return;
    const room = Math.round(barRect.top - top - 8);
    if (room > 80) root.style.setProperty("--counts-room", `${room}px`);
  };
  if (panel && bar) {
    if (typeof ResizeObserver !== "function") measure();
    if (typeof ResizeObserver === "function") [bar, chip].filter(Boolean).forEach((el) => framedResizeObserver(measure).observe(el));
    if (chip && typeof MutationObserver === "function") new MutationObserver(measure).observe(chip, { attributes: true, attributeFilter: ["hidden", "class"] });
    if (typeof MutationObserver === "function") new MutationObserver(measure).observe(panel, { attributes: true, attributeFilter: ["hidden", "class", "style"] });
    window.addEventListener("resize", measure);
  }
}

// ── starts and ways back ───────────────────────────────────────────
// the place whose card is open is written into the address (place=way/123),
// so the address bar, a bookmark or a shared link reopens the card. a place
// at an approximate location is left out
let addressPlaceKey = null;
function notePlaceInAddress(popup, props, coords, approximate) {
  const p = props || {};
  const key = !approximate && /^(node|way|relation)$/.test(String(p.osm_type || "")) && /^\d+$/.test(String(p.osm_id))
    ? `${p.osm_type}/${p.osm_id}`
    : null;
  addressPlaceKey = key;
  writeHashParam("place", key);
  popup.on("close", () => {
    if (addressPlaceKey === key) {
      addressPlaceKey = null;
      writeHashParam("place", null);
    }
  });
}
// the link a place card shares: the camera on the place at street zoom, and
// the place itself
function placeShareUrl(key, coords) {
  const url = new URL(window.location.href);
  const keep = url.hash.slice(1).split("&").filter((s) => s && !/^(map|place)=/.test(s));
  const camera = `map=16/${coords[1].toFixed(5)}/${normaliseLng(coords[0]).toFixed(5)}`;
  url.hash = [camera, ...keep, `place=${key}`].join("&");
  return url.href;
}
document.addEventListener("click", (event) => {
  const button = event.target && event.target.closest ? event.target.closest("[data-share-place]") : null;
  if (!button) return;
  const key = button.getAttribute("data-share-place");
  const popupEl = button.closest(".maplibregl-popup");
  const popup = activePlacePopup && activePlacePopup.getElement() === popupEl ? activePlacePopup : null;
  const at = popup ? popup.getLngLat() : map.getCenter();
  const url = placeShareUrl(key, [at.lng, at.lat]);
  const title = popupEl ? (popupEl.querySelector(".popup-title") || {}).textContent || "" : "";
  if (navigator.share) {
    navigator.share({ title: title || "A place of worship", url }).catch(() => {});
    return;
  }
  const done = () => showClickHint("Link copied", { durationMs: 2000 });
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(url).then(done, () => showClickHint("Could not copy the link", { durationMs: 2400 }));
  } else {
    showClickHint("Could not copy the link", { durationMs: 2400 });
  }
});
// a link with a place in it reopens that place's card once its tile draws
{
  const wanted = readHashParam("place");
  const match = wanted && /^(node|way|relation)\/(\d+)$/.exec(wanted);
  if (match) {
    let tries = 0;
    const look = () => {
      tries += 1;
      const found = map.getSource(SOURCES.places)
        ? map.querySourceFeatures(SOURCES.places, { sourceLayer: "places" })
          .find((f) => f.properties && f.properties.osm_type === match[1] && String(f.properties.osm_id) === match[2])
        : null;
      if (found) {
        map.off("idle", look);
        const [lng, lat] = found.geometry.coordinates;
        void handlePlaceFeatureClick(found, { lng, lat }, { focus: true, restored: true });
        return;
      }
      if (tries > 6) {
        map.off("idle", look);
        writeHashParam("place", null);
        showClickHint("That place is not on the map here", { durationMs: 3000 });
      }
    };
    map.on("idle", look);
  }
}

// city starts: a phone's search dock keeps its row of cities, and the list
// of places, when the view is too wide to list, offers them too
{
  const row = cityChips && cityChips.closest(".dock-cities-row");
  if (row && IS_MOBILE && cityPresets.length) row.classList.add("dock-cities-phone");
}
// a city start where many traditions sit close together,
// the first of MIXED_CITIES the page offers that is not already a start
// the list is read from a turn that moves on once each visit, so a
// returning visitor meets another of them
const MIXED_CITIES = ["Singapore", "Mauritius", "London", "Jerusalem"];
function mixedCity(presets, taken = [], turn = 0) {
  const used = new Set((taken || []).filter(Boolean).map((c) => c.label));
  const at = ((Number(turn) || 0) % MIXED_CITIES.length + MIXED_CITIES.length) % MIXED_CITIES.length;
  for (const name of MIXED_CITIES.slice(at).concat(MIXED_CITIES.slice(0, at))) {
    const city = (presets || []).find((c) => c.label === name && Array.isArray(c.coords));
    if (city && !used.has(city.label)) return city;
  }
  return null;
}
// this visit's turn through the mixed cities, read once and moved on for the
// next visit (kept on this device)
const MIXED_TURN_KEY = "pow-mixed-turn";
let mixedTurnNow = null;
function mixedTurn() {
  if (mixedTurnNow !== null) return mixedTurnNow;
  let turn = 0;
  try {
    turn = Number(localStorage.getItem(MIXED_TURN_KEY)) || 0;
    localStorage.setItem(MIXED_TURN_KEY, String((turn + 1) % MIXED_CITIES.length));
  } catch (err) {
    turn = 0;
  }
  mixedTurnNow = turn;
  return turn;
}
function cityStartsElement(label, onPick = startAtCity, opts = {}) {
  const wrap = document.createElement("div");
  wrap.className = "places-cities";
  wrap.setAttribute("role", "group");
  wrap.setAttribute("aria-label", label || "Start at a city");
  cityPresets.forEach((city) => {
    if (opts.skip && opts.skip.includes(city)) return;
    const chip = document.createElement("button");
    chip.type = "button";
    chip.className = "dock-chip";
    // the pair's cities are spelt out: a short label reads as a name only
    // where the row is tight
    const short = opts.full ? null : city.shortLabel;
    chip.textContent = short || city.label;
    // a short label keeps the city's whole name for a screen reader
    if (short) chip.setAttribute("aria-label", city.label);
    chip.addEventListener("click", () => onPick(city));
    wrap.appendChild(chip);
  });
  return wrap;
}
// a city start opens with an answer in view: the camera on the city and the
// list of places nearest its centre
// a city start (a shortcut in search, or the first-visit card's) opens the
// summary as "Traditions in <city>", with its changing line naming a place
// there; Near me keeps the list of nearest places
function startAtCity(city) {
  if (!city) return;
  const zoom = Math.max(city.zoom || 11, 11);
  if (dockIsOpen()) setDockOpen(false);
  if (placesIsOpen()) closePlacesPanel(false);
  if (IS_MOBILE || prefersReducedMotion()) map.jumpTo({ center: city.coords, zoom });
  else flyTo(city.coords, zoom);
  setSummaryArea(city.label, areaPointExtent(city.coords, zoom), zoom, { city: true });
  countsUserEnabled = true;
  syncSummaryOpen();
  syncCountsToggleLabel();
  // focus moves at once to the summary's heading (the chip that was pressed
  // has gone with the search), and the summary's counts follow the map
  const heading = document.getElementById("counts-heading");
  if (heading) heading.focus({ preventScroll: true });
  announce(`Showing ${city.label}. The summary is open.`);
  map.once("idle", () => {
    updateCounts();
    const now = document.getElementById("counts-heading");
    if (now && (document.activeElement === document.body || !document.activeElement)) now.focus({ preventScroll: true });
  });
}

// "Try another pair": the city starts open in the pair's sheet, and a city
// chosen becomes the view beside the pinned one
// the cities stay offered through the pair's redraws until one is chosen or
// the sheet closes; asked for before the sheet has drawn, they wait for it
let pairCitiesWanted = false;
function showPairCities(opener, opts = {}) {
  const sheet = document.getElementById("pin-pair");
  const body = sheet && sheet.querySelector(".pair-body");
  if (!cityPresets || !cityPresets.length) return;
  if (!body) {
    pairCitiesWanted = "focus";
    return;
  }
  pairCitiesWanted = true;
  let wrap = body.querySelector(".pair-cities");
  if (!wrap) {
    wrap = document.createElement("div");
    wrap.className = "pair-cities";
    const lead = document.createElement("p");
    lead.className = "counts-pin-note";
    lead.id = "pair-cities-lead";
    lead.textContent = "Choose a city for the other view; the pinned view stays.";
    wrap.append(lead);
    // somewhere many traditions sit close together, first
    // the pinned city is not offered as the other view
    const pinnedCity = pinnedView && Array.isArray(pinnedView.c) ? cityPresets.filter((city) => Array.isArray(city.coords) && haversineMetres(city.coords, pinnedView.c) < CITY_NAME_METRES) : [];
    const mixed = mixedCity(cityPresets, pinnedCity, mixedTurn());
    if (mixed) {
      const go = document.createElement("button");
      go.type = "button";
      go.className = "dock-chip pair-mixed";
      go.textContent = `Visit ${mixed.label}`;
      go.setAttribute("aria-label", `Visit ${mixed.label}, where many traditions are close together`);
      go.addEventListener("click", () => pairToCity(mixed));
      wrap.append(go);
    }
    wrap.append(cityStartsElement("Cities for the other view", (city) => pairToCity(city), { full: true, skip: pinnedCity }));
    body.appendChild(wrap);
  }
  const first = wrap.querySelector("button");
  if (first && opts.focus !== false) {
    first.focus({ preventScroll: true });
    if (typeof wrap.scrollIntoView === "function") wrap.scrollIntoView({ block: "nearest" });
  }
}
// the map goes to a city with the pair open, and the pair reads it beside
// the pinned view
function pairToCity(city) {
  if (!city) return;
  pairCitiesWanted = false;
  pairFar = null;
  if (pairHeldCurrent) hidePairExtents(false);
  announce(`The other view is now near ${city.label}.`);
  // the city's view is counted inside its fixed box, the same on every screen
  readyPairRecord(city, (rec, camera) => {
    pairFixed = { rec, camera };
    setSummaryArea(city.label, areaPointExtent(camera.center, camera.zoom), camera.zoom, { city: true });
    updateCounts();
    setTimeout(() => {
      if (!pairOpen) return;
      renderPairSheet(summaryState);
      const heading = document.getElementById("pair-heading");
      if (heading) heading.focus({ preventScroll: true });
    }, COUNTS_MIN_INTERVAL_MS + 50);
  });
}
// a ready pair (the first-visit card's, and each city of "Try another
// pair") counts each view inside a fixed box READY_PAIR_KM across round the
// city's centre for pairs (pairCentre) or its centre, so the pair reads the
// same on every screen
const READY_PAIR_KM = 6;
function readyPairView(city) {
  const centre = Array.isArray(city.pairCentre) && city.pairCentre.length === 2 ? city.pairCentre : city.coords;
  return { label: city.label, centre, box: boxAround(centre, READY_PAIR_KM) };
}
// the camera that holds a box whole on this screen: at city zoom, or wider
// where the screen is small, never into the sampled zooms
function cameraForBox(box, zoom = 11) {
  let fit = null;
  try {
    fit = map.cameraForBounds([[box[0], box[1]], [box[2], box[3]]], { padding: 4 });
  } catch (err) {
    fit = null;
  }
  const z = fit && Number.isFinite(fit.zoom) ? Math.min(zoom, Math.floor(fit.zoom * 100) / 100) : zoom;
  return { center: [(box[0] + box[2]) / 2, (box[1] + box[3]) / 2], zoom: Math.max(SAMPLED_BELOW_ZOOM, z) };
}
// the summary's counts for the places drawn inside a box on screen
function measureBox(box) {
  const mode = effectiveDotMode();
  const layers = summaryLayers(map.getZoom(), mode).filter((id) => map.getLayer(id));
  const a = map.project([box[0], box[3]]);
  const b = map.project([box[2], box[1]]);
  // a dot counts when its point lies in the box, not when its drawn circle
  // reaches into it, so the count is the same at every zoom
  const inBox = (f) => {
    const c = f.geometry && f.geometry.type === "Point" ? f.geometry.coordinates : null;
    return !c || (c[0] >= box[0] && c[0] <= box[2] && c[1] >= box[1] && c[1] <= box[3]);
  };
  const features = layers.length ? map.queryRenderedFeatures([[a.x, a.y], [b.x, b.y]], { layers }).filter(inBox) : [];
  // the summary's own checks: tiles that failed make the count partial, a
  // zoom that draws a sample makes it a sample, and tiles still arriving
  // when the wait ran out make it partial too; the pair then gives counts
  // only, with the words for why
  const zoom = map.getZoom();
  const failed = placesLoadProblem === "tiles" || placesLoadProblem === "offline";
  const coverage = failed ? "partial" : null;
  const single = Boolean(coverage) && mode !== "period" && zoom >= SAMPLED_BELOW_ZOOM;
  const tally = traditionTally(features, KNOWN_RELIGIONS, religionTags || (religionTags = religionTagMap(null, KNOWN_RELIGIONS)), { single });
  const sampled = mode === "period" ? false : zoom < 6 ? true
    : coverage && zoom >= SAMPLED_BELOW_ZOOM ? false : placesCountsSampled(zoom, drawnPlacesTileZooms());
  const sourceId = mode === "period" ? DATED.source : zoom < 6 ? SOURCES.overview : SOURCES.places;
  const partial = Boolean(placesLoadProblem) || (layers.length > 0 && !sourceSettled(sourceId));
  return { state: "ready", ...tally, sampled: Boolean(sampled), partial, coverage, period: mode === "period" };
}
// maplibre counts a tile that failed as settled, and the failure reaches the
// coverage flag only after the error timer (300 ms): a settled source is
// read once that time has passed, so a failed tile is never counted as full
// coverage
const TILE_ERROR_SETTLE_MS = 350;
function measureBoxWhenReady(box, done, tries = 12) {
  map.once("idle", () => {
    const sourceId = effectiveDotMode() === "period" ? DATED.source : SOURCES.places;
    if (sourceSettled(sourceId) || tries <= 0) {
      const mark = cameraMark();
      setTimeout(() => (movedSince(mark) ? measureBoxWhenReady(box, done, Math.max(0, tries - 1)) : done(measureBox(box))), TILE_ERROR_SETTLE_MS);
    } else setTimeout(() => measureBoxWhenReady(box, done, tries - 1), 300);
  });
  map.triggerRepaint();
}
// a city's view for the pair: the map goes there and the view is counted
// inside its box; done gets the record and the camera
function readyPairRecord(city, done) {
  const view = readyPairView(city);
  const camera = cameraForBox(view.box);
  map.jumpTo(camera);
  measureBoxWhenReady(view.box, (s) => {
    done(pinnedViewRecord(s, view.label, view.centre, camera.zoom, PLACE_SNAPSHOT ? PLACE_SNAPSHOT.iso : null, HAS_CENSUS ? censusState.year : null, view.box), camera);
  });
}
// a ready pair of two city views: the first is pinned, the second is the
// view the map shows, each counted inside its box
function openReadyPair(first, second) {
  if (!first || !second) return;
  pairFar = null;
  readyPairRecord(first, (pinned) => {
    keepPinnedView(pinned);
    readyPairRecord(second, (rec, camera) => {
      pairFixed = { rec, camera };
      updateCounts();
      setTimeout(() => {
        if (pinnedView) openPairSheet(countsToggle);
      }, COUNTS_MIN_INTERVAL_MS + 50);
    });
  });
}
// the first-visit card's pair: the visitor's city (the first city in the
// visitor's country, else the page's first) beside the first mixed city,
// whatever the turn, so the pair is the same on every screen and visit;
// where the page offers no mixed city, two cities of the visitor's country,
// else the first two cities the page offers
function readyPairCities(cities, bbox) {
  const list = cities || [];
  const home = cityInBox(list, bbox) || list[0] || null;
  const mixed = home ? mixedCity(list, [home], 0) : null;
  if (home && mixed) return [home, mixed];
  if (Array.isArray(bbox) && bbox.length === 4) {
    const [west, south, east, north] = bbox;
    const inside = list.filter((city) => {
      const [lng, lat] = city.coords || [];
      const inLng = west <= east ? lng >= west && lng <= east : lng >= west || lng <= east;
      return inLng && lat >= south && lat <= north;
    });
    if (inside.length >= 2) return inside.slice(0, 2);
  }
  return list.length >= 2 ? list.slice(0, 2) : null;
}
// the visitor's country from the device's time zone (no prompt), for the
// first-visit card's starts; null when the zone names none
function visitorCountryCode() {
  const table = window.POW_TZ_HOME;
  if (!table || !table.zones) return null;
  try {
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    return zone ? table.zones[zone] || null : null;
  } catch (err) {
    return null;
  }
}
// the first preset city inside a country's box, else null
function cityInBox(cities, bbox) {
  if (!Array.isArray(bbox) || bbox.length !== 4) return null;
  const [west, south, east, north] = bbox;
  return (cities || []).find((city) => {
    const [lng, lat] = city.coords || [];
    const inLng = west <= east ? lng >= west && lng <= east : lng >= west || lng <= east;
    return inLng && lat >= south && lat <= north;
  }) || null;
}
// the first-visit card's three starts, beside Got it: Near me, a city (in
// the visitor's country on the global map, this country's own on a country
// page) and this country's census where a page has one. each closes the card
// and opens with an answer in view
async function addOnboardStarts() {
  if (!onboard || !onboardDismiss) return;
  const actions = onboard.querySelector(".onboard-actions");
  if (!actions || actions.querySelector(".onboard-starts")) return;
  const starts = [];
  if (nearMe && nearMe.style.display !== "none") {
    starts.push({ label: "Near me", run: () => nearMe.click() });
  }
  let city = null;
  let census = null;
  let compareStart = null;
  if (HAS_CENSUS) {
    city = cityPresets[0] || null;
    census = { label: `Open the ${(RC.dataNoun || "census").toLowerCase()}`, run: () => openCensusStart() };
    // a ready comparison of two areas, named once the census has loaded
    compareStart = { label: "Compare two areas", className: "onboard-start-compare", run: () => openReadyCompare() };
  } else {
    const code = visitorCountryCode();
    let entry = null;
    if (code) {
      try {
        // the global page already holds the registry as a script; the json
        // is read only where it does not
        let doc = window.POW_COUNTRY_REGISTRY || null;
        if (!doc) {
          const res = await fetch(`${SHARED_BASE}data/country-registry.json`);
          doc = res.ok ? await res.json() : null;
        }
        entry = ((doc && doc.countries) || []).find((c) => c.code === code) || null;
      } catch (err) {
        entry = null;
      }
    }
    city = entry ? cityInBox(cityPresets, entry.bbox) : null;
    if (!city && entry && Array.isArray(entry.centre)) {
      city = { label: entry.name, coords: [entry.centre[1], entry.centre[0]], zoom: Math.max(entry.zoom || 6, 11) };
    }
    if (entry && entry.page && RC.regionsBase) {
      const href = `${RC.regionsBase}${entry.code}/index.html#census=open`;
      // the visitor has met the first-visit card here: the country page
      // opens on its census, not on a card of its own
      const seenKey = onboardStorageKey({ countryCode: entry.code });
      census = { label: `${entry.name}'s census`, href, before: () => { try { localStorage.setItem(seenKey, "1"); } catch (err) { /* the country page hides its card itself */ } } };
    }
  }
  if (city) starts.push({ label: `Traditions in ${city.label}`, run: () => startAtCity(city) });
  if (census) starts.push(census);
  // the global map's one ready pair: two city views side by side, opened
  // through the pair link's own form
  if (!HAS_CENSUS) {
    const registry = window.POW_COUNTRY_REGISTRY || null;
    const home = visitorCountryCode();
    const entry = home && registry ? (registry.countries || []).find((c) => c.code === home) : null;
    const pair = readyPairCities(cityPresets, entry ? entry.bbox : null);
    if (pair) starts.push({ label: `Compare ${pair[0].label} and ${pair[1].label}`, className: "onboard-start-pair", run: () => openReadyPair(pair[0], pair[1]) });
    const mixed = mixedCity(cityPresets, [city, ...(pair || [])], mixedTurn());
    if (mixed) starts.push({ label: `Visit ${mixed.label}`, title: "Many traditions close together", className: "onboard-start-mixed", run: () => startAtCity(mixed) });
  }
  if (RC.showTiltControl && hasMaptilerKey && RC.homeView !== "world") starts.push({ label: "World · Satellite", href: "?style=satellite" });
  if (compareStart) starts.push(compareStart);
  if (!HAS_CENSUS && powPanelOn()) {
    starts.push({ label: "Contribute", className: "onboard-start-help", run: () => setContributeOpen(true, IS_MOBILE ? contributeGo : contributeToggle) });
  }
  if (!starts.length) return;
  const group = document.createElement("div");
  group.className = "onboard-starts";
  group.setAttribute("role", "group");
  group.setAttribute("aria-label", "Ways to start");
  starts.forEach((start) => {
    const el = document.createElement(start.href ? "a" : "button");
    if (start.href) el.href = start.href;
    else el.type = "button";
    el.className = start.className ? `onboard-start ${start.className}` : "onboard-start";
    el.textContent = start.label;
    // a start whose words do not name its place says where it goes
    if (start.title) el.setAttribute("aria-label", `${start.label}: ${start.title}`);
    el.addEventListener("click", () => {
      onboardStartTaken = true;
      hideOnboard(true);
      if (start.before) start.before();
      if (start.run) start.run();
    });
    group.appendChild(el);
  });
  actions.insertBefore(group, actions.firstChild);
  actions.classList.toggle("onboard-actions-odd", (starts.length + 1) % 2 === 1);
}
// this country's census as a start: the layer on and its panel open
function openCensusStart() {
  if (!HAS_CENSUS) return;
  Promise.resolve(censusState.enabled ? null : setCensusEnabled(true)).catch(() => {}).finally(() => {
    censusFoldedForOnboard = false;
    censusPanelOpen = true;
    syncCensusPanel();
    if (typeof syncCensusChrome === "function") syncCensusChrome();
    focusCensusPanel();
  });
}
if (onboard && onboard.classList.contains("visible")) void addOnboardStarts().then(() => { if (HAS_CENSUS && censusActive()) nameReadyCompare(); });
// a link from the global map's start opens this country's census panel
if (HAS_CENSUS && readHashParam("census") === "open") {
  writeHashParam("census", null);
  // arriving by a start, the visitor has met the first-visit card already
  hideOnboard(true);
  map.once("idle", () => openCensusStart());
}

// "Resume where you were": the last view chosen by hand, with its tradition
// shown alone and, on a country page, its census measure and year, kept in
// this browser only. a view from Near Me, or one within 2 km of a location
// fix, is never kept
const RESUME_KEY = `pow-resume-${String(RC.countryCode || "global").toLowerCase()}`;
const RESUME_NEAR_FIX_METRES = 2000;
function resumeAllowed(centre, fixes, nearMeView) {
  if (nearMeView) return false;
  return !(fixes || []).some((fix) => haversineMetres(fix, centre) < RESUME_NEAR_FIX_METRES);
}
function keepResumeView() {
  const c = map.getCenter();
  const centre = [c.lng, c.lat];
  const nearMeView = placesIsOpen() && placesContext && placesContext.kind === "user";
  if (!resumeAllowed(centre, allSessionFixes(), nearMeView)) {
    forgetResumeView(false);
    return;
  }
  const view = {
    c: [Number(c.lng.toFixed(5)), Number(c.lat.toFixed(5))],
    z: Number(map.getZoom().toFixed(2)),
    f: traditionFocus || null,
    d: HAS_CENSUS && censusState.enabled && !pulotuState.active ? `${censusState.metric}:${censusState.year}` : null
  };
  try {
    localStorage.setItem(RESUME_KEY, JSON.stringify(view));
  } catch (err) {
    // storage refused: nothing is kept
  }
}
function storedResumeView() {
  try {
    const view = JSON.parse(localStorage.getItem(RESUME_KEY) || "null");
    if (!view || !Array.isArray(view.c) || !view.c.every(Number.isFinite) || !Number.isFinite(view.z)) return null;
    return view;
  } catch (err) {
    return null;
  }
}
// what Forget says it forgot: the view, the pair, or both
function resumeForgottenWords(view, pair) {
  if (view && pair) return "Forgotten on this device: the view and the pair";
  if (pair) return "Forgotten on this device: the pair";
  return "Forgotten on this device: the view";
}
function forgetResumeView(hideOffer = true) {
  try {
    localStorage.removeItem(RESUME_KEY);
  } catch (err) {}
  if (hideOffer) removeResumeOffer();
}
// the resume offer goes through one removal: its watchers end with it, and a
// focus inside it moves to the summary pill (or the next control in the
// bar), never to the page's body
function removeResumeOffer() {
  const offer = document.getElementById("resume-offer");
  if (!offer) return;
  if (typeof offer.removeOffer === "function") offer.removeOffer();
  else offer.remove();
}
map.on("moveend", (event) => {
  if (event && event.originalEvent) keepResumeView();
});
function resumeView(view) {
  map.jumpTo({ center: view.c, zoom: view.z });
  if (view.f) setTraditionFocus(view.f);
  if (HAS_CENSUS && view.d) {
    const [metric, year] = String(view.d).split(":");
    if (CENSUS_METRICS[metric]) {
      censusState.metric = metric;
      if (censusMetricSelect) censusMetricSelect.value = metric;
    }
    const y = Number(year);
    syncCensusYearSelect();
    if (Number.isInteger(y)) setCensusYear(y);
    applyCensusPaint();
  }
}
{
  const view = storedResumeView();
  // a link's own view comes first; the offer waits for a plain visit, and
  // for the first-visit card to be put away: while the card shows it wins
  // the visit, so no finger meant for Forget lands on one of its starts
  const offerResume = () => {
    const view = storedResumeView();
    if (!view && !pinnedView) return;
    if (document.getElementById("resume-offer")) return;
    const offer = document.createElement("div");
    offer.id = "resume-offer";
    offer.className = "shell-pill";
    offer.setAttribute("role", "region");
    offer.setAttribute("aria-label", "Resume where you were");
    // a view pinned on an earlier visit: the pair reopens by name
    const pairWords = pinnedView ? `Reopen the pair with ${pinViewPhrase(pinViewName(pinnedView.label, "Pinned view"))}` : "";
    // one row: the way back, a short note where there is room, and Forget as
    // a button that says what it forgets
    // with a pair kept too, each way back has a short name, so the offer
    // stays one row; the pair's button keeps the pinned view's name for a
    // screen reader and on hover
    offer.innerHTML =
      (view ? `<button type="button" class="resume-go">${pairWords ? "Resume view" : "Resume where you were"}</button>` : "") +
      (pairWords ? `<button type="button" class="resume-pair" aria-label="${escText(pairWords)}" title="${escText(pairWords)}">Reopen the pair</button>` : "") +
      `<span class="resume-note" aria-hidden="true">Kept on this device</span>` +
      `<button type="button" class="resume-forget" aria-label="Forget, kept on this device">Forget</button>`;
    const chrome = document.querySelector(".map-chrome") || document.body;
    chrome.appendChild(offer);
    let attribWatch = null;
    let liftOffer = null;
    const onDrag = () => removeOffer();
    const removeOffer = () => {
      if (!offer.isConnected) return;
      const hadFocus = offer.contains(document.activeElement);
      if (attribWatch) attribWatch.disconnect();
      if (liftOffer) window.removeEventListener("resize", liftOffer);
      map.off("dragstart", onDrag);
      offer.remove();
      if (hadFocus) {
        const next = [countsToggle, document.getElementById("bar-search"), document.getElementById("near-me")]
          .find((el) => el && el.getClientRects().length && !el.closest("[hidden]"));
        if (next) next.focus({ preventScroll: true });
      }
    };
    offer.removeOffer = removeOffer;
    const go = offer.querySelector(".resume-go");
    if (go) go.addEventListener("click", () => {
      removeOffer();
      hideOnboard(true);
      const apply = () => resumeView(view);
      if (map.loaded()) apply();
      else map.once("load", apply);
    });
    const pairGo = offer.querySelector(".resume-pair");
    if (pairGo) pairGo.addEventListener("click", () => {
      removeOffer();
      hideOnboard(true);
      // the pair opens beside the view the visitor last chose, or beside the
      // pinned view's own camera when none is kept
      const apply = () => {
        if (view) resumeView(view);
        else map.jumpTo({ center: pinnedView.c, zoom: pinnedView.z });
        map.once("idle", () => {
          updateCounts();
          setTimeout(() => { if (pinnedView) openPairSheet(countsToggle); }, COUNTS_MIN_INTERVAL_MS + 50);
        });
      };
      if (map.loaded()) apply();
      else map.once("load", apply);
    });
    // Forget clears everything the offer names: the view and the pair
    offer.querySelector(".resume-forget").addEventListener("click", () => {
      const hadPair = Boolean(pinnedView);
      forgetResumeView(true);
      if (hadPair) keepPinnedView(null);
      showClickHint(resumeForgottenWords(Boolean(view), hadPair), { durationMs: 2400 });
    });
    // the open credits keep their corner: the offer sits above them, and
    // comes back down when they fold
    liftOffer = () => {
      const open = document.querySelector(".maplibregl-ctrl-attrib.maplibregl-compact-show");
      const top = open ? open.getBoundingClientRect().top : 0;
      offer.style.setProperty("--offer-above", open && top > 0 ? `${Math.round(window.innerHeight - top + 8)}px` : "0px");
    };
    liftOffer();
    const attribCtl = document.querySelector(".maplibregl-ctrl-attrib");
    if (attribCtl && typeof MutationObserver === "function") {
      attribWatch = new MutationObserver(liftOffer);
      attribWatch.observe(attribCtl, { attributes: true, attributeFilter: ["class"], childList: true, subtree: true });
    }
    window.addEventListener("resize", liftOffer);
    // the first move by hand answers the offer
    map.on("dragstart", onDrag);
  };
  if ((view || pinnedView) && !readHashParam("map") && !readHashParam("place")) {
    if (onboard && onboard.classList.contains("visible")) afterOnboard = offerResume;
    else offerResume();
  }
}

// ── keyboard ───────────────────────────────────────────────────────
// the order a keyboard meets the page: a link to search first, then the bar
// and the summary pill, the links and theme at the top right, and Reset
// map, then the map with its controls, then the credit links (the map's own
// last control). each sits above the map at a z-index of its own, so moving
// it ahead of the map in the document changes no drawing
{
  const mapEl = document.getElementById("map");
  const parent = mapEl && mapEl.parentElement;
  if (parent) {
    const skip = document.createElement("a");
    skip.id = "skip-to-search";
    skip.className = "skip-link";
    skip.href = "#searchInput";
    skip.textContent = "Skip to search";
    skip.addEventListener("click", (event) => {
      event.preventDefault();
      setDockOpen(true);
      if (searchInput) searchInput.focus();
    });
    const bar = document.getElementById("bottom-actions");
    const summary = (countsToggle && countsToggle.closest("#top-left-controls, #counts-wrap")) || null;
    // the first-visit card first, then the summary and the census controls
    // that sit at the top, then the bar and the corners
    const onboardEl = document.getElementById("onboard");
    const censusEl = document.getElementById("top-center-controls");
    parent.insertBefore(skip, mapEl);
    if (onboardEl && onboardEl.parentElement === parent) parent.insertBefore(onboardEl, mapEl);
    if (summary && summary.parentElement === parent) parent.insertBefore(summary, mapEl);
    if (censusEl && censusEl.parentElement === parent) parent.insertBefore(censusEl, mapEl);
    if (bar) parent.insertBefore(bar, mapEl);
    ["wordmark", "corner-refresh", "dock", "places-panel", "contribute-panel"].forEach((id) => {
      const el = document.getElementById(id);
      if (el && el.parentElement === parent) parent.insertBefore(el, mapEl);
    });
  }
}
// escape closes an open card: focus goes back to the list row it came from,
// or to the map
document.addEventListener("keydown", (event) => {
  if (event.key !== "Escape" || !activePlacePopup || !activePlacePopup.isOpen()) return;
  const popupEl = activePlacePopup.getElement();
  if (!popupEl || !popupEl.matches(".place-card-popup, .census-card-popup")) return;
  // a list or menu open inside the card answers its own escape
  if (popupEl.contains(document.activeElement) && document.activeElement.matches("select, input")) return;
  const back = popupEl.querySelector(".card-back");
  if (back) {
    back.click();
    return;
  }
  const opener = cardReturn;
  cardReturn = null;
  activePlacePopup.remove();
  const row = opener && opener.key && placesList && placesIsOpen()
    ? Array.from(placesList.querySelectorAll(".place-row")).find((b) => b.getAttribute("data-key") === opener.key) : null;
  const target = row || (opener && opener.el && document.contains(opener.el) && opener.el.offsetParent !== null ? opener.el : null);
  if (target) {
    target.focus({ preventScroll: true });
    return;
  }
  // an area card goes back to the census controls that show
  if (popupEl.matches(".census-card-popup")) {
    const census = ["census-area-input", "census-select-area", "census-fold", "census-toggle"]
      .map((id) => document.getElementById(id)).find((el) => el && el.offsetParent !== null && el.getClientRects().length);
    if (census) {
      census.focus({ preventScroll: true });
      return;
    }
  }
  const canvas = map.getCanvas();
  if (canvas) canvas.focus({ preventScroll: true });
});

// ── the map's service worker ───────────────────────────────────────
// apps/map-sw.js keeps the page, its scripts and styles and recent tiles in
// this browser, so a repeat visit paints at once and a reload without a
// connection shows the last view. apps/sw-switch.json withdraws it: with
// "enabled": false the page unregisters the worker and deletes its caches.
// an unreadable switch (offline, say) registers nothing new and leaves a
// worker already in place as it is
const MAP_SW_SCRIPT = document.currentScript || document.querySelector('script[src*="_shared/region-map."]');
// the stamp this runtime was loaded under, so the kit can tell which runtime
// a page is running after an update (an older runtime leaves it unset)
try { window.__POW_RUNTIME_V__ = new URL(MAP_SW_SCRIPT.src).searchParams.get("v"); } catch {}
// whether the worker answered this page's own load (a repeat visit)
const MAP_SW_CONTROLLED_AT_LOAD = typeof navigator !== "undefined" && Boolean(navigator.serviceWorker && navigator.serviceWorker.controller);
async function withdrawMapWorker() {
  const registrations = await navigator.serviceWorker.getRegistrations();
  await Promise.all(registrations
    .filter((reg) => [reg.active, reg.waiting, reg.installing].some((w) => w && /\/map-sw\.js$/.test(new URL(w.scriptURL).pathname)))
    .map((reg) => reg.unregister()));
  if (window.caches) {
    const names = await caches.keys();
    await Promise.all(names.filter((name) => name.startsWith("pow-map-")).map((name) => caches.delete(name)));
  }
}
async function startMapWorker(workerUrl) {
  let enabled = null;
  try {
    const res = await fetch(new URL("sw-switch.json", workerUrl).href, { cache: "no-store" });
    if (res.ok) {
      const flag = await res.json();
      if (flag && typeof flag.enabled === "boolean") enabled = flag.enabled;
    }
  } catch (err) {
    enabled = null;
  }
  if (enabled === false) {
    await withdrawMapWorker();
    return;
  }
  if (enabled !== true) return;
  const registration = await navigator.serviceWorker.register(workerUrl.href, { scope: new URL("./", workerUrl).pathname, updateViaCache: "none" });
  // the first visit loaded before the worker answered: it is told what the
  // page loaded, so a first reload without a connection finds them
  const urls = [location.href.split("#")[0]]
    .concat(Array.from(document.querySelectorAll('script[src], link[rel="stylesheet"][href]'), (el) => el.src || el.href))
    .filter((href) => href && href.startsWith(location.origin));
  // and the public tiles, glyphs and style files the opening view drew, so
  // the next visit without a connection draws the same view
  const entries = typeof performance !== "undefined" && performance.getEntriesByType ? performance.getEntriesByType("resource") : [];
  const resources = entries.map((entry) => entry.name);
  // the place tiles that came back empty, which the worker keeps as they are
  const empty = entries.filter((entry) => entry.responseStatus === 204).map((entry) => entry.name).slice(-80);
  const opening = resources
    .filter((href) => /^https:/.test(href) && !href.startsWith(location.origin))
    .slice(-160);
  // and the data files it fetched, so the worker asks only for those
  const loaded = resources.filter((href) => href.startsWith(location.origin) && /\/data\/[^?#]+\.(json|geojson)(\?|$)/.test(href));
  const ready = await navigator.serviceWorker.ready;
  const worker = ready.active || registration.active;
  // and the basemap style and tile lists map-boot.js holds, handed over as
  // data, so the worker need not ask for them
  if (worker) worker.postMessage({ type: "warm", urls, opening, loaded, held: heldBasemapFiles(window.PowBoot), empty });
  // then the pages a visitor may open next, so they too open offline
  const pages = idleWarmPages({
    here: location.href,
    regionsBase: REGIONS_BASE,
    guidesBase: SHARED_BASE.replace(/shared\/$/, "guides/"),
    countryCode: RC.countryCode || null,
    homeCode: HOME_CAMERA ? HOME_CAMERA.code : null,
    pageCodes: (registryCountries() || []).filter((c) => c && c.page).map((c) => String(c.code || "").toLowerCase())
  });
  // a first visit keeps the other map page (a small page whose scripts the
  // browser already holds) and the definition guide alone, the one the
  // summary's "About these counts" opens; the evidence guide waits for a
  // visit the worker already answered, so a first visit downloads little
  // beyond its own view
  const warmNow = MAP_SW_CONTROLLED_AT_LOAD ? pages : firstVisitWarmPages(pages);
  // the country switcher does not fetch ahead a page the worker keeps, and
  // the worker does not keep again a page the switcher has already fetched
  // ahead, so a first visit fetches each page once
  if (worker) window.__powWorkerPages = new Set(warmNow.map(pagePathKey));
  // they wait until the map has drawn its view and the page has fetched
  // nothing for a few seconds, then for an idle moment, so the guide never
  // shares the connection with the opening view
  if (worker && warmNow.length) whenPageQuiet(() => {
    const ahead = new Set(Array.from(document.querySelectorAll('link[rel="prefetch"]'), (link) => pagePathKey(link.href)));
    const urls = warmNow.filter((href) => !ahead.has(pagePathKey(href)));
    if (urls.length) worker.postMessage({ type: "warm-pages", urls });
  });
}
// a page's address as one key, with or without its index.html
function pagePathKey(href) {
  try {
    return new URL(href, location.href).pathname.replace(/index\.html$/, "");
  } catch (err) {
    return "";
  }
}
// run once the map is idle and the page has started no fetch for QUIET_TICKS
// checks QUIET_TICK_MS apart, then at the browser's next idle moment
const QUIET_TICK_MS = 2000;
const QUIET_TICKS = 2;
let pageFetches = 0;
try {
  new PerformanceObserver((list) => { pageFetches += list.getEntries().length; }).observe({ type: "resource" });
} catch (err) {
  // no observer: the map's own idle decides alone
}
function whenPageQuiet(run) {
  let seen = -1;
  let still = 0;
  const tick = () => {
    const quiet = pageFetches === seen && map.loaded();
    still = quiet ? still + 1 : 0;
    seen = pageFetches;
    if (still < QUIET_TICKS) {
      setTimeout(tick, QUIET_TICK_MS);
      return;
    }
    if ("requestIdleCallback" in window) window.requestIdleCallback(run, { timeout: 5000 });
    else run();
  };
  setTimeout(tick, QUIET_TICK_MS);
}
// the style and tile lists map-boot.js fetched for the opening view, as
// [{ url, json }]
function heldBasemapFiles(boot) {
  const out = [];
  if (boot && boot.held && boot.held.style && typeof boot.held.url === "string") out.push({ url: boot.held.url, json: boot.held.style });
  Object.entries((boot && boot.tilejson) || {}).forEach(([url, json]) => {
    if (json && typeof json === "object") out.push({ url, json });
  });
  return out;
}
// on a first visit, the map pages of that list and the definition guide
function firstVisitWarmPages(pages) {
  return (pages || []).filter((href) => !/\/guides\//.test(String(href)) || /\/guides\/definition\.html$/.test(String(href)));
}
// the pages worth keeping for a visit without a connection: from the global
// map, the page of the visitor's own country (named by the time zone) where
// it has one; from a country page, the global map; and from either, the
// definition and evidence guides the cards link to
function idleWarmPages({ here, regionsBase, guidesBase, countryCode, homeCode, pageCodes }) {
  const out = [];
  const add = (path) => {
    try {
      out.push(new URL(path, here).href);
    } catch (err) {
      // not an address
    }
  };
  if (countryCode) add(`${regionsBase}../global/`);
  else if (homeCode && (pageCodes || []).includes(String(homeCode).toLowerCase())) add(`${regionsBase}${String(homeCode).toLowerCase()}/`);
  add(`${guidesBase}definition.html`);
  add(`${guidesBase}ra.html`);
  return out;
}
if (MAP_SW_SCRIPT && MAP_SW_SCRIPT.src && window.isSecureContext && "serviceWorker" in navigator) {
  const workerUrl = new URL("../../map-sw.js", MAP_SW_SCRIPT.src);
  afterLoadWhenIdle(() => void startMapWorker(workerUrl).catch(() => {}));
}
