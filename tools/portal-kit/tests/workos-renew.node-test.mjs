// a preview workos session is renewed before a call within a minute of its
// expiry, against a stand-in for workos's authenticate route; a fresh
// session, a passphrase session and a failed renewal are left alone
import assert from "node:assert/strict";
import test from "node:test";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { REPO } from "../lib/backend.mjs";

const { renewIfDue, tokenClaims } = await import(pathToFileURL(join(REPO, "apps/global/panel/workos-renew.js")).href);
const KEY = "powConvexAuth:preview:v1";
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
const jwt = (claims) => `${b64({ alg: "RS256" })}.${b64(claims)}.c2ln`;
function store(value) {
  const map = new Map(value ? [[KEY, JSON.stringify(value)]] : []);
  return { getItem: (k) => map.get(k) ?? null, setItem: (k, v) => map.set(k, v), read: () => JSON.parse(map.get(KEY)) };
}
function standIn({ ok = true } = {}) {
  const seen = [];
  const fetchImpl = async (url, init) => {
    seen.push({ url, body: JSON.parse(init.body) });
    if (!ok) return { ok: false, status: 400, json: async () => ({ error: "invalid_grant" }) };
    return { ok: true, status: 200, json: async () => ({ access_token: jwt({ sub: "user_syn", exp: 9999999999, n: seen.length }), refresh_token: `refresh_${seen.length + 1}` }) };
  };
  return { seen, fetchImpl };
}
const NOW = 1_800_000_000_000;
const session = (expIn, extra = {}) => ({ token: jwt({ sub: "user_syn", org_id: "org_syn", exp: Math.floor((NOW + expIn) / 1000) }), refresh_token: "refresh_1", provider: "workos", client_id: "client_syn", saved_at: NOW, ...extra });

test("a session within 60 s of expiry is renewed once, through the reviewers' organisation", async () => {
  const s = store(session(30000));
  const { seen, fetchImpl } = standIn();
  const [a, b] = await Promise.all([renewIfDue({ storage: s, key: KEY, fetchImpl, now: NOW }), renewIfDue({ storage: s, key: KEY, fetchImpl, now: NOW })]);
  assert.equal(a, true);
  assert.equal(b, true);
  assert.equal(seen.length, 1, "two calls at once renew once");
  assert.equal(seen[0].url, "https://api.workos.com/user_management/authenticate");
  assert.deepEqual(seen[0].body, { client_id: "client_syn", grant_type: "refresh_token", refresh_token: "refresh_1", organization_id: "org_syn" });
  assert.equal(s.read().refresh_token, "refresh_2");
  assert.equal(tokenClaims(s.read().token).sub, "user_syn");
});

test("a fresh session, a passphrase session and no session are left alone", async () => {
  for (const value of [session(10 * 60000), { token: jwt({ sub: "kit-lead", exp: 1 }), saved_at: NOW }, null]) {
    const s = store(value);
    const { seen, fetchImpl } = standIn();
    assert.equal(await renewIfDue({ storage: s, key: KEY, fetchImpl, now: NOW }), false);
    assert.equal(seen.length, 0);
  }
});

test("a refused renewal leaves the session as it was", async () => {
  const value = session(-5000);
  const s = store(value);
  const { fetchImpl } = standIn({ ok: false });
  assert.equal(await renewIfDue({ storage: s, key: KEY, fetchImpl, now: NOW }), false);
  assert.deepEqual(s.read(), value);
});
