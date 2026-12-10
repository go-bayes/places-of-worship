// preview sign-in: copied by the portal kit into its overlay of convex/ as
// convex/http.ts, and pushed only to the preview deployment (project
// religionmap-preview) or to the kit's loopback backend. it is never part of
// the committed backend, and the live backend never accepts its issuer.
//
// POST /preview/token { subject, passphrase } returns a short-lived token for
// one of the three synthetic accounts the kit seeds, when the passphrase
// matches the deployment's PREVIEW_PASSPHRASE. the token is signed with the
// deployment's PREVIEW_SIGNING_KEY (pkcs8, base64), whose public half the
// kit put into the overlay's auth configuration; neither value is in code.
//
// the lead switches the passphrase stand-in off with PREVIEW_PASSPHRASE_OFF=1
// on the deployment: the route then answers 403 to every request, so only
// workos sign-in is left. GET /preview/config tells the sign-in page which
// ways are open: the workos client id, only while the deployment switches
// workos on (POW_AUTH_WORKOS=1), and whether the passphrase is accepted.
import { httpRouter } from "convex/server";
import { httpAction } from "./_generated/server";

declare const process: { env: Record<string, string | undefined> };

const ISSUER = "__PREVIEW_ISSUER__";
const AUDIENCE = "__PREVIEW_AUDIENCE__";
const ACCOUNTS = new Set(["kit-ra", "kit-reviewer", "kit-lead"]);
const LIFETIME_SECONDS = 2 * 3600;
// cloudflare's branch preview hosts; the kit's simulated preview host is
// added by PREVIEW_EXTRA_ORIGINS on the loopback backend only
const PREVIEW_ORIGIN = /^https:\/\/[a-z0-9-]+\.places-of-worship\.pages\.dev$/;

function allowedOrigin(origin: string | null): string | null {
  if (!origin) return null;
  if (PREVIEW_ORIGIN.test(origin)) return origin;
  const extra = (process.env.PREVIEW_EXTRA_ORIGINS || "").split(",").map((s) => s.trim()).filter(Boolean);
  return extra.includes(origin) ? origin : null;
}

function headersFor(origin: string | null): Record<string, string> {
  const base: Record<string, string> = { "content-type": "application/json", "cache-control": "no-store" };
  return origin ? { ...base, "access-control-allow-origin": origin, vary: "origin" } : base;
}

const encoder = new TextEncoder();

function base64url(bytes: Uint8Array): string {
  let text = "";
  for (const b of bytes) text += String.fromCharCode(b);
  return btoa(text).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

async function sha256(text: string): Promise<Uint8Array> {
  return new Uint8Array(await crypto.subtle.digest("SHA-256", encoder.encode(text)));
}

// compares digests, so the time taken does not depend on where the texts differ
async function samePassphrase(given: string, expected: string): Promise<boolean> {
  const [a, b] = await Promise.all([sha256(given), sha256(expected)]);
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a[i] ^ b[i];
  return diff === 0;
}

async function mint(subject: string, keyBase64: string, kid: string): Promise<string> {
  const der = Uint8Array.from(atob(keyBase64), (c) => c.charCodeAt(0));
  const key = await crypto.subtle.importKey("pkcs8", der, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["sign"]);
  const now = Math.floor(Date.now() / 1000);
  const header = base64url(encoder.encode(JSON.stringify({ alg: "RS256", typ: "JWT", kid })));
  const claims = base64url(encoder.encode(JSON.stringify({ iss: ISSUER, aud: AUDIENCE, sub: subject, iat: now, exp: now + LIFETIME_SECONDS })));
  const signature = new Uint8Array(await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, encoder.encode(`${header}.${claims}`)));
  return `${header}.${claims}.${base64url(signature)}`;
}

const http = httpRouter();

const passphraseOff = (): boolean => process.env.PREVIEW_PASSPHRASE_OFF === "1";

http.route({
  path: "/preview/config",
  method: "GET",
  handler: httpAction(async (_ctx, request) => {
    const clientId = process.env.POW_AUTH_WORKOS === "1" ? process.env.WORKOS_CLIENT_ID || null : null;
    const body = { workos_client_id: clientId, passphrase: !passphraseOff() };
    return new Response(JSON.stringify(body), { status: 200, headers: headersFor(allowedOrigin(request.headers.get("origin"))) });
  }),
});

http.route({
  path: "/preview/token",
  method: "OPTIONS",
  handler: httpAction(async (_ctx, request) => {
    const origin = allowedOrigin(request.headers.get("origin"));
    return new Response(null, {
      status: origin ? 204 : 403,
      headers: origin ? { "access-control-allow-origin": origin, "access-control-allow-methods": "POST", "access-control-allow-headers": "content-type", "access-control-max-age": "600", vary: "origin" } : {},
    });
  }),
});

http.route({
  path: "/preview/token",
  method: "POST",
  handler: httpAction(async (_ctx, request) => {
    const headers = headersFor(allowedOrigin(request.headers.get("origin")));
    const reply = (status: number, body: object) => new Response(JSON.stringify(body), { status, headers });
    if (passphraseOff()) return reply(403, { error: "the passphrase sign-in is switched off on this backend" });
    const expected = process.env.PREVIEW_PASSPHRASE;
    const key = process.env.PREVIEW_SIGNING_KEY;
    const kid = process.env.PREVIEW_KEY_ID;
    if (!expected || !key || !kid) return reply(503, { error: "the preview sign-in is not set up on this backend" });
    let body: { subject?: unknown; passphrase?: unknown } = {};
    try { body = await request.json(); } catch {}
    const subject = typeof body.subject === "string" ? body.subject : "";
    const passphrase = typeof body.passphrase === "string" ? body.passphrase : "";
    if (!ACCOUNTS.has(subject)) return reply(404, { error: "no such preview account" });
    if (!(await samePassphrase(passphrase, expected))) return reply(401, { error: "the passphrase was not accepted" });
    return reply(200, { token: await mint(subject, key, kid), expires_in: LIFETIME_SECONDS });
  }),
});

export default http;
