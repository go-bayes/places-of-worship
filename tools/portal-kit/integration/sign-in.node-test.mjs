// the test issuer against the running local backend: seeded users sign in,
// an unlinked subject is refused, and a write checks the role. run by
// run.mjs, which sets POW_KIT_CLOUD and starts the backend first
import assert from "node:assert/strict";
import test from "node:test";
import { KEYS_PATH } from "../lib/backend.mjs";
import { loadOrCreateKeys, mintToken } from "../lib/issuer.mjs";
import { assertLocalBackend } from "../lib/local-switch.mjs";

const cloud = assertLocalBackend(process.env.POW_KIT_CLOUD || "http://127.0.0.1:3260");
const keys = loadOrCreateKeys(KEYS_PATH);

export async function call(kind, path, args, token) {
  const response = await fetch(`${cloud}/api/${kind}`, {
    method: "POST",
    headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify({ path, args, format: "json" }),
  });
  return response.json();
}

for (const [subject, roles] of [["kit-ra", ["ra"]], ["kit-reviewer", ["reviewer"]], ["kit-lead", ["pi", "reviewer"]]]) {
  test(`the seeded ${subject} signs in through the test issuer with its roles`, async () => {
    const result = await call("query", "users:me", {}, mintToken(keys, subject));
    assert.equal(result.status, "success", JSON.stringify(result));
    assert.deepEqual(result.value.roles, roles);
  });
}

test("an unlinked subject reaches no account", async () => {
  const result = await call("query", "users:me", {}, mintToken(keys, "kit-unlinked"));
  assert.equal(result.status, "success");
  assert.equal(result.value, null);
});

test("an unlinked subject's write is refused", async () => {
  const result = await call("mutation", "users:inviteUser", { email: "nobody@example.invalid", roles: ["ra"] }, mintToken(keys, "kit-unlinked"));
  assert.equal(result.status, "error");
  assert.match(result.errorMessage, /not active in this project/);
});

test("a write checks the role on the backend: an ra cannot invite", async () => {
  const result = await call("mutation", "users:inviteUser", { email: "nobody@example.invalid", roles: ["ra"] }, mintToken(keys, "kit-ra"));
  assert.equal(result.status, "error");
  assert.match(result.errorMessage, /role does not permit/);
});

test("a token signed by another key is refused", async () => {
  const stranger = loadOrCreateKeys(`${KEYS_PATH}.stranger-${process.pid}`);
  const result = await call("query", "users:me", {}, mintToken({ ...stranger, kid: keys.kid }, "kit-lead"));
  assert.notEqual(result.status === "success" && result.value !== null, true, JSON.stringify(result));
});

test("the seeded fixture is on the backend for the lead", async () => {
  const result = await call("query", "users:me", {}, mintToken(keys, "kit-lead"));
  assert.equal(result.value.initials, "KL");
});
