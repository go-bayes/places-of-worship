// @ts-check
// the map's sign-in page. a session saved on this origin is the one the
// contributor portal saves ("powConvexAuth:v1"), so a person signed in there
// is signed in on the map too. against a local test backend, the page also
// offers the evidence kit's synthetic accounts, whose tokens the kit's own
// server mints; that route exists only in the kit.
(function () {
  // a branch alias host on cloudflare pages: one label under
  // places-of-worship.pages.dev, not an eight-hex deployment hash. there the
  // session is kept under the preview's own key, which the contributor
  // portals never read
  const PREVIEW_HOST = /^(?![0-9a-f]{8}\.)[a-z0-9-]+\.places-of-worship\.pages\.dev$/.test(location.hostname);
  const KEY = PREVIEW_HOST ? "powConvexAuth:preview:v1" : "powConvexAuth:v1";
  const params = new URLSearchParams(location.search);
  const fallback = new URL("./", location.href).href;
  const CALLBACK_PAGE = document.body.dataset.powPage === "callback";
  /** @param {string | null} raw */
  function sameOriginReturn(raw) {
    try {
      const url = new URL(raw || fallback, location.href);
      return url.origin === location.origin ? url.href : fallback;
    } catch {
      return fallback;
    }
  }
  const back = sameOriginReturn(params.get("return"));
  const state = /** @type {HTMLElement} */ (document.getElementById("sign-in-state"));
  const returnLink = /** @type {HTMLAnchorElement} */ (document.getElementById("sign-in-return"));
  returnLink.href = back;
  let saved = null;
  try { saved = localStorage.getItem(KEY); } catch {}
  if (saved) state.textContent = "You are signed in on this browser. Go back to the map to continue.";

  const accounts = [["kit-ra", "Test research assistant"], ["kit-reviewer", "Test reviewer"], ["kit-lead", "Test lead"]];
  /** @param {HTMLElement} host @param {(subject: string) => Promise<string>} mint */
  function offerAccounts(host, mint) {
    for (const [subject, label] of accounts) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "pow-btn";
      button.dataset.subject = subject;
      button.textContent = label;
      button.addEventListener("click", async () => {
        button.disabled = true;
        try {
          const token = await mint(subject);
          localStorage.setItem(KEY, JSON.stringify({ token, saved_at: Date.now() }));
          location.replace(back);
        } catch (err) {
          state.textContent = `Sign-in failed: ${err instanceof Error ? err.message : String(err)}`;
          button.disabled = false;
        }
      });
      host.appendChild(button);
    }
  }

  // a branch preview on cloudflare pages (one label under
  // places-of-worship.pages.dev): the map's panel uses the preview backend
  // (region-map.js, powPanelBackend), so sign-in is the preview's own. the
  // backend's /preview/config says which ways are open: workos (pkce, the
  // staging client, only when the backend switches workos on) and the
  // passphrase stand-in, which exchanges the preview passphrase for a
  // short-lived token for one of the synthetic accounts and which the lead
  // can switch off. the portal link is hidden here, because the portal talks
  // to the live backend. nothing here runs on religionmap.org
  const PREVIEW_SITE = "https://bold-fly-61.convex.site";
  const PREVIEW_CLOUD = "https://bold-fly-61.convex.cloud";
  const LIVE_CLOUD = "https://pastel-goshawk-398.convex.cloud";
  const WORKOS_API = "https://api.workos.com";
  const PKCE_KEY = PREVIEW_HOST ? "powWorkosPkce:preview:v1" : "powWorkosPkce:v1";
  /** @param {Uint8Array} bytes */
  function base64url(bytes) {
    let text = "";
    for (const b of bytes) text += String.fromCharCode(b);
    return btoa(text).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  }
  /** @param {number} n */
  const randomText = (n) => base64url(crypto.getRandomValues(new Uint8Array(n)));
  /** @param {string} verifier */
  async function challengeOf(verifier) {
    return base64url(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier))));
  }
  /** @param {string | null | undefined} token */
  function claimsOf(token) {
    try {
      const part = String(token || "").split(".")[1];
      return JSON.parse(atob(part.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(part.length / 4) * 4, "=")));
    } catch {
      return null;
    }
  }
  function savedSession() {
    try { return JSON.parse(localStorage.getItem(KEY) || "null"); } catch { return null; }
  }
  /** @param {{ access_token: string, refresh_token?: string }} body @param {string} clientId */
  function saveWorkos(body, clientId) {
    localStorage.setItem(KEY, JSON.stringify({ token: body.access_token, refresh_token: body.refresh_token || null, provider: "workos", client_id: clientId, saved_at: Date.now() }));
  }
  // cloudflare pages serves an html page at its extensionless address (and
  // redirects the .html one there, which would drop the code), so workos is
  // sent to that address
  const redirectUri = () => new URL("/apps/global/callback", location.origin).href;
  /** @param {Record<string, string>} body */
  async function authenticate(body) {
    const res = await fetch(`${WORKOS_API}/user_management/authenticate`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    const json = await res.json().catch(() => ({}));
    if (!res.ok || !json.access_token) throw new Error(json.error_description || json.message || json.error || `WorkOS refused the sign-in (${res.status})`);
    return json;
  }
  // the preview backend's sign-in switches; null when it does not answer
  // (then no way in is offered, rather than a guess)
  async function previewConfig() {
    try {
      const res = await fetch(`${PREVIEW_SITE}/preview/config`, { cache: "no-store" });
      if (res.ok) return await res.json();
    } catch {}
    return null;
  }

  /** @param {string} backendUrl */
  async function liveConfig(backendUrl) {
    try {
      const res = await fetch(`${backendUrl.replace(/\/+$/, "")}/api/query`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ path: "authConfig:publicConfig", args: {}, format: "json" }),
      });
      if (!res.ok) return null;
      const json = await res.json().catch(() => null);
      if (json && json.status === "success" && json.value) return { workos_client_id: json.value.workos_client_id || null, passphrase: false };
    } catch {}
    return null;
  }

  /** @param {Promise<{ workos_client_id?: string | null, passphrase?: boolean } | null>} configPromise */
  async function runWorkosFlow(configPromise) {
    const config = await configPromise;
    const clientId = config && typeof config.workos_client_id === "string" && config.workos_client_id ? config.workos_client_id : null;
    if (CALLBACK_PAGE) return void finishCallback(clientId);
    const saved = savedSession();
    // sign out: the session on this browser ends, and a workos session ends at workos too.
    // workos returns the browser to this preview's own sign-in page (registered as a sign-out
    // address), never to the application's default sign-out address on the live site
    if (params.has("sign_out")) {
      try { localStorage.removeItem(KEY); } catch {}
      const sid = saved && saved.provider === "workos" ? claimsOf(saved.token)?.sid : null;
      if (sid) {
        const returnTo = `${location.origin}/apps/global/sign-in`;
        location.replace(`${WORKOS_API}/user_management/sessions/logout?session_id=${encodeURIComponent(sid)}&return_to=${encodeURIComponent(returnTo)}`);
        return;
      }
      state.textContent = "You are signed out on this browser.";
    } else if (saved && saved.provider === "workos" && saved.refresh_token && clientId) {
      // an expired or refused workos session renews without asking again
      const claims = claimsOf(saved.token);
      const expired = !claims || typeof claims.exp !== "number" || claims.exp * 1000 < Date.now() + 30000;
      if (expired || params.has("refresh")) {
        state.textContent = "Renewing your sign-in…";
        try {
          saveWorkos(await authenticate({ client_id: clientId, grant_type: "refresh_token", refresh_token: saved.refresh_token, ...(claims && claims.org_id ? { organization_id: claims.org_id } : {}) }), clientId);
          location.replace(back);
          return;
        } catch (err) {
          try { localStorage.removeItem(KEY); } catch {}
          state.textContent = `Your sign-in could not be renewed (${err instanceof Error ? err.message : String(err)}). Sign in again.`;
        }
      }
    }
    if (!config) {
      if (!state.textContent) state.textContent = "Sign-in is not available: this preview's backend did not answer. Reload the page to try again.";
      return;
    }
    // WorkOS when it is on; the passphrase only while the deployment's
    // passphrase switch is on (the lead's fallback, so it may show beside WorkOS)
    if (clientId) {
      const section = /** @type {HTMLElement} */ (document.getElementById("sign-in-workos"));
      const button = /** @type {HTMLButtonElement} */ (document.getElementById("sign-in-workos-start"));
      section.hidden = false;
      button.addEventListener("click", async () => {
        button.disabled = true;
        const verifier = randomText(48);
        const nonce = randomText(24);
        sessionStorage.setItem(PKCE_KEY, JSON.stringify({ verifier, state: nonce, back, at: Date.now() }));
        const url = new URL(`${WORKOS_API}/user_management/authorize`);
        url.search = new URLSearchParams({ response_type: "code", client_id: clientId, redirect_uri: redirectUri(), provider: "authkit", state: nonce, code_challenge: await challengeOf(verifier), code_challenge_method: "S256" }).toString();
        location.assign(url.href);
      });
    }
    if (config.passphrase !== true) {
      if (!clientId && !state.textContent) state.textContent = "Sign-in is switched off on this preview.";
      return;
    }
    const section = /** @type {HTMLElement} */ (document.getElementById("sign-in-preview"));
    const input = /** @type {HTMLInputElement} */ (document.getElementById("sign-in-preview-passphrase"));
    section.hidden = false;
    offerAccounts(/** @type {HTMLElement} */ (document.getElementById("sign-in-preview-users")), async (subject) => {
      const passphrase = input.value.trim();
      if (!passphrase) {
        input.focus();
        throw new Error("enter the preview passphrase first, then choose the account again");
      }
      const res = await fetch(`${PREVIEW_SITE}/preview/token`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ subject, passphrase }),
      });
      const body = await res.json().catch(() => ({}));
      if (res.status === 401) throw new Error("the passphrase was not accepted; check it and choose the account again");
      if (res.status === 403) throw new Error("the passphrase sign-in is switched off on this preview; sign in with WorkOS");
      if (!res.ok || !body.token) throw new Error(body.error || `the preview backend refused (${res.status})`);
      return body.token;
    });
  }

  // the callback page: the code workos returned is exchanged with this
  // browser's verifier, and the state must be the one this browser sent
  /** @param {string | null} clientId */
  async function finishCallback(clientId) {
    let pending = null;
    try { pending = JSON.parse(sessionStorage.getItem(PKCE_KEY) || "null"); } catch {}
    sessionStorage.removeItem(PKCE_KEY);
    const target = pending && typeof pending.back === "string" ? sameOriginReturn(pending.back) : fallback;
    const fail = (/** @type {string} */ why) => {
      state.textContent = `Sign-in did not finish: ${why}.`;
      returnLink.href = new URL(`sign-in.html?return=${encodeURIComponent(target)}`, location.href).href;
      returnLink.textContent = "Try again";
    };
    if (params.get("error")) return fail(params.get("error_description") || params.get("error") || "WorkOS refused");
    const code = params.get("code");
    if (!clientId) return fail("WorkOS sign-in is not switched on for this preview");
    if (!code || !pending || !pending.verifier) return fail("this browser did not start the sign-in, or it started too long ago");
    if (params.get("state") !== pending.state) return fail("the reply does not match the sign-in this browser started");
    try {
      saveWorkos(await authenticate({ client_id: clientId, grant_type: "authorization_code", code, code_verifier: pending.verifier }), clientId);
      history.replaceState(null, "", location.pathname);
      location.replace(target);
    } catch (err) {
      fail(err instanceof Error ? err.message : String(err));
    }
  }

  /** @param {string} backendUrl */
  function wireInterestForm(backendUrl) {
    if (CALLBACK_PAGE) return;
    const section = document.getElementById("sign-in-interest");
    const form = /** @type {HTMLFormElement | null} */ (document.getElementById("sign-in-interest-form"));
    const emailEl = /** @type {HTMLInputElement | null} */ (document.getElementById("sign-in-interest-email"));
    const noteEl = /** @type {HTMLInputElement | null} */ (document.getElementById("sign-in-interest-note"));
    const submitBtn = /** @type {HTMLButtonElement | null} */ (document.getElementById("sign-in-interest-submit"));
    const statusEl = document.getElementById("sign-in-interest-status");
    if (!section || !form || !emailEl || !submitBtn || !statusEl) return;
    section.hidden = false;
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      const email = emailEl.value.trim();
      const note = noteEl ? noteEl.value.trim() : "";
      if (!email) { emailEl.focus(); return; }
      submitBtn.disabled = true;
      statusEl.textContent = "Recording your email…";
      try {
        const res = await fetch(`${backendUrl.replace(/\/+$/, "")}/api/mutation`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ path: "contributorInterest:register", args: note ? { email, note } : { email }, format: "json" }),
        });
        const json = await res.json().catch(() => ({}));
        if (!res.ok || json.status === "error") throw new Error(json.errorMessage || `Request failed (${res.status})`);
        const val = json.value || {};
        if (val.ok !== true) throw new Error(val.error || "Could not record your email.");
        statusEl.textContent = "Recorded. We will contact you for verification once we are accepting contributors.";
        form.reset();
      } catch (err) {
        statusEl.textContent = err instanceof Error ? err.message : String(err);
      } finally {
        submitBtn.disabled = false;
      }
    });
  }

  if (PREVIEW_HOST) {
    const portalRow = document.getElementById("sign-in-portal-row");
    if (portalRow) portalRow.hidden = true;
    const lede = document.getElementById("sign-in-lede");
    if (lede) lede.textContent = "This contributor workspace is still in progress; invited contributors and reviewers can sign in below.";
    wireInterestForm(PREVIEW_CLOUD);
    void runWorkosFlow(previewConfig());
    return;
  }

  // @ts-ignore set by convex-config.js
  const cfg = window.POW_CONVEX_CONFIG;
  const local = /^(127\.0\.0\.1|localhost)$/.test(location.hostname) || Boolean(cfg && typeof cfg.url === "string" && /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(cfg.url));
  if (local) {
    if (CALLBACK_PAGE) {
      state.textContent = "This page finishes a sign-in on a preview of the site only. Go back to the map.";
      return;
    }
    if (cfg && typeof cfg.url === "string") wireInterestForm(cfg.url);
    const section = /** @type {HTMLElement} */ (document.getElementById("sign-in-test"));
    section.hidden = false;
    offerAccounts(/** @type {HTMLElement} */ (document.getElementById("sign-in-test-users")), async (subject) => {
      const res = await fetch(`/__kit/token?subject=${encodeURIComponent(subject)}`);
      if (!res.ok) throw new Error(`the kit refused (${res.status})`);
      const { token } = await res.json();
      return token;
    });
    return;
  }

  // live religionmap.org: same WorkOS AuthKit + email-verification waitlist flow
  const portalRow = document.getElementById("sign-in-portal-row");
  if (portalRow) portalRow.hidden = true;
  const lede = document.getElementById("sign-in-lede");
  if (lede) lede.textContent = "This contributor workspace is still in progress; invited contributors and reviewers can sign in below.";
  wireInterestForm(LIVE_CLOUD);
  void runWorkosFlow(liveConfig(LIVE_CLOUD));
})();
