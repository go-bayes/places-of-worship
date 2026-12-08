#!/usr/bin/env node
// the batch review's import entry (docs/development/batch-review.md): reads the
// file the private import wrote (a path given when it runs, never a fixed
// place), checks it, and plans the batchReview:importBatch calls that load it.
//
//   node tools/batch-review/import.mjs --file PATH [--dry-run]
//
// on its own it loads the file into the portal kit's loopback backend only
// (tools/portal-kit/run.mjs up must be running); the hosted preview is loaded
// by tools/portal-kit/preview/import.mjs, which calls planImport(path) and
// sends the planned calls with its own guards. every convex command here runs
// without CONVEX_DEPLOYMENT, CONVEX_DEPLOY_KEY and CONVEX_URL.
//
// this file names no real source: the private import sets each batch's policy
// {coordinates_withheld, group_signoff_allowed, release_allowed,
// licence_status} and each card's {coordinates_withheld, release_allowed}, and
// the checks here enforce the flags. before any call is planned the whole file
// is checked, and any problem stops it: a batch not on the deploy-time
// allow-list (POW_BATCH_REVIEW_ALLOW, comma-separated batch ids; without it
// only synthetic fx- batches load); a card whose coordinates are withheld that
// is not name-only or whose text holds a coordinate or a map link; a release
// where the policy allows none; a policy whose licence status differs from the
// batch's; a card digest or import digest that does not match; a gap in the
// cards' order. a file inside this repository is refused unless it is the
// kit's synthetic fixture. nothing a card carries is printed: batch ids and
// counts only.
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, realpathSync } from "node:fs";
import { registerHooks } from "node:module";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
export const REPO = resolve(HERE, "..", "..");
export const FIXTURE_DIR = join(REPO, "tools", "portal-kit", "fixture", "batch-review");
export const SCHEMA = "batch-review-import/1";
export const IMPORT_PATH = "batchReview:importBatch";
// importBatch takes at most 100 cards a call, and each call's arguments stay
// within 120 KB on the command line
export const PAGE_CARDS = 100;
export const PAGE_BYTES = 120 * 1024;
export const SYNTHETIC = /^fx-/;

const META_KEYS = ["batch_id", "source_id", "label", "manifest_hash", "screen_code", "card_count", "licence", "review_location", "prior_draws", "import_digest", "policy"];
const CARD_KEYS = ["candidate_ref", "seq", "card_hash", "preview_card_digest", "card", "group", "flags", "holds", "needs_evidence_on_yes", "release_on_yes", "sample", "policy"];
const BATCH_FLAGS = ["coordinates_withheld", "group_signoff_allowed", "release_allowed"];
const CARD_FLAGS = ["coordinates_withheld", "release_allowed"];

// the repository's typescript modules import without extensions
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith(".") && !/\.(m?[jt]s|json)$/i.test(specifier)) {
      const candidate = new URL(`${specifier}.ts`, context.parentURL);
      if (existsSync(fileURLToPath(candidate))) return nextResolve(candidate.href, context);
    }
    return nextResolve(specifier, context);
  },
});
const { objectHash } = await import(pathToFileURL(join(REPO, "convex", "lib", "canonicalJson.ts")).href);

// the preview's own refusal for a card whose coordinates are withheld
// (convex/lib/batchReviewChain.ts locationLeak and nameOnlyRefusal), applied
// here before anything is sent
const COORDINATE = /-?\d{1,3}\.\d{3,}\s*[,;/\s]\s*-?\d{1,3}\.\d{3,}|\d{1,3}\s*°|-?\d{1,2}\.\d{4,}/;
const MAP_LINK = /google\.[a-z.]+\/maps|maps\.google|goo\.gl\/maps|maps\.app\.goo\.gl|openstreetmap\.org|\bosm\.org|bing\.com\/maps|maps\.apple\.com|waze\.com|mapillary|street\s*view|streetview|\bgeo:|[?&](ll|q|mlat|mlon|query|center|cbll|viewpoint)=-?\d/i;
const POINT_KEYS = new Set(["location", "tiles", "point", "lat", "lon", "latitude", "longitude", "lng", "match_point", "coordinates"]);

export const sourceOfRef = (ref) => String(ref).split(":")[1] ?? "";
export const sourceOfBatch = (id) => String(id).split(":")[0] ?? "";

function walk(value, path, visit) {
  visit(value, path);
  if (Array.isArray(value)) value.forEach((item, i) => walk(item, `${path}[${i}]`, visit));
  else if (value && typeof value === "object") for (const [k, item] of Object.entries(value)) walk(item, `${path}.${k}`, visit);
}

// every reason a card whose coordinates are withheld is refused, by path (no values)
export function withheldProblems(card, where) {
  const out = [];
  if (!card || card.kind !== "name_only") out.push(`${where}: a card whose coordinates are withheld must be name-only`);
  walk(card, where, (value, path) => {
    const key = path.split(".").pop();
    if (POINT_KEYS.has(key)) out.push(`${path}: a card whose coordinates are withheld carries a position field`);
    if (typeof value === "string" && COORDINATE.test(value)) out.push(`${path}: a coordinate`);
    if (typeof value === "string" && MAP_LINK.test(value)) out.push(`${path}: a map link`);
  });
  return out;
}

const isBool = (v) => typeof v === "boolean";

// every problem in an import file, by batch id and path; values withheld.
// allow: the batch ids that may load (null: synthetic fx- batches only)
export function checkImport(payload, allow = null) {
  const problems = [];
  if (!payload || payload.schema !== SCHEMA || !Array.isArray(payload.batches)) return [`not a ${SCHEMA} file`];
  const seen = new Set();
  for (const [i, entry] of payload.batches.entries()) {
    const b = entry?.batch ?? {};
    const at = b.batch_id ? String(b.batch_id) : `batch ${i + 1}`;
    for (const k of META_KEYS) if (!(k in b)) problems.push(`${at}: the batch lacks ${k}`);
    if (seen.has(b.batch_id)) problems.push(`${at}: named twice`);
    seen.add(b.batch_id);
    if (allow ? !allow.has(b.batch_id) : !SYNTHETIC.test(String(b.batch_id))) problems.push(`${at}: not on the deploy-time allow-list`);
    if (b.source_id !== sourceOfBatch(b.batch_id)) problems.push(`${at}: the source id differs from the batch id's`);
    const policy = b.policy ?? {};
    if (!BATCH_FLAGS.every((f) => isBool(policy[f])) || typeof policy.licence_status !== "string") problems.push(`${at}: the policy is incomplete`);
    if (policy.licence_status !== b.licence?.status) problems.push(`${at}: the policy's licence status differs from the batch's`);
    if (b.screen_code?.dirty !== false || typeof b.screen_code?.commit !== "string") problems.push(`${at}: the screen code is not a clean commit`);
    if (!["local", "preview"].includes(b.review_location)) problems.push(`${at}: the review location is neither local nor preview`);
    const cards = Array.isArray(entry?.cards) ? entry.cards : [];
    if (cards.length !== b.card_count) problems.push(`${at}: ${cards.length} cards where the batch says ${b.card_count}`);
    cards.forEach((c, k) => {
      const where = `${at} card ${k + 1}`;
      for (const key of CARD_KEYS) if (!(key in (c ?? {}))) problems.push(`${where}: lacks ${key}`);
      if (c?.seq !== k + 1) problems.push(`${where}: out of order`);
      if (sourceOfRef(c?.candidate_ref) !== b.source_id) problems.push(`${where}: a card of another source`);
      const cp = c?.policy ?? {};
      if (!CARD_FLAGS.every((f) => isBool(cp[f]))) problems.push(`${where}: the card's policy is incomplete`);
      const withheld = policy.coordinates_withheld === true || cp.coordinates_withheld === true;
      if (policy.coordinates_withheld === true && cp.coordinates_withheld !== true) problems.push(`${where}: the batch withholds coordinates and the card does not`);
      if (withheld) problems.push(...withheldProblems(c?.card, `${where}.card`));
      else if (c?.card?.kind !== "standard") problems.push(`${where}: only a card whose coordinates are withheld is name-only`);
      if (c?.release_on_yes && !(policy.release_allowed === true && cp.release_allowed === true)) problems.push(`${where}: a release where the policy allows none`);
      try {
        if (objectHash(c.card) !== c.preview_card_digest) problems.push(`${where}: the card digest does not match the card`);
      } catch {
        problems.push(`${where}: the card cannot be hashed`);
      }
    });
    try {
      if (objectHash(cards.map((c) => c.preview_card_digest)) !== b.import_digest) problems.push(`${at}: the import digest does not match the cards`);
    } catch {
      problems.push(`${at}: the import digest cannot be computed`);
    }
  }
  return [...new Set(problems)];
}

// the deploy-time allow-list: POW_BATCH_REVIEW_ALLOW, comma-separated batch ids (null when unset)
export function allowList(env = process.env) {
  const raw = env.POW_BATCH_REVIEW_ALLOW;
  if (!raw || !raw.trim()) return null;
  return new Set(raw.split(",").map((s) => s.trim()).filter(Boolean));
}

const pick = (value, keys) => Object.fromEntries(keys.filter((k) => k in value).map((k) => [k, value[k]]));

// the planned calls: each batch's cards in pages, the last page final
export function planCalls(payload) {
  const calls = [];
  for (const entry of payload.batches) {
    const batch = pick(entry.batch, META_KEYS);
    const base = Buffer.byteLength(JSON.stringify({ batch, cards: [], final: false }));
    let page = [];
    let bytes = base;
    const flush = (final) => {
      calls.push({ path: IMPORT_PATH, args: { batch, cards: page, final } });
      page = [];
      bytes = base;
    };
    for (const c of entry.cards) {
      const card = pick(c, CARD_KEYS);
      const size = Buffer.byteLength(JSON.stringify(card)) + 1;
      if (base + size > PAGE_BYTES) throw new Error(`batch import: one card of ${batch.batch_id} (seq ${card.seq}) is larger than a page`);
      if (page.length >= PAGE_CARDS || bytes + size > PAGE_BYTES) flush(false);
      page.push(card);
      bytes += size;
    }
    flush(true);
  }
  return calls;
}

// a path the import may read: outside this repository, or the kit's synthetic fixture
export function checkPath(path, repo = REPO) {
  if (!path) throw new Error("batch import: give the import file with --file PATH; nothing was run");
  if (!existsSync(path)) throw new Error("batch import: the file given does not exist; nothing was run");
  const real = realpathSync(resolve(path));
  const rel = relative(realpathSync(repo), real);
  const outside = rel === ".." || rel.startsWith(`..${sep}`) || isAbsolute(rel);
  if (outside) return { real, synthetic: false };
  const fixture = relative(realpathSync(repo), FIXTURE_DIR);
  if (rel.startsWith(fixture + sep)) return { real, synthetic: true };
  throw new Error("batch import: the file lies inside this repository and is not the kit's synthetic fixture; real data is read from the private store only; nothing was run");
}

// the calls that load the file, after every check; throws listing the problems.
// each call: { path: "batchReview:importBatch", args: { batch, cards (at most
// 100), final } }, its arguments at most 120 KB
export async function planImport(dataPath, { allow = allowList() } = {}) {
  const { real, synthetic } = checkPath(dataPath);
  const payload = JSON.parse(readFileSync(real, "utf8"));
  const problems = checkImport(payload, allow);
  if (synthetic && payload.batches?.some((b) => !SYNTHETIC.test(String(b?.batch?.batch_id ?? "")))) problems.push("the kit's fixture holds a batch that is not synthetic (fx-)");
  if (problems.length) throw new Error(`batch import: refused before any call was planned (${problems.length} problem(s); values withheld)\n${problems.slice(0, 60).map((p) => `  ${p}`).join("\n")}`);
  return planCalls(payload);
}

// what the calls carry: batch ids and counts only
export function summarise(calls) {
  const by = new Map();
  for (const c of calls) by.set(c.args.batch.batch_id, (by.get(c.args.batch.batch_id) ?? 0) + c.args.cards.length);
  return [...by].map(([id, n]) => `${id}: ${n} card(s)`);
}

async function runOnKit(argv) {
  const flag = (name) => {
    const i = argv.indexOf(name);
    return i >= 0 ? argv[i + 1] : undefined;
  };
  if (argv.some((a) => a === "--prod" || a.startsWith("--deployment") || a === "--preview-name")) {
    throw new Error("batch import: this entry loads the kit's loopback backend only; the hosted preview is loaded by tools/portal-kit/preview/import.mjs");
  }
  const calls = await planImport(flag("--file"));
  for (const line of summarise(calls)) console.log(`batch import: planned ${line}`);
  if (argv.includes("--dry-run")) {
    console.log(`batch import: dry run: ${calls.length} call(s) planned; none was sent`);
    return;
  }
  const { OVERLAY, assertOverlayLocal, convexEnv } = await import(pathToFileURL(join(REPO, "tools", "portal-kit", "lib", "backend.mjs")).href);
  assertOverlayLocal();
  const cli = join(OVERLAY, "node_modules", ".bin", "convex");
  if (!existsSync(cli)) throw new Error("batch import: the kit's backend is not prepared (run tools/portal-kit/run.mjs up first)");
  let sent = 0;
  for (const call of calls) {
    const run = spawnSync(cli, ["run", call.path, JSON.stringify(call.args)], { cwd: OVERLAY, env: convexEnv(), encoding: "utf8", maxBuffer: 16 * 1024 * 1024 });
    if (run.status !== 0) throw new Error(`batch import: call ${sent + 1} of ${calls.length} was refused by the kit backend; stopped\n${String(run.stderr).split("\n").filter((l) => /Error|refused/.test(l)).slice(0, 5).join("\n")}`);
    sent += 1;
  }
  console.log(`batch import: ${sent} call(s) sent to the kit's loopback backend`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    await runOnKit(process.argv.slice(2));
  } catch (error) {
    console.error(String(error.message || error));
    process.exit(1);
  }
}
