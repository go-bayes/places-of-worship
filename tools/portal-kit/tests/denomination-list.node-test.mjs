// round 4 repair (r2): the panel's denomination list is the taxonomy's, every
// listed value passes c6, and the names an ra types find their entry
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { registerHooks } from "node:module";
import test from "node:test";
import { fileURLToPath } from "node:url";

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith(".") && !existsSync(fileURLToPath(new URL(specifier, context.parentURL)))) {
      const candidate = new URL(`${specifier}.ts`, context.parentURL);
      if (existsSync(fileURLToPath(candidate))) return nextResolve(candidate.href, context);
    }
    return nextResolve(specifier, context);
  },
});
const { DENOMINATION_CHOICES, matchDenominations, resolveDenomination } = await import("../../../apps/global/panel/labels.js");
const { DENOMINATION_CODES } = await import("../../../convex/lib/denominations.generated.ts");
const { runChecks } = await import("../../../convex/lib/placeChangeChecks.ts");

const c6 = (value) => runChecks({ authorKind: "ra", proposal: [{ facet: "denomination", value, reason: "the sign at the gate" }], basis: "visited", isNewPlace: false, nearbyOpen: 0 }, Date.UTC(2026, 11, 7)).find((c) => c.check === "C6");

test("r2: the list holds every code of the taxonomy and unknown, and c6 passes each", () => {
  assert.deepEqual(DENOMINATION_CHOICES.map((c) => c.code).filter((c) => c !== "unknown").sort(), [...DENOMINATION_CODES].sort());
  for (const c of DENOMINATION_CHOICES) assert.equal(c6(c.code).result, "pass", c.code);
});

test("r2: the names an ra types find their entry first, and resolve to its code", () => {
  const cases = [["Roman Catholic", "christian.catholic"], ["Anglican", "christian.anglican"], ["Methodist", "christian.methodist"], ["Presbyterian", "christian.presbyterian"], ["Greek Orthodox", "christian.orthodox"], ["Assemblies of God", "christian.pentecostal"], ["Latter-day Saints", "christian.latter_day_saints"], ["LDS", "christian.latter_day_saints"], ["Rātana", "maori.ratana"], ["ratana", "maori.ratana"]];
  for (const [typed, code] of cases) {
    assert.equal(matchDenominations(typed)[0].code, code, typed);
    assert.equal(resolveDenomination(typed), code, typed);
  }
  // a longer name is offered its entry, but is not taken as chosen
  assert.equal(matchDenominations("Methodist Church of New Zealand")[0].code, "christian.methodist");
  assert.equal(resolveDenomination("Methodist Church of New Zealand"), null);
  assert.equal(resolveDenomination("Church of the Flying Spaghetti"), null);
  assert.deepEqual(matchDenominations("zzzz"), []);
});
