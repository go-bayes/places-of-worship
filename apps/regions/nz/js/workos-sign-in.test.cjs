// workos sessions (jb 2026-11-03): with workosClientId set in
// convex-config.js the shared client asks authkit for the access token
// before every request, a session authkit cannot renew signs out as an
// expired sign-in, a backend refusal reaches the sign-in card once, and the
// sign-in card offers "Sign in with Google" that starts the workos redirect;
// with the id empty, everything stays on the google id token. both portals'
// sign-in cards are checked in both modes. hand-rolled dom, no jsdom
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const CLIENT_ID = "client_01TESTWORKOS";
const GOOGLE_ID = "google-client-id";
const ORIGIN = "http://127.0.0.1:8765";
const PORTAL_PATH = "/apps/regions/nz/verification.html";

const jwtWithExpIn = (seconds, extra = {}) => {
  const b64 = (obj) => Buffer.from(JSON.stringify(obj)).toString("base64url");
  return `${b64({ alg: "RS256" })}.${b64({ sub: "user_01", exp: Math.floor(Date.now() / 1000) + seconds, ...extra })}.sig`;
};

function makeStorage() {
  const values = new Map();
  return {
    values,
    get length() { return values.size; },
    getItem(key) { return values.has(key) ? values.get(key) : null; },
    setItem(key, value) { values.set(key, String(value)); },
    removeItem(key) { values.delete(key); },
    key(index) { return [...values.keys()][index] ?? null; },
  };
}

function classList() {
  const set = new Set();
  return {
    add(name) { set.add(name); },
    remove(name) { set.delete(name); },
    toggle(name, force) { const on = force === undefined ? !set.has(name) : Boolean(force); if (on) set.add(name); else set.delete(name); return on; },
    contains(name) { return set.has(name); },
  };
}

function makeElement(id) {
  return {
    id, className: "", textContent: "", innerHTML: "", hidden: false, value: "", disabled: false, type: "",
    style: {}, attrs: {}, listeners: {}, children: [], classList: classList(),
    addEventListener(type, fn) { (this.listeners[type] ||= []).push(fn); },
    replaceChildren(...children) { this.children = children; this.innerHTML = ""; },
    setAttribute(name, value) { this.attrs[name] = value; },
    getAttribute(name) { return this.attrs[name]; },
    hasAttribute(name) { return name in this.attrs; },
    querySelector() { return null; },
    querySelectorAll() { return []; },
    getBoundingClientRect() { return { width: 0 }; },
    scrollIntoView() {},
    remove() {},
    click() { for (const fn of this.listeners.click || []) fn({ currentTarget: this }); },
  };
}

// one page: storage, a dom of named elements, google's and authkit's
// fakes, a fetch that answers by function path, and the named scripts
function makePage({ config, files, search = "?batch=nz-temporal-ra-workpack-001", pathname = PORTAL_PATH, answers = {}, ids = [] }) {
  const localStorage = makeStorage();
  const sessionStorage = makeStorage();
  const elements = new Map();
  const element = (id) => { const el = makeElement(id); elements.set(id, el); return el; };
  ids.forEach(element);
  const log = { fetches: [], googleRendered: [], googleInitialised: 0, disableAutoSelect: 0, created: [], tokenCalls: 0, signIns: 0, signOuts: [], replaced: [], appended: [] };
  const authkitState = { user: null, tokens: [], tokenError: null, exchange: false, createError: null };
  const authkit = {
    getUser: () => authkitState.user,
    async getAccessToken() {
      log.tokenCalls += 1;
      if (authkitState.tokenError) throw authkitState.tokenError;
      return authkitState.tokens[Math.min(log.tokenCalls - 1, authkitState.tokens.length - 1)];
    },
    async signIn() { log.signIns += 1; },
    signOut(options) {
      log.signOuts.push(options);
      authkitState.user = null;
      localStorage.removeItem(`workos:refresh-token:${CLIENT_ID}`);
      return Promise.resolve();
    },
  };
  class LoginRequiredError extends Error { constructor() { super("No access token available"); } }
  const location = {
    href: `${ORIGIN}${pathname}${search}`, origin: ORIGIN, pathname, search, hash: "",
    replace(url) { log.replaced.push(url); },
  };
  const window = {
    __POW_TEST_NO_BOOTSTRAP__: true,
    location, localStorage, sessionStorage,
    setTimeout, clearTimeout,
    matchMedia: () => ({ matches: false }),
    isSecureContext: true,
    POW_CONVEX_CONFIG: config,
    POW_COUNTRY_REGISTRY: { countries: [] },
    google: { accounts: { id: {
      initialize() { log.googleInitialised += 1; },
      renderButton(container, options) { log.googleRendered.push({ container, options }); },
      prompt() {},
      disableAutoSelect() { log.disableAutoSelect += 1; },
    } } },
    WorkOSAuthKit: {
      LoginRequiredError,
      async createClient(clientId, options) {
        log.created.push({ clientId, options });
        if (authkitState.createError) throw authkitState.createError;
        // workos refused the kept refresh token: authkit removes it
        if (authkitState.dropTokenOnInit) localStorage.removeItem(`workos:refresh-token:${clientId}`);
        if (authkitState.exchange) options.onRedirectCallback?.({});
        return authkit;
      },
    },
  };
  window.window = window;
  const document = {
    title: "",
    body: { classList: classList() },
    getElementById: (id) => elements.get(id) || null,
    // google's script counts as present, so nothing loads in the test
    querySelector: (selector) => (selector.includes("gsi/client") ? {} : null),
    querySelectorAll: () => [],
    createElement: (tag) => makeElement(`${tag}-${elements.size}`),
    head: { appendChild(node) { log.appended.push(node); } },
  };
  const context = vm.createContext({
    window, document, localStorage, sessionStorage, location, navigator: { geolocation: null },
    URL, URLSearchParams, Map, Set, Date, Number, String, Boolean, Object, Array, Math, JSON, RegExp, Intl, Promise, Error, TypeError, console, setTimeout, clearTimeout,
    atob: (value) => Buffer.from(value, "base64").toString("binary"),
    fetch: async (url, init) => {
      const body = JSON.parse(init.body);
      log.fetches.push({ url, path: body.path, args: body.args[0], authorization: init.headers.Authorization });
      const answer = answers[body.path];
      if (answer === "offline") throw new TypeError("Failed to fetch");
      const value = typeof answer === "function" ? answer(body) : answer;
      // { __status, __raw } answers with that http status and raw body, as
      // a gateway or a rate limit would; __error is convex's json error,
      // which convex sends with 560
      const status = value?.__status ?? (value?.__error ? 560 : 200);
      const reply = value && value.__error
        ? { status: "error", errorMessage: value.__error }
        : { status: "success", value: value === undefined ? null : value };
      const raw = value?.__raw ?? JSON.stringify(reply);
      // __bodyError: the connection drops while the answer is read
      const text = value?.__bodyError ? async () => { throw new TypeError("network error"); } : async () => raw;
      return { status, ok: status < 400, text };
    },
  });
  for (const file of files) {
    vm.runInContext(fs.readFileSync(path.join(__dirname, file), "utf8"), context, { filename: file });
  }
  return { window, document, elements, element, log, authkitState, LoginRequiredError, localStorage, sessionStorage };
}

const workosConfig = { enabled: true, url: "https://example.convex.cloud", googleClientId: GOOGLE_ID, workosClientId: CLIENT_ID };
const googleConfig = { enabled: true, url: "https://example.convex.cloud", googleClientId: GOOGLE_ID, workosClientId: "" };
// a row already bound to its workos identity, so no claim follows the landing
const landing = { user: { _id: "user_1", email: "ra@example.org", status: "active", workos_subject: "https://api.workos.com/user_management/client|user_01" }, tasks: [], manualTasks: [], myWork: [] };
const landingArgs = { countryCode: "NZ", batchId: "b1", limit: 1000 };
const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

(async () => {
  // 1. the switch: an empty workosClientId keeps the google path whole
  {
    const page = makePage({ config: googleConfig, files: ["convex-task-client.js"], answers: { "users:me": { _id: "user_1" } } });
    const token = jwtWithExpIn(3600);
    page.localStorage.setItem("powConvexAuth:v1", JSON.stringify({ token }));
    const client = new page.window.PowConvexTaskClient(googleConfig);
    assert.equal(client.usesWorkos, false);
    assert.equal(client.configured, true);
    assert.equal(client.canRestoreSession, true, "a kept google token restores");
    const user = await client.restoreSession();
    assert.equal(user._id, "user_1");
    assert.equal(page.log.fetches.at(-1).authorization, `Bearer ${token}`);
    assert.equal(page.log.created.length, 0, "authkit is never created in google mode");
    assert.equal(page.log.tokenCalls, 0);
    await tick();
    assert.equal(page.log.googleInitialised, 1, "google's script serves the hour-end refresh");
    client.signOut({ deliberate: true });
    assert.equal(page.log.disableAutoSelect, 1);
    assert.equal(page.log.signOuts.length, 0);
    assert.equal(page.log.appended.filter((node) => /authkit/.test(node.src || "")).length, 0, "the authkit bundle is never requested in google mode");
    // and neither portal page loads it with a tag of its own
    for (const portal of ["verification.html", "review.html"]) {
      assert.doesNotMatch(fs.readFileSync(path.join(__dirname, "..", portal), "utf8"), /authkit\.iife/, `${portal} loads no authkit tag`);
    }
    // without either id the client is unconfigured
    assert.equal(new page.window.PowConvexTaskClient({ enabled: true, url: "https://example.convex.cloud" }).configured, false);
  }

  // 2. workos mode is configured by the workos id alone, drops a google
  // token left from before the switch, and restores only with a kept
  // workos refresh token
  {
    const page = makePage({ config: workosConfig, files: ["convex-task-client.js"] });
    page.localStorage.setItem("powConvexAuth:v1", JSON.stringify({ token: jwtWithExpIn(3600) }));
    const client = new page.window.PowConvexTaskClient({ ...workosConfig, googleClientId: "" });
    assert.equal(client.usesWorkos, true);
    assert.equal(client.configured, true);
    assert.equal(client.authToken, "", "a google token is not restored in workos mode");
    assert.equal(page.localStorage.getItem("powConvexAuth:v1"), null, "and leaves the device");
    assert.equal(client.canRestoreSession, false);
    page.localStorage.setItem(`workos:refresh-token:${CLIENT_ID}`, "rt_1");
    assert.equal(client.canRestoreSession, true);
  }

  // 3. a kept workos session: authkit is created with the refresh token in
  // local storage (devMode) and the callback page as redirect; every
  // request asks authkit for the token first and carries the newest one
  {
    const page = makePage({ config: workosConfig, files: ["convex-task-client.js"], answers: { "users:claimInvite": "user_1", "tasks:raLanding": landing, "tasks:listMyTasks": [] } });
    page.localStorage.setItem(`workos:refresh-token:${CLIENT_ID}`, "rt_1");
    const first = jwtWithExpIn(300);
    const second = jwtWithExpIn(300, { sid: "renewed" });
    page.authkitState.user = { id: "user_01", email: "ra@example.org" };
    page.authkitState.tokens = [first, first, second];
    const client = new page.window.PowConvexTaskClient(workosConfig);
    const restored = await client.restoreSessionWithLanding(landingArgs);
    assert.equal(restored.user._id, "user_1");
    assert.equal(page.log.created.length, 1);
    const { clientId, options } = page.log.created[0];
    assert.equal(clientId, CLIENT_ID);
    assert.equal(options.devMode, true, "devMode is set explicitly: the refresh token stays in local storage");
    assert.equal(options.redirectUri, `${ORIGIN}/apps/regions/nz/auth-callback.html`);
    assert.equal(typeof options.onRefreshFailure, "function");
    // a device that has not claimed for this workos user claims before any
    // other request: until the claim binds the row, requireUser refuses it
    assert.deepEqual(page.log.fetches.map((entry) => entry.path), ["users:claimInvite", "tasks:raLanding"], "the claim comes first");
    assert.equal(page.localStorage.getItem("powWorkosClaimed:v1"), "user_01");
    assert.equal(page.log.fetches[0].authorization, `Bearer ${first}`);
    const before = page.log.tokenCalls;
    await client.listMyTasks({});
    assert.equal(page.log.tokenCalls, before + 1, "the token is asked for before the request");
    assert.equal(page.log.fetches.at(-1).authorization, `Bearer ${second}`, "the renewed token is the one sent");
    assert.equal(client.signedIn, true);
    assert.equal(page.log.googleInitialised, 0, "no google script in workos mode");
    // the next load on this device goes straight to the landing
    page.log.fetches.length = 0;
    const reloaded = new page.window.PowConvexTaskClient(workosConfig);
    assert.equal((await reloaded.restoreSessionWithLanding(landingArgs)).user._id, "user_1");
    assert.deepEqual(page.log.fetches.map((entry) => entry.path), ["tasks:raLanding"]);
    // another workos user on the same device claims again
    page.authkitState.user = { id: "user_02" };
    page.log.fetches.length = 0;
    const other = new page.window.PowConvexTaskClient(workosConfig);
    await other.restoreSessionWithLanding(landingArgs);
    assert.deepEqual(page.log.fetches.map((entry) => entry.path), ["users:claimInvite", "tasks:raLanding"]);
  }

  // 4. a session authkit cannot renew ends as an expired sign-in: the
  // request is not sent, the portal's state is cleared, workos is told
  {
    const page = makePage({ config: workosConfig, files: ["convex-task-client.js"], answers: { "tasks:raLanding": landing } });
    page.localStorage.setItem(`workos:refresh-token:${CLIENT_ID}`, "rt_1");
    page.authkitState.user = { id: "user_01" };
    page.authkitState.tokens = [jwtWithExpIn(300)];
    const client = new page.window.PowConvexTaskClient(workosConfig);
    await client.restoreSessionWithLanding(landingArgs);
    const sent = page.log.fetches.length;
    page.authkitState.tokenError = new page.LoginRequiredError();
    await assert.rejects(client.listMyTasks({}), (error) => error.authExpired === true && /Your sign-in expired/.test(error.message));
    assert.equal(page.log.fetches.length, sent, "nothing is sent without a token");
    assert.equal(client.authToken, "");
    assert.equal(client.user, null);
    assert.equal(
      JSON.stringify(page.log.signOuts),
      JSON.stringify([{ navigate: false, returnTo: `${ORIGIN}/apps/regions/nz/verification.html` }]),
      "workos ends the session without leaving the page, answering with this origin's contributor portal",
    );
    assert.equal(page.localStorage.getItem(`workos:refresh-token:${CLIENT_ID}`), null, "the refresh token leaves the device");
    assert.equal(page.localStorage.getItem("powWorkosClaimed:v1"), null, "and the device's claim record with it");
  }

  // 5. a transient renewal failure keeps the session for a retry
  {
    const page = makePage({ config: workosConfig, files: ["convex-task-client.js"], answers: { "tasks:raLanding": landing, "tasks:listMyTasks": [] } });
    page.localStorage.setItem(`workos:refresh-token:${CLIENT_ID}`, "rt_1");
    page.authkitState.user = { id: "user_01" };
    page.authkitState.tokens = [jwtWithExpIn(300)];
    const client = new page.window.PowConvexTaskClient(workosConfig);
    await client.restoreSessionWithLanding(landingArgs);
    page.authkitState.tokenError = Object.assign(new Error("Service unavailable"), { isTransient: true });
    await assert.rejects(client.listMyTasks({}), (error) => error.transient === true && !error.authExpired);
    assert.equal(page.log.signOuts.length, 0);
    assert.equal(page.localStorage.getItem(`workos:refresh-token:${CLIENT_ID}`), "rt_1");
    page.authkitState.tokenError = null;
    assert.equal(JSON.stringify(await client.listMyTasks({})), "[]", "the retry goes through");
  }

  // 6. authkit's background refresh failing signs the client out, so the
  // next request reads as an expired sign-in (the backend sees no token)
  {
    const page = makePage({ config: workosConfig, files: ["convex-task-client.js"], answers: { "tasks:raLanding": landing, "tasks:listMyTasks": { __error: "Authentication required." } } });
    page.localStorage.setItem(`workos:refresh-token:${CLIENT_ID}`, "rt_1");
    page.authkitState.user = { id: "user_01" };
    page.authkitState.tokens = [jwtWithExpIn(300)];
    const client = new page.window.PowConvexTaskClient(workosConfig);
    await client.restoreSessionWithLanding(landingArgs);
    page.log.created[0].options.onRefreshFailure({ signIn() {} });
    assert.equal(client.signedIn, false);
    assert.equal(page.localStorage.getItem(`workos:refresh-token:${CLIENT_ID}`), null);
    await assert.rejects(client.listMyTasks({}), (error) => error.authExpired === true);
    assert.equal(page.log.fetches.at(-1).authorization, undefined);
  }

  // 7. the return from workos: the callback page marked the hand-off
  // complete, so the invitation is claimed (with the ra's initials) before
  // the landing; the hand-off is taken once
  {
    const page = makePage({ config: workosConfig, files: ["convex-task-client.js"], answers: { "users:claimInvite": "user_1", "tasks:raLanding": landing } });
    page.localStorage.setItem(`workos:refresh-token:${CLIENT_ID}`, "rt_1");
    page.sessionStorage.setItem("powWorkosReturn:v1", JSON.stringify({ returnTo: PORTAL_PATH, initials: "JB", signedInAt: Date.now(), subject: "user_01" }));
    page.authkitState.user = { id: "user_01" };
    page.authkitState.tokens = [jwtWithExpIn(300)];
    const client = new page.window.PowConvexTaskClient(workosConfig);
    const restored = await client.restoreSessionWithLanding(landingArgs);
    assert.equal(restored.user._id, "user_1");
    assert.deepEqual(page.log.fetches.map((entry) => entry.path), ["users:claimInvite", "tasks:raLanding"]);
    assert.deepEqual(page.log.fetches[0].args, { initials: "JB" });
    assert.equal(page.sessionStorage.getItem("powWorkosReturn:v1"), null);
  }

  // 7b. a sign-in that completed for one account, while the device now
  // holds another (another tab signed in, or renewed an older session, in
  // between), opens as nobody: no convex request is made, the shared session
  // is left alone, and the card asks for the sign-in again
  {
    const page = makePage({ config: workosConfig, files: ["convex-task-client.js"], answers: { "users:claimInvite": "user_1", "tasks:raLanding": landing, "users:me": { _id: "user_1", status: "active" } } });
    page.localStorage.setItem(`workos:refresh-token:${CLIENT_ID}`, "rt_1");
    page.localStorage.setItem("powWorkosClaimed:v1", "user_01");
    page.sessionStorage.setItem("powWorkosReturn:v1", JSON.stringify({ returnTo: PORTAL_PATH, initials: "JB", signedInAt: Date.now(), subject: "user_02" }));
    page.authkitState.user = { id: "user_01" };
    page.authkitState.tokens = [jwtWithExpIn(300)];
    const client = new page.window.PowConvexTaskClient(workosConfig);
    assert.equal((await client.restoreSessionWithLanding(landingArgs)).user, null);
    assert.equal(page.log.fetches.length, 0, "no convex request");
    assert.equal(client.signedIn, false);
    assert.equal(page.log.signOuts.length, 0);
    assert.equal(page.localStorage.getItem(`workos:refresh-token:${CLIENT_ID}`), "rt_1");
    assert.match(client.signInError.message, /Another WorkOS account signed in on this device/);
    assert.equal(await client.restoreSession(), null);
  }

  // 8. a refusal from the backend (here: an account not linked yet) ends
  // the workos session and reaches the sign-in card once, never silently
  {
    const refusal = "This WorkOS account is not linked to a project account yet. Ask the project lead to link it.";
    const page = makePage({ config: workosConfig, files: ["convex-task-client.js"], answers: { "users:claimInvite": { __error: refusal }, "tasks:raLanding": { __error: refusal }, "users:me": { __error: refusal } } });
    page.localStorage.setItem(`workos:refresh-token:${CLIENT_ID}`, "rt_1");
    page.sessionStorage.setItem("powWorkosReturn:v1", JSON.stringify({ returnTo: PORTAL_PATH, initials: "", signedInAt: Date.now(), subject: "user_01" }));
    page.authkitState.user = { id: "user_01" };
    page.authkitState.tokens = [jwtWithExpIn(300)];
    const client = new page.window.PowConvexTaskClient(workosConfig);
    const restored = await client.restoreSessionWithLanding(landingArgs);
    assert.equal(restored.user, null);
    assert.equal(page.log.signOuts.length, 1, "the workos session ends");
    assert.equal(page.localStorage.getItem(`workos:refresh-token:${CLIENT_ID}`), null);
    const host = page.element("signInHost");
    const errors = [];
    await client.renderSignInButton(host, { onError: (error) => errors.push(error.message) });
    assert.deepEqual(errors, [refusal], "the card is told why");
    await client.renderSignInButton(host, { onError: (error) => errors.push(error.message) });
    assert.equal(errors.length, 1, "and only once");
    // a refused claim is not asked again for the rest of the page's life
    const claims = () => page.log.fetches.filter((entry) => entry.path === "users:claimInvite").length;
    assert.equal(claims(), 1);
    await assert.rejects(client.claimInvite(""), (error) => error.message === refusal);
    page.localStorage.setItem(`workos:refresh-token:${CLIENT_ID}`, "rt_again");
    page.authkitState.user = { id: "user_01" };
    assert.equal(await client.restoreSession(), null);
    assert.equal(claims(), 1, "no second claim request");
  }

  // 9. a kept session restored while offline keeps the refresh token, and a
  // claim that failed in transit is tried again once the connection is back
  {
    const answers = { "users:claimInvite": "offline", "tasks:raLanding": "offline", "users:me": "offline" };
    const page = makePage({ config: workosConfig, files: ["convex-task-client.js"], answers });
    page.localStorage.setItem(`workos:refresh-token:${CLIENT_ID}`, "rt_1");
    page.authkitState.user = { id: "user_01" };
    page.authkitState.tokens = [jwtWithExpIn(300)];
    const client = new page.window.PowConvexTaskClient(workosConfig);
    const restored = await client.restoreSessionWithLanding(landingArgs);
    assert.equal(restored.user, null);
    assert.equal(page.log.signOuts.length, 0);
    assert.equal(page.localStorage.getItem(`workos:refresh-token:${CLIENT_ID}`), "rt_1", "the session waits for the connection");
    assert.match(client.signInError.message, /Could not reach the project backend/);
    answers["users:claimInvite"] = "user_1";
    answers["tasks:raLanding"] = landing;
    const online = await client.restoreSessionWithLanding(landingArgs);
    assert.equal(online.user._id, "user_1");
    assert.equal(page.log.fetches.filter((entry) => entry.path === "users:claimInvite").length, 2);
  }

  // 10. a kept refresh token workos no longer honours restores nobody,
  // quietly, as an expired google token does
  {
    const page = makePage({ config: workosConfig, files: ["convex-task-client.js"] });
    page.localStorage.setItem(`workos:refresh-token:${CLIENT_ID}`, "rt_dead");
    page.authkitState.user = null;
    page.authkitState.dropTokenOnInit = true;
    const client = new page.window.PowConvexTaskClient(workosConfig);
    assert.equal(await client.restoreSession(), null);
    assert.equal(page.log.fetches.length, 0);
    assert.equal(client.signInError, null);
  }

  // 10b. a renewal that failed in transit on reload leaves the refresh token
  // kept and no user; the card says why, and the session waits
  {
    const page = makePage({ config: workosConfig, files: ["convex-task-client.js"] });
    page.localStorage.setItem(`workos:refresh-token:${CLIENT_ID}`, "rt_kept");
    page.authkitState.user = null;
    const client = new page.window.PowConvexTaskClient(workosConfig);
    assert.equal(await client.restoreSession(), null);
    assert.equal(page.log.fetches.length, 0);
    assert.match(client.signInError?.message || "", /Could not reach WorkOS to renew your sign-in/);
    assert.equal(page.localStorage.getItem(`workos:refresh-token:${CLIENT_ID}`), "rt_kept");
    assert.equal(page.log.signOuts.length, 0);
  }

  // 10c. the device recorded a claim, but the linked row is pending again
  // (an admin re-invited it): the landing is refused, users:me names the
  // pending row, and the client claims it once before naming the user
  {
    let active = false;
    const row = () => ({ _id: "user_1", email: "ra@example.org", status: active ? "active" : "pending", workos_subject: "user_01" });
    const page = makePage({
      config: workosConfig,
      files: ["convex-task-client.js"],
      answers: {
        "tasks:raLanding": () => (active ? { ...landing, user: row() } : { __error: "Authenticated user is not active in this project." }),
        "users:me": () => row(),
        "users:claimInvite": () => { active = true; return "user_1"; },
        "tasks:listMyTasks": [],
      },
    });
    page.localStorage.setItem(`workos:refresh-token:${CLIENT_ID}`, "rt_1");
    page.localStorage.setItem("powWorkosClaimed:v1", "user_01");
    page.authkitState.user = { id: "user_01" };
    page.authkitState.tokens = [jwtWithExpIn(300)];
    const client = new page.window.PowConvexTaskClient(workosConfig);
    const restored = await client.restoreSessionWithLanding(landingArgs);
    assert.equal(restored.user._id, "user_1");
    assert.equal(restored.user.status, "active");
    assert.deepEqual(page.log.fetches.map((entry) => entry.path), ["tasks:raLanding", "users:me", "users:claimInvite", "users:me"]);
    await client.listMyTasks({});
    assert.equal(page.log.fetches.filter((entry) => entry.path === "users:claimInvite").length, 1, "claimed once per page");
  }

  // 10d. a claim that meets a gateway error, a rate limit or a body that is
  // not convex's json is transient: the session and the claim are kept for a
  // retry. convex's own 560 json error stays a refusal
  {
    for (const failure of [
      { __status: 502, __raw: "<html>Bad gateway</html>" },
      { __status: 503, __raw: JSON.stringify({ status: "error", errorMessage: "Service unavailable" }) },
      { __status: 429, __raw: JSON.stringify({ status: "error", errorMessage: "Too many requests" }) },
      { __status: 200, __raw: "not json" },
      { __status: 200, __raw: "null" },
    ]) {
      const answers = { "users:claimInvite": failure, "tasks:raLanding": landing };
      const page = makePage({ config: workosConfig, files: ["convex-task-client.js"], answers });
      page.localStorage.setItem(`workos:refresh-token:${CLIENT_ID}`, "rt_1");
      page.authkitState.user = { id: "user_01" };
      page.authkitState.tokens = [jwtWithExpIn(300)];
      const client = new page.window.PowConvexTaskClient(workosConfig);
      const restored = await client.restoreSessionWithLanding(landingArgs);
      assert.equal(restored.user, null, `${failure.__status}: nobody named yet`);
      assert.equal(page.log.signOuts.length, 0, `${failure.__status}: the session is kept`);
      assert.equal(page.localStorage.getItem(`workos:refresh-token:${CLIENT_ID}`), "rt_1");
      assert.match(client.signInError.message, /Could not reach the project backend/);
      assert.equal(client.workosClaimRefusal, null, "not recorded as a refusal");
      answers["users:claimInvite"] = "user_1";
      assert.equal((await client.restoreSessionWithLanding(landingArgs)).user._id, "user_1", `${failure.__status}: the retry claims`);
      assert.equal(page.log.fetches.filter((entry) => entry.path === "users:claimInvite").length, 2);
    }
    // convex's 560 for a function that threw is a refusal
    const refused = makePage({ config: workosConfig, files: ["convex-task-client.js"], answers: { "users:claimInvite": { __error: "No project invitation found for x@example.org." } } });
    refused.localStorage.setItem(`workos:refresh-token:${CLIENT_ID}`, "rt_1");
    refused.authkitState.user = { id: "user_01" };
    refused.authkitState.tokens = [jwtWithExpIn(300)];
    const client = new refused.window.PowConvexTaskClient(workosConfig);
    assert.equal((await client.restoreSessionWithLanding(landingArgs)).user, null);
    assert.equal(refused.log.signOuts.length, 1);
    assert.match(client.workosClaimRefusal.message, /No project invitation/);
  }

  // 10e. the landing names the user only after a needed claim succeeds
  {
    const pending = { ...landing, user: { _id: "user_1", email: "ra@example.org", status: "pending", workos_subject: "user_01" } };
    const refusal = "Authenticated user is not active in this project.";
    const page = makePage({
      config: workosConfig,
      files: ["convex-task-client.js"],
      answers: {
        "tasks:raLanding": pending,
        "users:claimInvite": { __error: refusal },
        "users:me": { __error: refusal },
      },
    });
    page.localStorage.setItem(`workos:refresh-token:${CLIENT_ID}`, "rt_1");
    page.localStorage.setItem("powWorkosClaimed:v1", "user_01");
    page.authkitState.user = { id: "user_01" };
    page.authkitState.tokens = [jwtWithExpIn(300)];
    const client = new page.window.PowConvexTaskClient(workosConfig);
    const restored = await client.restoreSessionWithLanding(landingArgs);
    assert.equal(restored.user, null);
    assert.equal(client.user, null, "never named while the claim was refused");
    assert.equal(client.signedIn, false);
    assert.match(client.signInError.message, /not active in this project/);
  }

  // 10f. a renewal or a read that loses the connection keeps the workos
  // session: authkit passes on fetch's TypeError, and a body cut off
  // mid-read is a network failure, not a refusal
  {
    const answers = { "tasks:raLanding": landing, "tasks:listMyTasks": [] };
    const page = makePage({ config: workosConfig, files: ["convex-task-client.js"], answers });
    page.localStorage.setItem(`workos:refresh-token:${CLIENT_ID}`, "rt_1");
    page.localStorage.setItem("powWorkosClaimed:v1", "user_01");
    page.authkitState.user = { id: "user_01" };
    page.authkitState.tokens = [jwtWithExpIn(300)];
    const client = new page.window.PowConvexTaskClient(workosConfig);
    await client.restoreSessionWithLanding(landingArgs);
    page.authkitState.tokenError = new TypeError("Failed to fetch");
    await assert.rejects(client.listMyTasks({}), (error) => error.transient === true && !error.authExpired);
    assert.equal(page.log.signOuts.length, 0);
    assert.equal(page.localStorage.getItem(`workos:refresh-token:${CLIENT_ID}`), "rt_1", "the original refresh token is kept");
    page.authkitState.tokenError = null;
    assert.equal(JSON.stringify(await client.listMyTasks({})), "[]", "the retry goes through");
    answers["tasks:listMyTasks"] = { __bodyError: true };
    await assert.rejects(client.listMyTasks({}), (error) => error.network === true && !error.authExpired);
    assert.equal(client.signedIn, true);
    assert.equal(page.log.signOuts.length, 0);
    // a claim cut off mid-read is not recorded as a refusal
    const claimPage = makePage({ config: workosConfig, files: ["convex-task-client.js"], answers: { "users:claimInvite": { __bodyError: true }, "tasks:raLanding": landing } });
    claimPage.localStorage.setItem(`workos:refresh-token:${CLIENT_ID}`, "rt_1");
    claimPage.authkitState.user = { id: "user_01" };
    claimPage.authkitState.tokens = [jwtWithExpIn(300)];
    const claimer = new claimPage.window.PowConvexTaskClient(workosConfig);
    assert.equal((await claimer.restoreSessionWithLanding(landingArgs)).user, null);
    assert.equal(claimer.workosClaimRefusal, null);
    assert.equal(claimPage.log.signOuts.length, 0);
    assert.match(claimer.signInError.message, /Could not reach the project backend/);
  }

  // 10g. google mode answers as it did before workos: a 401 whose body is
  // not json reports the body and keeps the kept google token; other
  // answers that are not json, and 429 or 5xx json errors, are reported in
  // their own words with no transient mark
  {
    for (const [failure, message] of [
      [{ __status: 401, __raw: "Unauthorized by proxy" }, "Unauthorized by proxy"],
      [{ __status: 502, __raw: "<html>Bad gateway</html>" }, "<html>Bad gateway</html>"],
      [{ __status: 200, __raw: "not json" }, "not json"],
      [{ __status: 429, __raw: JSON.stringify({ status: "error", errorMessage: "Too many requests" }) }, "Too many requests"],
      [{ __status: 503, __raw: JSON.stringify({ status: "error", errorMessage: "Service unavailable" }) }, "Service unavailable"],
    ]) {
      const page = makePage({ config: googleConfig, files: ["convex-task-client.js"], answers: { "tasks:listMyTasks": failure } });
      const token = jwtWithExpIn(3600);
      page.localStorage.setItem("powConvexAuth:v1", JSON.stringify({ token }));
      const client = new page.window.PowConvexTaskClient(googleConfig);
      client.user = { _id: "user_1" };
      await assert.rejects(client.listMyTasks({}), (error) => error.message === message && !error.authExpired && !error.transient, `${failure.__status}: ${message}`);
      assert.equal(client.authToken, token, `${failure.__status}: the google token is kept`);
      assert.equal(JSON.parse(page.localStorage.getItem("powConvexAuth:v1")).token, token);
      client.clearAuthRefreshTimer();
    }
    // a body of json null: main read payload.errorMessage from null and
    // threw a TypeError, keeping the token; so does google mode now
    for (const status of [401, 200]) {
      const page = makePage({ config: googleConfig, files: ["convex-task-client.js"], answers: { "tasks:listMyTasks": { __status: status, __raw: "null" } } });
      const token = jwtWithExpIn(3600);
      page.localStorage.setItem("powConvexAuth:v1", JSON.stringify({ token }));
      const client = new page.window.PowConvexTaskClient(googleConfig);
      await assert.rejects(client.listMyTasks({}), (error) => error.name === "TypeError" && !error.authExpired, `json null with ${status}`);
      assert.equal(client.authToken, token);
      client.clearAuthRefreshTimer();
    }
    // an offline request in google mode carries no network mark, as before
    {
      const page = makePage({ config: googleConfig, files: ["convex-task-client.js"], answers: { "tasks:listMyTasks": "offline" } });
      page.localStorage.setItem("powConvexAuth:v1", JSON.stringify({ token: jwtWithExpIn(3600) }));
      const client = new page.window.PowConvexTaskClient(googleConfig);
      await assert.rejects(client.listMyTasks({}), (error) => error.message === "Failed to fetch" && error.network === undefined);
      client.clearAuthRefreshTimer();
    }
    // a json 401 is still an expired sign-in in google mode, as before
    const expired = makePage({ config: googleConfig, files: ["convex-task-client.js"], answers: { "tasks:listMyTasks": { __status: 401, __raw: JSON.stringify({ status: "error", errorMessage: "Unauthenticated" }) } } });
    expired.localStorage.setItem("powConvexAuth:v1", JSON.stringify({ token: jwtWithExpIn(3600) }));
    const signedOut = new expired.window.PowConvexTaskClient(googleConfig);
    await assert.rejects(signedOut.listMyTasks({}), (error) => error.authExpired === true);
    assert.equal(signedOut.authToken, "");
  }

  // 10h. workos mode loads the authkit bundle on first use, from the vendor
  // folder, and only once
  {
    const page = makePage({ config: workosConfig, files: ["convex-task-client.js"] });
    const library = page.window.WorkOSAuthKit;
    delete page.window.WorkOSAuthKit;
    const client = new page.window.PowConvexTaskClient(workosConfig);
    const made = client.ensureAuthKit();
    await tick();
    const scripts = page.log.appended.filter((node) => /authkit/.test(node.src || ""));
    assert.equal(scripts.length, 1);
    assert.equal(scripts[0].src, "../../vendor/authkit-js@0.20.5/dist/authkit.iife.min.js?v=20261103a");
    page.window.WorkOSAuthKit = library;
    scripts[0].onload();
    await made;
    assert.equal(page.log.created.length, 1);
    await client.ensureAuthKit();
    assert.equal(page.log.appended.filter((node) => /authkit/.test(node.src || "")).length, 1, "loaded once");
    // a bundle that fails to load is reported; the message asks for a reload
    const failing = makePage({ config: workosConfig, files: ["convex-task-client.js"] });
    delete failing.window.WorkOSAuthKit;
    const second = new failing.window.PowConvexTaskClient(workosConfig);
    const attempt = second.ensureAuthKit();
    await tick();
    failing.log.appended.at(-1).onerror();
    await assert.rejects(attempt, /WorkOS sign-in did not load/);
  }

  // 10i. in workos mode a successful answer is returned whatever its text:
  // contributor content that says "token" does not end the session. an
  // empty answer is transient, not "no account"
  {
    const queue = [{ _id: "draft_1", note: "the parish token book, 1888; JWT unrelated" }];
    const answers = { "tasks:raLanding": landing, "tasks:listMyTasks": queue, "users:me": { __status: 200, __raw: "" } };
    const page = makePage({ config: workosConfig, files: ["convex-task-client.js"], answers });
    page.localStorage.setItem(`workos:refresh-token:${CLIENT_ID}`, "rt_1");
    page.localStorage.setItem("powWorkosClaimed:v1", "user_01");
    page.authkitState.user = { id: "user_01" };
    page.authkitState.tokens = [jwtWithExpIn(300)];
    const client = new page.window.PowConvexTaskClient(workosConfig);
    await client.restoreSessionWithLanding(landingArgs);
    assert.equal(JSON.stringify(await client.listMyTasks({})), JSON.stringify(queue));
    assert.equal(page.log.signOuts.length, 0, "the workos session is kept");
    assert.equal(client.signedIn, true);
    await assert.rejects(client.me(), (error) => error.transient === true);
    assert.equal(page.log.signOuts.length, 0);
    // convex's own error naming an expired sign-in still ends it
    answers["tasks:listMyTasks"] = { __error: "Unauthenticated call to function" };
    await assert.rejects(client.listMyTasks({}), (error) => error.authExpired === true);
    assert.equal(page.log.signOuts.length, 1);
  }

  // 10j. a first claim that fails in transit keeps the hand-off, so the
  // retry claims with the ra's initials
  {
    const answers = { "users:claimInvite": "offline", "tasks:raLanding": landing };
    const page = makePage({ config: workosConfig, files: ["convex-task-client.js"], answers });
    page.localStorage.setItem(`workos:refresh-token:${CLIENT_ID}`, "rt_1");
    page.sessionStorage.setItem("powWorkosReturn:v1", JSON.stringify({ returnTo: PORTAL_PATH, initials: "JB", signedInAt: Date.now(), subject: "user_01" }));
    page.authkitState.user = { id: "user_01" };
    page.authkitState.tokens = [jwtWithExpIn(300)];
    const client = new page.window.PowConvexTaskClient(workosConfig);
    assert.equal((await client.restoreSessionWithLanding(landingArgs)).user, null);
    answers["users:claimInvite"] = "user_1";
    assert.equal((await client.restoreSessionWithLanding(landingArgs)).user._id, "user_1");
    const claims = page.log.fetches.filter((entry) => entry.path === "users:claimInvite");
    assert.equal(claims.length, 2);
    assert.deepEqual(claims[1].args, { initials: "JB" });
  }

  // 10k. a tab keeps the workos account it was established for: when the
  // shared refresh credential starts naming another account (signed in in
  // another tab), the token is never sent, and this tab neither ends that
  // account's session nor clears its copy on the device; a reload restores
  // as the new account
  {
    const answers = { "tasks:raLanding": landing, "tasks:listMyTasks": [] };
    const page = makePage({ config: workosConfig, files: ["convex-task-client.js"], answers });
    page.localStorage.setItem(`workos:refresh-token:${CLIENT_ID}`, "rt_1");
    page.localStorage.setItem("powWorkosClaimed:v1", "user_01");
    page.authkitState.user = { id: "user_01" };
    const mine = jwtWithExpIn(300);
    const theirs = jwtWithExpIn(300, { sub: "user_02" });
    // the restore and the landing take one token each, the first listing a third
    page.authkitState.tokens = [mine, mine, mine, theirs];
    const client = new page.window.PowConvexTaskClient(workosConfig);
    await client.restoreSessionWithLanding(landingArgs);
    assert.equal(JSON.stringify(await client.listMyTasks({})), "[]");
    const sent = page.log.fetches.length;
    // request-time renewal brings the other account's token
    await assert.rejects(client.listMyTasks({}), (error) => error.accountChanged === true && error.authExpired === true);
    assert.equal(page.log.fetches.length, sent, "the other account's token is never sent");
    assert.equal(client.signedIn, false);
    client.signOut();
    assert.equal(page.log.signOuts.length, 0, "the other account's workos session is left alone");
    assert.equal(page.localStorage.getItem(`workos:refresh-token:${CLIENT_ID}`), "rt_1");
    await assert.rejects(client.listMyTasks({}), (error) => error.accountChanged === true);
    // background renewal: the token is not installed, and the next request says why
    const bg = makePage({ config: workosConfig, files: ["convex-task-client.js"], answers: { "tasks:raLanding": landing, "tasks:listMyTasks": [] } });
    bg.localStorage.setItem(`workos:refresh-token:${CLIENT_ID}`, "rt_1");
    bg.localStorage.setItem("powWorkosClaimed:v1", "user_01");
    bg.authkitState.user = { id: "user_01" };
    bg.authkitState.tokens = [mine];
    const tab = new bg.window.PowConvexTaskClient(workosConfig);
    await tab.restoreSessionWithLanding(landingArgs);
    bg.log.created[0].options.onRefresh({ accessToken: theirs });
    assert.equal(tab.authToken, "", "not installed");
    const before = bg.log.fetches.length;
    await assert.rejects(tab.listMyTasks({}), (error) => error.accountChanged === true);
    assert.equal(bg.log.fetches.length, before);
    assert.equal(bg.log.signOuts.length, 0);
    // a renewal for the same account is installed as usual
    const page2 = makePage({ config: workosConfig, files: ["convex-task-client.js"], answers: { "tasks:raLanding": landing } });
    page2.localStorage.setItem(`workos:refresh-token:${CLIENT_ID}`, "rt_1");
    page2.localStorage.setItem("powWorkosClaimed:v1", "user_01");
    page2.authkitState.user = { id: "user_01" };
    page2.authkitState.tokens = [mine];
    const same = new page2.window.PowConvexTaskClient(workosConfig);
    await same.restoreSessionWithLanding(landingArgs);
    const renewed = jwtWithExpIn(600, { sid: "renewed" });
    page2.log.created[0].options.onRefresh({ accessToken: renewed });
    assert.equal(same.authToken, renewed);
    // a reload restores as the new account
    page.authkitState.user = { id: "user_02" };
    page.authkitState.tokens = [theirs];
    page.log.tokenCalls = 0;
    const reloaded = new page.window.PowConvexTaskClient(workosConfig);
    assert.equal((await reloaded.restoreSessionWithLanding(landingArgs)).user._id, "user_1");
    assert.equal(reloaded.authToken, theirs);
  }

  // 10k2. a tab signing out before any renewal has noticed that another
  // tab's account now holds the shared session leaves that session alone
  {
    const page = makePage({ config: workosConfig, files: ["convex-task-client.js"], answers: { "tasks:raLanding": landing } });
    page.localStorage.setItem(`workos:refresh-token:${CLIENT_ID}`, "rt_1");
    page.localStorage.setItem("powWorkosClaimed:v1", "user_01");
    page.authkitState.user = { id: "user_01" };
    page.authkitState.tokens = [jwtWithExpIn(300)];
    const older = new page.window.PowConvexTaskClient(workosConfig);
    await older.restoreSessionWithLanding(landingArgs);
    assert.equal(page.localStorage.getItem("powWorkosSessionOwner:v1"), "user_01");
    // another tab signs in a different account on the same device
    page.authkitState.user = { id: "user_02" };
    page.authkitState.tokens = [jwtWithExpIn(300, { sub: "user_02" })];
    page.log.tokenCalls = 0;
    page.localStorage.setItem("powWorkosClaimed:v1", "user_02");
    const newer = new page.window.PowConvexTaskClient(workosConfig);
    await newer.restoreSessionWithLanding(landingArgs);
    assert.equal(page.localStorage.getItem("powWorkosSessionOwner:v1"), "user_02");
    older.signOut({ deliberate: true });
    assert.equal(older.signedIn, false);
    assert.equal(page.log.signOuts.length, 0, "the newer account's workos session is left alone");
    assert.equal(page.localStorage.getItem(`workos:refresh-token:${CLIENT_ID}`), "rt_1");
    // the owner's own sign-out ends it
    newer.signOut({ deliberate: true });
    assert.equal(page.log.signOuts.length, 1);
    assert.equal(page.localStorage.getItem("powWorkosSessionOwner:v1"), null);
  }

  // 10k3. a deliberate sign-out in one tab stops the device's other tabs
  // of that account before their next request; the callback names the new
  // owner at the exchange, so an older tab stops even before the newer
  // portal restores, and its sign-out then leaves the new session alone
  {
    const answers = { "tasks:raLanding": landing, "tasks:listMyTasks": [] };
    const page = makePage({ config: workosConfig, files: ["convex-task-client.js"], answers });
    page.localStorage.setItem(`workos:refresh-token:${CLIENT_ID}`, "rt_1");
    page.localStorage.setItem("powWorkosClaimed:v1", "user_01");
    page.authkitState.user = { id: "user_01" };
    page.authkitState.tokens = [jwtWithExpIn(300)];
    const first = new page.window.PowConvexTaskClient(workosConfig);
    const second = new page.window.PowConvexTaskClient(workosConfig);
    await first.restoreSessionWithLanding(landingArgs);
    await second.restoreSessionWithLanding(landingArgs);
    first.signOut({ deliberate: true });
    assert.equal(page.log.signOuts.length, 1);
    const sent = page.log.fetches.length;
    await assert.rejects(second.listMyTasks({}), (error) => error.authExpired === true);
    assert.equal(page.log.fetches.length, sent, "the other tab sends nothing after the sign-out");
    assert.equal(second.signedIn, false);

    // the exchange in a callback tab names the new owner at once
    const p2 = makePage({ config: workosConfig, files: ["convex-task-client.js"], answers: { "tasks:raLanding": landing, "tasks:listMyTasks": [] } });
    p2.localStorage.setItem(`workos:refresh-token:${CLIENT_ID}`, "rt_1");
    p2.localStorage.setItem("powWorkosClaimed:v1", "user_01");
    p2.authkitState.user = { id: "user_01" };
    p2.authkitState.tokens = [jwtWithExpIn(300)];
    const older = new p2.window.PowConvexTaskClient(workosConfig);
    await older.restoreSessionWithLanding(landingArgs);
    p2.authkitState.exchange = true;
    p2.authkitState.user = { id: "user_02" };
    p2.window.location.pathname = "/apps/regions/nz/auth-callback.html";
    assert.equal(await p2.window.PowConvexTaskClient.completeWorkosCallback(workosConfig), true);
    assert.equal(p2.localStorage.getItem("powWorkosSessionOwner:v1"), "user_02");
    const before = p2.log.fetches.length;
    await assert.rejects(older.listMyTasks({}), (error) => error.accountChanged === true);
    assert.equal(p2.log.fetches.length, before);
    older.signOut({ deliberate: true });
    assert.equal(p2.log.signOuts.length, 0, "the older tab leaves the new session alone");
    assert.equal(p2.localStorage.getItem(`workos:refresh-token:${CLIENT_ID}`), "rt_1");
  }

  // 10l. a validation error that quotes a name with "Token" in it is a
  // refusal, not an expired sign-in
  {
    const answers = { "tasks:raLanding": landing, "tasks:listMyTasks": { __error: "Community alias \"Token Hill Chapel\" already names another community." } };
    const page = makePage({ config: workosConfig, files: ["convex-task-client.js"], answers });
    page.localStorage.setItem(`workos:refresh-token:${CLIENT_ID}`, "rt_1");
    page.localStorage.setItem("powWorkosClaimed:v1", "user_01");
    page.authkitState.user = { id: "user_01" };
    page.authkitState.tokens = [jwtWithExpIn(300)];
    const client = new page.window.PowConvexTaskClient(workosConfig);
    await client.restoreSessionWithLanding(landingArgs);
    await assert.rejects(client.listMyTasks({}), (error) => /Token Hill Chapel/.test(error.message) && !error.authExpired);
    assert.equal(page.log.signOuts.length, 0);
    assert.equal(client.signedIn, true);
  }

  // 11. the sign-in button: "Sign in with Google", which records where to
  // come back to and the initials, then hands over to workos
  {
    const page = makePage({ config: workosConfig, files: ["convex-task-client.js"] });
    const client = new page.window.PowConvexTaskClient(workosConfig);
    const host = page.element("signInHost");
    await client.renderSignInButton(host, { width: 240, initials: "JB" });
    assert.equal(host.children.length, 1);
    const button = host.children[0];
    assert.equal(button.textContent, "Sign in with Google");
    assert.equal(button.type, "button");
    assert.match(button.className, /\bprimary\b/);
    assert.equal(button.style.width, "240px");
    assert.equal(page.log.googleRendered.length, 0, "no google button in workos mode");
    button.click();
    await tick();
    assert.equal(page.log.signIns, 1, "the workos redirect starts");
    const handOff = JSON.parse(page.sessionStorage.getItem("powWorkosReturn:v1"));
    assert.equal(handOff.returnTo, `${PORTAL_PATH}?batch=nz-temporal-ra-workpack-001`);
    assert.equal(handOff.initials, "JB");
    assert.equal(handOff.signedInAt, undefined, "not complete until the callback page says so");
  }

  // 12. the callback page: a completed exchange marks the hand-off and
  // returns to the page that started it; a foreign return address is
  // replaced by the portal; a failed exchange stays with a link back
  {
    const page = makePage({ config: workosConfig, files: ["convex-task-client.js"], pathname: "/apps/regions/nz/auth-callback.html", search: "?code=abc&state=" });
    page.sessionStorage.setItem("powWorkosReturn:v1", JSON.stringify({ returnTo: "/apps/regions/nz/review.html?country=vu", initials: "JB", startedAt: Date.now() }));
    page.authkitState.exchange = true;
    page.authkitState.user = { id: "user_07" };
    assert.equal(await page.window.PowConvexTaskClient.completeWorkosCallback(workosConfig), true);
    assert.equal(page.log.created[0].options.devMode, true);
    assert.equal(page.log.created[0].options.redirectUri, `${ORIGIN}/apps/regions/nz/auth-callback.html`);
    assert.deepEqual(page.log.replaced, ["/apps/regions/nz/review.html?country=vu"]);
    const marked = JSON.parse(page.sessionStorage.getItem("powWorkosReturn:v1"));
    assert.ok(marked.signedInAt > 0);
    assert.equal(marked.initials, "JB");
    assert.equal(marked.subject, "user_07", "the hand-off names the account the exchange signed in");

    const foreign = makePage({ config: workosConfig, files: ["convex-task-client.js"], pathname: "/apps/regions/nz/auth-callback.html", search: "?code=abc" });
    foreign.sessionStorage.setItem("powWorkosReturn:v1", JSON.stringify({ returnTo: "https://evil.example/steal" }));
    foreign.authkitState.exchange = true;
    await foreign.window.PowConvexTaskClient.completeWorkosCallback(workosConfig);
    assert.deepEqual(foreign.log.replaced, ["verification.html"], "another site is never the return");

    // a same-origin url whose path opens with // or /\ would read as another
    // host in location.replace; it falls back to the portal
    for (const returnTo of [`${ORIGIN}//evil.example/steal`, "//evil.example/steal", `${ORIGIN}/\\evil.example/steal`, "/\\evil.example"]) {
      const slashes = makePage({ config: workosConfig, files: ["convex-task-client.js"], pathname: "/apps/regions/nz/auth-callback.html", search: "?code=abc" });
      slashes.sessionStorage.setItem("powWorkosReturn:v1", JSON.stringify({ returnTo }));
      slashes.authkitState.exchange = true;
      await slashes.window.PowConvexTaskClient.completeWorkosCallback(workosConfig);
      assert.deepEqual(slashes.log.replaced, ["verification.html"], `${returnTo} is refused`);
    }

    const failed = makePage({ config: workosConfig, files: ["convex-task-client.js"], pathname: "/apps/regions/nz/auth-callback.html", search: "?code=abc" });
    failed.sessionStorage.setItem("powWorkosReturn:v1", JSON.stringify({ returnTo: PORTAL_PATH }));
    const reports = [];
    assert.equal(await failed.window.PowConvexTaskClient.completeWorkosCallback(workosConfig, (message, back) => reports.push([message, back])), false);
    assert.deepEqual(failed.log.replaced, []);
    assert.deepEqual(reports, [["Sign-in did not complete. Go back and sign in again.", PORTAL_PATH]]);
    assert.equal(failed.sessionStorage.getItem("powWorkosReturn:v1"), null);

    const off = makePage({ config: googleConfig, files: ["convex-task-client.js"], pathname: "/apps/regions/nz/auth-callback.html" });
    const offReports = [];
    assert.equal(await off.window.PowConvexTaskClient.completeWorkosCallback(googleConfig, (message) => offReports.push(message)), false);
    assert.equal(off.log.created.length, 0);
    assert.match(offReports[0], /not switched on/);
  }

  // 13. the contributor portal's sign-in card in both modes: the same
  // host, google's button or the workos button
  for (const mode of ["google", "workos"]) {
    const config = mode === "workos" ? workosConfig : googleConfig;
    const page = makePage({
      config,
      files: ["convex-task-client.js", "status-vocabulary.js", "occupancy-contract.js", "function-chain-contract.js", "task-presentation.js", "verification-map.js"],
      ids: ["backendPanel", "googleSignInButton"],
    });
    const app = Object.create(page.window.NzVerificationMap.prototype);
    app.backend = new page.window.PowConvexTaskClient({ ...config, countryCode: "NZ" });
    app.backendUser = null;
    app.pendingDeepLink = null;
    app.backendLastError = "";
    app.syncPortalChrome = () => {};
    app.getRaInitials = () => "JB";
    app.renderBackendPanel();
    await tick();
    assert.match(page.elements.get("backendPanel").innerHTML, /id="googleSignInButton"/);
    const host = page.elements.get("googleSignInButton");
    if (mode === "google") {
      assert.equal(page.log.googleRendered.length, 1, "google renders its button");
      assert.equal(page.log.googleRendered[0].container, host);
      assert.equal(host.children.length, 0);
    } else {
      assert.equal(page.log.googleRendered.length, 0);
      assert.equal(host.children[0].textContent, "Sign in with Google");
      host.children[0].click();
      await tick();
      assert.equal(page.log.signIns, 1);
      assert.equal(JSON.parse(page.sessionStorage.getItem("powWorkosReturn:v1")).initials, "JB");
    }
  }

  // 14. the review portal's sign-in card in both modes
  for (const mode of ["google", "workos"]) {
    const config = mode === "workos" ? workosConfig : googleConfig;
    const page = makePage({
      config,
      search: "",
      pathname: "/apps/regions/nz/review.html",
      files: ["convex-task-client.js", "task-presentation.js", "review-portal.js"],
      ids: ["authPanel", "authStatus", "detailPanel", "queueGroupBy", "queueClaimFilter", "queueList", "queueStatus", "queueStatusText", "refreshQueue", "signInButton", "reviewSnapshotHost", "headerAccount", "queueRollup", "queueControls", "pageHeading", "reviewBoundary"],
    });
    const portal = page.window.__PowReviewPortalTest;
    portal.state.user = null;
    portal.renderAuth();
    await tick();
    assert.equal(page.elements.get("authPanel").hidden, false);
    assert.match(page.elements.get("authStatus").textContent, /Sign in to load reviewer-only tasks/);
    const host = page.elements.get("signInButton");
    if (mode === "google") {
      assert.equal(page.log.googleRendered[0]?.container, host);
    } else {
      assert.equal(page.log.googleRendered.length, 0);
      assert.equal(host.children[0].textContent, "Sign in with Google");
      host.children[0].click();
      await tick();
      assert.equal(JSON.parse(page.sessionStorage.getItem("powWorkosReturn:v1")).returnTo, "/apps/regions/nz/review.html");
      // the review page's sign-out answers with the contributor portal on the same origin
      assert.equal(new page.window.PowConvexTaskClient(workosConfig).workosSignOutUri(), `${ORIGIN}/apps/regions/nz/verification.html`);
    }
  }

  console.log("workos-sign-in: client modes, hand-off and both sign-in cards ok");
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
