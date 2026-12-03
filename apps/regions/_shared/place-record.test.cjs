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
    IS_MOBILE: false, pinLocation: null, userLocation: null,
    distanceRowsHtml: () => "",
    portalReviseHref: () => "../nz/verification.html?revise=1",
    ...extra
  });
  vm.runInContext([
    "escText", "osmObjectUrl", "osmLinkHref", "osmEditUrl", "osmEditLinkHtml", "directionsUrl", "reviseLinkHtml",
    "denominationLabelMap", "filterChipLabel", "traditionCondition", "focusOpacityExpression", "focusStrokeExpression",
    "placeListKey", "nearestPlaces", "placesHeading", "placesCountText", "nearMeBounds", "roundCameraHash", "mapProblemMessage",
    "haversineMetres"
  ].map((name) => lift(`function ${name}(`)).join("\n") + `\n${palette}\n${recordBlock}\n` +
    "this.api = { placeTitles, tagWords, denominationWords, traditionKey, traditionWords, traditionMarkSvg, placeSnapshotDate, PLACE_SNAPSHOT, recordStatusLine, roundedDistanceWords, placeFactsHtml, placeActionsHtml, placeCardHtml, denominationLabelMap, filterChipLabel, focusOpacityExpression, focusStrokeExpression, placeListKey, nearestPlaces, placesHeading, placesCountText, nearMeBounds, roundCameraHash, mapProblemMessage, haversineMetres, KNOWN_RELIGIONS, TRADITION_MARK_SHAPES, setLabels: (m) => { denominationLabelByAlias = m; } };",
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
  assert.equal(api.traditionWords("bahai", []), "Bahai", "a tradition outside the palette reads as a word");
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
  assert.match(mark, /^<svg class="trad-mark"[^>]*aria-hidden="true"[^>]*style="color:#16a34a">/);
  checks += 3;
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
  const order = ["popup-title", "popup-subtitle", "Tradition", "Denomination", "In use since", "place-status", "popup-actions"].map((s) => html.indexOf(s));
  assert.deepEqual(order, [...order].sort((a, b) => a - b), "title, english name, facts, status, actions");
  assert.ok(html.includes("Catholic") && !html.includes("roman_catholic<"), "the denomination in words");
  assert.match(html, /1888 <span class="fact-source">OpenStreetMap tag<\/span>/);
  assert.match(html, /class="sv-toggle" aria-expanded="false" aria-controls="pano-1">Street View</, "street view is a button on a desktop with the embed");
  assert.match(html, /<div class="streetview" id="pano-1" hidden><\/div>/, "no box is reserved until it is asked for");
  assert.match(html, />Directions<span class="link-dest">Google Maps ↗<\/span>/);
  assert.match(html, />Open in OpenStreetMap</);
  assert.match(html, />Edit in OSM</);
  assert.match(html, />Correct this record</);
  assert.doesNotMatch(html, /Drag to move|popup-drag-toast/);
  const bare = api.placeCardHtml({ name: "" }, [0, 0], {});
  assert.equal((bare.match(/Not recorded/g) || []).length, 3, "three unknown facts, each in words");
  assert.match(bare, /Unnamed place/);
  const phone = load({ IS_MOBILE: true });
  const onPhone = phone.placeCardHtml(props, [174.7, -41.3], { name: "St Mary" });
  assert.doesNotMatch(onPhone, /Edit in OSM/, "a phone gets no editor link");
  assert.match(onPhone, /href="https:\/\/www\.google\.com\/maps\/@\?api=1&amp;map_action=pano/, "a phone's street view is a link");
  const sideways = load({ IS_MOBILE: false, matchMedia: (q) => ({ matches: q === "(hover: none)" }) });
  assert.doesNotMatch(sideways.placeCardHtml(props, [174.7, -41.3], { name: "St Mary" }), /Edit in OSM/, "a phone on its side gets no editor link either");
  assert.match(runtime, /contributeOsmRouteMarkup\(viewForLinks\(\), TOUCH_ONLY\)/, "the panel's route follows the same rule");
  const approximate = api.placeActionsHtml(props, [1, 2], { approximate: true });
  assert.doesNotMatch(approximate, /Directions|Street View/, "an approximate place gets neither");
  const back = api.placeCardHtml(props, [1, 2], { fromList: true });
  assert.match(back, /class="card-back">Back to the list</);
  checks += 19;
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
  assert.equal(api.placesHeading("search", "12 Cuba Street"), "Nearest to “12 Cuba Street”");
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

// 9. the address bar's camera is rounded while a location fix is held
{
  const api = load();
  assert.equal(api.roundCameraHash("#map=15.2/-41.28654/174.77621", 2), "#map=15.2/-41.29/174.78");
  assert.equal(api.roundCameraHash("#map=15.2/-41.28654/174.77621/30/40&f=muslim", 2), "#map=15.2/-41.29/174.78/30/40&f=muslim");
  assert.equal(api.roundCameraHash("#f=muslim&map=12/1.23456/2.34567", 2), "#f=muslim&map=12/1.23/2.35");
  assert.equal(api.roundCameraHash("#f=muslim", 2), "#f=muslim");
  assert.match(runtime, /return userLocation \? roundCameraHash\(hash, 2\) : hash;/, "the wrapped hash writer rounds only while a fix is held");
  checks += 5;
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
  assert.equal(api.mapProblemMessage("tiles"), "Places could not load here. This is not an absence of places.");
  assert.match(api.mapProblemMessage("offline"), /^You appear to be offline\./);
  assert.equal(api.mapProblemMessage(null), "");
  checks += 3;
}

// 12. source checks: one way in to correcting and adding, plain wording
{
  assert.doesNotMatch(runtime, /\(prototype\)/, "the search placeholder carries no prototype label");
  assert.match(runtime, /<h2 id="contribute-heading" tabindex="-1">Correct or add a place<\/h2>/);
  assert.match(runtime, /A reviewer checks each submission against evidence before the record changes\./);
  assert.match(runtime, /Location is off\. Search an address or drop a pin instead\./);
  assert.match(runtime, /No mapped places in this view\. An area without dots may be unmapped\./);
  assert.match(runtime, /<ol id="places-list"><\/ol>/);
  assert.match(runtime, /<p id="places-count" aria-live="polite"><\/p>/);
  assert.doesNotMatch(runtime, /contribute-sheet/, "one panel on every layout");
  assert.doesNotMatch(runtime, /\bon[a-z]+="/, "no inline handlers in the injected markup");
  checks += 9;
}

console.log(`place-record: ${checks} checks passed`);
