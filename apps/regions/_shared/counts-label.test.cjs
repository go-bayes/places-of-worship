// behavioural checks of shared-runtime functions, lifted from the source
// (PR #181 review round 2). 1. the counts are a total only when every tile
// the places source is drawing is unsampled (z8 or above): at camera zoom 8 or
// more, a sampled z6 or z7 parent retained while the z8 tile loads or fails
// must still read "shown at this zoom". 2. a malformed #f= (%ZZ) is an absent
// parameter and does not throw. 3. the summary of traditions in view says
// every state in words, and 4. the onboarding copy keeps two sentences and up
// to three bullets on the card (ui suggestions items 1 and 3, 2026-11-03).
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

// the names and spellings of traditions outside the palette, lifted whole
const otherTraditionBlock = runtime.slice(runtime.indexOf("const OTHER_TRADITION_NAMES"), runtime.indexOf("let religionTags = null;"));
assert.ok(otherTraditionBlock.includes("function otherTraditionKey("), "the other-tradition helpers sit together");

// counts label
{
  const context = vm.createContext({ SAMPLED_BELOW_ZOOM: 8 });
  vm.runInContext(`${lift("function placesCountsSampled(")}\nthis.placesCountsSampled = placesCountsSampled;`, context);
  const { placesCountsSampled } = context;
  assert.equal(placesCountsSampled(7.9, [8, 8]), true, "below zoom 8 is sampled whatever the tiles");
  assert.equal(placesCountsSampled(8.2, [8, 8, 9]), false, "all unsampled tiles read as a total");
  assert.equal(placesCountsSampled(8.2, [7, 8]), true, "a retained z7 parent keeps the sample label");
  assert.equal(placesCountsSampled(8.2, [6]), true, "z8 delayed: only a z6 parent is drawn");
  assert.equal(placesCountsSampled(8.2, []), true, "nothing drawn is not a total");
  assert.equal(placesCountsSampled(8.2, null), true, "unreachable source cache is not a total");

  // the lookup reads the drawn tiles of the places source and fails safe
  const drawn = (zs) => ({ style: { sourceCaches: { places: { getVisibleCoordinates: () => zs.map((z) => ({ canonical: { z } })) } } } });
  const withMap = (map) => {
    const ctx = vm.createContext({ SOURCES: { places: "places" }, map });
    vm.runInContext(`${lift("function drawnPlacesTileZooms(")}\nthis.f = drawnPlacesTileZooms;`, ctx);
    return ctx.f();
  };
  assert.deepEqual(Array.from(withMap(drawn([7, 8]))), [7, 8]);
  assert.equal(withMap({ style: { sourceCaches: {} } }), null, "no places cache");
  assert.equal(withMap({}), null, "no style");
  assert.equal(withMap({ style: { sourceCaches: { places: { getVisibleCoordinates() { throw new Error("x"); } } } } }), null);

  // the label follows the delayed or failed z8 sequence end to end
  const sequence = [[7.9, [7]], [8.2, [7]], [8.2, [7, 8]], [8.2, [8, 8]]].map(([z, t]) => placesCountsSampled(z, t));
  assert.deepEqual(sequence, [true, true, true, false]);
}
// updateCounts uses the drawn tiles, and a settling map refreshes the counts
assert.match(runtime, /placesCountsSampled\(zoom, drawnPlacesTileZooms\(\)\)/);
assert.match(runtime, /event\.sourceId === SOURCES\.places && event\.tile\) scheduleCountsRefresh\(\)/);
assert.match(runtime, /map\.on\("idle", scheduleCountsRefresh\);/);

// malformed fragment
{
  const run = (hash) => {
    const context = vm.createContext({ location: { hash } });
    vm.runInContext(`${lift("function readHashParam(")}\nthis.f = readHashParam;`, context);
    return context.f("f");
  };
  assert.equal(run("#f=muslim,catholic"), "muslim,catholic");
  assert.equal(run("#6.5/52/5&f=%E2%80%A2"), "•");
  assert.equal(run("#f=%ZZ"), null, "malformed escape is an absent parameter");
  assert.equal(run("#f=%E0%A4%A"), null, "truncated escape is an absent parameter");
  assert.equal(run("#6.5/52/5"), null);
  assert.equal(run("#f=%ZZ&d=x"), null);
}

// the summary of traditions in view: the collapsed line, the traditions
// with none mapped, the tally of rendered places and the pill's name
{
  const context = vm.createContext({ countsUserEnabled: false });
  vm.runInContext(
    `${otherTraditionBlock}\n${lift("function summaryCollapsedText(")}\n${lift("function summaryLeadText(")}\n${lift("function noneMappedLine(")}\n${lift("function traditionTally(")}\n${lift("function countsToggleName(")}\n${lift("function summaryRows(")}\n${lift("function tagWords(")}\n` +
    "this.text = summaryCollapsedText; this.lead = summaryLeadText; this.none = noneMappedLine; this.tally = traditionTally; this.name = countsToggleName; this.rows = summaryRows;",
    context
  );
  // every state in words, never a zero that stands for "not loaded"
  assert.equal(context.text({ state: "loading" }), "Loading…");
  assert.equal(context.text({ state: "unavailable" }), "Counts unavailable");
  assert.equal(context.text({ state: "zoom" }), "Zoom in to count places");
  assert.equal(context.text({ state: "off" }), "Place dots are off");
  assert.equal(context.text({ state: "ready", total: 0, traditions: 0 }), "No mapped places in view");
  assert.equal(context.text({ state: "ready", total: 212, traditions: 6 }), "212 mapped places · 6 traditions");
  assert.equal(context.text({ state: "ready", total: 1, traditions: 1 }), "1 mapped place · 1 tradition");
  assert.equal(context.text({ state: "ready", total: 3159, traditions: 2, sampled: true }), "3,159 places (sample) · 2 traditions", "a sample says so beside the number");
  assert.equal(context.text({ state: "ready", total: 40, traditions: 2, partial: true }), "40 places so far, still loading", "a count while tiles arrive is partial");
  assert.equal(context.text({ state: "ready", total: 0, partial: true }), "Counting places…");
  assert.equal(context.text({ state: "ready", total: 212, traditions: 6, focus: { word: "Muslim", count: 6 } }), "Showing Muslim: 6 of 212", "the pill reflects one tradition shown alone");
  // a phone's pill names the leading traditions
  const leadLabels = [{ key: "christian", label: "Christian" }, { key: "muslim", label: "Muslim" }, { key: "hindu", label: "Hindu" }, { key: "unknown", label: "Other" }];
  const mostly = { state: "ready", total: 212, traditions: 3, counts: { christian: 200, muslim: 6, hindu: 2, unknown: 4 }, labels: leadLabels };
  assert.equal(context.text(mostly, { lead: true }), "212 places · mostly Christian, 6 Muslim");
  assert.equal(context.lead({ total: 71, counts: { christian: 40, hindu: 31 }, labels: leadLabels }), "40 Christian, 31 Hindu", "under two thirds: the two largest with counts");
  assert.equal(context.lead({ total: 0, counts: {}, labels: leadLabels }), "");
  assert.equal(context.text({ state: "ready", total: 4, traditions: 0 }), "4 mapped places", "places of no recorded tradition count no tradition");
  const labels = ["christian", "muslim", "sikh", "unknown"].map((key) => ({ key, label: key[0].toUpperCase() + key.slice(1) }));
  assert.equal(context.none({ christian: 3, muslim: 0, sikh: 0, unknown: 2 }, labels), "None mapped in view: Muslim, Sikh");
  assert.equal(context.none({ christian: 3, muslim: 1, sikh: 1, unknown: 0 }, labels), "", "every tradition present: no line");
  // one count per openstreetmap object, n for a thinned dot, others gathered
  const known = ["christian", "muslim"];
  const t = context.tally([
    { properties: { osm_type: "way", osm_id: 1, religion: "christian" } },
    { properties: { osm_type: "way", osm_id: 1, religion: "christian" } },
    { properties: { religion: "muslim", n: 3 } },
    { properties: { osm_type: "node", osm_id: 2, religion: "bahai" } },
    { properties: { osm_type: "node", osm_id: 3, religion: "Bahai" } },
    { properties: { osm_type: "node", osm_id: 4 } }
  ], known);
  assert.equal(t.total, 7, "a repeated object counts once; a dot of three counts three");
  assert.equal(t.counts.christian, 1);
  assert.equal(t.counts.muslim, 3);
  assert.equal(t.counts.unknown, 3, "other religions and none recorded share the dots' grey");
  assert.equal(t.traditions, 3, "christian, muslim and bahai; no recorded religion is no tradition");
  assert.deepEqual([...t.others], ["bahai"]);
  assert.equal(t.otherCounts.bahai, 2, "each other tradition keeps its own count");
  assert.equal(t.unrecorded, 1, "places with no tradition recorded are counted apart");
  // the panel's rows: named traditions, then "Other traditions (n)" naming
  // each, then "Tradition not recorded"; the pill's count matches the names
  const rowLabels = [{ key: "christian", label: "Christian", color: "#e11d48" }, { key: "muslim", label: "Muslim", color: "#16a34a" }, { key: "unknown", label: "Other", color: "#9ca3af" }];
  const rows = context.rows(t, rowLabels);
  assert.deepEqual([...rows.map((r) => r.word)], ["Muslim", "Christian", "Other traditions (1)", "Tradition not recorded"]);
  assert.deepEqual([...rows[2].names.map((o) => `${o.word} ${o.count}`)], ["Bahá'í 2"], "a tradition with a name of its own reads by that name");
  const named = rows.filter((r) => r.key !== "unrecorded").reduce((n, r) => n + (r.names ? r.names.length : 1), 0);
  assert.equal(named, t.traditions, "the pill counts the traditions the panel names");
  // a tag that names no tradition of its own is counted as an other tag, and
  // the pill counts named traditions only
  const tagged = context.tally([
    { properties: { osm_type: "node", osm_id: 1, religion: "christian" } },
    { properties: { osm_type: "node", osm_id: 2, religion: "maori" } },
    { properties: { osm_type: "node", osm_id: 3, religion: "mystery_rite" } },
    { properties: { osm_type: "node", osm_id: 4, religion: "Baha'i" } }
  ], known);
  assert.equal(tagged.traditions, 3, "christian, Māori and Bahá'í are named traditions");
  assert.equal(tagged.otherTags, 1, "an unnamed tag is an other tag");
  assert.equal(tagged.otherCounts.bahai, 1, "Baha'i folds into bahai");
  const taggedRows = context.rows(tagged, rowLabels);
  assert.deepEqual([...taggedRows.find((r) => r.key === "other").names.map((o) => `${o.word}|${o.named}`)], ["Bahá'í|true", "Māori|true", "Mystery rite|false"]);
  assert.equal(context.text({ state: "ready", total: 17, traditions: 6, otherTags: 11 }), "17 mapped places · 6 traditions · 11 other tags");
  assert.equal(context.text({ state: "ready", total: 40, traditions: 2, coverage: "partial" }), "Partial coverage · 40 places loaded", "some tiles failed: the pill says so");
  assert.equal(context.name("212 mapped places · 6 traditions"), "Show the summary of mapped places: 212 mapped places · 6 traditions");
  context.countsUserEnabled = true;
  assert.match(context.name("Loading…"), /^Hide the summary/);
}

// the onboarding card leads with two sentences of its intro and up to
// three bullets; the rest folds into Source notes (ui suggestions item 1)
{
  const context = vm.createContext({});
  vm.runInContext(
    `const ONBOARD_LEAD_SENTENCES = 2;\nconst ONBOARD_OPEN_BULLETS = 3;\n${lift("function onboardCopy(")}\nthis.copy = onboardCopy;`,
    context
  );
  const short = context.copy({ intro: "One. Two.", bullets: ["a", "b", "c"] });
  assert.equal(short.lead, "One. Two.");
  assert.equal(short.notesIntro, "");
  assert.deepEqual([...short.openBullets], ["a", "b", "c"]);
  assert.equal(short.notesBullets.length, 0, "three bullets stay on the card");
  const long = context.copy({ intro: "Church of Sweden data, 1972–2025. It is a register. See <strong>notes</strong>.", bullets: ["1", "2", "3", "4"] });
  assert.equal(long.lead, "Church of Sweden data, 1972–2025. It is a register.");
  assert.equal(long.notesIntro, "See <strong>notes</strong>.");
  assert.equal(long.openBullets.length, 0, "a fourth bullet moves the list into the notes");
  assert.deepEqual([...long.notesBullets], ["1", "2", "3", "4"]);
  // abbreviations followed by a lower-case word do not end a sentence
  assert.equal(context.copy({ intro: "Data from e.g. the census. Second. Third." }).lead, "Data from e.g. the census. Second.");
  assert.equal(context.copy(null).lead, "");
}
// tag values that name no tradition go under "Tradition not recorded", and
// another spelling of a listed tradition folds into it, from the taxonomy's
// religion aliases and the runtime's own table
{
  const context = vm.createContext({});
  const tableStart = runtime.indexOf("const RELIGION_TAG_TABLE = ");
  const tables = runtime.slice(tableStart, runtime.indexOf("\n}\n", runtime.indexOf("function religionTagMap(")) + 2);
  vm.runInContext(`${otherTraditionBlock}\n${tables}\n${lift("function traditionTally(")}\n${lift("function summaryRows(")}\n${lift("function tagWords(")}\nthis.map = religionTagMap; this.tally = traditionTally; this.rows = summaryRows;`, context);
  const taxonomy = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "..", "..", "schemas", "denomination-taxonomy.json"), "utf8"));
  const known = ["christian", "muslim", "hindu", "buddhist", "jewish", "sikh", "shinto", "taoist"];
  const tags = context.map(taxonomy, known);
  assert.equal(tags.get("islam"), "muslim", "a taxonomy alias");
  assert.equal(tags.get("islamic"), "muslim", "the table covers a spelling the taxonomy lacks");
  assert.equal(tags.get("place_of_worship"), "", "a value that names no tradition");
  assert.equal(tags.has("bahai"), false, "a tradition outside the palette stays itself");
  const feature = (id, religion) => ({ properties: { osm_type: "node", osm_id: id, religion } });
  const t = context.tally([
    feature(1, "muslim"), feature(2, "Islamic"), feature(3, "None"), feature(4, "Other"),
    feature(5, "place_of_worship"), feature(6, "Place of worship"), feature(7, "religious"), feature(8, "bahai"), feature(9, "")
  ], known, tags);
  assert.equal(t.counts.muslim, 2, "Islamic counts as Muslim");
  assert.equal(t.unrecorded, 6, "none, other, place of worship and religious are not recorded");
  assert.deepEqual([...t.others], ["bahai"], "only a named tradition is another tradition");
  assert.equal(t.traditions, 2);
  const rows = context.rows(t, known.map((key) => ({ key, label: key, color: "#000" })).concat([{ key: "unknown", label: "Other", color: "#999" }]));
  assert.deepEqual(rows.map((r) => r.word), ["muslim", "Other traditions (1)", "Tradition not recorded"]);
  assert.deepEqual(context.tally([feature(1, "islamic")], known).others.length, 1, "without the map the tally leaves a tag as it is");
}
console.log("counts-label.test.cjs ok");
