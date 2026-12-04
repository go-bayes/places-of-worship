// search that sends nothing until asked: while typing, suggestions come from
// this device (traditions, loaded places, the page's cities, the countries),
// the last row looks the text up as an address, and the address service is
// called only for a lookup, Enter on text that is not a tradition word, or
// with the visitor's own switch on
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
vm.runInContext(["ADDRESS_SERVICE", "SEARCH_NOTE_LOCAL", "SEARCH_NOTE_SUGGEST", "SEARCH_MIN_CHARS", "SEARCH_LIMIT"].map(constant).join("") +
  ["searchFold", "fuzzyFold", "editDistance", "nearMiss", "cityCandidates", "countryCandidates", "haversineMetres", "lookupCandidate", "cityLedCandidates", "localSearchCandidates", "searchNoteText"].map(lift).join("") +
  "this.json = (fn, ...args) => JSON.stringify(this[fn](...args));", sandbox);
const call = (fn, ...args) => JSON.parse(vm.runInContext(`json(${JSON.stringify(fn)}, ...${JSON.stringify(args)})`, sandbox));
let checks = 0;

const cities = [
  { label: "Wellington", coords: [174.7762, -41.2865], zoom: 10 },
  { label: "LA", aliases: ["Los Angeles"], coords: [-118.2437, 34.0522], zoom: 9 },
  { label: "Buenos Aires", shortLabel: "BA", coords: [-58.38, -34.6], zoom: 10 }
];
const countries = [
  { code: "nz", name: "New Zealand", bbox: [166, -47.5, -176, -34] },
  { code: "nl", name: "Netherlands", bbox: [3.3, 50.7, 7.2, 53.6] },
  { code: "pg", name: "Papua New Guinea", bbox: [140.8, -11.7, 156, -1.3] }
];
// cities by name or other name, countries by name or a word of it
assert.deepEqual(call("cityCandidates", "well", cities).map((c) => c.label), ["Wellington"]);
assert.deepEqual(call("cityCandidates", "los ang", cities).map((c) => c.label), ["LA"]);
assert.equal(call("cityCandidates", "we", cities).length, 0, "two letters wait for a third");
assert.deepEqual(call("countryCandidates", "new", countries).map((c) => c.label), ["New Zealand", "Papua New Guinea"]);
assert.equal(call("countryCandidates", "netherl", countries)[0].kind, "country");
checks += 5;

// the lookup row is always last, and names the service it sends to
const local = call("localSearchCandidates", {
  filter: { kind: "filter", label: "Show Muslim places only" },
  places: [{ kind: "place", label: "Kilbirnie Mosque" }],
  cities: [], countries: []
}, "Mosque Road");
assert.equal(local[0].kind, "filter", "a tradition word still offers its filter");
assert.equal(local[local.length - 1].kind, "lookup", "and the address row beneath it");
assert.equal(local[local.length - 1].label, "Look up “Mosque Road” as an address");
assert.equal(local[local.length - 1].detail, "Sends this text to Photon");
assert.equal(call("localSearchCandidates", { places: [], cities: [], countries: [] }, "Kilbirnie").length, 1, "with nothing local, the lookup row alone");
const many = call("localSearchCandidates", { places: Array.from({ length: 9 }, (_, i) => ({ kind: "place", label: `P${i}` })), cities: [{ kind: "address", label: "C" }], countries: [] }, "p");
assert.equal(many.length, 6, "five suggestions and the lookup row");
assert.ok(many.some((c) => c.label === "C"), "a city keeps its place among many places");
checks += 7;

// a city found on this device leads, the lookup row after it as the other way
const portVila = { kind: "address", label: "Port Vila", detail: "City", coords: [168.3219, -17.7404] };
const led = call("localSearchCandidates", { places: [{ kind: "place", label: "Port Vila Mosque" }], cities: [portVila], countries: [] }, "port vila");
assert.equal(led[0].label, "Port Vila");
assert.equal(led[led.length - 1].label, "Or look up “port vila” as an address");
assert.equal(led[led.length - 1].detail, "Sends this text to Photon", "its disclosure stays with it");
// a part word: the city before the tradition's filter; the whole word: the filter first
const part = call("localSearchCandidates", { filter: { kind: "filter", label: "Show Christian places only" }, places: [], cities: [{ kind: "address", label: "Christchurch" }], countries: [], filterLeads: false }, "christ");
assert.deepEqual(part.map((c) => c.kind), ["address", "filter", "lookup"]);
const whole = call("localSearchCandidates", { filter: { kind: "filter", label: "Show Christian places only" }, places: [], cities: [{ kind: "address", label: "Christchurch" }], countries: [] }, "christian");
assert.equal(whole[0].kind, "filter");
// with address suggestions on, the service's own match for the same city goes
const remote = call("cityLedCandidates", [portVila], [{ kind: "address", label: "Port Vila", coords: [168.32, -17.74] }, { kind: "address", label: "Port Vila Wharf", coords: [168.31, -17.75] }, { kind: "address", label: "Port Moresby", coords: [147.18, -9.44] }]);
assert.deepEqual(remote.map((c) => c.label), ["Port Vila", "Port Vila Wharf", "Port Moresby"]);
checks += 7;

// the line under the field says what happens, in one sentence for each state
assert.match(call("searchNoteText", false), /^Suggestions come from this device; your text and the map's rough centre go to the Photon address service .* only when you choose “Look up as an address” or press Enter\.$/);
assert.match(call("searchNoteText", true), /^Address suggestions are on: what you type goes to the Photon address service as you type/);
checks += 2;

// the source: typing sends nothing unless the switch is on, a tradition word
// never, Enter on a tradition word filters, a lookup marks the switch offered
{
  const body = lift("searchCandidates");
  assert.match(body, /if \(opts\.submit && filter\) return \{ candidates: \[filter\], unreachable: false \};/);
  assert.match(body, /if \(!opts\.submit && !opts\.lookup && \(filter \|\| !addressSuggestOn\(\)\)\) \{\n\s*return \{ candidates: localSearchCandidates\(local, query\), unreachable: false \};/);
  assert.ok(body.indexOf("localSearchCandidates(local, query)") < body.indexOf("photonLookup(query, opts.signal)"), "the local return comes before any lookup");
  assert.match(body, /storeFlag\(SEARCH_LOOKED_UP_KEY, true\)/);
  const attach = lift("attachSuggestions");
  assert.match(attach, /if \(enterChoosesFirst && options\.length && shownFor === query\)/, "Enter takes an earlier match only where a list asks for it");
  assert.match(attach, /input\.addEventListener\("input", \(\) => \{\n\s*if \(active >= 0\) mark\(-1\);/, "editing clears a marked suggestion");
  assert.match(source, /enterChoosesFirst: false/);
  assert.match(source, /const SEARCH_ADDRESSES_KEY = "pow-search-suggest-addresses";/);
  assert.match(lift("addressSuggestOn"), /storedFlag\(SEARCH_ADDRESSES_KEY\)/, "off unless the visitor switched it on");
  checks += 9;
}

// the note under "Show every place of worship" fits the word typed
{
  const note = vm.runInNewContext(`(${lift("venueWordNote")})`);
  assert.equal(note("monastery"), "Monasteries are drawn under their own tradition");
  assert.equal(note("chapel"), "Chapels are drawn under their own tradition");
  assert.equal(note("meeting house"), "Meeting houses are drawn under their own tradition");
  assert.equal(note("Temple"), "Temples are drawn under their own tradition");
  assert.equal(note("place of worship"), "Each place is drawn under its own tradition");
  assert.doesNotMatch(note("chapel"), /Temples/);
  checks += 6;
}
console.log(`search-local.test.cjs ok (${checks} checks)`);
