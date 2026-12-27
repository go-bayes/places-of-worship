// the preview's deploy path (round 3, p1 and p2) without a network: every
// command names the preview and nothing else, the live deployment stops it,
// the overlay adds the preview route and issuer and nothing names the live
// deployment, and the passphrase file is made private and read back
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { PREVIEW, WORKOS_INPUTS, addPreviewToOverlay, checkOutput, makePassphrase, makeSigningKey, previewCli, previewEnv, previewHttpSource, readOrCreatePassphrase, workosSettings } from "../lib/preview.mjs";
import { describeCommand, runDeploy } from "../preview/deploy.mjs";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const repo = new URL("../../../", import.meta.url);

test("p1: a command without a named target, or naming the live deployment, is refused before it runs", () => {
  assert.throws(() => previewCli(["env", "set", "X", "y"]), /names its target/);
  assert.throws(() => previewCli(["env", "set", "X", "y", "--deployment", "pastel-goshawk-398"]), /live deployment/);
  assert.throws(() => previewCli(["dev", "--once", "--env-file", "pastel-goshawk-398.env"]), /live deployment/);
});

test("p1: an output naming the live deployment stops the run; a push must name the preview", () => {
  assert.throws(() => checkOutput("Developing against dev deployment pastel-goshawk-398"), /live deployment/);
  assert.throws(() => checkOutput("Convex functions ready", { mustName: true }), /did not name bold-fly-61/);
  assert.equal(checkOutput("✔ Deployed to bold-fly-61", { mustName: true }), "✔ Deployed to bold-fly-61");
});

test("p1: the commands' environment carries no inherited deployment variables", () => {
  const env = previewEnv({ PATH: "/bin", CONVEX_DEPLOYMENT: "dev:pastel-goshawk-398", CONVEX_DEPLOY_KEY: "k", CONVEX_URL: "u", CONVEX_AGENT_MODE: "anonymous" });
  for (const name of ["CONVEX_DEPLOYMENT", "CONVEX_DEPLOY_KEY", "CONVEX_URL", "CONVEX_AGENT_MODE"]) assert.equal(env[name], undefined, name);
  assert.equal(env.PATH, "/bin");
});

test("p2: the overlay gains the preview route and issuer; a committed router of its own is not overwritten", () => {
  const dir = mkdtempSync(join(tmpdir(), "preview-overlay-"));
  mkdirSync(join(dir, "convex"));
  writeFileSync(join(dir, "convex", "auth.config.ts"), readFileSync(new URL("convex/auth.config.ts", repo), "utf8"));
  const key = makeSigningKey();
  addPreviewToOverlay(dir, key.jwks);
  const auth = readFileSync(join(dir, "convex", "auth.config.ts"), "utf8");
  assert.ok(auth.includes(PREVIEW.issuer));
  assert.ok(auth.includes("https://accounts.google.com"), "the committed providers stay");
  assert.doesNotMatch(auth, /privateBase64|BEGIN PRIVATE/);
  assert.ok(!auth.includes(key.privateBase64.slice(0, 40)), "the private key never enters the overlay");
  const http = readFileSync(join(dir, "convex", "http.ts"), "utf8");
  assert.ok(http.includes(`const ISSUER = "${PREVIEW.issuer}";`));
  assert.doesNotMatch(http, /pastel-goshawk|__PREVIEW_/);
  const other = mkdtempSync(join(tmpdir(), "preview-overlay-"));
  mkdirSync(join(other, "convex"));
  writeFileSync(join(other, "convex", "auth.config.ts"), auth);
  writeFileSync(join(other, "convex", "http.ts"), "export default {};\n");
  assert.throws(() => addPreviewToOverlay(other, key.jwks), /join its router/);
});

test("p2: the route's source holds no secret and accepts three synthetic accounts only", () => {
  const source = previewHttpSource();
  assert.match(source, /new Set\(\["kit-ra", "kit-reviewer", "kit-lead"\]\)/);
  assert.match(source, /process\.env\.PREVIEW_PASSPHRASE/);
  assert.match(source, /LIFETIME_SECONDS = 2 \* 3600/);
});

test("p2: the passphrase file is made with mode 600, read back, and never kept in the repository", () => {
  const dir = mkdtempSync(join(tmpdir(), "preview-pass-"));
  const path = join(dir, "pass.txt");
  const made = readOrCreatePassphrase(path);
  assert.equal(made.created, true);
  assert.match(made.passphrase, /^[a-z2-9]{4}(-[a-z2-9]{4}){3}$/);
  assert.equal(statSync(path).mode & 0o777, 0o600);
  assert.deepEqual(readOrCreatePassphrase(path), { passphrase: made.passphrase, created: false });
  assert.notEqual(makePassphrase(), makePassphrase());
  assert.throws(() => readOrCreatePassphrase(undefined), /name the passphrase file/);
  const kit = new URL("tools/portal-kit/", repo);
  for (const sub of ["", "preview/", "lib/", "tests/", "browser/", "backend/"]) {
    for (const name of readdirSync(new URL(sub, kit))) {
      assert.doesNotMatch(name, /passphrase/i, `${sub}${name}`);
      if (!/\.(mjs|ts|json)$/.test(name)) continue;
      const text = readFileSync(new URL(`${sub}${name}`, kit), "utf8");
      assert.doesNotMatch(text, /\/Users\/|handover\//, `${sub}${name} names a private path`);
    }
  }
  assert.equal(existsSync(new URL("tools/portal-kit/.state/preview/.env.local", repo)) && /pastel/.test(readFileSync(new URL("tools/portal-kit/.state/preview/.env.local", repo), "utf8")), false);
});

// the sign-in settings (round 1 of the batch-review climb, p1). the values
// are synthetic: shaped like the dashboard's, made up for the tests
const CLIENT = "client_01KITSYNTHETICVALUE00000AB";
const ORG = "org_01KITSYNTHETICVALUE0000000CD";
// keep the test's disposable scratch directory when spawning the dry run.
const inherited = { PATH: process.env.PATH, HOME: process.env.HOME, TMPDIR: process.env.TMPDIR, CONVEX_DEPLOYMENT: "dev:pastel-goshawk-398", CONVEX_DEPLOY_KEY: "dev:pastel-goshawk-398|synthetic", CONVEX_URL: "https://pastel-goshawk-398.convex.cloud" };
const withWorkos = { ...inherited, [WORKOS_INPUTS.clientId]: CLIENT, [WORKOS_INPUTS.organisationId]: ORG };
const never = () => { throw new Error("a command ran"); };
const noFetch = () => { throw new Error("a request was made"); };
const quiet = () => {};

test("p1: a missing Staging client or organisation stops the deploy with a clear message before anything runs", async () => {
  for (const env of [inherited, { ...inherited, [WORKOS_INPUTS.clientId]: CLIENT }, { ...inherited, [WORKOS_INPUTS.organisationId]: ORG }]) {
    await assert.rejects(runDeploy({ argv: ["--passphrase-file", "/nonexistent/pass"], env, spawn: never, fetchImpl: noFetch, log: quiet }), (e) => {
      assert.match(e.message, /set POW_PREVIEW_(WORKOS_CLIENT_ID|REVIEWERS_ORG_ID)/);
      assert.match(e.message, /nothing was run/);
      return true;
    });
  }
  assert.throws(() => workosSettings(inherited), /POW_PREVIEW_WORKOS_CLIENT_ID and POW_PREVIEW_REVIEWERS_ORG_ID/);
  // a placeholder or a malformed value is refused too
  for (const bad of ["client_preview_placeholder", "client_local_placeholder", "not-a-client", "client_"]) {
    assert.throws(() => workosSettings({ [WORKOS_INPUTS.clientId]: bad, [WORKOS_INPUTS.organisationId]: ORG }), /not a WorkOS client id/, bad);
  }
  assert.throws(() => workosSettings({ [WORKOS_INPUTS.clientId]: CLIENT, [WORKOS_INPUTS.organisationId]: "org_example0000000000" }), /not a WorkOS organisation id/);
  assert.deepEqual(workosSettings(withWorkos), { WORKOS_CLIENT_ID: CLIENT, POW_AUTH_WORKOS: "1", POW_REVIEWERS_ORG_ID: ORG });
});

test("p1: the dry run plans the sign-in settings on the preview alone, values on stdin, with no deployment variable inherited", async () => {
  const lines = [];
  const got = await runDeploy({ argv: ["--dry-run", "--no-seed"], env: withWorkos, spawn: never, fetchImpl: noFetch, log: (s) => lines.push(s) });
  assert.equal(got.mode, "dry-run");
  const sets = got.commands.filter((c) => c.args[0] === "env");
  assert.deepEqual(sets.map((c) => c.args[2]), ["WORKOS_CLIENT_ID", "POW_AUTH_WORKOS", "POW_REVIEWERS_ORG_ID", "PREVIEW_KEY_ID", "PREVIEW_SIGNING_KEY", "PREVIEW_PASSPHRASE"]);
  assert.deepEqual(sets.slice(0, 3).map((c) => c.input), [CLIENT, "1", ORG]);
  for (const c of got.commands) {
    for (const name of ["CONVEX_DEPLOYMENT", "CONVEX_DEPLOY_KEY", "CONVEX_URL"]) assert.equal(c.env[name], undefined, `${name} reached convex ${c.args[0]}`);
    const at = c.args.indexOf("--deployment");
    if (at >= 0) assert.equal(c.args[at + 1], PREVIEW.name);
    else assert.deepEqual(c.args.slice(-2), ["--env-file", ".env.preview"]);
    assert.ok(!c.args.some((a) => a.includes(CLIENT) || a.includes(ORG) || /placeholder|pastel-goshawk/.test(a)), `no value on the command line: convex ${c.args.join(" ")}`);
    assert.doesNotMatch(describeCommand(c), new RegExp(`${CLIENT}|${ORG}`));
  }
  assert.equal(got.commands.at(-1).args[0], "dev", "functions are pushed after the environment");
  const out = lines.join("\n");
  assert.match(out, /none was run, no request was made/);
  assert.ok(!out.includes(CLIENT) && !out.includes(ORG), "the settings' values are never printed");
});

test("p1: a deploy stops at the first answer naming the live deployment, and at a push that does not name the preview", async () => {
  const dir = mkdtempSync(join(tmpdir(), "preview-pass-"));
  const passFile = join(dir, "pass.txt");
  const calls = [];
  const live = (cmd, args, opts) => {
    calls.push({ args, env: opts.env });
    return { status: 0, stdout: "Developing against dev deployment pastel-goshawk-398\n", stderr: "" };
  };
  const overlay = join(dir, "overlay");
  await assert.rejects(runDeploy({ argv: ["--passphrase-file", passFile], env: withWorkos, spawn: live, fetchImpl: noFetch, log: quiet, overlay }), /named the live deployment/);
  assert.equal(calls.length, 1, "nothing ran after the live name was read");
  assert.equal(calls[0].env.CONVEX_DEPLOYMENT, undefined);
  const silent = [];
  const unnamed = (cmd, args) => {
    silent.push(args[0]);
    return { status: 0, stdout: args[0] === "dev" ? "Convex functions ready\n" : "", stderr: "" };
  };
  await assert.rejects(runDeploy({ argv: ["--passphrase-file", passFile], env: withWorkos, spawn: unnamed, fetchImpl: noFetch, log: quiet, overlay }), /did not name bold-fly-61/);
  assert.equal(silent.at(-1), "dev", "no seed after a push that did not name the preview");
  assert.ok(!silent.includes("run"));
});

test("p1: deploy.mjs --dry-run as a command: refused without the settings, and run with them, naming no value", () => {
  const deploy = fileURLToPath(new URL("../preview/deploy.mjs", import.meta.url));
  const root = fileURLToPath(repo);
  const refused = spawnSync(process.execPath, [deploy, "--dry-run", "--root", root], { env: inherited, encoding: "utf8" });
  assert.equal(refused.status, 1);
  assert.match(refused.stderr, /set POW_PREVIEW_WORKOS_CLIENT_ID and POW_PREVIEW_REVIEWERS_ORG_ID before deploying/);
  const ran = spawnSync(process.execPath, [deploy, "--dry-run", "--no-seed", "--root", root], { env: withWorkos, encoding: "utf8" });
  assert.equal(ran.status, 0, ran.stderr);
  assert.match(ran.stdout, /dry run: convex env set WORKOS_CLIENT_ID --deployment bold-fly-61 \(value on stdin, withheld\)/);
  assert.match(ran.stdout, /dry run: convex env set POW_AUTH_WORKOS --deployment bold-fly-61/);
  assert.match(ran.stdout, /dry run: convex env set POW_REVIEWERS_ORG_ID --deployment bold-fly-61/);
  assert.ok(!ran.stdout.includes(CLIENT) && !ran.stdout.includes(ORG));
  assert.doesNotMatch(ran.stdout + ran.stderr, /pastel-goshawk/);
});

test("p1: no placeholder client id is left in the deploy path", () => {
  for (const f of ["../preview/deploy.mjs", "../lib/preview.mjs"]) {
    const text = readFileSync(new URL(f, import.meta.url), "utf8");
    assert.doesNotMatch(text, /client_preview_placeholder|"client_[a-z_]*placeholder"/, f);
  }
});

test("p1: the batch review's allow-list is set from the lead's environment on stdin, exact ids only; left alone when not given", async () => {
  const allow = "syn-allow-a batch-01, syn-allow-b batch-02";
  const got = await runDeploy({ argv: ["--dry-run", "--no-seed"], env: { ...withWorkos, POW_BATCH_REVIEW_ALLOW: allow }, spawn: never, fetchImpl: noFetch, log: quiet });
  const set = got.commands.find((c) => c.args[0] === "env" && c.args[2] === "POW_BATCH_REVIEW_ALLOW");
  assert.ok(set, "the allow-list is set");
  assert.equal(set.input, "syn-allow-a batch-01,syn-allow-b batch-02");
  assert.ok(!set.args.some((a) => a.includes("syn-allow")), "the list is on stdin, not the command line");
  assert.deepEqual(set.args.slice(-2), ["--deployment", PREVIEW.name]);
  const plain = await runDeploy({ argv: ["--dry-run", "--no-seed"], env: withWorkos, spawn: never, fetchImpl: noFetch, log: quiet });
  assert.ok(!plain.commands.some((c) => c.args[2] === "POW_BATCH_REVIEW_ALLOW"), "not given: left as it is");
  await assert.rejects(runDeploy({ argv: ["--dry-run", "--no-seed"], env: { ...withWorkos, POW_BATCH_REVIEW_ALLOW: "syn-*" }, spawn: never, fetchImpl: noFetch, log: quiet }), /exact batch ids only/);
});

test("p1: a command naming another deployment by flag is refused before it runs", () => {
  assert.throws(() => previewCli(["env", "list", "--deployment", "some-other-123"], { spawn: never }), /other than bold-fly-61/);
});

test("p1: the passphrase switch is set only when named, and the read-back expects 403 when it is off", async () => {
  const plain = await runDeploy({ argv: ["--dry-run", "--no-seed"], env: withWorkos, spawn: never, fetchImpl: noFetch, log: quiet });
  assert.ok(!plain.commands.some((c) => c.args[2] === "PREVIEW_PASSPHRASE_OFF"), "left as it is when not named");
  const off = await runDeploy({ argv: ["--dry-run", "--no-seed", "--passphrase-off"], env: withWorkos, spawn: never, fetchImpl: noFetch, log: quiet });
  assert.deepEqual(off.commands.filter((c) => c.args[2] === "PREVIEW_PASSPHRASE_OFF").map((c) => [c.input, c.args.at(-1)]), [["1", "bold-fly-61"]]);
  const on = await runDeploy({ argv: ["--dry-run", "--no-seed", "--passphrase-on"], env: withWorkos, spawn: never, fetchImpl: noFetch, log: quiet });
  assert.deepEqual(on.commands.filter((c) => c.args[2] === "PREVIEW_PASSPHRASE_OFF").map((c) => c.input), ["0"]);
  await assert.rejects(runDeploy({ argv: ["--dry-run", "--passphrase-on", "--passphrase-off"], env: withWorkos, spawn: never, fetchImpl: noFetch, log: quiet }), /name one of/);
  // a deploy against a stand-in cli and a stand-in preview that reports the switch off
  const dir = mkdtempSync(join(tmpdir(), "preview-off-"));
  const ok = (cmd, args) => ({ status: 0, stdout: args[0] === "dev" ? "Developing against dev deployment bold-fly-61\n" : "", stderr: "" });
  const seen = [];
  const preview = (offState, tokenStatus) => async (url, init) => {
    seen.push(`${init.method} ${new URL(url).pathname}`);
    assert.ok(url.startsWith("https://bold-fly-61.convex.site/"), "only the preview is asked");
    if (url.endsWith("/preview/config")) return new Response(JSON.stringify({ workos_client_id: CLIENT, passphrase: !offState }), { status: 200 });
    return new Response(JSON.stringify({ error: "off" }), { status: tokenStatus });
  };
  const got = await runDeploy({ argv: ["--passphrase-file", join(dir, "pass.txt"), "--no-seed", "--passphrase-off"], env: withWorkos, spawn: ok, fetchImpl: preview(true, 403), log: quiet, overlay: join(dir, "overlay") });
  assert.equal(got.passphrase, "off");
  assert.deepEqual(seen, ["GET /preview/config", "POST /preview/token"]);
  await assert.rejects(runDeploy({ argv: ["--passphrase-file", join(dir, "pass.txt"), "--no-seed"], env: withWorkos, spawn: ok, fetchImpl: preview(true, 200), log: quiet, overlay: join(dir, "overlay") }), /not 403/);
  const wrongClient = async (url) => new Response(JSON.stringify({ workos_client_id: null, passphrase: true }), { status: 200 });
  await assert.rejects(runDeploy({ argv: ["--passphrase-file", join(dir, "pass.txt"), "--no-seed"], env: withWorkos, spawn: ok, fetchImpl: wrongClient, log: quiet, overlay: join(dir, "overlay") }), /does not report workos sign-in/);
});
