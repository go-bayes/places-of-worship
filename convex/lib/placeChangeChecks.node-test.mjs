import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import test from "node:test";
import { fileURLToPath } from "node:url";

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith(".") && !/\.(ts|mjs|js|json)$/i.test(specifier)) {
      const candidate = new URL(`${specifier}.ts`, context.parentURL);
      if (existsSync(fileURLToPath(candidate))) return nextResolve(candidate.href, context);
    }
    return nextResolve(specifier, context);
  },
});
const { runChecks, basisSource, NOTE_LABEL } = await import("./placeChangeChecks.ts");

// a contributor's change of one value, with a reason that holds no link
const c1 = (basis, evidence) =>
  runChecks(
    { authorKind: "ra", basis, isNewPlace: false, nearbyOpen: 0, proposal: [{ facet: "worship_use", value: "in_use", reason: "service times on the door", ...(evidence ? { evidence } : {}) }] },
    Date.UTC(2026, 11, 10),
  ).find((c) => c.check === "C1").result;
// the basis the panel saves for a source and a note (joinNote in panel.js)
const joined = (source, note) => `${source ? `${source}\n\n` : ""}${NOTE_LABEL}${note}`;

test("c1: a note alone names no source; a source with or without a note, or an evidence link with a note, does", () => {
  assert.equal(c1(joined("", "The hall at the back is now a café.")), "fail", "note only");
  assert.equal(c1(joined("visited on 9 December 2026", "The hall at the back is now a café.")), "pass", "source and note");
  assert.equal(c1("visited on 9 December 2026"), "pass", "source only");
  assert.equal(c1(joined("", "The hall at the back is now a café."), ["https://example.org/hall"]), "pass", "evidence link and note");
  assert.equal(c1(""), "fail", "neither source nor note, as before");
});

test("c1: only the text before the note counts as the source", () => {
  assert.equal(basisSource(joined("", "a note")), "");
  assert.equal(basisSource(`  ${NOTE_LABEL}a note`), "");
  assert.equal(basisSource(joined("visited", "a note")), "visited");
  assert.equal(basisSource("visited"), "visited");
  assert.equal(basisSource(undefined), "");
  assert.equal(c1(joined("ab", "a long note that is not a source")), "fail", "a two-character source with a note still fails");
});

test("the panel's note label is the backend's", () => {
  const panel = readFileSync(new URL("../../apps/global/panel/panel.js", import.meta.url), "utf8");
  const m = /export const NOTE_LABEL = ("[^"]*");/.exec(panel);
  assert.ok(m, "panel.js exports NOTE_LABEL as a string literal");
  assert.equal(JSON.parse(m[1]), NOTE_LABEL);
});
