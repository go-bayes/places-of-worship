// source-level checks for the tiles client (the openstreetmap edition of
// 2026-09-01): the shared runtime reads the grid-thinned overview and the
// places tier (z6-7 thinned), the counts panel says "places shown" below
// zoom 8, the possible or former archive is a separate source drawn only in
// its points mode, the RA and review portals read per-country ra-dots
// archives, and every page loading a changed script carries the bumped
// cache-busting query. browser behaviour is checked separately in the pull
// request; these checks stop the wiring regressing.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const apps = path.join(__dirname, "..", "..");
const read = (...parts) => fs.readFileSync(path.join(apps, ...parts), "utf8");

const runtime = read("regions", "_shared", "region-map.js");
const verification = read("regions", "nz", "js", "verification-map.js");
const review = read("regions", "nz", "js", "review-map.js");
const unvalidated = read("regions", "nz", "js", "unvalidated-places.js");

// shared runtime: versioned places tier (z6-7 grid-thinned, z8-18 identical to
// the live tier), source minzoom still 6 so nothing below z6 is requested
assert.match(runtime, /places: "https:\/\/tiles\.placemap\.org\/places-v2-20260901-grid\/\{z\}\/\{x\}\/\{y\}"/);
assert.doesNotMatch(runtime, /tiles\.placemap\.org\/places\/\{z\}/);
assert.doesNotMatch(runtime, /20260722/, "no july archive is read");
const placesSource = runtime.slice(runtime.indexOf("map.addSource(SOURCES.places"), runtime.indexOf("map.addLayer({\n    id: LAYERS.places"));
assert.match(placesSource, /tiles: \[CONFIG\.tiles\.places\],\s+minzoom: 6,\s+maxzoom: 18,/);

// the RA layers read the versioned grid places tier (immutable), from zoom 8 for a country with a set
assert.match(unvalidated, /const PLACES_TILE_URL = `https:\/\/tiles\.placemap\.org\/places-v2-\$\{TILES_VERSION\}-grid\/\{z\}\/\{x\}\/\{y\}`;/);
assert.match(unvalidated, /const PLACES_MIN_ZOOM = 8;/);

// shared runtime: versioned grid-thinned overview, source maxzoom 5, layer still to 6
assert.match(runtime, /overview: "https:\/\/tiles\.placemap\.org\/places-overview-v2-20260901-grid\/\{z\}\/\{x\}\/\{y\}"/);
assert.doesNotMatch(runtime, /tiles\.placemap\.org\/places-overview\//);
assert.doesNotMatch(unvalidated, /20260722/, "the portals read no july archive");

// the possible or former archive: its own source and layer name, from zoom
// 8, added only by the mode, and kept out of every count and the portals
assert.match(runtime, /possible: "https:\/\/tiles\.placemap\.org\/places-v2-20260901-possible\/\{z\}\/\{x\}\/\{y\}"/);
assert.match(runtime, /possible: "places_possible",/);
const possibleSource = runtime.slice(runtime.indexOf("map.addSource(SOURCES.possible"), runtime.indexOf("// beneath the place dots, whether"));
assert.match(possibleSource, /tiles: \[CONFIG\.tiles\.possible\],\s+minzoom: POSSIBLE_MIN_ZOOM,\s+maxzoom: 18,/);
assert.match(runtime, /const POSSIBLE_MIN_ZOOM = 8;/);
// the counts query one layer, the overview or the places, never the rings
assert.match(runtime, /const preferredLayer = zoom < 6 \? LAYERS\.overview : LAYERS\.places;\n\s*return \[preferredLayer\];/);
assert.match(runtime, /const layers = summaryLayers\(zoom, mode\)\.filter\(\(id\) => map\.getLayer\(id\)\);\n\s*const features = layers\.length \? map\.queryRenderedFeatures\(\{ layers \}\) : \[\];/);
assert.doesNotMatch(verification, /places_possible|-possible\//, "the ra portal never requests the rings");
assert.doesNotMatch(review, /places_possible|-possible\//, "the review portal never requests the rings");
// a grid-thinned dot counts the places it stands for (unless a failed tile's
// stand-in is counted dot by dot), and a tap on one zooms in
assert.match(runtime, /const places = !opts\.single && Number\.isFinite\(n\) && n > 1 \? n : 1;/);
assert.match(runtime, /function isRepresentativeDot\(props\)/);
assert.match(runtime, /if \(isRepresentativeDot\(props\)\) \{\n\s*zoomToRepresentative\(coords\);\n\s*return;/);
const source = runtime.slice(runtime.indexOf("map.addSource(SOURCES.overview"), runtime.indexOf("map.addLayer({\n    id: LAYERS.overview"));
assert.match(source, /maxzoom: 5,/);
const layer = runtime.slice(runtime.indexOf("id: LAYERS.overview,"), runtime.indexOf("if (IS_MOBILE && !overviewMobileHandlerAttached)"));
assert.match(layer, /maxzoom: 6,/);
// the module keeps no country-conditional logic for the tier
assert.doesNotMatch(runtime, /ra-dots/);

// the counts line: "shown at this zoom" below zoom 8 (the overview below 6,
// the places tier's sample at z6-7), "mapped places" from 8; the layer still
// switches at 6
assert.match(runtime, /function renderCounts\(summary\)/);
assert.match(runtime, /s\.sampled \? `\$\{total\.toLocaleString\("en-NZ"\)\} shown at this zoom` : summaryTotalLine\(total, summaryArea, summaryAreaIsCity\)/);
assert.match(runtime, /const SAMPLED_BELOW_ZOOM = 8;/);
assert.match(runtime, /placesCountsSampled\(zoom, drawnPlacesTileZooms\(\)\)/);
assert.match(runtime, /renderCounts\(summaryState\);/);
assert.doesNotMatch(runtime, /renderCounts\(counts, zoom < SAMPLED_BELOW_ZOOM\)/);
assert.doesNotMatch(runtime, /renderCounts\(counts, zoom < 6\)/);
assert.match(runtime, /const preferredLayer = zoom < 6 \? LAYERS\.overview : LAYERS\.places;/);

// portals: the country is handed to the module; the filter is gone
assert.doesNotMatch(verification, /overviewKeep/);
// (with the light streets edge test beside the country, 2026-11-20)
assert.match(verification, /createLayers\(L, \{\s*countryCode: ownIso === "ZZ" \? "" : ownIso,\s*edged: \(\) => this\.markEdgesWanted\(\),\s*\}\)/);
assert.match(review, /createLayers\(L, \{ countryCode: tileIso, edged: \(\) => places\.edgeWanted\(map\) \}\)/);
assert.match(review, /registry\?\.iso2 \|\| options\.countryCode/);
assert.doesNotMatch(unvalidated, /overviewKeep/);

const raGuide = read("guides", "ra.html");
assert.match(raGuide, /At zooms 0–6, a dot can represent several nearby places and tapping it zooms in\./);
assert.match(raGuide, /At zoom 7,[^.]+opens the popup for the OpenStreetMap record/);
assert.match(raGuide, /From zoom 8, every place has its own dot and popup\./);
assert.match(raGuide, /a popup shows the record’s name when OpenStreetMap supplies one/);
assert.match(runtime, /place dots show OpenStreetMap places as at 1 September 2026/);
assert.match(runtime, /the OpenStreetMap snapshot as at 1 September 2026 is hidden/);
assert.doesNotMatch(runtime, /census-legend-note[^\n]*today's/);

// every html page that loads a changed script carries the bumped query
// the stamp the global map page loads the runtime under (round 5 repair)
function runtimeStampFromPages() {
    const html = fs.readFileSync(path.join(apps, "global", "index.html"), "utf8");
    const found = [...html.matchAll(/region-map\.min\.js\?v=(\w+)/g)].map((m) => m[1]);
    assert.ok(found.length > 0, "the global map page loads the runtime under a stamp");
    assert.equal(new Set(found).size, 1, `the global map page names one runtime stamp: ${found.join(", ")}`);
    return found[0];
}
// scripts with later changes carry their own stamps
const stamps = {
    // the runtime's stamp is read from the global map page, so a restamp of the
    // runtime does not need this record changed; every other page must carry the same
    "region-map.min.js": runtimeStampFromPages(), // the stamp's history: the round 4 repair's panel under a new stamp (the denomination list, a nomination's country before save, discarded readings); before that, the model toggle's stamped module and lane b's restamp after the merge; before that, the lane-3 screen, the sample's keys and the panel's own styles under a new panel stamp; before that, the signed-in panel loaded under its own stamp and the runtime's stamp readable by the kit; before that, Near Me's refusal message names the browser app's Location setting on an iPhone or iPad; before that, one Near Me request at a time with every way out ending it, every fix at a new place kept, the address and Data link rewritten on a fix, ready counts not read after a move, and the census panel and a card in the phone's one-sheet rule; before that, Near Me kept waiting through no position or a timeout, a precise fix given 20 s and a coarse position asked for once; before that, Try again asking afresh once a request has gone unanswered past the wait; before that, the search sheet closing the summary and every other sheet on a phone, a pin's record judged near a fix from the map's own centre and the middle of its box, every fix this session (the current one included) in the address, links and hand-over, census layers built for the level chosen by the time the style loads, one press doing one thing while an area is chosen, the pair's lead saying when a tradition with too few places shows a wider gap, ready counts read after a failed tile has had time to mark coverage; before that, the outlined status kept to its own pair, layer calls held until the style exists, size checks once a frame, the shapes note giving way to an open panel, a tap choosing the second area while it is chosen, recorded starts closed by a report, the pair's lead held to a gap of 3 points, the report pin's card clear of the banner, a pin named by its search, the pin's record and links without a precise box near a fix, census changes only between years that both have values, ready pairs checked as the summary is, Try again by the control's state, Forget clearing the view and the pair and one removal for the resume offer, the plainer basemap when no style has come by the end of the wait, one list for the census layers and an approximate place's card without exact links; before that, the resume offer held while the first-visit card shows, a sheet that opens putting the card away, Reset zoom while the page is pinch-zoomed, the phone's census switch and Near Me's words for each way location fails, with Try again; before that, both views fitted above a phone's sheet with room for its line; before that, a short pair's rows first with the totals under them, ready pairs counted by each place's point; before that, ready pairs counted in fixed boxes, a pair too far apart to outline said so with a way to each view, the comparison's count in its list and the pill, the folded pair actions on a phone, the copied finding with its link, census spans across a change of basis, the area card's count of places, a point chosen in place of a location, a single named other tradition read as itself, the decade link naming what was listed, and the census shading and tradition shapes at an idle moment after the places draw; before that, one dark panel at a time on a desktop through one opener with focus on its heading, the pair sheet's fixed head and one scrolling body, its rule said once when the columns count alike, its columns stacked when narrow, views named without repeats and by country at national zoom, its cities spelt out, Compare with another city as a prompt, both views fitted above a phone's sheet, Show these places listing the counted places, the report banner short with the pin card clear above it, the resume offer's short pair label, the last Look wider step said plainly with a search, the switcher and the worker fetching each page once, and the chrome measured without a forced layout; before that, the pair comparing like with like (each column's counting rule under its name, counts alone with the difference in rules first, rows by the size of the difference, the two names as its title, views named by suburb and city, each side's places listed with the way back, Use the same rule for both and Show both views), one dark panel at a time on a desktop, the summary's coverage folded on a short screen with (sample) kept on the pill, Look wider from Near me to a view's width, the capital and largest city of every listed country, a city before the lookup row, the shorter placeholder to 420 px, decade targets as buttons that name their decades and count, Show these places, the pin card named by street and suburb with its directions note under the link, the pill in two lines, the resume offer in one row, the desktop card's More, the one-time note on shapes, Somewhere mixed, Compare with another city and the area card's largest change; before that, the pair read once (counts alone under 20 places, else the largest difference among traditions with enough places, else alike), both census years kept by a country pair link, non-faith tags folded out of the traditions, the pill shortened by whole clauses, the pin's street read from the loaded tiles, decade targets at least 24 px wide, Look wider to its limit, the pin card kept clear in landscape, a list link for each tied decade, cities typed at world zoom and the runtime minified as one scope; before that, what the summary's total covers beside it and About these counts in the summary, the pinned pair named as views with counts and a too-small note, each column's places layer and census year in the link, the decade bars with their list and the way back to them, the other traditions' nearest places, Escape closing the summary, the first census's note, the census measure cut at whole words, the pin's moves said as distance and direction, the report pin's next step, census areas from a cached country page, Look wider, lookups that name their service and limit, directions from the pin's card only, the map's own place names in search, shapes over the dots at city zoom, the census parsed after the places show and the definition guide kept on a first visit; before that, New Zealand's first-visit compare start opening the two areas, the credits folded on a very short screen, the compare offer gone once the view leaves the area or a comparison opens, the pin moved and announced by the arrow keys, a heading for the search panel, the pair sheet's actions as its foot, the summary's changing line below its disclosure on a short phone, and the guides kept for offline use only from a repeat visit; before that, the summary with its total under the heading, one disclosure for the rest and a one-line snapshot footer, swatches in the map's fill colours, the pinned pair in its own sheet with each column's snapshot, scope and recorded-start year, later starts drawn as empty rings and the decade that added the most, Directions back beside Next nearest, the area card from search and from a place card, search ranking a city above places with the suburbs the map draws, the address matches before the map moves, one polite status line, headings and keyboard order, and one sheet at a time on a phone; before that, Pin this view under the address bar's location rule and named by place, the background map's fallback after a network failure or a hung style, the credits button named with its state, the card's two correction links on one line; before that, the comma after the summary's place name inside its button; before that, a lookup lists several places only when its results share the first one's name; before that, the fallback basemap loads after a refused basemap key; before that, census areas compared with each year's note and the snapshot date, a view pinned beside another, misspelt names answered on the device, several address matches before the map moves, a lookup that names its service and can be cancelled, city starts that open their summary, directions with no origin near a fix; before that, the minified runtime, emitted from region-map.js by scripts/build_runtime.mjs, with the basemap style read without its unused sprite sheet; before that, region-map.js at 20261204b: an approximate place drawn as its area, recorded starts in two figures, the search line naming the map's rough centre, buildings only where a page names their tileset and the palette tuned on the basemaps; before that, search that sends nothing until asked, approximate places linked as areas, two census areas compared, recorded starts by decade, english names under local ones, the recorded palette and the correction route's guidance; before that, the home shade at load cut either side of 180°, a change measure kept off the first census, the summary's changing line opening its place, an area's name on the pill, search words for traditions and kinds of place kept on the device, a census start that opens on the census, Escape back to the list row, the top-right links and Reset map before the map in keyboard order, and a failed tile's stand-in counted dot by dot; before that, tradition marks on the dots from street zoom, other traditions as tagged, partial coverage, census change at the first census and the area card's chosen measure, a phone's country page in two rows, first-visit starts, resume, shared place links, the summary's changing line, skip link and Escape, names in their own script, search words kept on the device, the offline banner and the map's service worker; before that, a phone on its side gets the phone layout, cards kept clear of the census bar and panel, the dated card as a record, tag spellings folded into their tradition, search ranked by the view and deduplicated, coarse view in the address near a fix; before that, the opening view kept out of the address, a card no taller than the room between the chrome, the summary replacing an open card on a phone; before that, search suggestions, the split summary, the area chooser, the page's own camera fragment and the first screen before the library; before that, the place card as a record, the list of places, the summary of traditions in view and the honest states; before that, edit in osm at the place; before that, nominate from the map pin: pin card, portal link, card refreshed when outlines land; before that, remove unrendered map controls; before that, a v2 place shown in exactly its counted years, its later foundation counted once
    "datamaps-switcher.js": "20261211a", // a page the map's worker keeps not fetched ahead a second time; before that, the country list's years at 13 px; before that, the country list placed between the summary pill and the bar on a touch screen, its rows reached by arrow keys, a focus ring on the filter and rows, and one sheet at a time on a phone; before that, the global map's country warm waits for the visitor's first press; before that, 44 px filter and footer links on a touch screen; before that, a phone on its side gets the phone rows; before that, the phone panel leads to the country's data; before that, switcher rows prerender and warming waits for activation
    "unvalidated-places.js": "20261124f", // september archives; theme edge redraw at the rounded zoom
    "verification-map.js": "20261202n", // nominate link branch and pin notice; before that, definition 0.1.7 labels, period cards with their own sources, provenance and clearance on every route, the coded claim kinds, the one-body gate and v2 periods with their links; the observation-date check moves to partial-date.js
    "partial-date.js": "20261125a", // the portal's observation-date check, reached by the shared date test
    "rapid-entry-contract.js": "20261125a", // the observation date is a real date from 1000 to 2100
    "function-chain-contract.js": "20261202j", // the v2 frequency list and link context, with the partial-date check exported for the shared date test; a target year before 1000 padded to four digits
    "status-vocabulary.js": "20261202c", // the shared label table of definition 0.1.7, with one glyph table and existence words
    "definition-rules.js": "20261202t", // the rule switches (the line 33 roll-up order on) and open-decision defaults
    "occupancy-contract.js": "20261202t", // derivation v5 (the ruled roll-up order) and the occupancy_v2 checks, bridges refused across a break or one source cited twice, every eligible gap and the bridged link's gap; a year before 1000 padded to four digits
    "occupancy-review.js": "20261202t", // definition 0.1.7 statuses, link lanes, bridging, the v4 rule wording and the confirm gate on a pending row
    "task-presentation.js": "20261015c", // decided-status and reopen-flag helpers
    "convex-task-client.js": "20261202n", // counts calls in flight; before that, reads a v2 set's community links
    "review-portal.js": "20261202t", // confirm left to the server on a row waiting on a newer derivation; review_v2 decisions: findings, typed links, criteria, rulings, the grouping check, a bridge per gap and the rejected-candidate download
    "review-map.js": "20261124f", // osm type and id from a clicked dot; theme control and dot edges on light streets
};
// stylesheets that changed with a script, checked the same way
stamps["maplibre-flat.css"] = "20261213s"; // the legend rows under the switch for places not yet confirmed; before that, the credits' "Sources and credits" link a 44 px target on a phone; before that, recorded starts at half the width on a phone on its side at every height, and the summary's footer scrolling with it on a phone up to 700 px tall; before that, recorded starts at half the screen in landscape and the search dock's blur in WebKit; before that, Reset map and the credits above the resume offer on a phone and Near Me's off state after a refusal; before that, the empty search field's words whole at 320 px; before that, a short pair's totals under its rows and its names row dropped when each count is labelled; before that, the pair's folded actions and its marks on the first line, the first-visit card at 200 and 400 per cent with Got it on its own row, the search field's button aside on a phone while it is empty or suggests, decade targets 44 px tall on a touch screen with the tip above, and the summary's heading at 400 per cent; before that, the pair's opaque head and one scrolling body, its names held only on a tall enough screen, its rows stacked in a narrow sheet, no word split at 200 per cent, the summary's rows at 400 per cent and the decade tip below its bars; before that, the pair's column rules, named row and buttons, the summary's footer and fold on a short screen, the lookup row set apart, decade targets with their words on hover and focus, the resume offer in one row with Forget as a button, the possible or former row at 44 px on a touch screen and the note on shapes; before that, the phone bar on the reading surface, a 44 px About these counts on a touch screen, the decade bars inside their targets, and the desktop pair sheet in a docked census panel's place with the credits to its left; before that, the summary's footer wrapped whole, its height kept above the bar, About these counts, the pair's shared facts and cities, the decade bars, the other traditions' places, the resume offer above open credits, the pair's column names wrapped whole and a short phone's pair scrolling as one, the decade list styled as a link and 44 px card actions on a phone; before that, the census panel and a compact bar at 400 per cent, the summary's footer above its content, a short phone's tighter summary, the pair's names held at the top; before that, the summary's disclosure, footer and swatches, the pair sheet, a phone's sheets one at a time, the play's ending and one sheet taking a very short screen; before that, the Data cell at rest like its neighbours, the card's correction links on one line, the fact line's 44 px name without taller lines, the pin's own status line; before that, the comma after the summary's place name; before that, the pinned view beside the summary, the lookup's Cancel, the comma kept with the summary's place name; before that, the tradition colours, the phone Data cell, the summary's recorded-starts row and the credits panel at 200 per cent; before that, the summary's reading surface without a pale band below it, a phone's list over recorded starts, the theme menu's width and the pill, credits and first-visit card at 200 per cent on a narrow phone; before that, the first-visit card's one sentence, the address switch, recorded starts, english names and the correction route's links; before that, the changing line's place as a button, city starts in a phone's search dock, the desktop dock left of the open list, the summary inside a phone at 200 per cent; before that, the compact focus chip, the retry pill, city starts, the skip link, first-visit starts, the resume offer, the summary's changing line and opaque cards; before that, a phone on its side gets the phone bar, the bar wraps before it cuts a label, the open search keeps within the screen; before that, the five-cell phone bar and the split summary; before that, the summary of traditions in view, the bar's Places pill and the two-row bar
stamps["map-shell.css"] = "20261212d"; // Reset zoom above every sheet while the page is pinch-zoomed, controls that take a double tap without zooming and a pinch over a card or sheet zooming the page; before that, the contribute panel's held head in landscape and a phone's report banner without its join link after the pin drops; before that, the pin card's heading and its directions group, the report banner in one place, and landscape sheets scrolling under a held heading; before that, the pin card scrolling inside itself; before that, the banner below the census bar at every width, the report banner above the bar after the pin drops with Reset and the credits stepping aside on a phone, and the pin card's note on what directions send; before that, Directions beside Next nearest from 300 px with the next place stacked in its button, and the sheets' opaque reading surface; before that, Directions beside Next nearest on the phone card, and the missing-place route's invitation before its pin; before that, Reset map and the credits stepping aside under a phone's open sheets, the basemap notice and its Dismiss; before that, the phone card's More and correction row, and the desktop banner below the census bar; before that, the reading surface and a darker action blue; before that, the named surface colours; before that, 44 px minor panel links on a touch screen; before that, the top pills in rem, card lines that grow with the text, opaque phone cards, 44 px join links, the close button's ring inside the card; before that, rem sizes, search suggestions and the first screen before the library; before that, the place card as a record, the list of places, the correct-or-add panel and the banners
stamps["region-map.css"] = "20261213s"; // the open-case card's rules moved to its module; before that, the open-case marks, card and invitation; before that, the census row ending clear of Reset map and the credits at 400 per cent, the switch there showing its dot; before that, the census switch and the folded bar on one line at 400 per cent; before that, the phone's census switch in the census row and at the head of the open panel; before that, the summary pill narrowed beside the × and the way back on a country page phone; before that, the census button at 44 px, the area hint off a phone and the area card's Another fact; before that, the census measure whole at 400 per cent and 44 px compare actions on a narrow screen; before that, the census row at 400 per cent beside Reset and the credits; before that, the comparison in the census panel's place, the map's controls left of the open panel, 13 px year labels and the pill kept clear of the census row; before that, the map's controls left of the comparison beside the docked census panel; before that, the comparison's year notes, phone table, sticky actions and the offer to compare after a search; before that, the compare sheet below Select an area and a phone's pick bar clear of Reset; before that, the compare sheet, the area pick bar, the whole census fold label on a desktop and select captions; before that, the census close inside the panel with its ring round the disc, the folded census bar whole at 200 per cent; before that, the passport clear of a phone's close disc; before that, the census fold row with Select an area, the desktop census panel docked at the right, the places menu inside a phone's census panel, census change lines and the no-earlier-census legend; before that, one census menu per row, the fold's full action on every screen, the census panel taking the top at 200 per cent; before that, the census controls at the right, the area chooser and 44 px census controls; before that, the open summary above the census controls
stamps["map-boot.js"] = "20261210a"; // the style and tile lists held for the runtime, so each is fetched once; before that, the opening view's style, tile lists and place tiles started from the page
const scripts = Object.keys(stamps);
const pages = [];
(function walk(dir) {
    fs.readdirSync(dir, { withFileTypes: true }).forEach(entry => {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) walk(full);
        else if (entry.name.endsWith(".html")) pages.push(full);
    });
})(apps);
let checked = 0;
pages.forEach(page => {
    const html = fs.readFileSync(page, "utf8");
    scripts.forEach(name => {
        // a stylesheet is named as its readable source or, on the map pages, as its
        // .min.css copy, under the same stamp
        const pattern = new RegExp(`${name.replace(/\.css$/, "(?:.min)?.css").replace(/\./g, "\\.")}\\?v=(\\w+)`, "g");
        for (const match of html.matchAll(pattern)) {
            assert.equal(match[1], stamps[name], `${path.relative(apps, page)}: ${name} is ?v=${match[1]}`);
            checked += 1;
        }
    });
});
assert.ok(checked >= 100, `only ${checked} script tags checked`);

console.log(`tiles-v2-client: ${checked} script tags and the wiring checked`);
