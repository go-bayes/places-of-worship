// the kit's stub model: a loopback endpoint that answers every reading with
// fixed judgements, so the model toggle is tested with no outside call. the
// kit points the local backend at it (POW_MODEL_ENDPOINT, POW_MODEL_NAME);
// nothing committed names a model. GET /log lists what it was sent, so a test
// can prove a change of a place without the toggle never reached it.
//
// fixed answers, chosen by a marker in the change's basis or reasons:
//   [stub:flag-C4]  C4 flag ("a place of worship 30 m away")
//   [stub:flag-C8]  C8 flag
//   [stub:fail-C2]  C2 fail
//   [stub:pass-C2]  C2 pass (to show a model cannot pass what a rule failed)
//   [stub:tenth]    a check outside C1 to C9 (the reading is refused whole)
//   [stub:slow]     the answer comes back after 2.5 s (a reading in flight)
//   otherwise       C5 and C6 pass
import { createServer } from "node:http";

export const STUB_MODEL = "kit-stub-model";
export const STUB_VERSION = "stub-1";

export function stubAnswer(change) {
  const text = [change?.basis ?? "", ...((change?.proposal ?? []).map((p) => `${p.reason ?? ""} ${p.value ?? ""}`))].join(" ");
  const judgements = [];
  if (text.includes("[stub:tenth]")) judgements.push({ check: "C10", result: "flag", note: "a tenth check" });
  if (text.includes("[stub:flag-C4]")) judgements.push({ check: "C4", result: "flag", note: "a place of worship 30 m away may be the same place" });
  if (text.includes("[stub:flag-C8]")) judgements.push({ check: "C8", result: "flag", note: "a reason may name a person" });
  if (text.includes("[stub:fail-C2]")) judgements.push({ check: "C2", result: "fail", note: "the reason does not support the value" });
  if (text.includes("[stub:pass-C2]")) judgements.push({ check: "C2", result: "pass" });
  if (!judgements.length) judgements.push({ check: "C5", result: "pass" }, { check: "C6", result: "pass" });
  return { version: STUB_VERSION, judgements };
}

export function startModelStub() {
  const log = [];
  const server = createServer((req, res) => {
    if (req.method === "GET" && req.url === "/log") {
      res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(log));
      return;
    }
    if (req.method !== "POST" || req.url !== "/judge") {
      res.writeHead(404).end();
      return;
    }
    let body = "";
    req.on("data", (c) => { body += c; if (body.length > 1e6) req.destroy(); });
    req.on("end", () => {
      let payload = null;
      try { payload = JSON.parse(body); } catch {}
      log.push({ serial: payload?.change?.serial ?? null, model: payload?.model ?? null, instruction_hash: payload?.instruction_hash ?? null, at: Date.now() });
      const answer = () => res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(stubAnswer(payload?.change)));
      if (JSON.stringify(payload?.change ?? {}).includes("[stub:slow]")) setTimeout(answer, 2500);
      else answer();
    });
  });
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address();
      resolve({ url: `http://127.0.0.1:${port}`, log, close: () => server.close() });
    });
  });
}
