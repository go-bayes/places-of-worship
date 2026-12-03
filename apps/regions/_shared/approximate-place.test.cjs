// a place shown at an approximate location is published as an area: no link
// on its card carries the point or the source record, nothing shares it, the
// address bar does not name it, and the correction route carries only the
// published area (a rounded centre and the radius)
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
const names = ["escText", "osmObjectUrl", "osmEditUrl", "osmEditLinkHtml", "directionsUrl", "directionsOrigin", "haversineMetres", "streetViewPageUrl", "osmLinkHref",
  "placeShareButtonHtml", "publishedArea", "portalAreaReviseHref", "portalReviseHref", "reviseLinkHtml", "placeActionsHtml", "notePlaceInAddress"];
function load(extra = {}) {
  const written = [];
  const sandbox = {
    URL, URLSearchParams,
    normaliseLng: (lng) => ((((lng + 180) % 360) + 360) % 360) - 180,
    TOUCH_ONLY: false,
    pinLocation: null, userLocation: null, sessionFixes: [],
    userLocation: null,
    UNNAMED_PLACE: "Unnamed place",
    LINK_TO_GOOGLE: "",
    LINK_OUT: "",
    PORTAL_BASE: "https://example.org/portal/",
    CONTRIBUTE_ROUTES: { portal: null },
    countryForPlace: () => ({ code: "NZ", name: "New Zealand" }),
    writeHashParam: (key, value) => written.push([key, value]),
    addressPlaceKey: null,
    written,
    ...extra
  };
  vm.createContext(sandbox);
  vm.runInContext(names.map(lift).join("\n") + "\nthis.api = {" + names.join(",") + "};", sandbox);
  return sandbox;
}
let checks = 0;
const record = { name: "Old Mission", osm_type: "node", osm_id: 123456789, source: "reviewed_occupancy", radius_m: 2000 };
const coords = [174.776236, -41.286460];
const ctx = load();
const html = ctx.api.placeActionsHtml(record, coords, { approximate: true, radius: 2000, revise: true, name: "Old Mission" });
const hrefs = [...html.matchAll(/href="([^"]*)"/g)].map((m) => m[1].replace(/&amp;/g, "&"));

// the correction route and its guidance only: the portal to ask to join and
// the guide's examples of evidence
assert.equal(hrefs.length, 3, "the correction route, Ask to join and the guide");
assert.match(html, />Correct this record</);
assert.equal(hrefs[1], "https://example.org/portal/verification.html?country=nz", "Ask to join opens the portal without the record");
assert.equal(hrefs[2], "../guides/ra.html#evidence-examples");
checks += 4;
// every link: no point, no source identity
for (const href of hrefs) {
  assert.doesNotMatch(href, /174\.776|41\.286/, "no point to three or more decimals");
  assert.doesNotMatch(href, /123456789|osm_id|osm_type/, "no source identity");
  assert.doesNotMatch(href, /[?&](lat|lng|mlat|mlon)=/, "no point parameter");
  checks += 3;
}
// the published area: centre to 0.01 degree for a 2 km radius, and the radius
const url = new URL(hrefs[0]);
assert.equal(url.searchParams.get("area"), "-41.29,174.78,2000");
assert.equal(url.searchParams.get("revise"), "1");
assert.equal(url.searchParams.get("name"), "Old Mission");
assert.equal(url.searchParams.get("country"), "nz");
checks += 4;
// nothing shares it, copies it, opens it on openstreetmap or gives directions
for (const word of ["Share", "data-share-place", "data-copy", "Directions", "Street View", "OpenStreetMap", "Edit in OSM", "google.com"]) {
  assert.ok(!html.includes(word), `no ${word}`);
  checks += 1;
}
// a coarser area rounds further; a finer one less
assert.deepEqual(JSON.parse(JSON.stringify(ctx.api.publishedArea(coords, 25000))), { lat: -41.3, lng: 174.8, radius: 25000, decimals: 1 });
assert.deepEqual(JSON.parse(JSON.stringify(ctx.api.publishedArea(coords, 300))), { lat: -41.286, lng: 174.776, radius: 300, decimals: 3 });
assert.equal(ctx.api.publishedArea([534.7762, -41.28646], 2000).lng, 174.78, "an unwrapped longitude is wrapped first");
checks += 3;
// a page's own portal is used, with the same area-only parameters
{
  const own = load({ CONTRIBUTE_ROUTES: { portal: { href: "../nz/verification.html?batch=nz" } } });
  const link = own.api.portalAreaReviseHref("Old Mission", coords, 2000, record);
  assert.equal(link, "../nz/verification.html?batch=nz&revise=1&name=Old+Mission&area=-41.29%2C174.78%2C2000");
  checks += 1;
}
// at sea, no country: no route at all, so no link
{
  const sea = load({ countryForPlace: () => ({ code: "zz" }) });
  assert.equal(sea.api.placeActionsHtml(record, coords, { approximate: true, radius: 2000, revise: true, name: "x" }), "");
  checks += 1;
}
// the address bar never names an approximate place; a pinpoint one it does
{
  const popup = { on: () => {} };
  ctx.api.notePlaceInAddress(popup, record, coords, true);
  assert.deepEqual(JSON.parse(JSON.stringify(ctx.written.pop())), ["place", null]);
  ctx.api.notePlaceInAddress(popup, record, coords, false);
  assert.deepEqual(JSON.parse(JSON.stringify(ctx.written.pop())), ["place", "node/123456789"]);
  checks += 2;
}
// the dated card hands the radius to the actions and marks the address bar
assert.match(source, /placeActionsHtml\(pr, \[lng, lat\], \{ approximate, radius: pr\.radius_m,/);
assert.match(source, /notePlaceInAddress\(popup, pr, coords, isApproximatePlace\(pr\)\);/);
checks += 2;
// a pinpoint place keeps its links
{
  const pin = ctx.api.placeActionsHtml(record, coords, { revise: true, name: "Old Mission" });
  assert.ok(pin.includes("Directions") && pin.includes("Open in OpenStreetMap") && pin.includes("data-share-place"));
  checks += 1;
}
console.log(`approximate-place.test.cjs ok (${checks} checks)`);
