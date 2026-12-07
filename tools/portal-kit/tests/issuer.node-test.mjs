import assert from "node:assert/strict";
import { createPublicKey, verify } from "node:crypto";
import { readFileSync } from "node:fs";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { REPO } from "../lib/backend.mjs";
import { KIT_ISSUER, jwks, loadOrCreateKeys, mintToken, overlayAuthConfig, tokenIdentifier } from "../lib/issuer.mjs";

const keys = loadOrCreateKeys(join(mkdtempSync(join(tmpdir(), "kit-issuer-")), "keys.json"));

test("a minted token verifies against the issuer's jwks", () => {
  const token = mintToken(keys, "kit-ra");
  const [h, c, s] = token.split(".");
  const key = createPublicKey({ key: jwks(keys).keys[0], format: "jwk" });
  assert.equal(verify("RSA-SHA256", Buffer.from(`${h}.${c}`), key, Buffer.from(s, "base64url")), true);
  const claims = JSON.parse(Buffer.from(c, "base64url"));
  assert.equal(claims.iss, KIT_ISSUER);
  assert.equal(claims.sub, "kit-ra");
  assert.ok(claims.exp - claims.iat >= 3600);
});

test("the token identifier is the issuer and subject, as convex forms it", () => {
  assert.equal(tokenIdentifier("kit-lead"), `${KIT_ISSUER}|kit-lead`);
});

test("the overlay adds the test issuer and keeps every committed provider", () => {
  const committed = readFileSync(join(REPO, "convex/auth.config.ts"), "utf8");
  const overlay = overlayAuthConfig(committed, keys);
  assert.ok(overlay.includes(KIT_ISSUER));
  for (const issuer of ["https://accounts.google.com", "https://api.workos.com/", "user_management/"]) assert.ok(overlay.includes(issuer), issuer);
  assert.ok(overlay.includes(committed.split("providers: [")[1].trim().slice(0, 200)));
});

test("the committed auth configuration names no test issuer", () => {
  const committed = readFileSync(join(REPO, "convex/auth.config.ts"), "utf8");
  assert.ok(!committed.includes("kit-issuer"));
  assert.ok(!committed.includes("127.0.0.1"));
});
