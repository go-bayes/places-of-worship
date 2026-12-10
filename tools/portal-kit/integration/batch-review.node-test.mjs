// batch review against the running local backend (docs/development/batch-review.md):
// the import's guards, the role and account checks, the review location,
// the card hash and digest, idempotent decisions, the chain, later and hold
// as events, the draw and option two's sign-off. synthetic batches only. run
// by run.mjs, which sets POW_KIT_CLOUD and starts the backend first
import assert from "node:assert/strict";
import test from "node:test";
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { registerHooks } from "node:module";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { KEYS_PATH, OVERLAY, assertOverlayLocal, convexEnv } from "../lib/backend.mjs";
import { loadOrCreateKeys, mintToken } from "../lib/issuer.mjs";
import { assertLocalBackend } from "../lib/local-switch.mjs";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { extname, resolve } from "node:path";
import { engineInstalled, launch } from "../lib/browser.mjs";

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith(".") && !/\.[a-z]+$/i.test(specifier)) {
      const candidate = new URL(`${specifier}.ts`, context.parentURL);
      if (existsSync(fileURLToPath(candidate))) return nextResolve(candidate.href, context);
    }
    return nextResolve(specifier, context);
  },
});
const { objectHash } = await import("../../../convex/lib/canonicalJson.ts");
const { drawRefs, sampleSeed } = await import("../../../convex/lib/pyRandom.ts");

const cloud = assertLocalBackend(process.env.POW_KIT_CLOUD || "http://127.0.0.1:3260");
const keys = loadOrCreateKeys(KEYS_PATH);
const token = (subject) => mintToken(keys, subject);
const RUN = `${process.pid}-${Date.now().toString(36)}`;

async function call(kind, path, args, subject) {
  const response = await fetch(`${cloud}/api/${kind}`, {
    method: "POST",
    headers: { "content-type": "application/json", ...(subject ? { authorization: `Bearer ${token(subject)}` } : {}) },
    body: JSON.stringify({ path, args, format: "json" }),
  });
  return response.json();
}
const ok = (r) => { assert.equal(r.status, "success", JSON.stringify(r).slice(0, 600)); return r.value; };
const refused = (r, pattern) => { assert.equal(r.status, "error", JSON.stringify(r).slice(0, 600)); if (pattern) assert.match(r.errorMessage, pattern); };

// an internal function through the cli, on the loopback backend only
function runInternal(path, args) {
  assertOverlayLocal();
  const run = spawnSync(join(OVERLAY, "node_modules", ".bin", "convex"), ["run", path, JSON.stringify(args)], { cwd: OVERLAY, env: convexEnv(), encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  return { ok: run.status === 0, out: `${run.stdout}${run.stderr}`, value: run.status === 0 ? JSON.parse(run.stdout) : null };
}

const guides = { status: "draft", why: ["Synthetic reason."], how: [{ id: "check-website", text: "Look for a current website." }, { id: "check-notice", text: "Look for a service notice." }], dont: ["A synthetic directory."] };

function syntheticCard(source, i, { nameOnly = false } = {}) {
  const card = nameOnly
    ? { kind: "name_only", name: `Synthetic Chapel ${i}`, municipality: "Synthetic Town", guides, details: [{ label: "Source", value: "synthetic" }], links: [] }
    : { kind: "standard", name: `Synthetic Chapel ${i}`, municipality: "Synthetic Town", location: { lat: -41 - i / 1000, lon: 174 + i / 1000 }, tiles: "allowed", guides, details: [{ label: "Source", value: "synthetic" }], links: [] };
  return card;
}

// the policy the private import carries on a batch and each card: no source
// id decides anything on the backend
const policyFor = ({ nameOnly, licence }) => ({ coordinates_withheld: nameOnly, group_signoff_allowed: licence.status !== "needs_review", release_allowed: !nameOnly && licence.status !== "needs_review", licence_status: licence.status });

function syntheticBatch(batchId, source, n, { location = "preview", licence = { status: "accepted", line: "Synthetic licence line." }, nameOnly = false, needsYou = 5, priorDraws = 0 } = {}) {
  const policy = policyFor({ nameOnly, licence });
  const cards = Array.from({ length: n }, (_, k) => {
    const i = k + 1;
    const card = syntheticCard(source, i, { nameOnly });
    const group = i <= needsYou ? "needs_you" : "ready";
    return {
      candidate_ref: `cand:${source}:${String(i).padStart(4, "0")}`,
      seq: i,
      card_hash: `sha256:${String(i).padStart(64, "0")}`,
      preview_card_digest: objectHash(card),
      card,
      group,
      flags: i === 1 ? ["synthetic_flag"] : [],
      holds: [],
      needs_evidence_on_yes: i === 1,
      release_on_yes: i === 2 && policy.release_allowed,
      sample: group === "ready" ? "eligible" : null,
      policy,
    };
  });
  const batch = {
    batch_id: batchId,
    source_id: source,
    label: `syn ${batchId}`,
    manifest_hash: `sha256:${"a".repeat(64)}`,
    screen_code: { commit: "0".repeat(40), dirty: false },
    card_count: n,
    licence,
    review_location: location,
    prior_draws: priorDraws,
    import_digest: objectHash(cards.map((c) => c.preview_card_digest)),
    policy,
  };
  return { batch, cards };
}

function importAll({ batch, cards }) {
  let last = null;
  for (let i = 0; i < cards.length; i += 100) {
    const page = cards.slice(i, i + 100);
    last = runInternal("batchReview:importBatch", { batch, cards: page, final: i + 100 >= cards.length });
    if (!last.ok) return last;
  }
  return last;
}

const MAIN = syntheticBatch(`syn-source-${RUN} batch-01`, `syn-source-${RUN}`, 30, { priorDraws: 2 });
const LOCAL = syntheticBatch(`syn-local-${RUN} batch-01`, `syn-local-${RUN}`, 4, { location: "local" });
const MX = syntheticBatch(`syn-noreview-${RUN} batch-05`, `syn-noreview-${RUN}`, 25, { licence: { status: "needs_review", line: "Synthetic: licence needs review." } });
const BR = syntheticBatch(`syn-withheld-${RUN} batch-03`, `syn-withheld-${RUN}`, 3, { nameOnly: true });

let userKey;
let leadKey;
test("setup: the synthetic batches import, and a second import changes nothing", () => {
  for (const b of [MAIN, LOCAL, MX, BR]) {
    const first = importAll(b);
    assert.ok(first.ok, first.out);
    assert.equal(first.value.complete, true);
    const again = importAll(b);
    assert.ok(again.ok, again.out);
    assert.equal(again.value.inserted, 0);
    assert.equal(again.value.unchanged, Math.min(100, b.cards.length));
  }
});

test("the import refuses a batch not on the deployment's allow-list, and a policy that does not hold together", () => {
  // the kit's allow-list names the synthetic prefixes only (run.mjs)
  const unlisted = syntheticBatch(`unlisted-${RUN} batch-01`, `unlisted-${RUN}`, 2);
  const r = importAll(unlisted);
  assert.equal(r.ok, false);
  assert.match(r.out, /allow-list/);
  const mixed = syntheticBatch(`syn-mixed-${RUN} batch-01`, `syn-mixed-${RUN}`, 2, { nameOnly: true });
  mixed.cards[1].policy = { ...mixed.cards[1].policy, coordinates_withheld: false };
  assert.match(importAll(mixed).out, /every card must/);
  const release = syntheticBatch(`syn-release-${RUN} batch-01`, `syn-release-${RUN}`, 3);
  release.cards[1].policy = { ...release.cards[1].policy, release_allowed: false };
  assert.match(importAll(release).out, /a release where the policy allows none/);
});

test("the import refuses a card whose coordinates are withheld with a location, a coordinate in its text or a map link", () => {
  const withLocation = syntheticBatch(`syn-withheld-loc-${RUN} batch-01`, `syn-withheld-loc-${RUN}`, 1);
  withLocation.batch.policy = { ...withLocation.batch.policy, coordinates_withheld: true, release_allowed: false };
  withLocation.cards[0].policy = { ...withLocation.batch.policy };
  withLocation.cards[0].release_on_yes = false;
  assert.match(importAll(withLocation).out, /must be name-only/);
  for (const text of ["-23.55052, -46.633308", "see https://www.openstreetmap.org/node/1", "https://maps.google.com/?q=-23.5,-46.6", "23° 33' S"]) {
    const b = syntheticBatch(`syn-withheld-txt-${RUN}-${text.length} batch-01`, `syn-withheld-txt-${RUN}`, 1, { nameOnly: true });
    b.cards[0].card.details.push({ label: "Note", value: text });
    b.cards[0].preview_card_digest = objectHash(b.cards[0].card);
    b.batch.import_digest = objectHash(b.cards.map((c) => c.preview_card_digest));
    const r = importAll(b);
    assert.equal(r.ok, false, text);
    assert.match(r.out, /coordinates are withheld carries/);
  }
});

test("the import refuses a digest that does not match the card, and a changed card under a stored id", () => {
  const b = syntheticBatch(`syn-digest-${RUN} batch-01`, `syn-digest-${RUN}`, 1);
  b.cards[0].preview_card_digest = `sha256:${"f".repeat(64)}`;
  const r = importAll(b);
  assert.equal(r.ok, false);
  assert.match(r.out, /digest does not match/);
  const changed = structuredClone(MAIN);
  changed.cards[0].card_hash = `sha256:${"e".repeat(64)}`;
  const c = importAll(changed);
  assert.equal(c.ok, false);
});

test("the batch list is for reviewers and the lead; an ra and an unlinked account are refused", async () => {
  userKey = ok(await call("query", "placeChanges:session", {}, "kit-reviewer")).user_key;
  leadKey = ok(await call("query", "placeChanges:session", {}, "kit-lead")).user_key;
  const list = ok(await call("query", "batchReview:listBatches", {}, "kit-reviewer"));
  const main = list.find((b) => b.batch_id === MAIN.batch.batch_id);
  assert.deepEqual(main.counts, { needs_you: 5, ready: 25, other: 0, decided: 0, later: 0 });
  assert.equal(list.find((b) => b.batch_id === BR.batch.batch_id).coordinates_withheld, true);
  refused(await call("query", "batchReview:listBatches", {}, "kit-ra"), /role does not permit/);
  refused(await call("query", "batchReview:listBatches", {}, "kit-unlinked"), /not active/);
  refused(await call("query", "batchReview:listBatches", {}, null), /Authentication required/);
});

test("no card whose coordinates are withheld, as served, holds a coordinate field", async () => {
  const page = ok(await call("query", "batchReview:batchCards", { batch_id: BR.batch.batch_id }, "kit-reviewer"));
  for (const c of page.cards) {
    const full = ok(await call("query", "batchReview:card", { batch_id: BR.batch.batch_id, candidate_ref: c.candidate_ref }, "kit-reviewer"));
    assert.equal("location" in full.card, false);
    assert.doesNotMatch(JSON.stringify(full), /"lat"|"lon"/);
  }
});

// count parity with the local screen (history.list_group, screen.html's
// groups): the fixture's counts are the local screen's own for each batch,
// and the backend's Needs you and Ready equal them after the import; a yes or
// a no moves a card out of Needs you, a can't tell leaves it there (a skip on
// the local screen), and the served cards' list groups add up to the counts
const FIXTURE = JSON.parse(readFileSync(new URL("../fixture/batch-review/import.json", import.meta.url), "utf8"));
const parityBatches = FIXTURE.batches.map((b) => ({ ...structuredClone(b), batch: { ...structuredClone(b.batch), batch_id: `fx-parity-${RUN}-${b.batch.batch_id}` } }));
const groupTotals = (cards) => cards.reduce((n, c) => ({ ...n, [c.list_group]: (n[c.list_group] || 0) + 1 }), { needs_you: 0, ready: 0, other: 0 });
async function servedCards(batchId) {
  const out = [];
  let after;
  for (;;) {
    const page = ok(await call("query", "batchReview:batchCards", { batch_id: batchId, ...(after === undefined ? {} : { after_seq: after }) }, "kit-reviewer"));
    out.push(...page.cards);
    if (page.next_seq === null) return out;
    after = page.next_seq;
  }
}

test("count parity: Needs you and Ready are the local screen's own counts on the fixture, and follow its rule after decisions", async () => {
  for (const b of parityBatches) {
    const r = importAll(b);
    assert.ok(r.ok, r.out);
  }
  const counts = async (id) => ok(await call("query", "batchReview:listBatches", {}, "kit-reviewer")).find((x) => x.batch_id === id).counts;
  for (const b of parityBatches) {
    const got = await counts(b.batch.batch_id);
    assert.deepEqual({ needs_you: got.needs_you, ready: got.ready, other: got.other }, b.counts, `${b.batch.batch_id}: the local screen's counts`);
    assert.deepEqual(groupTotals(await servedCards(b.batch.batch_id)), b.counts, `${b.batch.batch_id}: the served groups`);
  }
  const b = parityBatches.find((x) => x.cards.filter((c) => c.group === "needs_you").length >= 2 && x.batch.review_location === "preview");
  const needs = b.cards.map((c, i) => [c, i]).filter(([c]) => c.group === "needs_you").map(([, i]) => i);
  const key = ok(await call("query", "placeChanges:session", {}, "kit-reviewer")).user_key;
  const decide = (i, disposition, k, replaces) => call("mutation", "batchReview:decide", { expectedUserKey: key, ...cardArgs(b, i), disposition, note: "Synthetic evidence for the parity test.", checks_ticked: [], client_key: `k-${RUN}-parity-${k}`, ...(replaces ? { replaces } : {}) }, "kit-reviewer");
  const unsure = ok(await decide(needs[0], "not_considered", "a"));
  assert.deepEqual((await counts(b.batch.batch_id)).needs_you, b.counts.needs_you, "a can't tell leaves the card under Needs you");
  ok(await decide(needs[0], "agreed", "b", unsure.entry_hash));
  const after = await counts(b.batch.batch_id);
  assert.equal(after.needs_you, b.counts.needs_you - 1, "a yes moves it out");
  assert.equal(after.other, b.counts.other + 1);
  assert.equal(after.ready, b.counts.ready);
  ok(await decide(needs[1], "disagreed", "c"));
  assert.equal((await counts(b.batch.batch_id)).needs_you, b.counts.needs_you - 2, "a no moves it out");
  const served = groupTotals(await servedCards(b.batch.batch_id));
  const now = await counts(b.batch.batch_id);
  assert.deepEqual(served, { needs_you: now.needs_you, ready: now.ready, other: now.other }, "the served groups add up to the counts");
});

const cardArgs = (b, i) => ({ batch_id: b.batch.batch_id, candidate_ref: b.cards[i].candidate_ref, card_hash: b.cards[i].card_hash, preview_card_digest: b.cards[i].preview_card_digest });

test("every write checks the caller, the account, the review location and the card", async () => {
  const args = { ...cardArgs(MAIN, 3), disposition: "agreed", note: "", checks_ticked: [], client_key: `k-${RUN}-a` };
  refused(await call("mutation", "batchReview:decide", { ...args, expectedUserKey: userKey }, "kit-ra"), /role does not permit/);
  refused(await call("mutation", "batchReview:decide", { ...args, expectedUserKey: userKey }, "kit-unlinked"), /not active/);
  refused(await call("mutation", "batchReview:decide", { ...args, expectedUserKey: leadKey }, "kit-reviewer"), /another account/);
  refused(await call("mutation", "batchReview:decide", { ...args, card_hash: `sha256:${"9".repeat(64)}`, expectedUserKey: userKey }, "kit-reviewer"), /changed since it was shown/);
  refused(await call("mutation", "batchReview:decide", { ...args, preview_card_digest: `sha256:${"9".repeat(64)}`, expectedUserKey: userKey }, "kit-reviewer"), /changed since it was shown/);
  refused(await call("mutation", "batchReview:decide", { ...args, ...cardArgs(LOCAL, 0), expectedUserKey: userKey }, "kit-reviewer"), /local screen/);
  refused(await call("mutation", "batchReview:later", { ...cardArgs(LOCAL, 0), client_key: `k-${RUN}-l0`, expectedUserKey: userKey }, "kit-reviewer"), /local screen/);
  refused(await call("mutation", "batchReview:holdBatch", { batch_id: LOCAL.batch.batch_id, reason: "synthetic hold", client_key: `k-${RUN}-h0`, expectedUserKey: userKey }, "kit-reviewer"), /local screen/);
});

test("evidence is required for no, can't tell, and a yes on a flagged card; checks must be the card's", async () => {
  const base = { expectedUserKey: userKey, checks_ticked: [] };
  refused(await call("mutation", "batchReview:decide", { ...base, ...cardArgs(MAIN, 4), disposition: "disagreed", note: "short", client_key: `k-${RUN}-e1` }, "kit-reviewer"), /evidence/);
  refused(await call("mutation", "batchReview:decide", { ...base, ...cardArgs(MAIN, 4), disposition: "not_considered", note: "", client_key: `k-${RUN}-e2` }, "kit-reviewer"), /evidence/);
  refused(await call("mutation", "batchReview:decide", { ...base, ...cardArgs(MAIN, 0), disposition: "agreed", note: "", client_key: `k-${RUN}-e3` }, "kit-reviewer"), /held or flagged/);
  refused(await call("mutation", "batchReview:decide", { ...base, ...cardArgs(MAIN, 4), disposition: "agreed", note: "", checks_ticked: ["not-a-check"], client_key: `k-${RUN}-e4` }, "kit-reviewer"), /not one of this card's checks/);
  refused(await call("mutation", "batchReview:decide", { ...base, ...cardArgs(BR, 0), disposition: "disagreed", note: "closed, see -23.55052, -46.633308", client_key: `k-${RUN}-e5` }, "kit-reviewer"), /cannot carry a coordinate/);
  refused(await call("mutation", "batchReview:decide", { ...base, ...cardArgs(BR, 1), disposition: "agreed", note: "", location_edit: { lat: 1, lon: 1 }, client_key: `k-${RUN}-e6` }, "kit-reviewer"), /carry no location/);
});

let firstHash;
test("decide is idempotent on its client key; a different request under the key is refused", async () => {
  const args = { expectedUserKey: userKey, ...cardArgs(MAIN, 1), disposition: "agreed", note: "Synthetic service notice seen.", checks_ticked: ["check-notice"], client_key: `k-${RUN}-d1` };
  const first = ok(await call("mutation", "batchReview:decide", args, "kit-reviewer"));
  assert.equal(first.duplicate, false);
  const again = ok(await call("mutation", "batchReview:decide", args, "kit-reviewer"));
  assert.deepEqual(again, { ...first, duplicate: true });
  refused(await call("mutation", "batchReview:decide", { ...args, note: "Something else entirely." }, "kit-reviewer"), /already used/);
  firstHash = first.entry_hash;
  const shown = ok(await call("query", "batchReview:card", { batch_id: MAIN.batch.batch_id, candidate_ref: MAIN.cards[1].candidate_ref }, "kit-reviewer"));
  assert.equal(shown.standing.entry_hash, firstHash);
  assert.equal(shown.standing.payload.release_on_return, true);
  assert.deepEqual(shown.standing.payload.checks_ticked, ["check-notice"]);
  const list = ok(await call("query", "batchReview:listBatches", {}, "kit-reviewer"));
  assert.deepEqual(list.find((b) => b.batch_id === MAIN.batch.batch_id).counts, { needs_you: 4, ready: 25, other: 1, decided: 1, later: 0 });
  // b9: the slim row carries what the panel needs to decide before the full card arrives
  const row = ok(await call("query", "batchReview:batchCards", { batch_id: MAIN.batch.batch_id, limit: 3 }, "kit-reviewer")).cards[1];
  assert.equal(row.candidate_ref, MAIN.cards[1].candidate_ref);
  assert.equal(row.standing_hash, firstHash, "a correction can name the standing entry from the slim row");
  assert.equal(row.decided, "agreed");
  assert.equal(row.needs_evidence_on_yes, false);
  assert.equal(row.release_on_yes, true);
  assert.equal(row.coordinates_withheld, false);
  assert.equal("card" in row, false, "slim: no guides or details");
  const top = ok(await call("query", "batchReview:batchCards", { batch_id: MAIN.batch.batch_id, limit: 1 }, "kit-reviewer")).cards[0];
  assert.deepEqual([top.standing_hash, top.needs_evidence_on_yes], [null, true]);
  const withheld = ok(await call("query", "batchReview:batchCards", { batch_id: BR.batch.batch_id, limit: 1 }, "kit-reviewer")).cards[0];
  assert.equal(withheld.coordinates_withheld, true);
});

test("a correction is a new disposition naming the one it supersedes, plus a correction entry", async () => {
  const base = { expectedUserKey: userKey, ...cardArgs(MAIN, 1), disposition: "disagreed", note: "Synthetic: the building is a shop now.", checks_ticked: [] };
  refused(await call("mutation", "batchReview:decide", { ...base, client_key: `k-${RUN}-c0` }, "kit-reviewer"), /already has a decision/);
  const fixed = ok(await call("mutation", "batchReview:decide", { ...base, replaces: firstHash, client_key: `k-${RUN}-c1` }, "kit-reviewer"));
  const history = ok(await call("query", "batchReview:cardHistory", { batch_id: MAIN.batch.batch_id, candidate_ref: MAIN.cards[1].candidate_ref }, "kit-reviewer"));
  assert.deepEqual(history.map((e) => e.kind), ["correction", "disposition", "disposition"]);
  assert.deepEqual(history[0].payload, { supersedes: firstHash, by: fixed.entry_hash });
  assert.equal(history[1].payload.replaces, firstHash);
  assert.equal(history[0].parent_hash, history[1].entry_hash);
  refused(await call("mutation", "batchReview:decide", { ...base, replaces: firstHash, client_key: `k-${RUN}-c2` }, "kit-reviewer"), /changed since it was shown/);
});

test("later and hold are events, never dispositions, and each is undone in one call", async () => {
  const c = cardArgs(MAIN, 2);
  ok(await call("mutation", "batchReview:later", { expectedUserKey: userKey, ...c, note: "check tomorrow", client_key: `k-${RUN}-l1` }, "kit-reviewer"));
  let list = ok(await call("query", "batchReview:listBatches", {}, "kit-reviewer"));
  assert.equal(list.find((b) => b.batch_id === MAIN.batch.batch_id).counts.later, 1);
  assert.equal(list.find((b) => b.batch_id === MAIN.batch.batch_id).counts.needs_you, 4);
  ok(await call("mutation", "batchReview:later", { expectedUserKey: userKey, ...c, undo: true, client_key: `k-${RUN}-l2` }, "kit-reviewer"));
  // later on a Ready card moves it to Needs you until it is undone
  const ready = cardArgs(MAIN, 25);
  const countsOf = async () => ok(await call("query", "batchReview:listBatches", {}, "kit-reviewer")).find((b) => b.batch_id === MAIN.batch.batch_id).counts;
  const rowOf = async () => ok(await call("query", "batchReview:batchCards", { batch_id: MAIN.batch.batch_id, after_seq: 25, limit: 1 }, "kit-reviewer")).cards[0];
  ok(await call("mutation", "batchReview:later", { expectedUserKey: userKey, ...ready, client_key: `k-${RUN}-l3` }, "kit-reviewer"));
  assert.deepEqual(await countsOf(), { needs_you: 5, ready: 24, other: 1, decided: 1, later: 1 });
  assert.equal((await rowOf()).list_group, "needs_you");
  ok(await call("mutation", "batchReview:later", { expectedUserKey: userKey, ...ready, undo: true, client_key: `k-${RUN}-l4` }, "kit-reviewer"));
  assert.deepEqual(await countsOf(), { needs_you: 4, ready: 25, other: 1, decided: 1, later: 0 });
  assert.equal((await rowOf()).list_group, "ready");
  ok(await call("mutation", "batchReview:holdBatch", { expectedUserKey: leadKey, batch_id: MAIN.batch.batch_id, reason: "Synthetic: waiting on a source answer.", client_key: `k-${RUN}-h1` }, "kit-lead"));
  list = ok(await call("query", "batchReview:listBatches", {}, "kit-reviewer"));
  assert.match(list.find((b) => b.batch_id === MAIN.batch.batch_id).hold.reason, /waiting/);
  const history = ok(await call("query", "batchReview:cardHistory", { batch_id: MAIN.batch.batch_id, candidate_ref: c.candidate_ref }, "kit-reviewer"));
  assert.deepEqual(history.map((e) => e.kind), ["later_undone", "later"]);
  const shown = ok(await call("query", "batchReview:card", { batch_id: MAIN.batch.batch_id, candidate_ref: c.candidate_ref }, "kit-reviewer"));
  assert.equal(shown.standing, null);
  assert.equal(shown.decided, null);
});

test("option two: the draw is sample_settled's, and the sign-off is refused under a hold, with three wrong, and for a batch whose policy allows no group sign-off", async () => {
  const draw = ok(await call("query", "batchReview:sampleDraw", { batch_id: MAIN.batch.batch_id }, "kit-lead"));
  assert.equal(draw.draw, 3);
  assert.equal(draw.population_kind, "eligible");
  const population = MAIN.cards.filter((c) => c.sample === "eligible").map((c) => c.candidate_ref);
  assert.equal(draw.seed, sampleSeed(MAIN.batch.batch_id, 3).toString());
  assert.deepEqual(draw.refs, drawRefs(population, 20, sampleSeed(MAIN.batch.batch_id, 3)));
  const results = (wrong) => draw.refs.map((ref, i) => ({ candidate_ref: ref, wrong: i < wrong }));
  const sign = (wrong, key, who = "kit-lead", k = leadKey) => call("mutation", "batchReview:signOff", { expectedUserKey: k, batch_id: MAIN.batch.batch_id, draw: 3, sample_results: results(wrong), client_key: key }, who);
  refused(await sign(0, `k-${RUN}-s0`), /on hold/);
  ok(await call("mutation", "batchReview:holdBatch", { expectedUserKey: leadKey, batch_id: MAIN.batch.batch_id, reason: "", undo: true, client_key: `k-${RUN}-h2` }, "kit-lead"));
  refused(await sign(3, `k-${RUN}-s1`), /3 of the 20 sampled cards are wrong; a sample of 20 allows at most 2 wrong/);
  refused(await call("mutation", "batchReview:signOff", { expectedUserKey: leadKey, batch_id: MAIN.batch.batch_id, draw: 3, sample_results: results(0).slice(1), client_key: `k-${RUN}-s2` }, "kit-lead"), /exactly the cards/);
  const signed = ok(await sign(2, `k-${RUN}-s3`));
  assert.equal(signed.duplicate, false);
  const history = ok(await call("query", "batchReview:batchHistory", { batch_id: MAIN.batch.batch_id, limit: 2 }, "kit-lead"));
  assert.deepEqual(history.entries.map((e) => e.kind), ["batch_signoff", "sample_draw"]);
  assert.equal(history.entries[0].payload.wrong, 2);
  assert.equal(history.entries[0].payload.candidates_signed.length, 23, "the two cards marked wrong are not signed");
  for (const r of results(2).filter((x) => x.wrong)) assert.ok(!history.entries[0].payload.candidates_signed.includes(r.candidate_ref));
  const mxDraw = ok(await call("query", "batchReview:sampleDraw", { batch_id: MX.batch.batch_id }, "kit-lead"));
  refused(await call("mutation", "batchReview:signOff", { expectedUserKey: leadKey, batch_id: MX.batch.batch_id, draw: mxDraw.draw, sample_results: mxDraw.refs.map((r) => ({ candidate_ref: r, wrong: false })), client_key: `k-${RUN}-s4` }, "kit-lead"), /never signed off together/);
  const mxYes = ok(await call("mutation", "batchReview:decide", { expectedUserKey: userKey, ...cardArgs(MX, 1), disposition: "agreed", note: "Synthetic evidence for a yes.", checks_ticked: [], client_key: `k-${RUN}-mx1` }, "kit-reviewer"));
  const mxCard = ok(await call("query", "batchReview:card", { batch_id: MX.batch.batch_id, candidate_ref: MX.cards[1].candidate_ref }, "kit-reviewer"));
  assert.equal(mxCard.standing.entry_hash, mxYes.entry_hash);
  assert.equal(mxCard.standing.payload.release_on_return, false);
  assert.equal(mxCard.standing.payload.licence_status, "needs_review");
});

test("a sample of 3 allows none wrong; a signed-off batch says so and refuses another; the lead is recorded as the lead", async () => {
  const small = syntheticBatch(`syn-small-${RUN} batch-01`, `syn-small-${RUN}`, 4, { needsYou: 1 });
  assert.ok(importAll(small).ok);
  const draw = ok(await call("query", "batchReview:sampleDraw", { batch_id: small.batch.batch_id }, "kit-lead"));
  assert.equal(draw.refs.length, 3);
  const sign = (wrongCount, key) => call("mutation", "batchReview:signOff", { expectedUserKey: leadKey, batch_id: small.batch.batch_id, draw: draw.draw, sample_results: draw.refs.map((r, i) => ({ candidate_ref: r, wrong: i < wrongCount })), client_key: key }, "kit-lead");
  refused(await sign(1, `k-${RUN}-small1`), /1 of the 3 sampled cards is wrong; a sample of 3 allows none wrong/);
  ok(await sign(0, `k-${RUN}-small0`));
  const listed = ok(await call("query", "batchReview:listBatches", {}, "kit-lead")).find((b) => b.batch_id === small.batch.batch_id);
  assert.ok(listed.signoff, "the batch list carries the sign-off");
  assert.equal(listed.counts.ready, 0, "the signed cards leave Ready");
  refused(await sign(0, `k-${RUN}-small2`), /already signed off/);
  const history = ok(await call("query", "batchReview:batchHistory", { batch_id: small.batch.batch_id, limit: 1 }, "kit-lead"));
  assert.equal(history.entries[0].kind, "batch_signoff");
  assert.equal(history.entries[0].actor.role, "pi", "the lead's role is recorded, not reviewer");
});

test("a name or location correction goes with a yes: refused with no or can't tell", async () => {
  for (const [disposition, edit, k] of [["disagreed", { location_edit: { lat: -41.3, lon: 174.8 } }, "x1"], ["not_considered", { name_edit: "Another name" }, "x2"]]) {
    refused(await call("mutation", "batchReview:decide", { expectedUserKey: userKey, ...cardArgs(MAIN, 20), disposition, note: "Synthetic evidence for the answer.", checks_ticked: [], ...edit, client_key: `k-${RUN}-${k}` }, "kit-reviewer"), /correction goes with a yes/);
  }
  // a location correction needs evidence of 8 characters or more, even on a card whose yes needs none
  for (const [note, k] of [["", "x3"], ["moved", "x4"]]) {
    refused(await call("mutation", "batchReview:decide", { expectedUserKey: userKey, ...cardArgs(MAIN, 20), disposition: "agreed", note, checks_ticked: [], location_edit: { lat: -41.3, lon: 174.8 }, client_key: `k-${RUN}-${k}` }, "kit-reviewer"), /location correction needs evidence/);
  }
});

// g4 and decision 11: the sign-off population is the eligible settled cards
// not decided one by one. a yes or a no on a Ready card takes it out (the
// local plan counts it settled); a can't tell leaves it in. a sign-off sent
// again after its append adds nothing, and its key is stable
test("g4: a Ready card decided one by one leaves the draw and the sign-off; a retried sign-off adds nothing", async () => {
  const g4 = syntheticBatch(`syn-g4-${RUN} batch-01`, `syn-g4-${RUN}`, 30, { needsYou: 5 });
  assert.ok(importAll(g4).ok);
  const eligible = g4.cards.filter((c) => c.sample === "eligible").map((c) => c.candidate_ref);
  assert.equal(eligible.length, 25);
  const decide = (i, disposition, k) => call("mutation", "batchReview:decide", { expectedUserKey: userKey, ...cardArgs(g4, i), disposition, note: "Synthetic evidence for the g4 test.", checks_ticked: [], client_key: `k-${RUN}-g4-${k}` }, "kit-reviewer");
  ok(await decide(10, "agreed", "yes"));
  ok(await decide(11, "not_considered", "unsure"));
  const remaining = eligible.filter((ref) => ref !== g4.cards[10].candidate_ref).sort();
  const draw = ok(await call("query", "batchReview:sampleDraw", { batch_id: g4.batch.batch_id }, "kit-reviewer"));
  assert.equal(draw.population_kind, "eligible");
  assert.equal(draw.population_size, 24);
  assert.deepEqual(draw.refs, drawRefs(remaining, 20, sampleSeed(g4.batch.batch_id, 1)));
  assert.ok(!draw.refs.includes(g4.cards[10].candidate_ref));
  const args = { expectedUserKey: userKey, batch_id: g4.batch.batch_id, draw: draw.draw, sample_results: draw.refs.map((r, i) => ({ candidate_ref: r, wrong: i === 0 })), client_key: `k-${RUN}-g4-sign` };
  const signed = ok(await call("mutation", "batchReview:signOff", args, "kit-reviewer"));
  const before = ok(await call("query", "batchReview:verifyChain", { batch_id: g4.batch.batch_id }, "kit-reviewer"));
  // the receipt was lost: the panel sends the same sign-off again
  const again = ok(await call("mutation", "batchReview:signOff", args, "kit-reviewer"));
  assert.deepEqual(again, { ...signed, duplicate: true });
  const after = ok(await call("query", "batchReview:verifyChain", { batch_id: g4.batch.batch_id }, "kit-reviewer"));
  assert.equal(after.count, before.count, "a retried sign-off adds no entry");
  assert.equal(after.head_hash, before.head_hash);
  const history = ok(await call("query", "batchReview:batchHistory", { batch_id: g4.batch.batch_id, limit: 2 }, "kit-reviewer"));
  const [signoff, recorded] = history.entries;
  assert.deepEqual([signoff.kind, recorded.kind], ["batch_signoff", "sample_draw"]);
  const signedExpected = remaining.filter((ref) => ref !== draw.refs[0]);
  assert.deepEqual(signoff.payload.candidates_signed, signedExpected, "the signed cards are the eligible ones not decided one by one, less the one marked wrong");
  assert.ok(signoff.payload.candidates_signed.includes(g4.cards[11].candidate_ref) || draw.refs[0] === g4.cards[11].candidate_ref, "a can't tell stays in the population");
  assert.equal(signoff.payload.signoff_key, objectHash({ schema: "batch-review-signoff/1", batch_id: g4.batch.batch_id, draw: draw.draw, candidates_signed: signedExpected }));
  assert.deepEqual(recorded.payload.refs, draw.refs);
  assert.equal(recorded.payload.population_size, 24);
  assert.equal(signoff.actor.role, "reviewer", "a reviewer's sign-off is recorded as the reviewer's");
  const listed = ok(await call("query", "batchReview:listBatches", {}, "kit-reviewer")).find((b) => b.batch_id === g4.batch.batch_id);
  // the card marked wrong is not signed: it moves from Ready to Needs you, to be decided one by one
  assert.deepEqual({ needs_you: listed.counts.needs_you, ready: listed.counts.ready, other: listed.counts.other }, { needs_you: 6, ready: 0, other: 24 });
  const served = [];
  for (let after = 0; after !== null;) {
    const page = ok(await call("query", "batchReview:batchCards", { batch_id: g4.batch.batch_id, after_seq: after }, "kit-reviewer"));
    served.push(...page.cards);
    after = page.next_seq;
  }
  assert.equal(served.find((c) => c.candidate_ref === draw.refs[0]).list_group, "needs_you", "the card marked wrong is served under Needs you");
  assert.deepEqual(groupTotals(served), { needs_you: 6, ready: 0, other: 24 }, "the served groups add up to the counts");
});

// b9: every read enforces the allow-list. a batch stored and then taken off
// the deployment's list is invisible to every read, as to listBatches
function getEnv(name) {
  assertOverlayLocal();
  const run = spawnSync(join(OVERLAY, "node_modules", ".bin", "convex"), ["env", "get", name], { cwd: OVERLAY, env: convexEnv(), encoding: "utf8" });
  return run.status === 0 && run.stdout.trim() ? run.stdout.trim() : null;
}

test("b9: a batch off the allow-list is invisible to every read", { timeout: 60000 }, async () => {
  const name = "POW_BATCH_REVIEW_ALLOW";
  const original = getEnv(name);
  const off = syntheticBatch(`offlist-${RUN} batch-01`, `offlist-${RUN}`, 2);
  const ref = off.cards[0].candidate_ref;
  const reads = async () => ({
    listed: ok(await call("query", "batchReview:listBatches", {}, "kit-reviewer")).some((b) => b.batch_id === off.batch.batch_id),
    cards: ok(await call("query", "batchReview:batchCards", { batch_id: off.batch.batch_id }, "kit-reviewer")).cards.length,
    card: ok(await call("query", "batchReview:card", { batch_id: off.batch.batch_id, candidate_ref: ref }, "kit-reviewer")),
    cardHistory: ok(await call("query", "batchReview:cardHistory", { batch_id: off.batch.batch_id, candidate_ref: ref }, "kit-reviewer")).length,
    batchHistory: ok(await call("query", "batchReview:batchHistory", { batch_id: off.batch.batch_id }, "kit-reviewer")).entries.length,
  });
  const until = async (test) => {
    for (let i = 0; i < 40; i += 1) {
      const r = await reads();
      if (test(r)) return r;
      await new Promise((done) => setTimeout(done, 250));
    }
    return reads();
  };
  setEnv(name, [original, off.batch.batch_id].filter(Boolean).join(","));
  try {
    let imported = importAll(off);
    for (let i = 0; i < 20 && !imported.ok; i += 1) {
      await new Promise((done) => setTimeout(done, 250));
      imported = importAll(off);
    }
    assert.ok(imported.ok, imported.out);
    ok(await call("mutation", "batchReview:decide", { expectedUserKey: userKey, ...cardArgs(off, 1), disposition: "agreed", note: "", checks_ticked: [], client_key: `k-${RUN}-off1` }, "kit-reviewer"));
    const shown = await until((r) => r.listed);
    assert.equal(shown.cards, 2);
    assert.ok(shown.card);
  } finally {
    setEnv(name, original);
  }
  const hidden = await until((r) => !r.listed);
  assert.deepEqual(hidden, { listed: false, cards: 0, card: null, cardHistory: 0, batchHistory: 0 });
  refused(await call("query", "batchReview:verifyChain", { batch_id: off.batch.batch_id }, "kit-reviewer"), /not on the preview/);
  refused(await call("query", "batchReview:sampleDraw", { batch_id: off.batch.batch_id }, "kit-reviewer"), /not on the preview/);
  refused(await call("mutation", "batchReview:decide", { expectedUserKey: userKey, ...cardArgs(off, 0), disposition: "agreed", note: "Synthetic evidence for a yes.", checks_ticked: [], client_key: `k-${RUN}-off2` }, "kit-reviewer"), /allow-list/);
});

test("the chain verifies, history is newest first with parent hashes, and the export returns it in order", async () => {
  const chain = ok(await call("query", "batchReview:verifyChain", { batch_id: MAIN.batch.batch_id }, "kit-reviewer"));
  assert.equal(chain.ok, true, JSON.stringify(chain));
  const all = ok(await call("query", "batchReview:batchHistory", { batch_id: MAIN.batch.batch_id, limit: 200 }, "kit-reviewer"));
  assert.equal(all.entries.length, chain.count);
  for (let i = 0; i + 1 < all.entries.length; i += 1) {
    assert.equal(all.entries[i].seq, all.entries[i + 1].seq + 1);
    assert.equal(all.entries[i].parent_hash, all.entries[i + 1].entry_hash);
  }
  assert.equal(all.entries.at(-1).parent_hash, null);
  assert.equal(all.entries.filter((e) => e.kind === "disposition").length, 2);
  const exported = runInternal("batchReview:exportEntries", { batch_id: MAIN.batch.batch_id });
  assert.ok(exported.ok, exported.out);
  // a reviewer's evidenced yes on a card whose yes releases keeps the reviewer as its actor, in history and in the export
  const released = exported.value.entries.find((e) => e.kind === "disposition" && e.payload.release_on_return === true);
  assert.ok(released, "the reviewer's releasing yes is exported");
  assert.deepEqual({ user_key: released.actor.user_key, role: released.actor.role }, { user_key: userKey, role: "reviewer" });
  assert.deepEqual(all.entries.find((e) => e.entry_hash === released.entry_hash).actor, released.actor);
  assert.deepEqual(exported.value.entries.map((e) => e.entry_hash), [...all.entries].reverse().map((e) => e.entry_hash));
  assert.equal(exported.value.chain.ok, true);
  const after = runInternal("batchReview:exportEntries", { batch_id: MAIN.batch.batch_id, after_hash: all.entries[1].entry_hash });
  assert.deepEqual(after.value.entries.map((e) => e.entry_hash), [all.entries[0].entry_hash]);
});

// the preview passphrase switch (b6), on the kit's loopback backend with the
// preview route (run.mjs --preview): on, the route mints; off
// (PREVIEW_PASSPHRASE_OFF=1), it answers 403 to everything and the config
// route says so; the config names no workos client while workos is off.
// registered only in a --preview run, which sets the passphrase
function setEnv(name, value) {
  assertOverlayLocal();
  const run = spawnSync(join(OVERLAY, "node_modules", ".bin", "convex"), value === null ? ["env", "remove", name] : ["env", "set", name, value], { cwd: OVERLAY, env: convexEnv(), encoding: "utf8" });
  assert.equal(run.status, 0, `${run.stdout}${run.stderr}`);
}
const passphrase = process.env.POW_KIT_PREVIEW_PASSPHRASE;
const origin = process.env.POW_KIT_PREVIEW_ORIGIN;
const site = `http://127.0.0.1:${process.env.POW_KIT_SITE_PORT || 3261}`;

const mint = () => fetch(`${site}/preview/token`, { method: "POST", headers: { "content-type": "application/json", origin }, body: JSON.stringify({ subject: "kit-lead", passphrase }) });
const config = async () => (await fetch(`${site}/preview/config`, { headers: { origin } })).json();

if (passphrase) {
  test("b6: the lead's switch turns the passphrase stand-in off (403) and on again", async () => {
    assert.equal((await mint()).status, 200);
    assert.deepEqual(await config(), { workos_client_id: null, passphrase: true });
    setEnv("PREVIEW_PASSPHRASE_OFF", "1");
    try {
      let status = 0;
      for (let i = 0; i < 20 && status !== 403; i += 1) {
        status = (await mint()).status;
        if (status !== 403) await new Promise((r) => setTimeout(r, 250));
      }
      assert.equal(status, 403);
      const off = await fetch(`${site}/preview/token`, { method: "POST", headers: { "content-type": "application/json", origin }, body: JSON.stringify({ subject: "kit-lead", passphrase: "wrong" }) });
      assert.equal(off.status, 403, "a wrong passphrase is refused before it is compared");
      assert.equal((await config()).passphrase, false);
    } finally {
      setEnv("PREVIEW_PASSPHRASE_OFF", null);
    }
    assert.equal((await mint()).status, 200);
  });
}

// the preview's workos sign-in in a browser (b6), with workos stood in by
// routes: pkce with s256 from the simulated branch alias host, the callback's
// state check and exchange, the session saved under the preview's key, the
// silent renewal of an expired session, sign-out at workos, and the
// passphrase section hidden when the lead switches it off. on the kit's own
// host (as on religionmap.org) the page offers no workos sign-in and calls
// nothing at workos. no real client id or account
const ROOT = resolve(process.env.POW_KIT_ROOT || process.cwd());
const ALIAS = "https://kit-preview.places-of-worship.pages.dev";
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png" };
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
const fakeJwt = (claims) => `${b64({ alg: "RS256", typ: "JWT" })}.${b64(claims)}.c2lnbmF0dXJl`;

// the b6 browser tests run in every engine the kit was asked for (chromium
// and webkit in continuous integration) that this machine holds
const B6_ENGINES = (process.env.POW_KIT_ENGINES || "chromium").split(",").map((s) => s.trim()).filter((e) => e && engineInstalled(e));

async function workosStage({ passphrase = false, engine = "chromium" } = {}) {
  const browser = await launch(engine);
  const context = await browser.newContext({ viewport: { width: 375, height: 812 } });
  const seen = { authorize: [], authenticate: [], logout: [], other: [] };
  await context.route(() => true, async (route) => {
    const url = new URL(route.request().url());
    if (url.origin === ALIAS) {
      const path = decodeURIComponent(url.pathname);
      let file = resolve(ROOT, `.${path.endsWith("/") ? `${path}index.html` : path}`);
      // as cloudflare pages: an html page is served at its extensionless address
      if (!existsSync(file) && !extname(file) && existsSync(`${file}.html`)) file = `${file}.html`;
      if (!file.startsWith(ROOT) || !existsSync(file)) return route.fulfill({ status: 404, body: "not found" });
      return route.fulfill({ status: 200, contentType: TYPES[extname(file)] || "application/octet-stream", body: readFileSync(file) });
    }
    if (url.origin === "https://bold-fly-61.convex.site" && url.pathname === "/preview/config") {
      return route.fulfill({ status: 200, contentType: "application/json", headers: { "access-control-allow-origin": ALIAS }, body: JSON.stringify({ workos_client_id: "client_synthetic_kit", passphrase }) });
    }
    if (url.origin === "https://api.workos.com" && url.pathname === "/user_management/authorize") {
      seen.authorize.push(Object.fromEntries(url.searchParams));
      const back = new URL(url.searchParams.get("redirect_uri"));
      back.search = new URLSearchParams({ code: "code_synthetic", state: url.searchParams.get("state") }).toString();
      // workos answers with a redirect; a fulfilled redirect is followed
      // outside the routes, so the stand-in sends the browser on by script
      return route.fulfill({ status: 200, contentType: "text/html", body: `<script>location.replace(${JSON.stringify(back.href)})</script>` });
    }
    if (url.origin === "https://api.workos.com" && url.pathname === "/user_management/authenticate") {
      if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers: { "access-control-allow-origin": ALIAS, "access-control-allow-headers": "content-type", "access-control-allow-methods": "POST" } });
      const body = JSON.parse(route.request().postData() || "{}");
      seen.authenticate.push(body);
      const now = Math.floor(Date.now() / 1000);
      const token = fakeJwt({ iss: "https://api.workos.com/user_management/client_synthetic_kit", sub: "user_synthetic", sid: "session_synthetic", org_id: "org_synthetic", iat: now, exp: now + 300, n: seen.authenticate.length });
      return route.fulfill({ status: 200, contentType: "application/json", headers: { "access-control-allow-origin": ALIAS }, body: JSON.stringify({ access_token: token, refresh_token: `refresh_${seen.authenticate.length}`, user: { id: "user_synthetic" } }) });
    }
    if (url.origin === "https://api.workos.com" && url.pathname === "/user_management/sessions/logout") {
      seen.logout.push(Object.fromEntries(url.searchParams));
      return route.fulfill({ status: 200, contentType: "text/html", body: "<p>signed out</p>" });
    }
    seen.other.push(url.origin);
    return route.abort();
  });
  return { browser, context, seen };
}

for (const engine of B6_ENGINES) test(`b6 (${engine}): workos pkce sign-in, renewal and sign-out on the branch alias host, with workos stood in`, { timeout: 120000 }, async () => {
  const { browser, context, seen } = await workosStage({ engine });
  try {
    const page = await context.newPage();
    const back = `${ALIAS}/apps/global/?from=sign-in`;
    await page.goto(`${ALIAS}/apps/global/sign-in.html?return=${encodeURIComponent(back)}`);
    await page.locator("#sign-in-workos-start").waitFor({ state: "visible" });
    assert.equal(await page.locator("#sign-in-preview").isHidden(), true, "the passphrase section is hidden when switched off");
    assert.equal(await page.locator("#sign-in-portal-row").isHidden(), true);
    await Promise.all([page.waitForURL((u) => u.href.startsWith(back)), page.locator("#sign-in-workos-start").click()]);
    const [authorize] = seen.authorize;
    assert.equal(authorize.client_id, "client_synthetic_kit");
    assert.equal(authorize.redirect_uri, `${ALIAS}/apps/global/callback`, "the extensionless address pages serves without a redirect");
    assert.equal(authorize.code_challenge_method, "S256");
    assert.equal(authorize.response_type, "code");
    const [exchange] = seen.authenticate;
    assert.equal(exchange.grant_type, "authorization_code");
    assert.equal(exchange.code, "code_synthetic");
    assert.equal(createHash("sha256").update(exchange.code_verifier).digest("base64url"), authorize.code_challenge, "the verifier answers the challenge");
    assert.equal(exchange.client_secret, undefined, "a public client sends no secret");
    const saved = JSON.parse(await page.evaluate(() => localStorage.getItem("powConvexAuth:preview:v1")));
    assert.equal(saved.provider, "workos");
    assert.equal(saved.refresh_token, "refresh_1");
    assert.equal(await page.evaluate(() => localStorage.getItem("powConvexAuth:v1")), null, "the portals' key is never written");

    // a callback whose state this browser did not send is refused
    await page.goto(`${ALIAS}/apps/global/callback?code=code_other&state=forged`);
    await page.locator("#sign-in-state").filter({ hasText: "did not finish" }).waitFor();
    assert.equal(seen.authenticate.length, 1);

    // an expired session renews without asking again
    await page.evaluate(() => {
      const s = JSON.parse(localStorage.getItem("powConvexAuth:preview:v1"));
      const [h, , sig] = s.token.split(".");
      const body = btoa(JSON.stringify({ sub: "user_synthetic", sid: "session_synthetic", org_id: "org_synthetic", exp: 1 })).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
      localStorage.setItem("powConvexAuth:preview:v1", JSON.stringify({ ...s, token: `${h}.${body}.${sig}` }));
    });
    await Promise.all([page.waitForURL((u) => u.href.startsWith(back)), page.goto(`${ALIAS}/apps/global/sign-in.html?return=${encodeURIComponent(back)}`)]);
    const renewal = seen.authenticate[1];
    assert.deepEqual({ grant_type: renewal.grant_type, refresh_token: renewal.refresh_token, organization_id: renewal.organization_id }, { grant_type: "refresh_token", refresh_token: "refresh_1", organization_id: "org_synthetic" });
    assert.equal(JSON.parse(await page.evaluate(() => localStorage.getItem("powConvexAuth:preview:v1"))).refresh_token, "refresh_2");

    // sign-out clears the session and ends it at workos
    await Promise.all([page.waitForURL((u) => u.origin === "https://api.workos.com"), page.goto(`${ALIAS}/apps/global/sign-in.html?sign_out=1`)]);
    assert.deepEqual(seen.logout, [{ session_id: "session_synthetic", return_to: `${ALIAS}/apps/global/sign-in` }], "workos returns to the preview's own sign-in page, never the live site");
    await page.goto(`${ALIAS}/apps/global/sign-in.html`);
    assert.equal(await page.evaluate(() => localStorage.getItem("powConvexAuth:preview:v1")), null);
    assert.deepEqual([...new Set(seen.other)].filter((o) => !/maptiler|placemap|openstreetmap/.test(o)), []);
  } finally {
    await browser.close();
  }
});

// round 3 (c4): a decision ends a park with Later. a parked Ready card sits in
// Needs you; a yes clears the park, takes it off the parked count and moves it
// out; a can't tell on a parked Needs you card clears the park and leaves it
// in Needs you; neither writes a later_undone entry
test("c4: a decision clears Later on the card and decrements the batch's parked count", async () => {
  const b = syntheticBatch(`syn-later-${RUN} batch-01`, `syn-later-${RUN}`, 6, { needsYou: 3 });
  assert.ok(importAll(b).ok);
  const key = ok(await call("query", "placeChanges:session", {}, "kit-reviewer")).user_key;
  const counts = async () => ok(await call("query", "batchReview:listBatches", {}, "kit-reviewer")).find((x) => x.batch_id === b.batch.batch_id).counts;
  const later = (i, k) => call("mutation", "batchReview:later", { expectedUserKey: key, ...cardArgs(b, i), client_key: `k-${RUN}-c4l-${k}` }, "kit-reviewer");
  const decide = (i, disposition, k) => call("mutation", "batchReview:decide", { expectedUserKey: key, ...cardArgs(b, i), disposition, note: "Synthetic evidence for the later test.", checks_ticked: [], client_key: `k-${RUN}-c4d-${k}` }, "kit-reviewer");
  const start = await counts();
  // card 5 is Ready, card 3 Needs you (card 1 carries a flag)
  ok(await later(4, "a"));
  ok(await later(2, "b"));
  let now = await counts();
  assert.equal(now.later, 2);
  assert.equal(now.needs_you, start.needs_you + 1, "the parked Ready card moved to Needs you");
  assert.equal(now.ready, start.ready - 1);
  ok(await decide(4, "agreed", "a"));
  now = await counts();
  assert.equal(now.later, 1, "the yes took the card off the parked count");
  assert.equal(now.needs_you, start.needs_you, "and out of Needs you");
  assert.equal(now.other, start.other + 1);
  const yesCard = ok(await call("query", "batchReview:card", { batch_id: b.batch.batch_id, candidate_ref: b.cards[4].candidate_ref }, "kit-reviewer"));
  assert.equal(yesCard.later, false);
  ok(await decide(2, "not_considered", "b"));
  now = await counts();
  assert.equal(now.later, 0);
  assert.equal(now.needs_you, start.needs_you, "a can't tell leaves the Needs you card there");
  const slimRows = await servedCards(b.batch.batch_id);
  assert.deepEqual(slimRows.filter((c) => c.later).map((c) => c.candidate_ref), []);
  assert.deepEqual(groupTotals(slimRows), { needs_you: now.needs_you, ready: now.ready, other: now.other }, "the served groups add up to the counts");
  const history = ok(await call("query", "batchReview:batchHistory", { batch_id: b.batch.batch_id }, "kit-reviewer"));
  assert.equal(history.entries.filter((e) => e.kind === "later_undone").length, 0, "the decision is the record; no later_undone is written");
  // undoing a park the decision ended is refused: nothing is parked
  refused(await call("mutation", "batchReview:later", { expectedUserKey: key, ...cardArgs(b, 4), undo: true, client_key: `k-${RUN}-c4u` }, "kit-reviewer"), /not parked/);
});

for (const engine of B6_ENGINES) test(`b6 (${engine}): with the passphrase on, both ways show; the kit's own host offers no workos and calls nothing there`, { timeout: 120000 }, async () => {
  const { browser, context, seen } = await workosStage({ passphrase: true, engine });
  try {
    const page = await context.newPage();
    await page.goto(`${ALIAS}/apps/global/sign-in.html`);
    await page.locator("#sign-in-workos-start").waitFor({ state: "visible" });
    await page.locator("#sign-in-preview").waitFor({ state: "visible" });
  } finally {
    await browser.close();
  }
  if (!process.env.POW_KIT_SITE) return;
  const plain = await launch(engine);
  try {
    const ctx = await plain.newContext();
    const workos = [];
    await ctx.route((u) => u.hostname === "api.workos.com", (route) => { workos.push(route.request().url()); return route.abort(); });
    const page = await ctx.newPage();
    await page.goto(`${process.env.POW_KIT_SITE}/apps/global/sign-in.html`);
    await page.locator("#sign-in-test").waitFor({ state: "visible" });
    assert.equal(await page.locator("#sign-in-workos").isHidden(), true);
    await page.goto(`${process.env.POW_KIT_SITE}/apps/global/callback?code=x&state=y`);
    await page.locator("#sign-in-state").filter({ hasText: "preview of the site only" }).waitFor();
    assert.deepEqual(workos, []);
  } finally {
    await plain.close();
  }
});

// switchToPreview: a batch imported for the local screen moves to the preview
// under its own import digest while it has no entry, sign-off or hold; only
// its review location changes, and the preview then accepts a decision on it
test("switchToPreview moves a clean local batch to the preview, refuses otherwise, and the preview then takes a decision", async () => {
  const b = syntheticBatch(`syn-switch-${RUN} batch-01`, `syn-switch-${RUN}`, 4, { location: "local" });
  assert.ok(importAll(b).ok);
  const id = b.batch.batch_id;
  const digest = b.batch.import_digest;
  const key = ok(await call("query", "placeChanges:session", {}, "kit-reviewer")).user_key;
  const decide = (k) => call("mutation", "batchReview:decide", { expectedUserKey: key, ...cardArgs(b, 1), disposition: "agreed", note: "", checks_ticked: [], client_key: `k-${RUN}-sw-${k}` }, "kit-reviewer");
  refused(await decide("a"), /local screen/);
  const listed = async () => ok(await call("query", "batchReview:listBatches", {}, "kit-reviewer")).find((x) => x.batch_id === id);
  const beforeRow = await listed();
  const beforeCards = await servedCards(id);

  const missing = runInternal("batchReview:switchToPreview", { batch_id: `syn-missing-${RUN} batch-01`, expected_import_digest: digest });
  assert.equal(missing.ok, false);
  assert.match(missing.out, /is not on the preview/);
  const wrong = runInternal("batchReview:switchToPreview", { batch_id: id, expected_import_digest: `sha256:${"0".repeat(64)}` });
  assert.equal(wrong.ok, false);
  assert.match(wrong.out, /import digest does not match/);
  // a batch with entries (MAIN has decisions, a hold undone and a sign-off) is refused
  const busy = runInternal("batchReview:switchToPreview", { batch_id: MAIN.batch.batch_id, expected_import_digest: MAIN.batch.import_digest });
  assert.equal(busy.ok, false);
  assert.match(busy.out, /has entries/);

  const switched = runInternal("batchReview:switchToPreview", { batch_id: id, expected_import_digest: digest });
  assert.ok(switched.ok, switched.out);
  assert.deepEqual(switched.value, {
    batch_id: id,
    before: { review_location: "local", import_digest: digest, entry_count: 0, head_hash: null, signoff: null, hold: null },
    after: { review_location: "preview", import_digest: digest, entry_count: 0, head_hash: null, signoff: null, hold: null },
  });
  const afterRow = await listed();
  assert.deepEqual(afterRow.counts, beforeRow.counts, "the counts are untouched");
  assert.deepEqual(await servedCards(id), beforeCards, "the cards are untouched");

  const again = runInternal("batchReview:switchToPreview", { batch_id: id, expected_import_digest: digest });
  assert.equal(again.ok, false);
  assert.match(again.out, /already reviewed on the preview/);
  // a re-import naming the old location is refused, as any changed batch is
  assert.equal(importAll(b).ok, false);

  const decided = ok(await decide("b"));
  assert.equal(decided.duplicate, false);
  assert.equal(ok(await call("query", "batchReview:card", { batch_id: id, candidate_ref: b.cards[1].candidate_ref }, "kit-reviewer")).standing.entry_hash, decided.entry_hash);
  const after = runInternal("batchReview:switchToPreview", { batch_id: id, expected_import_digest: digest });
  assert.equal(after.ok, false);
  assert.match(after.out, /has entries/);
});
