// the batch import entry (tools/batch-review/import.mjs) on synthetic data only:
// the kit's fixture plans and its digests agree with the typescript hash; the
// excluded source, a Brazilian position or map link, a Mexican licence other
// than needs_review, a changed card and a path inside the repository are each
// refused before any call is planned; pages stay within the call limits
import assert from "node:assert/strict";
import test from "node:test";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { FIXTURE_DIR, PAGE_BYTES, PAGE_CARDS, REPO, checkImport, planCalls, planImport } from "./import.mjs";

const { objectHash } = await import("../../convex/lib/canonicalJson.ts");
const FIXTURE = join(FIXTURE_DIR, "import.json");
const fixture = () => JSON.parse(readFileSync(FIXTURE, "utf8"));
const tmp = mkdtempSync(join(tmpdir(), "batch-import-"));

function writeTmp(name, value) {
  const path = join(tmp, name);
  writeFileSync(path, JSON.stringify(value));
  return path;
}

// a synthetic batch of n cards from one source, digests computed here
function synthetic(source, n, card = (i) => ({ kind: "standard", name: `Synthetic Chapel ${i}`, tiles: "allowed", guides: { status: "draft", why: [], how: [], dont: [] }, details: [], links: [] }), licence = { status: "accepted", line: "synthetic" }) {
  const cards = Array.from({ length: n }, (_, k) => {
    const c = card(k + 1);
    return { candidate_ref: `candidate:${source}:FX${k + 1}`, seq: k + 1, card_hash: `sha256:${String(k + 1).padStart(64, "0")}`, preview_card_digest: objectHash(c), card: c,
      group: "needs_you", flags: [], holds: [], needs_evidence_on_yes: false, release_on_yes: false, sample: null };
  });
  const batch = { batch_id: `${source}:fx:batch-01`, source_id: source, label: "synthetic", manifest_hash: `sha256:${"1".repeat(64)}`, screen_code: { commit: "synthetic", dirty: false },
    card_count: n, licence, review_location: "preview", prior_draws: 0, import_digest: objectHash(cards.map((c) => c.preview_card_digest)) };
  return { schema: "batch-review-import/1", batches: [{ batch, cards }] };
}

test("the kit's synthetic fixture plans, with digests the typescript hash agrees with", async () => {
  const calls = await planImport(FIXTURE);
  assert.ok(calls.length >= 2);
  assert.ok(calls.every((c) => c.path === "batchReview:importBatch"));
  for (const b of fixture().batches) {
    assert.ok(b.batch.batch_id.startsWith("fx-"));
    const mine = calls.filter((c) => c.args.batch.batch_id === b.batch.batch_id);
    assert.equal(mine.at(-1).args.final, true);
    assert.equal(mine.reduce((n, c) => n + c.args.cards.length, 0), b.batch.card_count);
  }
});

test("the excluded source is refused anywhere, by source id", () => {
  const x = synthetic("nz-anglican-derbyshire", 1);
  assert.ok(checkImport(x).some((p) => /excluded/.test(p)));
  const y = fixture();
  y.batches[0].cards[0].candidate_ref = "candidate:nz-anglican-derbyshire:FX1";
  assert.ok(checkImport(y).some((p) => /excluded/.test(p)));
});

test("a Brazilian card with a sentinel coordinate, a map link or a position field is refused", () => {
  const nameOnly = (extra) => (i) => ({ kind: "name_only", name: `Capela Sintética ${i}`, municipality: "Município Sintético", guides: { status: "draft", why: [], how: [], dont: [] }, details: [], links: [], ...extra(i) });
  assert.deepEqual(checkImport(synthetic("ibge-cnefe-2022", 2, nameOnly(() => ({})))), []);
  const cases = [
    nameOnly(() => ({ details: [{ label: "Where", value: "-12.345678, -45.678901" }] })),
    nameOnly(() => ({ links: [{ label: "Map", url: "https://www.openstreetmap.org/node/1" }] })),
    nameOnly(() => ({ location: { lat: -12.345678, lon: -45.678901 } })),
    nameOnly(() => ({ name: "Capela -12.3456" })),
    (i) => ({ kind: "standard", name: `Capela ${i}`, tiles: "barred", guides: { status: "draft", why: [], how: [], dont: [] }, details: [], links: [] }),
  ];
  for (const card of cases) assert.ok(checkImport(synthetic("ibge-cnefe-2022", 1, card)).length > 0);
});

test("a Mexican batch must carry licence status needs_review and never release", () => {
  assert.ok(checkImport(synthetic("inegi-denue", 1, undefined, { status: "accepted", line: "x" })).some((p) => /needs_review/.test(p)));
  const ok = synthetic("inegi-denue", 1, undefined, { status: "needs_review", line: "x" });
  assert.deepEqual(checkImport(ok), []);
  ok.batches[0].cards[0].release_on_yes = true;
  assert.ok(checkImport(ok).some((p) => /never releases/.test(p)));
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
  await assert.rejects(planImport(writeTmp("bad.json", synthetic("nz-anglican-derbyshire", 1))), /refused before any call/);
  assert.ok((await planImport(writeTmp("ok.json", synthetic("fx-synthetic", 3)))).length === 1);
});

test("pages stay within the card and byte limits, the last one final", () => {
  const big = (i) => ({ kind: "standard", name: `Synthetic Chapel ${i}`, tiles: "allowed", guides: { status: "draft", why: [], how: [], dont: [] },
    details: [{ label: "Synthetic", value: "x".repeat(3000) }], links: [] });
  const calls = planCalls(synthetic("fx-synthetic", 250, big));
  assert.ok(calls.every((c) => c.args.cards.length <= PAGE_CARDS && Buffer.byteLength(JSON.stringify(c.args)) <= PAGE_BYTES));
  assert.deepEqual(calls.map((c) => c.args.final), calls.map((_, i) => i === calls.length - 1));
  assert.equal(calls.reduce((n, c) => n + c.args.cards.length, 0), 250);
});
