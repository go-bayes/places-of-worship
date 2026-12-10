#!/usr/bin/env node
// the kit half of the batch review's round trip, on the synthetic fixture only:
// loads tools/portal-kit/fixture/batch-review/import.json into the kit's
// loopback backend, makes decisions through the batch review api as the kit's
// lead (a yes with ticks, a no, a can't tell, a re-decision, a location
// correction, a name edit, Later and Hold, each undone), and writes the
// batch's exportEntries answer to --out. the private return reads that file.
//
//   node tools/batch-review/kit-round-trip.mjs --out PATH [--out-signoff PATH] [--out-signoff-25 PATH]   (tools/portal-kit/run.mjs up must be running)
//
// --out-signoff also draws the rules-only fixture batch's sample, signs it off
// together with none wrong (option two), and writes that batch's export there.
//
// --out-signoff-25 PATH loads the second synthetic file (signoff-25.json: 25
// eligible settled cards), decides one of them one by one, then draws the
// sample from the rest and signs it off with two wrong, and writes that
// batch's export there: the private return checks the preview and the local
// rule agree on the population, the draw, the outcomes and the cards signed.
//
// POW_KIT_CLOUD names the loopback backend (default http://127.0.0.1:3260).
// every convex command runs without CONVEX_DEPLOYMENT, CONVEX_DEPLOY_KEY and CONVEX_URL.
import { spawnSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { FIXTURE_DIR, REPO, planImport } from "./import.mjs";

const { KEYS_PATH, OVERLAY, assertOverlayLocal, convexEnv } = await import(join(REPO, "tools", "portal-kit", "lib", "backend.mjs"));
const { loadOrCreateKeys, mintToken } = await import(join(REPO, "tools", "portal-kit", "lib", "issuer.mjs"));
const { assertLocalBackend } = await import(join(REPO, "tools", "portal-kit", "lib", "local-switch.mjs"));

const argv = process.argv.slice(2);
const out = argv[argv.indexOf("--out") + 1];
if (!argv.includes("--out") || !out) throw new Error("kit round trip: give --out PATH for the export");
const cloud = assertLocalBackend(process.env.POW_KIT_CLOUD || "http://127.0.0.1:3260");
const keys = loadOrCreateKeys(KEYS_PATH);
const RUN = Date.now().toString(36);

function runInternal(path, args) {
  assertOverlayLocal();
  const run = spawnSync(join(OVERLAY, "node_modules", ".bin", "convex"), ["run", path, JSON.stringify(args)], { cwd: OVERLAY, env: convexEnv(), encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  if (run.status !== 0) throw new Error(`kit round trip: ${path} failed\n${run.stderr}`);
  return JSON.parse(run.stdout);
}

async function call(kind, path, args, subject = "kit-lead") {
  const response = await fetch(`${cloud}/api/${kind}`, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${mintToken(keys, subject)}` },
    body: JSON.stringify({ path, args, format: "json" }),
  });
  const r = await response.json();
  if (r.status !== "success") throw new Error(`kit round trip: ${path}: ${r.errorMessage}`);
  return r.value;
}

for (const c of await planImport(join(FIXTURE_DIR, "import.json"))) runInternal(c.path, c.args);
const fixture = (await import("node:fs")).readFileSync(join(FIXTURE_DIR, "import.json"), "utf8");
const isles = JSON.parse(fixture).batches.find((b) => b.batch.batch_id.startsWith("fx-isles"));
const batchId = isles.batch.batch_id;
const card = (suffix) => isles.cards.find((c) => c.candidate_ref.endsWith(suffix));
const key = (await call("query", "placeChanges:session", {})).user_key;
const base = (c) => ({ expectedUserKey: key, batch_id: batchId, candidate_ref: c.candidate_ref, card_hash: c.card_hash, preview_card_digest: c.preview_card_digest });
let n = 0;
const ck = () => `rt-${RUN}-${(n += 1)}`;

const conflict = card("R0003");
await call("mutation", "batchReview:later", { ...base(conflict), note: "come back after the council's list", client_key: ck() });
await call("mutation", "batchReview:later", { ...base(conflict), undo: true, client_key: ck() });
const first = await call("mutation", "batchReview:decide", { ...base(conflict), disposition: "agreed", note: "parish newsletter of 2026 lists services",
  checks_ticked: [conflict.card.guides.how[0].id], client_key: ck() });
await call("mutation", "batchReview:decide", { ...base(conflict), disposition: "disagreed", note: "the hall was sold in 2025, per the notice", checks_ticked: [],
  replaces: first.entry_hash, client_key: ck() });
await call("mutation", "batchReview:decide", { ...base(card("R0002")), disposition: "not_considered", note: "cannot check without visiting", checks_ticked: [], client_key: ck() });
await call("mutation", "batchReview:decide", { ...base(card("R0001")), disposition: "agreed", note: "services listed; the building stands across the lane", checks_ticked: [],
  location_edit: { lat: -48.871, lon: -123.392 }, client_key: ck() });
await call("mutation", "batchReview:decide", { ...base(card("R0005")), disposition: "agreed", note: "the board names it a house of prayer", checks_ticked: [],
  name_edit: "Lantern House (fixture)", client_key: ck() });
await call("mutation", "batchReview:holdBatch", { expectedUserKey: key, batch_id: batchId, reason: "waiting for the council list", client_key: ck() });
await call("mutation", "batchReview:holdBatch", { expectedUserKey: key, batch_id: batchId, reason: "waiting for the council list", undo: true, client_key: ck() });
const chain = await call("query", "batchReview:verifyChain", { batch_id: batchId });
const exported = runInternal("batchReview:exportEntries", { batch_id: batchId });
writeFileSync(out, JSON.stringify(exported));
console.log(`kit round trip: ${exported.entries.length} entries exported for ${batchId}; chain ${chain.ok ? "verified" : "broken"}`);

// option two on the rules-only fixture batch: the draw, read, signed off together with none wrong
const signedOut = argv.includes("--out-signoff") ? argv[argv.indexOf("--out-signoff") + 1] : null;
if (signedOut) {
  const fp = JSON.parse(fixture).batches.find((b) => b.batch.batch_id.startsWith("fx-firstpass")).batch.batch_id;
  const drawn = await call("query", "batchReview:sampleDraw", { batch_id: fp });
  await call("mutation", "batchReview:signOff", { expectedUserKey: key, batch_id: fp, draw: drawn.draw,
    sample_results: drawn.refs.map((ref) => ({ candidate_ref: ref, wrong: false })), client_key: ck() });
  const signed = runInternal("batchReview:exportEntries", { batch_id: fp });
  writeFileSync(signedOut, JSON.stringify(signed));
  console.log(`kit round trip: ${signed.entries.length} entries exported for ${fp} (draw ${drawn.draw} of ${drawn.refs.length} card(s), signed off)`);
}

// the sign-off population: one eligible card decided one by one, then the draw from the rest, two of it wrong
const signed25Out = argv.includes("--out-signoff-25") ? argv[argv.indexOf("--out-signoff-25") + 1] : null;
if (signed25Out) {
  const file25 = join(FIXTURE_DIR, "signoff-25.json");
  for (const c of await planImport(file25)) runInternal(c.path, c.args);
  const b25 = JSON.parse((await import("node:fs")).readFileSync(file25, "utf8")).batches[0];
  const id25 = b25.batch.batch_id;
  const eligible = b25.cards.filter((c) => c.sample === "eligible").sort((a, b) => (a.candidate_ref < b.candidate_ref ? -1 : 1));
  const one = eligible[0];
  await call("mutation", "batchReview:decide", { expectedUserKey: key, batch_id: id25, candidate_ref: one.candidate_ref, card_hash: one.card_hash,
    preview_card_digest: one.preview_card_digest, disposition: "agreed", note: "the board lists weekly services", checks_ticked: [], client_key: ck() });
  const drawn = await call("query", "batchReview:sampleDraw", { batch_id: id25 });
  const wrong = new Set(drawn.refs.slice(0, 2));
  await call("mutation", "batchReview:signOff", { expectedUserKey: key, batch_id: id25, draw: drawn.draw,
    sample_results: drawn.refs.map((ref) => (wrong.has(ref) ? { candidate_ref: ref, wrong: true, note: "the hall is a shop now" } : { candidate_ref: ref, wrong: false })),
    client_key: ck() });
  const signed25 = runInternal("batchReview:exportEntries", { batch_id: id25 });
  writeFileSync(signed25Out, JSON.stringify(signed25));
  console.log(`kit round trip: ${signed25.entries.length} entries exported for ${id25} (population ${drawn.population_size}, draw of ${drawn.refs.length}, ${wrong.size} wrong, signed off)`);
}
