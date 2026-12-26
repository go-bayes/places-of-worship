// how the kit's work is dealt over parallel jobs (continuous integration).
//
// each item (a test file, or a step that is not a list of files) carries its
// usual length in seconds on a github runner. the longest items are dealt
// first, each to the shard with the least work so far, so the shards end at
// about the same time. the deal is a pure function of the names and lengths:
// every job works out the same one, each item falls to exactly one shard, and
// a new file is dealt by its default length without an edit here.
//
// the lengths are medians over green runs of december 2026, without the time a
// job's first bundle check takes to compile the pow tool. they steer the
// deal only: a stale one makes a shard longer, and never drops a test
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

export const DEFAULT_SECONDS = 20;
export const SECONDS = Object.freeze({
  "step/unit": 20,
  "step/scale": 96,
  "step/tools": 1,
  "integration/batch-review.node-test.mjs": 30,
  "integration/closure.node-test.mjs": 1,
  "integration/judgements.node-test.mjs": 33,
  "integration/place-changes.node-test.mjs": 32,
  "integration/regression-r4.node-test.mjs": 3,
  "integration/repair-r4.node-test.mjs": 16,
  "integration/repair-r5.node-test.mjs": 1,
  "integration/review-and-release.node-test.mjs": 4,
  "integration/round-3.node-test.mjs": 11,
  "integration/round-4-g.node-test.mjs": 2,
  "integration/round-4.node-test.mjs": 49,
  "integration/round-5-b.node-test.mjs": 7,
  "integration/sign-in.node-test.mjs": 1,
  "browser/batch-review-a.node-test.mjs": 36,
  "browser/batch-review-coords.node-test.mjs": 16,
  "browser/batch-review-r3.node-test.mjs": 86,
  "browser/batch-review-r4.node-test.mjs": 37,
  "browser/batch-review-r5.node-test.mjs": 74,
  "browser/batch-review-satellite-sign-in.node-test.mjs": 13,
  "browser/cache-stamp.node-test.mjs": 34,
  "browser/census-follow.node-test.mjs": 57,
  "browser/cinema.node-test.mjs": 32,
  "browser/committed-config.node-test.mjs": 5,
  "browser/contribution-cards.node-test.mjs": 40,
  "browser/credits-natural-earth.node-test.mjs": 1,
  "browser/finish-a5.node-test.mjs": 12,
  "browser/lane3-withhold.node-test.mjs": 10,
  "browser/map-controls.node-test.mjs": 62,
  "browser/maptiler-stub.node-test.mjs": 18,
  "browser/panel-a.node-test.mjs": 76,
  "browser/panel-a3.node-test.mjs": 39,
  "browser/panel-loop.node-test.mjs": 40,
  "browser/panel-m.node-test.mjs": 11,
  "browser/portal-smoke.node-test.mjs": 6,
  "browser/preview-br-queued-save.node-test.mjs": 8,
  "browser/preview-leak.node-test.mjs": 73,
  "browser/preview-old-runtime.node-test.mjs": 16,
  "browser/preview-try-it.node-test.mjs": 117,
  "browser/regression-signed-in.node-test.mjs": 35,
  "browser/regression.node-test.mjs": 14,
  "browser/repair-r2.node-test.mjs": 16,
  "browser/repair-r4.node-test.mjs": 15,
  "browser/repair-r5.node-test.mjs": 5,
  "browser/round5-a.node-test.mjs": 16,
  "browser/signed-out.node-test.mjs": 23,
  "browser/world-density.node-test.mjs": 5,
});

export const secondsOf = (item) => SECONDS[item] ?? DEFAULT_SECONDS;

// a comma-separated list of words, as POW_KIT_ONLY and POW_KIT_EXCEPT hold
export const words = (text) => String(text || "").split(",").map((s) => s.trim()).filter(Boolean);

// "2/5" as { k: 2, n: 5 }; nothing at all is the one shard of one; anything
// else is null, for the caller to refuse
export function parseShard(text) {
  const spec = String(text || "").trim();
  if (!spec) return { k: 1, n: 1 };
  const m = /^(\d+)\/(\d+)$/.exec(spec);
  if (!m || Number(m[1]) < 1 || Number(m[1]) > Number(m[2])) return null;
  return { k: Number(m[1]), n: Number(m[2]) };
}

// the items of a run before it is dealt. a file is matched on its own name, so
// a checkout whose path holds a word does not take every file. with only: the
// integration and browser files it names, and the tool tests of a directory it
// names; without: every step and file, less those that except names
export function kitItems({ kit, repo, only = [], except = [] }) {
  const files = (dir) => readdirSync(join(kit, dir)).filter((f) => f.endsWith(".node-test.mjs")).sort();
  const kept = (f) => (!only.length || only.some((w) => f.includes(w))) && !except.some((w) => f.includes(w));
  const items = [...files("integration").filter(kept).map((f) => `integration/${f}`), ...files("browser").filter(kept).map((f) => `browser/${f}`)];
  if (!only.length) return ["step/unit", ...items, "step/scale"];
  return only.some((w) => existsSync(join(repo, "tools", w))) ? ["step/tools", ...items] : items;
}

export function dealItems(items, n) {
  const shards = Array.from({ length: n }, () => ({ seconds: 0, items: [] }));
  const byLength = [...items].sort((a, b) => secondsOf(b) - secondsOf(a) || (a < b ? -1 : 1));
  for (const item of byLength) {
    const least = shards.reduce((best, s) => (s.seconds < best.seconds ? s : best));
    least.items.push(item);
    least.seconds += secondsOf(item);
  }
  // each shard keeps the run's own order: units, integration, browser, scale
  return shards.map((s) => ({ seconds: s.seconds, items: items.filter((i) => s.items.includes(i)) }));
}

// the titles a browser test file gives its tests, up to the first value filled
// in when it runs; enough to read the criteria a title opens with
export function titleOpenings(path) {
  const source = readFileSync(path, "utf8");
  return [...source.matchAll(/^\s*(?:for \([^\n]*\) )?test\(\s*(["`])(.*?)(?:\1|\$\{)/gm)].map((m) => m[2]);
}
