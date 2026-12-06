// @ts-check
// the map's sign-in page. a session saved on this origin is the one the
// contributor portal saves ("powConvexAuth:v1"), so a person signed in there
// is signed in on the map too. against a local test backend, the page also
// offers the evidence kit's synthetic accounts, whose tokens the kit's own
// server mints; that route exists only in the kit.
(function () {
  const KEY = "powConvexAuth:v1";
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

  // @ts-ignore set by convex-config.js
  const cfg = window.POW_CONVEX_CONFIG;
  const local = Boolean(cfg && typeof cfg.url === "string" && /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(cfg.url));
  if (!local) return;
  const section = /** @type {HTMLElement} */ (document.getElementById("sign-in-test"));
  const host = /** @type {HTMLElement} */ (document.getElementById("sign-in-test-users"));
  section.hidden = false;
  const accounts = [["kit-ra", "Test research assistant"], ["kit-reviewer", "Test reviewer"], ["kit-lead", "Test lead"]];
  for (const [subject, label] of accounts) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "pow-btn";
    button.dataset.subject = subject;
    button.textContent = label;
    button.addEventListener("click", async () => {
      button.disabled = true;
      try {
        const res = await fetch(`/__kit/token?subject=${encodeURIComponent(subject)}`);
        if (!res.ok) throw new Error(`the kit refused (${res.status})`);
        const { token } = await res.json();
        localStorage.setItem(KEY, JSON.stringify({ token, saved_at: Date.now() }));
        location.replace(back);
      } catch (err) {
        state.textContent = `Sign-in failed: ${err instanceof Error ? err.message : String(err)}`;
        button.disabled = false;
      }
    });
    host.appendChild(button);
  }
})();
