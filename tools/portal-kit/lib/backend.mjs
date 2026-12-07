// the kit's local backend: an anonymous convex backend on loopback ports,
// running an overlay copy of convex/ that adds the test issuer and the seed
// module. every convex command here runs without CONVEX_DEPLOYMENT and
// CONVEX_DEPLOY_KEY, from the overlay directory, whose .env.local the
// anonymous cli writes and this module checks names a local deployment.
import { spawn, spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { loadOrCreateKeys, overlayAuthConfig, tokenIdentifier } from "./issuer.mjs";
import { assertLocalBackend, localTargets } from "./local-switch.mjs";

export const KIT_DIR = join(dirname(fileURLToPath(import.meta.url)), "..");
export const REPO = join(KIT_DIR, "..", "..");
export const STATE = join(KIT_DIR, ".state");
export const OVERLAY = join(STATE, "backend");
export const KEYS_PATH = join(STATE, "issuer-keys.json");

// the environment every convex command runs in: no deployment variables,
// anonymous local mode
export function convexEnv(base = process.env) {
  const env = { ...base, CONVEX_AGENT_MODE: "anonymous" };
  for (const name of ["CONVEX_DEPLOYMENT", "CONVEX_DEPLOY_KEY", "CONVEX_URL", "CONVEX_SELF_HOSTED_URL", "CONVEX_SELF_HOSTED_ADMIN_KEY"]) delete env[name];
  return env;
}

// the overlay's .env.local must name an anonymous or local deployment on a
// loopback url, or nothing runs against it
export function assertOverlayLocal() {
  const path = join(OVERLAY, ".env.local");
  if (!existsSync(path)) return;
  const text = readFileSync(path, "utf8");
  const deployment = /^CONVEX_DEPLOYMENT=(.*)$/m.exec(text)?.[1]?.trim() ?? "";
  if (!/^(anonymous|local):/.test(deployment) || /convex\.(cloud|site)/.test(text)) {
    throw new Error(`portal kit: the overlay's .env.local names a non-local deployment (${deployment || "none"}); refusing`);
  }
  const url = /^CONVEX_URL=(.*)$/m.exec(text)?.[1]?.trim();
  if (url) assertLocalBackend(url);
}

export function prepareOverlay() {
  const keys = loadOrCreateKeys(KEYS_PATH);
  mkdirSync(OVERLAY, { recursive: true });
  rmSync(join(OVERLAY, "convex"), { recursive: true, force: true });
  cpSync(join(REPO, "convex"), join(OVERLAY, "convex"), { recursive: true });
  const committed = readFileSync(join(REPO, "convex", "auth.config.ts"), "utf8");
  writeFileSync(join(OVERLAY, "convex", "auth.config.ts"), overlayAuthConfig(committed, keys));
  cpSync(join(KIT_DIR, "backend", "kitSeed.ts"), join(OVERLAY, "convex", "kitSeed.ts"));
  for (const name of ["package.json", "convex.json", "tsconfig.json"]) cpSync(join(REPO, name), join(OVERLAY, name));
  // the backend imports a few files from outside convex/ by relative path
  for (const name of ["node_modules", "scripts", "apps"]) {
    if (!existsSync(join(OVERLAY, name))) symlinkSync(join(REPO, name), join(OVERLAY, name));
  }
  assertOverlayLocal();
  return keys;
}

function convexCli(args, opts = {}) {
  assertOverlayLocal();
  return spawnSync(join(OVERLAY, "node_modules", ".bin", "convex"), args, { cwd: OVERLAY, env: convexEnv(), encoding: "utf8", ...opts });
}

// starts `convex dev` against the anonymous local backend and resolves once
// functions are ready. the first push on a fresh backend fails on the unset
// WORKOS_CLIENT_ID the committed auth config reads; a placeholder is set on
// the local backend and the push repeated
// sets one variable on the local backend's environment (or removes it with
// value null); the kit's stub model is configured this way and nothing else
export function setBackendEnv(name, value) {
  const run = convexCli(value === null ? ["env", "remove", name] : ["env", "set", name, value]);
  if (run.status !== 0) throw new Error(`portal kit: could not set ${name} on the local backend\n${run.stdout}${run.stderr}`);
}

export async function startBackend({ cloudPort = 3260, sitePort = 3261, log = () => {}, timeoutMs = 240000 } = {}) {
  const targets = localTargets({ cloudPort, sitePort });
  const args = ["dev", "--local-cloud-port", String(cloudPort), "--local-site-port", String(sitePort), "--typecheck", "disable", "--tail-logs", "disable"];
  if (process.env.POW_KIT_BACKEND_VERSION) args.push("--local-backend-version", process.env.POW_KIT_BACKEND_VERSION);
  assertOverlayLocal();
  const child = spawn(join(OVERLAY, "node_modules", ".bin", "convex"), args, { cwd: OVERLAY, env: convexEnv(), stdio: ["ignore", "pipe", "pipe"] });
  let output = "";
  let placeholderSet = false;
  const ready = new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`portal kit: local backend not ready after ${timeoutMs} ms\n${output.slice(-2000)}`)), timeoutMs);
    const onData = (chunk) => {
      const text = chunk.toString();
      output += text;
      log(text);
      // the cli's own line naming its target must name a local deployment
      const target = /(?:Developing against|deployment)\s+(?:deployment\s+)?([a-z0-9:-]+)/i.exec(text);
      if (/pastel-goshawk|convex\.cloud/.test(text)) {
        clearTimeout(timer);
        child.kill("SIGINT");
        reject(new Error("portal kit: the convex cli named a hosted deployment; stopped"));
        return;
      }
      if (!placeholderSet && /WORKOS_CLIENT_ID/.test(text)) {
        placeholderSet = true;
        const set = convexCli(["env", "set", "WORKOS_CLIENT_ID", "client_local_placeholder"]);
        log(set.stdout + set.stderr);
        // touching a module makes the watcher push again. the file is
        // replaced whole by a rename, never truncated and rewritten, so a
        // push can never read it empty (on a fresh runner one did, and the
        // seed function was missing from the pushed functions)
        const touched = join(OVERLAY, "convex", "kitSeed.ts");
        const temp = join(OVERLAY, ".kitSeed.ts.tmp");
        writeFileSync(temp, readFileSync(touched, "utf8"));
        renameSync(temp, touched);
      }
      if (/✘ \[ERROR\]|error: /i.test(text) && placeholderSet === false && !/WORKOS_CLIENT_ID/.test(text)) {
        clearTimeout(timer);
        child.kill("SIGINT");
        reject(new Error(`portal kit: the local push failed\n${output.slice(-3000)}`));
        return;
      }
      if (/Convex functions ready/i.test(text)) {
        clearTimeout(timer);
        try {
          assertOverlayLocal();
          resolve();
        } catch (error) {
          child.kill("SIGINT");
          reject(error);
        }
      }
      void target;
    };
    child.stdout.on("data", onData);
    child.stderr.on("data", onData);
    child.on("exit", (code) => {
      clearTimeout(timer);
      reject(new Error(`portal kit: convex dev exited (${code})\n${output.slice(-2000)}`));
    });
  });
  await ready;
  return { child, targets, stop: () => child.kill("SIGINT") };
}

// the seed payload: the fixture's users with the issuer's token identifiers,
// and one task for each place
export function seedPayload(fixture) {
  return {
    users: fixture.users.map((u) => ({ auth_subject: tokenIdentifier(u.subject), initials: u.initials, display_name: u.display_name, roles: u.roles })),
    tasks: fixture.places.map((p) => ({
      task_id: `kit-${p.fixture_id}`,
      country_code: p.country_code,
      task_type: p.location === null ? "missing_from_project_map" : p.duplicate_of ? "possible_duplicate" : "verify_existing_site",
      name: p.name || "Unnamed place",
      geometry: p.location === null ? null : { type: "Point", coordinates: [p.location.lon, p.location.lat] },
      task_brief: "Synthetic fixture place for local tests.",
      source_record_id: p.fixture_id,
      source_context: { fixture: fixture.fixture, cases: p.cases, worship_use: p.worship_use, tradition: p.tradition, denomination: p.denomination, flags: p.flags },
      portal_work: p.cases.includes("portal_work_present") || p.cases.includes("portal_work_accepted"),
      // portal work a reviewer accepted, on a place the tiles carry
      ...(p.cases.includes("portal_work_accepted") ? { reviewed: true } : {}),
      ...(p.osm ? { matched_osm_id: String(p.osm.id), osm_object_type: p.osm.type } : {}),
    })),
  };
}

// waits until the pushed functions include the seed: "functions ready" can
// name a push that the watcher's next push (after the placeholder is set)
// replaces, so the seed is run only once the backend reports it
export function waitForSeedFunction({ timeoutMs = 120000 } = {}) {
  const until = Date.now() + timeoutMs;
  let last = "";
  for (;;) {
    const spec = convexCli(["function-spec"], { maxBuffer: 64 * 1024 * 1024 });
    last = `${spec.stdout || ""}${spec.stderr || ""}`;
    if (spec.status === 0 && /"identifier":\s*"kitSeed\.(js|ts):seed"|kitSeed[.:][^"]*seed/.test(last)) return;
    if (Date.now() > until) throw new Error(`portal kit: the seed function was not pushed within ${timeoutMs} ms\n${last.slice(-1500)}`);
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 1000);
  }
}

export function seed(fixture) {
  waitForSeedFunction();
  const run = convexCli(["run", "kitSeed:seed", JSON.stringify(seedPayload(fixture))]);
  if (run.status !== 0) throw new Error(`portal kit: seed failed\n${run.stdout}${run.stderr}`);
  return run.stdout.trim();
}

// runs one of the kit seed module's internal functions on the local backend
export function runKitFunction(name, args) {
  const run = convexCli(["run", `kitSeed:${name}`, JSON.stringify(args)]);
  if (run.status !== 0) throw new Error(`portal kit: kitSeed:${name} failed\n${run.stdout}${run.stderr}`);
  return run.stdout.trim();
}

export function readFixture() {
  return JSON.parse(readFileSync(join(KIT_DIR, "fixture", "places.json"), "utf8"));
}
