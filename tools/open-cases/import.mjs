#!/usr/bin/env node
// the open-case import (docs/development/open-cases.md): reads a file of leads
// that the private import wrote (a path given when it runs, never a fixed
// place), checks every case against the contract and the one open-case screen
// (convex/lib/openCaseScreen.ts), and plans the openCases:importLeads calls
// that would load the cases that pass.
//
//   node tools/open-cases/import.mjs --file PATH [--dry-run] [--deployment NAME]
//   node tools/open-cases/import.mjs --file PATH --apply --deployment bold-fly-61
//
// a dry run plans only and sends nothing. --apply sends the planned calls to
// the preview backend bold-fly-61 and nowhere else: every deployment
// indicator must be present and name it (each --deployment and --url flag,
// CONVEX_URL and CONVEX_DEPLOYMENT; a CONVEX_DEPLOY_KEY, if set, too), and the
// service account's token is read from OPEN_CASE_SERVICE_TOKEN. the
// deployment refuses the load unless its own OPEN_CASE_IMPORT_ENABLED is set,
// which only the preview's is. on a dry run any indicator that is present
// must name the preview. a refusal stops the run before the file is read.
// nothing geocodes: a case's point is the one in the file.
// an area case carries its area's point (placement method area_point); a
// street case carries its area's point or a street centroid taken from street
// geometry the project already holds (street_centroid); no other method passes.
//
// a file inside this repository is refused unless it is the synthetic fixture
// (tools/open-cases/fixture/), whose source references all begin "fx-". the
// output is counts only: no name, label, point or reference is printed. each
// case's "private" block (evidence for reviewers) is never planned or sent.
import { existsSync, readFileSync, realpathSync } from "node:fs";
import { registerHooks } from "node:module";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { SOURCE_CREDIT_KEYS } from "../../convex/lib/openCaseContract.ts";

const HERE = dirname(fileURLToPath(import.meta.url));
export const REPO = resolve(HERE, "..", "..");
export const FIXTURE_DIR = join(HERE, "fixture");
export const SCREEN_PATH = join(REPO, "convex", "lib", "openCaseScreen.ts");
export const SCHEMA = "open-case-import/1";
export const IMPORT_PATH = "openCases:importLeads";
export const PREVIEW_DEPLOYMENT = "bold-fly-61";
export const PAGE_CASES = 100;
export const SYNTHETIC = /^fx-/;
// only leads rated yes or probably become open cases
export const ELIGIBLE_RATINGS = ["yes", "probably"];
// the keys a case may carry, and the ones planned (sent); "private" stays behind
export const CASE_KEYS = ["source_ref", "name", "area_label", "tradition", "country_code", "location", "location_precision", "radius_m", "placement", "venue_type", "source_withholds", "sensitivity_queue", "worship_prohibited", "rating", "status", "reasons", "credit"];
// the status indicator: every case sits under the one switch for uncertain, unverified and historic
// places; a historic case is drawn with the former and possible places, at area precision only
export const STATUSES = ["unverified", "uncertain", "historic"];
// the rating is sent too: openCases:importLeads refuses a lead not rated yes or probably
export const SENT_KEYS = [...CASE_KEYS];
const PLACEMENT_KEYS = ["method", "by", "at", "source"];
export const STREET_METHODS = ["area_point", "street_centroid"];
const DEPLOY_ENV = ["CONVEX_DEPLOYMENT", "CONVEX_DEPLOY_KEY", "CONVEX_URL"];

// the repository's typescript modules import without extensions
registerHooks({
  resolve(specifier, context, nextResolve) {
    // "./countryRegistry.generated" names countryRegistry.generated.ts
    if (specifier.startsWith(".") && !existsSync(fileURLToPath(new URL(specifier, context.parentURL)))) {
      const candidate = new URL(specifier + ".ts", context.parentURL);
      if (existsSync(fileURLToPath(candidate))) return nextResolve(candidate.href, context);
    }
    return nextResolve(specifier, context);
  },
});

// the one open-case screen; null when this tree does not hold it yet
export async function loadScreen(path = SCREEN_PATH) {
  if (!existsSync(path)) return null;
  const m = await import(pathToFileURL(path).href);
  if (typeof m.screenOpenCase !== "function" || !Array.isArray(m.REASON_CODES) || !Array.isArray(m.LOCATION_PRECISIONS)) return null;
  return m;
}

// the deployment the run may name: bold-fly-61 or none. throws for any other,
// whether given as --deployment or found in the environment
export function namesPreview(key, value) {
  const v = String(value ?? "").trim();
  if (key === "CONVEX_URL") return /^https:\/\/bold-fly-61\.convex\.(cloud|site)\/?$/.test(v);
  if (key === "CONVEX_DEPLOYMENT") return /^(?:[a-z]+:)?bold-fly-61$/.test(v);
  // a deploy key reads "<kind>:<deployment>|<secret>"
  if (key === "CONVEX_DEPLOY_KEY") return /^[a-z]+:bold-fly-61\|/.test(v);
  return false;
}

// every value given for a flag, as --flag VALUE or --flag=VALUE
export function flagValues(argv, flag) {
  const out = [];
  argv.forEach((a, i) => {
    if (a === flag) out.push(argv[i + 1]);
    else if (a.startsWith(flag + "=")) out.push(a.slice(flag.length + 1));
  });
  return out;
}

const bareName = (value) => String(value ?? "").trim().replace(/^https:\/\//, "").replace(/\.convex\.(cloud|site)\/?$/, "");

// every deployment indicator must name the preview: each --deployment and
// --url flag and each deployment variable that is set. with apply, the
// flag, CONVEX_URL and CONVEX_DEPLOYMENT must all be present as well
export function checkDeployment(argv, env = process.env, { apply = false } = {}) {
  if (argv.some((a) => a === "--prod" || a === "--preview-name" || a.startsWith("--prod="))) throw new Error("open-case import: only the preview backend may be named; nothing was run");
  for (const k of DEPLOY_ENV) {
    if (env[k] && !namesPreview(k, env[k])) throw new Error("open-case import: " + k + " names a deployment other than the preview backend; unset it; nothing was run");
  }
  const deployments = flagValues(argv, "--deployment");
  const urls = flagValues(argv, "--url");
  for (const d of deployments) if (bareName(d) !== PREVIEW_DEPLOYMENT) throw new Error("open-case import: refused: the only deployment this import may name is the preview backend; nothing was run");
  for (const u of urls) if (!namesPreview("CONVEX_URL", u)) throw new Error("open-case import: refused: --url names a deployment other than the preview backend; nothing was run");
  if (apply) {
    if (!deployments.length || !env.CONVEX_URL || !env.CONVEX_DEPLOYMENT) throw new Error("open-case import: --apply needs --deployment, CONVEX_URL and CONVEX_DEPLOYMENT, each naming the preview backend; nothing was run");
  }
  return deployments.length || urls.length || env.CONVEX_URL || env.CONVEX_DEPLOYMENT ? PREVIEW_DEPLOYMENT : null;
}

// the planned calls sent to the preview, one at a time, as the service
// account; returns counts only. fetchImpl is injectable so the tests send nothing
export async function applyCalls(calls, { url, token, fetchImpl = fetch } = {}) {
  if (!namesPreview("CONVEX_URL", url)) throw new Error("open-case import: the load goes to the preview backend only; nothing was sent");
  if (!token) throw new Error("open-case import: --apply needs the service account's token in OPEN_CASE_SERVICE_TOKEN; nothing was sent");
  const tally = { calls: 0, public: 0, held: 0, repeated: 0 };
  for (const call of calls) {
    const res = await fetchImpl(url.replace(/\/$/, "") + "/api/mutation", {
      method: "POST",
      headers: { "content-type": "application/json", authorization: "Bearer " + token },
      body: JSON.stringify({ path: call.path, args: call.args, format: "json" }),
    });
    const body = await res.json().catch(() => ({}));
    if (body.status !== "success") throw new Error("open-case import: call " + (tally.calls + 1) + " was refused (" + String(body.errorMessage || res.status).split("\n")[0].slice(0, 160) + "); later calls were not sent");
    tally.calls += 1;
    for (const r of body.value?.results ?? []) {
      if (r.repeated) tally.repeated += 1;
      else if (r.outcome === "public") tally.public += 1;
      else tally.held += 1;
    }
  }
  return tally;
}

// a path the import may read: outside this repository, or the synthetic fixture
export function checkPath(path, repo = REPO) {
  if (!path) throw new Error("open-case import: give the file with --file PATH; nothing was run");
  if (!existsSync(path)) throw new Error("open-case import: the file given does not exist; nothing was run");
  const real = realpathSync(resolve(path));
  const rel = relative(realpathSync(repo), real);
  if (rel === ".." || rel.startsWith(".." + sep) || isAbsolute(rel)) return { real, synthetic: false };
  if (rel.startsWith(relative(realpathSync(repo), FIXTURE_DIR) + sep)) return { real, synthetic: true };
  throw new Error("open-case import: the file lies inside this repository and is not the synthetic fixture; real leads are read from the private store only; nothing was run");
}

const isBool = (v) => typeof v === "boolean";
const isNum = (v) => typeof v === "number" && Number.isFinite(v);

// every problem with the file's shape, by case number (values withheld)
export function checkImport(payload, screen, { synthetic = false } = {}) {
  if (!payload || payload.schema !== SCHEMA || typeof payload.source_id !== "string" || !Array.isArray(payload.cases)) return ["not a " + SCHEMA + " file"];
  const problems = [];
  const seen = new Set();
  payload.cases.forEach((c, i) => {
    const at = "case " + (i + 1);
    if (!c || typeof c !== "object") return problems.push(at + ": not an object");
    for (const k of CASE_KEYS) if (!(k in c)) problems.push(at + ": lacks " + k);
    for (const k of Object.keys(c)) if (!CASE_KEYS.includes(k) && k !== "private") problems.push(at + ": an unknown key");
    if (typeof c.source_ref !== "string" || !c.source_ref) problems.push(at + ": no source reference");
    else if (seen.has(c.source_ref)) problems.push(at + ": a source reference named twice");
    seen.add(c.source_ref);
    if (synthetic && !SYNTHETIC.test(String(c.source_ref))) problems.push(at + ": the fixture holds a case that is not synthetic (fx-)");
    if (!ELIGIBLE_RATINGS.includes(c.rating)) problems.push(at + ": rated neither yes nor probably");
    if (!STATUSES.includes(c.status)) problems.push(at + ": a status that is not unverified, uncertain or historic");
    else if (c.status === "historic" && c.location_precision !== "area") problems.push(at + ": a historic case at any precision but area");
    else if (c.status === "uncertain" && Array.isArray(c.reasons) && !c.reasons.includes("evidence_thin")) problems.push(at + ": an uncertain case without evidence_thin");
    if (!c.location || !isNum(c.location.lat) || !isNum(c.location.lon) || Math.abs(c.location.lat) > 90 || Math.abs(c.location.lon) > 180) problems.push(at + ": no usable point");
    if (screen && !screen.LOCATION_PRECISIONS.includes(c.location_precision)) problems.push(at + ": an unknown location precision");
    const coarse = c.location_precision === "area" || c.location_precision === "street";
    if (!isNum(c.radius_m) || c.radius_m < 0 || (coarse && c.radius_m <= 0)) problems.push(at + ": an area or street case without a radius");
    const pl = c.placement ?? {};
    if (!PLACEMENT_KEYS.every((k) => typeof pl[k] === "string" && pl[k])) problems.push(at + ": the placement lacks its method, who, date or source");
    // street_source, when given, is the street dataset's identifier: a string, never an object
    if (pl.street_source !== undefined && !(typeof pl.street_source === "string" && pl.street_source && pl.street_source.length <= 200)) problems.push(at + ": a street_source that is not a dataset identifier (a string)");
    for (const k of Object.keys(pl)) if (![...PLACEMENT_KEYS, "street_source"].includes(k)) problems.push(at + ": an unknown placement key");
    // no geocoding: an area case sits at its area's point; a street case at its area's point or at a street
    // centroid taken from street geometry the project already holds (placement.source names the dataset)
    if (c.location_precision === "area" && pl.method !== "area_point") problems.push(at + ": an area case placed by any method but the area's point");
    if (c.location_precision === "street" && !STREET_METHODS.includes(pl.method)) problems.push(at + ": a street case placed by any method but the area's point or a held street centroid");
    if (![c.source_withholds, c.worship_prohibited].every(isBool)) problems.push(at + ": a withholding flag is not true or false");
    if (!Array.isArray(c.reasons) || !c.reasons.length) problems.push(at + ": no reasons");
    else if (screen && c.reasons.some((r) => !screen.REASON_CODES.includes(r))) problems.push(at + ": a reason the contract does not list");
    // structured credit: { kind: "source", key } with a key from the credit table; no label, text or address
    const creditKeys = screen?.SOURCE_CREDIT_KEYS ?? SOURCE_CREDIT_KEYS;
    if (!c.credit || typeof c.credit !== "object" || c.credit.kind !== "source" || !creditKeys.includes(c.credit.key) || Object.keys(c.credit).some((k) => k !== "kind" && k !== "key")) problems.push(at + ": a lead's credit is not a key from the credit table");
  });
  return [...new Set(problems)];
}

const pick = (value, keys) => Object.fromEntries(keys.filter((k) => k in value).map((k) => [k, value[k]]));

// each case screened: { sent, outcome, codes }; held cases are kept for the counts and never planned
export function screenCases(payload, screen) {
  return payload.cases.map((c) => {
    const result = screen.screenOpenCase(c);
    return { sent: pick(c, SENT_KEYS), outcome: result.outcome, codes: result.codes, version: result.version };
  });
}

// the planned calls: the public cases in pages of at most 100
export function planCalls(sourceId, screened) {
  const pass = screened.filter((s) => s.outcome === "public").map((s) => s.sent);
  const calls = [];
  for (let i = 0; i < pass.length; i += PAGE_CASES) calls.push({ path: IMPORT_PATH, args: { source_id: sourceId, cases: pass.slice(i, i + PAGE_CASES) } });
  return calls;
}

// counts only: never a name, label, point or reference
export function summarise(screened) {
  const tally = (key) => {
    const m = {};
    for (const s of screened) for (const v of [].concat(key(s))) m[v] = (m[v] ?? 0) + 1;
    return Object.fromEntries(Object.entries(m).sort());
  };
  const pub = screened.filter((s) => s.outcome === "public");
  return {
    cases: screened.length,
    public: pub.length,
    held: screened.length - pub.length,
    held_by_code: tally((s) => (s.outcome === "public" ? [] : s.codes)),
    precision: tally((s) => (s.outcome === "public" ? s.sent.location_precision : [])),
    status: tally((s) => (s.outcome === "public" ? s.sent.status : [])),
    held_by_status: tally((s) => (s.outcome === "public" ? [] : s.sent.status)),
    reasons: tally((s) => (s.outcome === "public" ? s.sent.reasons : [])),
    screen_version: screened[0]?.version ?? null,
  };
}

// the whole run up to the planned calls; throws listing the problems
export async function planImport(dataPath, { screen } = {}) {
  const { real, synthetic } = checkPath(dataPath);
  const scr = screen ?? (await loadScreen());
  if (!scr) throw new Error("open-case import: the open-case screen (convex/lib/openCaseScreen.ts) is not in this tree; nothing was planned");
  const payload = JSON.parse(readFileSync(real, "utf8"));
  const problems = checkImport(payload, scr, { synthetic });
  if (problems.length) throw new Error("open-case import: refused before any call was planned (" + problems.length + " problem(s); values withheld)\n" + problems.slice(0, 60).map((p) => "  " + p).join("\n"));
  const screened = screenCases(payload, scr);
  return { calls: planCalls(payload.source_id, screened), summary: summarise(screened) };
}

export async function main(argv, env = process.env, log = console.log, { fetchImpl } = {}) {
  const apply = argv.includes("--apply");
  const deployment = checkDeployment(argv, env, { apply });
  const i = argv.indexOf("--file");
  const { calls, summary } = await planImport(i >= 0 ? argv[i + 1] : undefined);
  log("open-case import: " + JSON.stringify(summary));
  if (!apply) {
    log("open-case import: dry run: " + calls.length + " call(s) to " + IMPORT_PATH + " planned" + (deployment ? " for " + deployment : "") + "; none was sent");
    return { calls, summary };
  }
  const sent = await applyCalls(calls, { url: env.CONVEX_URL, token: env.OPEN_CASE_SERVICE_TOKEN, ...(fetchImpl ? { fetchImpl } : {}) });
  log("open-case import: sent to " + PREVIEW_DEPLOYMENT + ": " + JSON.stringify(sent));
  return { calls, summary, sent };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    await main(process.argv.slice(2));
  } catch (error) {
    console.error(String(error.message || error));
    process.exit(1);
  }
}
