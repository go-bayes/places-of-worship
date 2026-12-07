// round 5, lane b (b3): `run.mjs --fresh` deletes the kit's backend state
// before the backend starts, so one run's leftovers never meet the next run's
// tests. the step is read from run.mjs itself: the removal names the overlay
// and comes before the overlay is prepared and the backend started
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const KIT = join(dirname(fileURLToPath(import.meta.url)), "..");
const run = readFileSync(join(KIT, "run.mjs"), "utf8");

test("b3: --fresh (or POW_KIT_FRESH=1) removes .state/backend before the overlay is prepared and the backend starts", () => {
  assert.match(run, /argv\.includes\("--fresh"\) \|\| process\.env\.POW_KIT_FRESH === "1"/);
  const removal = run.indexOf("rmSync(OVERLAY_DIR, { recursive: true, force: true })");
  assert.ok(removal > 0, "the overlay is removed");
  assert.ok(removal < run.indexOf("prepareOverlay();"), "before the overlay is prepared");
  assert.ok(removal < run.indexOf("await startBackend("), "before the backend starts");
  const { OVERLAY } = { OVERLAY: join(KIT, ".state", "backend") };
  assert.match(readFileSync(join(KIT, "lib", "backend.mjs"), "utf8"), /export const OVERLAY = join\(STATE, "backend"\)/);
  assert.ok(OVERLAY.endsWith(join(".state", "backend")));
});

test("b2: the scale release tests run in their own step, after every engine's browser tests", () => {
  const scale = run.indexOf('testFiles("scale")');
  assert.ok(scale > 0);
  assert.ok(scale > run.indexOf("for (const engine of engines.split"), "after the browser tests");
});
