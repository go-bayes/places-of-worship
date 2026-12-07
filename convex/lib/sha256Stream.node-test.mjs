// round 5 (b2): the bundle file's hash carried across release steps equals
// the hash of the whole text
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
const { shaInit, shaUpdate, shaFinal } = await import("./sha256Stream.ts");
const { sha256 } = await import("./sha256.ts");

test("b2: the hash of a text given in pieces equals the hash of the whole", () => {
  assert.equal(shaFinal(shaInit()), sha256(""));
  assert.equal(shaFinal(shaUpdate(shaInit(), "abc")), "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  const rows = Array.from({ length: 300 }, (_, i) => JSON.stringify({ change_serial: 10000 + i, place_label: `Te Whare Karakia ${"ā".repeat(i % 7)}` }) + "\n");
  const whole = rows.join("");
  for (const size of [1, 7, 40, 299]) {
    let s = shaInit();
    for (let i = 0; i < rows.length; i += size) s = JSON.parse(JSON.stringify(shaUpdate(s, rows.slice(i, i + size).join(""))));
    assert.equal(shaFinal(s), sha256(whole), `pieces of ${size}`);
  }
});
