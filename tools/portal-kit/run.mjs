#!/usr/bin/env node
// the portal kit's one command.
//
//   node tools/portal-kit/run.mjs            backend, fixture, site, every check and the browser tests
//   node tools/portal-kit/run.mjs up         backend, fixture and site only; stays up until ctrl-c
//
// options (flags or environment):
//   --root DIR        POW_KIT_ROOT         the checkout to serve (default: the one holding this kit)
//   --port N          POW_KIT_PORT         the site's port (default 8000; the basemap keys work only there)
//   --cloud-port N    POW_KIT_CLOUD_PORT   the local backend (default 3260); site port is the next one
//   --engines LIST    POW_KIT_ENGINES      chromium (default), or chromium,webkit,firefox
//   --runs N          POW_KIT_RUNS         timing samples per figure (default 20)
//   --skip-existing                        skip the repository's own node checks
//   --no-backend      POW_KIT_NO_BACKEND=1 serve and test signed-out surfaces only (continuous integration)
//   POW_KIT_PORT_LOCK a directory taken with mkdir for the port while the site is up
//
// every backend command runs without CONVEX_DEPLOYMENT and CONVEX_DEPLOY_KEY
// against the loopback backend; the site is served through the local switch.
import { spawnSync } from "node:child_process";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { KEYS_PATH, KIT_DIR, REPO, prepareOverlay, readFixture, seed, startBackend } from "./lib/backend.mjs";
import { loadOrCreateKeys, mintToken } from "./lib/issuer.mjs";
import { localTargets } from "./lib/local-switch.mjs";
import { startServer } from "./lib/serve.mjs";

const argv = process.argv.slice(2);
const flag = (name) => {
  const i = argv.indexOf(name);
  return i >= 0 ? argv[i + 1] : undefined;
};
const mode = argv[0] === "up" ? "up" : "full";
const root = resolve(flag("--root") || process.env.POW_KIT_ROOT || REPO);
const port = Number(flag("--port") || process.env.POW_KIT_PORT || 8000);
const cloudPort = Number(flag("--cloud-port") || process.env.POW_KIT_CLOUD_PORT || 3260);
const engines = flag("--engines") || process.env.POW_KIT_ENGINES || "chromium";
const runs = flag("--runs") || process.env.POW_KIT_RUNS || "20";
const noBackend = argv.includes("--no-backend") || process.env.POW_KIT_NO_BACKEND === "1";
const lock = process.env.POW_KIT_PORT_LOCK;
const OUT = join(KIT_DIR, "out");

const started = Date.now();
const steps = [];
const cleanups = [];
function cleanup() {
  while (cleanups.length) {
    try { cleanups.pop()(); } catch {}
  }
}
process.on("SIGINT", () => { cleanup(); process.exit(130); });
process.on("exit", cleanup);

function step(name, cmd, args, env = {}) {
  const t0 = Date.now();
  const run = spawnSync(cmd, args, { cwd: REPO, stdio: "inherit", env: { ...process.env, ...env } });
  steps.push({ name, ok: run.status === 0, ms: Date.now() - t0 });
  return run.status === 0;
}

const targets = localTargets({ cloudPort, sitePort: cloudPort + 1 });
let backend = null;
if (!noBackend) {
  prepareOverlay();
  backend = await startBackend({ cloudPort, sitePort: cloudPort + 1 });
  cleanups.push(() => backend.stop());
  const seeded = seed(readFixture());
  console.log(`portal kit: local backend ${targets.cloud}, fixture seeded ${seeded.replace(/\s+/g, " ")}`);
}
if (lock) {
  mkdirSync(lock);
  writeFileSync(join(lock, "owner"), `portal-kit ${process.pid}\n`);
  cleanups.push(() => rmSync(lock, { recursive: true, force: true }));
}
// the test sign-in: the map's sign-in page asks the kit for a token for one
// of the fixture's synthetic accounts (or the unlinked one, which the
// backend refuses). served only by the kit, only with the local backend up
const routes = {};
if (!noBackend) {
  const fixture = readFixture();
  const subjects = new Set([...fixture.users.map((u) => u.subject), fixture.unlinked_subject]);
  routes["/__kit/token"] = (req, res, url) => {
    const subject = url.searchParams.get("subject") || "";
    if (!subjects.has(subject)) {
      res.writeHead(404, { "content-type": "text/plain" }).end("unknown test account");
      return;
    }
    const token = mintToken(loadOrCreateKeys(KEYS_PATH), subject);
    res.writeHead(200, { "content-type": "application/json", "cache-control": "no-store" }).end(JSON.stringify({ token }));
  };
}
const server = await startServer({ root, port, targets, routes });
cleanups.push(() => server.close());
const site = `http://localhost:${port}`;
console.log(`portal kit: serving ${root} at ${site}`);

if (mode === "up") {
  console.log("portal kit: up; ctrl-c stops the site and the backend");
  await new Promise(() => {});
}

const env = { POW_KIT_SITE: site, POW_KIT_CLOUD: targets.cloud, POW_KIT_SITE_PORT: String(cloudPort + 1), POW_KIT_ENGINES: engines, POW_KIT_RUNS: runs, POW_KIT_ROOT: root, POW_KIT_NO_BACKEND: noBackend ? "1" : "" };
step("kit unit tests", process.execPath, ["--test", join(KIT_DIR, "tests")]);
if (!argv.includes("--skip-existing")) {
  step("repository node tests", process.execPath, ["--test", "convex/lib/*.node-test.mjs", "convex/*.node-test.mjs", "scripts/stamp_csp.node-test.mjs"]);
  step("csp stamp check", process.execPath, ["scripts/stamp_csp.mjs", "--check"]);
}
if (!noBackend) step("sign-in against the local backend", process.execPath, ["--test", join(KIT_DIR, "integration")], env);
step("browser tests", process.execPath, ["--test", "--test-concurrency=1", join(KIT_DIR, "browser")], env);

mkdirSync(OUT, { recursive: true });
const summary = { finished_at: new Date().toISOString(), seconds: Math.round((Date.now() - started) / 1000), root, site, steps };
writeFileSync(join(OUT, "run-summary.json"), JSON.stringify(summary, null, 2));
console.log("\nportal kit summary");
for (const s of steps) console.log(`  ${s.ok ? "pass" : "FAIL"}  ${s.name}  ${(s.ms / 1000).toFixed(1)} s`);
console.log(`  total ${summary.seconds} s; timing table in ${join("tools/portal-kit/out", "timings.txt")}`);
cleanup();
process.exit(steps.every((s) => s.ok) ? 0 : 1);
