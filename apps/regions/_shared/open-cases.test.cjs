// open cases on the public map (open-cases.js and its wiring in
// region-map.js): the public keys only, placement by precision (an area is
// never a pin; a street case is a hollow pin whose circle draws when it
// opens), the card's wording and help routes, the one public query, and the
// loader's gates: after the first idle, only with the switch on, and never
// where the development switch keeps the backend off (religionmap.org).
// synthetic cases only
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { pathToFileURL } = require("node:url");

const runtime = fs.readFileSync(path.join(__dirname, "region-map.js"), "utf8");
const source = fs.readFileSync(path.join(__dirname, "open-cases.js"), "utf8");
function lift(startMarker) {
  const start = runtime.indexOf(startMarker);
  assert.ok(start >= 0, `${startMarker} exists`);
  return runtime.slice(start, runtime.indexOf("\n}\n", start) + 2);
}
let checks = 0;

// a synthetic case of each precision, in a made-up town
// (the public shape of docs/development/open-cases.md, section 3)
const base = { name: "Example Fellowship", tradition: "christian", reasons: ["location_coarse", "evidence_thin"], credit: { kind: "source", label: "a discovery run" }, origin: "lead", opened: "2026-12-08" };
const areaCase = { ...base, case_id: "oc-1", location_precision: "area", draw: "area", centre: { lat: -38.68649, lon: 176.07021 }, radius_m: 2000, area_label: "Exampletown" };
const areaCase2 = { ...areaCase, case_id: "oc-2", name: "Example Temple", tradition: "hindu", centre: { lat: -38.68702, lon: 176.06988 } };
const streetCase = { ...base, case_id: "oc-3", location_precision: "street", draw: "hollow_pin", centre: { lat: -41.2901, lon: 174.7772 }, radius_m: 300, area_label: "Example Street area" };
const exactCase = { ...base, case_id: "oc-4", location_precision: "exact", draw: "point", centre: { lat: -41.3, lon: 174.78 }, radius_m: 0, area_label: null, credit: { kind: "contributor", label: null }, origin: "nomination" };
const placedCase = { ...base, case_id: "oc-5", location_precision: "reviewer_placed", draw: "point", centre: { lat: -41.31, lon: 174.79 }, radius_m: 0 };

(async () => {
  const oc = await import(pathToFileURL(path.join(__dirname, "open-cases.js")).href);

  // 1. only the public keys survive; anything unreadable is left off (fails closed)
  {
    assert.deepEqual([...oc.OPEN_CASE_KEYS].sort(), ["area_label", "case_id", "centre", "credit", "draw", "location_precision", "name", "opened", "origin", "radius_m", "reasons", "status", "tradition"], "the contract's public key set");
    const leaky = { ...areaCase, address: "1 Example Road", contact: "someone@example.org", notes: "free text", author: "user_1", sensitivity: { queue: "private" } };
    const c = oc.sanitiseCase(leaky);
    assert.ok(c);
    assert.deepEqual(Object.keys(c).sort(), ["area_label", "credit", "draw", "id", "lat", "lng", "location_precision", "name", "opened", "origin", "radius_m", "reasons", "status", "tradition"]);
    assert.equal(JSON.stringify(c).includes("Example Road"), false, "no address survives");
    assert.equal(JSON.stringify(c).includes("example.org"), false, "no contact survives");
    assert.equal(JSON.stringify(c).includes("free text"), false);
    assert.equal(JSON.stringify(c).includes("private"), false);
    assert.equal(oc.sanitiseCase({ ...areaCase, draw: "pin" }), null, "an unknown draw is not drawn");
    assert.equal(oc.sanitiseCase({ ...areaCase, location_precision: "geocoded" }), null, "an unknown precision is not drawn");
    assert.equal(oc.sanitiseCase({ ...areaCase, location_precision: undefined }), null);
    assert.equal(oc.sanitiseCase({ ...areaCase, centre: { lat: "x", lon: 1 } }), null);
    assert.equal(oc.sanitiseCase({ ...areaCase, centre: { lat: 91, lon: 1 } }), null);
    assert.equal(oc.sanitiseCase({ ...areaCase, centre: null }), null);
    assert.equal(oc.sanitiseCase({ ...areaCase, case_id: "<b>" }), null);
    assert.equal(oc.sanitiseCase({ ...areaCase, draw: "point" }).draw, "area", "an area case is never a point, whatever the draw says");
    assert.equal(oc.sanitiseCase({ ...areaCase, name: null }).name, null, "a masked name stays masked");
    assert.deepEqual(oc.sanitiseCase({ ...areaCase, credit: { kind: "user", label: "x" } }).credit, { kind: "anonymous", label: null });
    assert.equal(oc.sanitiseCase(null), null);
    assert.deepEqual(oc.sanitiseCase({ ...areaCase, reasons: ["evidence_thin", "<x>", 3] }).reasons, ["evidence_thin"]);
    assert.equal(oc.sanitiseCase({ ...areaCase, tradition: "Not A Code" }).tradition, "unknown");
    assert.equal(oc.sanitiseCase({ ...areaCase, radius_m: null }).radius_m, 2000, "an area without a radius still draws as an area");
    checks += 22;
  }

  // 2. placement by precision
  {
    const s = (c) => oc.sanitiseCase(c);
    assert.equal(oc.placementOf(s(exactCase)), "point");
    assert.equal(oc.placementOf(s(placedCase)), "point");
    assert.equal(oc.placementOf(s(areaCase)), "area");
    assert.equal(oc.STREET_PINS, true, "street cases are hollow pins");
    assert.equal(oc.placementOf(s(streetCase)), "street");
    assert.equal(oc.placementOf(s(streetCase), false), "area", "street pins off: the street case draws as an area");
    assert.equal(oc.placementOf(s({ ...streetCase, draw: "area" })), "area", "the backend's draw: area");
    assert.equal(oc.placementOf(s({ ...exactCase, draw: "area", radius_m: 500 })), "area");
    assert.equal(oc.placementOf(s({ ...streetCase, draw: "point" })), "area", "a street case is never a point");
    checks += 9;
  }

  // 3. features: an area is never a pin; one badge per area with its count
  {
    const cases = [areaCase, areaCase2, streetCase, exactCase, placedCase].map(oc.sanitiseCase);
    const f = oc.caseFeatures(cases, false);
    assert.deepEqual(f.points.features.map((x) => x.properties.id).sort(), ["oc-4", "oc-5"]);
    assert.equal(f.streets.features.length, 0, "no street pins while street pins are off");
    assert.equal(f.badges.features.length, 2, "two areas: the town's two cases share one");
    const town = f.badges.features.find((x) => x.properties.count === 2);
    assert.ok(town, "the town's badge counts both");
    assert.equal(town.properties.icon, "oc-area-2");
    assert.deepEqual(town.geometry.coordinates, [176.07, -38.69], "the badge stands at the published centre, 0.01° for 2 km");
    for (const feature of [...f.points.features, ...f.badges.features]) {
      assert.ok(!["oc-1", "oc-2", "oc-3"].includes(feature.properties.id), "no area or street case as a point");
    }
    assert.equal(f.areas.features.length, 2);
    assert.equal(f.areas.features[0].geometry.type, "Polygon");
    const streetOn = oc.caseFeatures(cases);
    assert.equal(streetOn.streets.features.length, 1, "the street case is a hollow pin");
    assert.equal(streetOn.badges.features.length, 1, "and not an area");
    assert.equal(streetOn.streets.features[0].properties.radius_m, 300);
    assert.equal(oc.badgeLabel(12), "9plus");
    // the circle's radius is the case's radius
    const ring = oc.circlePolygon(174.7772, -41.2901, 300).coordinates[0];
    const dLat = Math.max(...ring.map((p) => p[1])) - -41.2901;
    assert.ok(Math.abs(dLat * 111320 - 300) < 2);
    checks += 12;
  }

  // 4. the card: the status first, reasons in words with what settles each,
  // where in words no finer than the precision, credit, and the two routes
  {
    const ctx = { traditionWords: (k) => ({ christian: "Christian", hindu: "Hindu" }[k] || "Unknown"), radiusWords: (m) => (m >= 1000 ? `${m / 1000} km` : `${m} m`) };
    const html = oc.caseCardHtml(oc.sanitiseCase(areaCase), ctx);
    const text = html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
    assert.ok(text.startsWith("Nominated, not yet checked"), "the status comes first");
    assert.ok(text.indexOf("Example Fellowship") > text.indexOf("Nominated, not yet checked"));
    assert.match(text, /Somewhere in Exampletown \(within about 2 km\)/);
    assert.match(text, /Only the area is known, not the place\. What would settle it: A street address/);
    assert.match(text, /Only one weak source mentions it\. What would settle it: A second source/);
    assert.match(text, /From a discovery run, 8 December 2026\./);
    assert.match(text, /Not counted in the totals/);
    assert.match(html, /data-oc-act="help">Can you help\?</);
    assert.match(html, /data-oc-act="community"[^>]*>Ask us to change this place</);
    assert.match(html, /data-oc-act="report">Report this</);
    assert.doesNotMatch(text, /-38\.6|176\.0/, "an area card prints no coordinates");
    assert.doesNotMatch(text, /location_coarse|evidence_thin/, "no reason code on screen");
    const odd = oc.caseCardHtml(oc.sanitiseCase({ ...exactCase, name: "<img src=x onerror=alert(1)>", reasons: ["some_new_code"] }), ctx);
    assert.doesNotMatch(odd, /<img/, "the name is escaped");
    assert.match(odd, /No reviewer has checked it yet\./, "an unknown reason reads in plain words");
    assert.match(odd, /At the mark/);
    assert.match(oc.caseCardHtml(oc.sanitiseCase(streetCase), ctx), /On a street in Example Street area \(within about 300 m\)/);
    assert.match(oc.caseCardHtml(oc.sanitiseCase(placedCase), ctx), /Placed by a reviewer from the evidence/);
    assert.match(oc.caseCardHtml(oc.sanitiseCase({ ...exactCase, name: null }), ctx), /Name withheld/, "a masked name");
    assert.match(oc.caseCardHtml(oc.sanitiseCase(exactCase), ctx), /Nominated by a contributor, 8 December 2026\./, "no contributor's name without one given");
    assert.match(oc.caseCardHtml(oc.sanitiseCase({ ...exactCase, reasons: [] }), ctx), /No reviewer has checked it yet\./);
    const reportForm = oc.reportFormHtml("oc-1", true);
    assert.deepEqual([...reportForm.matchAll(/value="(\w+)"/g)].map((m) => m[1]), ["private_home", "not_worship", "wrong_details", "offensive"]);
    assert.match(reportForm, /hidden from the map while a reviewer looks/);
    assert.match(oc.reportFormHtml("oc-1", false), /A reviewer looks at your report\./);
    assert.doesNotMatch(reportForm + oc.communityFormHtml("oc-1"), /<textarea|type="text"/, "no free text");
    // every reason has its words and what settles it
    for (const [code, r] of Object.entries(oc.REASONS)) {
      assert.ok(r.words && r.settles, `${code} has words and what settles it`);
    }
    // an area's list
    const group = oc.caseFeatures([areaCase, areaCase2].map(oc.sanitiseCase)).groups[0];
    const list = oc.areaListHtml(group, [areaCase, areaCase2].map(oc.sanitiseCase), ctx);
    assert.match(list, /2 places somewhere in Exampletown/);
    assert.match(list, /data-oc-open="oc-1"/);
    assert.match(list, /no pin is shown/);
    // signed out, help is a sign-in; the community request has three choices
    assert.match(oc.helpSignedOutHtml("../global/sign-in.html?return=x"), /href="\.\.\/global\/sign-in\.html\?return=x">Sign in to nominate</);
    // signed out, the way on is to sign in to nominate, never an invitation
    assert.doesNotMatch(oc.helpSignedOutHtml("x"), /invitation/);
    // a case whose kind of place is not known says so plainly
    assert.match(oc.REASONS.venue_unknown.words, /^Not yet known what kind of place meets here/);
    assert.doesNotMatch(oc.REASONS.venue_unknown.words + oc.REASONS.venue_unknown.settles, /home|private|sensitive|withheld/i);
    const form = oc.communityFormHtml("oc-1");
    assert.deepEqual([...form.matchAll(/value="(\w+)"/g)].map((m) => m[1]), ["mask", "jitter", "remove"]);
    assert.match(form, /Hide the name.*Show only a general area.*Remove it from the map/s);
    checks += 36 + Object.keys(oc.REASONS).length;
    // every code of the contract's reason table has its words
    for (const code of ["not_yet_checked", "location_coarse", "location_street", "evidence_thin", "name_unconfirmed", "status_unknown", "identity_unresolved", "venue_unknown"]) assert.ok(oc.REASONS[code], code);
  }

  // 5. the one public query: unauthenticated, named by the contract, and its
  // answer kept to the public keys
  {
    const sent = [];
    const fake = async (url, init) => {
      sent.push({ url, init });
      return { json: async () => ({ status: "success", value: { screen_version: "open-case-screen.v2", cases: [{ ...areaCase, address: "1 Example Road" }, { ...areaCase, case_id: "bad id!" }] } }) };
    };
    const got = await oc.fetchCases("http://127.0.0.1:3210", { west: 1, south: 2, east: 3, north: 4 }, fake);
    assert.equal(sent.length, 1);
    assert.equal(sent[0].url, "http://127.0.0.1:3210/api/query");
    assert.equal(sent[0].init.headers.authorization, undefined, "the public query carries no token");
    assert.deepEqual(JSON.parse(sent[0].init.body), { path: oc.CONTRACT.query, args: { west: 1, south: 2, east: 3, north: 4 }, format: "json" });
    assert.equal(got.length, 1);
    assert.equal(got[0].address, undefined);
    await assert.rejects(oc.fetchCases("http://127.0.0.1:3210", {}, async () => ({ json: async () => ({ status: "error" }) })));
    await assert.rejects(oc.fetchCases("http://127.0.0.1:3210", {}, async () => ({ json: async () => ({ status: "success", value: [areaCase] }) })), "an answer not in the contract's shape draws nothing");
    // the asked-for bounds are padded and rounded, so a small pan asks again for nothing
    const q = oc.queryBounds({ west: 174.7, south: -41.4, east: 174.9, north: -41.2 });
    assert.deepEqual(q, { west: 174.65, south: -41.45, east: 174.95, north: -41.15 });
    assert.equal(oc.boundsInside({ west: 174.71, south: -41.39, east: 174.91, north: -41.21 }, q), true);
    assert.equal(oc.boundsInside({ west: 174.5, south: -41.39, east: 174.91, north: -41.21 }, q), false);
    checks += 10;
  }

  // 6. the module's layers on a stand-in map: nothing is fetched while off;
  // on, the layers show and the cases load; off hides them; a counted place
  // under a press keeps its priority
  {
    const handlers = [];
    const layers = {};
    const sources = {};
    const map = {
      hasImage: () => false, addImage() {}, removeImage() {},
      getSource: (id) => sources[id], addSource: (id) => { sources[id] = { data: null, setData(d) { this.data = d; } }; },
      getLayer: (id) => layers[id], addLayer: (spec) => { layers[spec.id] = { ...spec, layout: { ...spec.layout } }; },
      setLayoutProperty: (id, k, v) => { layers[id].layout[k] = v; },
      on: (type, layer, fn) => handlers.push([type, typeof layer === "string" ? layer : null, fn || layer]),
      getBounds: () => ({ getWest: () => 174.7, getSouth: () => -41.4, getEast: () => 174.9, getNorth: () => -41.2 }),
      getCanvas: () => ({ style: {} })
    };
    const ctxStub = new Proxy({}, { get: (t, k) => (k === "getImageData" ? () => ({}) : typeof k === "string" && /Style|font|lineWidth|textAlign|textBaseline/.test(k) ? t[k] : () => {}), set: (t, k, v) => { t[k] = v; return true; } });
    globalThis.document = { createElement: () => ({ getContext: () => ctxStub }), documentElement: {}, visibilityState: "visible", addEventListener() {} };
    // back from sign-in with a case to return to
    const session = { "pow:return-open-case": "oc-4" };
    globalThis.sessionStorage = { getItem: (k) => session[k] ?? null, removeItem: (k) => { delete session[k]; } };
    let fetched = 0;
    let epochAsked = 0;
    let world = { epoch: "open-case-screen.v2:aaaa", cases: [areaCase, exactCase] };
    const realFetch = globalThis.fetch;
    globalThis.fetch = async (url, init) => {
      const { path: fn } = JSON.parse(init.body);
      if (fn === oc.CONTRACT.epoch) { epochAsked += 1; return { json: async () => ({ status: "success", value: { screen_version: "open-case-screen.v2", epoch: world.epoch } }) }; }
      fetched += 1;
      return { json: async () => ({ status: "success", value: { screen_version: "open-case-screen.v2", epoch: world.epoch, cases: world.cases } }) };
    };
    let opened = 0;
    let removed = 0;
    const said = [];
    const host = {
      map, maplibregl: { Popup: class { setLngLat() { return this; } setHTML(h) { this.html = h; return this; } addTo() { opened += 1; return this; } on() {} remove() { removed += 1; } getElement() { return null; } } },
      backend: "http://127.0.0.1:3210", traditions: ["christian", "hindu"], traditionColour: () => "#c8143a", traditionWords: (k) => k, radiusWords: (m) => `${m} m`,
      theme: () => "dark", signedIn: () => false, token: () => null, signInHref: () => "#", beforeId: () => undefined,
      dotAt: () => dotUnder, onHelp() {}, announce(t) { said.push(t); }
    };
    let dotUnder = false;
    const ctl = oc.start(host);
    assert.equal(fetched, 0, "nothing is fetched before the switch is on");
    assert.equal(Object.keys(layers).length, 0, "no layers before the switch is on");
    ctl.setOn(true);
    await new Promise((r) => setTimeout(r, 0));
    assert.equal(fetched, 1);
    assert.equal(ctl.count(), 2);
    assert.equal(opened, 1, "the case the person signed in to help with opens again");
    assert.deepEqual(session, {}, "and the return is used once");
    opened = 0;
    assert.ok(Object.values(oc.OC_LAYERS).every((id) => layers[id] && layers[id].layout.visibility === "visible"));
    assert.equal(sources[oc.OC_SOURCES.points].data.features.length, 1);
    assert.equal(sources[oc.OC_SOURCES.badges].data.features.length, 1);
    // a press on a mark with a counted dot under it opens nothing
    const click = handlers.find(([type, layer]) => type === "click" && layer === oc.OC_LAYERS.points)[2];
    dotUnder = true;
    click({ point: { x: 1, y: 1 }, features: [{ properties: { id: "oc-4" }, geometry: { coordinates: [174.78, -41.3] } }] });
    assert.equal(opened, 0, "the counted place keeps its priority");
    dotUnder = false;
    click({ point: { x: 1, y: 1 }, features: [{ properties: { id: "oc-4" }, geometry: { coordinates: [174.78, -41.3] } }] });
    assert.equal(opened, 1);
    ctl.setOn(false);
    assert.ok(Object.values(oc.OC_LAYERS).every((id) => layers[id].layout.visibility === "none"));
    // switching on again inside the loaded bounds asks only whether the
    // cases are stale; the epoch is unchanged, so nothing is fetched again
    ctl.setOn(true);
    await new Promise((r) => setTimeout(r, 0));
    assert.equal(fetched, 1);
    assert.equal(epochAsked, 1, "back on: the epoch is asked");
    assert.equal(handlers.filter(([type]) => type === "click").length, 3, "click handlers added once");
    // freshness: a community request applied on the server (the exact case
    // masked) moves the epoch; the cached bounds are dropped, the cases are
    // fetched again and the open card is drawn again without the name
    click({ point: { x: 1, y: 1 }, features: [{ properties: { id: "oc-4" }, geometry: { coordinates: [174.78, -41.3] } }] });
    opened = 0;
    world = { epoch: "open-case-screen.v2:bbbb", cases: [areaCase, { ...exactCase, name: null }] };
    await ctl.checkFresh();
    assert.equal(fetched, 2, "a moved epoch fetches the cases again");
    assert.equal(opened, 1, "the open card is drawn again");
    assert.equal(said.length, 0);
    // the same epoch again: nothing more is fetched
    await ctl.checkFresh();
    assert.equal(fetched, 2);
    // the case removed on the server: the open card closes and says so
    const removedBefore = removed;
    world = { epoch: "open-case-screen.v2:cccc", cases: [areaCase] };
    await ctl.checkFresh();
    assert.equal(fetched, 3);
    assert.ok(removed > removedBefore, "the card of a case no longer public is closed");
    assert.deepEqual(said, ["That place is no longer shown on the map."]);
    assert.equal(ctl.count(), 1);
    // a new screen version moves the epoch too
    world = { epoch: "open-case-screen.v3:cccc", cases: [] };
    await ctl.checkFresh();
    assert.equal(fetched, 4, "a screen-version change fetches again");
    assert.equal(ctl.count(), 0);
    // a failed reload after the epoch moved fails closed: the case removed on
    // the server is not left drawn, its card closes, and the reload is tried
    // again until a fresh read succeeds
    world = { epoch: "open-case-screen.v3:dddd", cases: [exactCase] };
    await ctl.checkFresh();
    assert.equal(ctl.count(), 1);
    click({ point: { x: 1, y: 1 }, features: [{ properties: { id: "oc-4" }, geometry: { coordinates: [174.78, -41.3] } }] });
    const failFetch = globalThis.fetch;
    let failing = true;
    globalThis.fetch = async (url, init) => {
      if (failing && JSON.parse(init.body).path === oc.CONTRACT.query) { fetched += 1; throw new Error("network down"); }
      return failFetch(url, init);
    };
    const closedBefore = removed;
    world = { epoch: "open-case-screen.v3:eeee", cases: [] };
    const fetchedBefore = fetched;
    await ctl.checkFresh();
    assert.equal(fetched, fetchedBefore + 1, "the reload was tried");
    assert.equal(ctl.count(), 0, "a failed reload leaves no stale case drawn");
    assert.equal(sources[oc.OC_SOURCES.points].data.features.length, 0, "the removed case's mark is gone");
    assert.ok(removed > closedBefore, "its open card is closed");
    assert.equal(said[said.length - 1], "That place is no longer shown on the map.");
    assert.equal(oc.RETRY_MS[0], 1000);
    // the retry after the first wait fails as well, then one succeeds
    await new Promise((r) => setTimeout(r, oc.RETRY_MS[0] + 100));
    assert.equal(fetched, fetchedBefore + 2, "the reload is tried again after its wait");
    failing = false;
    world = { epoch: "open-case-screen.v3:ffff", cases: [areaCase] };
    await new Promise((r) => setTimeout(r, oc.RETRY_MS[1] + 100));
    assert.equal(fetched, fetchedBefore + 3, "and again, backing off");
    assert.equal(ctl.count(), 1, "a fresh read draws the cases again");
    // once fresh, no further retry runs
    await new Promise((r) => setTimeout(r, oc.RETRY_MS[2] + 100));
    assert.equal(fetched, fetchedBefore + 3);
    globalThis.fetch = failFetch;
    checks += 11;
    // the client checks on a pan inside its bounds, on a return to the tab and once a minute
    assert.match(source, /if \(boundsInside\(view, loaded\)\) void checkFresh\(\);/);
    assert.match(source, /document\.addEventListener\("visibilitychange"/);
    assert.match(source, /setInterval\([^\n]*FRESH_CHECK_MS\)/);
    globalThis.fetch = realFetch;
    checks += 22;
  }

  // 6a. a card open hides the map's "Move closer" hint, and closing it lets the hint show again
  {
    assert.match(oc.CARD_CSS, /^body\.oc-card-open #click-hint \{ visibility: hidden; \}/);
    assert.match(source, /document\.body\.classList\.toggle\("oc-card-open", open\)/);
    assert.match(source, /if \(open && host\.hideClickHint\) setTimeout\(\(\) => host\.hideClickHint\(\), 0\);/);
    assert.match(source, /hideClickHint: p\.hideClickHint/);
    assert.match(lift("function openCasesHost("), /setContributeOpen, announce, hideClickHint \}/);
    checks += 5;
  }

  // 6b. the shown card or list after a refresh: kept, drawn again or closed
  {
    const a = { id: "oc-1", name: "A" };
    const b = { id: "oc-2", name: "B" };
    const m = (...xs) => new Map(xs.map((x) => [x.id, x]));
    assert.equal(oc.reconcileShown(null, m(a)), "keep");
    assert.equal(oc.reconcileShown({ kind: "case", id: "oc-1", sig: JSON.stringify(a) }, m(a)), "keep");
    assert.equal(oc.reconcileShown({ kind: "case", id: "oc-1", sig: JSON.stringify(a) }, m({ ...a, name: null })), "redraw");
    assert.equal(oc.reconcileShown({ kind: "case", id: "oc-1", sig: JSON.stringify(a) }, m(b)), "close");
    assert.equal(oc.reconcileShown({ kind: "list", ids: ["oc-1", "oc-2"], sig: JSON.stringify([a, b]) }, m(a, b)), "keep");
    assert.equal(oc.reconcileShown({ kind: "list", ids: ["oc-1", "oc-2"], sig: JSON.stringify([a, b]) }, m(a)), "redraw");
    assert.equal(oc.reconcileShown({ kind: "list", ids: ["oc-1", "oc-2"], sig: JSON.stringify([a, b]) }, m()), "close");
    checks += 7;
  }

  // 7. the loader in region-map.js: no import on religionmap.org (the
  // development switch off), none before the first idle, none while the
  // switch is off, and one import at most
  {
    const body = lift("function syncOpenCases(").replace("import(new URL", "__import(new URL");
    const run = ({ panelOn, idle, shows }) => {
      const imports = [];
      const ctx = vm.createContext({
        powPanelOn: () => panelOn, openCasesLoad: null, openCasesIdle: idle,
        __import: (url) => { imports.push(url); return Promise.resolve({ hostFrom: (p) => p, start: () => ({ setOn() {} }) }); },
        URL, SHARED_BASE: "../../shared/", location: { href: "https://example.org/apps/regions/nz/" },
        openCasesHost: () => ({}), console
      });
      vm.runInContext(`var openCasesLoad = null; var openCasesIdle = ${idle};\n${body}\nthis.sync = syncOpenCases;`, ctx);
      for (const s of shows) ctx.sync(s);
      return imports;
    };
    assert.deepEqual(run({ panelOn: false, idle: true, shows: [true, true] }), [], "religionmap.org: nothing loads");
    assert.deepEqual(run({ panelOn: true, idle: false, shows: [true] }), [], "before the first idle: nothing loads");
    assert.deepEqual(run({ panelOn: true, idle: true, shows: [false] }), [], "switch off: nothing loads");
    const once = run({ panelOn: true, idle: true, shows: [true, false, true] });
    assert.equal(once.length, 1, "one import at most");
    assert.equal(once[0], "https://example.org/apps/regions/_shared/open-cases.js?v=20261214c");
    // the live backend is refused by the development switch, so on the live
    // site the open cases never load
    assert.match(lift("function powPanelOn("), /pastel-goshawk-398/);
    // the module itself never names the live backend or a tile host
    assert.doesNotMatch(source, /pastel-goshawk|maptiler|nominatim|photon|geocod/i, "no live backend, tile host or geocoder in the module");
    // the loader waits for the first idle and for the switch
    assert.match(runtime, /map\.once\("idle", \(\) => \{\n  openCasesIdle = true;\n  if \(placesDotState\.possible\) syncOpenCases\(possibleRingsWanted\(\)\);/);
    // the open-case legend row shows only where open cases can load
    assert.match(runtime, /openRow\.hidden = !powPanelOn\(\);/);
    checks += 9;
  }

  // 8. never counted: the counts read the place layers alone, and no
  // open-case layer or source is named where the totals are made
  {
    const counts = lift("function updateCounts(");
    assert.doesNotMatch(counts, /pow-oc-|OC_LAYERS|openCases/);
    for (const id of Object.values(source.match(/OC_LAYERS = \{[\s\S]*?\};/)[0].match(/"pow-oc-[a-z-]+"/g))) {
      assert.ok(!runtime.includes(id), `${id} is not read by the runtime`);
    }
    checks += 2;
  }

  // 9. the switch is remembered on this device, off by default
  {
    const store = {};
    const ctx = vm.createContext({ localStorage: { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = v; }, removeItem: (k) => { delete store[k]; } } });
    vm.runInContext(`${runtime.match(/^const UNCONFIRMED_KEY = .*;$/m)[0]}\n${lift("function unconfirmedRemembered(")}\n${lift("function rememberUnconfirmed(")}\nthis.get = unconfirmedRemembered; this.set = rememberUnconfirmed;`, ctx);
    assert.equal(ctx.get(), false, "off by default");
    ctx.set(true);
    assert.equal(ctx.get(), true, "remembered");
    ctx.set(false);
    assert.equal(ctx.get(), false);
    assert.deepEqual(Object.keys(store), [], "switching off leaves nothing stored");
    const broken = vm.createContext({ localStorage: { getItem() { throw new Error("blocked"); } } });
    vm.runInContext(`${runtime.match(/^const UNCONFIRMED_KEY = .*;$/m)[0]}\n${lift("function unconfirmedRemembered(")}\nthis.get = unconfirmedRemembered;`, broken);
    assert.equal(broken.get(), false, "storage blocked: off");
    checks += 5;
  }

  // 10. the project's own route comes before openstreetmap in the
  // contribute panel
  {
    const panel = runtime.slice(runtime.indexOf('<section id="contribute-panel"'), runtime.indexOf("</section>", runtime.indexOf('<section id="contribute-panel"')));
    const at = (id) => panel.indexOf(`id="${id}"`);
    assert.ok(at("contribute-report") > 0 && at("contribute-osm-route") > 0);
    assert.ok(at("contribute-report") < at("contribute-routes"), "the missing-place route first");
    assert.ok(at("contribute-routes") < at("contribute-osm-route"), "openstreetmap last");
    checks += 3;
  }

  // 11. the invitation to add a missing place: only where the config marks
  // coverage as thin (a synthetic config here), dismissible and remembered
  {
    const ctx = vm.createContext({});
    vm.runInContext(`${runtime.match(/^const INVITE_ADD_WORDS = .*;$/m)[0]}\n${runtime.match(/^const INVITE_ADD_ACTION = .*;$/m)[0]}\n${lift("function inviteAddStorageKey(")}\n${lift("function inviteAddMarkup(")}\n${lift("function inviteAddDismissed(")}\nthis.markup = inviteAddMarkup; this.key = inviteAddStorageKey; this.dismissed = inviteAddDismissed;`, ctx);
    assert.equal(ctx.markup({ countryCode: "XX" }), "", "no flag, no invitation");
    const html = ctx.markup({ countryCode: "XX", thinCoverage: true });
    assert.match(html, /<div id="invite-add" class="invite-add" role="region" aria-label="Add a missing place" hidden>/);
    assert.match(html.replace(/<[^>]+>/g, ""), /^Know a place of worship that isn't on the map\? Nominate missing PoW/);
    assert.match(html, /id="invite-add-dismiss"[^>]*aria-label="Dismiss"/);
    assert.equal(ctx.key({ countryCode: "XX" }), "pow-xx-invite-add-dismissed");
    const store = {};
    ctx.localStorage = { getItem: (k) => store[k] ?? null };
    assert.equal(ctx.dismissed({ countryCode: "XX" }), false);
    store["pow-xx-invite-add-dismissed"] = "1";
    assert.equal(ctx.dismissed({ countryCode: "XX" }), true, "dismissed is remembered");
    // the button opens the contribute panel at the project's own route
    const wiring = runtime.slice(runtime.indexOf('const invite = document.getElementById("invite-add");'), runtime.indexOf("// ---- measuring point"));
    assert.match(wiring, /setContributeOpen\(true/);
    assert.match(wiring, /localStorage\.setItem\(inviteAddStorageKey\(RC\), "1"\)/);
    assert.match(wiring, /card\.classList\.contains\("visible"\)\) return;/, "never over the first-visit card");
    checks += 10;
  }

  // 12. the key keeps former and unconfirmed apart: two rows, two marks,
  // two wordings; neither row's words belong to the other, and neither is counted
  {
    const key = runtime.slice(runtime.indexOf('<ul id="countsPossible">'), runtime.indexOf("</ul>", runtime.indexOf('<ul id="countsPossible">')));
    const rows = key.match(/<li class="count-possible-kind"[^>]*>[\s\S]*?<\/li>/g) || [];
    assert.equal(rows.length, 2, "one row each for possible or former, and for nominated");
    assert.match(rows[0], /class="dot dot-possible"[\s\S]*>Possible or former<\/li>$/);
    assert.match(rows[1], /id="countsOpenCase"[\s\S]*class="dot dot-open-case"[\s\S]*>Nominated, not yet checked<\/li>$/);
    const words = (html) => html.replace(/<[^>]+>/g, "");
    assert.doesNotMatch(words(rows[0]), /nominat|not yet checked/i);
    assert.doesNotMatch(words(rows[1]), /former|possible/i);
    // the two marks differ in the stylesheets: a solid slate ring with a
    // white inner ring, against a dashed edge on a filled centre
    const flat = fs.readFileSync(path.join(__dirname, "../../global/styles/maplibre-flat.css"), "utf8");
    const css = flat + fs.readFileSync(path.join(__dirname, "region-map.css"), "utf8");
    const rule = (sel) => (css.match(new RegExp(sel.replace(/\./g, "\\.") + "\\s*\\{([^}]*)\\}")) || [])[1] || "";
    const possible = rule("#counts .dot.dot-possible");
    const open = rule("#counts .dot.dot-open-case");
    assert.match(possible, /border:\s*2px solid/);
    assert.match(open, /border:\s*2px dashed/);
    assert.notEqual(/background:\s*([^;]+)/.exec(possible)[1].trim(), /background:\s*([^;]+)/.exec(open)[1].trim(), "the two marks share a fill");
    // the open-case card never calls a case former; the possible popup never calls one nominated
    const card = oc.caseCardHtml(oc.sanitiseCase(areaCase), { traditionWords: (k) => k, radiusWords: (m) => m + " m" });
    assert.doesNotMatch(card.replace(/<[^>]+>/g, " "), /\bformer\b|possible or former/i);
    const possibleWords = runtime.match(/^const POSSIBLE_KIND_(LABEL|NOTE) = .*$/gm).join("\n");
    assert.doesNotMatch(possibleWords, /nominat|not yet checked/i);
    // the open-case layers sit apart from the possible rings: their own ids and sources
    for (const id of [...Object.values(oc.OC_LAYERS), ...Object.values(oc.OC_SOURCES)]) assert.match(id, /^pow-oc-/);
    checks += 10;
  }

  // 13. the tiles carry no open cases: no tile builder reads them, no tile
  // manifest lists an open-case layer, and the map reads none from its tiles
  {
    const repo = path.join(__dirname, "../../..");
    const tileDir = path.join(repo, "tools/tiles-r2");
    const builders = fs.readdirSync(tileDir).filter((f) => /\.(py|sh)$/.test(f));
    assert.ok(builders.length >= 3, "the tile builders are where this test looks");
    for (const f of builders) assert.doesNotMatch(fs.readFileSync(path.join(tileDir, f), "utf8"), /open[_ -]?cases?|openCases|oc-\d/i, f + " names open cases");
    for (const f of fs.readdirSync(path.join(tileDir, "manifests")).filter((x) => x.endsWith(".json"))) {
      assert.doesNotMatch(fs.readFileSync(path.join(tileDir, "manifests", f), "utf8"), /open[_-]?case|openCases/i, f + " lists open cases");
    }
    // every tile layer the map reads is a configured place layer, none an open case
    const defaults = runtime.slice(runtime.indexOf("layerDefaults: {"), runtime.indexOf("}", runtime.indexOf("layerDefaults: {")));
    assert.doesNotMatch(defaults, /open/i);
    const sourceLayers = [...runtime.matchAll(/"source-layer":\s*([A-Z_]+)/g)].map((m) => m[1]);
    assert.ok(sourceLayers.length >= 5);
    for (const name of sourceLayers) assert.match(name, /^(OVERVIEW|PLACES|POSSIBLE|POLYGONS|BUILDINGS)_LAYER$/);
    // the open cases reach the map through the module's geojson sources only
    assert.doesNotMatch(source, /type: "vector"|\.pbf|\.pmtiles|tiles\.placemap/);
    assert.match(source, /map\.addSource\(id, \{ type: "geojson", data: EMPTY \}\)/);
    checks += 6;
  }

  // 14. a case's status: unverified when none comes; a historic case is an
  // area only, grouped apart and drawn with the former ring, and its card says so
  {
    assert.equal(oc.sanitiseCase(areaCase).status, "unverified");
    assert.equal(oc.sanitiseCase({ ...areaCase, status: "uncertain" }).status, "uncertain");
    assert.equal(oc.sanitiseCase({ ...areaCase, status: "possible" }).status, "unverified");
    const hist = oc.sanitiseCase({ ...areaCase2, case_id: "oc-9", status: "historic" });
    assert.equal(hist.status, "historic");
    assert.equal(oc.sanitiseCase({ ...streetCase, status: "historic" }), null, "a historic street case is left off");
    assert.equal(oc.sanitiseCase({ ...exactCase, status: "historic" }), null, "a historic point is left off");
    const f = oc.caseFeatures([oc.sanitiseCase(areaCase), hist]);
    assert.equal(f.groups.length, 2, "a historic area groups apart from an open case at the same spot");
    assert.deepEqual(f.areas.features.map((x) => x.properties.historic).sort(), [false, true]);
    const hg = f.groups.find((g) => g.historic);
    assert.deepEqual(hg.ids, ["oc-9"]);
    // the open-case edge for the rest; the former ring's two strokes for a historic area
    assert.ok(typeof oc.OC_LAYERS.historicLine === "string");
    assert.match(source, /id: OC_LAYERS\.historicLine, type: "line", source: OC_SOURCES\.areas, filter: HISTORIC/);
    assert.match(source, /id: OC_LAYERS\.areaLine, type: "line", source: OC_SOURCES\.areas, filter: NOT_HISTORIC/);
    assert.equal(oc.FORMER_RING, runtime.match(/const POSSIBLE_RING_COLOUR = "(#[0-9a-f]{6})"/)[1]);
    assert.equal(oc.FORMER_HALO, runtime.match(/const POSSIBLE_HALO_COLOUR = "(#[0-9a-f]{6})"/)[1]);
    const card = oc.caseCardHtml(hist);
    assert.match(card, /Worship here in the past, not yet checked/);
    assert.match(card, /oc-swatch oc-historic/);
    assert.doesNotMatch(oc.caseCardHtml(oc.sanitiseCase(areaCase)), /in the past|oc-historic/);
    assert.match(oc.areaListHtml(hg, [hist]), /Worship here in the past/);
    checks += 17;
  }

  console.log(`open cases: ${checks} checks passed`);
})().catch((err) => { console.error(err); process.exit(1); });
