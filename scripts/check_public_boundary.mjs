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
// local findings name the file, line and rule; --show adds the matched text. in CI, --ci
// reduces the output to fixed text and counts, so a public log reveals nothing about what matched.
//
// usage:
//   node scripts/check_public_boundary.mjs [--show] [--ci] [--require-private] [--rev <commit>] [--commits <range>] [--branch <name>]
// --ci prints a fixed summary with counts only (no paths, lines, matches or rule names), for public logs.
// opaque files (binary blobs, submodule links) must be listed in scripts/public-boundary-reviewed-binaries.txt
// by object id and path after a person has reviewed them; their embedded text is scanned as well.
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

function git(args, cwd, input) {
  // git's own messages can quote paths or refs, so they are not passed through to the log
  return execFileSync("git", args, { cwd, input, maxBuffer: 2 ** 31 - 1, stdio: ["pipe", "pipe", "ignore"] });
}

// opaque files (binary blobs and submodule links) cannot be read as text, so each one must be listed,
// by path and object id, in this file once a person has reviewed it; a changed or new one fails
export const REVIEWED_LIST = "scripts/public-boundary-reviewed-binaries.txt";

export function readReviewed(text) {
  const out = new Set();
  for (const line of (text || "").split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const space = trimmed.indexOf(" ");
    out.add(trimmed.slice(0, space) + " " + trimmed.slice(space + 1).trim());
  }
  return out;
}

// read many objects with one cat-file process; each record is framed by its declared size
function readObjects(root, oids) {
  if (!oids.length) return [];
  const batch = git(["cat-file", "--batch"], root, oids.join("\n") + "\n");
  const out = [];
  let offset = 0;
  for (let i = 0; i < oids.length; i += 1) {
    const nl = batch.indexOf(10, offset);
    const header = batch.subarray(offset, nl).toString("utf8").split(" ");
    if (header[1] === "missing") throw new Error("object missing");
    const size = Number(header[2]);
    out.push(batch.subarray(nl + 1, nl + 1 + size));
    offset = nl + 1 + size + 1;
  }
  return out;
}

// every entry of a tree (git ls-tree) or of the index (git ls-files -s): mode, object id, path
function listEntries(root, rev) {
  const raw = rev
    ? git(["ls-tree", "-r", "-z", "--full-tree", rev], root).toString("utf8")
    : git(["ls-files", "-s", "-z"], root).toString("utf8");
  return raw.split("\0").filter(Boolean).map((line) => {
    const tab = line.indexOf("\t");
    const fields = line.slice(0, tab).split(" ");
    // ls-tree: mode type oid; ls-files -s: mode oid stage
    const oid = rev ? fields[2] : fields[1];
    return { mode: fields[0], oid, path: line.slice(tab + 1) };
  });
}

function scanEntries(root, entries, contents, rules, reviewed) {
  const findings = [];
  entries.forEach((entry, index) => {
    const file = index + 1;
    for (const f of scanText(entry.path, rules, entry.path)) findings.push({ ...f, area: "tree", file, part: "path", path: entry.path });
    const buf = contents[index];
    const opaque = buf === null || buf.subarray(0, 8000).includes(0);
    if (opaque && !reviewed.has(entry.oid + " " + entry.path)) {
      findings.push({ area: "tree", file, part: "content", line: 0, rule: "opaque file not reviewed", match: entry.oid, path: entry.path });
    }
    // an opaque file passes only by review of its exact object, so its bytes are not pattern-matched
    // (random bytes would raise false matches); text files are scanned in full
    if (opaque) return;
    for (const f of scanText(buf.toString("utf8"), rules, entry.path)) findings.push({ ...f, area: "tree", file, part: "content", path: entry.path });
  });
  return findings;
}

// the working tree as tracked by the index (local use); symlinks are scanned as their target text
export function scanRepository(root, rules, reviewed) {
  const entries = listEntries(root, null);
  const contents = entries.map((entry) => {
    if (entry.mode === "160000") return null; // submodule link
    const full = root + "/" + entry.path;
    try {
      return lstatSync(full).isSymbolicLink() ? Buffer.from(readlinkSync(full)) : readFileSync(full);
    } catch {
      return Buffer.alloc(0); // deleted in the working tree
    }
  });
  // a working-tree edit to an opaque file changes its object id; hash those few so the review list applies
  entries.forEach((entry, i) => {
    const buf = contents[i];
    if (buf && buf.subarray(0, 8000).includes(0)) {
      entry.oid = git(["hash-object", "--stdin"], root, buf).toString("utf8").trim();
    }
  });
  return scanEntries(root, entries, contents, rules, reviewed);
}

// a commit's tree read as git objects, without a checkout: nothing is followed or executed (CI)
export function scanRevision(root, rev, rules, reviewed) {
  const entries = listEntries(root, rev);
  const blobs = entries.filter((e) => e.mode !== "160000");
  const read = readObjects(root, blobs.map((e) => e.oid));
  const byOid = new Map(blobs.map((e, i) => [e, read[i]]));
  const contents = entries.map((e) => (e.mode === "160000" ? null : byOid.get(e)));
  return scanEntries(root, entries, contents, rules, reviewed);
}

// each commit message read from its own commit object, so no separator inside a message can hide text
export function scanCommits(root, range, rules) {
  const shas = git(["rev-list", range], root).toString("utf8").split("\n").filter(Boolean);
  const objects = readObjects(root, shas);
  const findings = [];
  shas.forEach((sha, i) => {
    const body = objects[i];
    const split = body.indexOf("\n\n");
    const message = split < 0 ? "" : body.subarray(split + 2).toString("utf8");
    for (const f of scanText(message, rules)) findings.push({ ...f, area: "commit messages", commit: sha });
  });
  return findings;
}

export function scanBranch(name, rules) {
  const findings = scanText(name, rules).map((f) => ({ ...f, area: "branch name" }));
  if (AGENT_BRANCH.test(name)) findings.push({ area: "branch name", line: 1, rule: "agent branch name", match: name });
  return findings;
}

// local diagnostics: one line per finding, with control characters escaped so a crafted path or
// branch name cannot add lines; --show adds the matched text
export function describe(f, show) {
  const quote = (s) => JSON.stringify(String(s));
  let where;
  if (f.area === "tree") where = f.part === "path" ? `path of ${quote(f.path)}` : `${quote(f.path)} line ${f.line}`;
  else if (f.area === "commit messages") where = `commit ${f.commit.slice(0, 12)} message line ${f.line}`;
  else where = "branch name";
  return `${where}: ${f.rule}${show ? " " + quote(f.match) : ""}`;
}

// public CI output: fixed text and counts only, never a path, a line, a match or which rule fired
export function summarise(findings) {
  const count = (area) => findings.filter((f) => f.area === area).length;
  return `public boundary: ${findings.length} finding(s) (tracked files ${count("tree")}, commit messages ${count("commit messages")}, branch name ${count("branch name")}). Run node scripts/check_public_boundary.mjs locally with the private patterns to see them.`;
}

function main(argv) {
  const args = { show: false, ci: false, commits: null, branch: null, patternsFile: null, requirePrivate: false, branchFromEvent: false, rev: null };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === "--show") args.show = true;
    else if (a === "--ci") args.ci = true;
    else if (a === "--commits") args.commits = argv[++i];
    else if (a === "--branch") args.branch = argv[++i];
    else if (a === "--patterns-file") args.patternsFile = argv[++i];
    else if (a === "--require-private") args.requirePrivate = true;
    else if (a === "--branch-from-event") args.branchFromEvent = true;
    else if (a === "--rev") args.rev = argv[++i];
    else {
      console.error("unknown argument");
      return 2;
    }
  }
  if (args.ci) args.show = false;
  const root = git(["rev-parse", "--show-toplevel"], process.cwd()).toString("utf8").trim();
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
    console.log("warning: PUBLIC_BOUNDARY_PATTERNS is not set; only the built-in patterns are checked");
  }
  const rules = [...BUILT_IN, ...privateRules];
  let reviewedText = "";
  try {
    reviewedText = args.rev
      ? git(["show", `${args.rev}:${REVIEWED_LIST}`], root).toString("utf8")
      : readFileSync(root + "/" + REVIEWED_LIST, "utf8");
  } catch {
    reviewedText = "";
  }
  const reviewed = readReviewed(reviewedText);
  let findings;
  try {
    findings = args.rev ? scanRevision(root, args.rev, rules, reviewed) : scanRepository(root, rules, reviewed);
    if (args.commits) findings.push(...scanCommits(root, args.commits, rules));
  } catch {
    console.error("public boundary: the repository could not be read");
    return 2;
  }
  if (args.branchFromEvent && process.env.GITHUB_EVENT_PATH) {
    // read inside the script, so the branch name never passes through a logged step environment
    const event = JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH, "utf8"));
    args.branch = event.pull_request?.head?.ref || null;
  }
  if (args.branch) findings.push(...scanBranch(args.branch, rules));
  if (findings.length) {
    if (args.ci) console.error(summarise(findings));
    else {
      for (const f of findings) console.log(describe(f, args.show));
      console.error(`public boundary: ${findings.length} finding(s); see AGENTS.md, Public Information Boundary`);
    }
    return 1;
  }
  console.log("public boundary: clean");
  return 0;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  process.exitCode = main(process.argv.slice(2));
}
