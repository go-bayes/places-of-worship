// lane m, round 4: the model toggle's pure rules (convex/lib/judgements.ts).
// m2: a model's result is recorded inside the checks it judged, never a tenth
// check, and it never loosens a rule's result. m3: no model is configured
// unless the deployment names both an endpoint and a model.
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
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
const { applyReading, combine, INSTRUCTION, INSTRUCTION_HASH, modelConfig, NO_MODEL, parseReading, ranByOf, readingPayload } = await import("./judgements.ts");
const { runChecks, laneAfter, hasFailure } = await import("./placeChangeChecks.ts");
const { sha256 } = await import("./sha256.ts");

const model = { name: "stub-model", version: "1", instruction_hash: INSTRUCTION_HASH, at: 2 };
const rules = (over = {}) => runChecks({ authorKind: "ra", proposal: [{ facet: "tradition", value: "christian", reason: "a cross on the gable" }], basis: "visited", isNewPlace: false, nearbyOpen: 0, ...over }, 1);

test("m3: no model is configured unless both the endpoint and the model's name are set", () => {
  assert.equal(modelConfig({}), null);
  assert.equal(modelConfig({ POW_MODEL_ENDPOINT: "http://127.0.0.1:9/judge" }), null);
  assert.equal(modelConfig({ POW_MODEL_NAME: "m" }), null);
  assert.equal(modelConfig({ POW_MODEL_ENDPOINT: "file:///etc/passwd", POW_MODEL_NAME: "m" }), null);
  assert.deepEqual(modelConfig({ POW_MODEL_ENDPOINT: "http://127.0.0.1:9/judge", POW_MODEL_NAME: "m" }), { endpoint: "http://127.0.0.1:9/judge", name: "m" });
  assert.match(NO_MODEL, /^No model is configured$/);
});

test("m3: the committed configuration names no model, endpoint or key", () => {
  const root = new URL("../../", import.meta.url);
  const names = [".env", ".env.local", ".env.example", "convex.json", "wrangler.toml"].map((n) => new URL(n, root)).filter((u) => existsSync(fileURLToPath(u)));
  for (const u of names) assert.doesNotMatch(readFileSync(u, "utf8"), /POW_MODEL_(ENDPOINT|NAME)|ANTHROPIC|OPENAI|API_KEY/i, fileURLToPath(u));
  // the backend reads no key: the only model variables it names are the endpoint and the name
  const src = readFileSync(new URL("./judgements.ts", import.meta.url), "utf8") + readFileSync(new URL("../judgements.ts", import.meta.url), "utf8");
  assert.deepEqual([...new Set(src.match(/POW_MODEL_[A-Z_]+/g))].sort(), ["POW_MODEL_ENDPOINT", "POW_MODEL_NAME"]);
  assert.doesNotMatch(src, /authorization|api[_-]?key|x-api-key/i);
});

test("m2: the instruction hash is the sha-256 of the instruction sent", () => {
  assert.equal(INSTRUCTION_HASH, sha256(INSTRUCTION));
  assert.equal(readingPayload({ change_serial: 1, proposal: [], checklist: rules() }, { endpoint: "x", name: "m" }).instruction_hash, INSTRUCTION_HASH);
});

test("m2: a model never passes a check a rule failed or flagged; a hit is a flag on c4, c8, c9 and a failure elsewhere", () => {
  assert.equal(combine("fail", "pass", "C2"), "fail");
  assert.equal(combine("flag", "pass", "C4"), "flag");
  assert.equal(combine("pass", "hit", "C2"), "fail");
  assert.equal(combine("pass", "hit", "C4"), "flag");
  assert.equal(combine("pass", "hit", "C8"), "flag");
  assert.equal(combine("not_checked", "hit", "C9"), "flag");
  assert.equal(combine("not_checked", "pass", "C4"), "not_checked");
  assert.equal(combine("fail", "hit", "C1"), "fail");
});

test("m2: a reading naming a tenth check, a check twice or another result is refused whole", () => {
  assert.equal(parseReading({ version: "1", judgements: [{ check: "C10", result: "flag" }] }).ok, false);
  assert.equal(parseReading({ version: "1", judgements: [{ check: "C2", result: "pass" }, { check: "C2", result: "fail" }] }).ok, false);
  assert.equal(parseReading({ version: "1", judgements: [{ check: "C2", result: "maybe" }] }).ok, false);
  assert.equal(parseReading({ judgements: [] }).ok, false);
  const ok = parseReading({ version: "stub-1", judgements: [{ check: "C4", result: "flag", note: "x".repeat(900) }] });
  assert.equal(ok.ok, true);
  assert.equal(ok.judgements[0].note.length, 500);
});

test("m2: a model's flag on c4 moves lane 1 to lane 2, on c8 to lane 3; its result sits in the judged entry with name, version, hash and time; still nine entries", () => {
  const before = rules();
  assert.equal(laneAfter(before), 1);
  const c4 = applyReading(before, [{ check: "C4", result: "hit", note: "a church 30 m away" }], model);
  assert.equal(c4.length, 9);
  assert.equal(laneAfter(c4), 2);
  const e = c4.find((c) => c.check === "C4");
  assert.equal(e.result, "flag");
  assert.equal(e.by, before.find((c) => c.check === "C4").by);
  assert.deepEqual({ ...e.model }, { result: "flag", rule_result: "pass", name: "stub-model", version: "1", instruction_hash: INSTRUCTION_HASH, at: 2, note: "a church 30 m away" });
  assert.deepEqual(ranByOf(e), { kind: "model", name: "stub-model", version: "1", instruction_hash: `sha256:${INSTRUCTION_HASH}` });
  assert.equal(laneAfter(applyReading(before, [{ check: "C8", result: "hit" }], model)), 3);
  // a model's failure blocks acceptance as a rule's does
  assert.equal(hasFailure(applyReading(before, [{ check: "C2", result: "hit" }], model)), true);
});

test("m2: a model's pass leaves a rule's failure in place", () => {
  const failing = rules({ proposal: [{ facet: "tradition", value: "christian", reason: "" }] });
  assert.equal(hasFailure(failing), true);
  const after = applyReading(failing, [{ check: "C2", result: "pass" }], model);
  const e = after.find((c) => c.check === "C2");
  assert.equal(e.result, "fail");
  assert.equal(e.model.result, "pass");
  assert.equal(e.model.rule_result, "fail");
  assert.equal(ranByOf(e).kind, "rule");
  assert.equal(hasFailure(after), true);
});

test("m2: a reading sends the change's words and values, never an account or a pseudonym", () => {
  const p = readingPayload({ change_serial: 7, place_label: "St Mary", proposal: [{ facet: "tradition", value: "christian", reason: "r" }], basis: "b", checklist: rules() }, { endpoint: "x", name: "m" });
  const text = JSON.stringify(p);
  assert.doesNotMatch(text, /author|contributor-|user/);
  assert.equal(p.change.serial, 7);
});
