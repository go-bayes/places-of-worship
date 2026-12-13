// map text is data: OSM names and tags from the tiles, fetched census and
// dated-place json, and contributor records all reach popup html. this test
// lifts the shared runtime's html builders from the source and feeds them a
// markup payload and a quote-breaking OSM type, then checks that no raw tag
// or unescaped quote reaches the string and that a non-http link is dropped
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const runtime = fs.readFileSync(path.join(__dirname, "region-map.js"), "utf8");
function lift(startMarker) {
  const start = runtime.indexOf(startMarker);
  assert.ok(start > 0, `${startMarker} exists`);
  return runtime.slice(start, runtime.indexOf("\n}\n", start) + 2);
}
function load(names, extra = {}) {
  const sandbox = { URL, ...extra };
  const context = vm.createContext(sandbox);
  const body = names.map((name) => lift(`function ${name}(`)).join("\n");
  vm.runInContext(`${body}\n${names.map((name) => `this.${name} = ${name};`).join("")}`, context);
  return context;
}
// the card builders share the place record block and the tradition palette
const recordBlock = runtime.slice(runtime.indexOf("// @place-record-begin"), runtime.indexOf("// @place-record-end"));
const paletteStart = runtime.indexOf("const countLabels = [");
const paletteBlock = runtime.slice(paletteStart, runtime.indexOf("];\n", paletteStart) + 3) +
  'const KNOWN_RELIGIONS = countLabels.filter((c) => c.key !== "unknown").map((c) => c.key);\nconst UNNAMED_PLACE = "Unnamed place";\n';
function loadCard(names, extra = {}) {
  // the correction route has its own tests (pin-nomination); here it is a stub
  const sandbox = { URL, CONFIG: { tiles: { places: "https://tiles.placemap.org/places-v2-20260901-grid/{z}/{x}/{y}" } }, pinLocation: null, userLocation: null, sessionFixes: [], reviseLinkHtml: () => '<a class="popup-revise">Correct this record</a>', portalAreaReviseHref: () => "https://example.org/portal/verification.html?revise=1", ...extra };
  const context = vm.createContext(sandbox);
  const body = names.map((name) => lift(`function ${name}(`)).join("\n");
  vm.runInContext(`${body}\n${paletteBlock}\n${recordBlock}\n${names.map((name) => `this.${name} = ${name};`).join("")}`, context);
  return context;
}
const DATED_CARD = ["isApproximatePlace", "areaRadiusWords", "escText", "osmObjectUrl", "osmEditUrl", "osmEditLinkHtml", "directionsUrl", "directionsOrigin", "haversineMetres", "datedPlacePopupHtml", "datedRowsHtml"];

const XSS = "<img src=x onerror=alert(1)>";
const QUOTE = 'node" onmouseover="alert(1)';
const noRawMarkup = (html, message) => {
  assert.ok(!/<img/i.test(html), `${message}: no raw <img`);
  assert.ok(!/onerror=alert\(1\)>/.test(html), `${message}: payload not left whole`);
  assert.ok(html.includes("&lt;img"), `${message}: payload appears escaped`);
};

// the escaper covers all five characters
{
  const { escText } = load(["escText"]);
  assert.equal(escText(`&<>"'`), "&amp;&lt;&gt;&quot;&#39;");
  assert.equal(escText(null), "null");
}

// link checks
{
  const { safeHttpUrl, osmObjectUrl } = load(["safeHttpUrl", "osmObjectUrl"]);
  assert.equal(safeHttpUrl("https://example.org/a?b=1"), "https://example.org/a?b=1");
  assert.equal(safeHttpUrl("http://example.org/"), "http://example.org/");
  for (const bad of ["javascript:alert(1)", "JaVaScRiPt:alert(1)", " javascript:alert(1)", "data:text/html,x", "vbscript:x", "/relative", "", null, undefined, 5]) {
    assert.equal(safeHttpUrl(bad), "", `refused: ${String(bad)}`);
  }
  assert.equal(osmObjectUrl("node", 123), "https://www.openstreetmap.org/node/123");
  assert.equal(osmObjectUrl("way", "45"), "https://www.openstreetmap.org/way/45");
  assert.equal(osmObjectUrl("relation", "6"), "https://www.openstreetmap.org/relation/6");
  assert.equal(osmObjectUrl(QUOTE, "1"), "");
  assert.equal(osmObjectUrl("node", '1"><script>'), "");
  assert.equal(osmObjectUrl("node", "12a"), "");
  assert.equal(osmObjectUrl("", "1"), "");
  assert.equal(osmObjectUrl("node", undefined), "");
  // the editor link passes the same check and names the object to select
  const { osmEditUrl } = load(["osmEditUrl"]);
  assert.equal(osmEditUrl("node", 123), "https://www.openstreetmap.org/edit?editor=id&node=123");
  assert.equal(osmEditUrl("Way", "45"), "https://www.openstreetmap.org/edit?editor=id&way=45");
  assert.equal(osmEditUrl("relation", "6"), "https://www.openstreetmap.org/edit?editor=id&relation=6");
  assert.equal(osmEditUrl(QUOTE, "1"), "");
  assert.equal(osmEditUrl("node", '1"><script>'), "");
  assert.equal(osmEditUrl("node", "1&way=2"), "");
  assert.equal(osmEditUrl("area", "1"), "");
  assert.equal(osmEditUrl("node", undefined), "");
  // the link builder itself: present on desktop, absent on a phone and without an object
  const { osmEditLinkHtml } = load(["escText", "osmEditUrl", "osmEditLinkHtml"]);
  assert.match(osmEditLinkHtml({ osm_type: "way", osm_id: 9 }, false), /href="https:\/\/www\.openstreetmap\.org\/edit\?editor=id&amp;way=9"[^>]*>Edit in OSM</);
  assert.equal(osmEditLinkHtml({ osm_type: "way", osm_id: 9 }, true), "");
  assert.equal(osmEditLinkHtml({}, false), "");
  assert.equal(osmEditLinkHtml(null, false), "");
}

// hover and pinned label, and the census area builders
{
  const ctx = load(["escText", "placeLabelHtml", "censusAreaHeaderHtml", "censusHoverHtml"]);
  noRawMarkup(ctx.placeLabelHtml(XSS), "place label");
  assert.equal(ctx.placeLabelHtml("St Mary's"), `<div style="font-weight:600;color:inherit;">St Mary&#39;s</div>`);
  noRawMarkup(ctx.censusAreaHeaderHtml(XSS), "census popup header");
  const hover = ctx.censusHoverHtml(XSS, "No religion", 2023, "12.0%");
  noRawMarkup(hover, "census hover");
  assert.ok(hover.includes("No religion (2023): 12.0%"), "the metric line is kept");
  // a byte artefact in a name displays literally
  assert.ok(ctx.censusAreaHeaderHtml("Témiscamingue").includes("Témiscamingue"));
}

// the dated-place popup
{
  const ctx = loadCard(DATED_CARD, { censusState: { enabled: true, year: 1900 }, IS_MOBILE: false });
  const hostile = {
    name: XSS, religion: XSS, denomination: XSS, end_reason: XSS,
    source: "reviewed_occupancy", start_year: 1850, end_year: XSS, still_active_asof: XSS,
    osm_type: QUOTE, osm_id: "1"
  };
  const html = ctx.datedPlacePopupHtml(hostile, [174.7, -36.8]);
  noRawMarkup(html, "dated popup");
  assert.ok(!html.includes("Open in OpenStreetMap"), "a quote-breaking osm_type yields no OSM link");
  assert.ok(!html.includes("Edit in OSM"), "nor an editor link");
  assert.ok(!/onmouseover="alert/.test(html), "no attribute escapes the quote");
  assert.ok(html.includes("Street View"), "the rest of the popup is kept");
  const badId = ctx.datedPlacePopupHtml({ name: "x", osm_type: "node", osm_id: '1"><script>' }, [1, 2]);
  assert.ok(!badId.includes("Open in OpenStreetMap") && !badId.includes("Edit in OSM") && !/<script/.test(badId), "a non-digit id yields no link");
  const good = ctx.datedPlacePopupHtml({ name: "Chapel", osm_type: "way", osm_id: 77, religion: "christian" }, [1, 2]);
  assert.ok(good.includes('href="https://www.openstreetmap.org/way/77"'), "a valid object links");
  assert.ok(!good.includes("Edit in OSM") && !good.includes("openstreetmap.org/edit"), "and no card offers the openstreetmap editor");
  const phone = loadCard(DATED_CARD, { censusState: { enabled: true, year: 1900 }, IS_MOBILE: true });
  const onPhone = phone.datedPlacePopupHtml({ name: "Chapel", osm_type: "way", osm_id: 77 }, [1, 2]);
  assert.ok(onPhone.includes("Open in OpenStreetMap") && !onPhone.includes("Edit in OSM"), "a phone keeps the object link and gets no editor link");
  assert.ok(good.includes("Chapel") && good.includes("Christian"), "the tradition reads as a word, not a tag");
  // a reviewed place shown as an area gets no pinpoint links
  const area = ctx.datedPlacePopupHtml({ name: "Mission", source: "reviewed_occupancy", radius_m: 2000, start_year: 1850, end_year: 1900 }, [1, 2]);
  assert.ok(area.includes("approximate, within 2 km"), "the radius row stays");
  assert.ok(!area.includes("Street View") && !area.includes("Directions"), "no street view or directions for an approximate place");
  assert.ok(!area.includes("OpenStreetMap") && !area.includes("data-share-place") && area.includes("Correct this record"), "nor a source link or share; the correction route stays");
  for (const renderer of [ctx, phone]) {
    const uncertain = renderer.datedPlacePopupHtml({ name: "Chapel", osm_type: "way", osm_id: 77, radius_m: 500 }, [174.781234, -41.311987]);
    assert.match(uncertain, /approximate, within 500 m/);
    assert.doesNotMatch(uncertain, /google\.com|openstreetmap\.org|data-share-place|174\.781234|41\.311987|Street View|Directions/);
  }
  const tagged = ctx.datedPlacePopupHtml({ name: "Chapel", start_year: 1850, end_year: 1900 }, [1, 2]);
  assert.ok(tagged.includes("Directions") && tagged.includes("Street View"), "a pinpoint place keeps both");
  assert.ok(tagged.includes("Not recorded"), "an unrecorded tradition says so in words");
  // the dated card matches the snapshot card: a heading, a description list,
  // the same status line and the correction route
  assert.match(tagged, /<h2 class="popup-title" dir="auto">Chapel<\/h2>/);
  assert.match(tagged, /<dl class="place-attrs place-facts">[^]*<dt class="place-attr-key">Recorded start<\/dt><dd class="place-attr-val">1850 <span class="fact-source">OpenStreetMap tag<\/span>/, "the snapshot card's start wording");
  assert.match(tagged, /<dt class="place-attr-key">Recorded end<\/dt><dd class="place-attr-val">1900 <span class="fact-source">OpenStreetMap tag<\/span>/, "an end the record has");
  assert.ok(!tagged.includes(">Dated<"), "no Dated row");
  const open = ctx.datedPlacePopupHtml({ name: "Chapel", start_year: 2010 }, [1, 2]);
  assert.ok(open.includes("Recorded start") && !open.includes("Recorded end") && !open.includes("present"), "no end row without an end");
  assert.ok(tagged.includes("From OpenStreetMap, snapshot 1 September 2026. Not reviewed by the project."), "the snapshot card's status wording, with the date");
  const onward = ctx.datedPlacePopupHtml({ name: "Chapel", start_year: 2010 }, [1, 2], { onwardHtml: '<nav class="card-onward"></nav>', fromList: true });
  assert.ok(onward.includes('class="card-onward"') && onward.includes("Back to the list"), "the onward links and the way back");
  assert.ok(tagged.includes("Correct this record"), "the correction route");
}

// a v2 annual record: the popup dates the cited period and names the counted
// year, and its founding, not its counted year, decides "founded after"
{
  const ctx = loadCard(DATED_CARD, { censusState: { enabled: true, year: 1980 }, IS_MOBILE: false });
  const record = { name: "Chapel", source: "reviewed_occupancy", target_year: 1999, start_year: 1999, end_year: 1999, period_start_year: 1985, period_end_year: 2020, founding_year: 1985 };
  const html = ctx.datedPlacePopupHtml(record, [1, 2]);
  assert.ok(/Recorded start<\/dt><dd class="place-attr-val">1985</.test(html) && /Recorded end<\/dt><dd class="place-attr-val">2020</.test(html), "the dated span is the period's");
  assert.ok(html.includes("in use in 1999"), "the counted year is named");
  assert.ok(html.includes("Founded after 1980"), "the founding year decides the later-foundations note");
  const later = loadCard(DATED_CARD, { censusState: { enabled: true, year: 1990 }, IS_MOBILE: false });
  assert.ok(!later.datedPlacePopupHtml(record, [1, 2]).includes("Founded after"), "a counted year after the selected one is not a founding");
  noRawMarkup(ctx.datedPlacePopupHtml({ ...record, target_year: 1999, name: XSS }, [1, 2]), "annual record popup");
}

// the revise link keeps its href inside the attribute
{
  const ctx = load(["escText", "reviseLinkHtml"], { portalReviseHref: () => 'x" onmouseover="alert(1)' });
  const html = ctx.reviseLinkHtml("n", "1", "2", null);
  assert.ok(!/" onmouseover="/.test(html), "href cannot leave its attribute");
}

// the evidence drawer renders a link only for http and https
{
  const body = { innerHTML: "" };
  const evidence = { hidden: true };
  const ctx = load(["escText", "safeHttpUrl", "renderEvidenceDrawer"], {
    censusConfig: {},
    document: { getElementById: (id) => (id === "census-evidence" ? evidence : id === "census-evidence-body" ? body : null) }
  });
  ctx.renderEvidenceDrawer({
    sourceDatasets: [
      { name: XSS, url: "javascript:alert(1)", licence: { name: "CC BY", url: "javascript:alert(2)" } },
      { name: "Good", url: "https://example.org/data", licence: { name: "CC0", url: "https://example.org/licence" } }
    ]
  });
  assert.ok(!/javascript:/i.test(body.innerHTML), "no javascript: href in the drawer");
  noRawMarkup(body.innerHTML, "evidence drawer");
  assert.ok(body.innerHTML.includes('href="https://example.org/data"') && body.innerHTML.includes('href="https://example.org/licence"'));
}

// the sinks use the builders
assert.ok(!/pulotuEscape/.test(runtime), "one escaper in the module");
assert.ok(!/\.setHTML\(`<div style="font-weight:600;color:inherit;">\$\{/.test(runtime), "hover and pinned labels use placeLabelHtml");
assert.equal((runtime.match(/function escText\(/g) || []).length, 1, "escText is defined once");
assert.ok(/safeHttpUrl\(pr\.record_url\)/.test(runtime), "the Pulotu record link is scheme-checked");
assert.ok(!/popup-title">\$\{(name|betterName)(\s*\|\|[^}]*)?\}</.test(runtime), "no popup title takes a raw name");

console.log("escape-map-text.test.cjs: ok");
