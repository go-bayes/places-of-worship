// @ts-check
// renews a preview workos session before a call when its access token is
// within a minute of expiry (sign-in.js saves the session with its refresh
// token and the client id). one renewal at a time per page; a failed
// renewal leaves the session as it was, and the backend's refusal then
// sends the person to sign in again. no dom, so node tests load it directly
export const WORKOS_API = "https://api.workos.com";
export const RENEW_MARGIN_MS = 60000;

/** @param {string | null | undefined} token */
export function tokenClaims(token) {
  try {
    const part = String(token || "").split(".")[1];
    if (!part) return null;
    return JSON.parse(atob(part.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(part.length / 4) * 4, "=")));
  } catch {
    return null;
  }
}

/** @type {Promise<boolean> | null} */
let inFlight = null;

/**
 * @param {{ storage: Storage, key: string, fetchImpl?: typeof fetch, now?: number, margin?: number }} opts
 * @returns {Promise<boolean>} true when the session was renewed
 */
export async function renewIfDue({ storage, key, fetchImpl = fetch, now = Date.now(), margin = RENEW_MARGIN_MS }) {
  /** @type {any} */
  let saved = null;
  try { saved = JSON.parse(storage.getItem(key) || "null"); } catch {}
  if (!saved || saved.provider !== "workos" || !saved.refresh_token || !saved.client_id) return false;
  const claims = tokenClaims(saved.token);
  if (claims && typeof claims.exp === "number" && claims.exp * 1000 - now > margin) return false;
  if (inFlight) return inFlight;
  inFlight = (async () => {
    try {
      const res = await fetchImpl(`${WORKOS_API}/user_management/authenticate`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ client_id: saved.client_id, grant_type: "refresh_token", refresh_token: saved.refresh_token, ...(claims && claims.org_id ? { organization_id: claims.org_id } : {}) }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok || !body.access_token) return false;
      // another tab may have renewed meanwhile: keep the newer session
      /** @type {any} */
      let current = null;
      try { current = JSON.parse(storage.getItem(key) || "null"); } catch {}
      if (current && current.refresh_token !== saved.refresh_token) return true;
      storage.setItem(key, JSON.stringify({ ...saved, token: body.access_token, refresh_token: body.refresh_token || saved.refresh_token, saved_at: now }));
      return true;
    } catch {
      return false;
    } finally {
      inFlight = null;
    }
  })();
  return inFlight;
}
