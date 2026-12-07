// round 5, lane b (b1): a name a person typed never goes out on the rules.
// the screens catch the verifier's five forms and the panel's four names; a
// typed name keeps a change out of lane 1; the public row publishes a name
// only once it was confirmed, or when it is an import source's own name
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { registerHooks } from "node:module";
import test from "node:test";
import { fileURLToPath } from "node:url";

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith(".") && !existsSync(fileURLToPath(new URL(specifier, context.parentURL)))) {
      const candidate = new URL(`${specifier}.ts`, context.parentURL);
      if (existsSync(fileURLToPath(candidate))) return nextResolve(candidate.href, context);
    }
    return nextResolve(specifier, context);
  },
});
const { nameScreen, rulesLabelScreen, typedNames, namesHash, namesConfirmed, laneWithNames } = await import("./placeNames.ts");
const { runChecks, laneAfter, holdsPersonalDetail } = await import("./placeChangeChecks.ts");
const { publicRow } = await import("./placeChangePublic.ts");

// the round-4 verifier's five forms and the fable seat's four names
export const BAD_NAMES = [
  "oh two one, five five five, oh one nine nine",
  "Prayer group at the Tane family's house, 23 Rimu Road, Karori",
  "https://example.org/contact/warden@example.org",
  "rang Mrs Tane at home on 021-555-0188, she lives at 23 Rimu Road",
  "Rev. J. Tane, mob. oh two seven 555 0123, 31 Rimu Rd",
  "Tane family home church, 23 Rimu Road",
  "St Mary (ring Hemi 021 5550 199)",
  "Mrs Tane's garage chapel, 5 Kowhai St",
  "Gospel Hall c/- J. Smith",
];
const GOOD_NAMES = ["St Mary's Anglican Church", "Te Hāhi o te Wairua Tapu", "St Paul's Cathedral 1865", "Kingdom Hall of Jehovah's Witnesses", "Ōtautahi Mosque", "Seventh-day Adventist Church", "One Tree Hill Methodist", "Three Kings Church", "Wesley Church, Taranaki Street", "St Peter's on Willis"];

test("b1: the name screens (with c8's general screen) catch every one of the nine forms, and pass ordinary church names", () => {
  for (const name of BAD_NAMES) assert.ok(nameScreen(name) || holdsPersonalDetail(name), name);
  for (const name of GOOD_NAMES) assert.equal(nameScreen(name), null, name);
});

test("b1: each of the nine forms as a new place's label or a proposed name sends the change to lane 3 (c8 flag)", () => {
  for (const name of BAD_NAMES) {
    for (const input of [
      { authorKind: "ra", isNewPlace: true, placeLabel: name, proposal: [{ facet: "tradition", value: "christian", reason: "the noticeboard says so" }] },
      { authorKind: "ra", isNewPlace: false, proposal: [{ facet: "name", value: name, reason: "the noticeboard says so" }] },
      { authorKind: "import", isNewPlace: true, placeLabel: name, proposal: [{ facet: "tradition", value: "christian", reason: "the source lists it" }], sourceClaim: { release: "r", licence: "CC BY 4.0", attribution: "a", verbatim: { name } } },
    ]) {
      const checks = runChecks({ basis: "visited", location: null, countryCode: "NZ", nearbyOpen: 0, nearbyKnown: [], ...input }, Date.UTC(2026, 11, 7));
      assert.equal(checks.find((c) => c.check === "C8").result, "flag", name);
      assert.equal(laneAfter(checks), 3, name);
    }
  }
});

test("b1: a typed name is a new place's label or a proposed name; an import's own source name and an existing place's label are not", () => {
  assert.deepEqual(typedNames({ isNew: true, authorKind: "ra", placeLabel: "St Aidan's", proposal: [{ facet: "name", value: "St Aidan's Church" }] }), ["St Aidan's", "St Aidan's Church"]);
  assert.deepEqual(typedNames({ isNew: false, authorKind: "ra", placeLabel: "St Aidan's", proposal: [{ facet: "tradition", value: "christian" }] }), []);
  assert.deepEqual(typedNames({ isNew: true, authorKind: "import", placeLabel: "Synthetic Chapel", proposal: [], sourceClaim: { verbatim: { name: "Synthetic Chapel" } } }), []);
  assert.deepEqual(typedNames({ isNew: true, authorKind: "import", placeLabel: "Synthetic Chapel (edited)", proposal: [], sourceClaim: { verbatim: { name: "Synthetic Chapel" } } }), ["Synthetic Chapel (edited)"]);
  // an ra cannot make a label "the source's own" by writing a claim
  assert.deepEqual(typedNames({ isNew: true, authorKind: "ra", placeLabel: "X", proposal: [], sourceClaim: { verbatim: { name: "X" } } }), ["X"]);
  assert.equal(laneWithNames(1, ["X"]), 2);
  assert.equal(laneWithNames(3, ["X"]), 3);
  assert.equal(laneWithNames(1, []), 1);
});

test("b1: the public row publishes a new place's label and a name only when confirmed (or the source's own), outside lane 3, and screened", () => {
  const row = (over = {}) => ({
    change_serial: 10001, place_key: "change:10001", base_version: "v0", content_hash: "h", author: "contributor-aaaaaa", author_kind: "ra",
    place_label: "St Aidan's", proposal: [{ facet: "name", value: "St Aidan's Church", reason: "r" }, { facet: "tradition", value: "christian", reason: "r" }],
    checklist: [], lane: 2, state: "released", review_state: "reviewed", decision: null, release: null, events: [], created_at: 1, ...over,
  });
  const names = (r) => [r.place_label, ...r.proposal.filter((p) => p.facet === "name").map((p) => p.value)];
  assert.deepEqual(names(publicRow(row())), [null], "unconfirmed: nothing");
  assert.deepEqual(names(publicRow(row({ names_cleared: true, new_place: true }))), ["St Aidan's", "St Aidan's Church"]);
  assert.deepEqual(names(publicRow(row({ names_cleared: true, new_place: true, lane: 3 }))), [null]);
  assert.deepEqual(names(publicRow(row({ names_cleared: true, new_place: false }))), [null, "St Aidan's Church"], "an existing place's label is never published");
  for (const bad of BAD_NAMES) {
    const out = publicRow(row({ names_cleared: true, new_place: true, place_label: bad, proposal: [{ facet: "name", value: bad, reason: "r" }] }));
    assert.equal(JSON.stringify(out).includes(bad), false, bad);
  }
});

test("b1: a confirmation holds only for the names it was given", () => {
  const row = { place_key: "change:10002", change_serial: 10002, author_kind: "ra", place_label: "St Aidan's", proposal: [] };
  assert.equal(namesConfirmed(row), false);
  assert.equal(namesConfirmed({ ...row, name_confirmed: { names_hash: namesHash(["St Aidan's"]) } }), true);
  assert.equal(namesConfirmed({ ...row, name_confirmed: { names_hash: namesHash(["St Aidan"]) } }), false);
  assert.equal(namesConfirmed({ ...row, place_label: undefined }), true);
});

// round 5 repair: an import's label goes out on the rules only when it is the
// source's own name and passes the rules-label screen; the verifier's ten forms
// (any script) are names a reviewer confirms (lane 2) or, for a personal
// detail, lane 3; ordinary church names, a saint's possessive included, pass
const VERIFIER_TEN = [
  "Bible study with Aroha Ngata",
  "Worship at the Ngata residence on Rimu Road, Karori",
  "Prayer meeting at twenty-three Rimu Road",
  "Hope Chapel ０２１ ５５５ ０１９９",
  "Grace Fellowship facebook.com/hemi.tane.5",
  "Sunday worship in the Tanes' sitting room",
  "Hope Chapel, hemi dot tane at gmail dot com",
  "Masjid room ٠٢١٥٥٥٠١٩٩",
  "Karakia at the Tane whānau whare, Rural Delivery 2 Mosgiel",
  "Cell group -45.33260 169.03500",
];
const ORDINARY = ["St Mary's Anglican Church", "Te Hāhi Ratana", "Hope Chapel", "Église Saint-Pierre", "Iglesia de San José", "Mesquita Central", "St. Joseph's Catholic Church", "Saint Paul's Cathedral", "Kingdom Hall of Jehovah's Witnesses", "Friends Meeting House", "Te Whare Karakia o Hato Petera", "Our Lady's Church", "Masjid Al-Noor"];

test("repair r5: the verifier's ten forms never ride the rules as an import's own name", () => {
  assert.equal(VERIFIER_TEN.length, 10);
  for (const name of [...VERIFIER_TEN, "The Smiths' house church", "X's house", "Hope Chapel RD", "Chapel with Mrs Ngata", "Grace Chapel 2", "Chapel of the Twelve"]) {
    assert.ok(rulesLabelScreen(name), name);
    assert.deepEqual(typedNames({ isNew: true, authorKind: "import", placeLabel: name, proposal: [], sourceClaim: { verbatim: { name } } }), [name], name);
  }
});

test("repair r5: ordinary church names, a saint's possessive included, still ride the rules", () => {
  for (const name of ORDINARY) {
    assert.equal(rulesLabelScreen(name), null, name);
    assert.deepEqual(typedNames({ isNew: true, authorKind: "import", placeLabel: name, proposal: [], sourceClaim: { verbatim: { name } } }), [], name);
  }
});

test("repair r5: c8's name screen folds full-width and other scripts' digits and reads the address, web and residence forms", () => {
  for (const name of ["Hope Chapel ０２１ ５５５ ０１９９", "Masjid room ٠٢١٥٥٥٠١٩٩", "Prayer meeting at twenty-three Rimu Road", "Grace Fellowship facebook.com/hemi.tane.5", "Sunday worship in the Tanes' sitting room", "Worship at the Ngata residence on Rimu Road, Karori", "Karakia at the Tane whānau whare, Rural Delivery 2 Mosgiel", "Cell group -45.33260 169.03500"]) assert.ok(nameScreen(name), name);
  for (const name of ORDINARY) assert.equal(nameScreen(name), null, name);
});
