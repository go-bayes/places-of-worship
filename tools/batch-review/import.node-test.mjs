// the batch import entry (tools/batch-review/import.mjs) on synthetic data only:
// the kit's fixture plans and its digests agree with the typescript hash; a
// batch off the allow-list, a withheld-coordinate card with a position or map
// link, a release the policy forbids, a changed card and a path inside the
// repository are each refused before any call is planned; pages stay within
// 100 cards and 120 KB
import assert from "node:assert/strict";
import test from "node:test";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { FIXTURE_DIR, PAGE_BYTES, PAGE_CARDS, REPO, allowList, checkImport, planCalls, planImport } from "./import.mjs";

const { objectHash } = await import("../../convex/lib/canonicalJson.ts");
const FIXTURE = join(FIXTURE_DIR, "import.json");
const fixture = () => JSON.parse(readFileSync(FIXTURE, "utf8"));
const tmp = mkdtempSync(join(tmpdir(), "batch-import-"));
const guides = { status: "draft", why: [], how: [], dont: [] };

function writeTmp(name, value) {
  const path = join(tmp, name);
  writeFileSync(path, JSON.stringify(value));
  return path;
}

const standard = (i) => ({ kind: "standard", name: `Synthetic Chapel ${i}`, tiles: "allowed", guides, details: [], links: [] });
const nameOnly = (extra = () => ({})) => (i) => ({ kind: "name_only", name: `Synthetic Chapel ${i}`, municipality: "Synthetic Town", guides, details: [], links: [], ...extra(i) });

// a synthetic batch of n cards, digests computed here
function synthetic(source, n, { card = standard, withheld = false, release = true, signoff = true, status = "accepted" } = {}) {
  const cards = Array.from({ length: n }, (_, k) => {
    const c = card(k + 1);
    return { candidate_ref: `candidate:${source}:FX${k + 1}`, seq: k + 1, policy: { coordinates_withheld: withheld, release_allowed: release },
      card_hash: `sha256:${String(k + 1).padStart(64, "0")}`, preview_card_digest: objectHash(c), card: c,
      group: "needs_you", flags: [], holds: [], needs_evidence_on_yes: false, release_on_yes: false, sample: null };
  });
  const batch = { batch_id: `${source}:fx:batch-01`, source_id: source, label: "synthetic", manifest_hash: `sha256:${"1".repeat(64)}`,
    screen_code: { commit: "synthetic", dirty: false }, card_count: n, licence: { status, line: "synthetic" }, review_location: "preview", prior_draws: 0,
    import_digest: objectHash(cards.map((c) => c.preview_card_digest)),
    policy: { coordinates_withheld: withheld, group_signoff_allowed: signoff, release_allowed: release, licence_status: status } };
  return { schema: "batch-review-import/1", batches: [{ batch, cards }] };
}

test("the kit's synthetic fixture plans, with digests the typescript hash agrees with", async () => {
  const calls = await planImport(FIXTURE, { allow: null });
  assert.ok(calls.length >= 2);
  assert.ok(calls.every((c) => c.path === "batchReview:importBatch"));
  for (const b of fixture().batches) {
    assert.match(b.batch.batch_id, /^fx-/);
    assert.equal(typeof b.batch.policy.coordinates_withheld, "boolean");
    const mine = calls.filter((c) => c.args.batch.batch_id === b.batch.batch_id);
    assert.equal(mine.at(-1).args.final, true);
    assert.equal(mine.reduce((n, c) => n + c.args.cards.length, 0), b.batch.card_count);
  }
});

test("a batch off the deploy-time allow-list is refused; without a list only synthetic batches load", () => {
  const real = synthetic("src-real", 1);
  assert.ok(checkImport(real, null).some((p) => /allow-list/.test(p)));
  assert.deepEqual(checkImport(real, new Set(["src-real:fx:batch-01"])), []);
  assert.ok(checkImport(synthetic("fx-other", 1), new Set(["src-real:fx:batch-01"])).some((p) => /allow-list/.test(p)));
  assert.deepEqual([...allowList({ POW_BATCH_REVIEW_ALLOW: " a:1:batch-01, b:2:batch-02 " })], ["a:1:batch-01", "b:2:batch-02"]);
  assert.equal(allowList({}), null);
});

test("a card whose coordinates are withheld is refused with a coordinate, a map link or a position field", () => {
  assert.deepEqual(checkImport(synthetic("fx-withheld", 2, { card: nameOnly(), withheld: true })), []);
  const cases = [
    nameOnly(() => ({ details: [{ label: "Where", value: "-12.345678, -45.678901" }] })),
    nameOnly(() => ({ links: [{ label: "Map", url: "https://www.openstreetmap.org/node/1" }] })),
    nameOnly(() => ({ location: { lat: -12.345678, lon: -45.678901 } })),
    nameOnly(() => ({ name: "Capela -12.3456" })),
    standard,
  ];
  for (const card of cases) assert.ok(checkImport(synthetic("fx-withheld", 1, { card, withheld: true })).length > 0);
  // a name-only card where coordinates are not withheld is refused too
  assert.ok(checkImport(synthetic("fx-open", 1, { card: nameOnly() })).some((p) => /name-only/.test(p)));
});

test("a release where the policy allows none, or a policy at odds with the licence, is refused", () => {
  const x = synthetic("fx-norelease", 1, { release: false, signoff: false, status: "needs_review" });
  assert.deepEqual(checkImport(x), []);
  x.batches[0].cards[0].release_on_yes = true;
  assert.ok(checkImport(x).some((p) => /release where the policy allows none/.test(p)));
  const y = synthetic("fx-odd", 1);
  y.batches[0].batch.policy.licence_status = "needs_review";
  assert.ok(checkImport(y).some((p) => /licence status differs/.test(p)));
  const z = synthetic("fx-bare", 1);
  delete z.batches[0].batch.policy;
  assert.ok(checkImport(z).some((p) => /lacks policy/.test(p)));
});

test("a changed card or a gap in the order is refused", () => {
  const x = fixture();
  x.batches[0].cards[0].card.name = "changed after import";
  assert.ok(checkImport(x).some((p) => /digest/.test(p)));
  const y = fixture();
  y.batches[0].cards[1].seq = 9;
  assert.ok(checkImport(y).some((p) => /out of order/.test(p)));
});

test("a file inside the repository is refused unless it is the kit's fixture", async () => {
  await assert.rejects(planImport(join(REPO, "package.json")), /inside this repository/);
  await assert.rejects(planImport(writeTmp("bad.json", synthetic("src-real", 1)), { allow: null }), /refused before any call/);
  assert.equal((await planImport(writeTmp("ok.json", synthetic("fx-synthetic", 3)), { allow: null })).length, 1);
});

test("pages stay within 100 cards and 120 KB, the last one final", () => {
  const big = (i) => ({ ...standard(i), details: [{ label: "Synthetic", value: "x".repeat(3000) }] });
  for (const card of [big, standard]) {
    const calls = planCalls(synthetic("fx-synthetic", 250, { card }));
    assert.ok(calls.every((c) => c.args.cards.length <= PAGE_CARDS && Buffer.byteLength(JSON.stringify(c.args)) <= PAGE_BYTES));
    assert.ok(PAGE_BYTES <= 120 * 1024);
    assert.deepEqual(calls.map((c) => c.args.final), calls.map((_, i) => i === calls.length - 1));
    assert.equal(calls.reduce((n, c) => n + c.args.cards.length, 0), 250);
  }
});
