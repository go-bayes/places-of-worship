import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import test from "node:test";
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

const { CHANGE_STATES, CHECK_IDS, CHECK_RESULTS, EVENT_ACTIONS, changeRecordRefusals, laneFor, stateOf } = await import("./changeRecord.ts");
const schema = JSON.parse(readFileSync(new URL("../../schemas/change-record.v1.schema.json", import.meta.url), "utf8"));
const dir = new URL("../../schemas/fixtures/change-record-v1/", import.meta.url);
const fixtures = readdirSync(dir).filter((f) => f.endsWith(".json")).map((f) => [f, JSON.parse(readFileSync(new URL(f, dir), "utf8"))]);

// the subset of json schema 2020-12 the contract uses
function errors(value, node, path = "$") {
  if (node.$ref) node = schema.$defs[node.$ref.split("/").pop()];
  const out = [];
  const types = node.type === undefined ? null : [].concat(node.type);
  const typeOf = (v) => (v === null ? "null" : Array.isArray(v) ? "array" : Number.isInteger(v) ? "integer" : typeof v);
  if (types && !types.some((t) => t === typeOf(value) || (t === "number" && typeof value === "number"))) return [`${path}: type`];
  if ("const" in node && value !== node.const) out.push(`${path}: const`);
  if (node.enum && !node.enum.includes(value)) out.push(`${path}: enum`);
  if (node.pattern && !new RegExp(node.pattern).test(value)) out.push(`${path}: pattern`);
  if (node.minLength !== undefined && value.length < node.minLength) out.push(`${path}: minLength`);
  if (node.minimum !== undefined && value < node.minimum) out.push(`${path}: minimum`);
  if (node.minItems !== undefined && value.length < node.minItems) out.push(`${path}: minItems`);
  if (node.maxItems !== undefined && value.length > node.maxItems) out.push(`${path}: maxItems`);
  if (node.items) value.forEach((item, i) => out.push(...errors(item, node.items, `${path}[${i}]`)));
  if (node.properties) {
    for (const key of node.required ?? []) if (!(key in value)) out.push(`${path}.${key}: required`);
    for (const [key, v] of Object.entries(value)) {
      if (node.properties[key]) out.push(...errors(v, node.properties[key], `${path}.${key}`));
      else if (node.additionalProperties === false) out.push(`${path}.${key}: not allowed`);
    }
  }
  return out;
}

test("the schema's lists are the module's lists", () => {
  assert.deepEqual(schema.properties.events.items.properties.action.enum, [...EVENT_ACTIONS]);
  assert.deepEqual(schema.properties.checklist.items.properties.check.enum, [...CHECK_IDS]);
  assert.deepEqual(schema.properties.checklist.items.properties.result.enum, [...CHECK_RESULTS]);
  assert.deepEqual(schema.properties.overrides.items.properties.check.enum, CHECK_IDS.slice(0, 7));
});

test("the contract holds the counts of the design: five states, nine checks, three lanes", () => {
  assert.equal(CHANGE_STATES.length, 5);
  assert.equal(CHECK_IDS.length, 9);
  assert.equal(schema.properties.events.items.properties.batch.properties.lane.enum.length, 3);
});

test("every fixture has the contract's shape, and the shape itself refuses an override of C8 or C9", () => {
  for (const [name, f] of fixtures) {
    const found = errors(f.record ?? f, schema);
    if (f.expect_refusal === "restricted_check_overridden") assert.deepEqual(found, ["$.overrides[0].check: enum"], name);
    else assert.deepEqual(found, [], name);
  }
});

test("valid fixtures break no rule", () => {
  for (const [name, f] of fixtures.filter(([n]) => n.startsWith("valid"))) assert.deepEqual(changeRecordRefusals(f), [], name);
});

test("each invalid fixture is refused for its named reason", () => {
  const invalid = fixtures.filter(([n]) => n.startsWith("invalid"));
  for (const need of ["edited_in_place", "failed_check_not_overridden", "restricted_check_overridden", "stale_base"]) {
    assert.ok(invalid.some(([, f]) => f.expect_refusal === need), need);
  }
  for (const [name, f] of invalid) assert.ok(changeRecordRefusals(f.record).includes(f.expect_refusal), name);
});

test("a decision on an open change is refused once the place has moved on", () => {
  const [, open] = fixtures.find(([n]) => n === "valid-open.json");
  assert.deepEqual(changeRecordRefusals(open, { currentPlaceVersion: open.place.base_version }), []);
  assert.ok(changeRecordRefusals(open, { currentPlaceVersion: "v-later" }).includes("stale_base"));
});

test("lanes: a restricted hit is lane 3, a duplicate flag or an override lane 2, else lane 1", () => {
  const rows = (over) => CHECK_IDS.map((check) => ({ check, result: over[check] ?? "pass" }));
  assert.equal(laneFor(rows({}), []), 1);
  assert.equal(laneFor(rows({ C4: "flag" }), []), 2);
  assert.equal(laneFor(rows({ C3: "fail" }), [{ check: "C3" }]), 2);
  assert.equal(laneFor(rows({ C8: "flag" }), []), 3);
  assert.equal(laneFor(rows({ C9: "fail", C4: "flag" }), []), 3);
});

test("state follows the last event", () => {
  const [, released] = fixtures.find(([n]) => n === "valid-released-lane-1.json");
  assert.equal(stateOf(released.events), "released");
  assert.equal(stateOf([]), null);
});
