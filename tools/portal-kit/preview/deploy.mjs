#!/usr/bin/env node
// deploys the kit's overlay of convex/ to the preview deployment and seeds
// the synthetic fixture (round 3, p1 and p2).
//
//   node tools/portal-kit/preview/deploy.mjs --passphrase-file FILE [--root DIR] [--no-seed]
//   node tools/portal-kit/preview/deploy.mjs --check [--root DIR]
//
//   --passphrase-file FILE  POW_PREVIEW_PASSPHRASE_FILE  read the preview passphrase, or make
//                                                        one there (mode 600) when absent; keep
//                                                        the file outside every repository
//   --root DIR              POW_KIT_ROOT                 the checkout whose convex/ is deployed
//   --check                                              prepare the overlay at the checkout's head
//                                                        and typecheck it, then stop: no convex
//                                                        command, no network, no passphrase (round 5)
//
// the target is the preview deployment alone (project religionmap-preview,
// deployment bold-fly-61). every convex command runs without the inherited
// CONVEX_DEPLOYMENT and CONVEX_DEPLOY_KEY and names its target: `convex dev`
// through an env file holding only the preview's name, every other command
// with --deployment. any output naming the live deployment stops the run, and
// so does a push whose output does not name the preview. the signing key is
// made afresh on each deploy and set only on the preview deployment; the
// passphrase is set there and kept only in the named file. neither is printed.
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { REPO, readFixture } from "../lib/backend.mjs";
import { PREVIEW, PREVIEW_ACCOUNTS, PREVIEW_OVERLAY, checkOutput, makeSigningKey, preparePreviewOverlay, previewCli, previewSeedPayload, readOrCreatePassphrase } from "../lib/preview.mjs";

const argv = process.argv.slice(2);
const flag = (name) => {
  const i = argv.indexOf(name);
  return i >= 0 ? argv[i + 1] : undefined;
};
const root = resolve(flag("--root") || process.env.POW_KIT_ROOT || REPO);
const passphraseFile = flag("--passphrase-file") || process.env.POW_PREVIEW_PASSPHRASE_FILE;
const say = (line) => console.log(`preview: ${line}`);

if (!existsSync(join(root, "node_modules", ".bin", "convex"))) throw new Error(`preview: ${root} has no node_modules; run npm ci there first`);
const head = execFileSync("git", ["rev-parse", "--short=8", "HEAD"], { cwd: root, encoding: "utf8" }).trim();

// the check before a deploy: the same overlay, typechecked, and nothing run
// against any deployment
if (argv.includes("--check")) {
  preparePreviewOverlay(root, makeSigningKey().jwks);
  const tsc = spawnSync(join(root, "node_modules", ".bin", "tsc"), ["--noEmit", "-p", join(PREVIEW_OVERLAY, "tsconfig.json")], { encoding: "utf8" });
  if (tsc.status !== 0) throw new Error(`preview: the overlay of convex/ at ${head} does not typecheck\n${(tsc.stdout || "").slice(-3000)}${tsc.stderr || ""}`);
  say(`check: the overlay of convex/ at ${head}, with the preview route and issuer, is prepared and typechecks; no convex command was run and nothing was deployed`);
  process.exit(0);
}
const { passphrase, created } = readOrCreatePassphrase(passphraseFile);
const key = makeSigningKey();
preparePreviewOverlay(root, key.jwks);
say(`overlay of convex/ at ${head} prepared, with the preview route and issuer`);

// environment first: the committed auth config reads WORKOS_CLIENT_ID, and the
// route reads its key and passphrase at request time
const target = ["--deployment", PREVIEW.name];
previewCli(["env", "set", "WORKOS_CLIENT_ID", "client_preview_placeholder", ...target]);
previewCli(["env", "set", "PREVIEW_KEY_ID", key.kid, ...target]);
previewCli(["env", "set", "PREVIEW_SIGNING_KEY", ...target], { input: key.privateBase64 });
previewCli(["env", "set", "PREVIEW_PASSPHRASE", ...target], { input: passphrase });
say(`environment set on ${PREVIEW.name} (passphrase ${created ? "made and written to the named file" : "read from the named file"})`);

const pushed = previewCli(["dev", "--once", "--typecheck", "disable", "--tail-logs", "disable", "--env-file", ".env.preview"], { mustName: true });
const line = /^.*(Developing against|deployment).*$/im.exec(pushed)?.[0] || "";
say(`functions pushed (${line.trim() || "the cli named " + PREVIEW.name})`);

if (!argv.includes("--no-seed")) {
  const seeded = previewCli(["run", "kitSeed:seed", JSON.stringify(previewSeedPayload(readFixture())), ...target]);
  say(`fixture seeded: ${seeded.replace(/\s+/g, " ").trim().slice(-120)}`);
}

// read back: a wrong passphrase is refused, each account gets a token, and
// the backend reads each token's role
async function token(subject, phrase) {
  const res = await fetch(`${PREVIEW.site}/preview/token`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ subject, passphrase: phrase }) });
  return { status: res.status, body: await res.json().catch(() => ({})) };
}
const wrong = await token("kit-ra", `${passphrase}-wrong`);
if (wrong.status !== 401) throw new Error(`preview: a wrong passphrase was answered ${wrong.status}, not 401`);
for (const subject of PREVIEW_ACCOUNTS) {
  const got = await token(subject, passphrase);
  if (got.status !== 200 || !got.body.token) throw new Error(`preview: no token for ${subject} (${got.status})`);
  const res = await fetch(`${PREVIEW.cloud}/api/query`, { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${got.body.token}` }, body: JSON.stringify({ path: "placeChanges:session", args: {}, format: "json" }) });
  const body = await res.json();
  checkOutput(JSON.stringify(body));
  if (body.status !== "success") throw new Error(`preview: the backend refused ${subject}'s token: ${String(body.errorMessage).slice(0, 200)}`);
  say(`${subject} signs in: roles ${body.value.roles.join(", ")}`);
}
say(`wrong passphrase refused (401). deployed ${head} to ${PREVIEW.name}; done`);
