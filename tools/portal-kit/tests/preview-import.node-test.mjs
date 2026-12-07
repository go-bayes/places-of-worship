// the real import's guards (round 1 of the batch-review climb, p2 and p3),
// with a stand-in planner and a stand-in cli: refused without --real or with
// a path inside the repository; every call guarded before any is sent; each
// sent to the preview alone without the deployment variables; and the
// read-back scan of the preview's tables and logs. no deployment is reached
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { MAX_ARGS_BYTES, checkDataPath, guardPlan, runImport } from "../preview/import.mjs";
import { TABLES, runScan } from "../preview/scan.mjs";
import { EXCLUDED_SENTINEL as DERBYSHIRE } from "../preview/guard.mjs";
import { SENTINEL_STRINGS, cleanNameOnlyCard, sentinelCard, sentinelImportCards, sentinelVariants, strippedCard } from "../preview/sentinels.mjs";

const repo = fileURLToPath(new URL("../../../", import.meta.url));
const data = mkdtempSync(join(tmpdir(), "preview-import-data-"));
writeFileSync(join(data, "synthetic.json"), "{}");
const inherited = { PATH: process.env.PATH, CONVEX_DEPLOYMENT: "dev:pastel-goshawk-398", CONVEX_DEPLOY_KEY: "synthetic", CONVEX_URL: "https://pastel-goshawk-398.convex.cloud" };
const never = () => { throw new Error("a command ran"); };
const quiet = () => {};
const carries = (text) => SENTINEL_STRINGS.some((s) => String(text).includes(s));

const nzCard = (i) => ({ candidate_ref: `synthetic-nz-${i}`, name: `Synthetic Chapel ${i}`, location: { lat: -41.2 - i / 100, lon: 174.7 }, card_hash: "a".repeat(64) });
const call = (batch, cards) => ({ path: "batchReview:importBatch", args: { batch, cards } });
const nzBatch = { batch_id: "nz-synthetic-batch-01", source_id: "nz-synthetic", card_count: 2 };
const brBatch = { batch_id: "br-synthetic-batch-01", source_id: "syn-withheld-source", card_count: 1, policy: { coordinates_withheld: true, group_signoff_allowed: true, release_allowed: false, licence_status: "accepted" } };
const cleanPlan = () => [call(nzBatch, [nzCard(1), nzCard(2)]), call(brBatch, [{ ...strippedCard(), source_id: undefined, batch_id: undefined }])];

test("p2: refused without --real, with a missing path, or with a path inside this repository; nothing planned or run", async () => {
  const plan = () => { throw new Error("planned"); };
  await assert.rejects(runImport({ argv: [], env: inherited, spawn: never, plan, log: quiet }), /refused without --real DATA_PATH/);
  await assert.rejects(runImport({ argv: ["--real"], env: inherited, spawn: never, plan, log: quiet }), /name the data with --real/);
  await assert.rejects(runImport({ argv: ["--real", join(data, "absent")], env: inherited, spawn: never, plan, log: quiet }), /does not exist/);
  await assert.rejects(runImport({ argv: ["--real", join(repo, "tools")], env: inherited, spawn: never, plan, log: quiet }), /inside this repository/);
  assert.throws(() => checkDataPath(repo), /inside this repository/);
  assert.equal(checkDataPath(data, repo).endsWith(data.split("/").pop()), true);
});

test("p3: a planned call holding the excluded source, or any sentinel field of a Brazilian card, stops the import before anything is sent", async () => {
  const derby = [call({ ...nzBatch, source_id: DERBYSHIRE }, [nzCard(1)])];
  await assert.rejects(runImport({ argv: ["--real", data], env: inherited, spawn: never, plan: () => derby, log: quiet }), /holds an excluded source/);
  for (const { field, card } of sentinelVariants()) {
    // the card as the planner might send it: under a Brazilian batch, without its own source id
    const { source_id, batch_id, ...bare } = card;
    void source_id; void batch_id;
    const problems = guardPlan([call(brBatch, [bare])]);
    assert.ok(problems.some((p) => p.includes(`.cards[0].${field}`)), `${field} passed the guard`);
    let message = "";
    await assert.rejects(runImport({ argv: ["--real", data], env: inherited, spawn: never, plan: () => [call(brBatch, [bare])], log: quiet }), (e) => { message = e.message; return /refused before any call was sent/.test(e.message); });
    assert.ok(!carries(message), `the refusal for ${field} carries no value`);
  }
});

test("p2: a call to another function, naming a hosted deployment, or too large for the command line, is refused", () => {
  assert.match(guardPlan([{ path: "placeChanges:propose", args: {} }]).join(), /not an import function/);
  assert.match(guardPlan([call({ ...nzBatch, note: "https://pastel-goshawk-398.convex.cloud" }, [])]).join(), /names a hosted deployment/);
  const big = Array.from({ length: Math.ceil(MAX_ARGS_BYTES / 100) + 10 }, (_, i) => ({ ...nzCard(i), pad: "p".repeat(40) }));
  assert.match(guardPlan([call(nzBatch, big)]).join(), /the planner splits them/);
  assert.deepEqual(guardPlan([]), ["the planner returned no calls"]);
  assert.deepEqual(guardPlan(cleanPlan()), []);
});

test("p2: a dry run guards and plans each call on the preview alone, and sends nothing", async () => {
  const lines = [];
  const got = await runImport({ argv: ["--real", data, "--dry-run"], env: inherited, spawn: never, plan: cleanPlan, scan: never, log: (s) => lines.push(s) });
  assert.deepEqual(got, { mode: "dry-run", calls: 2 });
  assert.match(lines.join("\n"), /planned nz-synthetic-batch-01: 2 card\(s\)/);
  assert.match(lines.join("\n"), /none was sent/);
  assert.ok(!lines.join("\n").includes("Synthetic Chapel"), "no card content is printed");
});

test("p2: an import sends each call to bold-fly-61 without the deployment variables, then scans the preview; a live answer stops it", async () => {
  const calls = [];
  const spawn = (cmd, args, opts) => {
    calls.push({ args, env: opts.env });
    return { status: 0, stdout: '{"imported":true}\n', stderr: "" };
  };
  let scanned = false;
  const got = await runImport({ argv: ["--real", data], env: inherited, spawn, plan: cleanPlan, scan: async () => { scanned = true; }, log: quiet });
  assert.deepEqual(got, { mode: "import", calls: 2 });
  assert.ok(scanned, "the read-back scan follows the import");
  for (const c of calls) {
    assert.deepEqual([c.args[0], c.args[1], c.args.at(-2), c.args.at(-1)], ["run", "batchReview:importBatch", "--deployment", "bold-fly-61"]);
    for (const name of ["CONVEX_DEPLOYMENT", "CONVEX_DEPLOY_KEY", "CONVEX_URL"]) assert.equal(c.env[name], undefined, name);
  }
  const live = () => ({ status: 0, stdout: "Running on pastel-goshawk-398", stderr: "" });
  await assert.rejects(runImport({ argv: ["--real", data, "--no-scan"], env: inherited, spawn: live, plan: cleanPlan, log: quiet }), /named the live deployment/);
  const leaky = () => ({ status: 0, stdout: JSON.stringify({ cards: [sentinelCard()] }), stderr: "" });
  await assert.rejects(runImport({ argv: ["--real", data, "--no-scan"], env: inherited, spawn: leaky, plan: cleanPlan, log: quiet }), (e) => /stopped after 0 call/.test(e.message) && !carries(e.message));
});

test("p3: the read-back scan reads the three tables and the logs of the preview alone, and fails on a Brazilian position or the excluded source", async () => {
  const answer = (docs, logs = "") => {
    const seen = [];
    const spawn = (cmd, args, opts) => {
      seen.push({ args, env: opts.env, timeout: opts.timeout });
      if (args[0] === "run" && args[1] === "--inline-query") {
        // two documents a page, so the paging is exercised
        const table = /query\("([a-z_]+)"\)/.exec(args[2])[1];
        const cursor = JSON.parse(/cursor: (null|"[^"]*")/.exec(args[2])[1]);
        const all = docs[table] || [];
        const from = cursor === null ? 0 : Number(cursor);
        const page = all.slice(from, from + 2);
        return { status: 0, stdout: `(warning line)\n${JSON.stringify({ page, isDone: from + 2 >= all.length, continueCursor: String(from + 2) }, null, 2)}\n`, stderr: "" };
      }
      return { status: null, stdout: logs, stderr: "" };
    };
    return { spawn, seen };
  };
  const clean = answer({
    batch_review_batches: [{ _id: "b1", batch_id: "br-1", source_id: "syn-withheld-source", policy: { coordinates_withheld: true } }, { _id: "b2", batch_id: "nz-1", source_id: "nz-synthetic" }, { _id: "b3", batch_id: "nz-2", source_id: "nz-synthetic" }],
    batch_review_cards: [{ _id: "c1", batch_id: "br-1", card: { name: "x", municipality: "y" } }, { _id: "c2", batch_id: "nz-1", card: { location: { lat: -41.3, lon: 174.8 } } }],
  }, '{"message":"imported"}\n');
  const lines = [];
  await runScan({ env: inherited, spawn: clean.spawn, log: (s) => lines.push(s) });
  const tablesRead = clean.seen.filter((s) => s.args[1] === "--inline-query").map((s) => /query\("([a-z_]+)"\)/.exec(s.args[2])[1]);
  assert.deepEqual([...new Set(tablesRead)], [...TABLES]);
  assert.ok(clean.seen.every((s) => s.args[0] !== "run" || /^return await ctx\.db\.query\("[a-z_]+"\)\.paginate\(/.test(s.args[2])), "read-only queries only");
  assert.match(lines.join("\n"), /batch_review_batches: 3 document\(s\) read/);
  for (const s of clean.seen) {
    assert.deepEqual(s.args.slice(-2), ["--deployment", "bold-fly-61"]);
    for (const name of ["CONVEX_DEPLOYMENT", "CONVEX_DEPLOY_KEY", "CONVEX_URL"]) assert.equal(s.env[name], undefined, name);
  }
  assert.ok(clean.seen.find((s) => s.args[0] === "logs").timeout > 0, "the streaming logs are ended");
  assert.match(lines.join("\n"), /no excluded source and no withheld coordinate/);
  // a card of a Brazilian batch with a position, though out of the box
  const placed = answer({
    batch_review_batches: [{ _id: "b1", batch_id: "br-1", source_id: "syn-withheld-source", policy: { coordinates_withheld: true } }],
    batch_review_cards: [{ _id: "c1", batch_id: "br-1", card: { name: "x", location: { lat: 1.5, lon: 2.5 } } }],
  });
  const out = [];
  await assert.rejects(runScan({ env: inherited, spawn: placed.spawn, log: (s) => out.push(s) }), /holds what the guard refuses/);
  assert.match(out.join("\n"), /batch_review_cards\[c1\]\.card\.location/);
  const logged = answer({}, `{"message":"refused ${DERBYSHIRE}"}\n`);
  await assert.rejects(runScan({ env: inherited, spawn: logged.spawn, log: quiet }), /holds what the guard refuses/);
  const sentinel = answer({ batch_review_entries: [{ _id: "e1", batch_id: "nz-1", payload: { note: JSON.stringify(sentinelCard().location) } }] });
  const said = [];
  await assert.rejects(runScan({ env: inherited, spawn: sentinel.spawn, log: (s) => said.push(s) }));
  assert.ok(!carries(said.join("\n")), "the scan's report carries no value");
});

test("p3: the import's own card shapes carrying the sentinel are refused by the plan guard too; the clean name-only card passes", () => {
  for (const [place, card] of sentinelImportCards()) {
    const problems = guardPlan([call(brBatch, [{ candidate_ref: "cand:syn-withheld-source:kit-sentinel-0001", seq: 1, card }])]);
    assert.ok(problems.length > 0, `${place} passed the plan guard`);
    assert.ok(!carries(problems.join("\n")), `${place}: the problems carry no value`);
  }
  assert.deepEqual(guardPlan([call(brBatch, [{ candidate_ref: "cand:syn-withheld-source:kit-sentinel-0001", seq: 1, card: cleanNameOnlyCard() }])]), []);
});

test("p2: a refusal whose text quotes a value is shown as the guard's places only", async () => {
  const quoting = () => ({ status: 1, stdout: "", stderr: `ArgumentValidationError: Value does not match validator. Value: ${JSON.stringify(sentinelCard())}` });
  await assert.rejects(runImport({ argv: ["--real", data, "--no-scan"], env: inherited, spawn: quoting, plan: cleanPlan, log: quiet }), (e) => /answer withheld/.test(e.message) && !carries(e.message));
});
