#!/usr/bin/env node
// the real import to the preview (round 1 of the batch-review climb, p2):
// runs the batch import's planned calls against the preview deployment
// alone, with the deploy's guards, after the leak guard has read every one.
//
//   node tools/portal-kit/preview/import.mjs --real DATA_PATH [--dry-run] [--no-scan]
//
//   --real DATA_PATH   the import's output, read at this moment from the private store; required,
//                      and refused when it lies inside this repository
//   --dry-run          plan and guard the calls and print what would be sent; nothing is run
//   --no-scan          skip the read-back scan of the preview after the import (preview/scan.mjs)
//
// the calls come from the batch import's planner, tools/batch-review/import.mjs,
// which exports planImport(dataPath) and returns [{ path, args }], each a
// batchReview function and its arguments. this file sends each with
// `convex run PATH ARGS --deployment bold-fly-61`, every command without
// CONVEX_DEPLOYMENT, CONVEX_DEPLOY_KEY and CONVEX_URL; a call that names
// another function or deployment, holds the excluded source, or carries a
// Brazilian position stops the whole import before anything is sent.
// nothing the calls carry is printed: only batch ids and counts.
import { spawnSync } from "node:child_process";
import { existsSync, realpathSync } from "node:fs";
import { isAbsolute, join, relative, resolve, sep } from "node:path";
import { pathToFileURL } from "node:url";
import { REPO } from "../lib/backend.mjs";
import { LIVE, PREVIEW, previewCli } from "../lib/preview.mjs";
import { BRAZIL_SOURCE, DERBYSHIRE, report, scanValue } from "./guard.mjs";
import { recordingSpawn } from "./deploy.mjs";

export const PLANNER = join(REPO, "tools", "batch-review", "import.mjs");
// the functions an import may call, and the largest argument a call may
// carry on the command line (the planner splits a batch's cards to fit: one
// argument stays under linux's 128 KiB limit, and the whole command under
// macOS's 1 MiB)
export const IMPORT_FUNCTIONS = /^batchReview:importBatch$/;
export const MAX_ARGS_BYTES = 120 * 1024;

// the data path: named, present, and outside this repository, so the real
// data never sits in a tracked or ignored file of the public tree
export function checkDataPath(path, repo = REPO) {
  if (!path) throw new Error("preview import: name the data with --real DATA_PATH (the import's output in the private store); nothing was run");
  if (!existsSync(path)) throw new Error("preview import: the data path given with --real does not exist; nothing was run");
  const real = realpathSync(resolve(path));
  const top = realpathSync(repo);
  const rel = relative(top, real);
  const outside = rel === ".." || rel.startsWith(`..${sep}`) || isAbsolute(rel);
  if (!outside) throw new Error("preview import: the data path lies inside this repository; real data is read from the private store only; nothing was run");
  return real;
}

// the guard over the planned calls: every problem, none of the values
export function guardPlan(calls) {
  const problems = [];
  if (!Array.isArray(calls) || !calls.length) return ["the planner returned no calls"];
  calls.forEach((call, i) => {
    const at = `call ${i + 1}`;
    if (!call || typeof call.path !== "string" || !IMPORT_FUNCTIONS.test(call.path)) problems.push(`${at}: not an import function`);
    const text = JSON.stringify(call?.args ?? null);
    if (LIVE.test(text) || /\.convex\.(cloud|site)/.test(text)) problems.push(`${at}: names a hosted deployment`);
    if (Buffer.byteLength(text) > MAX_ARGS_BYTES) problems.push(`${at}: arguments of ${Buffer.byteLength(text)} bytes, over ${MAX_ARGS_BYTES}; the planner splits them`);
    if (text.includes(DERBYSHIRE)) problems.push(`${at}: holds the excluded Derbyshire source`);
    // a call that holds the Brazilian source is read whole in the Brazilian
    // context: its cards may not carry the source id themselves
    for (const f of scanValue(call?.args ?? null, { where: at, brazilian: text.includes(BRAZIL_SOURCE) })) problems.push(`${f.where}: ${f.kind}`);
  });
  return [...new Set(problems)];
}

// what the calls carry, by batch: ids and counts only
export function summarise(calls) {
  const byBatch = new Map();
  for (const call of calls) {
    const a = call.args || {};
    const id = a.batch?.batch_id ?? a.batch_id ?? "(no batch id)";
    const n = Array.isArray(a.cards) ? a.cards.length : 0;
    byBatch.set(id, (byBatch.get(id) || 0) + n);
  }
  return [...byBatch].map(([id, cards]) => `${id}: ${cards} card(s)`);
}

export async function runImport({ argv = [], env = process.env, spawn = spawnSync, plan, scan, log = (s) => console.log(s) } = {}) {
  const flag = (name) => {
    const i = argv.indexOf(name);
    return i >= 0 && !String(argv[i + 1] || "").startsWith("--") ? argv[i + 1] : undefined;
  };
  const say = (line) => log(`preview import: ${line}`);
  if (!argv.includes("--real")) throw new Error("preview import: refused without --real DATA_PATH; the preview takes real batches only on an explicit request; nothing was run");
  const dataPath = checkDataPath(flag("--real"));
  const dryRun = argv.includes("--dry-run");
  let planner = plan;
  if (!planner) {
    if (!existsSync(PLANNER)) throw new Error("preview import: tools/batch-review/import.mjs is not in this checkout; nothing was run");
    const mod = await import(pathToFileURL(PLANNER).href);
    if (typeof mod.planImport !== "function") throw new Error("preview import: tools/batch-review/import.mjs exports no planImport(dataPath); nothing was run");
    planner = mod.planImport;
  }
  const calls = await planner(dataPath);
  const problems = guardPlan(calls);
  if (problems.length) {
    throw new Error(`preview import: refused before any call was sent (${problems.length} problem(s); values withheld)\n${problems.slice(0, 60).map((p) => `  ${p}`).join("\n")}`);
  }
  for (const line of summarise(calls)) say(`planned ${line}`);
  const record = [];
  const run = dryRun ? recordingSpawn(record) : spawn;
  let sent = 0;
  for (const call of calls) {
    let out;
    try {
      out = previewCli(["run", call.path, JSON.stringify(call.args), "--deployment", PREVIEW.name], { spawn: run, env });
    } catch (error) {
      // a refusal's text can quote what it refused (an argument validator
      // prints the value): only the guard's places are shown then
      const message = String(error.message || error);
      const found = scanValue(message);
      throw new Error(found.length ? `preview import: call ${sent + 1} failed, and its answer carries what the guard refuses; stopped after ${sent} call(s) (answer withheld)\n${report(found).join("\n")}` : `${message}\nstopped after ${sent} call(s)`);
    }
    const found = scanValue(out);
    if (found.length) throw new Error(`preview import: the answer to call ${sent + 1} carries what the guard refuses; stopped after ${sent} call(s)\n${report(found).join("\n")}`);
    sent += 1;
  }
  if (dryRun) {
    say(`dry run: ${calls.length} call(s) to ${PREVIEW.name} planned and guarded; none was sent`);
    return { mode: "dry-run", calls: record.length };
  }
  say(`${sent} call(s) sent to ${PREVIEW.name}`);
  if (!argv.includes("--no-scan")) {
    const scanner = scan || (await import("./scan.mjs")).runScan;
    await scanner({ env, spawn, log });
  }
  return { mode: "import", calls: sent };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    await runImport({ argv: process.argv.slice(2) });
  } catch (error) {
    console.error(String(error.message || error));
    process.exit(1);
  }
}
