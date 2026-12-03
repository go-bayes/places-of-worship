// search words that stay on this device: a query made only of tradition,
// denomination and place-of-worship words filters the map and is never sent
// to an address service; any other word makes it an address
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
const taxonomy = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "..", "..", "schemas", "denomination-taxonomy.json"), "utf8"));
const sandbox = { taxonomy };
vm.createContext(sandbox);
vm.runInContext([
  "countLabels", "KNOWN_RELIGIONS", "CHRISTIAN_BUCKET_CODES", "OTHER_TRADITION_NAMES", "OTHER_TRADITION_SPELLINGS",
  "RELIGION_TAG_TABLE", "NOT_A_TRADITION", "SEARCH_VENUE_WORDS", "SEARCH_RELIGION_WORDS", "SEARCH_MIN_CHARS"
].map(constant).join("") +
  "let searchVocab = null;\nlet searchTaxonomy = taxonomy;\nlet religionTags = null;\nlet christianBuckets = null;\n" +
  ["searchWordsFold", "searchWordTokens", "searchVocabulary", "searchSingular", "searchWordsTarget",
    "pageSearchVocabulary", "searchFilterTarget", "religionTagKey", "religionTagMap"].map(lift).join("") +
  // the page's buckets, as the taxonomy loader makes them
  `religionTags = religionTagMap(taxonomy, KNOWN_RELIGIONS);
  christianBuckets = CHRISTIAN_BUCKET_CODES.map((code) => {
    const entry = taxonomy.denominations.find((d) => d.code === code);
    const en = entry.labels.find((l) => l.lang === "en");
    return { code, label: en.label.replace(/ *[(].*[)]$/, ""), aliases: (entry.osm_aliases || []).map((a) => a.toLowerCase()) };
  });
  this.target = (query, prefix) => JSON.stringify(searchFilterTarget(query, { prefix }));
  this.fold = (text) => searchWordsFold(text);`, sandbox);
const target = (query, prefix = false) => JSON.parse(sandbox.target(query, prefix));
let checks = 0;

// folding: accents, apostrophes and macrons go
assert.equal(sandbox.fold("Bahá'í"), "bahai");
assert.equal(sandbox.fold("Baha’i"), "bahai");
assert.equal(sandbox.fold("Māori"), "maori");
checks += 3;

// the words the map was sending while they were typed now stay here
const local = {
  "Bahai": { kind: "other", key: "bahai" },
  "Baha'i": { kind: "other", key: "bahai" },
  "Bahá'í": { kind: "other", key: "bahai" },
  "Maori": { kind: "other", key: "maori" },
  "Quaker": { kind: "other-christian" },
  "Quakers": { kind: "other-christian" },
  "temple": { kind: "all" },
  "Hindu temple": { kind: "religion", key: "hindu" },
  "Catholic church": { kind: "bucket", code: "christian.catholic" },
  "Shinto shrine": { kind: "religion", key: "shinto" },
  "mosque": { kind: "religion", key: "muslim" },
  "Mosques": { kind: "religion", key: "muslim" },
  "churches": { kind: "religion", key: "christian" },
  "Anglican": { kind: "bucket", code: "christian.anglican" },
  "Anglican cathedral": { kind: "bucket", code: "christian.anglican" },
  "Hindu": { kind: "religion", key: "hindu" },
  "Islamic": { kind: "religion", key: "muslim" },
  "synagogue": { kind: "religion", key: "jewish" },
  "Orthodox synagogue": { kind: "religion", key: "jewish" },
  "Greek Orthodox church": { kind: "bucket", code: "christian.orthodox" },
  "Church of Christ": { kind: "other-christian" },
  "Church of the Nazarene": { kind: "other-christian" },
  "Latter-day Saints": { kind: "bucket", code: "christian.latter_day_saints" },
  "Jehovah's Witnesses": { kind: "other-christian" },
  "gurdwara": { kind: "religion", key: "sikh" },
  "Sikh gurdwara": { kind: "religion", key: "sikh" },
  "Sunni mosque": { kind: "religion", key: "muslim" },
  "Buddhist temple": { kind: "religion", key: "buddhist" },
  "places of worship": { kind: "all" },
  "Ratana": { kind: "other", key: "maori" },
  "chapel": { kind: "all" },
  // a word several traditions use matches across them, never one
  "monastery": { kind: "all" },
  "meeting house": { kind: "all" },
  "shrine": { kind: "all" },
  "Buddhist monastery": { kind: "religion", key: "buddhist" },
  "Catholic monastery": { kind: "bucket", code: "christian.catholic" },
  "Methodist chapel": { kind: "bucket", code: "christian.methodist" }
};
for (const [query, want] of Object.entries(local)) {
  const got = target(query);
  assert.ok(got, `${query}: read on this device`);
  for (const [k, v] of Object.entries(want)) assert.equal(got[k], v, `${query}: ${k}`);
  checks += 1;
}
// while typing, the start of a known word, or a short word after one, stays
// here too
for (const query of ["Bah", "Qua", "Hindu tem", "Catholic chu", "Catholic c", "Shinto s", "tem", "Latter day sa"]) {
  assert.ok(target(query, true), `${query}: held on this device while typed`);
  checks += 1;
}
// a word that is not one of these makes an address
for (const query of ["Church Street", "Church St", "Christchurch", "Temple Street", "Kilbirnie", "Mosque Road", "Te Aro", "Saint Mary's church", ""]) {
  assert.equal(target(query), null, `${query}: an address`);
  checks += 1;
}
for (const query of ["Church Str", "Islan", "Kilb"]) {
  assert.equal(target(query, true), null, `${query}: an address while typed`);
  checks += 1;
}

console.log(`search-words.test.cjs ok (${checks} checks)`);
