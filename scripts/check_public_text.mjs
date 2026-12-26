#!/usr/bin/env node
// published-text check.
//
// data products and region pages are public: they state what a source is, its licence and the
// attribution it requires, and how a figure was made. They must not carry the project's internal
// process wording: licence deliberation, internal rulings and approvals, outstanding requests to
// providers, task numbers or agent working notes. The patterns live in
// scripts/public-text-markers.json, which the area-summary builders' guard
// (scripts/lib/public_text_guard.R) also reads, so a rebuild cannot restore what this check refuses.
//
// usage, from the repository root:
//   node scripts/check_public_text.mjs              every tracked file in scope
//   node scripts/check_public_text.mjs apps/regions/sc   only tracked files under the given prefixes
// exits 1 and lists path, line and rule for each finding.

import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

export const MARKERS_FILE = "scripts/public-text-markers.json";

export function loadMarkers(raw) {
  const cfg = JSON.parse(raw);
  return {
    scope: new RegExp(cfg.scope),
    markers: cfg.markers.map((m) => ({ name: m.name, re: new RegExp(m.pattern, "g" + (m.flags || "")) })),
  };
}

// a phrase can wrap onto the next line (a code comment or a wrapped paragraph), so each line is
// also read joined to the next, with that line's indent and comment marker dropped
const CONTINUATION = /^\s*(?:\/\/+|\*|#|<!--)?\s*/;

// escaped line breaks and tabs read as spaces, and any run of white space as one space, as the
// builder guards read decoded values; reported columns are positions in the normalised line
export function normaliseSpace(line) {
  return line.replace(/\\[nrt]/g, " ").replace(/\s+/g, " ");
}

export function scanText(text, markers) {
  const findings = [];
  const lines = text.split(/\r?\n/);
  for (let i = 0; i < lines.length; i += 1) {
    const next = i + 1 < lines.length ? lines[i + 1].replace(CONTINUATION, "") : "";
    // both readings of the line are made once and read by every marker: a data
    // product can be one line of several megabytes.
    // inside a JSON or CSV string a line break is written as an escape; read it as a space
    const line = normaliseSpace(lines[i]);
    const joined = next ? normaliseSpace(lines[i] + " " + next) : "";
    for (const marker of markers) {
      marker.re.lastIndex = 0;
      let m = marker.re.exec(line);
      if (!m && next) {
        marker.re.lastIndex = 0;
        const j = marker.re.exec(joined);
        // a match wholly inside the next line is reported on that line
        if (j && j.index < line.length) m = j;
      }
      if (m) findings.push({ line: i + 1, column: m.index + 1, rule: marker.name, match: m[0] });
    }
  }
  return findings;
}

export function inScope(path, scope, prefixes = []) {
  if (!scope.test(path)) return false;
  return prefixes.length === 0 || prefixes.some((p) => path === p || path.startsWith(p.replace(/\/?$/, "/")));
}

// a file stored with Git LFS is checked out as a short pointer unless its payload was fetched; the
// pointer carries no published text, so such a file is listed as not checked rather than passed
export const LFS_POINTER = /^version https:\/\/git-lfs\.github\.com\/spec\/v1\r?\n/;

function main(argv) {
  const { scope, markers } = loadMarkers(readFileSync(MARKERS_FILE, "utf8"));
  const tracked = execFileSync("git", ["ls-files", "-z"], { maxBuffer: 2 ** 31 - 1 }).toString("utf8").split("\0").filter(Boolean);
  let files = 0;
  let count = 0;
  const unchecked = [];
  for (const path of tracked) {
    if (!inScope(path, scope, argv)) continue;
    const text = readFileSync(path, "utf8");
    if (LFS_POINTER.test(text)) {
      unchecked.push(path);
      continue;
    }
    files += 1;
    for (const f of scanText(text, markers)) {
      count += 1;
      console.log(`${path}:${f.line}:${f.column}: ${f.rule}: ${f.match}`);
    }
  }
  for (const path of unchecked) console.log(`${path}: not checked (Git LFS pointer; fetch the payload with git lfs pull to check it)`);
  if (count > 0) {
    console.error(`published-text check: ${count} finding(s) in ${files} file(s) checked`);
    process.exit(1);
  }
  console.log(`published-text check: ${files} file(s) checked, no internal process wording` + (unchecked.length ? `; ${unchecked.length} Git LFS payload(s) not checked` : ""));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main(process.argv.slice(2));
