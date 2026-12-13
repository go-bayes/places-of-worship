// the public map's place record, list of places and honest states, run from
// the shared runtime's own functions lifted from region-map.js: the card's
// plain words and its order, the tradition marks, the snapshot date, rounded
// distances, the nearest-places list and its headings, the Near Me box, the
// camera rounding while a location fix is held, the filter words, the
// dimming of all but one tradition and the banner's messages
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const runtime = fs.readFileSync(path.join(__dirname, "region-map.js"), "utf8");
const taxonomy = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "..", "..", "schemas", "denomination-taxonomy.json"), "utf8"));
function lift(startMarker) {
  const start = runtime.indexOf(startMarker);
  assert.ok(start >= 0, `${startMarker} exists`);
  return runtime.slice(start, runtime.indexOf("\n}\n", start) + 2);
}
const recordBlock = runtime.slice(runtime.indexOf("// @place-record-begin"), runtime.indexOf("// @place-record-end"));
const paletteStart = runtime.indexOf("const countLabels = [");
const palette = runtime.slice(paletteStart, runtime.indexOf("];\n", paletteStart) + 3) +
  'const KNOWN_RELIGIONS = countLabels.filter((c) => c.key !== "unknown").map((c) => c.key);\nconst UNNAMED_PLACE = "Unnamed place";\n';
let checks = 0;
function load(extra = {}) {
  const context = vm.createContext({
    URL,
    CONFIG: { tiles: { places: "https://tiles.placemap.org/places-v2-20260901-grid/{z}/{x}/{y}" } },
    IS_MOBILE: false, pinLocation: null, userLocation: null, sessionFixes: [],
    distanceRowsHtml: () => "",
    portalReviseHref: () => "../nz/verification.html?revise=1",
    portalAreaReviseHref: () => "../nz/verification.html?revise=1&area=1",
    ...extra
  });
  vm.runInContext([
    "isApproximatePlace", "escText", "osmObjectUrl", "osmLinkHref", "osmEditUrl", "osmEditLinkHtml", "directionsUrl", "directionsOrigin", "haversineMetres", "reviseLinkHtml",
    "denominationLabelMap", "filterChipLabel", "traditionCondition", "focusOpacityExpression", "focusStrokeExpression",
    "placeListKey", "nearestPlaces", "placesHeading", "placesCountText", "nearMeBounds", "parseCameraHash", "cameraHashValue", "roundNearFixes", "mapProblemMessage",
    "haversineMetres", "placeDisplayName", "searchFold", "geocodeKindWord", "geocodeZoom", "geocodeCandidate", "photonParts", "nominatimParts",
    "geocodeCandidates", "fuzzyFold", "editDistance", "nearMiss", "placeNameCandidates", "mergeSearchCandidates", "registryRegions", "censusAreaMatches", "geometryBounds"
  ].map((name) => lift(`function ${name}(`)).join("\n") + `\nconst SEARCH_MIN_CHARS = 3;\nconst SEARCH_LIMIT = 5;\n${runtime.slice(runtime.indexOf("const GEOCODE_KIND_WORDS = {"), runtime.indexOf("};\n", runtime.indexOf("const GEOCODE_KIND_WORDS = {")) + 3)}\n${palette}\n${recordBlock}\n` +
    "this.api = { placeTitles, tagWords, denominationWords, traditionKey, traditionWords, traditionMarkSvg, placeSnapshotDate, PLACE_SNAPSHOT, recordStatusLine, roundedDistanceWords, placeFactsHtml, placeActionsHtml, placeCardHtml, onwardPlaces, onwardHtml, focusKeyFor, denominationLabelMap, filterChipLabel, traditionCondition, focusOpacityExpression, focusStrokeExpression, placeListKey, nearestPlaces, placesHeading, placesCountText, nearMeBounds, parseCameraHash, cameraHashValue, roundNearFixes, mapProblemMessage, haversineMetres, geocodeCandidate, photonParts, nominatimParts, geocodeCandidates, placeNameCandidates, mergeSearchCandidates, registryRegions, censusAreaMatches, geometryBounds, KNOWN_RELIGIONS, TRADITION_MARK_SHAPES, setLabels: (m) => { denominationLabelByAlias = m; } };",
  context);
  return context.api;
}

// 1. the card's title is the local name; the english name sits beneath it
{
  const api = load();
  assert.deepEqual({ ...api.placeTitles({ name: "Église Saint-Paul", name_en: "St Paul's Church" }) }, { title: "Église Saint-Paul", subtitle: "St Paul's Church" });
  assert.deepEqual({ ...api.placeTitles({ name: "Kirche", "name:en": "Kirche" }) }, { title: "Kirche", subtitle: "" }, "an identical english name is not repeated");
  assert.deepEqual({ ...api.placeTitles({ name: "", name_en: "Church" }) }, { title: "Church", subtitle: "" });
  assert.deepEqual({ ...api.placeTitles({}) }, { title: "Unnamed place", subtitle: "" });
  checks += 4;
}

// 2. denominations in words, never a raw tag; traditions in words
{
  const api = load();
  const labels = api.denominationLabelMap(taxonomy);
  assert.equal(labels.get("roman_catholic"), "Catholic", "an alias takes its taxonomy label");
  api.setLabels(labels);
  assert.equal(api.denominationWords("roman_catholic", labels), "Catholic");
  assert.equal(api.denominationWords("anglican;methodist", labels), [labels.get("anglican"), labels.get("methodist")].join(", "), "each value of a list in turn");
  assert.equal(api.denominationWords("some_local_church", labels), "Some local church", "an unknown tag reads as words");
  assert.equal(api.denominationWords("", labels), "Not recorded");
  assert.equal(api.denominationWords(undefined, labels), "Not recorded");
  assert.equal(api.denominationWords("unknown", labels), "Not recorded");
  assert.ok(![...labels.values()].some((label) => /_|\(/.test(label)), "no label carries an underscore or a bracketed gloss");
  assert.equal(api.traditionWords("muslim", [{ key: "muslim", label: "Muslim" }]), "Muslim");
  assert.equal(api.traditionWords("bahai", []), "Bahá'í", "a tradition outside the palette with a name of its own reads by that name");
  assert.equal(api.traditionWords("Baha'i", []), "Bahá'í", "another spelling folds into the same name");
  assert.equal(api.traditionWords("maori", []), "Māori");
  assert.equal(api.traditionWords("mystery_rite", []), "Mystery rite", "an unnamed tag reads as its words");
  assert.equal(api.traditionWords("", []), "Not recorded");
  assert.equal(api.traditionKey("Muslim", api.KNOWN_RELIGIONS), "muslim");
  assert.equal(api.traditionKey("bahai", api.KNOWN_RELIGIONS), "unknown");
  checks += 13;
}

// 3. every tradition has a mark of its own, drawn beside its colour
{
  const api = load();
  const keys = [...api.KNOWN_RELIGIONS, "unknown"];
  const shapes = keys.map((key) => api.TRADITION_MARK_SHAPES[key]);
  assert.ok(shapes.every(Boolean), "a shape for each tradition and for other or not recorded");
  assert.equal(new Set(shapes).size, keys.length, "no two traditions share a shape");
  const mark = api.traditionMarkSvg("muslim", "#16a34a");
  // the swatch is the map's dot: its fill colour, the crescent in white, and
  // a thin light ring that sets it off the dark chrome
  assert.match(mark, /^<svg class="trad-mark"[^>]*aria-hidden="true"/);
  assert.match(mark, /<circle cx="6" cy="6" r="5\.2" fill="#16a34a"\/>/);
  assert.match(mark, /<g fill="#ffffff"><path d="M8\.2 1\.1/);
  assert.match(mark, /stroke="rgba\(248,250,252,0\.85\)"/);
  // not recorded is the map's hollow ring
  assert.match(api.traditionMarkSvg("unknown", "#a4a6aa"), /<circle cx="6" cy="6" r="4\.6" fill="none" stroke="#a4a6aa"/);
  checks += 6;
}

// 4. the snapshot date comes from the tile address, and the status line uses it
{
  const api = load();
  assert.deepEqual({ ...api.placeSnapshotDate("https://tiles.placemap.org/places-v2-20260901-grid/{z}/{x}/{y}") }, { iso: "2026-09-01", words: "1 September 2026" });
  assert.equal(api.placeSnapshotDate("https://example.org/tiles/{z}/{x}/{y}"), null);
  assert.equal(api.recordStatusLine(api.PLACE_SNAPSHOT), "From OpenStreetMap, snapshot 1 September 2026. Not reviewed by the project.");
  assert.equal(api.recordStatusLine(null), "From OpenStreetMap. Not reviewed by the project.");
  checks += 4;
}

// 5. rounded distances, no walking minutes
{
  const api = load();
  assert.equal(api.roundedDistanceWords(4), "about 10 m");
  assert.equal(api.roundedDistanceWords(268), "about 270 m");
  assert.equal(api.roundedDistanceWords(2980), "about 3 km");
  assert.equal(api.roundedDistanceWords(2540), "about 2.5 km");
  assert.equal(api.roundedDistanceWords(14400), "about 14 km");
  assert.equal(api.roundedDistanceWords(NaN), "");
  assert.doesNotMatch(runtime, /min walk/, "no walking time anywhere");
  checks += 7;
}

// 6. the card: facts, then the status line, then the actions; unknowns in
// words; outside links say where they go; escaped throughout
{
  const api = load();
  api.setLabels(api.denominationLabelMap(taxonomy));
  const props = { name: "<b>St Mary</b>", name_en: "St Mary's", religion: "christian", denomination: "roman_catholic", start_date: "1888", osm_type: "way", osm_id: 5 };
  const html = api.placeCardHtml(props, [174.7, -41.3], { name: "St Mary", copy: true, streetViewPanel: "pano-1" });
  assert.ok(html.includes("&lt;b&gt;St Mary&lt;/b&gt;") && !html.includes("<b>"), "the title is escaped");
  const order = ["popup-title", "popup-subtitle", "Tradition", "Denomination", "Recorded start", "place-status", "popup-actions"].map((s) => html.indexOf(s));
  assert.match(html, /<h2 class="popup-title" dir="auto">/, "the card's title is a heading whose direction follows its own text");
  assert.match(html, /<div class="popup-subtitle" lang="en" dir="ltr">/, "the english name under it is marked as english");
  assert.match(html, /<button type="button" data-share-place="way\/5">Share<\/button>/, "a place with an openstreetmap identity can be shared");
  assert.match(html, /<dl class="place-attrs place-facts">(<div class="place-attr"><dt class="place-attr-key">[^<]+<\/dt><dd class="place-attr-val">[^]*?<\/dd><\/div>){3}<\/dl>/, "the facts are a description list of three");
  assert.doesNotMatch(html, /In use since/, "the start reads as recorded, not as use");
  assert.deepEqual(order, [...order].sort((a, b) => a - b), "title, english name, facts, status, actions");
  assert.ok(html.includes("Catholic") && !html.includes("roman_catholic<"), "the denomination in words");
  assert.match(html, /1888 <span class="fact-source">OpenStreetMap tag<\/span>/);
  assert.match(html, /<div class="popup-actions"><button type="button" class="sv-toggle" aria-expanded="false" aria-controls="pano-1">Street View</, "the desktop card's first action is Street View in the card");
  assert.match(html, /<div class="streetview" id="pano-1" hidden><\/div>/, "no box is reserved until it is asked for");
  assert.match(html, /<summary>More<span class="card-more-what">Directions, OpenStreetMap, Share<\/span><\/summary><div class="popup-actions"><a href="https:\/\/www\.google\.com\/maps\/dir\/[^"]*"[^>]*>Directions<span class="link-dest">Google Maps ↗<\/span>/, "Directions is under More");
  assert.match(html, />Open in OpenStreetMap</);
  assert.doesNotMatch(html, /Edit in OSM|openstreetmap\.org\/edit/, "no link to the openstreetmap editor");
  assert.match(html, />Correct this record<\/a><span class="invited-tag">For invited contributors<\/span><span class="invited-tag revise-links"><a class="revise-join" href="\.\.\/nz\/verification\.html">Ask to join<\/a><a class="revise-guide" href="\.\.\/guides\/ra\.html#evidence-examples">What evidence looks like<\/a><\/span>/, "the correction route says who it is for, how to join and what evidence looks like");
  assert.doesNotMatch(html, /Drag to move|popup-drag-toast/);
  const bare = api.placeCardHtml({ name: "" }, [0, 0], {});
  assert.equal((bare.match(/Not recorded/g) || []).length, 3, "three unknown facts, each in words");
  assert.match(bare, /Unnamed place/);
  const phone = load({ IS_MOBILE: true });
  const onPhone = phone.placeCardHtml(props, [174.7, -41.3], { name: "St Mary" });
  assert.doesNotMatch(onPhone, /Edit in OSM/, "a phone gets no editor link");
  assert.match(onPhone, /href="https:\/\/www\.google\.com\/maps\/@\?api=1&amp;map_action=pano/, "a phone's street view is a link");
  const phoneRow = phone.placeCardHtml(props, [174.7, -41.3], { name: "St Mary", compact: true, onwardHtml: "<nav></nav>" });
  assert.match(phoneRow, /<div class="card-first-row"><nav><\/nav><a class="card-directions card-streetview" href="https:\/\/www\.google\.com\/maps\/@\?api=1&amp;map_action=pano[^"]*"[^>]*>Street View</, "a phone's first row: Street View (google's page) beside the way on");
  assert.match(phoneRow, /<details class="card-more">[^]*>Directions<span class="link-dest">/, "a phone's Directions is under More");
  assert.doesNotMatch(phoneRow.split('<details class="card-more">')[0], /maps\/dir\//, "and not in the first row");
  const inline = phone.placeCardHtml(props, [174.7, -41.3], { compact: true, streetViewPanel: "pano-2" });
  assert.match(inline, /aria-controls="pano-2"/);
  assert.match(inline, /class="streetview sv-compact" id="pano-2" hidden/);
  assert.equal((inline.match(/id="pano-2"/g) || []).length, 1);
  assert.equal((inline.match(/aria-controls="pano-2"/g) || []).length, 1);
  checks += 4;
  const sideways = load({ IS_MOBILE: false, matchMedia: (q) => ({ matches: q === "(hover: none)" }) });
  assert.doesNotMatch(sideways.placeCardHtml(props, [174.7, -41.3], { name: "St Mary" }), /Edit in OSM/, "a phone on its side gets no editor link either");
  assert.doesNotMatch(runtime.slice(runtime.indexOf("function contributeOsmRouteMarkup"), runtime.indexOf("let contributeOpener")), /openstreetmap\.org\/edit|Edit OpenStreetMap/, "the contribute panel's route views openstreetmap and never opens its editor");
  const approximate = api.placeActionsHtml(props, [1, 2], { approximate: true });
  assert.doesNotMatch(approximate, /Directions|Street View/, "an approximate place gets neither");
  const back = api.placeCardHtml(props, [1, 2], { fromList: true });
  assert.match(back, /class="card-back">Back to the list</);
  checks += 23;
  // an approximate place's card, on a desktop or a phone, carries no exact
  // Directions, Street View or coordinates by any route
  for (const compact of [false, true]) {
    const card = api.placeCardHtml(props, [174.7, -41.3], { name: "St Mary", approximate: true, radius: 250, compact });
    assert.doesNotMatch(card, /google\.com\/maps|map_action=pano|-41\.300000/, `no exact link on an approximate card (${compact ? "phone" : "desktop"})`);
  }
  checks += 2;
}

// 6b. the card's ways on, from the places drawn: the next nearest and the
// others of the same tradition
{
  const api = load();
  const row = (key, religion, metres, name) => ({ key, metres, coords: [0, 0], props: { name, religion } });
  const rows = [row("way/1", "christian", 0, "Self"), row("node/2", "muslim", 120, "Masjid"), row("node/3", "christian", 300, "St John's"), row("node/4", "", 500, "Hall")];
  const onward = api.onwardPlaces(rows, "way/1", "christian", api.KNOWN_RELIGIONS);
  assert.equal(onward.next.key, "node/2", "the next nearest leaves this place out");
  assert.deepEqual([...onward.same.map((r) => r.key)], ["node/3"], "others of the same tradition");
  assert.deepEqual([...api.onwardPlaces(rows, "way/1", "unrecorded", api.KNOWN_RELIGIONS).same.map((r) => r.key)], ["node/4"]);
  assert.equal(api.focusKeyFor("bahai", api.KNOWN_RELIGIONS), "other");
  assert.equal(api.focusKeyFor("", api.KNOWN_RELIGIONS), "unrecorded");
  assert.equal(api.focusKeyFor("Muslim", api.KNOWN_RELIGIONS), "muslim");
  const html = api.onwardHtml(onward, "Christian");
  assert.match(html, /<nav class="card-onward" aria-label="Nearby places">/);
  assert.match(html, /data-way="next"><span class="onward-label">Next nearest<\/span><span class="onward-name">Masjid<\/span><span class="onward-meta">about 120 m<\/span>/);
  assert.match(html, /data-way="same"><span class="onward-label">Others of this tradition nearby<\/span><span class="onward-name">1 Christian place in view<\/span>/);
  assert.equal(api.onwardHtml({ next: null, same: [] }, "Christian"), "", "nothing drawn nearby: no block");
  assert.doesNotMatch(api.onwardHtml({ next: { ...rows[1], props: { name: "<i>x</i>" } }, same: [] }, "Muslim"), /<i>/, "names are escaped");
  // the dots' condition for the split rows
  assert.deepEqual(JSON.parse(JSON.stringify(api.traditionCondition("unrecorded", ["christian"]))), ["match", ["downcase", ["to-string", ["coalesce", ["get", "religion"], "unknown"]]], ["unknown", ""], true, false]);
  {
    // the summary's folding reaches the dots shown alone
    const rel = ["downcase", ["to-string", ["coalesce", ["get", "religion"], "unknown"]]];
    const aliases = new Map([["islamic", "muslim"], ["place_of_worship", ""]]);
    const plain = (v) => JSON.parse(JSON.stringify(v));
    assert.deepEqual(plain(api.traditionCondition("muslim", ["christian", "muslim"], aliases)), ["match", rel, ["muslim", "islamic"], true, false]);
    assert.deepEqual(plain(api.traditionCondition("unrecorded", ["christian", "muslim"], aliases)), ["match", rel, ["unknown", "", "place_of_worship", "place of worship"], true, false]);
    assert.deepEqual(plain(api.traditionCondition("other", ["christian", "muslim"], aliases)), ["!", ["match", rel, ["christian", "muslim", "unknown", "", "islamic", "place_of_worship", "place of worship"], true, false]]);
    checks += 3;
  }
  checks += 12;
}

// 7. the list of places: one row per object, nearest first, at most the limit
{
  const api = load();
  const origin = [174.776, -41.286];
  const item = (key, lng, lat) => ({ key, coords: [lng, lat] });
  const items = [item("way/1", 174.79, -41.29), item("node/2", 174.777, -41.286), item("way/1", 174.79, -41.29), item("node/3", 174.80, -41.30)];
  const out = api.nearestPlaces(items, origin, 2, api.haversineMetres);
  assert.equal(out.total, 3, "a repeated object counts once");
  assert.deepEqual([...out.rows.map((r) => r.key)], ["node/2", "way/1"], "nearest first, cut at the limit");
  assert.ok(out.rows[0].metres < out.rows[1].metres);
  assert.equal(api.placeListKey({ osm_type: "way", osm_id: 7 }, [1, 2]), "way/7");
  assert.equal(api.placeListKey({ id: "n4" }, [1, 2]), "id/n4");
  assert.equal(api.placeListKey({}, [1, 2]), "at/1.000000,2.000000");
  assert.equal(api.placesHeading("user"), "Nearest to you");
  assert.equal(api.placesHeading("pin"), "Nearest to the pin");
  assert.equal(api.placesHeading("search", "Cuba Street, Te Aro, Wellington"), "Nearest to Cuba Street, Te Aro, Wellington");
  assert.equal(api.placesHeading("near", "St Mary"), "Near St Mary");
  assert.equal(api.placesHeading("view", "", "filters on"), "Places in this view · filters on");
  assert.equal(api.placesHeading("view", "", "Muslim only"), "Places in this view · Muslim only");
  assert.equal(api.placesCountText(50, 212, "user"), "The nearest 50 of 212 places in view, nearest first");
  assert.equal(api.placesCountText(1, 1, "view"), "1 place in view, nearest the centre first");
  assert.equal(api.placesCountText(0, 0, "view"), "No places listed");
  checks += 14;
}

// 8. near me fits the visitor and the places given
{
  const api = load();
  assert.deepEqual(JSON.parse(JSON.stringify(api.nearMeBounds([174.7, -41.3], [[174.8, -41.2], [174.6, -41.35]]))), [[174.6, -41.35], [174.8, -41.2]]);
  assert.equal(api.nearMeBounds([174.7, -41.3], []), null);
  checks += 2;
}

// 9. the address bar's camera: this page reads and writes it, and a view
// that came from the visitor's location never reaches it
{
  const api = load();
  const cam = api.parseCameraHash("15.2/-41.28654/174.77621/30/40");
  assert.deepEqual(JSON.parse(JSON.stringify(cam)), { zoom: 15.2, center: [174.77621, -41.28654], bearing: 30, pitch: 40 });
  assert.equal(api.parseCameraHash("6/95/1"), null, "a latitude off the globe is refused");
  assert.equal(api.parseCameraHash("x/1/2"), null);
  assert.equal(api.parseCameraHash(null), null);
  assert.equal(api.cameraHashValue({ zoom: 15.234, center: [174.776214, -41.286543], bearing: 0, pitch: 0 }), "15.23/-41.286543/174.776214", "maplibre's precision for the zoom");
  assert.equal(api.cameraHashValue({ zoom: 4, center: [174.7762, -41.2865], bearing: 12.34, pitch: 0 }), "4/-41.29/174.78/12.3");
  assert.equal(api.cameraHashValue({ zoom: 10, center: [1, 2], bearing: 0, pitch: 30 }), "10/2/1/0/30");
  // within 2 km of a fix this session, the centre is rounded to two places
  const fix = [174.7762, -41.2865];
  const near = { zoom: 16, center: [174.7801, -41.2899], bearing: 0, pitch: 0 };
  assert.equal(api.cameraHashValue(api.roundNearFixes(near, [fix])), "16/-41.29/174.78", "a view near a fix is rounded");
  const far = { zoom: 16, center: [174.9, -41.2], bearing: 0, pitch: 0 };
  assert.equal(api.roundNearFixes(far, [fix]), far, "a view far from every fix keeps its precision");
  assert.equal(api.roundNearFixes(near, []), near, "no fix, no rounding");
  checks += 3;
  assert.match(runtime, /hash: false,/, "maplibre's own hash writer is off");
  assert.doesNotMatch(runtime, /map\._hash|_updateHashUnthrottled|getHashString|_watchState === "BACKGROUND" \? 2/, "no private hash fields");
  assert.match(runtime, /if \(viewFromLocation\) return;\n  const view = currentView\(\);/, "a located view never reaches the fragment");
  assert.match(runtime, /if \(!lastHandView && !HASH_CAMERA && openingView && sameView\(view, openingView\)\) return;\n  lastHandView = view;\n  writeCameraHash\(lastHandView\);/, "nor does the page's own opening view");
  assert.match(runtime, /movingByHand = Boolean\(event && event\.originalEvent\);/, "a move by hand is one maplibre reports a gesture for");
  checks += 12;
}

// 10. the filter words count a tradition once, and one tradition shown alone
// dims the rest
{
  const api = load();
  assert.equal(api.filterChipLabel([]), "");
  assert.equal(api.filterChipLabel(["Christian"]), "Christian hidden");
  assert.equal(api.filterChipLabel(["Christian", "Muslim"]), "Christian and Muslim hidden");
  assert.equal(api.filterChipLabel(["a", "b", "c"]), "3 filters on");
  const plain = api.focusOpacityExpression([6, 0.2, 9, 0.85], null, api.KNOWN_RELIGIONS);
  assert.deepEqual(JSON.parse(JSON.stringify(plain)), ["interpolate", ["linear"], ["zoom"], 6, 0.2, 9, 0.85]);
  const dimmed = JSON.parse(JSON.stringify(api.focusOpacityExpression([6, 0.2, 9, 0.85], "muslim", api.KNOWN_RELIGIONS)));
  assert.deepEqual(dimmed[4][2], 0.2, "the tradition shown keeps its opacity");
  assert.equal(dimmed[4][3], 0.03, "the others keep 15 per cent");
  assert.equal(api.focusStrokeExpression(null, api.KNOWN_RELIGIONS), 1);
  checks += 8;
}

// 11. the banner never reads a failed load as an absence
{
  const api = load();
  assert.equal(api.mapProblemMessage("tiles"), "Some or all places could not load here. This is not an absence of places.");
  assert.match(api.mapProblemMessage("offline"), /^You appear to be offline\./);
  assert.equal(api.mapProblemMessage(null), "");
  checks += 3;
}

// 12. source checks: one way in to correcting and adding, plain wording
{
  assert.doesNotMatch(runtime, /\(prototype\)/, "the search placeholder carries no prototype label");
  assert.match(runtime, /<h2 id="contribute-heading" tabindex="-1">Correct or add a place<\/h2>/);
  assert.match(runtime, /A reviewer checks each submission against evidence before the record changes\./);
  assert.match(runtime, /Location is off for this site\. To use Near Me, allow location for this site in your browser/);
  assert.match(runtime, /No mapped places in this view\. An area without dots may be unmapped\./);
  assert.match(runtime, /<ol id="places-list"><\/ol>/);
  assert.match(runtime, /<p id="places-count" aria-live="polite"><\/p>/);
  assert.doesNotMatch(runtime, /contribute-sheet/, "one panel on every layout");
  assert.doesNotMatch(runtime, /\bon[a-z]+="/, "no inline handlers in the injected markup");
  checks += 9;
}

// 13. search candidates: labelled, place names first among the loaded tiles,
// then addresses, with the kind, locality and country in the label
{
  const api = load();
  const photon = api.photonParts({ geometry: { coordinates: [174.7745, -41.2925] }, properties: { name: "Cuba Street", type: "street", osm_key: "highway", district: "Te Aro", city: "Wellington", country: "New Zealand", countrycode: "NZ" } });
  const c = api.geocodeCandidate(photon);
  assert.equal(c.label, "Cuba Street");
  assert.equal(c.detail, "Street · Te Aro, Wellington, New Zealand");
  assert.equal(c.heading, "Cuba Street, Te Aro, Wellington", "the list's heading names the match and its locality");
  assert.equal(c.zoom, 16);
  const house = api.geocodeCandidate(api.photonParts({ geometry: { coordinates: [1, 2] }, properties: { housenumber: "12", street: "Cuba Street", type: "house", city: "Wellington", country: "New Zealand" } }));
  assert.equal(house.label, "12 Cuba Street");
  assert.equal(house.detail, "Address · Wellington, New Zealand");
  const town = api.geocodeCandidate(api.nominatimParts({ lat: "-41.1", lon: "175.0", name: "Upper Hutt", addresstype: "town", category: "place", type: "town", address: { town: "Upper Hutt", country: "New Zealand", country_code: "nz" } }));
  assert.equal(town.detail, "Town · New Zealand", "a town is not its own locality");
  assert.equal(api.geocodeCandidate({ name: "", lng: 1, lat: 2 }), null);
  const abroad = api.photonParts({ geometry: { coordinates: [-0.1, 51.5] }, properties: { name: "Cuba Street", type: "street", city: "London", country: "United Kingdom", countrycode: "GB" } });
  const both = api.geocodeCandidates([abroad, photon], "nz");
  assert.deepEqual([...both.map((x) => x.detail)], ["Street · Te Aro, Wellington, New Zealand", "Street · London, United Kingdom"], "the page's own country first");
  const item = (key, name, lng) => ({ key, coords: [lng, 0], props: { name, religion: "christian" }, feature: {} });
  const places = api.placeNameCandidates("st m", [item("n/1", "Church of St Mary", 3), item("n/2", "St Michael", 5), item("n/3", "Other", 1), item("n/2", "St Michael", 5)], [0, 0], api.haversineMetres, 5);
  assert.deepEqual([...places.map((p) => p.label)], ["Church of St Mary", "St Michael"], "a word that starts with the text, nearer first, each once");
  assert.equal(places[0].detail, "Mapped place · Christian");
  assert.equal(api.placeNameCandidates("st", [item("n/1", "St Mary", 1)], [0, 0], api.haversineMetres, 5).length, 0, "three characters at least");
  assert.equal(api.placeNameCandidates("marie", [item("n/1", "Sainte-Marié", 1)], [0, 0], api.haversineMetres, 5).length, 1, "accents fold");
  const filter = { kind: "filter", label: "Show Muslim places only" };
  const p = (n) => ({ kind: "place", label: `p${n}` });
  const a = (n) => ({ kind: "address", label: `a${n}` });
  assert.deepEqual([...api.mergeSearchCandidates(filter, [p(1), p(2), p(3), p(4)], [a(1), a(2), a(3)]).map((x) => x.label)], ["Show Muslim places only", "p1", "p2", "a1", "a2"], "five at most, addresses keep two places");
  assert.deepEqual([...api.mergeSearchCandidates(null, [p(1)], [a(1), a(2), a(3), a(4), a(5)]).map((x) => x.label)], ["p1", "a1", "a2", "a3", "a4"]);
  // a mapped place found again as an address shows once
  const mary = { kind: "place", label: "Saint Mary of the Angels", coords: [174.7745, -41.2869] };
  const maryAddress = { kind: "address", label: "Saint Mary of the Angels", coords: [174.7746, -41.2870] };
  const elsewhere = { kind: "address", label: "Saint Mary of the Angels", coords: [151.2, -33.9] };
  assert.deepEqual([...api.mergeSearchCandidates(null, [mary], [maryAddress, elsewhere]).map((x) => x.coords[0])], [174.7745, 151.2], "the duplicate address goes; a namesake far away stays");
  // the view's region before distant places: "welington" over New Zealand
  const harare = { name: "Wellington", type: "street", city: "Harare", country: "Zimbabwe", countryCode: "zw", lng: 31.05, lat: -17.83 };
  const wellington = { name: "Wellington", type: "city", country: "New Zealand", countryCode: "nz", lng: 174.78, lat: -41.29 };
  const overNz = { centre: [172.5, -41], bounds: [160, -48, 185, -34] };
  assert.deepEqual([...api.geocodeCandidates([harare, wellington], null, overNz).map((x) => x.detail)], ["City · New Zealand", "Street · Harare, Zimbabwe"], "the place in view first");
  assert.deepEqual([...api.geocodeCandidates([harare, wellington], null).map((x) => x.detail)], ["Street · Harare, Zimbabwe", "City · New Zealand"], "without a view, the service's order");
  checks += 3;
  assert.match(runtime, /Suggestions come from this device; your text and the map's rough centre go to the Photon address service \(or, failing that, Nominatim\) only when you choose “Look up as an address” or press Enter\./);
  // a tradition or denomination word, or the start of one, never reaches an address service
  assert.match(runtime, /if \(!opts\.submit && !opts\.lookup && \(filter \|\| !addressSuggestOn\(\)\)\) \{\n\s*return \{ candidates: localSearchCandidates\(local, query\), unreachable: false \};\n  \}\n  const cacheKey/, "a tradition word, and any text while typing, returns before any lookup");
  assert.doesNotMatch(runtime, /maptiler\.com\/geocoding/, "search calls only the two services it names");
  assert.match(runtime, /nominatimLookup\(query, opts\.signal\)/);
  assert.match(runtime, /const asked = opts\.submit \|\| opts\.lookup;[\s\S]*?if \(asked && \(parts === GEOCODE_FAILED \|\| !parts\.length\)\) \{\n[^\n]*\n\s+const fallback = await nominatimLookup\(query, opts\.signal\);/, "nominatim only on a lookup");
  assert.match(runtime, /return \{ lng: Math\.round\(normaliseLng\(centre\[0\]\) \* 10\) \/ 10, lat: Math\.round\(centre\[1\] \* 10\) \/ 10 \};/, "the bias is the centre to one decimal");
  assert.match(runtime, /const centre = handChosenCentre\(\);/, "never the visitor's own position");
  checks += 21;
}

// 14. the global map's first offers come from the registry it already holds;
// an area by name; a polygon's box
{
  const api = load();
  const regions = api.registryRegions({ countries: [
    { code: "nz", name: "New Zealand", bbox: [166.4, -47.3, -176.2, -34.4], page: true },
    { code: "au", name: "Australia", bbox: [112.9, -43.7, 153.6, -10.6], page: true },
    { code: "zz", name: "No page", bbox: [1, 2, 3, 4], page: false }
  ] });
  assert.deepEqual(JSON.parse(JSON.stringify(regions)), [
    { code: "nz", name: "New Zealand", boxes: [[166.4, -47.3, 180, -34.4], [-180, -47.3, -176.2, -34.4]] },
    { code: "au", name: "Australia", boxes: [[112.9, -43.7, 153.6, -10.6]] }
  ], "page countries only; a box across the antimeridian splits in two");
  const features = ["Wellington City", "Lower Hutt City", "Wellington", "Ōtorohanga District"].map((name) => ({ properties: { name } }));
  assert.deepEqual([...api.censusAreaMatches(features, "name", "well").map((m) => m.name)], ["Wellington", "Wellington City"], "starts-with first, then by name");
  assert.deepEqual([...api.censusAreaMatches(features, "name", "otoro").map((m) => m.name)], ["Ōtorohanga District"], "macrons fold");
  assert.deepEqual([...api.censusAreaMatches(features, "name", "city").map((m) => m.name)], ["Lower Hutt City", "Wellington City"]);
  assert.deepEqual(JSON.parse(JSON.stringify(api.geometryBounds({ type: "MultiPolygon", coordinates: [[[[1, 2], [3, 4], [1, 4], [1, 2]]], [[[5, -1], [6, 0], [5, 0], [5, -1]]]] }))), [[1, -1], [6, 4]]);
  assert.equal(api.geometryBounds(null), null);
  assert.doesNotMatch(runtime.slice(runtime.indexOf("const armOffers = () => {"), runtime.indexOf("afterLoadWhenIdle(armOffers);")), /world-outlines/, "the outlines wait until a country must be named exactly");
  checks += 7;
}

console.log(`place-record: ${checks} checks passed`);
