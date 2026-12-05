// a name in another script carries its english name under it, marked as
// english, in the list of places and the search suggestions; a card is a
// non-modal dialog named by its title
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
const sandbox = {
  SEARCH_MIN_CHARS: 3,
  UNNAMED_PLACE: "Unnamed place",
  countLabels: [{ key: "buddhist", label: "Buddhist" }],
  traditionWords: (r) => (r === "buddhist" ? "Buddhist" : "Not recorded")
};
vm.createContext(sandbox);
vm.runInContext(["searchFold", "fuzzyFold", "editDistance", "nearMiss", "placeTitles", "placeDisplayName", "placeNameCandidates", "labelCard"].map(lift).join("\n") +
  "\nlet cardTitleCount = 0;\nthis.api = { placeNameCandidates, labelCard };", sandbox);
const { api } = sandbox;
let checks = 0;

const sensoji = { key: "node/1", coords: [139.7967, 35.7148], props: { name: "浅草寺", "name:en": "Sensō-ji", religion: "buddhist" } };
const plain = { key: "node/2", coords: [139.7, 35.7], props: { name: "Senso Hall", religion: "buddhist" } };
const found = JSON.parse(JSON.stringify(api.placeNameCandidates("senso", [sensoji, plain], null, () => 0, 5)));
assert.equal(found[0].label, "浅草寺", "the name its community writes leads");
assert.equal(found[0].labelEn, "Sensō-ji", "the english name goes with it");
assert.equal(found[1].labelEn, "", "a place with one name has no second line");
checks += 3;
// one kanji is a word: "寺" (temple) finds 浅草寺, two latin letters find nothing
assert.equal(api.placeNameCandidates("寺", [sensoji, plain], null, () => 0, 5).length, 1);
assert.equal(api.placeNameCandidates("se", [sensoji, plain], null, () => 0, 5).length, 0);
checks += 2;

// the markup marks the english line as english, in both places
assert.match(source, /<span class="suggest-en" lang="en" dir="ltr">\$\{escText\(option\.labelEn\)\}<\/span>/);
assert.match(source, /<span class="place-row-en" lang="en" dir="ltr">\$\{escText\(placeTitles\(p\)\.subtitle\)\}<\/span>/);
checks += 2;

// a card names itself by its title
{
  const attrs = {};
  const title = { id: "" };
  const el = { querySelector: (sel) => (sel === ".popup-title" ? title : null), setAttribute: (k, v) => { attrs[k] = v; } };
  api.labelCard({ getElement: () => el });
  assert.equal(attrs.role, "dialog");
  assert.equal(attrs["aria-modal"], "false");
  assert.equal(attrs["aria-labelledby"], title.id);
  assert.match(title.id, /^card-title-\d+$/);
  const bare = {};
  api.labelCard({ getElement: () => ({ querySelector: () => null, setAttribute: (k, v) => { bare[k] = v; } }) });
  assert.equal(bare["aria-label"], "Place card");
  checks += 5;
}
assert.match(lift("trackPlacePopup"), /labelCard\(popup\);/, "every card the map tracks is labelled");
checks += 1;
console.log(`place-names-en.test.cjs ok (${checks} checks)`);
