#!/usr/bin/env node
// public information boundary check.
//
// scans every tracked text file (contents and path), and optionally a range of
// commit messages and a branch name, for private information that must not
// reach this public repository: absolute home paths, home-relative paths,
// cloud bucket URLs, email addresses outside the allow-list and private key
// headers. project-specific patterns (machine names, private repository and
// bucket names, and the like) come from the PUBLIC_BOUNDARY_PATTERNS
// environment variable, one regular expression per line, because a committed
// list would itself disclose them. lines that are blank or start with # are
// skipped; a leading (?i) makes a pattern case-insensitive.
//
// findings name the file and line and the rule, never the matched text, so a
// public CI log does not repeat what it found. pass --show to print the match
// locally.
//
// usage:
//   node scripts/check_public_boundary.mjs [--show] [--require-private] [--commits <range>] [--branch <name>]
// --require-private fails when PUBLIC_BOUNDARY_PATTERNS is empty (CI passes it).
// --branch-from-event reads the pull request's branch name from GITHUB_EVENT_PATH.
// --rev <commit> scans that commit's blobs directly instead of the working tree (CI).
// the script scans the repository of the current working directory, so CI can run a
// trusted copy of it against a pull request's tree as data.
//   node scripts/check_public_boundary.mjs --patterns-file <file>   (local use, outside the repository)

import { execFileSync } from "node:child_process";
import { lstatSync, readFileSync, readlinkSync } from "node:fs";
import { fileURLToPath } from "node:url";

// placeholder account names used in documentation and test fixtures
const PLACEHOLDER_USERS = ["someone", "operator", "user", "runner", "example", "name", "you", "me"];

// public addresses: organisations' published contacts, licence notices and fixtures
const ALLOWED_EMAIL_DOMAINS = [
  "example.org", "example.com", "example.net", "example.church", "service.local",
  "religionmap.org", "places-of-worship.pages.dev", "users.noreply.github.com", "anthropic.com",
];
const ALLOWED_EMAILS = new Set([
  "nhgis@umn.edu", "ipums@umn.edu", "ceo@nbs.gov.sc", "nso@gov.mt", "info.stats@ab.gov.ag",
  "information@heritage.org.nz", "info@heritage.org.nz", "support@thearda.com", "sales@brill.com",
  "cor-intellectualproperty@churchofjesuschrist.org", "ivan@sanchezortega.es", "info@stpatricks.org.nz",
]);
// third-party data and vendored code: their contents are published by their sources
const EMAIL_EXEMPT_PATHS = [
  /^data\//, /\.geojson$/, /^docs\/archive\/review_queues\//, /(^|\/)vendor\//, /^archive\//,
  /THIRD-PARTY-NOTICES/, /(^|\/)LICEN[CS]E(\.md|\.txt)?$/,
];

export function allowedEmail(address, path = null) {
  if (path && EMAIL_EXEMPT_PATHS.some((re) => re.test(path))) return true;
  const lower = address.toLowerCase();
  if (ALLOWED_EMAILS.has(lower)) return true;
  const domain = lower.slice(lower.lastIndexOf("@") + 1);
  if (/\.(?:local|test|invalid|example)$/.test(domain)) return true;
  return ALLOWED_EMAIL_DOMAINS.some((d) => domain === d || domain.endsWith("." + d));
}

export const BUILT_IN = [
  {
    name: "absolute home path",
    re: new RegExp(`(?<![\\w.])/(?:Users|home)/(?!(?:${PLACEHOLDER_USERS.join("|")})/)[A-Za-z][\\w.-]*/`, "g"),
  },
  { name: "home-relative path", re: /(?<![\w.~$/\\-])~\/[A-Za-z.][\w.-]*/g },
  { name: "bucket URL", re: /\b(?:gs|s3):\/\/(?!(?:example-[\w-]+|overturemaps-[\w-]+)\b)[a-z0-9][a-z0-9._-]*/g },
  {
    name: "email address",
    re: /(?<![\w.%+-])[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}\b/g,
    allow: allowedEmail,
  },
  { name: "private key", re: /-----BEGIN (?:[A-Z0-9]+ )*PRIVATE KEY(?: BLOCK)?-----/g },
];

// agent working branches carry an agent's name; public branch names describe the change
const AGENT_BRANCH = /^(?:codex|claude|agent|gpt|opus|sonnet|fable)[/-]/i;

export function parsePatterns(raw) {
  const out = [];
  (raw || "").split(/\r?\n/).forEach((line, index) => {
    let source = line.trim();
    if (!source || source.startsWith("#")) return;
    let flags = "g";
    if (source.startsWith("(?i)")) {
      source = source.slice(4);
      flags += "i";
    }
    out.push({ name: `private pattern on line ${index + 1}`, re: new RegExp(source, flags) });
  });
  return out;
}

export function scanText(text, rules, path = null) {
  const findings = [];
  const lines = text.split(/\r?\n/);
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    for (const rule of rules) {
      rule.re.lastIndex = 0;
      let m;
      while ((m = rule.re.exec(line)) !== null) {
        if (m[0] === "") {
          rule.re.lastIndex += 1;
          continue;
        }
        if (rule.allow && rule.allow(m[0], path)) continue;
        findings.push({ line: i + 1, column: m.index + 1, rule: rule.name, match: m[0] });
        break;
      }
    }
  }
  return findings;
}

function git(args, cwd) {
  return execFileSync("git", args, { cwd, encoding: "utf8", maxBuffer: 1 << 30 });
}

export function scanRepository(root, rules) {
  const findings = [];
  const files = git(["ls-files", "-z"], root).split("\0").filter(Boolean);
  for (const [index, tracked] of files.entries()) {
    const path = tracked;
    // a path that itself matches is named by its position in git ls-files, so the log does not repeat it
    const pathFindings = scanText(path, rules, path);
    const label = pathFindings.length ? `tracked file #${index + 1} (git ls-files order)` : path;
    for (const f of pathFindings) findings.push({ ...f, where: `path of ${label}`, match: path });
    let buf;
    try {
      const full = `${root}/${path}`;
      // a symlink is scanned as its target text and never followed
      buf = lstatSync(full).isSymbolicLink() ? Buffer.from(readlinkSync(full)) : readFileSync(full);
    } catch {
      continue; // a tracked file deleted in the working tree, or a submodule
    }
    if (buf.subarray(0, 8000).includes(0)) continue; // binary
    for (const f of scanText(buf.toString("utf8"), rules, path)) findings.push({ ...f, where: `${label}:${f.line}` });
  }
  return findings;
}

// scan the blobs of a commit directly, without a checkout: symlinks are scanned as their target
// text, and nothing in the tree is followed or executed
export function scanRevision(root, rev, rules) {
  const findings = [];
  const entries = execFileSync("git", ["ls-tree", "-r", "-z", "--full-tree", rev], { cwd: root, maxBuffer: 1 << 30 })
    .toString("utf8").split("\0").filter(Boolean)
    .map((line) => {
      const tab = line.indexOf("\t");
      const [mode, type, oid] = line.slice(0, tab).split(" ");
      return { mode, type, oid, path: line.slice(tab + 1) };
    })
    .filter((e) => e.type === "blob");
  const batch = execFileSync("git", ["cat-file", "--batch"], {
    cwd: root, input: entries.map((e) => e.oid).join("\n") + "\n", maxBuffer: 2 ** 31 - 1,
  });
  let offset = 0;
  entries.forEach((entry, index) => {
    const nl = batch.indexOf(10, offset);
    const size = Number(batch.subarray(offset, nl).toString("utf8").split(" ")[2]);
    const buf = batch.subarray(nl + 1, nl + 1 + size);
    offset = nl + 1 + size + 1;
    const pathFindings = scanText(entry.path, rules, entry.path);
    const label = pathFindings.length ? `tracked file #${index + 1} (git ls-tree order)` : entry.path;
    for (const f of pathFindings) findings.push({ ...f, where: `path of ${label}`, match: entry.path });
    if (buf.subarray(0, 8000).includes(0)) return; // binary
    for (const f of scanText(buf.toString("utf8"), rules, entry.path)) findings.push({ ...f, where: `${label}:${f.line}` });
  });
  return findings;
}

export function scanCommits(root, range, rules) {
  const findings = [];
  const out = git(["log", "--format=%H%x1f%B%x1e", range], root);
  for (const record of out.split("\x1e")) {
    const [sha, message] = record.replace(/^\s+/, "").split("\x1f");
    if (!sha || message === undefined) continue;
    for (const f of scanText(message, rules)) {
      findings.push({ ...f, where: `commit ${sha.slice(0, 12)} message line ${f.line}` });
    }
  }
  return findings;
}

export function scanBranch(name, rules) {
  const findings = scanText(name, rules).map((f) => ({ ...f, where: "branch name" }));
  if (AGENT_BRANCH.test(name)) findings.push({ where: "branch name", rule: "agent branch name", match: name });
  return findings;
}

function main(argv) {
  const args = { show: false, commits: null, branch: null, patternsFile: null, requirePrivate: false, branchFromEvent: false, rev: null };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === "--show") args.show = true;
    else if (a === "--commits") args.commits = argv[++i];
    else if (a === "--branch") args.branch = argv[++i];
    else if (a === "--patterns-file") args.patternsFile = argv[++i];
    else if (a === "--require-private") args.requirePrivate = true;
    else if (a === "--branch-from-event") args.branchFromEvent = true;
    else if (a === "--rev") args.rev = argv[++i];
    else {
      console.error(`unknown argument: ${a}`);
      return 2;
    }
  }
  const root = git(["rev-parse", "--show-toplevel"], process.cwd()).trim();
  let raw = process.env.PUBLIC_BOUNDARY_PATTERNS || "";
  if (args.patternsFile) raw += "\n" + readFileSync(args.patternsFile, "utf8");
  let privateRules;
  try {
    privateRules = parsePatterns(raw);
  } catch {
    // the message would quote the pattern, which is private
    console.error("a private pattern is not a valid regular expression");
    return 2;
  }
  if (!privateRules.length) {
    if (args.requirePrivate) {
      console.error("PUBLIC_BOUNDARY_PATTERNS is not set: the private patterns are required here (--require-private)");
      return 2;
    }
    console.log("::warning::PUBLIC_BOUNDARY_PATTERNS is not set; only the built-in patterns are checked");
  }
  const rules = [...BUILT_IN, ...privateRules];
  const findings = args.rev ? scanRevision(root, args.rev, rules) : scanRepository(root, rules);
  if (args.commits) findings.push(...scanCommits(root, args.commits, rules));
  if (args.branchFromEvent && process.env.GITHUB_EVENT_PATH) {
    // read inside the script, so the branch name never passes through a logged step environment
    const event = JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH, "utf8"));
    args.branch = event.pull_request?.head?.ref || null;
  }
  if (args.branch) findings.push(...scanBranch(args.branch, rules));
  for (const f of findings) {
    console.log(`${f.where}: ${f.rule}${args.show ? " (" + f.match + ")" : ""}`);
  }
  if (findings.length) {
    console.error(`public boundary: ${findings.length} finding(s); see AGENTS.md, Public Information Boundary`);
    return 1;
  }
  console.log(`public boundary: clean (${rules.length} patterns, ${privateRules.length} private)`);
  return 0;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  process.exitCode = main(process.argv.slice(2));
}
