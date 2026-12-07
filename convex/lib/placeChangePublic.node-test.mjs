// round 4 repair (r1): no text a person typed reaches a release bundle. the
// bundle row is built from allow-lists; c8 reads the forms an ra types; a
// link with a personal detail is dropped; lane 3 publishes no name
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
const { publicRow, publicLink, publicSourceClaim, readsAsContactDetail, PUBLIC_ROW_FIELDS, PUBLIC_PROPOSAL_FIELDS, PUBLIC_CHECK_FIELDS } = await import("./placeChangePublic.ts");
const { holdsPersonalDetail, isoCountry, runChecks } = await import("./placeChangeChecks.ts");

// the verifier's twelve kinds of personal detail (round 4), and two more from its import route
export const DETAILS = [
  "warden.vr4@example.org", "warden at example dot org", "warden[at]example.org",
  "+64 21 555 0199", "0215550199", "021 5550199", "(04) 499 1234", "021 555 019", "04 499 1234", "(555) 123-4567", "021.555.0199",
  "the vicar lives in the house at 12 Rata Street", "(03) 477 1234", "0275550123",
];

const base = (lane, det) => ({
  change_serial: 10001,
  place_key: "osm:n1",
  place_label: "St Synthetic's Church",
  country_code: "NZ",
  location: { lat: -45.2, lon: 168.9 },
  base_version: "v0",
  content_hash: "c".repeat(64),
  author: "contributor-aaaaaa",
  author_kind: "ra",
  basis: "rang the caretaker, " + det,
  proposal: [
    { facet: "tradition", value: "christian", reason: "confirmed with the warden, " + det, evidence: ["https://example.org/contact?who=" + encodeURIComponent(det), "https://www.openstreetmap.org/node/1234567890"], was: "unknown " + det },
    { facet: "denomination", value: "Anglican, vicar " + det, reason: det },
    { facet: "name", value: "St Synthetic's", reason: det },
    { facet: "period", value: "1890/", reason: det },
  ],
  source_claim: { record_ref: "src:r1", release: "2026-12", licence: "CC BY 4.0", attribution: "Synthetic", verbatim: { name: "x", contact: det } },
  checklist: [
    { check: "C1", result: "pass", by: "rules", at: 1, note: "note " + det },
    { check: "C6", result: "fail", by: "rules", at: 1, note: `"Anglican, vicar ${det}" is not in the list`, override: { reason: "confirmed by phone " + det, by: "contributor-bbbbbb", at: 2 } },
    { check: "C2", result: "pass", by: "rules", at: 1, model: { result: "pass", rule_result: "pass", name: "m", version: "1", instruction_hash: "h", at: 3, note: det } },
  ],
  lane,
  state: "released",
  review_state: "reviewed",
  decision: { outcome: "accepted", by: "contributor-bbbbbb", at: 2, decision_hash: "d", note: det },
  release: { by: "contributor-cccccc", at: 3, place_version: "v10001", release_hash: "r", note: det, ...(lane === 3 ? { generalised: { precision: "about 10 km (0.1 degree)", location: { lat: -45.2, lon: 168.9 } } } : {}) },
  events: [{ kind: "opened", by: "contributor-aaaaaa", role: "ra", at: 1, event_hash: "e", note: det }],
  created_at: 1,
});

test("r1: no detail typed into a reason, basis, link, earlier value, note, override, model note or claim reaches a row, in any lane", () => {
  for (const lane of [1, 2, 3]) {
    for (const det of DETAILS) {
      const row = publicRow(base(lane, det));
      const text = JSON.stringify(row);
      for (const needle of [det, encodeURIComponent(det), JSON.stringify(det).slice(1, -1)]) assert.ok(!text.includes(needle), `lane ${lane}: ${det} reached the row: ${text}`);
      for (const key of Object.keys(row)) assert.ok(PUBLIC_ROW_FIELDS.includes(key), key);
      for (const p of row.proposal) for (const key of Object.keys(p)) assert.ok(PUBLIC_PROPOSAL_FIELDS.includes(key), key);
      for (const c of row.checklist) for (const key of Object.keys(c)) assert.ok(PUBLIC_CHECK_FIELDS.includes(key), key);
      assert.equal(row.basis, undefined);
      // the typed denomination is published as its hash; the link to openstreetmap stays outside lane 3
      const den = row.proposal.find((p) => p.facet === "denomination");
      assert.ok(den.value_hash && den.value === undefined);
      const links = row.proposal.flatMap((p) => p.evidence ?? []);
      assert.deepEqual(links, lane === 3 ? [] : ["https://www.openstreetmap.org/node/1234567890"]);
      assert.deepEqual(row.checklist.find((c) => c.check === "C6"), { check: "C6", result: "fail", overridden: true });
    }
  }
});

test("r1: a lane-3 row carries no label and no name; lanes 1 and 2 carry the name", () => {
  const l3 = publicRow(base(3, "x"));
  assert.equal(l3.place_label, null);
  assert.ok(!l3.proposal.some((p) => p.facet === "name"));
  assert.deepEqual(l3.location, { lat: -45.2, lon: 168.9 });
  assert.equal(l3.location_precision, "about 10 km (0.1 degree)");
  // round 5 (b1): a name goes out only once confirmed (or the source's own), and a label only for a new place
  const unconfirmed = publicRow(base(1, "x"));
  assert.equal(unconfirmed.place_label, null);
  assert.ok(!unconfirmed.proposal.some((p) => p.facet === "name"));
  const l1 = publicRow({ ...base(1, "x"), names_cleared: true, new_place: true });
  assert.equal(l1.place_label, "St Synthetic's Church");
  assert.deepEqual(l1.proposal.find((p) => p.facet === "name"), { facet: "name", value: "St Synthetic's" });
  assert.deepEqual(l1.source_claim, { record_ref: "src:r1", release: "2026-12", licence: "CC BY 4.0", attribution: "Synthetic" });
});

test("r1: c8 reads each kind of detail an ra types, in text and in a link, and passes ordinary words", () => {
  for (const det of DETAILS) {
    assert.ok(holdsPersonalDetail("confirmed with the warden, " + det), det);
    assert.equal(publicLink("https://example.org/contact?who=" + encodeURIComponent(det)), null, det);
    const c8 = runChecks({ authorKind: "ra", proposal: [{ facet: "tradition", value: "christian", reason: "board", evidence: ["https://example.org/contact?who=" + encodeURIComponent(det)] }], basis: "visited", isNewPlace: false, nearbyOpen: 0 }, Date.UTC(2026, 11, 7)).find((c) => c.check === "C8");
    assert.equal(c8.result, "flag", det);
  }
  for (const clean of ["visited the site on 12 May 2025", "noticeboard lists services at 10am", "OSM node 1234567890", "-45.33260, 169.03500", "172.012345678", "built 1890-1923", "services at St Paul's. Sunday 9.30", "worship at st.paul's", "ISBN 0 19 852663 6", "Te Hāhi o te Wairua Tapu"]) assert.equal(holdsPersonalDetail(clean), false, clean);
  for (const link of ["https://www.openstreetmap.org/node/1234567890", "https://example.org/news/2019/05/12/church-opens"]) assert.equal(publicLink(link), link);
  for (const link of ["mailto:warden@example.org", "https://user:pw@example.org/", "javascript:alert(1)", "not a link"]) assert.equal(publicLink(link), null, link);
});

test("r5: the united kingdom is GB; c3 reads its outline for a stated UK or GB, with no box", () => {
  assert.equal(isoCountry("uk"), "GB");
  assert.equal(isoCountry("GB"), "GB");
  assert.equal(isoCountry("nz"), "NZ");
  const c3 = (location, countryCode) => runChecks({ authorKind: "ra", basis: "visited", isNewPlace: true, nearbyOpen: 0, nearbyKnown: [], proposal: [{ facet: "tradition", value: "christian", reason: "sign" }], location, countryCode }, Date.UTC(2026, 11, 7)).find((c) => c.check === "C3");
  for (const code of ["UK", "uk", "GB"]) {
    const london = c3({ lat: 51.5007, lon: -0.1246 }, code);
    assert.equal(london.result, "pass", code);
    assert.match(london.note, /outline/, code);
    assert.doesNotMatch(london.note, /bounding box/, code);
    const paris = c3({ lat: 48.8566, lon: 2.3522 }, code);
    assert.equal(paris.result, "fail", code);
    assert.match(paris.note, /France/, code);
  }
});

// b3 (closure): an email address or a telephone number in an import's source
// claim is flagged by c8 (lane 3), dropped from the bundle row, and every
// contact form the screens know is caught in the attribution and the record
test("closure b3: a contact detail in a source's attribution, release, licence or record is flagged by c8 and never published", () => {
  for (const det of DETAILS) {
    for (const field of ["attribution", "record_ref", "licence", "release"]) {
      const claim = { record_ref: "src:r1", release: "2026-12", licence: "CC BY 4.0", attribution: "Synthetic register", [field]: det };
      const checks = runChecks({ authorKind: "import", proposal: [{ facet: "tradition", value: "christian", reason: "the register says so" }], sourceClaim: claim, isNewPlace: false, nearbyOpen: 0 }, 1);
      assert.equal(checks.find((c) => c.check === "C8").result, "flag", `${field}: ${det}`);
      const row = publicRow({ ...base(3, "a quiet visit"), basis: undefined, author_kind: "import", source_claim: claim });
      assert.equal(row.source_claim[field], undefined, `${field} published: ${det}`);
      assert.ok(!JSON.stringify(row).includes(det), `${field}: ${det}`);
    }
  }
  const clean = runChecks({ authorKind: "import", proposal: [{ facet: "tradition", value: "christian", reason: "the register says so" }], sourceClaim: { record_ref: "src:r1", release: "2026-12", licence: "CC BY 4.0", attribution: "© OpenStreetMap contributors" }, isNewPlace: false, nearbyOpen: 0 }, 1);
  assert.equal(clean.find((c) => c.check === "C8").result, "pass");
});

test("closure: a full-width at sign reads as an email address", () => {
  assert.equal(holdsPersonalDetail("warden＠example.org"), true);
  assert.equal(holdsPersonalDetail("warden﹫example.org"), true);
});

// the vectors pow export verify is tested against too (crates/pow-cli/src/export.rs)
const { readFileSync } = await import("node:fs");
const CONTACT = JSON.parse(readFileSync(new URL("../../schemas/fixtures/source-claim-contact.v1.json", import.meta.url), "utf8")).vectors;

test("r3: convex reads each shared vector as the verifier does, and never publishes a source field the verifier would refuse", () => {
  for (const { text, contact } of CONTACT) {
    assert.equal(readsAsContactDetail(text), contact, text);
    for (const field of ["record_ref", "release", "licence", "attribution"]) {
      const kept = publicSourceClaim({ [field]: text })[field] !== undefined;
      if (contact) assert.equal(kept, false, `${field}: ${text}`);
    }
  }
  // a benign attribution with an at sign is dropped from the bundle, not left for verify to refuse
  assert.deepEqual(publicSourceClaim({ licence: "ODbL 1.0", attribution: "Photograph by @stjohnsparish" }), { licence: "ODbL 1.0" });
});

test("r5: c8 flags each shared telephone vector in every field a contributor or an import fills", () => {
  const phones = CONTACT.filter((v) => v.kind === "telephone").map((v) => v.text);
  assert.ok(phones.length >= 8);
  for (const text of phones) {
    assert.equal(holdsPersonalDetail(text), true, text);
    const fields = {
      basis: { basis: `the notice says ${text}` },
      reason: { proposal: [{ facet: "tradition", value: "christian", reason: `ring ${text}` }] },
      label: { placeLabel: `St Synthetic ${text}` },
      link: { proposal: [{ facet: "tradition", value: "christian", reason: "the notice", evidence: [`https://example.org/n?c=${encodeURIComponent(text)}`] }] },
      attribution: { sourceClaim: { record_ref: "osm:n1", licence: "ODbL 1.0", attribution: text } },
    };
    for (const [field, part] of Object.entries(fields)) {
      const input = { authorKind: field === "attribution" ? "import" : "ra", isNewPlace: false, nearbyOpen: 0, basis: "https://example.org/notice", proposal: [{ facet: "tradition", value: "christian", reason: "the notice" }], ...part };
      const c8 = runChecks(input, Date.UTC(2026, 11, 7)).find((c) => c.check === "C8");
      assert.equal(c8.result, "flag", `${field}: ${text}`);
    }
  }
  // a bracketed year range is not a telephone number, on either side
  assert.equal(holdsPersonalDetail("built (1886-1890) by the parish"), false);
});
