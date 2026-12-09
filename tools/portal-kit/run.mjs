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
//   --no-timings                           skip the timing table (always skipped when CI is set)
//   --no-backend      POW_KIT_NO_BACKEND=1 serve and test signed-out surfaces only (continuous integration)
//   --fresh           POW_KIT_FRESH=1      delete the kit's backend state (.state/backend) first, so no
//                                          earlier run's changes, batches or sign-offs remain
//   --preview         POW_KIT_PREVIEW=1    add the preview sign-in route to the loopback backend, with a
//                                          throwaway passphrase and key, for the preview's browser tests
//                                          (the hosted preview is deployed by preview/deploy.mjs)
//   each engine in --engines runs every browser test file; an engine other than
//   chromium runs them through lib/engine.mjs, and the summary names each
//   failing test by engine (out/browser-<engine>.tap)
//   --shard K/N       POW_KIT_SHARD        one of N parallel jobs of the full run (continuous
//                                          integration): shard 1 takes every step that is not a
//                                          browser pass (the kit's unit tests, the repository's
//                                          checks, the integration files and the scale step), and
//                                          the browser files are dealt in turn over shards 2 to N,
//                                          so each runs in exactly one shard; N = 1 runs everything
//   POW_KIT_PORT_LOCK a directory taken with mkdir for the port while the site is up;
//                     the kit waits for it (POW_KIT_LOCK_WAIT_S, default 900)
//
// every backend command runs without CONVEX_DEPLOYMENT and CONVEX_DEPLOY_KEY
// against the loopback backend; the site is served through the local switch.
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { KEYS_PATH, KIT_DIR, OVERLAY as OVERLAY_DIR, REPO, prepareOverlay, readFixture, seed, setBackendEnv, startBackend } from "./lib/backend.mjs";
import { STUB_MODEL, startModelStub } from "./lib/model-stub.mjs";
import { loadOrCreateKeys, mintToken } from "./lib/issuer.mjs";
import { localTargets } from "./lib/local-switch.mjs";
import { KIT_PREVIEW_ORIGIN, addPreviewToOverlay, enableLocalPreview, makePassphrase, makeSigningKey } from "./lib/preview.mjs";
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
const preview = !noBackend && (argv.includes("--preview") || process.env.POW_KIT_PREVIEW === "1");
const fresh = argv.includes("--fresh") || process.env.POW_KIT_FRESH === "1";
const shardSpec = String(flag("--shard") || process.env.POW_KIT_SHARD || "").trim();
const shardMatch = /^(\d+)\/(\d+)$/.exec(shardSpec);
if (shardSpec && (!shardMatch || Number(shardMatch[1]) < 1 || Number(shardMatch[1]) > Number(shardMatch[2]))) {
  console.error(`portal kit: --shard wants K/N with 1 <= K <= N, not "${shardSpec}"`);
  process.exit(2);
}
const shard = shardMatch ? { k: Number(shardMatch[1]), n: Number(shardMatch[2]) } : { k: 1, n: 1 };
// shard 1 of several takes the steps that are not browser passes; with one
// shard, the one job takes them all
const runsOthers = shard.k === 1;
const previewEnv = {};
const modelEnv = {};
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

// steps run asynchronously: the site is served from this process, so a
// blocking child would leave its requests unanswered
function step(name, cmd, args, env = {}) {
  const t0 = Date.now();
  return new Promise((resolve) => {
    const child = spawn(cmd, args, { cwd: REPO, stdio: "inherit", env: { ...process.env, ...env } });
    child.on("exit", (code) => {
      steps.push({ name, ok: code === 0, ms: Date.now() - t0 });
      resolve(code === 0);
    });
  });
}

const targets = localTargets({ cloudPort, sitePort: cloudPort + 1 });
let backend = null;
if (!noBackend) {
  // a fresh run starts from an empty local backend: the overlay holds the
  // anonymous deployment's name and state; the issuer's keys stay
  if (fresh) {
    rmSync(OVERLAY_DIR, { recursive: true, force: true });
    console.log(`portal kit: --fresh, removed ${OVERLAY_DIR}`);
  }
  prepareOverlay();
  const previewKey = preview ? makeSigningKey() : null;
  if (previewKey) addPreviewToOverlay(OVERLAY_DIR, previewKey.jwks);
  backend = await startBackend({ cloudPort, sitePort: cloudPort + 1 });
  cleanups.push(() => backend.stop());
  const seeded = seed(readFixture());
  console.log(`portal kit: local backend ${targets.cloud}, fixture seeded ${seeded.replace(/\s+/g, " ")}`);
  // the model toggle reads through a stub on loopback: no outside call
  const stub = await startModelStub();
  cleanups.push(() => stub.close());
  setBackendEnv("POW_MODEL_ENDPOINT", `${stub.url}/judge`);
  setBackendEnv("POW_MODEL_NAME", STUB_MODEL);
  // the batch review's allow-list on the loopback backend: the synthetic
  // prefixes only (a trailing star is honoured on loopback alone)
  setBackendEnv("POW_BATCH_REVIEW_ALLOW", "syn-*,kit-*,fx-*");
  modelEnv.POW_KIT_MODEL_STUB = stub.url;
  console.log(`portal kit: stub model ${STUB_MODEL} at ${stub.url}`);
  if (previewKey) {
    // a throwaway passphrase for the loopback backend only; the hosted
    // preview's passphrase never passes through the kit's runs
    const passphrase = makePassphrase();
    const accounts = enableLocalPreview(readFixture(), previewKey, passphrase);
    Object.assign(previewEnv, { POW_KIT_PREVIEW_PASSPHRASE: passphrase, POW_KIT_PREVIEW_ORIGIN: KIT_PREVIEW_ORIGIN });
    console.log(`portal kit: preview route on the local backend, accounts seeded ${accounts.replace(/\s+/g, " ")}`);
  }
}
if (lock) {
  // wait for the port's lock: another run holds it only while it runs
  const waitUntil = Date.now() + Number(process.env.POW_KIT_LOCK_WAIT_S || 900) * 1000;
  for (;;) {
    try {
      mkdirSync(lock);
      break;
    } catch (error) {
      if (error.code !== "EEXIST" || Date.now() > waitUntil) throw error;
      await new Promise((r) => setTimeout(r, 2000));
    }
  }
  writeFileSync(join(lock, "owner"), `${process.env.POW_KIT_LOCK_OWNER || "portal-kit"} ${process.pid}\n`);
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

// the test files of one kit directory, named one by one: node 22 reads a
// directory given to --test as a module path, not as a folder of tests
const testFiles = (dir) => readdirSync(join(KIT_DIR, dir)).filter((f) => f.endsWith(".node-test.mjs")).sort().map((f) => join(KIT_DIR, dir, f));

// POW_KIT_ONLY=<words>: browser test files whose names hold one of the words,
// and nothing else (a lane's quick run; the full run takes every step)
const only = (process.env.POW_KIT_ONLY || "").split(",").map((s) => s.trim()).filter(Boolean);
// matched on the file's own name, so a checkout whose path holds a word does not take every file
// a shard of several (k > 1) takes the browser files whose place in the sorted
// list falls to it; shard 1 of several takes none
const inShard = (_, i) => shard.n === 1 || (shard.k > 1 && i % (shard.n - 1) === shard.k - 2);
const browserFiles = () => testFiles("browser").filter((f) => !only.length || only.some((w) => basename(f).includes(w))).filter(inShard);
if (shard.n > 1) console.log(`portal kit: shard ${shard.k} of ${shard.n}: ${runsOthers ? "the unit, integration and scale steps" : `browser files ${browserFiles().map((f) => basename(f)).join(", ")}`}`);
const env = { POW_KIT_SITE: site, POW_KIT_CLOUD: targets.cloud, POW_KIT_SITE_PORT: String(cloudPort + 1), POW_KIT_ENGINES: engines, POW_KIT_RUNS: runs, POW_KIT_ROOT: root, POW_KIT_NO_BACKEND: noBackend ? "1" : "", POW_KIT_PORT: String(port), ...previewEnv, ...modelEnv };
if (!only.length && runsOthers) await step("kit unit tests", process.execPath, ["--test", ...testFiles("tests")]);
if (!only.length && runsOthers && !argv.includes("--skip-existing")) {
  await step("repository node tests", process.execPath, ["--test", "convex/lib/*.node-test.mjs", "convex/*.node-test.mjs", "scripts/stamp_csp.node-test.mjs"]);
  await step("csp stamp check", process.execPath, ["scripts/stamp_csp.mjs", "--check"]);
}
// one file at a time: the files share one backend, and a batch release in one would take another's changes
if (!noBackend && !only.length && runsOthers) await step("sign-in against the local backend", process.execPath, ["--test", "--test-concurrency=1", ...testFiles("integration")], env);
// a lane's quick run takes the integration files and the tool tests named by
// its words too (POW_KIT_ONLY=batch-review: the batch review's api tests, in
// each engine named, and tools/batch-review's own tests)
if (!noBackend && only.length && runsOthers) {
  const named = testFiles("integration").filter((f) => only.some((w) => basename(f).includes(w)));
  if (named.length) await step("integration tests named by POW_KIT_ONLY", process.execPath, ["--test", "--test-concurrency=1", ...named], env);
  const toolDirs = only.map((w) => join(REPO, "tools", w)).filter((d) => existsSync(d));
  const toolTests = toolDirs.flatMap((d) => readdirSync(d).filter((f) => f.endsWith(".node-test.mjs")).sort().map((f) => join(d, f)));
  if (toolTests.length) await step("tool tests named by POW_KIT_ONLY", process.execPath, ["--test", ...toolTests], env);
}
// every browser test file in each engine; the tap file of each pass names
// the failures, and a pass in which the guard recorded a live attempt fails
const failures = {};
mkdirSync(OUT, { recursive: true });
// a shard dealt no browser file runs no pass: node --test with no file named
// would take every test file under the working directory
for (const engine of browserFiles().length || shard.n === 1 ? engines.split(",").map((s) => s.trim()).filter(Boolean) : []) {
  const tap = join(OUT, `browser-${engine}.tap`);
  const liveLog = join(OUT, `live-attempts-${engine}.txt`);
  rmSync(liveLog, { force: true });
  // the basemap stand-in in every pass, ahead of the engine switch: no
  // browser the tests start reaches maptiler
  const preload = ["--import", join(KIT_DIR, "lib", "maptiler-stub.mjs"), ...(engine === "chromium" ? [] : ["--import", join(KIT_DIR, "lib", "engine.mjs")])];
  const reporters = ["--test-reporter=spec", "--test-reporter-destination=stdout", "--test-reporter=tap", `--test-reporter-destination=${tap}`];
  const label = engine === "chromium" ? "browser tests" : `browser tests (${engine})`;
  await step(label, process.execPath, [...preload, "--test", "--test-concurrency=1", ...reporters, ...browserFiles()], { ...env, POW_KIT_ENGINES: engine, POW_KIT_BROWSER: engine, POW_KIT_LIVE_LOG: liveLog });
  failures[engine] = existsSync(tap) ? readFileSync(tap, "utf8").split("\n").filter((l) => /^\s*not ok \d+ - /.test(l)).map((l) => l.replace(/^\s*not ok \d+ - /, "").replace(/\s+#.*$/, "")) : [];
  const live = existsSync(liveLog) ? readFileSync(liveLog, "utf8").trim() : "";
  if (live) {
    steps.push({ name: `${label}: attempts on a hosted backend were recorded and blocked`, ok: false, ms: 0 });
    failures[engine].push(`hosted backend attempts: ${live.split("\n").length}`);
  }
}
// timings are taken locally only, before the scale step (round 5 repair):
// the scale step leaves thousands of released places and open changes, which
// the table must not meet;: shared runners are too uneven to time on
if (!only.length && runsOthers && !argv.includes("--no-timings") && !process.env.CI) await step("timing table", process.execPath, [join(KIT_DIR, "timings.mjs")], env);
// release in pages at scale (b2): a lane-1 batch of 502 and of 5,000, after
// the browser tests so the places it releases meet no other test
if (!noBackend && !only.length && runsOthers) await step("release in pages at scale", process.execPath, ["--test", "--test-concurrency=1", ...testFiles("scale")], env);

mkdirSync(OUT, { recursive: true });
const summary = { finished_at: new Date().toISOString(), seconds: Math.round((Date.now() - started) / 1000), root, site, steps, browser_failures: failures };
writeFileSync(join(OUT, "run-summary.json"), JSON.stringify(summary, null, 2));
console.log("\nportal kit summary");
for (const s of steps) console.log(`  ${s.ok ? "pass" : "FAIL"}  ${s.name}  ${(s.ms / 1000).toFixed(1)} s`);
for (const [engine, names] of Object.entries(failures)) for (const name of names) console.log(`  failed in ${engine}: ${name}`);
console.log(`  total ${summary.seconds} s; timing table in ${join("tools/portal-kit/out", "timings.txt")}`);
cleanup();
process.exit(steps.every((s) => s.ok) ? 0 : 1);
