// the python random port (convex/lib/pyRandom.ts) against vectors python
// wrote itself (scripts/py_random_vectors.py): words, getrandbits,
// _randbelow, both random.sample paths, seeds above 2^53 and 2^64, and
// sample_settled's draw rule. synthetic populations only
import assert from "node:assert/strict";
import test from "node:test";
import { existsSync, readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { fileURLToPath } from "node:url";

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith(".") && !/\.(m?[jt]s|json)$/i.test(specifier)) {
      const candidate = new URL(`${specifier}.ts`, context.parentURL);
      if (existsSync(fileURLToPath(candidate))) return nextResolve(candidate.href, context);
    }
    return nextResolve(specifier, context);
  },
});
const { PyRandom, drawRefs, sampleSeed, samplePath } = await import("./pyRandom.ts");
const vectors = JSON.parse(readFileSync(new URL("./pyRandom.vectors.json", import.meta.url), "utf8"));

test("the vectors cover seeds above 2^53 and both sample paths", () => {
  assert.ok(vectors.words.some((w) => BigInt(w.seed) > 2n ** 53n));
  assert.ok(vectors.words.some((w) => BigInt(w.seed) >= 2n ** 64n));
  const paths = new Set(vectors.samples.map((s) => samplePath(s.n, s.k)));
  assert.deepEqual([...paths].sort(), ["pool", "set"]);
  assert.ok(vectors.draws.some((d) => samplePath(d.population.length, 20) === "set"));
  assert.ok(vectors.draws.some((d) => samplePath(d.population.length, 20) === "pool"));
});

test("words, getrandbits and _randbelow match python for every seed", () => {
  for (const w of vectors.words) {
    const r = new PyRandom(BigInt(w.seed));
    assert.deepEqual(w.getrandbits32.map(() => Number(r.getrandbits(32))), w.getrandbits32, `seed ${w.seed}`);
    for (const [k, value] of w.getrandbits) assert.equal(r.getrandbits(k).toString(), value, `seed ${w.seed} k ${k}`);
    for (const [n, value] of w.randbelow) assert.equal(r.randbelow(n), value, `seed ${w.seed} n ${n}`);
  }
});

test("random.sample matches python on both paths", () => {
  for (const s of vectors.samples) {
    const pool = Array.from({ length: s.n }, (_, i) => `syn:kit:${String(i).padStart(5, "0")}`);
    assert.deepEqual(new PyRandom(BigInt(s.seed)).sample(pool, s.k), s.refs, `seed ${s.seed} n ${s.n} k ${s.k}`);
  }
});

test("sample_settled's seed and draw are reproduced", () => {
  for (const d of vectors.draws) {
    assert.equal(sampleSeed(d.batch_id, d.draw).toString(), d.seed);
    assert.deepEqual(drawRefs(d.population, 20, BigInt(d.seed)), d.refs, `${d.batch_id} draw ${d.draw} of ${d.population.length}`);
  }
});

test("a population of 20 or fewer is drawn whole", () => {
  const pop = ["syn:b", "syn:a", "syn:c"];
  assert.deepEqual(drawRefs(pop, 20, 5n), ["syn:a", "syn:b", "syn:c"]);
});
