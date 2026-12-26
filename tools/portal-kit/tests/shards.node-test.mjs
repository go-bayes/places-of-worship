// the deal of the kit's work over parallel jobs (lib/shards.mjs): every step
// and file falls to exactly one shard, and the checks of the shards together
// require what the whole suite does. no backend, no browser
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { KIT_DIR, REPO } from "../lib/backend.mjs";
import { DEFAULT_SECONDS, SECONDS, dealItems, kitItems, parseShard, secondsOf } from "../lib/shards.mjs";
import { checkPass, requiredIn, requiredTests, shardFiles } from "../preview/ci-check.mjs";

const ci = readFileSync(join(REPO, ".github", "workflows", "ci.yml"), "utf8");
const jobText = (name) => ci.slice(ci.indexOf(`\n  ${name}:\n`)).split(/\n  (?=[a-z-]+:\n)/)[1];
const sharesOf = (name) => /\n        shard: \[([\d, ]+)\]\n/.exec(jobText(name))[1].split(",").length;
const except = /POW_KIT_EXCEPT: (\S+)/.exec(jobText("portal-kit"))[1].split(",");
const all = (args) => kitItems({ kit: KIT_DIR, repo: REPO, ...args });

test("every item falls to exactly one shard, in the run's own order, for any number of shards", () => {
  for (const args of [{}, { except }, { only: ["preview"] }, { only: ["batch-review"] }]) {
    const items = all(args);
    for (let n = 1; n <= 12; n += 1) {
      const shards = dealItems(items, n);
      assert.equal(shards.length, n);
      assert.deepEqual(shards.flatMap((s) => s.items).sort(), [...items].sort());
      for (const s of shards) assert.deepEqual(s.items, items.filter((i) => s.items.includes(i)));
    }
  }
});

test("the whole run holds every integration and browser file, the unit and scale steps", () => {
  const items = all({});
  for (const dir of ["integration", "browser"]) {
    for (const f of readdirSync(join(KIT_DIR, dir)).filter((n) => n.endsWith(".node-test.mjs"))) assert.ok(items.includes(`${dir}/${f}`), f);
  }
  assert.ok(items.includes("step/unit") && items.includes("step/scale"));
});

test("the main run and the two jobs it leaves files to hold every file between them", () => {
  const held = new Set([...all({ except }), ...except.flatMap((w) => all({ only: [w] }))]);
  for (const item of all({})) assert.ok(held.has(item), item);
});

test("no shard in ci is dealt nothing, and none is dealt over half as much again as the least it could be", () => {
  for (const [job, args] of [["portal-kit", { except }], ["portal-kit-preview", { only: ["preview"] }], ["portal-kit-batch-review", { only: ["batch-review"] }]]) {
    const items = all(args);
    const shards = dealItems(items, sharesOf(job));
    const least = Math.max(...items.map(secondsOf), shards.reduce((sum, s) => sum + s.seconds, 0) / shards.length);
    for (const s of shards) {
      assert.ok(s.items.length, `${job}: an empty shard`);
      assert.ok(s.seconds <= 1.5 * least, `${job}: ${s.seconds} s against ${Math.round(least)} s: ${s.items.join(", ")}`);
    }
  }
});

test("a file with no length on record is dealt by the default, and every length names something that exists", () => {
  assert.equal(secondsOf("browser/new.node-test.mjs"), DEFAULT_SECONDS);
  const items = new Set([...all({}), "step/tools"]);
  for (const name of Object.keys(SECONDS)) assert.ok(items.has(name), `${name} is gone: remove its length`);
});

test("a shard is read as K/N, and refused otherwise", () => {
  assert.deepEqual(parseShard(""), { k: 1, n: 1 });
  assert.deepEqual(parseShard("2/5"), { k: 2, n: 5 });
  for (const bad of ["0/3", "4/3", "2", "a/b", "1/2/3"]) assert.equal(parseShard(bad), null, bad);
});

test("the shards' checks require between them what the whole suite does, each test once", () => {
  for (const suite of ["preview", "batch-review"]) {
    for (const engine of ["chromium", "webkit"]) {
      for (let n = 1; n <= 6; n += 1) {
        const got = Array.from({ length: n }, (_, i) => requiredIn(shardFiles(suite, { k: i + 1, n }), engine, suite)).flat();
        assert.deepEqual([...got].sort(), [...requiredTests(engine, suite)].sort(), `${suite}, ${engine}, ${n} shards`);
      }
    }
  }
});

test("a shard's check fails when one of its own required tests is missing", () => {
  const required = requiredIn(shardFiles("preview", { k: 1, n: 2 }), "webkit", "preview");
  assert.ok(required.length > 1);
  const tap = required.map((name, i) => `ok ${i + 1} - ${name}rest`);
  assert.deepEqual(checkPass("webkit", tap.join("\n"), "preview", required), []);
  assert.deepEqual(checkPass("webkit", tap.slice(1).join("\n"), "preview", required), [`webkit: not run: ${required[0].trim()}`]);
});
