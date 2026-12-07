// the kit's stub model: a loopback endpoint that answers every reading with
// fixed judgements, so the model toggle is tested with no outside call. the
// kit points the local backend at it (POW_MODEL_ENDPOINT, POW_MODEL_NAME);
// nothing committed names a model. GET /log lists what it was sent, so a test
// can prove a change of a place without the toggle never reached it. the log
// keeps each change's shape and the sha-256 of its texts, never the texts.
//
// round 5: POST /v1/messages answers as the anthropic messages api does,
// through the record_judgements tool, naming its own model
// (MESSAGES_REPLY_MODEL, not the one requested), so the claude adapter is
// tested on loopback with a throwaway key and no outside call. a request
// without an x-api-key header is answered 401, as the api answers it. the
// log keeps a hash of the header, never the header itself.
//
// fixed answers, chosen by a marker in the change's basis or reasons:
//   [stub:flag-C4]  C4 flag ("a place of worship 30 m away")
//   [stub:flag-C8]  C8 flag
//   [stub:fail-C2]  C2 fail
//   [stub:pass-C2]  C2 pass (to show a model cannot pass what a rule failed)
//   [stub:tenth]    a check outside C1 to C9 (the reading is refused whole)
//   [stub:slow]     the answer comes back after 2.5 s (a reading in flight)
//   otherwise       C5 and C6 pass
import { createHash } from "node:crypto";
import { createServer } from "node:http";

export const STUB_MODEL = "kit-stub-model";
export const STUB_VERSION = "stub-1";
export const MESSAGES_REPLY_MODEL = "claude-kit-reply-20261207";

export function stubAnswer(change) {
  const text = [change?.basis ?? "", ...((change?.proposal ?? []).map((p) => `${p.reason ?? ""} ${p.value ?? ""}`))].join(" ");
  const judgements = [];
  if (text.includes("[stub:tenth]")) judgements.push({ check: "C10", result: "flag", note: "a tenth check" });
  if (text.includes("[stub:flag-C4]")) judgements.push({ check: "C4", result: "flag", note: "a place of worship 30 m away may be the same place" });
  if (text.includes("[stub:flag-C8]")) judgements.push({ check: "C8", result: "flag", note: "a reason may name a person" });
  if (text.includes("[stub:fail-C2]")) judgements.push({ check: "C2", result: "fail", note: "the reason does not support the value" });
  if (text.includes("[stub:pass-C2]")) judgements.push({ check: "C2", result: "pass" });
  if (!judgements.length) judgements.push({ check: "C5", result: "pass" }, { check: "C6", result: "pass" });
  return { model: STUB_MODEL, version: STUB_VERSION, judgements };
}

// what the log keeps of a change sent to the stub: its shape, never its
// text. a reason, a basis, a name or a source field is kept as its sha-256,
// so a test proves what was sent without the log holding any of it
const digest = (s) => (typeof s === "string" ? createHash("sha256").update(s).digest("hex") : null);
export function loggedChange(change) {
  if (!change || typeof change !== "object") return null;
  return {
    serial: change.serial ?? null,
    sha256: digest(JSON.stringify(change)),
    country_code: change.country_code ?? null,
    location: change.location ?? null,
    location_sent: change.location_sent ?? null,
    place_label_sha256: digest(change.place_label),
    place_label_withheld: change.place_label_withheld ?? null,
    basis_sha256: digest(change.basis),
    proposal: (change.proposal ?? []).map((p) => ({ facet: p.facet, value_sha256: digest(p.value), value_withheld: p.value_withheld ?? null, reason_sha256: digest(p.reason), evidence_links: p.evidence_links ?? 0 })),
    source_fields: change.source ? Object.keys(change.source) : [],
    rules: change.rules ?? [],
  };
}

export function startModelStub() {
  const log = [];
  const server = createServer((req, res) => {
    if (req.method === "GET" && req.url === "/log") {
      res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(log));
      return;
    }
    if (req.method !== "POST" || (req.url !== "/judge" && req.url !== "/v1/messages")) {
      res.writeHead(404).end();
      return;
    }
    let body = "";
    req.on("data", (c) => { body += c; if (body.length > 1e6) req.destroy(); });
    req.on("end", () => {
      let payload = null;
      try { payload = JSON.parse(body); } catch {}
      if (req.url === "/v1/messages") return messages(req, res, payload);
      log.push({ route: "judge", serial: payload?.change?.serial ?? null, model: payload?.model ?? null, instruction_hash: payload?.instruction_hash ?? null, change: loggedChange(payload?.change), at: Date.now() });
      const answer = () => res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(stubAnswer(payload?.change)));
      if (JSON.stringify(payload?.change ?? {}).includes("[stub:slow]")) setTimeout(answer, 2500);
      else answer();
    });
  });
  // the messages api's shape: the change is the user turn's json; the answer
  // is one tool_use block of record_judgements
  function messages(req, res, body) {
    const key = req.headers["x-api-key"];
    let change = null;
    try { change = JSON.parse(body?.messages?.[0]?.content ?? "null"); } catch {}
    const instruction = body ? JSON.stringify({ system: body.system, tools: body.tools, tool_choice: body.tool_choice }) : "";
    log.push({
      route: "messages",
      serial: change?.serial ?? null,
      model: body?.model ?? null,
      api_key_sha256: typeof key === "string" ? createHash("sha256").update(key).digest("hex") : null,
      anthropic_version: req.headers["anthropic-version"] ?? null,
      instruction_hash: createHash("sha256").update(instruction).digest("hex"),
      keys: body ? Object.keys(body) : [],
      change: loggedChange(change),
      at: Date.now(),
    });
    if (typeof key !== "string" || !key) {
      res.writeHead(401, { "content-type": "application/json" }).end(JSON.stringify({ type: "error", error: { type: "authentication_error", message: "x-api-key header is required" } }));
      return;
    }
    const judgements = stubAnswer(change).judgements.map((j) => ({ ...j, result: j.result === "flag" ? "fail" : j.result }));
    const reply = { id: `msg_kit_${log.length}`, type: "message", role: "assistant", model: MESSAGES_REPLY_MODEL, stop_reason: "tool_use", stop_sequence: null, content: [{ type: "tool_use", id: `toolu_kit_${log.length}`, name: "record_judgements", input: { judgements } }], usage: { input_tokens: 1, output_tokens: 1 } };
    res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(reply));
  }
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address();
      resolve({ url: `http://127.0.0.1:${port}`, log, close: () => server.close() });
    });
  });
}
