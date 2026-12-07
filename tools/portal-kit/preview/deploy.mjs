#!/usr/bin/env node
// deploys the kit's overlay of convex/ to the preview deployment and seeds
// the synthetic fixture (round 3, p1 and p2; sign-in settings from round 1 of
// the batch-review climb).
//
//   node tools/portal-kit/preview/deploy.mjs --passphrase-file FILE [--root DIR] [--no-seed]
//   node tools/portal-kit/preview/deploy.mjs --dry-run [--root DIR]
//   node tools/portal-kit/preview/deploy.mjs --check [--root DIR]
//
//   --passphrase-file FILE  POW_PREVIEW_PASSPHRASE_FILE  read the preview passphrase, or make
//                                                        one there (mode 600) when absent; keep
//                                                        the file outside every repository
//   POW_PREVIEW_WORKOS_CLIENT_ID                         the Staging WorkOS client id (required)
//   POW_PREVIEW_REVIEWERS_ORG_ID                         the reviewers' organisation id (required)
//   POW_BATCH_REVIEW_ALLOW                               the batch ids the batch review accepts (comma
//                                                        separated); set on the deployment when given,
//                                                        else left as it is (unset there: none accepted)
//   --passphrase-off | --passphrase-on                   switch the passphrase sign-in off (the
//                                                        route then answers 403) or back on; with
//                                                        neither, the deployment's switch is left
//                                                        as it is
//   --root DIR              POW_KIT_ROOT                 the checkout whose convex/ is deployed
//   --dry-run                                            the deploy's commands, printed with their
//                                                        values withheld, and none run: no convex
//                                                        command, no network, no passphrase read
//   --check                                              prepare the overlay at the checkout's head
//                                                        and typecheck it, then stop: no convex
//                                                        command, no network, no passphrase (round 5)
//
// the target is the preview deployment alone (project religionmap-preview,
// deployment bold-fly-61). every convex command runs without the inherited
// CONVEX_DEPLOYMENT, CONVEX_DEPLOY_KEY and CONVEX_URL and names its target:
// `convex dev` through an env file holding only the preview's name, every
// other command with --deployment. any output naming the live deployment
// stops the run, and so does a push whose output does not name the preview.
// workos sign-in is switched on with the Staging client and the reviewers'
// organisation, read from the environment the lead supplies; a missing value
// stops the deploy before anything runs. the signing key is made afresh on
// each deploy and set only on the preview deployment; the passphrase is set
// there and kept only in the named file. no value is printed.
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { REPO, readFixture } from "../lib/backend.mjs";
import { PREVIEW, PREVIEW_ACCOUNTS, PREVIEW_OVERLAY, checkOutput, makeSigningKey, preparePreviewOverlay, previewCli, previewSeedPayload, readOrCreatePassphrase, workosSettings } from "../lib/preview.mjs";

// a stand-in for the cli in a dry run: records each command and answers as
// the cli would, naming the preview for the push
export function recordingSpawn(record) {
  return (cmd, args, opts) => {
    record.push({ cmd, args: [...args], env: opts.env, cwd: opts.cwd, input: opts.input });
    const named = args[0] === "dev" ? `Developing against dev deployment ${PREVIEW.name}\n` : "";
    return { status: 0, stdout: named, stderr: "" };
  };
}

// a command as it may be printed: the target named, no value shown
export function describeCommand(c) {
  const args = c.args[0] === "run" ? [c.args[0], c.args[1], "<arguments withheld>", ...c.args.slice(3)] : c.args;
  return `convex ${args.join(" ")}${c.input === undefined ? "" : " (value on stdin, withheld)"}`;
}

// `overlay` is where the overlay is prepared: the kit's preview directory
// for a deploy, a directory of its own for a dry run unless one is named
export async function runDeploy({ argv = [], env = process.env, spawn = spawnSync, fetchImpl = globalThis.fetch, log = (s) => console.log(s), overlay } = {}) {
  const flag = (name) => {
    const i = argv.indexOf(name);
    return i >= 0 ? argv[i + 1] : undefined;
  };
  const say = (line) => log(`preview: ${line}`);
  const root = resolve(flag("--root") || env.POW_KIT_ROOT || REPO);
  const dryRun = argv.includes("--dry-run");
  const head = execFileSync("git", ["rev-parse", "--short=8", "HEAD"], { cwd: root, encoding: "utf8" }).trim();

  // the check before a deploy: the same overlay, typechecked, and nothing run
  // against any deployment
  if (argv.includes("--check")) {
    if (!existsSync(join(root, "node_modules", ".bin", "convex"))) throw new Error(`preview: ${root} has no node_modules; run npm ci there first`);
    preparePreviewOverlay(root, makeSigningKey().jwks);
    const tsc = spawnSync(join(root, "node_modules", ".bin", "tsc"), ["--noEmit", "-p", join(PREVIEW_OVERLAY, "tsconfig.json")], { encoding: "utf8" });
    if (tsc.status !== 0) throw new Error(`preview: the overlay of convex/ at ${head} does not typecheck\n${(tsc.stdout || "").slice(-3000)}${tsc.stderr || ""}`);
    say(`check: the overlay of convex/ at ${head}, with the preview route and issuer, is prepared and typechecks; no convex command was run and nothing was deployed`);
    return { mode: "check", head };
  }

  // the sign-in settings first: without them nothing runs
  const workos = workosSettings(env);
  if (!dryRun && !existsSync(join(root, "node_modules", ".bin", "convex"))) throw new Error(`preview: ${root} has no node_modules; run npm ci there first`);
  const record = [];
  const run = dryRun ? recordingSpawn(record) : spawn;
  const dir = overlay || (dryRun ? join(mkdtempSync(join(tmpdir(), "preview-dry-run-")), "overlay") : PREVIEW_OVERLAY);
  const cli = (args, opts = {}) => previewCli(args, { ...opts, spawn: run, env, cwd: dir });
  const { passphrase, created } = dryRun ? { passphrase: "", created: false } : readOrCreatePassphrase(flag("--passphrase-file") || env.POW_PREVIEW_PASSPHRASE_FILE);
  const key = makeSigningKey();
  preparePreviewOverlay(root, key.jwks, dir);
  say(`overlay of convex/ at ${head} prepared, with the preview route and issuer`);

  // environment first: the committed auth config reads WORKOS_CLIENT_ID, and
  // the route reads its key and passphrase at request time. values go on
  // stdin, never on the command line
  const target = ["--deployment", PREVIEW.name];
  for (const [name, value] of Object.entries(workos)) cli(["env", "set", name, ...target], { input: value });
  cli(["env", "set", "PREVIEW_KEY_ID", ...target], { input: key.kid });
  cli(["env", "set", "PREVIEW_SIGNING_KEY", ...target], { input: key.privateBase64 });
  // the batch review's allow-list, from the lead's environment, on stdin; a
  // star is honoured on loopback only, so it is refused here
  if (env.POW_BATCH_REVIEW_ALLOW !== undefined) {
    const allow = String(env.POW_BATCH_REVIEW_ALLOW).split(/[,\n]+/).map((s) => s.trim()).filter(Boolean);
    if (allow.some((s) => s.includes("*"))) throw new Error("preview: POW_BATCH_REVIEW_ALLOW names exact batch ids only; a star is honoured on the loopback kit alone; nothing more was run");
    cli(["env", "set", "POW_BATCH_REVIEW_ALLOW", ...target], { input: allow.join(",") });
    say(`batch review allow-list set on ${PREVIEW.name}: ${allow.length} batch(es)`);
  } else {
    say(`batch review allow-list on ${PREVIEW.name} left as it is (POW_BATCH_REVIEW_ALLOW not given)`);
  }
  if (!dryRun) cli(["env", "set", "PREVIEW_PASSPHRASE", ...target], { input: passphrase });
  else cli(["env", "set", "PREVIEW_PASSPHRASE", ...target], { input: "" });
  // the lead's switch for the passphrase sign-in, only when named
  const off = argv.includes("--passphrase-off");
  const on = argv.includes("--passphrase-on");
  if (off && on) throw new Error("preview: name one of --passphrase-off and --passphrase-on");
  if (off || on) cli(["env", "set", "PREVIEW_PASSPHRASE_OFF", ...target], { input: off ? "1" : "0" });
  say(`environment set on ${PREVIEW.name}: workos sign-in on, with the Staging client and the reviewers' organisation (passphrase ${dryRun ? "not read in a dry run" : created ? "made and written to the named file" : "read from the named file"})`);

  const pushed = cli(["dev", "--once", "--typecheck", "disable", "--tail-logs", "disable", "--env-file", ".env.preview"], { mustName: true });
  const line = /^.*(Developing against|deployment).*$/im.exec(pushed)?.[0] || "";
  say(`functions pushed (${line.trim() || "the cli named " + PREVIEW.name})`);

  if (!argv.includes("--no-seed")) {
    const seeded = cli(["run", "kitSeed:seed", JSON.stringify(previewSeedPayload(readFixture())), ...target]);
    say(`fixture seeded: ${seeded.replace(/\s+/g, " ").trim().slice(-120)}`);
  }

  if (dryRun) {
    for (const c of record) say(`dry run: ${describeCommand(c)}`);
    say(`dry run: ${record.length} commands against ${PREVIEW.name} planned at ${head}; none was run, no request was made`);
    if (!overlay) rmSync(join(dir, ".."), { recursive: true, force: true });
    return { mode: "dry-run", head, commands: record };
  }

  // read back: workos sign-in is on with the client set; with the passphrase
  // switched off the route answers 403; else a wrong passphrase is refused,
  // each account gets a token, and the backend reads each token's role
  async function token(subject, phrase) {
    const res = await fetchImpl(`${PREVIEW.site}/preview/token`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ subject, passphrase: phrase }) });
    return { status: res.status, body: await res.json().catch(() => ({})) };
  }
  const configRes = await fetchImpl(`${PREVIEW.site}/preview/config`, { method: "GET" });
  const config = await configRes.json().catch(() => ({}));
  if (configRes.status !== 200 || config.workos_client_id !== workos.WORKOS_CLIENT_ID) throw new Error(`preview: the deployment does not report workos sign-in with the Staging client (${configRes.status})`);
  say("workos sign-in reported on, with the Staging client");
  if (config.passphrase === false) {
    const refused = await token("kit-ra", passphrase);
    if (refused.status !== 403) throw new Error(`preview: the passphrase sign-in is reported off but the route answered ${refused.status}, not 403`);
    say(`passphrase sign-in off (403). deployed ${head} to ${PREVIEW.name}; done`);
    return { mode: "deploy", head, passphrase: "off" };
  }
  const wrong = await token("kit-ra", `${passphrase}-wrong`);
  if (wrong.status !== 401) throw new Error(`preview: a wrong passphrase was answered ${wrong.status}, not 401`);
  for (const subject of PREVIEW_ACCOUNTS) {
    const got = await token(subject, passphrase);
    if (got.status !== 200 || !got.body.token) throw new Error(`preview: no token for ${subject} (${got.status})`);
    const res = await fetchImpl(`${PREVIEW.cloud}/api/query`, { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${got.body.token}` }, body: JSON.stringify({ path: "placeChanges:session", args: {}, format: "json" }) });
    const body = await res.json();
    checkOutput(JSON.stringify(body));
    if (body.status !== "success") throw new Error(`preview: the backend refused ${subject}'s token: ${String(body.errorMessage).slice(0, 200)}`);
    say(`${subject} signs in: roles ${body.value.roles.join(", ")}`);
  }
  say(`wrong passphrase refused (401). deployed ${head} to ${PREVIEW.name}; done`);
  return { mode: "deploy", head };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    await runDeploy({ argv: process.argv.slice(2) });
  } catch (error) {
    console.error(String(error.message || error));
    process.exit(1);
  }
}
