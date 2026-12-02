#!/usr/bin/env node
// keep docs/ruling-register.json in step with the dated tags in the
// operational definition, and generate the two copies the code reads:
// convex/lib/rulingRegister.generated.ts and
// apps/regions/nz/js/ruling-register.generated.js.
//
//   node scripts/check_ruling_register.mjs --check [--base <ref>]
//       fail when a tag in the definition has no entry, when an id in the
//       register at <ref> is missing or has changed its date or status, or
//       when a generated file or the definition stamp is stale; warn when a
//       sentence's checksum differs from its entry (a copy edit: the id
//       survives) or when an entry matches no tag
//   node scripts/check_ruling_register.mjs --write [--append-missing]
//       refresh the definition stamp and the generated files; with
//       --append-missing, also append an entry for each unmatched tag
//   node scripts/check_ruling_register.mjs --seed --definition-commit <sha>
//       create the register from the text at a pinned commit (once)
//
// --definition-commit <sha> reads the definition from a commit instead of
// the working tree. the register is append-only: entries are added, never
// removed, and an entry's id, date and status never change. the register
// records the tags as they stand; it decides nothing.

import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { DEFINITION_PATH, ROOT, definitionVersion, listDefinitionTags, readDefinition, sha256Hex } from "./list_definition_tags.mjs";

export const REGISTER_PATH = "docs/ruling-register.json";
export const GENERATED_TS = "convex/lib/rulingRegister.generated.ts";
export const GENERATED_JS = "apps/regions/nz/js/ruling-register.generated.js";
export const REGISTER_CONTRACT = "pow-ruling-register.v1";
const ID_PATTERN = /^R-(\d{4}-\d{2}-\d{2})-(\d{2,})$/;
const STATUSES = new Set(["ruled", "proposed"]);

function versionParts(version) {
  return String(version).split(".").map(Number);
}

export function compareVersions(a, b) {
  const pa = versionParts(a);
  const pb = versionParts(b);
  for (let i = 0; i < Math.max(pa.length, pb.length); i += 1) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d !== 0) return Math.sign(d);
  }
  return 0;
}

export function nextRulingId(entries, date) {
  let max = 0;
  for (const e of entries) {
    const m = ID_PATTERN.exec(e.ruling_id);
    if (m && m[1] === date) max = Math.max(max, Number(m[2]));
  }
  return "R-" + date + "-" + String(max + 1).padStart(2, "0");
}

export function entryForTag(tag, entries) {
  return {
    ruling_id: nextRulingId(entries, tag.date),
    date: tag.date,
    status: tag.status,
    section: tag.section,
    first_words: tag.first_words,
    ordinal: tag.ordinal,
    tag: tag.tag,
    text_sha256: tag.text_sha256,
  };
}

export function seedRegister(text, seededFromCommit) {
  const tags = listDefinitionTags(text);
  const entries = [];
  for (const tag of tags) entries.push(entryForTag(tag, entries));
  return {
    register_contract: REGISTER_CONTRACT,
    definition: {
      path: DEFINITION_PATH,
      version: definitionVersion(text),
      revision: latestDate(tags),
      sha256: sha256Hex(text),
      ...(seededFromCommit ? { seeded_from_commit: seededFromCommit } : {}),
    },
    entries,
  };
}

function latestDate(tags) {
  return tags.reduce((max, t) => (t.date > max ? t.date : max), "") || null;
}

export function validateRegister(register) {
  const errors = [];
  if (register.register_contract !== REGISTER_CONTRACT) errors.push("register_contract must be " + REGISTER_CONTRACT);
  const d = register.definition ?? {};
  for (const key of ["path", "version", "revision", "sha256"]) {
    if (typeof d[key] !== "string" || !d[key]) errors.push("definition." + key + " is missing");
  }
  if (d.sha256 && !/^[0-9a-f]{64}$/.test(d.sha256)) errors.push("definition.sha256 must be 64 lower-case hex characters");
  if (!Array.isArray(register.entries)) {
    errors.push("entries must be an array");
    return errors;
  }
  const seen = new Set();
  for (const e of register.entries) {
    const m = ID_PATTERN.exec(e.ruling_id ?? "");
    if (!m) errors.push("bad ruling_id " + JSON.stringify(e.ruling_id));
    else if (m[1] !== e.date) errors.push(e.ruling_id + ": the id's date differs from its date " + e.date);
    if (seen.has(e.ruling_id)) errors.push("duplicate ruling_id " + e.ruling_id);
    seen.add(e.ruling_id);
    if (!STATUSES.has(e.status)) errors.push(e.ruling_id + ": status must be ruled or proposed");
    for (const key of ["section", "first_words", "tag"]) {
      if (typeof e[key] !== "string") errors.push(e.ruling_id + ": " + key + " must be a string");
    }
    if (!Number.isInteger(e.ordinal) || e.ordinal < 0) errors.push(e.ruling_id + ": ordinal must be a whole number");
    if (!/^[0-9a-f]{64}$/.test(e.text_sha256 ?? "")) errors.push(e.ruling_id + ": text_sha256 must be 64 lower-case hex characters");
  }
  return errors;
}

function wordSet(text) {
  return new Set(text.toLowerCase().split(/\s+/).filter(Boolean));
}

function overlap(a, b) {
  const sa = wordSet(a);
  const sb = wordSet(b);
  if (sa.size === 0 || sb.size === 0) return 0;
  let common = 0;
  for (const w of sa) if (sb.has(w)) common += 1;
  return common / Math.max(sa.size, sb.size);
}

// pair each tag with an entry: first on section, status, date, ordinal and
// first words; then, for a tag whose opening was copy-edited, the unpaired
// entry in the same section with the same status, date and ordinal whose
// first words overlap most (at least half)
export function matchRegister(entries, tags) {
  const free = new Set(entries.map((_, i) => i));
  const pairs = new Array(tags.length).fill(-1);
  const sameKey = (e, t) => e.section === t.section && e.status === t.status && e.date === t.date && e.ordinal === t.ordinal;
  tags.forEach((t, ti) => {
    for (const ei of free) {
      const e = entries[ei];
      if (sameKey(e, t) && e.first_words === t.first_words) {
        pairs[ti] = ei;
        free.delete(ei);
        return;
      }
    }
  });
  tags.forEach((t, ti) => {
    if (pairs[ti] >= 0) return;
    let best = -1;
    let bestScore = 0.5;
    for (const ei of free) {
      const e = entries[ei];
      if (!sameKey(e, t)) continue;
      const score = overlap(e.first_words, t.first_words);
      if (score >= bestScore) {
        best = ei;
        bestScore = score;
      }
    }
    if (best >= 0) {
      pairs[ti] = best;
      free.delete(best);
    }
  });
  const matched = [];
  const missing = [];
  tags.forEach((t, ti) => {
    if (pairs[ti] < 0) missing.push(t);
    else {
      const e = entries[pairs[ti]];
      matched.push({ entry: e, tag: t, copyEdited: e.text_sha256 !== t.text_sha256 });
    }
  });
  const unmatched = [...free].sort((a, b) => a - b).map((i) => entries[i]);
  return { matched, missing, unmatched };
}

// ids at the base revision must survive with the same date and status
export function removedOrChanged(baseEntries, entries) {
  const now = new Map(entries.map((e) => [e.ruling_id, e]));
  const problems = [];
  for (const b of baseEntries) {
    const e = now.get(b.ruling_id);
    if (!e) problems.push(b.ruling_id + " was removed; the register is append-only");
    else if (e.date !== b.date || e.status !== b.status) problems.push(b.ruling_id + " changed its date or status; add a new entry instead");
  }
  return problems;
}

function publicEntry(e) {
  return { ruling_id: e.ruling_id, date: e.date, status: e.status, section: e.section, first_words: e.first_words };
}

export function stampOf(register) {
  return {
    definition_version: register.definition.version,
    definition_revision: register.definition.revision,
    definition_sha256: register.definition.sha256,
  };
}

const HEADER = "generated by scripts/check_ruling_register.mjs from docs/ruling-register.json; do not edit. regenerate with node scripts/check_ruling_register.mjs --write";

export function renderGeneratedTs(register) {
  const rows = register.entries.map((e) => "  " + JSON.stringify(publicEntry(e)) + ",").join("\n");
  return [
    "// " + HEADER,
    "",
    "export type RulingStatus = \"ruled\" | \"proposed\";",
    "",
    "export type DefinitionStamp = {",
    "  readonly definition_version: string;",
    "  readonly definition_revision: string;",
    "  readonly definition_sha256: string;",
    "};",
    "",
    "export type RulingEntry = {",
    "  readonly ruling_id: string;",
    "  readonly date: string;",
    "  readonly status: RulingStatus;",
    "  readonly section: string;",
    "  readonly first_words: string;",
    "};",
    "",
    "export const DEFINITION_STAMP: DefinitionStamp = Object.freeze(" + JSON.stringify(stampOf(register)) + ");",
    "",
    "export const RULINGS: readonly RulingEntry[] = Object.freeze([",
    rows,
    "] as RulingEntry[]);",
    "",
  ].join("\n");
}

export function renderGeneratedJs(register) {
  const rows = register.entries.map((e) => "        Object.freeze(" + JSON.stringify(publicEntry(e)) + "),").join("\n");
  return [
    "// " + HEADER,
    "// portal copy of convex/lib/rulingRegister.generated.ts; the portal loads it",
    "// through a plain <script> tag",
    "(function () {",
    "    const DEFINITION_STAMP = Object.freeze(" + JSON.stringify(stampOf(register)) + ");",
    "    const RULINGS = Object.freeze([",
    rows,
    "    ]);",
    "    window.PowRulingRegister = Object.freeze({ DEFINITION_STAMP, RULINGS });",
    "})();",
    "",
  ].join("\n");
}

function readRegister() {
  return JSON.parse(readFileSync(join(ROOT, REGISTER_PATH), "utf8"));
}

function writeRegister(register) {
  writeFileSync(join(ROOT, REGISTER_PATH), JSON.stringify(register, null, 2) + "\n");
}

function writeGenerated(register) {
  writeFileSync(join(ROOT, GENERATED_TS), renderGeneratedTs(register));
  writeFileSync(join(ROOT, GENERATED_JS), renderGeneratedJs(register));
}

function readAt(ref, path) {
  try {
    return execFileSync("git", ["show", ref + ":" + path], { cwd: ROOT, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], maxBuffer: 64 * 1024 * 1024 });
  } catch {
    return null;
  }
}

function argValue(argv, name) {
  const i = argv.indexOf(name);
  return i >= 0 ? argv[i + 1] : undefined;
}

// the definition text the register is checked against, or null with a
// reason when the text in the tree predates the register's version
export function definitionFor(register, text) {
  const version = definitionVersion(text);
  if (version === null) return { skip: "the definition text names no version" };
  const cmp = compareVersions(version, register.definition.version);
  if (cmp < 0) return { skip: "the definition in the tree is " + version + " and the register is for " + register.definition.version + "; tag coverage is checked once that text is merged" };
  if (cmp > 0) return { error: "the definition is now " + version + " but the register is for " + register.definition.version + "; extend the register for the new version" };
  return { text };
}

export function checkRegister({ register, text, baseRegister }) {
  const errors = validateRegister(register);
  const warnings = [];
  if (baseRegister) errors.push(...removedOrChanged(baseRegister.entries ?? [], register.entries ?? []));
  const source = definitionFor(register, text);
  let missing = [];
  if (source.error) errors.push(source.error);
  else if (source.skip) warnings.push(source.skip);
  else if (errors.length === 0) {
    const tags = listDefinitionTags(text);
    const result = matchRegister(register.entries, tags);
    missing = result.missing;
    for (const t of result.missing) errors.push("line " + t.line + ": the " + t.status + " tag (" + t.tag + ") in \"" + t.section + "\" has no register entry: " + t.first_words);
    for (const m of result.matched) if (m.copyEdited) warnings.push(m.entry.ruling_id + " (line " + m.tag.line + "): the sentence's checksum differs from the register; a copy edit keeps the id");
    for (const e of result.unmatched) warnings.push(e.ruling_id + " matches no tag in the text; it stays in the register");
    const sha = sha256Hex(text);
    if (sha !== register.definition.sha256) errors.push("the definition text changed (sha256 " + sha.slice(0, 12) + ", register " + register.definition.sha256.slice(0, 12) + "); run node scripts/check_ruling_register.mjs --write");
    const revision = latestDate(tags);
    if (revision !== register.definition.revision) errors.push("the latest tag date is " + revision + " but the register's revision is " + register.definition.revision + "; run node scripts/check_ruling_register.mjs --write");
  }
  return { errors, warnings, missing };
}

function main(argv) {
  const commit = argValue(argv, "--definition-commit");
  if (argv.includes("--seed")) {
    if (existsSync(join(ROOT, REGISTER_PATH)) && !argv.includes("--reseed")) {
      console.error(REGISTER_PATH + " exists; the register is seeded once and then extended by hand or with --write --append-missing");
      process.exit(1);
    }
    const base = argValue(argv, "--base");
    if (argv.includes("--reseed") && base && readAt(base, REGISTER_PATH) !== null) {
      console.error("the register already exists at " + base + "; it cannot be reseeded");
      process.exit(1);
    }
    const text = readDefinition({ commit });
    const register = seedRegister(text, commit);
    writeRegister(register);
    writeGenerated(register);
    console.log("seeded " + register.entries.length + " entries from definition " + register.definition.version);
    return;
  }
  const register = readRegister();
  const text = readDefinition({ commit });
  if (argv.includes("--write")) {
    const source = definitionFor(register, text);
    if (source.text) {
      const tags = listDefinitionTags(text);
      if (argv.includes("--append-missing")) {
        const { missing } = matchRegister(register.entries, tags);
        for (const t of missing) register.entries.push(entryForTag(t, register.entries));
        if (missing.length) console.log("appended " + missing.length + " entries");
      }
      register.definition.sha256 = sha256Hex(text);
      register.definition.revision = latestDate(tags);
      writeRegister(register);
    } else if (source.skip) console.log(source.skip);
    else {
      console.error(source.error);
      process.exit(1);
    }
    writeGenerated(register);
    console.log("wrote " + GENERATED_TS + " and " + GENERATED_JS);
    return;
  }
  const baseRef = argValue(argv, "--base");
  const baseText = baseRef ? readAt(baseRef, REGISTER_PATH) : null;
  const { errors, warnings } = checkRegister({ register, text, baseRegister: baseText ? JSON.parse(baseText) : null });
  for (const file of [[GENERATED_TS, renderGeneratedTs], [GENERATED_JS, renderGeneratedJs]]) {
    const path = join(ROOT, file[0]);
    const current = existsSync(path) ? readFileSync(path, "utf8") : null;
    if (current !== file[1](register)) errors.push(file[0] + " is stale; run node scripts/check_ruling_register.mjs --write");
  }
  for (const w of warnings) console.warn("warning: " + w);
  if (errors.length) {
    for (const e of errors) console.error("error: " + e);
    process.exit(1);
  }
  console.log("ruling register current: " + register.entries.length + " entries, definition " + register.definition.version + " (" + register.definition.revision + ")");
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main(process.argv.slice(2));
