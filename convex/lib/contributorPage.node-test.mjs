// round 5 (lane a's a1, backend by lane b): the contributor page's calendar
// and standing, from the change records alone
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
const { calendarOf, standingOf } = await import("./contributorPage.ts");

test("a1 (backend): the calendar counts proposals by the day made and acceptances by the day accepted, active days only, over 371 days", () => {
  const now = Date.UTC(2026, 11, 7, 12);
  const d = (y, m, day, h = 9) => Date.UTC(y, m, day, h);
  const out = calendarOf([
    { created_at: d(2026, 11, 1), decision: { outcome: "accepted", at: d(2026, 11, 3) } },
    { created_at: d(2026, 11, 1), decision: { outcome: "declined", at: d(2026, 11, 2) } },
    { created_at: d(2026, 11, 3), decision: null },
    { created_at: d(2025, 0, 1), decision: { outcome: "accepted", at: d(2025, 0, 2) } },
  ], now);
  assert.deepEqual(out, [
    { day: "2026-12-01", proposed: 2, accepted: 0 },
    { day: "2026-12-03", proposed: 1, accepted: 1 },
  ]);
});

test("a1 (backend): standing shows only at twenty or more contributors, as the caller's band, never below the top half", () => {
  const nineteen = Array.from({ length: 19 }, (_, i) => i);
  assert.equal(standingOf(18, nineteen), null, "fewer than twenty contributors");
  const forty = Array.from({ length: 40 }, (_, i) => i);
  assert.deepEqual(standingOf(39, forty), { top_percent: 5 }, "first of forty is in the top 2.5%, band 5");
  const hundred = Array.from({ length: 100 }, (_, i) => i);
  assert.deepEqual(standingOf(99, hundred), { top_percent: 1 });
  assert.deepEqual(standingOf(90, hundred), { top_percent: 10 });
  assert.deepEqual(standingOf(60, hundred), { top_percent: 50 });
  assert.equal(standingOf(40, hundred), null, "outside the top half");
  assert.equal(standingOf(0, hundred), null, "nothing accepted");
});
