// search finishing: misspelt names answered on this device, several address
// matches shown before the map moves, Enter ignored while an input method is
// composing, a lookup that names its service and can be cancelled, city
// starts that open "Traditions in <city>", directions that never carry the
// visitor's own position, and Pin this view
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const source = fs.readFileSync(path.join(__dirname, "region-map.js"), "utf8");
function lift(name) {
  const start = source.indexOf(`function ${name}(`);
  if (start < 0) throw new Error(`no function ${name}`);
  return source.slice(start, source.indexOf("\n}\n", start) + 3);
}
function constant(name) {
  const start = source.indexOf(`const ${name} = `);
  if (start < 0) throw new Error(`no constant ${name}`);
  return source.slice(start, source.indexOf(";\n", start) + 2);
}
const sandbox = { summaryRows: (s) => Object.entries(s.counts).map(([key, count]) => ({ key, count })), countLabels: {} };
vm.createContext(sandbox);
vm.runInContext(["SEARCH_MIN_CHARS"].map(constant).join("") + ["searchFold", "fuzzyFold", "editDistance", "nearMiss", "cityCandidates", "countryCandidates", "censusAreaMatches",
  "haversineMetres", "distinctAddresses", "directionsOrigin", "directionsUrl", "summaryHeading",
  "pinnedViewRecord", "pinCompareRows", "pinCoverageWords"].map(lift).join("\n") +
  "\nthis.json = (fn, ...args) => JSON.stringify(this[fn](...args));", sandbox);
const call = (fn, ...args) => JSON.parse(vm.runInContext(`json(${JSON.stringify(fn)}, ...${JSON.stringify(args)})`, sandbox));
let checks = 0;

// the edit distance counts a swap of neighbours as one edit
assert.equal(call("editDistance", "welington", "wellington"), 1);
assert.equal(call("editDistance", "jospeh", "joseph"), 1, "a swap is one edit");
assert.equal(call("editDistance", "auckland", "wellington", 2), 3, "past the limit it stops early");
assert.equal(call("fuzzyFold", "Saint Joseph's"), "st joseph s");
assert.equal(call("fuzzyFold", "St. Joseph"), "st joseph");
checks += 5;

// near misses: a whole name, its opening, or one word of it; short text never
assert.equal(call("nearMiss", "welington", "Wellington"), true);
assert.equal(call("nearMiss", "st jospeh", "St Joseph's Church"), true);
assert.equal(call("nearMiss", "saint jospeh", "St Joseph's Church"), true, "saint and st read alike");
assert.equal(call("nearMiss", "jospeh", "Saint Joseph"), true);
assert.equal(call("nearMiss", "welli", "Wellington"), true, "the opening of a name being typed");
assert.equal(call("nearMiss", "wlg", "Wellington"), false, "fewer than five letters must match exactly");
assert.equal(call("nearMiss", "auckland", "Wellington"), false);
assert.equal(call("nearMiss", "hamilton", "Hampton"), false);
checks += 8;

// the city starts, countries and census area names answer a misspelling
const cities = [{ label: "Wellington", coords: [174.7762, -41.2865], zoom: 10 }, { label: "Auckland", coords: [174.76, -36.85], zoom: 10 }];
assert.deepEqual(call("cityCandidates", "welington", cities).map((c) => c.label), ["Wellington"]);
assert.deepEqual(call("cityCandidates", "well", cities).map((c) => c.label), ["Wellington"], "exact openings still answer");
const countries = [{ code: "nz", name: "New Zealand", bbox: [166, -47.5, -176, -34] }, { code: "vu", name: "Vanuatu", bbox: [166, -20, 170, -13] }];
assert.deepEqual(call("countryCandidates", "new zeland", countries).map((c) => c.label), ["New Zealand"]);
assert.deepEqual(call("countryCandidates", "vanautu", countries).map((c) => c.label), ["Vanuatu"]);
const areas = [{ properties: { n: "Porirua City" } }, { properties: { n: "Wellington City" } }, { properties: { n: "Lower Hutt City" } }];
assert.deepEqual(call("censusAreaMatches", areas, "n", "wellingon").map((m) => m.name), ["Wellington City"]);
assert.deepEqual(call("censusAreaMatches", areas, "n", "city").map((m) => m.name), ["Lower Hutt City", "Porirua City", "Wellington City"], "exact matches keep their order");
checks += 6;

// several distinct addresses: the first result's name, one per heading,
// and a second only 1 km or more from every earlier one
const cuba = [
  { label: "Cuba Street", heading: "Cuba Street, Te Aro, Wellington", coords: [174.776, -41.293] },
  { label: "Cuba Street", heading: "Cuba Street, Te Aro, Wellington", coords: [174.7762, -41.2935] },
  { label: "Cuba Street", heading: "Cuba Street, Petone, Lower Hutt", coords: [174.88, -41.225] },
  { label: "Cuba Street", heading: "Cuba Street, Palmerston North", coords: [175.61, -40.355] },
  { label: "Cuba Mall", heading: "Cuba Mall, Te Aro, Wellington", coords: [174.7763, -41.2934] }
];
assert.deepEqual(call("distinctAddresses", cuba).map((a) => a.heading), ["Cuba Street, Te Aro, Wellington", "Cuba Street, Petone, Lower Hutt", "Cuba Street, Palmerston North"]);
assert.equal(call("distinctAddresses", cuba.slice(0, 2)).length, 1, "one place found twice is one match");
const kilbirnie = [
  { label: "Kilbirnie", heading: "Kilbirnie, Wellington", coords: [174.794, -41.318] },
  { label: "Kilbirnie Crescent", heading: "Kilbirnie Crescent, Kilbirnie, Wellington", coords: [174.80, -41.32] },
  { label: "Kilbirnie Plaza", heading: "Kilbirnie Plaza, Kilbirnie, Wellington", coords: [174.79, -41.31] }
];
assert.equal(call("distinctAddresses", kilbirnie).length, 1, "streets that start with the name do not make it ambiguous");
checks += 3;

// directions: the place is the destination; a pin is the origin only when
// it is 2 km or more from every fix, so the visitor's own position never goes
const pin = [174.7, -41.3];
assert.equal(call("directionsOrigin", pin, []), "&origin=-41.300000,174.700000", "a pin with no fix this session");
assert.equal(call("directionsOrigin", pin, [[174.701, -41.301]]), "", "a pin beside a fix is not sent");
assert.equal(call("directionsOrigin", pin, [[174.9, -41.1]]), "&origin=-41.300000,174.700000", "a pin far from every fix");
assert.equal(call("directionsOrigin", null, [[174.9, -41.1]]), "", "no pin, no origin: the visitor's fix is never an origin");
// a place card's Directions sends the destination alone; only the pin's own
// card adds the pin as the origin, and says so
const du = lift("directionsUrl");
assert.doesNotMatch(du, /pinLocation|sessionFixes|userLocation/, "a place card's link carries no origin of its own");
assert.equal(call("directionsUrl", "-41.300000", "174.700000"), "https://www.google.com/maps/dir/?api=1&destination=-41.300000,174.700000&travelmode=walking");
const pinCard = lift("pinCardElement");
assert.match(pinCard, /directionsOrigin\(pin, fixes\)/, "the pin's card checks the pin against every fix");
assert.match(pinCard, /Directions from this pin to/);
assert.match(pinCard, /Choosing Directions sends this pin's position/);
checks += 7;

// a city start opens "Traditions in <city>"; a searched place keeps "near"
assert.equal(call("summaryHeading", "Wellington", true), "Traditions in Wellington");
assert.equal(call("summaryHeading", "Cuba Street", false), "Traditions near Cuba Street");
assert.equal(call("summaryHeading", null, true), "Traditions in this view");
const start = lift("startAtCity");
assert.match(start, /setSummaryArea\(city\.label, areaPointExtent\(city\.coords, zoom\), zoom, \{ city: true \}\)/);
assert.doesNotMatch(start, /openPlacesPanel/, "a city start opens the summary, not the list");
assert.match(source, /chip\.addEventListener\("click", \(\) => startAtCity\(city\)\)/, "the search's city shortcuts are city starts");
checks += 6;

// Enter that ends a composition never searches
assert.match(lift("attachSuggestions"), /if \(event\.isComposing \|\| event\.keyCode === 229\) return;\n\s*event\.preventDefault\(\);\n\s*void submit\(\);/);
// several matches stay open for a choice, from Enter and from the lookup row
assert.match(lift("attachSuggestions"), /if \(result\.several && options\.length > 1\) \{/);
assert.match(lift("lookUpAddress"), /if \(result\.several && searchSuggest\) \{[\s\S]*?searchSuggest\.show\(/);
// a lookup names its service and its fallback, and can be cancelled
const sc = lift("searchCandidates");
assert.match(sc, /lookupStage\(lookupStageWords\(query, ADDRESS_SERVICE\)\)/);
assert.match(sc, /lookupStage\(lookupStageWords\(query, FALLBACK_SERVICE, askedServices\[0\]\)\)/);
assert.match(sc, /photonLookup\(query, opts\.signal\)/);
assert.match(sc, /nominatimLookup\(query, opts\.signal\)/);
assert.match(lift("lookupStage"), /cancel\.addEventListener\("click", \(\) => \{\n\s*if \(lookupController\) lookupController\.abort\(\);/);
assert.match(lift("lookupStage"), /Lookup cancelled\. Nothing more was sent\./);
checks += 9;

// an approximate place's card: no ways on, no distance, a plain sentence
const dated = lift("openDatedPlaceCard");
assert.match(dated, /const onward = approximate \? null : onwardPlaces\(/);
assert.match(source, /A reviewer checked this record against evidence\. Its location is published only as an area, so the map gives no point or distance for it\./);
checks += 2;

// Pin this view: the counts of two views side by side, largest first
const rec = call("pinnedViewRecord", { total: 40, counts: { christian: 30, buddhist: 10 } }, "Wellington", [174.776236, -41.286461], 12.3456);
assert.deepEqual(rec.c, [174.7762, -41.2865], "the centre is kept to about 10 m");
assert.equal(rec.z, 12.35);
const now = { total: 100, counts: { christian: 60, hindu: 25, buddhist: 15 } };
const rows = JSON.parse(vm.runInContext(`JSON.stringify(pinCompareRows(${JSON.stringify(rec)}, ${JSON.stringify(now)}, (k) => k))`, sandbox));
assert.deepEqual(rows.map((r) => r.key), ["christian", "hindu", "buddhist"]);
assert.deepEqual([rows[0].aShare, rows[0].bShare], [75, 60]);
assert.equal(rows[1].a, 0, "a tradition missing from one view counts zero there");
assert.equal(call("pinCoverageWords", { partial: true }), "partial: some places could not load");
assert.equal(call("pinCoverageWords", { sampled: true }), "a sample drawn at this zoom");
assert.equal(call("pinCoverageWords", {}), "every mapped place in view");
checks += 7;

// the summary's place name keeps the comma after it inside its button
assert.match(source, /<span class="count-fact-punct" aria-hidden="true">\$\{escText\(punct\)\}<\/span>/);
checks += 1;

console.log(`search-finish.test.cjs ok (${checks} checks)`);
