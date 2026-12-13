// the edges and the ways on: the census card's largest change, "Somewhere
// mixed", the one-time note on shapes, the summary's short-screen fold,
// Look wider from Near me, the pill's two lines, the resume offer's row and
// the desktop card's More
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const source = fs.readFileSync(path.join(__dirname, "region-map.js"), "utf8");
const flat = fs.readFileSync(path.join(__dirname, "..", "..", "global", "styles", "maplibre-flat.css"), "utf8");
const shell = fs.readFileSync(path.join(__dirname, "..", "..", "shared", "map-shell.css"), "utf8");
const regionCss = fs.readFileSync(path.join(__dirname, "region-map.css"), "utf8");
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
vm.runInContext(["MIXED_CITIES", "SHAPE_MIN_ZOOM"].map(constant).join("") +
  ["censusNumber", "largestCensusChange", "censusChangeFactWords", "mixedCity", "shapesKeyWanted", "lookWiderLabel"].map(lift).join("\n") +
  "\nthis.json = (fn, ...args) => JSON.stringify(this[fn](...args));", sandbox);
const call = (fn, ...args) => JSON.parse(vm.runInContext(`json(${JSON.stringify(fn)}, ...${JSON.stringify(args)})`, sandbox));
let checks = 0;

const boot = fs.readFileSync(path.join(__dirname, "..", "..", "shared", "map-boot.js"), "utf8");
for (const [rc, expected] of [[{}, "backdrop"], [{defaultBasemap:"toner"}, "toner"]]) {
  const window = { REGION_CONFIG: rc };
  vm.runInNewContext(boot, {window});
  assert.equal(window.PowBoot.styleUrl("test"), "https://api.maptiler.com/maps/" + expected + "/style.json?key=test");
  assert.equal(vm.runInNewContext(constant("DEFAULT_BASEMAP_ID") + "DEFAULT_BASEMAP_ID", {RC:rc}), expected);
  checks += 2;
}
for (const boot of [true, false]) {
  const rc = { onboarding: { title: "Explore", compact: true } };
  const markup = vm.runInNewContext(lift("onboardCopy") + lift("onboardCardMarkup") + "onboardCardMarkup(rc, {boot})", {rc, boot});
  assert.match(markup, /aria-expanded="false" aria-controls="start-choices"/);
  assert.match(markup, /id="start-choices" hidden/);
  assert.doesNotMatch(markup, /onboard-body/);
  checks += 3;
}

// the census card's "Another fact": the largest change between two censuses
// in a row, with its years
const change = call("largestCensusChange", [
  { label: "Religious affiliation", points: [[2013, 55.0], [2018, 48.6], [2023, 44.1]] },
  { label: "No religion", points: [[2013, 41.9], [2018, 48.6], [2023, 51.6]] }
]);
assert.deepEqual([change.label, change.from, change.to], ["No religion", 2013, 2018]);
assert.equal(call("censusChangeFactWords", change), "No religion rose from 41.9% in 2013 to 48.6% in 2018, the largest change between two censuses here (6.7 points).");
assert.equal(call("largestCensusChange", [{ label: "X", points: [[2013, 5], [2018, NaN]] }]), null, "no two censuses in a row");
assert.match(call("censusChangeFactWords", { label: "Religious affiliation", from: 2018, to: 2023, a: 48.6, b: 44.1, delta: -4.5 }), /^Religious affiliation fell from 48\.6% in 2018 to 44\.1% in 2023/);
assert.match(lift("openCensusPopup"), /census-fact-more" aria-expanded="false">Another fact</);
checks += 5;
// a missing value is missing, never zero: an area with no 2018 value and
// 60.98% in 2023 (Ara Hill, a New Zealand SA2) has no change to tell
assert.equal(call("largestCensusChange", [{ label: "Religious affiliation", points: [[2013, null], [2018, null], [2023, 60.98]] }]), null, "null is not zero");
assert.equal(call("largestCensusChange", [{ label: "Religious affiliation", points: [[2018, ""], [2023, 60.98]] }]), null, "empty is not zero");
assert.equal(call("largestCensusChange", [{ label: "Religious affiliation", points: [[2018, "n/a"], [2023, 60.98]] }]), null, "not a number is not zero");
assert.equal(call("largestCensusChange", [{ label: "Religious affiliation", points: [[2018, undefined], [2023, 60.98]] }]), null, "undefined is not zero");
// Romania's LAU area 27169 (Abrămuţ): 99.6% in 2011 and nothing in 2021, on the same basis
assert.equal(call("largestCensusChange", [{ label: "Religious affiliation", points: [[2011, 99.6, ""], [2021, null, ""]] }]), null, "a value beside a missing one makes no change");
// a missing middle year makes no comparison across it
assert.equal(call("largestCensusChange", [{ label: "No religion", points: [[2013, 30], [2018, null], [2023, 45]] }]), null, "2013 is never set beside 2023 across a missing 2018");
const besideGap = call("largestCensusChange", [{ label: "No religion", points: [[2006, 20], [2013, 30], [2018, null], [2023, 45]] }]);
assert.deepEqual([besideGap.from, besideGap.to, besideGap.delta], [2006, 2013, 10], "only the adjacent pair with both values");
// a comparison the census withholds (the point's fourth element) is skipped
assert.equal(call("largestCensusChange", [{ label: "Religious affiliation", points: [[2013, 50, "", false], [2018, 40, "", true]] }]), null, "withheld");
assert.equal(call("censusNumber", null), null);
assert.equal(call("censusNumber", 0), 0, "a real zero stays zero");
checks += 11;

// "Visit a city": the first of the mixed cities the page offers, not a
// start already offered
const presets = [{ label: "Wellington", coords: [174.78, -41.29] }, { label: "London", coords: [-0.13, 51.5] }, { label: "Singapore", coords: [103.8, 1.35] }];
assert.equal(call("mixedCity", presets).label, "Singapore");
assert.equal(call("mixedCity", presets, [{ label: "Singapore" }]).label, "London");
assert.equal(call("mixedCity", [{ label: "Wellington", coords: [174.78, -41.29] }]), null);
assert.match(source, /label: `Visit \$\{mixed\.label\}`, title: /);
assert.match(lift("showPairCities"), /go\.textContent = `Visit \$\{mixed\.label\}`;/);
checks += 5;

// the one-time note on shapes: shown once the shapes show, never again, and
// never over the open summary
assert.equal(call("shapesKeyWanted", true, 12, false, false), true);
assert.equal(call("shapesKeyWanted", true, 12, true, false), false, "kept on the device");
assert.equal(call("shapesKeyWanted", true, 10, false, false), false);
assert.equal(call("shapesKeyWanted", true, 12, false, true), false);
assert.equal(call("shapesKeyWanted", true, 12, false, false, false), false, "no shape drawn in view");
assert.match(source, /map\.on\("idle", \(\) => syncShapesKey\(\)\);/);
assert.match(lift("syncShapesKey"), />Shapes mark each tradition</);
assert.match(lift("syncShapesKey"), /openSummary\(\);/);
checks += 8;

// "Compare with another city" beside "Explore another city"
assert.match(source, /id="counts-another-city">Explore another city<\/button><button type="button" class="counts-link" id="counts-compare-city">Compare with another city<\/button>/);
checks += 1;

// the pair's cities, asked for before the sheet has drawn, wait for it and
// stay through its redraws until one is chosen
assert.match(lift("showPairCities"), /if \(!body\) \{\n    pairCitiesWanted = "focus";/);
assert.match(lift("renderPairSheet"), /if \(pairCitiesWanted\) showPairCities\(null, \{ focus: inCities \|\| pairCitiesWanted === "focus" \}\);/);
assert.match(lift("pairToCity"), /pairCitiesWanted = false;/);
checks += 3;

// Look wider from Near me too
assert.equal(call("lookWiderLabel", "user"), "Look wider around you");
assert.equal(call("lookWiderLabel", "pin"), "Look wider around this pin");
// the count line does not repeat what the offer says
assert.match(source, /setPlacesCount\(wider \? "An area without dots may be unmapped\." : "No mapped places in this view\. An area without dots may be unmapped\."\);/);
checks += 3;

// a short screen: the footer scrolls with the summary, the coverage folds
// behind "About these counts", and possible or former rings are named as
// not counted in the total
assert.match(constant("SUMMARY_SHORT_QUERY"), /\(max-height: 480px\)/);
assert.match(flat, /@media \(max-height: 480px\) \{\n  \.counts-footer \{ position: static;/);
assert.match(lift("renderCountsAbout"), /<summary>About these counts<\/summary>/);
assert.match(source, /possible or former places shown, not counted/);
checks += 4;

// the pill keeps to two lines
assert.match(constant("PILL_MAX_LINES"), /= 2;/);
checks += 1;

// the resume offer in one row, Forget a button
assert.match(flat, /#resume-offer \.resume-forget \{\n  flex: none;[\s\S]*?border-radius: var\(--r-pill\);/);
assert.match(flat, /flex-wrap: nowrap;\n    justify-content: space-between;/);
checks += 2;

// the desktop card: Street View and the correction route, the rest under More
const actions = lift("placeActionsHtml");
assert.match(actions, /<details class="card-more"><summary>More/);
assert.ok(actions.indexOf("Open in OpenStreetMap") > actions.indexOf("const more = []"), "the record on openstreetmap is under More");
assert.ok(actions.indexOf(">Directions") > actions.indexOf("const more = []") && actions.indexOf("sv-toggle") < actions.indexOf("const more = []"), "Street View is in view and Directions under More");
checks += 3;

// the edges: the area hint off a phone, the census button and the possible
// row at 44 px, the country list's years at 13 px, the report banner in one
// place and landscape sheets with a held heading
assert.match(regionCss, /\.census-area-hint \{ display: none; \}/);
assert.match(regionCss, /#data-pill #census-toggle \{ min-height: 44px;/);
assert.match(flat, /#counts li\.count-possible \{ align-items: center; min-height: 44px; \}/);
assert.match(fs.readFileSync(path.join(__dirname, "..", "..", "shared", "datamaps-switcher.js"), "utf8"), /a\.dm-item \.dm-meta \{ font-size: 13px;/);
assert.match(shell, /#report-banner \{ top: auto; bottom: calc\(var\(--bar-clear, 80px\) \+ 10px\); \}/);
assert.match(shell, /\.shell-sheet > \.sheet-head, \.pin-pair > \.sheet-head, \.census-compare > \.sheet-head \{\n    position: sticky;/);
checks += 6;

// the resume offer with a pair kept: short names, one row
assert.match(source, /\$\{pairWords \? "Resume view" : "Resume where you were"\}/);
assert.match(source, /class="resume-pair" aria-label="\$\{escText\(pairWords\)\}" title="\$\{escText\(pairWords\)\}">Reopen the pair</);
// the correct-or-add panel's head stays at its top on an opaque band
assert.match(shell, /#contribute-panel > \.panel-head \{\n  position: sticky;[^}]*background: var\(--surface\);/);
// at 400 per cent the summary shows two rows on opening
assert.match(flat, /@media \(pointer: fine\) and \(max-height: 340px\) \{\n  #counts \.count-row \{ min-height: 32px; \}/);
assert.match(flat, /body\.summary-open #counts #countsShare \{ display: none; \}/);
checks += 5;
console.log(`explore-edges: ${checks} checks passed`);
