#!/usr/bin/env node
// the read-back scan of the preview (round 1 of the batch-review climb, p3),
// run by the lead after the real import: every document of the batch-review
// tables (paged through read-only inline queries) and the recent function logs of the preview deployment, read with
// the deploy's guards and scanned in memory by the leak guard. nothing read
// is written or printed; the report holds counts and field paths only.
//
//   node tools/portal-kit/preview/scan.mjs [--logs N]
//
// every command names bold-fly-61 and runs without CONVEX_DEPLOYMENT,
// CONVEX_DEPLOY_KEY and CONVEX_URL; an answer naming the live deployment
// stops it. exits 1 on any finding.
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { PREVIEW, previewCli } from "../lib/preview.mjs";
import { BRAZIL_SOURCE, report, scanText, scanValue } from "./guard.mjs";

export const TABLES = Object.freeze(["batch_review_batches", "batch_review_cards", "batch_review_entries"]);
export const PAGE = 200;

// every document of a table, a page at a time through a read-only inline
// query (`convex data` reads one page of a capped size, and a whole table of
// cards in one read could pass a query's limits). `run` takes the cli's
// arguments without a target and returns its output
export function readTable(run, table, pageSize = PAGE) {
  const docs = [];
  let cursor = null;
  for (let pages = 0; ; pages += 1) {
    if (pages > 100000) throw new Error(`preview scan: ${table} did not end`);
    const query = `return await ctx.db.query(${JSON.stringify(table)}).paginate({ numItems: ${pageSize}, cursor: ${JSON.stringify(cursor)} })`;
    const out = run(["run", "--inline-query", query]);
    const text = out.slice(out.indexOf("{"), out.lastIndexOf("}") + 1);
    let got;
    try { got = JSON.parse(text); } catch { throw new Error(`preview scan: ${table}: the answer was not a page (${out.length} characters withheld)`); }
    if (!Array.isArray(got.page)) throw new Error(`preview scan: ${table}: the answer held no page`);
    docs.push(...got.page);
    if (got.isDone) return docs;
    cursor = got.continueCursor;
  }
}

export async function runScan({ argv = [], env = process.env, spawn = spawnSync, log = (s) => console.log(s) } = {}) {
  const say = (line) => log(`preview scan: ${line}`);
  const at = argv.indexOf("--logs");
  const history = at >= 0 ? String(Number(argv[at + 1]) || 1000) : "1000";
  const cli = (args, opts = {}) => previewCli(args, { ...opts, spawn, env });
  const findings = [];
  // the batches are read first, so a card or an entry of a Brazilian batch is
  // read in the Brazilian context even when it does not name its source
  const brazilianBatches = new Set();
  for (const table of TABLES) {
    const docs = readTable((args) => cli([...args, "--deployment", PREVIEW.name]), table);
    docs.forEach((doc, i) => {
      if (table === "batch_review_batches" && (doc.brazil === true || String(doc.source_id || "").includes(BRAZIL_SOURCE))) brazilianBatches.add(doc.batch_id);
      findings.push(...scanValue(doc, { where: `${table}[${doc._id ?? i}]`, brazilian: brazilianBatches.has(doc.batch_id) }));
    });
    say(`${table}: ${docs.length} document(s) read`);
  }
  // logs stream on; the command is ended after the history has printed
  const logs = cli(["logs", "--history", history, "--jsonl", "--deployment", PREVIEW.name], { timeout: 20000, allowTimeout: true });
  logs.split("\n").forEach((line, i) => {
    for (const kind of scanText(line)) findings.push({ kind, where: `logs line ${i + 1}` });
  });
  say(`logs: ${logs.split("\n").filter(Boolean).length} line(s) read`);
  if (findings.length) {
    say(`${findings.length} finding(s); values withheld`);
    for (const line of report(findings)) log(line);
    throw new Error("preview scan: the preview holds what the guard refuses");
  }
  say(`no Derbyshire source and no Brazilian coordinate in ${TABLES.length} tables or the logs of ${PREVIEW.name}`);
  return { findings: 0 };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    await runScan({ argv: process.argv.slice(2) });
  } catch (error) {
    console.error(String(error.message || error));
    process.exit(1);
  }
}
