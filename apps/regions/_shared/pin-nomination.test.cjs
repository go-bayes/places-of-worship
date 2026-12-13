// the shared portal link builder and the wrapped pin longitude (pin
// nomination brief 2026-10-15, section 3.1 changes 4 to 6). the public map
// script throws without window.REGION_CONFIG, so the functions are lifted
// from the source into a vm context with stubs, as counts-label.test.cjs does.
// 1. the nominate link carries only nominate, lat and lng after the portal
// base, and names the country as the revise link does. 2. a longitude that
// maplibre reports unwrapped is wrapped into -180 to 180 before the card or
// the link uses it. 3. the revise link is byte-identical to its output before
// the builder was shared.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const runtime = fs.readFileSync(path.join(__dirname, "region-map.js"), "utf8");
function liftConst(name) {
  const start = runtime.indexOf(`const ${name} = {`);
  assert.ok(start > 0, `${name} exists`);
  return runtime.slice(start, runtime.indexOf("\n};\n", start) + 4);
}
function lift(startMarker) {
  const start = runtime.indexOf(startMarker);
  assert.ok(start > 0, `${startMarker} exists`);
  return runtime.slice(start, runtime.indexOf("\n}\n", start) + 2);
}

// the one longitude wrapper, from the shared resolver
const resolverWindow = {};
vm.runInContext(
  fs.readFileSync(path.join(__dirname, "..", "..", "shared", "region-resolve.js"), "utf8"),
  vm.createContext({ window: resolverWindow })
);
const { normaliseLng } = resolverWindow.RegionResolve;
assert.equal(typeof normaliseLng, "function", "the resolver exports normaliseLng");

function load({ portal = null, rc = {}, region = null } = {}) {
  const sandbox = {
    URLSearchParams,
    RC: rc, censusConfig: rc,
    CONTRIBUTE_ROUTES: { portal },
    PORTAL_BASE: "../nz/",
    projectCountryCode: (code) => (code === "gb" ? "uk" : code),
    countryUnderPoint: () => region, registryCountries: () => [],
    UNNAMED_PLACE: "Unnamed place",
    placeCountryOverrides: new Map(),
    loadExactRegions: async () => null,
    window: { POW_COUNTRY_REGISTRY: { countries: [{ code: "nz" }, { code: "uk" }, { code: "fj" }] } },
    normaliseLng,
    // no location fix and no place card: the pin's card offers no directions
    sessionFixes: [], userLocation: null, lastCardPlace: null, loadedPlaceItems: () => [],
    allSessionFixes: () => [...sandbox.sessionFixes, ...(sandbox.userLocation ? [sandbox.userLocation] : [])],
    directionsOrigin: () => "", pinDirectionsTarget: () => null,
    escText: (value) => String(value).replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;")
  };
  const context = vm.createContext(sandbox);
  const names = ["countryForPlace", "portalReviseHref", "pinLinkCoords", "reviseLinkHtml"];
  const body = names.map((name) => lift(`function ${name}(`)).join("\n");
  vm.runInContext(`${body}\n${names.map((name) => `this.${name} = ${name};`).join("")}`, context);
  return context;
}
const nominate = (ctx, latFixed = "-41.286500", lngFixed = "174.776200") =>
  ctx.portalReviseHref("", latFixed, lngFixed, null, "nominate");

// nominate link: a configured portal
{
  const ctx = load({ portal: { href: "../nz/verification.html" } });
  assert.equal(nominate(ctx), "../nz/verification.html?nominate=1&lat=-41.286500&lng=174.776200", "no country parameter");
  const withQuery = load({ portal: { href: "../nz/verification.html?country=nz" }, rc: { countryCode: "au" } });
  assert.equal(
    nominate(withQuery),
    "../nz/verification.html?country=nz&nominate=1&lat=-41.286500&lng=174.776200",
    "a query already on the portal href is kept and extended with &"
  );
}

// After a switch, a pinned census cannot redirect a new nomination.
for (const code of ["au", "vu"]) {
  const ctx = load({ rc: { countryCode: "au" }, region: { code } });
  ctx.censusConfig = { countryCode: "VU" };
  const link = code === "au" ? nominate(ctx, "-33.86", "151.20") : nominate(ctx, "-17.74", "168.32");
  assert.ok(link.includes("country=" + code + "&nominate=1"));
}

// A switched page has no inline registry. The coarser outline misses
// this spot on the coast but the Australian area boundaries include it.
{
  const ctx = load({ rc: { countryCode: "VU" } });
  ctx.censusConfig = { countryCode: "AU" };
  ctx.handoffRegions = JSON.parse(fs.readFileSync(path.join(__dirname, "data/region-bboxes.json"))).regions;
  ctx.worldRegions = null;
  ctx.window.RegionResolve = resolverWindow.RegionResolve;
  ctx.censusCountry = () => "au";
  const { au } = JSON.parse(fs.readFileSync(path.join(__dirname, "../../shared/data/census-maps.json")));
  const geojson = JSON.parse(fs.readFileSync(path.join(__dirname, au.censusLevels[au.defaultLevel].boundaries)));
  ctx.censusActive = () => ({ geojson });
  for (const name of ["pointInGeometry", "censusAreaAtPoint", "countryUnderPoint"]) {
    vm.runInContext(lift("function " + name + "("), ctx);
  }
  assert.match(nominate(ctx, "-33.63609", "151.32712"), /country=au&nominate=1/);
  assert.equal(ctx.countryForPlace({ country_code: "au" }, NaN, NaN).code, "au");
  ctx.placeCountryOverrides.set("n1", { tileCountry: "IL", portalCountry: "ps" });
  assert.equal(ctx.countryForPlace({ id: "n1", country_code: "IL" }, NaN, NaN).code, "ps");
  assert.equal(nominate(ctx, "0", "0"), "");
}

// nominate link: a country page
{
  const ctx = load({ rc: { countryCode: "nz" } });
  assert.equal(nominate(ctx), "../nz/verification.html?country=nz&nominate=1&lat=-41.286500&lng=174.776200");
}

// nominate link: the global map names the country under the point
{
  const ctx = load({ region: { code: "fj", name: "Fiji" } });
  assert.equal(nominate(ctx, "-17.713400", "178.065000"), "../nz/verification.html?country=fj&nominate=1&lat=-17.713400&lng=178.065000");
  const tile = load({ region: null });
  assert.equal(
    tile.portalReviseHref("", "51.5", "-0.1", { country_code: "gb" }, "nominate"),
    "../nz/verification.html?country=uk&nominate=1&lat=51.5&lng=-0.1",
    "a tile country code is projected as in the revise link"
  );
}

// nominate link: at sea nothing names a country, so the zz fallback the
// revise link uses gives no nominate link
{
  const ctx = load({ region: null });
  assert.equal(nominate(ctx, "-30.000000", "-150.000000"), "");
}

// the nominate mode carries no place identity
{
  const ctx = load({ rc: { countryCode: "nz" } });
  const href = ctx.portalReviseHref("St Paul's", "1.000000", "2.000000", { osm_type: "way", osm_id: 9 }, "nominate");
  assert.equal(href, "../nz/verification.html?country=nz&nominate=1&lat=1.000000&lng=2.000000", "no name, osm_type or osm_id, and no revise flag");
}

// the pin's longitude is wrapped before the card or the link uses it
{
  const { pinLinkCoords } = load();
  const wellington = pinLinkCoords({ lng: 534.7762, lat: -41.2865 });
  assert.equal(wellington.lngFixed, "174.776200");
  assert.equal(wellington.latFixed, "-41.286500");
  assert.equal(wellington.lngLabel, "174.77620");
  assert.equal(wellington.latLabel, "-41.28650");
  assert.equal(pinLinkCoords({ lng: -185.5, lat: 10 }).lngFixed, "174.500000");
  assert.equal(pinLinkCoords({ lng: 174.7762, lat: -41.2865 }).lngFixed, "174.776200", "an in-range longitude is unchanged");
  for (const lng of [180, -180, 540, -540, 179.9999995]) {
    const fixed = Number(pinLinkCoords({ lng, lat: 0 }).lngFixed);
    assert.ok(Math.abs(fixed) <= 180, `${lng} wraps within the parser's range (got ${fixed})`);
  }
  // the card label and the link agree on the same wrapped point
  const label = pinLinkCoords({ lng: 534.7762, lat: -41.2865 });
  assert.equal(Number(label.lngLabel), Number(Number(label.lngFixed).toFixed(5)));
}

// the revise link: the route, then who it is for, "Ask to join" (the portal
// without the record) and the guide's examples of evidence
{
  const place = { osm_type: "way", osm_id: 12345 };
  const run = (opts) => load(opts).reviseLinkHtml("St Paul's & Co", "-41.286500", "174.776200", place);
  const rest = (join) => "&amp;lat=-41.286500&amp;lng=174.776200&amp;name=St+Paul%27s+%26+Co&amp;osm_type=way&amp;osm_id=12345\">Correct this record</a>" +
    `<span class="invited-tag">For invited contributors</span><span class="invited-tag revise-links"><a class="revise-join" href="${join}">Ask to join</a><a class="revise-guide" href="../guides/ra.html#evidence-examples">What evidence looks like</a></span></span>`;
  const head = (base) => `<span class="revise-group"><a class="popup-revise" href="${base}`;
  const tail = (join) => `&amp;revise=1${rest(join)}`;
  assert.equal(
    run({ portal: { href: "../nz/verification.html" } }),
    `${head("../nz/verification.html?revise=1")}${rest("../nz/verification.html")}`,
    "configured portal without a query"
  );
  assert.equal(
    run({ portal: { href: "../nz/verification.html?country=nz" } }),
    `${head("../nz/verification.html?country=nz")}${tail("../nz/verification.html?country=nz")}`,
    "configured portal with a query"
  );
  assert.equal(run({ rc: { countryCode: "nz" } }), `${head("../nz/verification.html?country=nz")}${tail("../nz/verification.html?country=nz")}`, "country page");
  assert.equal(run({ region: { code: "FJ", name: "Fiji" } }), `${head("../nz/verification.html?country=fj")}${tail("../nz/verification.html?country=fj")}`, "global map");
  assert.equal(run({}), `${head("../nz/verification.html?country=zz")}${tail("../nz/verification.html?country=zz")}`, "with no country and no portal the revise link keeps the zz fallback");
}

// the pin card (brief section 3.1 changes 2 to 5). a minimal document stub
// records what the card builds: elements, their text, attributes and handlers.
function stubDocument() {
  const make = (tag) => ({
    tag,
    children: [],
    attributes: {},
    handlers: {},
    className: "",
    textContent: "",
    append(...nodes) { this.children.push(...nodes); },
    get childNodes() { return this.children; },
    replaceChildren(...nodes) { this.children = nodes; },
    contains() { return false; },
    setAttribute(name, value) { this.attributes[name] = String(value); },
    addEventListener(type, fn) { this.handlers[type] = fn; }
  });
  return { createElement: make };
}
function descendants(node) {
  return node.children.flatMap((child) => [child, ...descendants(child)]);
}
function loadCard(opts, cleared) {
  const ctx = load(opts);
  const body = lift("function pinCardElement(");
  // no fix this session and no place card opened: the card offers no directions
  Object.assign(ctx, { sessionFixes: [], userLocation: null, lastCardPlace: null, loadedPlaceItems: () => [] });
  ctx.clearPin = () => { cleared.count += 1; };
  ctx.loadExactRegions = async () => null;
  vm.runInContext(`${body}\n${lift("function pinHeadingWords(")}\n${lift("function haversineMetres(")}\n${lift("function directionsOrigin(")}\n${lift("function directionsUrl(")}\n${lift("function pinDirectionsTarget(")}\nthis.pinCardElement = pinCardElement; this.pinDirectionsTarget = pinDirectionsTarget; this.pinHeadingWords = pinHeadingWords;`, ctx);
  return ctx;
}

// the card on a country page: coordinates, the nominate link, the remove button
{
  const cleared = { count: 0 };
  const ctx = loadCard({ rc: { countryCode: "nz" } }, cleared);
  const card = ctx.pinCardElement({ lng: 174.7762, lat: -41.2865 }, stubDocument());
  const nodes = descendants(card);
  assert.ok(nodes.some((n) => n.textContent === "-41.28650, 174.77620"), "the card shows the pin to five decimals");
  // a heading first, the coordinates on the line under it
  assert.equal(card.children[0].tag, "h3");
  assert.equal(card.children[0].textContent, "Dropped pin", "no map names here");
  assert.equal(card.children[1].className, "pin-card-coords");
  assert.equal(ctx.pinHeadingWords("Cuba Street", "Te Aro"), "Pin on Cuba Street, Te Aro");
  assert.equal(ctx.pinHeadingWords("", "Te Aro"), "Pin in Te Aro");
  assert.equal(ctx.pinHeadingWords("Cuba Street", ""), "Pin on Cuba Street");
  const links = nodes.filter((n) => n.tag === "a");
  assert.equal(links.length, 1, "one link");
  assert.equal(links[0].textContent, "Sign in to report a place here", "the action says that the next step is to sign in");
  assert.ok(nodes.some((n) => n.className === "pin-card-note" && /^For invited contributors/.test(n.textContent)), "the card says who reporting is for before the hand-off");
  assert.equal(
    links[0].attributes.href,
    ctx.portalReviseHref("", "-41.286500", "174.776200", null, "nominate")
  );
  assert.equal(links[0].attributes.href, "../nz/verification.html?country=nz&nominate=1&lat=-41.286500&lng=174.776200");
  assert.equal(links[0].attributes.target, undefined, "the link opens in the same tab");
  const buttons = nodes.filter((n) => n.tag === "button");
  assert.equal(buttons.length, 1, "one button");
  assert.equal(buttons[0].textContent, "Remove pin");
  assert.equal(buttons[0].attributes.type, "button");
  assert.equal(cleared.count, 0, "building the card clears nothing");
  buttons[0].handlers.click({ stopPropagation() {} });
  assert.equal(cleared.count, 1, "Remove pin clears the pin");
}

// with a place card opened and the pin 2 km or more from every fix, the card
// offers directions from the pin and says what goes to google; beside a fix
// it offers none
{
  const ctx = loadCard({ rc: { countryCode: "nz" } }, { count: 0 });
  Object.assign(ctx, { map: { getSource() {} }, lastCardPlace: { name: "St Paul's", coords: [174.78, -41.28] } });
  const nodes = descendants(ctx.pinCardElement({ lng: 174.7, lat: -41.3 }, stubDocument()));
  const go = nodes.find((n) => n.className === "pin-card-directions");
  assert.equal(go.textContent, "Directions from this pin to St Paul's");
  assert.match(go.attributes.href, /destination=-41\.280000,174\.780000.*&origin=-41\.300000,174\.700000$/);
  assert.ok(nodes.some((n) => n.className === "pin-card-note pin-card-sends" && n.textContent === "Choosing Directions sends this pin's position (-41.30000, 174.70000) and St Paul's to Google Maps."));
  // the note sits directly under the link it describes, in one group
  const group = descendants(ctx.pinCardElement({ lng: 174.7, lat: -41.3 }, stubDocument())).find((n) => n.className === "popup-actions pin-card-go");
  assert.deepEqual(group.children.map((n) => n.className), ["pin-card-directions", "pin-card-note pin-card-sends"]);
  ctx.sessionFixes = [[174.701, -41.301]];
  const near = descendants(ctx.pinCardElement({ lng: 174.7, lat: -41.3 }, stubDocument()));
  assert.equal(near.filter((n) => n.className === "pin-card-directions").length, 0, "no directions from a pin beside a fix");
  // without a place card: the nearest named place within 20 km, never an
  // approximate one
  Object.assign(ctx, { placeDisplayName: (p) => p.name || "", isApproximatePlace: (p) => Boolean(p.approx) });
  const items = [{ coords: [174.71, -41.3], props: { name: "Near", approx: true } }, { coords: [174.72, -41.3], props: { name: "Chapel" } }, { coords: [175.5, -41.3], props: { name: "Far" } }];
  assert.equal(JSON.parse(JSON.stringify(ctx.pinDirectionsTarget([174.7, -41.3], null, items))).name, "Chapel");
  assert.equal(ctx.pinDirectionsTarget([174.7, -41.3], null, items.slice(2)), null, "nothing named within 20 km");
}

// an unwrapped longitude shows and links wrapped
{
  const ctx = loadCard({ rc: { countryCode: "nz" } }, { count: 0 });
  const nodes = descendants(ctx.pinCardElement({ lng: 534.7762, lat: -41.2865 }, stubDocument()));
  assert.ok(nodes.some((n) => n.textContent === "-41.28650, 174.77620"));
  assert.ok(nodes.find((n) => n.tag === "a").attributes.href.endsWith("&lat=-41.286500&lng=174.776200"));
}

// at sea the card holds the coordinates and the button only
{
  const ctx = loadCard({ region: null }, { count: 0 });
  const nodes = descendants(ctx.pinCardElement({ lng: -150, lat: -30 }, stubDocument()));
  assert.equal(nodes.filter((n) => n.tag === "a").length, 0, "no link at sea");
  assert.ok(nodes.some((n) => n.textContent === "-30.00000, -150.00000"));
  assert.equal(nodes.filter((n) => n.tag === "button").length, 1);
}

// lifecycle: moving the pin through setPin closes an open card, and reopening
// carries the new point. the real setPin, openPinCard, closePinCard and
// clearPin run against stub maplibre classes
{
  const popups = [];
  class Popup {
    constructor(options) { this.options = options; this.handlers = {}; this.open = false; popups.push(this); }
    setLngLat(value) { this.lngLat = value; this.placed = (this.placed || 0) + 1; return this; }
    setDOMContent(node) { this.content = node; return this; }
    addTo() { this.open = true; return this; }
    on(type, fn) { this.handlers[type] = fn; return this; }
    remove() {
      if (!this.open) return this;
      this.open = false;
      if (this.handlers.close) this.handlers.close();
      return this;
    }
  }
  const pinElements = [];
  class Marker {
    constructor() {
      const listeners = {};
      const attributes = {};
      this.element = {
        listeners,
        attributes,
        addEventListener(type, fn) { listeners[type] = fn; },
        setAttribute(name, value) { attributes[name] = String(value); }
      };
      pinElements.push(this.element);
    }
    setLngLat(value) { this.lngLat = Array.isArray(value) ? { lng: value[0], lat: value[1] } : { lng: value.lng, lat: value.lat }; return this; }
    getLngLat() { return this.lngLat; }
    addTo() { return this; }
    on() { return this; }
    remove() {}
    getElement() { return this.element; }
  }
  const ctx = load({ rc: { countryCode: "nz" } });
  Object.assign(ctx, {
    maplibregl: { Popup, Marker },
    // one degree is 100 px on this stub map, y growing southward
    map: { project: (ll) => ({ x: ll.lng * 100, y: -ll.lat * 100 }), unproject: ([x, y]) => ({ lng: x / 100, lat: -y / 100 }) },
    document: stubDocument(),
    showClickHint() {},
    hideClickHint() {},
    clampPopupToViewport() {},
    requestAnimationFrame: (fn) => { fn(); return 1; },
    referenceChanged() { ctx.referenceChanges = (ctx.referenceChanges || 0) + 1; },
    announce(words) { ctx.said = words; },
    setTimeout: (fn) => { fn(); return 1; },
    clearTimeout() {},
    loadExactRegions: async () => null
  });
  const names = ["pinCardElement", "pinHeadingWords", "setPin", "openPinCard", "setPinExpanded", "refreshPinCard", "closePinCard", "clearPin", "pinPlaceWords", "movePinByKey", "onPinKeydown",
    "haversineMetres", "compassPoint", "bearingDegrees", "distanceWords", "pinMoveWords"];
  const pinKeyConsts = runtime.slice(runtime.indexOf("const PIN_KEY_STEP_PX"), runtime.indexOf("let pinMoveSayTimer = null;"));
  vm.runInContext(
    `${liftConst("PIN_CARD_OFFSETS")}\n${pinKeyConsts}\nlet pinMarker = null, pinDragging = false, pinCard = null, pinCardContent = null, pinLocation = null, activePlacePopup = null, pinKeyHeld = "", pinMoveSayTimer = null, pinKeyOrigin = null;\n` +
      `const COMPASS_POINTS = ["north", "north-east", "east", "south-east", "south", "south-west", "west", "north-west"];\nfunction basemapNameAt() { return "on Cuba Street"; }\nfunction endReportFollowUp() {}\n` +
      `${names.map((name) => lift(`function ${name}(`)).join("\n")}\n` +
      `${names.map((name) => `this.${name} = ${name};`).join("")}\n` +
      `this.isCardOpen = () => pinCard !== null;`,
    ctx
  );
  const linkOf = (popup) => descendants(popup.content).find((n) => n.tag === "a").attributes.href;

  ctx.setPin({ lng: 174.7762, lat: -41.2865 });
  assert.equal(ctx.isCardOpen(), false, "the card stays closed when the pin drops");
  // the pin is a keyboard button: focusable, named, and Enter or Space toggles
  // the card while other keys do nothing
  const pinEl = pinElements[0];
  assert.equal(pinEl.attributes.tabindex, "0");
  assert.equal(pinEl.attributes.role, "button");
  assert.ok(pinEl.attributes["aria-label"], "the pin has no accessible name");
  const press = (key, repeat = false) => pinEl.listeners.keydown({ key, repeat, preventDefault() {}, stopPropagation() {} });
  press("a");
  assert.equal(ctx.isCardOpen(), false, "another key opened the card");
  assert.equal(pinEl.attributes["aria-expanded"], "false", "the closed pin does not say so");
  press("Enter");
  assert.equal(ctx.isCardOpen(), true, "Enter did not open the card");
  assert.equal(pinEl.attributes["aria-expanded"], "true", "the open pin does not say so");
  // no fixed anchor, so maplibre can turn the card away from a viewport edge
  assert.equal(popups[0].options.anchor, undefined, "the card has a fixed anchor");
  // an arrow key moves the pin a step, closes its card, updates what
  // depends on it and says where it went
  {
    const before = { lng: 174.7762, lat: -41.2865 };
    const changes = ctx.referenceChanges || 0;
    press("ArrowUp");
    assert.equal(ctx.isCardOpen(), false, "moving the pin closes its card");
    assert.equal(ctx.referenceChanges, changes + 1, "moving the pin updates what depends on it");
    // how far and which way from where the pin was set, and the street the
    // background map names there (one degree is 100 px on this stub map)
    assert.equal(ctx.said, "Pin moved 11 km north, on Cuba Street.", "the move is announced as a distance, a direction and a street");
    press("ArrowDown");
    assert.equal(ctx.said, "Pin back where it started, on Cuba Street.", "and back");
    assert.ok(before, "the pin started here");
    // Enter opens the card again, as the checks below expect
    press("Enter");
  }
  assert.deepEqual([...popups[0].options.offset.bottom], [0, -42], "the card above the pin does not clear the marker");
  assert.deepEqual([...popups[0].options.offset.top], [0, 0]);
  press("Enter", true);
  assert.equal(ctx.isCardOpen(), true, "a held Enter closed the card again");
  press(" ");
  assert.equal(ctx.isCardOpen(), false, "Space did not close the card");
  assert.equal(pinEl.attributes["aria-expanded"], "false");
  popups.length = 0;
  ctx.openPinCard();
  assert.equal(ctx.isCardOpen(), true);
  assert.ok(linkOf(popups[0]).endsWith("&lat=-41.286500&lng=174.776200"));

  ctx.setPin({ lng: 170.5, lat: -45.8 });
  assert.equal(ctx.isCardOpen(), false, "relocating the pin closes the card");
  assert.equal(popups[0].open, false, "the stale popup is removed from the map");

  ctx.openPinCard();
  assert.equal(popups.length, 2);
  assert.ok(linkOf(popups[1]).endsWith("&lat=-45.800000&lng=170.500000"), "the reopened card carries the new point");
  assert.deepEqual(popups[1].lngLat, { lng: 170.5, lat: -45.8 }, "and is anchored at the new point");

  // country outlines landing while the card is open rebuild its content in
  // place, at the pin's current point; with no card open nothing is built
  const before = popups[1].content;
  const beforeChildren = before.children;
  assert.equal(popups[1].placed, 1);
  ctx.refreshPinCard();
  assert.equal(popups[1].content, before, "the card was replaced instead of updated in place");
  assert.equal(popups[1].placed, 2, "the refreshed card was not placed again");
  assert.notEqual(popups[1].content.children, beforeChildren, "the open card was not rebuilt");
  assert.ok(linkOf(popups[1]).endsWith("&lat=-45.800000&lng=170.500000"), "the rebuilt card lost the pin's point");
  assert.equal(popups.length, 2, "refreshing opened another card");

  ctx.clearPin();
  assert.equal(ctx.isCardOpen(), false, "clearing the pin closes the card");
  assert.doesNotThrow(() => ctx.refreshPinCard(), "refreshing with no card threw");
  assert.equal(popups.length, 2);
}

// both outline arrivals on the global map refresh an open card
{
  const source = fs.readFileSync(path.join(__dirname, "region-map.js"), "utf8");
  assert.ok(/handoffRegions = doc\.regions;[\s\S]{0,160}refreshPinCard\(\);/.test(source), "the page manifest does not refresh the open card");
  assert.ok(/worldRegions = world\.regions;\s*refreshPinCard\(\);/.test(source), "the world outlines do not refresh the open card");
}

// press-and-hold guard: the release click of a completed long-press is
// ignored however long the finger was held, as is any click within the
// window after the finger lifts; a deliberate tap after that window toggles
// the card, and a drag keeps its own guard. the real touch handlers and
// onPinClick run over a stub map with an injected clock and timers
{
  const popups = [];
  class Popup {
    constructor() { this.open = false; this.handlers = {}; popups.push(this); }
    setLngLat() { return this; }
    setDOMContent() { return this; }
    addTo() { this.open = true; return this; }
    on(type, fn) { this.handlers[type] = fn; return this; }
    remove() { if (this.open) { this.open = false; if (this.handlers.close) this.handlers.close(); } return this; }
  }
  const clock = { t: 0 };
  const timers = [];
  const handlers = {};
  const ctx = load({ rc: { countryCode: "nz" } });
  Object.assign(ctx, {
    maplibregl: { Popup },
    map: { on: (type, fn) => { handlers[type] = fn; } },
    document: stubDocument(),
    showClickHint() {},
    hideClickHint() {},
    clampPopupToViewport() {},
    requestAnimationFrame: (fn) => { fn(); return 1; },
    referenceChanged() {},
    Date: { now: () => clock.t },
    setTimeout: (fn, ms) => { const timer = { fn, at: clock.t + ms, done: false }; timers.push(timer); return timer; },
    clearTimeout: (timer) => { if (timer) timer.done = true; },
  });
  const names = ["pinCardElement", "pinHeadingWords", "onPinClick", "openPinCard", "setPinExpanded", "closePinCard"];
  const constant = runtime.match(/const PIN_HOLD_CLICK_GUARD_MS = \d+;/);
  assert.ok(constant, "the guard window is a named constant");
  const stateStart = runtime.indexOf(constant[0]);
  const state = runtime.slice(stateStart, runtime.indexOf("\n\n", stateStart));
  const touchStart = runtime.indexOf("// long-press for touch");
  const touch = runtime.slice(touchStart, runtime.indexOf('map.on("move", cancelLongPress);', touchStart));
  vm.runInContext(
    `${liftConst("PIN_CARD_OFFSETS")}\nlet pinMarker = null, pinDragging = false, pinCard = null, pinCardContent = null, activePlacePopup = null;\n` +
      `${state}\n` +
      `${names.map((name) => lift(`function ${name}(`)).join("\n")}\n` +
      `function setPin() { pinMarker = { getLngLat: () => ({ lng: 174.7762, lat: -41.2865 }) }; }\n` +
      `${touch}\n` +
      `this.onPinClick = onPinClick; this.isCardOpen = () => pinCard !== null;\n` +
      `this.setDragging = (v) => { pinDragging = v; };\n` +
      `this.guardMs = PIN_HOLD_CLICK_GUARD_MS;`,
    ctx
  );
  // advance the clock, firing the timers that fall due on the way
  const advance = (to) => {
    for (const timer of timers) {
      if (!timer.done && timer.at <= to) { clock.t = timer.at; timer.done = true; timer.fn(); }
    }
    clock.t = to;
  };
  const touchAt = (lng, lat) => ({ lngLat: { lng, lat }, point: { x: 100, y: 100 }, points: [{ x: 100, y: 100 }] });
  let stopped = 0;
  const event = { stopPropagation() { stopped += 1; } };
  assert.ok(ctx.guardMs >= 500 && ctx.guardMs <= 1000, "the window is short enough not to block a deliberate tap");

  // a hold of 1.5 s: the pin drops at 600 ms and the finger lifts at 1.5 s
  advance(10000);
  handlers.touchstart(touchAt(174.7762, -41.2865));
  advance(10600);
  assert.ok(ctx.isCardOpen() === false, "the drop opened the card");
  ctx.onPinClick(event, 10900);
  assert.equal(ctx.isCardOpen(), false, "a click while the finger is still down is ignored");
  advance(11500);
  handlers.touchend({});
  ctx.onPinClick(event, 11500);
  assert.equal(ctx.isCardOpen(), false, "the release click of a 1.5 s hold is ignored");
  assert.equal(stopped, 2, "the clicks are still kept from the map");
  ctx.onPinClick(event, 11500 + ctx.guardMs - 1);
  assert.equal(ctx.isCardOpen(), false, "a click inside the window after release is ignored");
  ctx.onPinClick(event, 11500 + ctx.guardMs);
  assert.equal(ctx.isCardOpen(), true, "a deliberate tap after the window opens the card");
  ctx.onPinClick(event, 11500 + ctx.guardMs + 50);
  assert.equal(ctx.isCardOpen(), false, "and the next tap closes it");

  // a short touch that drops nothing starts no window
  advance(20000);
  handlers.touchstart(touchAt(174.7762, -41.2865));
  advance(20200);
  handlers.touchend({});
  ctx.onPinClick(event, 20210);
  assert.equal(ctx.isCardOpen(), true, "a tap with no completed hold opens the card at once");
  ctx.onPinClick(event, 20300);

  ctx.setDragging(true);
  ctx.onPinClick(event, 50000);
  assert.equal(ctx.isCardOpen(), false, "the drag guard stays");
  ctx.setDragging(false);
  ctx.onPinClick(event, 50000);
  assert.equal(ctx.isCardOpen(), true, "with no hold on record a click opens the card at once");
}

// source checks: no innerHTML in the card, and both drop hints name the card
{
  assert.ok(!/innerHTML|insertAdjacentHTML/.test(lift("function pinCardElement(")), "the card is built from DOM nodes only");
  assert.ok(!runtime.includes("tap it to remove"), "the old hint is gone");
  assert.equal(runtime.split("tap it for options").length - 1, 1, "the drop hint reads tap it for options");
  assert.ok(runtime.includes("Measuring from pin — tap it for options"));
  // an address search drops its pin quietly and opens the nearest places instead
  assert.ok(runtime.includes('setPin({ lng: lon, lat }, { quiet: true, label: option.heading || option.label });\n  openPlacesPanel({ kind: "search", label: option.heading || option.label, origin: [lon, lat], area: Boolean(areaName) }, { focusHeading: true });'));
  assert.ok(runtime.includes('pinElement.addEventListener("click", (event) => onPinClick(event))'), "the pin's click runs onPinClick");
  assert.ok(runtime.includes('pinElement.addEventListener("keydown", (event) => onPinKeydown(event))'), "the pin's keydown runs onPinKeydown");
  assert.ok(/function refreshPinCard\(\) \{[\s\S]{0,700}replaceChildren[\s\S]{0,700}again\.focus\(\)/.test(runtime), "refreshing the card updates it in place and keeps the focused control");
  assert.ok(/replaceChildren[\s\S]{0,300}pinCard\.setLngLat\(pinMarker\.getLngLat\(\)\)/.test(runtime), "the refreshed card is not placed again");
  assert.ok(!lift("function refreshPinCard(").includes(".setDOMContent("), "refreshing the card calls setDOMContent, which moves focus");
  assert.ok(runtime.includes('window.addEventListener("blur", () => { pinKeyHeld = ""; });'), "leaving the window does not end a held pin key");
  assert.ok(/event\.key !== "Escape" \|\| !pinCard\) return;[\s\S]{0,260}closePinCard\(\);\s*if \(focusInCard && pinMarker\) pinMarker\.getElement\(\)\.focus\(\);/.test(runtime), "Escape inside the card returns focus to the pin");
  assert.ok(/pinDragging\) return;[\s\S]{0,120}openPinCard\(\)/.test(lift("function onPinClick(")), "the click keeps the drag guard, then opens the card");
}

// the pin moved with the arrow keys says where it went, and so does the map
// moved by the keys while a press is awaited for a missing place
{
  const ctx = vm.createContext({});
  vm.runInContext(lift("function pinPlaceWords(") + "\nthis.pinPlaceWords = pinPlaceWords;", ctx);
  assert.equal(ctx.pinPlaceWords("Pin moved to", { lng: 174.7787912, lat: -41.2918634 }), "Pin moved to -41.29186, 174.77879.");
  const move = lift("function movePinByKey(");
  assert.ok(/PIN_ARROWS/.test(move) && /referenceChanged\(\)/.test(move) && /announce\(pinMoveWords\(/.test(move), "an arrow key moves the pin, updates what depends on it and announces how far and which way");
  // the words: metres to the nearest 5 under a kilometre, a compass point
  vm.runInContext(["haversineMetres", "compassPoint", "bearingDegrees", "distanceWords", "pinMoveWords"].map((n) => lift(`function ${n}(`)).join("\n") +
    '\nconst COMPASS_POINTS = ["north", "north-east", "east", "south-east", "south", "south-west", "west", "north-west"];\nthis.pinMoveWords = pinMoveWords; this.distanceWords = distanceWords; this.compassPoint = compassPoint;', ctx);
  assert.equal(ctx.distanceWords(7.4), "7 m");
  assert.equal(ctx.distanceWords(42), "40 m");
  assert.equal(ctx.distanceWords(1530), "1.5 km");
  assert.equal(ctx.compassPoint(44), "north-east");
  assert.equal(ctx.compassPoint(350), "north");
  assert.equal(ctx.pinMoveWords([174.7762, -41.2865], [174.7766, -41.2862], "on Cuba Street"), "Pin moved 45 m north-east, on Cuba Street.");
  assert.equal(ctx.pinMoveWords([174.7762, -41.2865], [174.7762, -41.2865]), "Pin back where it started.");
  assert.ok(/movePinByKey\(event\)/.test(lift("function onPinKeydown(")), "the pin's keydown moves it before anything else");
  assert.ok(runtime.includes('pinPlaceWords("Enter drops the pin at"'), "report mode names the centre the pin would drop at");
  assert.ok(runtime.includes('"Planning pin: show options. Arrow keys move it"'), "the pin's name says the arrow keys move it");
}

console.log("pin-nomination tests passed");
