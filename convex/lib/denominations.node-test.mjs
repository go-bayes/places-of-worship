// b4 (round 4): c6 checks a denomination against the project's taxonomy
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { existsSync } from "node:fs";
import { registerHooks } from "node:module";
import test from "node:test";
import { fileURLToPath } from "node:url";

// the backend's modules import one another without an extension
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith(".") && !existsSync(fileURLToPath(new URL(specifier, context.parentURL)))) {
      const candidate = new URL(`${specifier}.ts`, context.parentURL);
      if (existsSync(fileURLToPath(candidate))) return nextResolve(candidate.href, context);
    }
    return nextResolve(specifier, context);
  },
});
const { DENOMINATION_CODES, DENOMINATION_TAXONOMY_VERSION, DENOMINATION_WORDS } = await import("./denominations.generated.ts");
const { runChecks } = await import("./placeChangeChecks.ts");

const taxonomy = JSON.parse(readFileSync(new URL("../../schemas/denomination-taxonomy.json", import.meta.url), "utf8"));

test("the generated list matches schemas/denomination-taxonomy.json", () => {
  assert.equal(DENOMINATION_TAXONOMY_VERSION, taxonomy.taxonomy_version);
  assert.deepEqual([...DENOMINATION_CODES], taxonomy.denominations.map((d) => d.code));
  const words = new Set();
  for (const d of taxonomy.denominations) for (const w of [d.code, ...(d.osm_aliases ?? []), ...(d.labels ?? []).map((l) => l.label)]) words.add(String(w).trim().toLowerCase());
  assert.deepEqual([...DENOMINATION_WORDS], [...words].sort());
});

const input = (value) => ({ authorKind: "ra", proposal: [{ facet: "denomination", value, reason: "the sign at the gate" }], basis: "visited", isNewPlace: false, nearbyOpen: 0 });
const c6 = (value) => runChecks(input(value), Date.UTC(2026, 11, 7)).find((c) => c.check === "C6");

test("b4: a denomination in the taxonomy passes c6, by code, openstreetmap word or label, in any case", () => {
  for (const v of ["christian.anglican", "anglican", "Anglican", "roman_catholic", "Mihinare", "maori.ratana", "Rātana", "unknown"]) assert.equal(c6(v).result, "pass", v);
});

test("b4: a denomination outside the taxonomy fails c6, with the remedy", () => {
  for (const v of ["Church of the Flying Spaghetti", "christian.made_up", "masonic"]) {
    const r = c6(v);
    assert.equal(r.result, "fail", v);
    assert.match(r.note, /choose a denomination from the list/);
  }
});
