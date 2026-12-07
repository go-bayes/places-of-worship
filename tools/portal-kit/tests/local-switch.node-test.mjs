import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { REPO } from "../lib/backend.mjs";
import { assertLocalBackend, backendCallAllowed, hostedBackendsIn, isBackendCall, localTargets, rewriteServed } from "../lib/local-switch.mjs";

const targets = localTargets();
const served = execFileSync("git", ["ls-files", "--", "apps/*.html", "apps/*.js", "apps/*.mjs", "index.html"], { cwd: REPO, encoding: "utf8" }).trim().split("\n");

test("the committed config still names the hosted backend: the switch edits nothing", () => {
  const config = readFileSync(join(REPO, "apps/regions/nz/js/convex-config.js"), "utf8");
  assert.match(config, /https:\/\/pastel-goshawk-398\.convex\.cloud/);
});

test("no served page or script names a hosted backend after the switch", () => {
  let rewritten = 0;
  for (const file of served) {
    const text = readFileSync(join(REPO, file), "utf8");
    const out = rewriteServed(text, targets);
    assert.deepEqual(hostedBackendsIn(out), [], file);
    if (out !== text) rewritten += 1;
  }
  assert.ok(rewritten > 0, "the switch rewrote no file: the hosted address has moved");
});

test("each rewritten policy allows the loopback backend and its socket", () => {
  const page = readFileSync(join(REPO, "apps/regions/nz/verification.html"), "utf8");
  const policy = /connect-src([^;"]*)/.exec(rewriteServed(page, targets))[1];
  assert.match(policy, /http:\/\/127\.0\.0\.1:3260 ws:\/\/127\.0\.0\.1:3260/);
  assert.doesNotMatch(policy, /convex\.cloud/);
});

test("the served config points the portal at the loopback backend", () => {
  const config = rewriteServed(readFileSync(join(REPO, "apps/regions/nz/js/convex-config.js"), "utf8"), targets);
  assert.match(config, /var url = "http:\/\/127\.0\.0\.1:3260"/);
});

test("a backend that is not on this machine is refused", () => {
  assert.throws(() => assertLocalBackend("https://pastel-goshawk-398.convex.cloud"), /loopback/);
  assert.throws(() => assertLocalBackend("http://192.168.1.5:3260"), /loopback/);
  assert.throws(() => localTargets({ cloudPort: "3260@evil.example" }), /loopback/);
  assert.equal(assertLocalBackend("http://127.0.0.1:3260"), "http://127.0.0.1:3260");
});

test("a backend call to any host but the local one is not allowed", () => {
  assert.equal(isBackendCall("https://pastel-goshawk-398.convex.cloud/api/query", targets), true);
  assert.equal(backendCallAllowed("https://pastel-goshawk-398.convex.cloud/api/query", targets), false);
  assert.equal(backendCallAllowed("wss://pastel-goshawk-398.convex.cloud/api/1.0/sync", targets), false);
  assert.equal(backendCallAllowed("http://127.0.0.1:3260/api/query", targets), true);
  assert.equal(backendCallAllowed("ws://127.0.0.1:3260/api/1.0/sync", targets), true);
  assert.equal(isBackendCall("http://127.0.0.1:8000/apps/global/", targets), false);
  assert.equal(isBackendCall("https://api.openstreetmap.org/api/0.6/way/1/history.json", targets), false);
  assert.equal(isBackendCall("https://elsewhere.example/api/mutation", targets), true);
});
