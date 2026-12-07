// the preview's deploy path (round 3, p1 and p2) without a network: every
// command names the preview and nothing else, the live deployment stops it,
// the overlay adds the preview route and issuer and nothing names the live
// deployment, and the passphrase file is made private and read back
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { PREVIEW, addPreviewToOverlay, checkOutput, makePassphrase, makeSigningKey, previewCli, previewEnv, previewHttpSource, readOrCreatePassphrase } from "../lib/preview.mjs";

const repo = new URL("../../../", import.meta.url);

test("p1: a command without a named target, or naming the live deployment, is refused before it runs", () => {
  assert.throws(() => previewCli(["env", "set", "X", "y"]), /names its target/);
  assert.throws(() => previewCli(["env", "set", "X", "y", "--deployment", "pastel-goshawk-398"]), /live deployment/);
  assert.throws(() => previewCli(["dev", "--once", "--env-file", "pastel-goshawk-398.env"]), /live deployment/);
});

test("p1: an output naming the live deployment stops the run; a push must name the preview", () => {
  assert.throws(() => checkOutput("Developing against dev deployment pastel-goshawk-398"), /live deployment/);
  assert.throws(() => checkOutput("Convex functions ready", { mustName: true }), /did not name bold-fly-61/);
  assert.equal(checkOutput("✔ Deployed to bold-fly-61", { mustName: true }), "✔ Deployed to bold-fly-61");
});

test("p1: the commands' environment carries no inherited deployment variables", () => {
  const env = previewEnv({ PATH: "/bin", CONVEX_DEPLOYMENT: "dev:pastel-goshawk-398", CONVEX_DEPLOY_KEY: "k", CONVEX_URL: "u", CONVEX_AGENT_MODE: "anonymous" });
  for (const name of ["CONVEX_DEPLOYMENT", "CONVEX_DEPLOY_KEY", "CONVEX_URL", "CONVEX_AGENT_MODE"]) assert.equal(env[name], undefined, name);
  assert.equal(env.PATH, "/bin");
});

test("p2: the overlay gains the preview route and issuer; a committed router of its own is not overwritten", () => {
  const dir = mkdtempSync(join(tmpdir(), "preview-overlay-"));
  mkdirSync(join(dir, "convex"));
  writeFileSync(join(dir, "convex", "auth.config.ts"), readFileSync(new URL("convex/auth.config.ts", repo), "utf8"));
  const key = makeSigningKey();
  addPreviewToOverlay(dir, key.jwks);
  const auth = readFileSync(join(dir, "convex", "auth.config.ts"), "utf8");
  assert.ok(auth.includes(PREVIEW.issuer));
  assert.ok(auth.includes("https://accounts.google.com"), "the committed providers stay");
  assert.doesNotMatch(auth, /privateBase64|BEGIN PRIVATE/);
  assert.ok(!auth.includes(key.privateBase64.slice(0, 40)), "the private key never enters the overlay");
  const http = readFileSync(join(dir, "convex", "http.ts"), "utf8");
  assert.ok(http.includes(`const ISSUER = "${PREVIEW.issuer}";`));
  assert.doesNotMatch(http, /pastel-goshawk|__PREVIEW_/);
  const other = mkdtempSync(join(tmpdir(), "preview-overlay-"));
  mkdirSync(join(other, "convex"));
  writeFileSync(join(other, "convex", "auth.config.ts"), auth);
  writeFileSync(join(other, "convex", "http.ts"), "export default {};\n");
  assert.throws(() => addPreviewToOverlay(other, key.jwks), /join its router/);
});

test("p2: the route's source holds no secret and accepts three synthetic accounts only", () => {
  const source = previewHttpSource();
  assert.match(source, /new Set\(\["kit-ra", "kit-reviewer", "kit-lead"\]\)/);
  assert.match(source, /process\.env\.PREVIEW_PASSPHRASE/);
  assert.match(source, /LIFETIME_SECONDS = 2 \* 3600/);
});

test("p2: the passphrase file is made with mode 600, read back, and never kept in the repository", () => {
  const dir = mkdtempSync(join(tmpdir(), "preview-pass-"));
  const path = join(dir, "pass.txt");
  const made = readOrCreatePassphrase(path);
  assert.equal(made.created, true);
  assert.match(made.passphrase, /^[a-z2-9]{4}(-[a-z2-9]{4}){3}$/);
  assert.equal(statSync(path).mode & 0o777, 0o600);
  assert.deepEqual(readOrCreatePassphrase(path), { passphrase: made.passphrase, created: false });
  assert.notEqual(makePassphrase(), makePassphrase());
  assert.throws(() => readOrCreatePassphrase(undefined), /name the passphrase file/);
  const kit = new URL("tools/portal-kit/", repo);
  for (const sub of ["", "preview/", "lib/", "tests/", "browser/", "backend/"]) {
    for (const name of readdirSync(new URL(sub, kit))) {
      assert.doesNotMatch(name, /passphrase/i, `${sub}${name}`);
      if (!/\.(mjs|ts|json)$/.test(name)) continue;
      const text = readFileSync(new URL(`${sub}${name}`, kit), "utf8");
      assert.doesNotMatch(text, /\/Users\/|handover\//, `${sub}${name} names a private path`);
    }
  }
  assert.equal(existsSync(new URL("tools/portal-kit/.state/preview/.env.local", repo)) && /pastel/.test(readFileSync(new URL("tools/portal-kit/.state/preview/.env.local", repo), "utf8")), false);
});
