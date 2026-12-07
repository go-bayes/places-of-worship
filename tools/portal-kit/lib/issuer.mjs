// a local test issuer. the kit signs short rs256 tokens for its seeded
// users; the local backend accepts them through an overlay copy of
// convex/auth.config.ts that only the kit pushes, and only to the loopback
// backend. the keys are made on first use and kept in the ignored .state
// directory, never in the repository.
import { createPrivateKey, createPublicKey, generateKeyPairSync, randomUUID, sign } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

export const KIT_ISSUER = "http://127.0.0.1:3262/kit-issuer";
export const KIT_AUDIENCE = "pow-portal-kit";

export function loadOrCreateKeys(path) {
  if (existsSync(path)) return JSON.parse(readFileSync(path, "utf8"));
  const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const kid = randomUUID();
  const keys = { kid, privatePem: privateKey.export({ type: "pkcs8", format: "pem" }) };
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, JSON.stringify(keys), { mode: 0o600 });
  return keys;
}

export function jwks(keys) {
  const jwk = createPublicKey(createPrivateKey(keys.privatePem)).export({ format: "jwk" });
  return { keys: [{ ...jwk, kid: keys.kid, alg: "RS256", use: "sig" }] };
}

// the jwks inline, so the local backend never fetches a key over the network
export function jwksDataUri(keys) {
  return `data:text/plain;charset=utf-8;base64,${Buffer.from(JSON.stringify(jwks(keys))).toString("base64")}`;
}

const b64url = (value) => Buffer.from(value).toString("base64url");

// a signed token for one subject. lifetime defaults to twelve hours, longer
// than any kit run, because the portal's refresh path is google's alone
export function mintToken(keys, subject, { lifetimeSeconds = 12 * 3600, now = Math.floor(Date.now() / 1000), extra = {} } = {}) {
  const header = { alg: "RS256", typ: "JWT", kid: keys.kid };
  const claims = { iss: KIT_ISSUER, aud: KIT_AUDIENCE, sub: subject, iat: now, exp: now + lifetimeSeconds, ...extra };
  const body = `${b64url(JSON.stringify(header))}.${b64url(JSON.stringify(claims))}`;
  const signature = sign("RSA-SHA256", Buffer.from(body), createPrivateKey(keys.privatePem));
  return `${body}.${signature.toString("base64url")}`;
}

// the token identifier convex derives for this issuer and subject: the
// users row's auth_subject for a seeded user
export function tokenIdentifier(subject) {
  return `${KIT_ISSUER}|${subject}`;
}

// the provider the overlay adds to the committed auth configuration
export function overlayProvider(keys) {
  return {
    type: "customJwt",
    issuer: KIT_ISSUER,
    algorithm: "RS256",
    jwks: jwksDataUri(keys),
    applicationID: KIT_AUDIENCE,
  };
}

// the overlay's auth.config.ts: the committed file with the kit's provider
// first in its list. refuses a committed file whose shape it does not know
export function overlayAuthConfig(committed, keys) {
  const anchor = "providers: [";
  if (committed.split(anchor).length !== 2) {
    throw new Error("portal kit: convex/auth.config.ts no longer has one providers list");
  }
  const provider = JSON.stringify(overlayProvider(keys), null, 2).replace(/\n/g, "\n    ");
  return committed.replace(anchor, `${anchor}\n    // portal kit test issuer: overlay only, loopback backend only\n    ${provider} as const,`);
}
