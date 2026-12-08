// round 2 of the batch-review climb, p7: a delayed save with a second
// decision queued. every batchReview:decide is held 800 ms on its way to the
// kit's loopback backend; a reviewer says yes to a card, then yes to the next
// while the first is still held. both must be saved, and each card's history
// must hold exactly one disposition, with no key, click or reload after the
// second. a synthetic batch of the test's own (syn- prefix, the kit's
// allow-list); nothing reaches a hosted backend or maptiler. each engine in
// POW_KIT_ENGINES
import assert from "node:assert/strict";
import test, { after } from "node:test";
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { registerHooks } from "node:module";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { ENGINES, HAS_BACKEND, LAPTOP, SITE, engineInstalled, guardedContext, launch } from "../lib/browser.mjs";
import { KEYS_PATH, OVERLAY, assertOverlayLocal, convexEnv } from "../lib/backend.mjs";
import { loadOrCreateKeys, mintToken } from "../lib/issuer.mjs";
import { assertLocalBackend } from "../lib/local-switch.mjs";
import { SAVE_DELAY_MS, queuedSaves } from "../lib/preview.mjs";

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith(".") && !/\.(m?[jt]s|json)$/i.test(specifier)) {
      const candidate = new URL(`${specifier}.ts`, context.parentURL);
      if (existsSync(fileURLToPath(candidate))) return nextResolve(candidate.href, context);
    }
    return nextResolve(specifier, context);
  },
});
const { objectHash } = await import("../../../convex/lib/canonicalJson.ts");

const RUN = `${process.pid}-${Date.now().toString(36)}`;
const token = (subject) => mintToken(loadOrCreateKeys(KEYS_PATH), subject);

async function backendHasBatchReview() {
  if (!HAS_BACKEND || !process.env.POW_KIT_CLOUD) return false;
  try {
    const cloud = assertLocalBackend(process.env.POW_KIT_CLOUD);
    const res = await fetch(`${cloud}/api/query`, { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${token("kit-reviewer")}` }, body: JSON.stringify({ path: "batchReview:listBatches", args: {}, format: "json" }) });
    return (await res.json()).status === "success";
  } catch { return false; }
}
const noBackend = (await backendHasBatchReview()) ? false : "needs the kit's backend with the batch-review functions";

async function query(path, args) {
  const cloud = assertLocalBackend(process.env.POW_KIT_CLOUD);
  const res = await fetch(`${cloud}/api/query`, { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${token("kit-reviewer")}` }, body: JSON.stringify({ path, args, format: "json" }) });
  const out = await res.json();
  assert.equal(out.status, "success", JSON.stringify(out).slice(0, 400));
  return out.value;
}

// an internal function through the cli, on the loopback backend only
function runInternal(path, args) {
  assertOverlayLocal();
  const run = spawnSync(join(OVERLAY, "node_modules", ".bin", "convex"), ["run", path, JSON.stringify(args)], { cwd: OVERLAY, env: convexEnv(), encoding: "utf8" });
  assert.equal(run.status, 0, `${run.stdout}${run.stderr}`.slice(-800));
}

// six synthetic cards, all in Needs you, accepted licence
function importBatch(batchId, source) {
  const guides = { status: "draft", why: ["Synthetic reason."], how: [{ id: "check-website", text: "Look for a current website." }], dont: ["A synthetic directory."] };
  const policy = { coordinates_withheld: false, group_signoff_allowed: true, release_allowed: true, licence_status: "accepted" };
  const cards = Array.from({ length: 6 }, (_, k) => {
    const i = k + 1;
    const card = { kind: "standard", name: `Synthetic Hall ${i}`, municipality: "Synthetic Town", location: { lat: -41 - i / 1000, lon: 174 + i / 1000 }, tiles: "allowed", guides, details: [{ label: "Source", value: "synthetic" }], links: [] };
    return { candidate_ref: `cand:${source}:${String(i).padStart(4, "0")}`, seq: i, card_hash: `sha256:${String(i).padStart(64, "0")}`, preview_card_digest: objectHash(card), card, group: "needs_you", flags: [], holds: [], needs_evidence_on_yes: false, release_on_yes: false, sample: null, policy };
  });
  const batch = { batch_id: batchId, source_id: source, label: `syn ${batchId}`, manifest_hash: `sha256:${"a".repeat(64)}`, screen_code: { commit: "0".repeat(40), dirty: false }, card_count: cards.length, licence: { status: "accepted", line: "Synthetic licence line." }, review_location: "preview", prior_draws: 0, import_digest: objectHash(cards.map((c) => c.preview_card_digest)), policy };
  runInternal("batchReview:importBatch", { batch, cards, final: true });
}

const browsers = {};
after(async () => { for (const b of Object.values(browsers)) await b.close().catch(() => {}); });

for (const engine of ENGINES) {
  const absent = engineInstalled(engine) ? false : `${engine} is not installed`;
  test(`p7: two decisions, the second made while the first's save is held 800 ms, both reach History once without further input (${engine})`, { skip: noBackend || absent }, async () => {
    const source = `syn-queue-${engine}-${RUN}`;
    const batchId = `${source} batch-01`;
    importBatch(batchId, source);
    browsers[engine] ||= await launch(engine);
    // no service worker: in webkit a worker's fetches pass the page's routes, so
    // the held save would not be held
    const { context, record } = await guardedContext(browsers[engine], { ...LAPTOP, serviceWorkers: "block" });
    try {
      // the kit's sign-in page, as a reviewer, back to the map
      const page = await context.newPage();
      await page.goto(`${SITE}/apps/global/sign-in.html?return=${encodeURIComponent(`${SITE}/apps/global/#map=16/-41.2780/174.7790`)}`);
      await page.click('button[data-subject="kit-reviewer"]');
      await page.waitForURL(/\/apps\/global\//);
      await page.waitForFunction(() => window.__DATAMAP_FIRST_IDLE__ === true && document.body.classList.contains("pow-signed-in"), null, { timeout: 45000 });
      const note = page.locator("#onboard-dismiss");
      if (await note.isVisible().catch(() => false)) await note.click();
      await page.click("#contribute-toggle");
      await page.locator("#pow-batch-review-open").click({ timeout: 60000 });
      await page.locator(`.br-batch[data-batch-id="${batchId}"]`).click({ timeout: 60000 });
      await page.locator(".br-pane article.br-card").first().waitFor({ timeout: 60000 });
      const q = await queuedSaves(page, { timeoutMs: 8000 });
      assert.equal(q.brQueuedUnsavedAtSecond, true, "the first save was already answered when the second key was pressed: no queue was tested");
      assert.equal(q.brQueuedHeld, 2, `${q.brQueuedHeld} of the 2 decisions were sent without further input`);
      assert.equal(typeof q.brQueued, "number", "both decisions were not saved without further input");
      assert.equal(await page.locator(".br-pane").getAttribute("data-unsent"), "0");
      for (const ref of q.brQueuedRefs) {
        const entries = await query("batchReview:cardHistory", { batch_id: batchId, candidate_ref: ref });
        assert.equal(entries.filter((e) => e.kind === "disposition").length, 1, `${ref}: one disposition in its history`);
      }
      // and the panel's own History of the second card shows it, with nothing left unconfirmed
      await page.keyboard.press("k");
      await page.keyboard.press("h");
      await page.locator("#br-history-title").waitFor({ timeout: 15000 });
      assert.doesNotMatch(await page.locator(".br-pane").innerText(), /not yet confirmed/);
      process.stdout.write(`# p7 (${engine}): second key to both saved ${Math.round(q.brQueued)} ms\n`);
      assert.deepEqual(record.liveAttempts, []);
    } finally {
      await context.close();
    }
  });
}
