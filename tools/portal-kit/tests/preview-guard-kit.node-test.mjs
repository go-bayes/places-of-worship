// the leak guard against the kit's loopback backend (round 1 of the
// batch-review climb, p3): a synthetic Brazilian card carrying the sentinel
// position in each place it could hide is refused by the preview's import,
// whose answer carries no value; the excluded source is refused; a clean
// name-only card is taken; and afterwards nothing the backend holds carries
// a sentinel, a Brazilian position or the excluded source. runs in the
// kit's unit step, with the backend up; skipped, with the reason, when no
// kit backend with the batch review is running
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { OVERLAY, assertOverlayLocal, convexEnv } from "../lib/backend.mjs";
import { EXCLUDED_SENTINEL, scanValue } from "../preview/guard.mjs";
import { SENTINEL_STRINGS, WITHHELD_SOURCE, cleanNameOnlyCard, sentinelImportCards } from "../preview/sentinels.mjs";
import { readTable } from "../preview/scan.mjs";

const cli = (args) => {
  assertOverlayLocal();
  const run = spawnSync(join(OVERLAY, "node_modules", ".bin", "convex"), args, { cwd: OVERLAY, env: convexEnv(), encoding: "utf8", maxBuffer: 64 * 1024 * 1024, timeout: 120000 });
  return { status: run.status, out: `${run.stdout || ""}${run.stderr || ""}` };
};
const why = (() => {
  if (!existsSync(join(OVERLAY, ".env.local"))) return "no kit backend is running (node tools/portal-kit/run.mjs starts one)";
  const spec = cli(["function-spec"]);
  if (spec.status !== 0) return "the kit backend did not answer";
  if (!/batchReview[.:a-z]*importBatch/.test(spec.out)) return "the kit backend has no batch review";
  return false;
})();
const carries = (text) => SENTINEL_STRINGS.some((s) => String(text).includes(s));

// the import's digest: sha256 over the canonical json (sorted keys; the
// cards hold strings, arrays and objects only)
const canonical = (v) => (Array.isArray(v) ? `[${v.map(canonical).join(",")}]` : v && typeof v === "object" ? `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${canonical(v[k])}`).join(",")}}` : JSON.stringify(v));
const digest = (v) => `sha256:${createHash("sha256").update(canonical(v)).digest("hex")}`;
const policy = (withheld) => ({ coordinates_withheld: withheld, group_signoff_allowed: true, release_allowed: !withheld, licence_status: "accepted" });
const importArgs = (batchId, sourceId, card, withheld = sourceId === WITHHELD_SOURCE) => {
  const d = digest(card);
  return {
    batch: { batch_id: batchId, source_id: sourceId, label: "kit sentinel", manifest_hash: "sha256:" + "0".repeat(64), screen_code: { commit: "0".repeat(40), dirty: false }, card_count: 1, licence: { status: "accepted", line: "Synthetic licence line." }, review_location: "preview", prior_draws: 0, import_digest: digest([d]), policy: policy(withheld) },
    cards: [{ candidate_ref: `cand:${sourceId}:kit-sentinel-0001`, seq: 1, card_hash: "sha256:" + "1".repeat(64), preview_card_digest: d, card, group: "needs_you", flags: [], holds: [], needs_evidence_on_yes: false, release_on_yes: false, sample: null, policy: policy(withheld) }],
    final: true,
  };
};
const importBatch = (args) => cli(["run", "batchReview:importBatch", JSON.stringify(args)]);

test("p3 (kit backend): a Brazilian card carrying the sentinel anywhere is refused, its refusal carrying no value", { skip: why }, () => {
  for (const [place, card] of sentinelImportCards()) {
    const got = importBatch(importArgs("kit-br-sentinel batch-01", WITHHELD_SOURCE, card));
    assert.notEqual(got.status, 0, `the import took a Brazilian card with the sentinel in ${place}`);
    assert.match(got.out, /coordinates are withheld/, `${place}: refused by the import's own check`);
    assert.ok(!carries(got.out), `${place}: the refusal carries no value`);
  }
});

test("p3 (kit backend): the excluded source is refused; a clean name-only Brazilian card is taken", { skip: why }, () => {
  const derby = importBatch(importArgs("excluded-sentinel batch-01", EXCLUDED_SENTINEL, { ...cleanNameOnlyCard(), kind: "standard", tiles: "allowed" }, false));
  assert.notEqual(derby.status, 0);
  assert.match(derby.out, /allow-list/);
  const clean = importBatch(importArgs("kit-br-clean batch-01", WITHHELD_SOURCE, cleanNameOnlyCard()));
  assert.equal(clean.status, 0, clean.out.slice(-400));
});

test("p3 (kit backend): nothing the backend holds carries a sentinel, a Brazilian position or the excluded source", { skip: why }, () => {
  // the read-back scan's own reader, on the loopback backend
  const read = (table) => readTable((args) => {
    const got = cli(args);
    assert.equal(got.status, 0, `could not read ${table}`);
    return got.out;
  }, table, 50);
  const batches = read("batch_review_batches");
  const brazilian = new Set(batches.filter((b) => b.source_id === WITHHELD_SOURCE).map((b) => b.batch_id));
  assert.ok(brazilian.has("kit-br-clean batch-01"), "the clean control is held");
  assert.ok(!brazilian.has("kit-br-sentinel batch-01"), "no refused batch was kept");
  for (const table of ["batch_review_batches", "batch_review_cards", "batch_review_entries"]) {
    const docs = table === "batch_review_batches" ? batches : read(table);
    for (const doc of docs) {
      const found = scanValue(doc, { where: `${table}[${doc._id}]`, brazilian: brazilian.has(doc.batch_id) });
      assert.deepEqual(found.map((f) => `${f.where}: ${f.kind}`), [], `${table} holds what the guard refuses`);
      assert.ok(!carries(JSON.stringify(doc)), `${table}[${doc._id}] carries a sentinel`);
    }
  }
});
