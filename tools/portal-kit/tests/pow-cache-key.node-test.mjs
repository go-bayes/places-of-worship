// the kept pow tool is keyed by what it is built from. a file it embeds that the
// key leaves out would let a stale tool answer for a changed one.
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join, matchesGlob, relative, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const repo = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
const action = readFileSync(join(repo, ".github/actions/setup-portal-kit/action.yml"), "utf8");
const globs = [.../key: pow-.*hashFiles\(([^)]*)\)/.exec(action)[1].matchAll(/'([^']+)'/g)].map((m) => m[1]);

test("the kept pow tool's key covers every file the tool embeds", () => {
  const embedded = readdirSync(join(repo, "crates"), { recursive: true })
    .filter((f) => f.endsWith(".rs"))
    .flatMap((f) => {
      const path = join(repo, "crates", f);
      return [...readFileSync(path, "utf8").matchAll(/include_(?:str|bytes)!\(\s*"([^"]+)"/g)]
        .map((m) => relative(repo, resolve(dirname(path), m[1])));
    });
  assert.ok(embedded.includes("schemas/denomination-taxonomy.json"), "the search finds the embedded files");
  assert.deepEqual(embedded.filter((f) => !globs.some((g) => matchesGlob(f, g))), []);
});
