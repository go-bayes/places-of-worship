// the review grid's copies of the derivation wording, held equal to the
// server's: apps/regions/nz/js/occupancy-review.js against
// convex/lib/occupancies.ts and convex/lib/functionChain.ts
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

import { LOCATION_RULE_TEXT, PRESENCE_RULE_TEXT, USE_FREQUENCY_TEXT } from "./occupancies.ts";
import { CHAIN_CHANGE_TEXT, FUNCTION_RULE_TEXT } from "./functionChain.ts";

const here = path.dirname(fileURLToPath(import.meta.url));
const review = (() => {
  const context = { window: {} };
  vm.createContext(context);
  vm.runInContext(fs.readFileSync(path.resolve(here, "../../apps/regions/nz/js/occupancy-review.js"), "utf8"), context);
  return JSON.parse(JSON.stringify({
    PRESENCE_RULE_TEXT: context.window.PowOccupancyReview.PRESENCE_RULE_TEXT,
    LOCATION_RULE_TEXT: context.window.PowOccupancyReview.LOCATION_RULE_TEXT,
    USE_FREQUENCY_TEXT: context.window.PowOccupancyReview.USE_FREQUENCY_TEXT,
    FUNCTION_RULE_TEXT: context.window.PowOccupancyReview.FUNCTION_RULE_TEXT,
    CHAIN_CHANGE_TEXT: context.window.PowOccupancyReview.CHAIN_CHANGE_TEXT,
  }));
})();

test("the review grid explains every v4 rule in the server's words", () => {
  assert.deepEqual(review.PRESENCE_RULE_TEXT, { ...PRESENCE_RULE_TEXT });
});

test("the grid's location, frequency, function and chain wording is the server's", () => {
  assert.deepEqual(review.LOCATION_RULE_TEXT, { ...LOCATION_RULE_TEXT });
  assert.deepEqual(review.USE_FREQUENCY_TEXT, { ...USE_FREQUENCY_TEXT });
  assert.deepEqual(review.FUNCTION_RULE_TEXT, { ...FUNCTION_RULE_TEXT });
  // the grid also names the first state of a chain, which is no change
  const { start, ...changes } = review.CHAIN_CHANGE_TEXT;
  assert.equal(start, "at the start");
  assert.deepEqual(changes, { ...CHAIN_CHANGE_TEXT });
});
