// the lead's sign-offs read from appended rows (round 5 repair, s6): a
// withdrawal is a new row naming the sign-off it withdraws; nothing is edited
import assert from "node:assert/strict";
import test from "node:test";
import { existsSync } from "node:fs";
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
const { standingSignoff, latestWithdrawal } = await import("./signoffs.ts");

const L = "CC BY 4.0";
const A = "Synthetic source";
const signoff = (hash, at) => ({ licence: L, attribution: A, by: "lead", at, note: "signed off", signoff_hash: hash });
const withdrawal = (of, at, reason) => ({ licence: L, attribution: A, by: "lead", at, note: reason, signoff_hash: `w-${of}-${at}`, withdraws: of });

test("s6: a withdrawal is a later row; the sign-off row is read unchanged and no longer stands", () => {
  const first = signoff("s1", 1);
  const frozen = JSON.stringify(first);
  const rows = [first, withdrawal("s1", 2, "licence doubtful")];
  assert.equal(standingSignoff(rows, L, A), null);
  assert.deepEqual(latestWithdrawal(rows, L, A), { by: "lead", at: 2, reason: "licence doubtful" });
  assert.equal(JSON.stringify(first), frozen, "the earlier row is not edited");
});

test("s6: signing off again makes a new sign-off that stands; a second withdrawal is another row, and history keeps both", () => {
  const rows = [signoff("s1", 1), withdrawal("s1", 2, "licence doubtful"), signoff("s2", 3)];
  assert.equal(standingSignoff(rows, L, A)?.signoff_hash, "s2");
  assert.equal(latestWithdrawal(rows, L, A), null);
  rows.push(withdrawal("s2", 4, "source withdrawn by its publisher"));
  assert.equal(standingSignoff(rows, L, A), null);
  assert.equal(latestWithdrawal(rows, L, A)?.reason, "source withdrawn by its publisher");
  assert.equal(rows.filter((r) => r.withdraws).length, 2, "both withdrawals are kept");
  // other terms are untouched by these rows
  assert.equal(standingSignoff([...rows, { ...signoff("s3", 5), licence: "CC0" }], "CC0", A)?.signoff_hash, "s3");
});

test("s6: a sign-off patched with `withdrawn` by an earlier build is read as withdrawn", () => {
  const rows = [{ ...signoff("s1", 1), withdrawn: { by: "lead", at: 2, reason: "old" } }];
  assert.equal(standingSignoff(rows, L, A), null);
  assert.equal(latestWithdrawal(rows, L, A)?.reason, "old");
});
