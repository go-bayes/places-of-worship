// the preview deployment (project religionmap-preview, deployment
// bold-fly-61): the kit's overlay of convex/ with the preview sign-in route
// and its issuer, the signing key and the passphrase, and the guards every
// command that names a hosted deployment passes through. the live
// deployment is refused wherever a name or an output is read.
import { spawnSync } from "node:child_process";
import { createPublicKey, generateKeyPairSync, randomInt, randomUUID } from "node:crypto";
import { chmodSync, cpSync, existsSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { KIT_DIR, OVERLAY, assertOverlayLocal, convexEnv, seedPayload } from "./backend.mjs";

export const PREVIEW = Object.freeze({
  name: "bold-fly-61",
  target: "dev:bold-fly-61",
  cloud: "https://bold-fly-61.convex.cloud",
  site: "https://bold-fly-61.convex.site",
  issuer: "https://bold-fly-61.convex.site/preview-issuer",
  audience: "religionmap-preview",
});
export const LIVE = /pastel-goshawk-398/;
export const PREVIEW_OVERLAY = join(KIT_DIR, ".state", "preview");
export const PREVIEW_ACCOUNTS = ["kit-ra", "kit-reviewer", "kit-lead"];

// a key pair made for one deploy: the private half goes only to the
// deployment's environment, the public half into the overlay's auth config
export function makeSigningKey() {
  const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const kid = randomUUID();
  const jwk = createPublicKey(privateKey).export({ format: "jwk" });
  return {
    kid,
    privateBase64: privateKey.export({ type: "pkcs8", format: "der" }).toString("base64"),
    jwks: { keys: [{ ...jwk, kid, alg: "RS256", use: "sig" }] },
  };
}

// a passphrase a person can type on a phone: four groups of four from an
// alphabet without look-alike characters (about 79 bits)
export function makePassphrase() {
  const alphabet = "abcdefghjkmnpqrstuvwxyz23456789";
  return Array.from({ length: 4 }, () => Array.from({ length: 4 }, () => alphabet[randomInt(alphabet.length)]).join("")).join("-");
}

// the passphrase file: read when present, else made with a fresh passphrase
// (mode 600). the path comes from the command line, never from this code
export function readOrCreatePassphrase(path) {
  if (!path) throw new Error("preview: name the passphrase file (--passphrase-file or POW_PREVIEW_PASSPHRASE_FILE)");
  if (existsSync(path)) {
    const line = readFileSync(path, "utf8").split("\n").map((s) => s.trim()).find((s) => s && !s.startsWith("#"));
    if (!line) throw new Error("preview: the passphrase file holds no passphrase");
    return { passphrase: line, created: false };
  }
  const passphrase = makePassphrase();
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, `# preview passphrase for the religionmap-preview backend (${PREVIEW.name}); private, never committed\n${passphrase}\n`, { mode: 0o600 });
  chmodSync(path, 0o600);
  return { passphrase, created: true };
}

// the provider for the preview issuer, with its keys inline so the backend
// never fetches a key over the network
export function previewProvider(jwks) {
  return {
    type: "customJwt",
    issuer: PREVIEW.issuer,
    algorithm: "RS256",
    jwks: `data:text/plain;charset=utf-8;base64,${Buffer.from(JSON.stringify(jwks)).toString("base64")}`,
    applicationID: PREVIEW.audience,
  };
}

// an auth config with extra providers at the head of its one list
export function authConfigWith(committed, providers, note) {
  const anchor = "providers: [";
  if (committed.split(anchor).length !== 2) throw new Error("preview: convex/auth.config.ts no longer has one providers list");
  const text = providers.map((p) => `\n    // ${note}\n    ${JSON.stringify(p, null, 2).replace(/\n/g, "\n    ")} as const,`).join("");
  return committed.replace(anchor, `${anchor}${text}`);
}

// the route's source with its constants filled in
export function previewHttpSource() {
  return readFileSync(join(KIT_DIR, "backend", "previewHttp.ts"), "utf8")
    .replace("__PREVIEW_ISSUER__", PREVIEW.issuer)
    .replace("__PREVIEW_AUDIENCE__", PREVIEW.audience);
}

// adds the preview route and issuer to an overlay directory that already
// holds a copy of convex/. refuses when the committed backend has its own
// http router (the integrator then joins the two)
export function addPreviewToOverlay(overlay, jwks) {
  const dir = join(overlay, "convex");
  const auth = join(dir, "auth.config.ts");
  if (existsSync(join(dir, "http.ts")) && !readFileSync(join(dir, "http.ts"), "utf8").includes("preview sign-in: copied by the portal kit")) {
    throw new Error("preview: convex/http.ts exists in the backend; join its router with the preview route before deploying");
  }
  writeFileSync(join(dir, "http.ts"), previewHttpSource());
  writeFileSync(auth, authConfigWith(readFileSync(auth, "utf8"), [previewProvider(jwks)], "preview issuer: kit overlay only, never the live backend"));
}

// the overlay for the hosted preview: convex/ from the checkout, the
// preview route and issuer, the kit's seed, and no loopback issuer
// (a dry run or a test prepares it in a directory of its own)
export function preparePreviewOverlay(root, jwks, overlay = PREVIEW_OVERLAY) {
  rmSync(overlay, { recursive: true, force: true });
  mkdirSync(overlay, { recursive: true });
  cpSync(join(root, "convex"), join(overlay, "convex"), { recursive: true });
  cpSync(join(KIT_DIR, "backend", "kitSeed.ts"), join(overlay, "convex", "kitSeed.ts"));
  addPreviewToOverlay(overlay, jwks);
  for (const name of ["package.json", "convex.json", "tsconfig.json"]) cpSync(join(root, name), join(overlay, name));
  for (const name of ["node_modules", "scripts", "apps"]) symlinkSync(join(root, name), join(overlay, name));
  // the one place the target is named for `convex dev`, which takes no
  // deployment flag; every other command passes --deployment
  writeFileSync(join(overlay, ".env.preview"), `CONVEX_DEPLOYMENT=${PREVIEW.target}\n`);
  assertOverlayClean(overlay);
  return overlay;
}

// nothing in the overlay's own files names the live deployment, except the
// committed backend's own text, which is copied unchanged
export function assertOverlayClean(overlay) {
  for (const name of [".env.preview", "convex/http.ts"]) {
    const path = join(overlay, name);
    if (existsSync(path) && LIVE.test(readFileSync(path, "utf8"))) throw new Error(`preview: ${name} names the live deployment`);
  }
  if (existsSync(join(overlay, ".env.local"))) {
    const text = readFileSync(join(overlay, ".env.local"), "utf8");
    if (LIVE.test(text) || !text.includes(PREVIEW.name)) throw new Error("preview: the overlay's .env.local does not name the preview deployment");
  }
}

// the environment of every command against the preview: no inherited
// deployment variables, no anonymous mode
export function previewEnv(base = process.env) {
  const env = convexEnv(base);
  delete env.CONVEX_AGENT_MODE;
  return env;
}

// reads a command's output: any mention of the live deployment stops
// everything; a command that should name the preview and does not stops too
export function checkOutput(text, { mustName = false } = {}) {
  if (LIVE.test(text)) throw new Error("preview: a convex command named the live deployment; stopped");
  if (mustName && !text.includes(PREVIEW.name)) throw new Error(`preview: the command did not name ${PREVIEW.name}; stopped`);
  return text;
}

// one convex command against the preview, from the overlay directory.
// `input` goes to stdin (secrets never go on the command line). `spawn`
// and `env` are there for the tests, which run the guards with a stand-in
// for the cli; the environment is stripped of the deployment variables
// whatever is passed. `timeout` ends a streaming command (logs) and keeps
// what it printed; `allowTimeout` reads that end as success
export function previewCli(args, { input, mustName = false, spawn = spawnSync, env = process.env, timeout, allowTimeout = false, cwd = PREVIEW_OVERLAY } = {}) {
  if (!args.includes("--deployment") && !args.includes("--env-file")) throw new Error("preview: every command names its target");
  if (args.some((a) => LIVE.test(a))) throw new Error("preview: an argument names the live deployment");
  const at = args.indexOf("--deployment");
  if (at >= 0 && args[at + 1] !== PREVIEW.name) throw new Error(`preview: a command names a deployment other than ${PREVIEW.name}`);
  const run = spawn(join(cwd, "node_modules", ".bin", "convex"), args, { cwd, env: previewEnv(env), encoding: "utf8", input, maxBuffer: 256 * 1024 * 1024, timeout });
  const out = `${run.stdout || ""}${run.stderr || ""}`;
  checkOutput(out, { mustName });
  const timedOut = run.status === null && Boolean(timeout);
  if (run.status !== 0 && !(timedOut && allowTimeout)) throw new Error(`preview: convex ${args[0]} failed (${run.status})\n${out.slice(-2000)}`);
  return out;
}

// the sign-in settings of the preview (round 1 of the batch-review climb,
// p1): the Staging client's id and the reviewers' organisation come from the
// environment the lead supplies when deploying, never from this repository;
// workos sign-in is switched on with them. a missing or malformed value stops
// the deploy before anything is run
export const WORKOS_INPUTS = Object.freeze({ clientId: "POW_PREVIEW_WORKOS_CLIENT_ID", organisationId: "POW_PREVIEW_REVIEWERS_ORG_ID" });
export function workosSettings(env = process.env) {
  const clientId = String(env[WORKOS_INPUTS.clientId] || "").trim();
  const organisationId = String(env[WORKOS_INPUTS.organisationId] || "").trim();
  const missing = [[WORKOS_INPUTS.clientId, clientId], [WORKOS_INPUTS.organisationId, organisationId]].filter(([, v]) => !v).map(([k]) => k);
  if (missing.length) {
    throw new Error(`preview: set ${missing.join(" and ")} before deploying (the Staging WorkOS client id and the reviewers' organisation id, from the WorkOS dashboard); nothing was run`);
  }
  const shaped = (value, prefix) => new RegExp(`^${prefix}_[0-9A-Za-z]{10,40}$`).test(value) && !/placeholder|example|changeme|xxxx/i.test(value);
  if (!shaped(clientId, "client")) throw new Error(`preview: ${WORKOS_INPUTS.clientId} is not a WorkOS client id (client_ followed by its identifier); nothing was run`);
  if (!shaped(organisationId, "org")) throw new Error(`preview: ${WORKOS_INPUTS.organisationId} is not a WorkOS organisation id (org_ followed by its identifier); nothing was run`);
  return { WORKOS_CLIENT_ID: clientId, POW_AUTH_WORKOS: "1", POW_REVIEWERS_ORG_ID: organisationId };
}

// the kit's seed with the fixture's users keyed to the preview issuer, so a
// token from the preview route reaches the same synthetic accounts
export function previewSeedPayload(fixture, { tasks = true } = {}) {
  const payload = seedPayload(fixture);
  return {
    users: fixture.users.map((u, i) => ({ ...payload.users[i], auth_subject: `${PREVIEW.issuer}|${u.subject}` })),
    tasks: tasks ? payload.tasks : [],
  };
}

// the simulated preview host of the kit's own runs (requests to it are
// served from the kit's site by the browser's request routing)
export const KIT_PREVIEW_ORIGIN = "http://kit-preview.places-of-worship.pages.dev";

// the kit's loopback backend with the preview route: a throwaway passphrase
// and key, set on the loopback backend only, and the preview accounts seeded
export function enableLocalPreview(fixture, key, passphrase) {
  const cli = (args, input) => {
    assertOverlayLocal();
    const run = spawnSync(join(OVERLAY, "node_modules", ".bin", "convex"), args, { cwd: OVERLAY, env: convexEnv(), encoding: "utf8", input });
    const out = `${run.stdout || ""}${run.stderr || ""}`;
    if (LIVE.test(out) || /convex\.cloud/.test(out)) throw new Error("preview (local): the convex cli named a hosted deployment; stopped");
    if (run.status !== 0) throw new Error(`preview (local): convex ${args.join(" ").slice(0, 40)} failed\n${out.slice(-1500)}`);
    return out;
  };
  cli(["env", "set", "PREVIEW_SIGNING_KEY"], key.privateBase64);
  cli(["env", "set", "PREVIEW_KEY_ID", key.kid]);
  cli(["env", "set", "PREVIEW_PASSPHRASE"], passphrase);
  cli(["env", "set", "PREVIEW_EXTRA_ORIGINS", `${KIT_PREVIEW_ORIGIN},${KIT_PREVIEW_ORIGIN.replace(/^http:/, "https:")}`]);
  return cli(["run", "kitSeed:seed", JSON.stringify(previewSeedPayload(fixture, { tasks: false }))]).trim();
}

// ---- the batch review's queued saves (round 2 of the batch-review climb, p7) ----
// shared by timings.mjs and browser/preview-br-queued-save.node-test.mjs. the
// panel's selectors (apps/global/panel/batch-review.js)
export const SAVE_DELAY_MS = 800;
const BR_CARD = ".br-pane article.br-card";
const BR_EVIDENCE = "#br-evidence";
const SETTLE_WAIT_MS = 400;
// a yes on the card shown, with evidence typed first, once the panel's
// 300 ms settle guard has passed since the card appeared; returns its ref
async function decideYes(page) {
  const ref = await page.locator(BR_CARD).first().getAttribute("data-ref");
  await page.fill(BR_EVIDENCE, "https://example.org/kit-timing evidence line");
  await page.keyboard.press("Escape");
  // no answer is taken before the guide shows, and the guard restarts when it paints
  await page.locator(`${BR_CARD}[data-full="true"]`).first().waitFor({ timeout: 15000 });
  await page.waitForTimeout(SETTLE_WAIT_MS);
  await page.keyboard.press("y");
  await page.waitForFunction((was) => document.querySelector(".br-pane article.br-card")?.getAttribute("data-ref") !== was, ref, { polling: 16, timeout: 15000 });
  return ref;
}
// every batchReview:decide held delayMs; a yes, then a yes on the next card
// while the first is still held. brQueued: the second key to both saved, with
// no key, click or reload after it (null when they were not both saved within
// timeoutMs, or when the first was already saved at the second key).
// brQueuedRefs: the two cards decided
export async function queuedSaves(page, { delayMs = SAVE_DELAY_MS, timeoutMs = 6000 } = {}) {
  const held = [];
  const handler = async (route) => {
    const body = route.request().postData() || "";
    if (!/"batchReview:decide"/.test(body)) return route.continue();
    held.push(Date.now());
    await new Promise((r) => setTimeout(r, delayMs));
    return route.continue();
  };
  await page.route("**/api/mutation", handler);
  try {
    const savedBefore = Number(await page.locator(".br-pane").getAttribute("data-saved") || 0);
    const first = await decideYes(page);
    await page.evaluate((target) => {
      window.__q2 = {};
      const pane = document.querySelector(".br-pane");
      document.addEventListener("keydown", (e) => { if (!window.__q2.key) { window.__q2.key = e.timeStamp; window.__q2.savedAtKey = Number(pane.dataset.saved || 0); } }, { capture: true, once: true });
      new MutationObserver((_, obs) => {
        if (Number(pane.dataset.saved || 0) >= target && !window.__q2.saved) { window.__q2.saved = performance.now(); obs.disconnect(); }
      }).observe(pane, { attributes: true, attributeFilter: ["data-saved"] });
    }, savedBefore + 2);
    const second = await decideYes(page);
    let both = null;
    try {
      await page.waitForFunction((n) => Number(document.querySelector(".br-pane")?.dataset.saved || 0) >= n, savedBefore + 2, { polling: 16, timeout: timeoutMs });
      both = await page.evaluate(() => window.__q2.saved - window.__q2.key);
    } catch {}
    // the first save must still be held when the second key is pressed, or the run timed no queue
    const unsavedAtSecond = (await page.evaluate(() => window.__q2.savedAtKey)) === savedBefore;
    if (!unsavedAtSecond) both = null;
    return { brQueued: both, brQueuedRefs: [first, second], brQueuedUnsavedAtSecond: unsavedAtSecond, brQueuedHeld: held.length };
  } finally {
    await page.unroute("**/api/mutation", handler);
  }
}
