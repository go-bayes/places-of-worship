// the reasons to take one more step and the plain words that go with them:
// the decade bars and "List the places started in the 1880s", a long place
// name kept whole with its comma, a census measure cut at whole words, the
// report pin's next step, a census area opened from a link, the zoom
// "Look wider" moves to, the note when the census year moves, and the
// definition guide's sentence on what the map counts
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
const sandbox = {};
vm.createContext(sandbox);
vm.runInContext(["LOOK_WIDER_MIN_ZOOM", "SEARCH_MIN_CHARS", "RELIGION_TAG_TABLE", "NOT_A_TRADITION", "OTHER_TRADITION_NAMES", "OTHER_TRADITION_SPELLINGS"].map(constant).join("") +
  ["escText", "decadeTally", "nameWithPunctHtml", "wholeWordsPrefixes", "reportNextWords", "parseAreaAddress", "lookWiderZoom", "lookWiderOffer", "censusYearMovedWords",
    "decadeBarTargets", "decadeTargetWords", "placesFrame", "decadeSpanWords", "startedInDecade", "pillShortForms", "nearestLineName", "cityCandidates", "searchFold", "fuzzyFold", "editDistance", "nearMiss",
    "religionTagKey", "religionTagMap", "religionReading", "focusKeyFor", "otherTraditionKey", "otherTraditionName"].map(lift).join("\n") +
  "\nfunction tileStartYear(v) { const m = /^(\\d{4})/.exec(String(v || \"\")); return m ? Number(m[1]) : null; }" +
  "\nthis.json = (fn, ...args) => JSON.stringify(this[fn](...args));", sandbox);
const call = (fn, ...args) => JSON.parse(vm.runInContext(`json(${JSON.stringify(fn)}, ...${JSON.stringify(args)})`, sandbox));
let checks = 0;

// one bar per decade of the control's range; years outside it are left out
assert.deepEqual(call("decadeTally", [1885, 1889, 1901, 1700, 2031], [1880, 1890, 1900]),
  [{ decade: 1880, count: 2 }, { decade: 1890, count: 0 }, { decade: 1900, count: 1 }]);
assert.match(source, /<div id="time-bars" class="time-bars" aria-hidden="true"><\/div>/, "the bars repeat the list for sight only");
assert.match(lift("renderTimeControl"), /List the \$\{/);
assert.match(source, /Back to recorded starts/);
checks += 4;

// a long name wraps before its last word, never between the word and its comma
assert.equal(call("nameWithPunctHtml", "St Mary's Catholic Church", ","),
  '<span dir="auto">St Mary&#39;s Catholic <span class="nowrap">Church,</span></span>');
assert.equal(call("nameWithPunctHtml", "<b>", ""), '<span dir="auto">&lt;b&gt;</span>', "escaped");
checks += 2;

// a census measure that does not fit is cut at a whole word
assert.deepEqual(call("wholeWordsPrefixes", "Religious affiliation, 2023"), ["Religious affiliation, 2023", "Religious affiliation,", "Religious"]);
assert.deepEqual(call("wholeWordsPrefixes", ""), []);
checks += 2;

// after the report pin drops, the banner says the next step, by keys too
assert.match(call("reportNextWords", false), /arrow keys/);
assert.doesNotMatch(call("reportNextWords", true), /arrow keys/, "no keys on a touch screen");
// a phone's line is short, so the banner keeps to two lines above the card
assert.match(call("reportNextWords", true), /sign in on its card/);
assert.ok(call("reportNextWords", true).length <= 60);
// the pin moves to just above the banner before its card opens, the card
// keeps above the banner, and a phone's report card leaves out directions
assert.ok(lift("dropReportPin").indexOf("map.panBy(") < lift("dropReportPin").indexOf("openPinCard();"));
assert.match(lift("chromeSafeRect"), /getElementById\("report-banner"\)[^]*rect\.bottom = Math\.min\(rect\.bottom, r\.top - 8\)/);
assert.match(lift("pinCardElement"), /if \(target && origin && !reporting\)/);
checks += 7;

// a census area from a link: "#area=<level>:<code>"
assert.deepEqual(call("parseAreaAddress", "ta:047"), { level: "ta", code: "047" });
assert.equal(call("parseAreaAddress", "TA:047"), null);
assert.equal(call("parseAreaAddress", ""), null);
checks += 3;

// "Look wider" steps out two whole zooms at a time, to zoom 8 at the widest,
// saying how wide the view is, at the widest step too
assert.equal(call("lookWiderZoom", 14.6), 12);
assert.equal(call("lookWiderZoom", 11), 9);
assert.equal(call("lookWiderZoom", 9), 8);
assert.deepEqual(call("lookWiderOffer", 12, 9400), { next: 10, words: "No mapped places in this view, about 9.4 km across." });
assert.deepEqual(call("lookWiderOffer", 10, 37600), { next: 8, words: "No mapped places in this view, about 38 km across." });
assert.deepEqual(call("lookWiderOffer", 8, 150000), { next: null, words: "No mapped places in this view, about 150 km across. The list looks no wider than this." }, "the last step names the view's width, never a radius, and says it is the last");
// and its way on is a search
assert.match(source, /offer\.next === null \? SEARCH_FOR_PLACE : \{/);
assert.match(source, /const SEARCH_FOR_PLACE = \{ \.\.\.SEARCH_INSTEAD, label: "Search for a place" \};/);
// the decade bars' tip sits below them, clear of the heading above
assert.match(fs.readFileSync(path.join(__dirname, "..", "..", "global", "styles", "maplibre-flat.css"), "utf8"), /\.time-bar-target:focus-visible::after \{\n  content: attr\(data-tip\);\n  position: absolute;\n  bottom: calc\(100% \+ 4px\);/);
assert.match(source, /\["search", "pin", "user", "near"\]\.includes\(where\.kind\)/, "Near me looks wider too");
checks += 9;

// the first census has none before it: the note says why the year moved
assert.equal(call("censusYearMovedWords", { year: 2023, from: 2018 }), "Showing 2023: 2018 is the first census here, with none before it to compare.");
checks += 1;

// About these counts sits in the summary, not in its last line, and Escape
// closes the summary back to its button
assert.match(source, /<p id="countsAbout" class="counts-about"><a class="counts-link" href="\$\{escText\(COUNTS_ABOUT_HREF\)\}">About these counts<\/a><\/p>/);
assert.match(source, /#map-counts/, "the link opens the guide's sentence on the map's counts");
checks += 2;

// the guide says what the map's counts are
const guide = fs.readFileSync(path.join(__dirname, "..", "..", "guides", "definition.html"), "utf8");
assert.match(guide, /<p class="purpose" id="map-counts">The map's dots and counts are OpenStreetMap records that the project has not reviewed/);
checks += 1;

// the decade bars' tap targets are 24 px wide at least: one per decade, or
// neighbouring decades together where a decade alone is narrower, a short
// last group joining the one before; decades listed together
const tally = [1840, 1850, 1860, 1870, 1880].map((decade) => ({ decade, count: 1 }));
assert.deepEqual(call("decadeBarTargets", tally, 200).map((t) => [t.decade, t.span]), [[1840, 10], [1850, 10], [1860, 10], [1870, 10], [1880, 10]]);
assert.deepEqual(call("decadeBarTargets", tally, 100).map((t) => [t.decade, t.span, t.bars.length]), [[1840, 20, 2], [1860, 30, 3]]);
const nineteen = Array.from({ length: 19 }, (_, i) => ({ decade: 1840 + 10 * i, count: 1 }));
for (const width of [214, 284]) {
  const groups = call("decadeBarTargets", nineteen, width);
  const realised = (len) => ((width - 2 * (groups.length - 1)) * len) / 19;
  assert.ok(groups.every((g) => realised(g.bars.length) >= 24), `every target 24 px wide at ${width} px`);
  assert.equal(groups.reduce((n, g) => n + g.bars.length, 0), 19);
}
assert.equal(call("decadeSpanWords", 1840, 30), "1840s to 1860s");
assert.equal(call("decadeSpanWords", 1840, 20), "1840s and 1850s");
assert.equal(call("decadeSpanWords", 1840), "1840s");
assert.equal(call("startedInDecade", { start_date: "1859" }, 1840, 20), true);
assert.equal(call("startedInDecade", { start_date: "1859" }, 1840), false);
// a target of three decades lists all three, and names them on hover and focus
assert.equal(call("startedInDecade", { start_date: "1865" }, 1840, 30), true);
assert.equal(call("decadeTargetWords", { decade: 1840, span: 20, bars: [{ count: 3 }, { count: 9 }] }), "1840s and 1850s: 12 recorded starts");
assert.equal(call("decadeTargetWords", { decade: 1840, span: 10, bars: [{ count: 1 }] }), "1840s: 1 recorded start");
assert.match(lift("renderTimeControl"), /<button type="button" class="time-bar-target/);
assert.match(lift("renderTimeControl"), /data-tip=/);
// "Show these places" frames what it lists
assert.deepEqual(call("placesFrame", [[174.77, -41.29], [174.78, -41.28]]), [174.77, -41.29, 174.78, -41.28]);
assert.equal(call("placesFrame", []), null);
const one = call("placesFrame", [[174.77, -41.29]]);
assert.ok(one[2] - one[0] >= 0.004 - 1e-9, "a single place gets a box round it");
assert.match(source, /openPlacesPanel\(null, \{ opener: button, focusHeading: true \}\);\n      refreshPlacesPanel\(true\);\n      frameListedPlaces\(\);/);
// when decades tie, the end of play links each one
assert.match(lift("renderTimeControl"), /const tied = timeState\.ended\.tied \|\| \[timeState\.ended\.decade\];/);
assert.match(lift("renderTimeControl"), /tied\.length > 1 \? `Show the \$\{d\}s places` : "Show these places"/);
checks += 12;

// the pill is shortened by whole clauses, never cut by an ellipsis: the other
// tags, then the traditions, then the area, "mapped" and the noun; "(sample)"
// stays beside the count at every width;
// the count stays whole
assert.deepEqual(call("pillShortForms", "3,425 places (sample) · 14 traditions · 3 other tags"),
  ["3,425 places (sample) · 14 traditions", "3,425 places (sample)", "3,425 (sample)"]);
assert.deepEqual(call("pillShortForms", "30 mapped places in view near Kilbirnie · 3 traditions"),
  ["30 mapped places in view near Kilbirnie", "30 mapped places", "30 places", "30"]);
assert.deepEqual(call("pillShortForms", "Partial coverage · 54 places loaded"), [], "the clause with the count is never dropped");
assert.deepEqual(call("pillShortForms", "Showing Christian: 57 of 62"), []);
checks += 4;

// a keyboard pin move names the nearest street from the background map's
// loaded lines, within 60 m
const lines = [
  { properties: { name: "Cuba Street" }, geometry: { type: "LineString", coordinates: [[174.7745, -41.2930], [174.7745, -41.2900]] } },
  { properties: { name: "Dixon Street", "name:en": "Dixon Street" }, geometry: { type: "MultiLineString", coordinates: [[[174.7700, -41.2915], [174.7800, -41.2915]]] } }
];
assert.equal(call("nearestLineName", lines, [174.7748, -41.2925], 60), "Cuba Street", "about 25 m from Cuba Street");
assert.equal(call("nearestLineName", lines, [174.7760, -41.2916], 60), "Dixon Street", "about 11 m from Dixon Street");
assert.equal(call("nearestLineName", lines, [174.7900, -41.2800], 60), "", "nothing within 60 m");
assert.match(lift("basemapPartsAt"), /querySourceFeatures\(source, \{ sourceLayer: kind \}\)/, "read from the loaded tiles, not the drawn labels");
checks += 4;

// a city typed at any zoom: the page's cities and the further cities it names
const presets = [{ label: "Wellington", coords: [174.78, -41.29], zoom: 10 }, { label: "Christchurch", coords: [172.64, -43.53] }, { label: "Auckland", coords: [174.76, -36.85] }];
assert.equal(call("cityCandidates", "christchurch", presets)[0].label, "Christchurch");
assert.equal(call("cityCandidates", "auckalnd", presets)[0].label, "Auckland", "a misspelt city");
assert.match(source, /cities: opts\.lookup \? \[\] : cityCandidates\(query, cityPresets\.concat\(RC\.searchCities \|\| \[\]\)\),/);
const globalPage = fs.readFileSync(path.join(__dirname, "..", "..", "global", "index.html"), "utf8");
assert.match(globalPage, /searchCities: \[[\s\S]*\{ label: "Christchurch", coords: \[172\.6362, -43\.5321\] \}/);
checks += 4;

// a tag that names no faith is never shown as a tradition: "neutral" counts as
// not recorded, and a shared room's tag is "Shared or multi-faith"
const tags = vm.runInContext("religionTagMap(null, ['christian', 'muslim'])", sandbox);
assert.equal(vm.runInContext("(t) => focusKeyFor('neutral', ['christian', 'muslim'], t)", sandbox)(tags), "unrecorded");
assert.equal(vm.runInContext("(t) => focusKeyFor('Secular', ['christian', 'muslim'], t)", sandbox)(tags), "unrecorded");
assert.equal(call("otherTraditionName", call("otherTraditionKey", "interfaith")), "Shared or multi-faith");
assert.equal(call("otherTraditionName", call("otherTraditionKey", "multifaith")), "Shared or multi-faith");
checks += 4;

// Near Me's words for each way a request ends without a fix, and the row
// of ways on: Try again first, then the two routes that need no location
{
  const words = new vm.Script(lift("onAppleTouchDevice") + constant("LOCATION_WORDS") + lift("locationErrorWords") + "\nthis.words = locationErrorWords; this.apple = onAppleTouchDevice;");
  // the test's own device is neither an iPhone nor an iPad
  const box = { navigator: { userAgent: "Mozilla/5.0 (Linux; Android 16) Chrome/153 Mobile", maxTouchPoints: 5 } };
  vm.createContext(box);
  words.runInContext(box);
  assert.equal(box.words(1), "Location is off for this site. To use Near Me, allow location for this site in your browser's site settings, then press Try again.");
  // on an iPhone or iPad the browser app itself needs location, in Settings
  assert.equal(box.words(1, true), "Location is off for this browser or this site. On an iPhone or iPad, open the Settings app, find your browser (Chrome or Safari, under Apps on recent versions), tap Location and choose While Using the App. Then come back, press Try again and allow location when asked.");
  assert.equal(box.apple(), false);
  for (const [agent, touch, want] of [
    ["Mozilla/5.0 (iPhone; CPU iPhone OS 20_1 like Mac OS X) AppleWebKit/605.1.15 CriOS/153.0 Mobile/15E148 Safari/604.1", 5, true],
    ["Mozilla/5.0 (iPad; CPU OS 20_1 like Mac OS X) AppleWebKit/605.1.15 Version/20.1 Mobile/15E148 Safari/604.1", 5, true],
    ["Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/20.1 Safari/605.1.15", 5, true],
    ["Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/20.1 Safari/605.1.15", 0, false],
    ["Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/153.0 Safari/537.36", 10, false]
  ]) {
    box.navigator = { userAgent: agent, maxTouchPoints: touch };
    assert.equal(box.apple(), want, agent);
    assert.equal(box.words(1), want ? "Location is off for this browser or this site. On an iPhone or iPad, open the Settings app, find your browser (Chrome or Safari, under Apps on recent versions), tap Location and choose While Using the App. Then come back, press Try again and allow location when asked." : "Location is off for this site. To use Near Me, allow location for this site in your browser's site settings, then press Try again.");
  }
  box.navigator = { userAgent: "", maxTouchPoints: 0 };
  assert.doesNotMatch(box.words(1, true), /Privacy & Security|Location Services ›/, "no settings path that lacks the browser's own entry");
  assert.match(box.words(2), /^Your device could not tell where you are just now\./);
  assert.match(box.words(3), /^Finding your location took too long\./);
  assert.match(box.words("waiting"), /^Still looking for your location… Press Try again/);
  assert.match(box.words(undefined), /^Your location could not be found\. Press Try again/);
  for (const code of [1, 2, 3, "waiting", 9]) assert.match(box.words(code), /Try again/, `code ${code} names Try again`);
  assert.notEqual(box.words(1), box.words(2));
  assert.notEqual(box.words(2), box.words(3));
  assert.match(lift("locationActions"), /return nearMeIntent \? \[TRY_LOCATION_AGAIN, STOP_LOOKING, SEARCH_INSTEAD, CHOOSE_POINT\] : \[TRY_LOCATION_AGAIN, SEARCH_INSTEAD, CHOOSE_POINT\];/);
  assert.match(source, /const LOCATION_WAIT_MS = 10000;/);
  assert.match(source, /navigator\.permissions\.query\(\{ name: "geolocation" \}\)/);
  assert.match(source, /status\.state === "granted" && nearMeRefused\) retryLocation\(\)/);
  checks += 15;
}

// Try again over each state of the location control, with the control's
// own steps (maplibre 3.6.1): one trigger() from the background locks on,
// a second would turn location off
{
  const steps = new vm.Script(lift("locationRetryStep") + "\nthis.step = locationRetryStep;");
  const box = {};
  vm.createContext(box);
  steps.runInContext(box);
  assert.equal(box.step("OFF"), "ask");
  assert.equal(box.step(undefined), "ask");
  assert.equal(box.step("WAITING_ACTIVE"), "wait");
  assert.equal(box.step("WAITING_ACTIVE", true), "restart", "a request that has gone unanswered past the wait is asked afresh");
  assert.equal(box.step("BACKGROUND"), "lock");
  assert.equal(box.step("BACKGROUND_ERROR"), "lock");
  assert.equal(box.step("ACTIVE_LOCK"), "restart");
  assert.equal(box.step("ACTIVE_ERROR"), "restart");
  checks += 7;
  // wired: retryLocation against a control that steps as maplibre's does
  const run = (start, located, waitPassed = false) => {
    const log = [];
    const control = {
      _watchState: start,
      trigger() {
        const s = this._watchState;
        if (s === "OFF") this._watchState = "WAITING_ACTIVE";
        else if (s === "BACKGROUND") this._watchState = "ACTIVE_LOCK";
        else { this._watchState = "OFF"; wired.nearMeIntent = false; log.push("end"); }
        log.push(`${s}>${this._watchState}`);
      }
    };
    const wired = { geolocate: control, nearMeToken: 0, locationWaitPassed: waitPassed, nearMeIntent: false, nearMeRefused: true, userLocation: located ? [174.77, -41.29] : null,
      setSummaryArea() {}, openPlacesPanel: (ctx) => log.push(ctx.message ? "panel:still" : "panel"), armLocationWait: () => log.push("wait-armed"),
      nearMeFit: () => { log.push("fit"); return Promise.resolve(); }, setTimeout() {}, syncNearMe() {},
      locationErrorWords: () => "Still looking", locationActions: () => [] };
    vm.createContext(wired);
    vm.runInContext(lift("locationRetryStep") + lift("retryLocation") + "\nretryLocation();", wired);
    return { state: control._watchState, intent: wired.nearMeIntent, log };
  };
  const fromBackground = run("BACKGROUND", true);
  assert.equal(fromBackground.state, "ACTIVE_LOCK", "a fix held in the background locks on, location stays on");
  assert.ok(!fromBackground.log.includes("end"), "never turned off");
  assert.ok(fromBackground.log.includes("fit"), "the list opens round the last fix");
  assert.equal(run("BACKGROUND_ERROR", true).state, "ACTIVE_LOCK");
  const fromOff = run("OFF", false);
  assert.equal(fromOff.state, "WAITING_ACTIVE");
  assert.equal(fromOff.intent, true, "the request stands until its fix");
  const fromError = run("ACTIVE_ERROR", false);
  assert.equal(fromError.state, "WAITING_ACTIVE", "an error ends the watch and asks afresh");
  assert.equal(fromError.intent, true, "the end of the old watch does not clear the new request");
  const waiting = run("WAITING_ACTIVE", false);
  assert.equal(waiting.state, "WAITING_ACTIVE", "a request under way is left to finish");
  assert.ok(waiting.log.includes("panel:still"), "and the Still looking line stays");
  const unanswered = run("WAITING_ACTIVE", false, true);
  assert.ok(unanswered.log.includes("end"), "past the wait the unanswered request ends");
  assert.equal(unanswered.state, "WAITING_ACTIVE", "and a fresh one is asked");
  assert.equal(unanswered.intent, true);
  checks += 14;
}

// Forget on the resume offer: what it says it forgot, and one removal that
// ends the offer's watchers and keeps the focus on the page's controls
{
  const said = new vm.Script(lift("resumeForgottenWords") + "\nthis.said = resumeForgottenWords;");
  const box = {};
  vm.createContext(box);
  said.runInContext(box);
  assert.equal(box.said(true, true), "Forgotten on this device: the view and the pair");
  assert.equal(box.said(false, true), "Forgotten on this device: the pair");
  assert.equal(box.said(true, false), "Forgotten on this device: the view");
  const offer = source.slice(source.indexOf("const offerResume = () => {"), source.indexOf("// ── keyboard"));
  assert.match(offer, /const hadPair = Boolean\(pinnedView\);\n      forgetResumeView\(true\);\n      if \(hadPair\) keepPinnedView\(null\);/, "Forget clears the pair as well as the view");
  assert.match(offer, /if \(attribWatch\) attribWatch\.disconnect\(\);/);
  assert.match(offer, /window\.removeEventListener\("resize", liftOffer\);/);
  assert.match(offer, /map\.off\("dragstart", onDrag\);/);
  assert.match(offer, /\[countsToggle, document\.getElementById\("bar-search"\), document\.getElementById\("near-me"\)\]/, "the focus goes to the summary pill first");
  assert.doesNotMatch(offer, /offer\.remove\(\);\n      hideOnboard/, "every way out goes through the one removal");
  assert.match(lift("forgetResumeView"), /if \(hideOffer\) removeResumeOffer\(\);/);
  checks += 10;
}
// one place is a place, in the singular
assert.match(source, /mapped \$\{Number\(row\.place_count\) === 1 \? "place" : "places"\} of worship/);
checks += 1;

// a failed tile counts as settled before its error raises the coverage flag
// (the error timer waits 300 ms): a ready count is read only after that
{
  const settle = Number(/const TILE_ERROR_SETTLE_MS = (\d+);/.exec(source)[1]);
  const errorWait = Number(/problemTimer = setTimeout\(\(\) => setMapProblem\([^)]*\), (\d+)\);/.exec(source)[1]);
  assert.ok(settle > errorWait, "the count waits longer than the error timer");
  const timers = [];
  let problem = null;
  const box = {
    TILE_ERROR_SETTLE_MS: settle,
    map: { once: (event, fn) => fn(), triggerRepaint: () => {}, getCenter: () => ({ lng: 174.77, lat: -41.29 }), getZoom: () => 13 },
    mapMoveCount: 0,
    effectiveDotMode: () => "points", DATED: { source: "dated" }, SOURCES: { places: "places" },
    sourceSettled: () => true,
    measureBox: () => ({ state: "ready", partial: Boolean(problem) }),
    measureSummary: () => ({ state: "ready", partial: Boolean(problem) }),
    setTimeout: (fn, ms) => timers.push({ fn, ms })
  };
  vm.createContext(box);
  vm.runInContext(lift("measureBoxWhenReady") + lift("measureWhenReady") + lift("cameraMark") + lift("movedSince"), box);
  for (const name of ["measureBoxWhenReady", "measureWhenReady"]) {
    const read = [];
    problem = null;
    timers.length = 0;
    if (name === "measureBoxWhenReady") box.measureBoxWhenReady({}, (s) => read.push(s));
    else box.measureWhenReady((s) => read.push(s));
    assert.equal(read.length, 0, `${name}: nothing is read before the error timer has run`);
    // the tile's error is reported, then its timer raises the flag
    problem = "tiles";
    timers.filter((t) => t.ms >= settle).forEach((t) => t.fn());
    assert.equal(read.length, 1);
    assert.equal(read[0].partial, true, `${name}: the failed tile reads as partial coverage`);
  }
  checks += 7;
  // a move during the wait: what is drawn is another view, so nothing is
  // read until the map is idle again, and then the view it shows
  for (const name of ["measureBoxWhenReady", "measureWhenReady"]) {
    const read = [];
    problem = null;
    timers.length = 0;
    box.mapMoveCount = 0;
    box.map.getCenter = () => ({ lng: 174.77, lat: -41.29 });
    if (name === "measureBoxWhenReady") box.measureBoxWhenReady({}, (s) => read.push(s));
    else box.measureWhenReady((s) => read.push(s));
    // the visitor pans during the wait
    box.mapMoveCount += 1;
    box.map.getCenter = () => ({ lng: 174.9, lat: -41.2 });
    const first = timers.filter((t) => t.ms >= settle);
    first.forEach((t) => t.fn());
    assert.equal(read.length, 0, `${name}: a move during the wait reads nothing`);
    const next = timers.filter((t) => t.ms >= settle && !first.includes(t));
    assert.equal(next.length, 1, `${name}: it waits for the next idle`);
    next[0].fn();
    assert.equal(read.length, 1, `${name}: the still map is read`);
    checks += 3;
  }
}

// on a phone the search dock is one of the sheets: opening it closes the
// summary and the others by the rule the panels share
{
  const dock = lift("setDockOpen");
  assert.match(dock, /if \(open && IS_MOBILE\) \{[\s\S]*?claimPanelSide\("dock"\);/);
  assert.match(lift("darkPanels"), /\{ name: "dock", isOpen: \(\) => IS_MOBILE && dockIsOpen\(\), close: \(\) => setDockOpen\(false\) \}/);
  const box = {};
  vm.createContext(box);
  vm.runInContext(lift("claimPanelSide"), box);
  const closed = [];
  const panel = (name, open) => ({ name, isOpen: () => open, close: () => closed.push(name) });
  const gave = box.claimPanelSide("dock", [panel("summary", true), panel("pair", false), panel("dock", true), panel("countries", true)]);
  assert.deepEqual([...gave], ["summary", "countries"], "every other open sheet gives way, and the dock stays");
  checks += 3;
  // the census sheet is one of them on a phone: Search and Contribute fold
  // it, and it closes Search (and an open card) as it opens
  assert.match(lift("darkPanels"), /\{ name: "census", isOpen: \(\) => IS_MOBILE && censusPanelOpen && Boolean\(censusPanel && !censusPanel\.hidden\), close: \(\) => foldCensusOnPhone\(\) \}/);
  assert.match(lift("syncCensusPanel"), /if \(opening\) \{\n\s*claimPanelSide\("census", darkPanels\(\)\.filter\(\(panel\) => panel\.name !== "compare"\)\);\n\s*\/\/[^\n]*\n\s*if \(activePlacePopup\) activePlacePopup\.remove\(\);/);
  assert.match(dock, /claimPanelSide\("dock"\);\n\s*if \(timeState\.on\) setTimeOn\(false, null, \{ quiet: true \}\);\n\s*if \(activePlacePopup\) activePlacePopup\.remove\(\);/, "Search closes an open card on a phone");
  checks += 3;
}

// recorded starts keeps to half the width on every phone held on its side up
// to 480 px tall, 320 px tall as well
{
  const flat = fs.readFileSync(path.join(__dirname, "..", "..", "global", "styles", "maplibre-flat.css"), "utf8");
  assert.ok(flat.includes("@media (pointer: coarse) and (max-height: 480px) and (orientation: landscape) {\n  .time-control { right: auto; width: min(50vw, 420px); }"), "the half-width rule has no lower height");
  assert.doesNotMatch(flat, /min-height: 341px/);
  assert.match(flat, /@media \(pointer: coarse\) and \(max-height: 340px\) and \(orientation: landscape\) \{\n  \.time-panel \{ right: auto; width: min\(50vw, 420px\); \}/, "below 341 px the full-screen panel keeps to half the width too");
  checks += 3;
}

// on a phone held upright up to 700 px tall the summary's footer scrolls with
// it, so it never lies over a control as the summary opens or scrolls
{
  const flat = fs.readFileSync(path.join(__dirname, "..", "..", "global", "styles", "maplibre-flat.css"), "utf8");
  assert.ok(flat.includes("@media (max-height: 700px) {\n  .counts-footer { position: static; margin-bottom: -4px; }\n}"));
  checks += 1;
}
// a location error by its code: only a refusal ends a pending Near Me; no
// position or a timeout keeps the request while the watch runs on, says it
// is still looking and asks once for a coarse position, whose answer goes
// through the control as a fix does
{
  const make = (state) => {
    const log = [];
    const box = {
      nearMeToken: 0, endingNearMe: false, placesIsOpen: () => false, placesContext: null, closePlacesPanel: () => log.push(["closed"]),
      armLocationWait: () => {},
      nearMeIntent: true, nearMeRefused: false, coarseLocationAsked: false, COARSE_LOCATION: { enableHighAccuracy: false, timeout: 15000, maximumAge: 300000 },
      geolocate: { _watchState: state, _onSuccess: (p) => log.push(["fix", p.coords.latitude]), trigger() { log.push(["trigger", this._watchState]); this._watchState = "OFF"; } },
      navigator: { geolocation: { getCurrentPosition: (ok, fail, opts) => { log.push(["coarse", opts]); box.__ok = ok; box.__fail = fail; } } },
      clearLocationWait: () => {}, syncNearMe: () => {}, locationActions: () => ["Try again"],
      locationErrorWords: (code) => (code === 1 ? "Location is off" : code === "waiting" ? "Still looking" : `words ${code}`),
      openPlacesPanel: (ctx) => log.push(["panel", ctx.message && ctx.message.text])
    };
    box.locateWatching = () => Boolean(box.geolocate._watchState && box.geolocate._watchState !== "OFF");
    vm.createContext(box);
    vm.runInContext(lift("onLocationError") + lift("askCoarseLocation") + lift("endNearMeRequest") + lift("startNearMeRequest"), box);
    return { box, log };
  };
  // one request at a time: an answer for an ended request does nothing
  {
    // an old coarse answer arriving during a new request
    const { box, log } = make("ACTIVE_ERROR");
    box.onLocationError({ code: 3 });
    const oldOk = box.__ok;
    const oldFail = box.__fail;
    box.endNearMeRequest();
    assert.deepEqual(log.find((e) => e[0] === "trigger"), ["trigger", "ACTIVE_ERROR"], "a request no fix answered turns location off");
    assert.equal(box.nearMeIntent, false);
    assert.equal(box.coarseLocationAsked, false, "the next request may ask for a coarse position again");
    box.startNearMeRequest();
    box.geolocate._watchState = "WAITING_ACTIVE";
    oldOk({ coords: { latitude: -41.3, longitude: 174.7 } });
    assert.ok(!log.some((e) => e[0] === "fix"), "the old coarse answer is not taken by the new request");
    oldFail({ code: 1 });
    assert.equal(box.nearMeRefused, false, "nor is its old refusal");
    assert.equal(box.nearMeIntent, true, "the new request stands");
    checks += 6;
  }
  {
    // a coarse refusal ends the precise watch too
    const { box, log } = make("ACTIVE_ERROR");
    box.onLocationError({ code: 2 });
    box.__fail({ code: 1 });
    assert.ok(log.some((e) => e[0] === "trigger"), "the watch is switched off");
    assert.equal(box.nearMeIntent, false);
    assert.equal(box.nearMeRefused, true);
    assert.deepEqual(log[log.length - 1], ["panel", "Location is off"]);
    checks += 4;
  }
  {
    // a request a fix answered keeps location on as it ends; the waiting
    // sheet closes with the request
    const { box, log } = make("ACTIVE_LOCK");
    box.placesIsOpen = () => true;
    box.placesContext = { kind: "user", waiting: true };
    box.endNearMeRequest();
    assert.ok(!log.some((e) => e[0] === "trigger"), "location stays on after a fix");
    assert.ok(log.some((e) => e[0] === "closed"), "the waiting sheet closes");
    checks += 2;
  }
  {
    // the wait's line and the list after the places draw act only for their
    // own request
    const timers = [];
    const shown = [];
    const box = { nearMeToken: 0, nearMeIntent: false, locationWaitTimer: 0, locationWaitPassed: false, coarseLocationAsked: false, LOCATION_WAIT_MS: 10000,
      setTimeout: (fn) => { timers.push(fn); return timers.length; }, clearTimeout: () => {}, locateWatching: () => true,
      locationErrorWords: () => "Still looking", locationActions: () => [], openPlacesPanel: (ctx) => shown.push(ctx) };
    vm.createContext(box);
    vm.runInContext(lift("clearLocationWait") + lift("armLocationWait") + lift("startNearMeRequest"), box);
    box.startNearMeRequest();
    box.nearMeToken += 1;
    box.nearMeIntent = true;
    timers[0]();
    assert.equal(shown.length, 0, "an old wait says nothing in a new request");
    checks += 1;
    let release;
    const fit = { nearMeToken: 5, nearMeBusy: false, placesContext: null, PLACES_LIST_MIN_ZOOM: 12, NEAR_ME_ZOOM: 15,
      map: { getCenter: () => ({ lng: 174.7745, lat: -41.2925 }), getZoom: () => 15, jumpTo: () => {} },
      haversineMetres: () => 0, renderPlacesWaiting: () => {}, placesIsOpen: () => false,
      whenPlacesDrawn: () => new Promise((resolve) => { release = resolve; }), openPlacesPanel: (ctx) => shown.push(ctx) };
    vm.createContext(fit);
    vm.runInContext("async " + lift("nearMeFit"), fit);
    const done = fit.nearMeFit([174.7745, -41.2925]);
    fit.nearMeToken += 1;
    release();
    done.then(() => assert.equal(shown.length, 0, "location turned off while the places drew: the list does not reopen"));
    checks += 1;
  }
  for (const code of [2, 3]) {
    const { box, log } = make("ACTIVE_ERROR");
    box.onLocationError({ code });
    assert.equal(box.nearMeIntent, true, `code ${code}: the request stands`);
    assert.deepEqual(log[0], ["panel", "Still looking"]);
    assert.equal(log[1][0], "coarse", "a coarse position is asked for");
    assert.equal(log[1][1].enableHighAccuracy, false);
    box.onLocationError({ code });
    assert.equal(log.filter((e) => e[0] === "coarse").length, 1, "once for each request");
    box.__ok({ coords: { latitude: -41.29, longitude: 174.77 } });
    assert.deepEqual(log[log.length - 1], ["fix", -41.29], "its answer goes through the control as a fix");
    checks += 6;
  }
  {
    const { box, log } = make("OFF");
    box.onLocationError({ code: 1 });
    assert.equal(box.nearMeIntent, false, "a refusal ends the request");
    assert.equal(box.nearMeRefused, true);
    assert.deepEqual(log, [["panel", "Location is off"]], "and only a refusal says location is off");
    checks += 3;
  }
  {
    // the coarse request fails too: its own words, Try again, and the
    // request still stands for the watch
    const { box, log } = make("ACTIVE_ERROR");
    box.onLocationError({ code: 3 });
    box.__fail({ code: 3 });
    assert.deepEqual(log[log.length - 1], ["panel", "words 3"]);
    assert.equal(box.nearMeIntent, true);
    checks += 2;
  }
  const options = /new maplibregl\.GeolocateControl\(\{\n\s*positionOptions: \{ enableHighAccuracy: true, timeout: 20000, maximumAge: 60000 \}/;
  assert.match(source, options, "a precise fix may take 20 s, and a position from the last minute answers at once");
  checks += 1;
}
console.log(`next-steps.test.cjs ok (${checks} checks)`);
