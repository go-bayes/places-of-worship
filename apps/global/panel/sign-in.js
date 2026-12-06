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
  // (region-map.js, powPanelBackend), so sign-in is the preview's own route,
  // which exchanges the preview passphrase for a short-lived token for one
  // of the synthetic accounts. the portal link is hidden here, because the
  // portal talks to the live backend
  const PREVIEW_SITE = "https://bold-fly-61.convex.site";
  if (PREVIEW_HOST) {
    const portalRow = document.getElementById("sign-in-portal-row");
    if (portalRow) portalRow.hidden = true;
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
      if (!res.ok || !body.token) throw new Error(body.error || `the preview backend refused (${res.status})`);
      return body.token;
    });
    return;
  }

  // @ts-ignore set by convex-config.js
  const cfg = window.POW_CONVEX_CONFIG;
  const local = Boolean(cfg && typeof cfg.url === "string" && /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(cfg.url));
  if (!local) return;
  const section = /** @type {HTMLElement} */ (document.getElementById("sign-in-test"));
  section.hidden = false;
  offerAccounts(/** @type {HTMLElement} */ (document.getElementById("sign-in-test-users")), async (subject) => {
    const res = await fetch(`/__kit/token?subject=${encodeURIComponent(subject)}`);
    if (!res.ok) throw new Error(`the kit refused (${res.status})`);
    const { token } = await res.json();
    return token;
  });
})();
