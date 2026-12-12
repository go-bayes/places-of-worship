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
const { applyReading, combine, INSTRUCTION, INSTRUCTION_HASH, isClaudeFamilyAlias, modelConfig, modelsListRequest, NO_MODEL, parseReading, pickLatestClaudeModel, ranByOf, readingPayload, ANTHROPIC_MESSAGES, ANTHROPIC_MODELS, ANTHROPIC_VERSION, CLAUDE_INSTRUCTION_HASH, CLAUDE_INSTRUCTION_TEXT, CLAUDE_SYSTEM, instructionSent, modelChange, modelRequest, readReply, sendable, sendsExactLocation, sendsName } = await import("./judgements.ts");
const { runChecks, laneAfter, hasFailure } = await import("./placeChangeChecks.ts");
const { sha256 } = await import("./sha256.ts");

const model = { name: "stub-model", version: "1", instruction_hash: INSTRUCTION_HASH, at: 2 };
const rules = (over = {}) => runChecks({ authorKind: "ra", proposal: [{ facet: "tradition", value: "christian", reason: "a cross on the gable" }], basis: "visited", isNewPlace: false, nearbyOpen: 0, ...over }, 1);

test("m3: no model is configured unless both the endpoint and the model's name are set", () => {
  assert.equal(modelConfig({}), null);
  assert.equal(modelConfig({ POW_MODEL_ENDPOINT: "http://127.0.0.1:9/judge" }), null);
  assert.equal(modelConfig({ POW_MODEL_NAME: "m" }), null);
  assert.equal(modelConfig({ POW_MODEL_ENDPOINT: "file:///etc/passwd", POW_MODEL_NAME: "m" }), null);
  assert.deepEqual(modelConfig({ POW_MODEL_ENDPOINT: "http://127.0.0.1:9/judge", POW_MODEL_NAME: "m" }), { provider: "stub", endpoint: "http://127.0.0.1:9/judge", name: "m" });
  // round 5: the stub is reached on loopback only, so nothing outside is called without a key
  assert.equal(modelConfig({ POW_MODEL_ENDPOINT: "https://judge.example.org/judge", POW_MODEL_NAME: "m" }), null);
  assert.equal(modelConfig({ POW_MODEL_ENDPOINT: "http://user:pw@127.0.0.1:9/judge", POW_MODEL_NAME: "m" }), null);
  assert.match(NO_MODEL, /^No model is configured$/);
});

test("m3: the committed configuration names no model, endpoint or key", () => {
  const root = new URL("../../", import.meta.url);
  const names = [".env", ".env.local", ".env.example", "convex.json", "wrangler.toml"].map((n) => new URL(n, root)).filter((u) => existsSync(fileURLToPath(u)));
  for (const u of names) assert.doesNotMatch(readFileSync(u, "utf8"), /POW_MODEL_(ENDPOINT|NAME)|ANTHROPIC|OPENAI|API_KEY/i, fileURLToPath(u));
  // round 5: the key is read from the deployment's environment only, by
  // modelConfig, and travels in the messages api's header only
  const lib = readFileSync(new URL("./judgements.ts", import.meta.url), "utf8");
  const fns = readFileSync(new URL("../judgements.ts", import.meta.url), "utf8");
  assert.deepEqual([...new Set((lib + fns).match(/POW_MODEL_[A-Z_]+/g))].sort(), ["POW_MODEL_ENDPOINT", "POW_MODEL_KEY", "POW_MODEL_NAME"]);
  assert.equal((lib.match(/env\.POW_MODEL_KEY/g) ?? []).length, 1);
  assert.equal((lib.match(/"x-api-key": config\.key/g) ?? []).length, 1);
  assert.doesNotMatch(fns, /POW_MODEL_KEY|\.key\b|authorization/i);
  assert.doesNotMatch(lib + fns, /sk-ant-[A-Za-z0-9]/);
});

test("m2: the instruction hash is the sha-256 of the instruction sent", () => {
  assert.equal(INSTRUCTION_HASH, sha256(INSTRUCTION));
  assert.equal(readingPayload({ change_serial: 1, place_key: "osm:n1", lane: 1, proposal: [], checklist: rules() }, { provider: "stub", endpoint: "x", name: "m" }).instruction_hash, INSTRUCTION_HASH);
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
  const p = readingPayload({ change_serial: 7, place_key: "osm:n7", lane: 1, place_label: "St Mary", proposal: [{ facet: "tradition", value: "christian", reason: "r" }], basis: "b", checklist: rules() }, { provider: "stub", endpoint: "x", name: "m" });
  const text = JSON.stringify(p);
  assert.doesNotMatch(text, /author|contributor-|user/);
  assert.equal(p.change.serial, 7);
});

// ---- round 5, lane m: the claude adapter (m1) and the record (m2) ------------

const claudeEnv = { POW_MODEL_NAME: "claude-test-model", POW_MODEL_KEY: "kit-throwaway-value" };
const raRow = (over = {}) => ({ change_serial: 11, place_key: "osm:n11", lane: 1, author_kind: "ra", place_label: "St Mary", country_code: "NZ", location: { lat: -41.28654, lon: 174.77623 }, basis: "visited", proposal: [{ facet: "tradition", value: "christian", reason: "a cross on the gable", was: "unknown", evidence: ["https://example.org/history", "mailto:warden@example.org", "https://example.org/?phone=021%20555%201234"] }], source_claim: null, checklist: rules(), ...over });

test("m1: a claude model is configured only with a key; its endpoint is anthropic's own or a loopback stand-in, never another host", () => {
  assert.equal(modelConfig({ POW_MODEL_NAME: "claude-test-model" }), null);
  assert.equal(modelConfig({ POW_MODEL_NAME: "claude-test-model", POW_MODEL_KEY: "  " }), null);
  assert.deepEqual(modelConfig(claudeEnv), { provider: "anthropic", endpoint: ANTHROPIC_MESSAGES, name: "claude-test-model", key: "kit-throwaway-value" });
  assert.equal(modelConfig({ ...claudeEnv, POW_MODEL_ENDPOINT: "http://127.0.0.1:9/v1/messages" }).endpoint, "http://127.0.0.1:9/v1/messages");
  assert.equal(modelConfig({ ...claudeEnv, POW_MODEL_ENDPOINT: "https://proxy.example.org/v1/messages" }), null);
  assert.equal(modelConfig({ ...claudeEnv, POW_MODEL_ENDPOINT: "http://localhost.example.org/v1/messages" }), null);
  // a key without a claude name sends nothing anywhere but the loopback stub, and never the key
  const stub = modelConfig({ POW_MODEL_NAME: "kit-stub-model", POW_MODEL_KEY: "kit-throwaway-value", POW_MODEL_ENDPOINT: "http://127.0.0.1:9/judge" });
  assert.equal(stub.provider, "stub");
  assert.doesNotMatch(JSON.stringify(modelRequest(modelChange(raRow()), stub)), /kit-throwaway-value/);
});

test("m1: the claude request speaks the messages api: the key in its header only, the instruction as system text and one unforced strict tool, the change as the user turn", () => {
  const config = modelConfig(claudeEnv);
  const change = modelChange(raRow());
  const req = modelRequest(change, config);
  assert.equal(req.url, ANTHROPIC_MESSAGES);
  assert.equal(req.init.method, "POST");
  assert.deepEqual(req.init.headers, { "content-type": "application/json", "x-api-key": "kit-throwaway-value", "anthropic-version": ANTHROPIC_VERSION });
  assert.doesNotMatch(req.init.body, /kit-throwaway-value/);
  const body = JSON.parse(req.init.body);
  assert.deepEqual(Object.keys(body), ["model", "max_tokens", "system", "tools", "tool_choice", "messages"]);
  assert.equal(body.model, "claude-test-model");
  assert.ok(body.max_tokens > 0 && body.max_tokens <= 4096);
  assert.equal(body.system, CLAUDE_SYSTEM);
  assert.equal(body.tools.length, 1);
  assert.deepEqual(body.tool_choice, { type: "auto" });
  assert.equal(body.tools[0].input_schema.additionalProperties, false);
  assert.equal(body.tools[0].input_schema.properties.judgements.items.additionalProperties, false);
  assert.deepEqual(body.tools[0].input_schema.properties.judgements.items.properties.check.enum, ["C1", "C2", "C3", "C4", "C5", "C6", "C7", "C8", "C9"]);
  assert.equal(body.messages.length, 1);
  assert.equal(body.messages[0].role, "user");
  assert.deepEqual(JSON.parse(body.messages[0].content), change);
});

test("m1: claude family aliases resolve through /v1/models and pinned ids pass straight through", () => {
  assert.equal(isClaudeFamilyAlias("claude-sonnet"), true);
  assert.equal(isClaudeFamilyAlias("claude-opus"), true);
  assert.equal(isClaudeFamilyAlias("claude-haiku"), true);
  assert.equal(isClaudeFamilyAlias("claude-sonnet-4-5-20250929"), false);
  assert.equal(isClaudeFamilyAlias("claude-test-model"), false);
  const cfg = modelConfig({ POW_MODEL_NAME: "claude-sonnet", POW_MODEL_KEY: "kit-throwaway-value" });
  const listReq = modelsListRequest(cfg);
  assert.equal(listReq.url, ANTHROPIC_MODELS);
  assert.equal(listReq.init.method, "GET");
  assert.deepEqual(listReq.init.headers, { "x-api-key": "kit-throwaway-value", "anthropic-version": ANTHROPIC_VERSION });
  const loopCfg = modelConfig({ POW_MODEL_NAME: "claude-sonnet", POW_MODEL_KEY: "kit-throwaway-value", POW_MODEL_ENDPOINT: "http://127.0.0.1:9999/v1/messages" });
  assert.equal(modelsListRequest(loopCfg).url, "http://127.0.0.1:9999/v1/models");
  const picked = pickLatestClaudeModel({
    data: [
      { id: "claude-opus-5-5-20261101", created_at: "2026-11-01T00:00:00Z" },
      { id: "claude-sonnet-4-5-20250929", created_at: "2025-09-29T00:00:00Z" },
      { id: "claude-sonnet-5-5-20261015", created_at: "2026-10-15T00:00:00Z" },
    ],
  }, "claude-sonnet");
  assert.equal(picked, "claude-sonnet-5-5-20261015");
  assert.equal(pickLatestClaudeModel({ data: [{ id: "claude-opus-5-5" }] }, "claude-sonnet"), null);
  assert.equal(pickLatestClaudeModel(null, "claude-sonnet"), null);
  const overridden = modelRequest(modelChange(raRow()), cfg, picked);
  assert.equal(JSON.parse(overridden.init.body).model, "claude-sonnet-5-5-20261015");
});

test("m2: the instruction hash is the sha-256 of the instruction exactly as the request carries it", () => {
  const req = modelRequest(modelChange(raRow()), modelConfig(claudeEnv));
  assert.equal(instructionSent(req.init.body, "anthropic"), CLAUDE_INSTRUCTION_TEXT);
  assert.equal(sha256(instructionSent(req.init.body, "anthropic")), CLAUDE_INSTRUCTION_HASH);
  assert.equal(req.instruction_hash, CLAUDE_INSTRUCTION_HASH);
  assert.notEqual(CLAUDE_INSTRUCTION_HASH, INSTRUCTION_HASH);
  // a changed system text changes the hash
  const body = JSON.parse(req.init.body);
  body.system += " ";
  assert.notEqual(sha256(instructionSent(JSON.stringify(body), "anthropic")), CLAUDE_INSTRUCTION_HASH);
  const s = modelRequest(modelChange(raRow()), { provider: "stub", endpoint: "http://127.0.0.1:9/judge", name: "m" });
  assert.equal(sha256(instructionSent(s.init.body, "stub")), INSTRUCTION_HASH);
});

test("m1: no change in lane 3, and none whose c8 flagged or failed (by a rule or a model), is sendable", () => {
  assert.equal(sendable(raRow()), true);
  assert.equal(sendable(raRow({ lane: 3 })), false);
  const c8rule = rules({ proposal: [{ facet: "tradition", value: "christian", reason: "ring the caretaker on 021 555 1234" }] });
  assert.notEqual(c8rule.find((c) => c.check === "C8").result, "pass");
  assert.equal(sendable(raRow({ checklist: c8rule, lane: 2 })), false);
  const c8model = applyReading(rules(), [{ check: "C8", result: "hit" }], model);
  assert.equal(sendable(raRow({ checklist: c8model, lane: 2 })), false);
  const c8failed = rules().map((c) => (c.check === "C8" ? { ...c, result: "fail" } : c));
  assert.equal(sendable(raRow({ checklist: c8failed, lane: 2 })), false);
});

test("m1: the request carries facets, reasons, the number of links and the rules' results; never a link, an earlier value, a note, an override reason, an account or the source's verbatim claim", () => {
  const checklist = rules().map((c) => (c.check === "C2" ? { ...c, note: "a check note", override: { reason: "overridden because of the warden", by: "contributor-x", at: 1 } } : c));
  const ch = modelChange(raRow({ checklist, author_user_id: "users:abc", author: "contributor-123", source_claim: { record_ref: "atlas:42", release: "2026-11", licence: "CC BY 4.0", attribution: "An atlas", verbatim: "A quotation from a third party" } }));
  const text = JSON.stringify(ch);
  assert.deepEqual(ch.proposal, [{ facet: "tradition", value: "christian", reason: "a cross on the gable", evidence_links: 3 }]);
  assert.deepEqual(ch.source, { record_ref: "atlas:42", release: "2026-11", licence: "CC BY 4.0", attribution: "An atlas" });
  assert.deepEqual(ch.rules.map((r) => r.check), ["C1", "C2", "C3", "C4", "C5", "C6", "C7", "C8", "C9"]);
  for (const banned of ["was", "unknown", "a check note", "overridden because", "contributor-", "users:abc", "verbatim", "A quotation", "mailto", "warden", "021", "example.org"]) assert.ok(!text.includes(banned), `the request carried ${banned}`);
});

test("m1: an exact location is sent only from a published source; a location typed for a new place is sent as its country only, in any country", () => {
  // a place already known (openstreetmap): exact
  assert.deepEqual(modelChange(raRow()).location, { lat: -41.28654, lon: 174.77623 });
  // a new place an ra typed: country only
  const typed = modelChange(raRow({ place_key: "change:11", country_code: "BR", location: { lat: -22.90685, lon: -43.1729 } }));
  assert.equal(typed.location, null);
  assert.equal(typed.location_sent, "country only");
  assert.equal(typed.country_code, "BR");
  assert.doesNotMatch(JSON.stringify(typed), /-22\.9|-43\.1/);
  // an import naming its published source record: exact (brazil included)
  const imported = raRow({ place_key: "change:11", author_kind: "import", country_code: "BR", location: { lat: -22.90685, lon: -43.1729 }, source_claim: { record_ref: "source:row-9", licence: "CC BY 4.0" } });
  assert.equal(sendsExactLocation(imported), true);
  assert.deepEqual(modelChange(imported).location, { lat: -22.90685, lon: -43.1729 });
  // an import naming no source record: country only
  assert.equal(sendsExactLocation({ ...imported, source_claim: { licence: "CC BY 4.0" } }), false);
  assert.equal(modelChange(raRow({ location: undefined })).location_sent, "none");
});

test("m2: the model's name and version come from the reply, not the configuration; a reply naming no model, or not answering through the tool, is refused", () => {
  const reply = { id: "msg_1", type: "message", role: "assistant", model: "claude-reply-model-20261207", stop_reason: "tool_use", content: [{ type: "tool_use", id: "tu_1", name: "record_judgements", input: { judgements: [{ check: "C4", result: "fail", note: "a church 30 m away" }] } }] };
  const r = readReply(reply, "anthropic");
  assert.equal(r.ok, true);
  assert.equal(r.name, "claude-reply-model-20261207");
  assert.equal(r.version, "claude-reply-model-20261207");
  assert.deepEqual(r.judgements, [{ check: "C4", result: "hit", note: "a church 30 m away" }]);
  assert.equal(readReply({ ...reply, model: undefined }, "anthropic").ok, false);
  assert.match(readReply({ ...reply, content: [{ type: "text", text: "{}" }], stop_reason: "end_turn" }, "anthropic").error, /did not answer through record_judgements/);
  assert.equal(readReply({ type: "error", error: { type: "authentication_error" } }, "anthropic").ok, false);
  assert.match(readReply({ ...reply, content: [{ ...reply.content[0], input: { judgements: [{ check: "C10", result: "fail" }] } }] }, "anthropic").error, /outside C1 to C9/);
  // the stub names its model and version in its reply too
  assert.deepEqual(readReply({ model: "kit-stub-model", version: "stub-1", judgements: [] }, "stub"), { ok: true, name: "kit-stub-model", version: "stub-1", judgements: [] });
  assert.equal(readReply({ version: "stub-1", judgements: [] }, "stub").ok, false);
});

test("m1: a name a person typed is not sent until a reviewer confirms it; a known place's name and an import's own published name are", () => {
  const typed = raRow({ place_key: "change:11", place_label: "Tane family church", proposal: [{ facet: "name", value: "Tane family church", reason: "the sign" }] });
  const ch = modelChange(typed);
  assert.equal(ch.place_label, null);
  assert.equal(ch.proposal[0].value, null);
  assert.doesNotMatch(JSON.stringify(ch), /Tane/);
  // an edit of a known place's name is typed too
  assert.equal(modelChange(raRow({ proposal: [{ facet: "name", value: "St Mary's", reason: "the sign" }] })).proposal[0].value, null);
  // a known place's label goes only when it is the name the project holds (closure b9)
  assert.equal(modelChange(raRow()).place_label, null);
  assert.equal(modelChange(raRow({ place_key: "task:t1", stored_label: "St Mary" })).place_label, "St Mary");
  assert.equal(modelChange(raRow({ place_key: "task:t1", stored_label: "Holy Trinity" })).place_label, null);
  // once confirmed, it is sent
  assert.equal(modelChange({ ...typed, name_confirmed: { by: "contributor-r", at: 1 } }).place_label, "Tane family church");
  // an import's label equal to its source's own name field
  const imp = { ...typed, author_kind: "import", source_claim: { record_ref: "s:1", verbatim: { name: "Tane family church" } } };
  assert.equal(sendsName(imp, "Tane family church", true), true);
  assert.equal(modelChange(imp).place_label, "Tane family church");
  assert.equal(sendsName(imp, "Another name", true), false);
});

test("closure b3: a change whose source field holds a contact detail is never sent to a model", () => {
  const claim = { record_ref: "src:r1", release: "2026-12", licence: "CC BY 4.0", attribution: "warden@example.org" };
  // c8 flags the change, so it is not sent at all
  const checklist = runChecks({ authorKind: "import", proposal: [{ facet: "tradition", value: "christian", reason: "r" }], sourceClaim: claim, isNewPlace: false, nearbyOpen: 0 }, 1);
  assert.equal(sendable({ lane: laneAfter(checklist), checklist }), false);
});

test("closure b9: an import's own name that fails the rules-label screen is not sent before a reviewer confirms it", () => {
  const name = "Bible study with Aroha Ngata";
  const imp = { change_serial: 12, place_key: "change:12", lane: 2, author_kind: "import", place_label: name, proposal: [{ facet: "tradition", value: "christian", reason: "r" }], source_claim: { record_ref: "s:1", verbatim: { name } }, checklist: rules() };
  assert.equal(sendsName(imp, name, true), false);
  assert.equal(modelChange(imp).place_label, null);
  assert.ok(!JSON.stringify(modelChange(imp)).includes("Aroha"));
  assert.equal(modelChange({ ...imp, name_confirmed: { by: "contributor-r", at: 1 } }).place_label, name);
});

test("r5: a source field that reads as a contact detail is left out of the model's change, as the bundle leaves it out", () => {
  const ch = modelChange(raRow({ source_claim: { record_ref: "atlas:42", release: "2026-11", licence: "CC BY 4.0", attribution: "Photograph by @stjohnsparish, ring 0800 555 019" } }));
  assert.deepEqual(ch.source, { record_ref: "atlas:42", release: "2026-11", licence: "CC BY 4.0" });
});
