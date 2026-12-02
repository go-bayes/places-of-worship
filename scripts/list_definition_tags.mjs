#!/usr/bin/env node
// list the dated tags in the operational definition: every "(ruling,
// YYYY-MM-DD)", "(proposed, YYYY-MM-DD)" and their variants, with the
// sentence each one closes, its section and a checksum of that sentence.
// the ruling register (docs/ruling-register.json) is built from this list
// and checked against it by scripts/check_ruling_register.mjs.
//
//   node scripts/list_definition_tags.mjs                       the working tree's text
//   node scripts/list_definition_tags.mjs --commit <sha>        the text at a pinned commit
//   node scripts/list_definition_tags.mjs --file <path>         any copy of the text
//   add --json for the full list as json; the default prints a summary and
//   one line per tag
//
// a tag is ruled when its status word is ruling, rulings, example ruling or
// recorded, and proposed when it is proposed. the list records the tags as
// they stand; it decides nothing.

import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
export const DEFINITION_PATH = "docs/operational-definition.md";

const RULED_WORDS = new Set(["ruling", "rulings", "example ruling", "recorded"]);
const STATUS_WORD = /^(example ruling|rulings|ruling|recorded|proposed)\b/i;
const ISO_DATE = /\b(\d{4}-\d{2}-\d{2})\b/g;
// a sentence does not end after these short forms
const ABBREVIATIONS = new Set(["e.g", "i.e", "eg", "ie", "st", "mr", "mrs", "ms", "dr", "c", "ca", "p", "pp", "cf", "vs", "al", "no", "fr", "rev", "vol", "ed", "eds", "approx"]);

export function sha256Hex(text) {
  return createHash("sha256").update(text, "utf8").digest("hex");
}

export function normaliseText(text) {
  return text.normalize("NFC").replace(/\s+/g, " ").trim();
}

// "Current version: 0.1.7." in the text's opening lines
export function definitionVersion(text) {
  const match = /^Current version:\s*([0-9]+(?:\.[0-9]+)+)/m.exec(text);
  return match ? match[1] : null;
}

function stripListMarker(line) {
  return line.replace(/^\s*(?:[-*+]|\d+\.)\s+/, "");
}

function plainWords(sentence) {
  return sentence.replace(/[*_\x60]/g, "").split(/\s+/).filter(Boolean);
}

export function firstWords(sentence, count = 8) {
  return plainWords(sentence).slice(0, count).join(" ");
}

// split one paragraph into sentences, never inside parentheses or brackets
export function splitSentences(paragraph) {
  const out = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < paragraph.length; i += 1) {
    const ch = paragraph[i];
    if (ch === "(" || ch === "[") depth += 1;
    else if ((ch === ")" || ch === "]") && depth > 0) depth -= 1;
    else if (depth === 0 && (ch === "." || ch === "!" || ch === "?")) {
      let j = i + 1;
      while (j < paragraph.length && /["'”’*_]/.test(paragraph[j])) j += 1;
      if (j >= paragraph.length) continue;
      if (!/\s/.test(paragraph[j])) continue;
      let k = j;
      while (k < paragraph.length && /\s/.test(paragraph[k])) k += 1;
      if (k >= paragraph.length) continue;
      if (!/[A-Z0-9"'“‘*_([À-ɏĀ-ſ]/.test(paragraph[k])) continue;
      if (ch === ".") {
        const before = paragraph.slice(start, i).match(/([A-Za-z.]+)$/);
        const token = before ? before[1].toLowerCase() : "";
        if (ABBREVIATIONS.has(token) || /^[a-z]$/.test(token)) continue;
      }
      out.push(paragraph.slice(start, j).trim());
      start = k;
      i = k - 1;
    }
  }
  const tail = paragraph.slice(start).trim();
  if (tail) out.push(tail);
  return out;
}

// the tags inside one sentence, in order: parenthetical tags whose last
// clause starts with a status word and carries a date, and the bare form
// "proposed (YYYY-MM-DD)"
export function tagsInSentence(sentence) {
  const found = [];
  const paren = /\(([^()]*)\)/g;
  let m;
  while ((m = paren.exec(sentence)) !== null) {
    const inner = m[1];
    const clauses = inner.split(";").map((c) => c.trim());
    const last = clauses[clauses.length - 1];
    const word = STATUS_WORD.exec(last);
    const dates = [...last.matchAll(ISO_DATE)].map((d) => d[1]);
    if (word && dates.length > 0) {
      found.push({ index: m.index, tag: inner.trim(), word: word[1].toLowerCase(), dates });
      continue;
    }
    // bare form: the status word sits just before a parenthesised date
    const bare = /\b(proposed|recorded)\s*$/i.exec(sentence.slice(0, m.index));
    const bareDates = [...inner.matchAll(ISO_DATE)].map((d) => d[1]);
    if (bare && bareDates.length > 0 && /^[\d\s,-]+(?:and[\d\s,-]+)?$/.test(inner.trim())) {
      found.push({ index: m.index, tag: bare[1].toLowerCase() + " (" + inner.trim() + ")", word: bare[1].toLowerCase(), dates: bareDates });
    }
  }
  return found;
}

export function tagStatus(word) {
  return RULED_WORDS.has(word) ? "ruled" : "proposed";
}

// every tag in the text, in document order
export function listDefinitionTags(text) {
  const lines = text.split("\n");
  const tags = [];
  let section = "";
  let inFence = false;
  lines.forEach((raw, lineIndex) => {
    if (/^\s*\x60\x60\x60/.test(raw)) inFence = !inFence;
    if (inFence) return;
    const heading = /^(#{1,6})\s+(.*)$/.exec(raw);
    if (heading) {
      section = heading[2].replace(/[*_\x60]/g, "").trim();
      return;
    }
    if (!raw.trim()) return;
    const paragraph = stripListMarker(raw);
    for (const sentence of splitSentences(paragraph)) {
      const inSentence = tagsInSentence(sentence);
      inSentence.forEach((t, ordinal) => {
        const dates = [...t.dates].sort();
        tags.push({
          line: lineIndex + 1,
          section,
          status: tagStatus(t.word),
          word: t.word,
          date: dates[dates.length - 1],
          dates,
          tag: t.tag,
          ordinal,
          first_words: firstWords(sentence),
          sentence: normaliseText(sentence),
          text_sha256: sha256Hex(normaliseText(sentence)),
        });
      });
    }
  });
  return tags;
}

export function summariseTags(text, tags = listDefinitionTags(text)) {
  const proposed = tags.filter((t) => t.status === "proposed");
  // the literal form, including "(see ...; proposed, date)"
  const literalTag = /[(;]\s*proposed, \d{4}-\d{2}-\d{2}\)/g;
  const literal = text.match(literalTag) ?? [];
  const latest = tags.reduce((max, t) => (t.date > max ? t.date : max), "");
  return {
    definition_version: definitionVersion(text),
    definition_sha256: sha256Hex(text),
    latest_tag_date: latest || null,
    tag_count: tags.length,
    ruled_count: tags.length - proposed.length,
    proposed_count: proposed.length,
    proposed_lines: [...new Set(proposed.map((t) => t.line))],
    literal_proposed_occurrences: literal.length,
    literal_proposed_lines: text.split("\n").flatMap((l, i) => (l.match(literalTag) ? [i + 1] : [])),
  };
}

export function readDefinition({ commit, file, path = DEFINITION_PATH } = {}) {
  if (file) return readFileSync(file, "utf8");
  if (commit) return execFileSync("git", ["show", commit + ":" + path], { cwd: ROOT, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  return readFileSync(join(ROOT, path), "utf8");
}

function argValue(argv, name) {
  const i = argv.indexOf(name);
  return i >= 0 ? argv[i + 1] : undefined;
}

function main(argv) {
  const text = readDefinition({ commit: argValue(argv, "--commit"), file: argValue(argv, "--file"), path: argValue(argv, "--path") ?? DEFINITION_PATH });
  const tags = listDefinitionTags(text);
  const summary = summariseTags(text, tags);
  if (argv.includes("--json")) {
    process.stdout.write(JSON.stringify({ summary, tags }, null, 2) + "\n");
    return;
  }
  console.log("definition " + summary.definition_version + ", sha256 " + summary.definition_sha256);
  console.log(summary.tag_count + " tags: " + summary.ruled_count + " ruled, " + summary.proposed_count + " proposed; latest " + summary.latest_tag_date);
  console.log("\"proposed, date)\" appears " + summary.literal_proposed_occurrences + " times, on lines " + summary.literal_proposed_lines.join(", "));
  for (const t of tags) {
    console.log(String(t.line).padStart(4) + "  " + t.status.padEnd(8) + " " + t.date + "  " + t.section + " | " + t.first_words);
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main(process.argv.slice(2));
