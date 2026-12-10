// the kit's static server refuses its own state, its run outputs and every
// dot-directory, and listens on loopback only (round 1, k1)
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { localTargets } from "../lib/local-switch.mjs";
import { refusedPath, startServer } from "../lib/serve.mjs";

test("k1: the kit's server refuses .state/, out/ and any dot-directory, and binds 127.0.0.1", async () => {
  const root = mkdtempSync(join(tmpdir(), "pow-kit-serve-"));
  const put = (rel, text) => { mkdirSync(join(root, rel, ".."), { recursive: true }); writeFileSync(join(root, rel), text); };
  put("index.html", "<p>ok</p>");
  put("tools/portal-kit/.state/issuer-keys.json", "{\"secret\":1}");
  put("tools/portal-kit/out/run-summary.json", "{}");
  put(".git/config", "[core]");
  put("apps/.private/x.txt", "x");
  put("tools/portal-kit/outside.txt", "fine");
  const server = await startServer({ root, port: 0, targets: localTargets() });
  try {
    const address = server.address();
    assert.equal(address.address, "127.0.0.1");
    const get = (p) => fetch(`http://127.0.0.1:${address.port}${p}`).then((r) => r.status);
    assert.equal(await get("/index.html"), 200);
    assert.equal(await get("/tools/portal-kit/outside.txt"), 200);
    for (const p of [
      "/tools/portal-kit/.state/issuer-keys.json",
      "/tools/portal-kit/%2estate/issuer-keys.json",
      "/tools/portal-kit/.state/",
      "/tools/portal-kit/out/run-summary.json",
      "/tools/portal-kit/out/",
      "/tools/portal-kit/out",
      "/.git/config",
      "/apps/.private/x.txt",
    ]) assert.equal(await get(p), 403, p);
  } finally {
    server.close();
  }
  assert.equal(refusedPath("/tools/portal-kit/output.txt"), false);
  assert.equal(refusedPath("/apps/global/index.html"), false);
});

test("the kit's server answers an html page at its extensionless address, as cloudflare pages does (the workos callback)", async () => {
  const root = mkdtempSync(join(tmpdir(), "pow-kit-serve-"));
  mkdirSync(join(root, "apps/global"), { recursive: true });
  writeFileSync(join(root, "apps/global/callback.html"), "<p>callback</p>");
  const server = await startServer({ root, port: 0, targets: localTargets() });
  try {
    const { port } = server.address();
    const res = await fetch(`http://127.0.0.1:${port}/apps/global/callback?code=x&state=y`);
    assert.equal(res.status, 200);
    assert.match(await res.text(), /callback/);
    assert.equal((await fetch(`http://127.0.0.1:${port}/apps/global/callback.html`)).status, 200);
    assert.equal((await fetch(`http://127.0.0.1:${port}/apps/global/absent`)).status, 404);
  } finally {
    server.close();
  }
});
