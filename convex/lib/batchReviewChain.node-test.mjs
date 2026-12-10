// the batch review's pure rules (convex/lib/batchReviewChain.ts): the
// chain's hashes and its first break, the guard for withheld coordinates, the evidence rule
// and option two's sign-off refusals. synthetic values only
import assert from "node:assert/strict";
import test from "node:test";
import { existsSync } from "node:fs";
import { registerHooks } from "node:module";
import { fileURLToPath } from "node:url";

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith(".") && !/\.[a-z]+$/i.test(specifier)) {
      const candidate = new URL(`${specifier}.ts`, context.parentURL);
      if (existsSync(fileURLToPath(candidate))) return nextResolve(candidate.href, context);
    }
    return nextResolve(specifier, context);
  },
});
const lib = await import("./batchReviewChain.ts");

const actor = { user_key: "contributor-abc123", initials: "KV", role: "reviewer" };
function chain(n) {
  const out = [];
  let parent = null;
  for (let seq = 1; seq <= n; seq += 1) {
    const e = { batch_id: "syn batch-01", seq, candidate_ref: seq % 2 ? `cand:syn:${seq}` : null, kind: seq % 2 ? "disposition" : "hold", payload: { n: seq }, parent_hash: parent, actor, at: 1000 + seq, client_key: `k${seq}` };
    e.entry_hash = lib.entryHash(e);
    parent = e.entry_hash;
    out.push(e);
  }
  return out;
}

test("an intact chain verifies to its head", () => {
  const entries = chain(5);
  assert.deepEqual(lib.verifyEntries(entries, entries[4].entry_hash, "syn batch-01"), { ok: true, count: 5, head_hash: entries[4].entry_hash });
  assert.deepEqual(lib.verifyEntries([], null, "syn batch-01"), { ok: true, count: 0, head_hash: null });
});

test("an altered payload, a broken parent, a gap and a stale head each give the first break", () => {
  const altered = chain(5);
  altered[2] = { ...altered[2], payload: { n: 99 } };
  assert.deepEqual(lib.verifyEntries(altered, altered[4].entry_hash, "syn batch-01").first_break, { seq: 3, reason: "entry hash does not match its content" });
  const reparented = chain(4);
  reparented[3] = { ...reparented[3], parent_hash: reparented[1].entry_hash };
  assert.equal(lib.verifyEntries(reparented, reparented[3].entry_hash, "syn batch-01").first_break.seq, 4);
  const gap = chain(4).filter((e) => e.seq !== 2);
  assert.equal(lib.verifyEntries(gap, gap.at(-1).entry_hash, "syn batch-01").first_break.seq, 2);
  const entries = chain(3);
  assert.equal(lib.verifyEntries(entries, entries[1].entry_hash, "syn batch-01").ok, false);
});

test("every field of an entry is covered by its hash", () => {
  const [e] = chain(1);
  for (const [k, value] of Object.entries({ batch_id: "x", seq: 2, candidate_ref: "y", kind: "later", payload: {}, parent_hash: "sha256:00", actor: { ...actor, role: "pi" }, at: 1, client_key: "z" })) {
    assert.notEqual(lib.entryHash({ ...e, [k]: value }), e.entry_hash, k);
  }
});

test("the withheld-coordinates guard refuses coordinates, degrees and map links, and passes plain text", () => {
  for (const text of ["-23.55052, -46.633308", "-23.550520 -46.633308", "23° 33′ S", "https://www.google.com/maps/place/x", "maps.app.goo.gl/abc", "https://www.openstreetmap.org/way/1", "geo:-23.5,-46.6", "https://example.org/?ll=-23.5,-46.6", "Street View shows a sign", "-23.5505"]) {
    assert.notEqual(lib.locationLeak(text), null, text);
  }
  for (const text of ["Igreja Synthetic, Synthetic Town", "Opened 1998; services on Sunday at 10.30", "Rua Sintética 123"]) {
    assert.equal(lib.locationLeak(text), null, text);
  }
  const card = { kind: "name_only", name: "Synthetic", guides: { status: "draft", why: [], how: [], dont: [] }, details: [], links: [] };
  assert.equal(lib.nameOnlyRefusal(card), null);
  assert.match(lib.nameOnlyRefusal({ ...card, location: { lat: 1, lon: 1 } }), /location/);
  assert.match(lib.nameOnlyRefusal({ ...card, kind: "standard" }), /name-only/);
  assert.match(lib.nameOnlyRefusal({ ...card, links: [{ label: "Map", url: "https://maps.google.com/?q=1" }] }), /map link/);
});

test("evidence is needed for no and can't tell always, and for yes when the card asks", () => {
  assert.equal(lib.evidenceNeeded("agreed", false), false);
  assert.equal(lib.evidenceNeeded("agreed", true), true);
  assert.equal(lib.evidenceNeeded("disagreed", false), true);
  assert.equal(lib.evidenceNeeded("not_considered", false), true);
  assert.equal(lib.hasEvidence("  1234567 "), false);
  assert.equal(lib.hasEvidence("12345678"), true);
});

test("option two: three or more wrong, a hold, a licence under review or a policy without group sign-off refuses the sign-off", () => {
  const base = { licenceStatus: "accepted", groupSignoffAllowed: true, hold: null, wrong: 2, sampleSize: 20, populationKind: "eligible", alreadySigned: false };
  assert.equal(lib.signOffRefusal(base), null);
  for (const wrong of [0, 1, 2]) assert.equal(lib.signOffRefusal({ ...base, wrong }), null, `${wrong} wrong of 20`);
  assert.match(lib.signOffRefusal({ ...base, wrong: 3 }), /3 of the 20 sampled cards are wrong; a sample of 20 allows at most 2 wrong/);
  assert.match(lib.signOffRefusal({ ...base, wrong: 1, sampleSize: 3 }), /1 of the 3 sampled cards is wrong; a sample of 3 allows none wrong/);
  assert.equal(lib.signOffRefusal({ ...base, wrong: 0, sampleSize: 3 }), null);
  assert.deepEqual([3, 9, 10, 19, 20, 50].map(lib.wrongAllowed), [0, 0, 1, 1, 2, 2]);
  assert.match(lib.signOffRefusal({ ...base, hold: { reason: "waiting" } }), /on hold/);
  assert.match(lib.signOffRefusal({ ...base, licenceStatus: "needs_review" }), /never signed off together/);
  assert.match(lib.signOffRefusal({ ...base, groupSignoffAllowed: false }), /never signed off together/);
  assert.match(lib.signOffRefusal({ ...base, populationKind: "would_be" }), /No cards/);
  assert.match(lib.signOffRefusal({ ...base, alreadySigned: true }), /already signed off/);
});

test("the allow-list: exact batch ids anywhere; a trailing star only on a loopback backend; unset refuses all", () => {
  assert.equal(lib.allowListed("syn batch-01", undefined, true), false);
  assert.equal(lib.allowListed("syn batch-01", "", false), false);
  assert.equal(lib.allowListed("syn batch-01", "other, syn batch-01", false), true, "a batch id may hold a space");
  assert.equal(lib.allowListed("syn batch-01", "syn", false), false);
  assert.equal(lib.allowListed("syn-batch-01", "other,syn-batch-01", false), true);
  assert.equal(lib.allowListed("syn-batch-01", "other\nsyn-batch-01", false), true);
  assert.equal(lib.allowListed("syn-batch-01", "*", false), false);
  assert.equal(lib.allowListed("syn-batch-01", "*", true), true);
  assert.equal(lib.allowListed("syn-batch-01", "syn-*", true), true);
  assert.equal(lib.allowListed("syn-batch-01", "syn-*", false), false);
});

test("decision 11: a yes or a no takes a card out of the sign-off population; a can't tell does not", () => {
  assert.equal(lib.decidedOneByOne("agreed"), true);
  assert.equal(lib.decidedOneByOne("disagreed"), true);
  assert.equal(lib.decidedOneByOne("not_considered"), false);
  assert.equal(lib.decidedOneByOne(null), false);
});

test("the sign-off key is stable: the same batch, draw and signed cards in any order give one key", () => {
  const a = lib.signoffKey("syn batch-01", 2, ["cand:syn:3", "cand:syn:1"]);
  assert.equal(a, lib.signoffKey("syn batch-01", 2, ["cand:syn:1", "cand:syn:3"]));
  assert.notEqual(a, lib.signoffKey("syn batch-01", 3, ["cand:syn:1", "cand:syn:3"]));
  assert.notEqual(a, lib.signoffKey("syn batch-01", 2, ["cand:syn:1"]));
  assert.match(a, /^sha256:[0-9a-f]{64}$/);
});

test("the refusal's wording agrees in number", () => {
  assert.match(lib.wrongRefusal(1, 3), /^1 of the 3 sampled cards is wrong;/);
  assert.match(lib.wrongRefusal(2, 3), /^2 of the 3 sampled cards are wrong;/);
});

test("the switch to the preview: only a complete, still-local batch under its own digest with no entry, sign-off or hold", () => {
  const base = { batchId: "syn batch-01", imported: true, reviewLocation: "local", importDigest: "sha256:aa", expectedImportDigest: "sha256:aa", entries: 0, signedOff: false, onHold: false };
  assert.equal(lib.switchRefusal(base), null);
  assert.match(lib.switchRefusal({ ...base, imported: false }), /import is not complete/);
  assert.match(lib.switchRefusal({ ...base, expectedImportDigest: "sha256:bb" }), /import digest does not match/);
  assert.match(lib.switchRefusal({ ...base, entries: 1 }), /has entries/);
  assert.match(lib.switchRefusal({ ...base, signedOff: true }), /signed off/);
  assert.match(lib.switchRefusal({ ...base, onHold: true }), /on hold/);
  assert.match(lib.switchRefusal({ ...base, reviewLocation: "preview" }), /already reviewed on the preview/);
});
