#!/usr/bin/env node
// public information boundary check.
//
// scans every tracked text file (contents and path), and optionally the blobs, paths and commit
// messages introduced in a range and a branch name, for private information that must not reach
// this public repository: absolute home paths, home-relative paths, cloud bucket URLs, email
// addresses outside the allow-list and private key headers.
//
// two uses:
//   public CI runs the committed built-in patterns only (--ci). It reads no secret, and its log
//   names where a finding is and which built-in rule fired, never the matched text.
//   maintainers run the same scan locally before pushing, adding the project-specific patterns
//   (machine names, private repository and bucket names, and the like) from a file kept outside
//   the repository, because a committed list would itself disclose them. The file is named by the
//   PUBLIC_BOUNDARY_PATTERNS_FILE environment variable or --patterns-file. node scripts/check_public_boundary.mjs --help
//   prints the usage.
//
// opaque files (binary blobs, Git LFS pointers, submodule links) cannot be checked by pattern. The
// scan lists those whose object id and path are not in scripts/public-boundary-reviewed-binaries.txt,
// for a person to review; the list is advisory and does not fail the check.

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

// opaque files (binary blobs, Git LFS pointers and submodule links) cannot be checked by pattern, so a
// person reviews each one and lists it here by object id and path; a new or changed one is printed for
// review (advisory: it does not fail the check)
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

const UTF8 = new TextDecoder("utf-8", { fatal: true });
const LFS_POINTER = /^version https:\/\/git-lfs\.github\.com\/spec\/v1\r?\n/;

// what a blob is, conservatively: text only if it decodes as UTF-8 and holds no NUL byte. A Git LFS
// pointer is text, but its payload lives outside git and is not scanned, so it goes to review too.
// null content is a submodule link.
export function classify(buf) {
  if (buf === null) return "submodule link";
  if (buf.includes(0)) return "binary";
  let text;
  try {
    text = UTF8.decode(buf);
  } catch {
    return "binary"; // not UTF-8: an unrecognised format, for review
  }
  return LFS_POINTER.test(text) ? "Git LFS pointer" : "text";
}

// scan entries {oid, path, mode} with their contents; returns pattern findings, and opaque entries
// not on the review list as advisory review items
function scanEntries(entries, contents, rules, reviewed, area) {
  const findings = [];
  const review = [];
  entries.forEach((entry, index) => {
    const file = index + 1;
    if (!entry.skipPath) {
      for (const f of scanText(entry.path, rules, entry.path)) findings.push({ ...f, area, file, part: "path", path: entry.path, oid: entry.oid });
    }
    if (entry.skipContent) return;
    const buf = contents[index];
    const kind = classify(buf);
    if (kind !== "text" && !reviewed.has(entry.oid + " " + entry.path)) review.push({ area, file, kind, oid: entry.oid, path: entry.path });
    // binary bytes are not pattern-matched (random bytes would raise false matches); an LFS pointer's own text is
    if (kind === "text" || kind === "Git LFS pointer") {
      for (const f of scanText(buf.toString("utf8"), rules, entry.path)) findings.push({ ...f, area, file, part: "content", path: entry.path, oid: entry.oid });
    }
  });
  return { findings, review };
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
    if (buf && classify(buf) !== "text") entry.oid = git(["hash-object", "--stdin"], root, buf).toString("utf8").trim();
  });
  // the range scan skips these paths; their contents were read from the working tree, which may differ
  // from any committed blob, so no blob counts as scanned
  return { ...scanEntries(entries, contents, rules, reviewed, "tree"), entries: entries.map((e) => ({ path: e.path, oid: null })) };
}

// a commit's tree read as git objects, without a checkout: nothing is followed or executed (CI)
export function scanRevision(root, rev, rules, reviewed) {
  const entries = listEntries(root, rev);
  const blobs = entries.filter((e) => e.mode !== "160000");
  const read = readObjects(root, blobs.map((e) => e.oid));
  const byEntry = new Map(blobs.map((e, i) => [e, read[i]]));
  const contents = entries.map((e) => (e.mode === "160000" ? null : byEntry.get(e)));
  return { ...scanEntries(entries, contents, rules, reviewed, "tree"), entries };
}

// the key under which a blob's content scan is shared: the object id, and whether its path exempts
// email addresses, since that is the only way a path changes what a content scan finds
const contentKey = (oid, path) => String(oid) + (EMAIL_EXEMPT_PATHS.some((re) => re.test(path)) ? " exempt" : "");

// every path and blob introduced by a commit in the range, read from each commit's diff against its
// parents (merges included), so a file added and removed again within the range is still checked.
// Paths already in the scanned tree, blobs already scanned, and blobs that were in git before the
// range are skipped; each remaining path and object is scanned once.
export function scanRange(root, range, rules, reviewed, scanned = []) {
  const raw = git(["log", "-m", "--no-renames", "--raw", "-z", "--no-abbrev", "--format=", "--diff-filter=d", range], root);
  const tokens = raw.toString("utf8").split("\0");
  const changes = [];
  for (let i = 0; i < tokens.length; i += 1) {
    const m = /^\n*:(\d{6}) (\d{6}) ([0-9a-f]{40,64}) ([0-9a-f]{40,64}) [A-Z]\d*$/.exec(tokens[i]);
    if (!m) continue;
    changes.push({ mode: m[2], oid: m[4], path: tokens[i + 1] });
    i += 1;
  }
  const introduced = new Set(git(["rev-list", "--objects", "--no-object-names", range], root).toString("utf8").split("\n"));
  const seenPaths = new Set(scanned.map((e) => e.path));
  const seenContent = new Set(scanned.map((e) => contentKey(e.oid, e.path)));
  const entries = [];
  for (const c of changes) {
    const skipPath = seenPaths.has(c.path);
    seenPaths.add(c.path);
    const key = contentKey(c.oid, c.path);
    const skipContent = seenContent.has(key) || (c.mode !== "160000" && !introduced.has(c.oid));
    seenContent.add(key);
    if (!skipPath || !skipContent) entries.push({ ...c, skipPath, skipContent });
  }
  const toRead = entries.filter((e) => !e.skipContent && e.mode !== "160000");
  const read = readObjects(root, toRead.map((e) => e.oid));
  const byEntry = new Map(toRead.map((e, i) => [e, read[i]]));
  const contents = entries.map((e) => (e.mode === "160000" ? null : byEntry.get(e) ?? Buffer.alloc(0)));
  return scanEntries(entries, contents, rules, reviewed, "range");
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

// one line per finding, with control characters escaped so a crafted path or branch name cannot add
// lines. The matched text is shown only with --show, never in CI. A path that itself matched is named
// by its position (tree) or object id (range) where hidden is set, so CI does not print it.
export function describe(f, { show = false, hidden = new Set() } = {}) {
  const quote = (s) => JSON.stringify(String(s));
  const name = (x) => {
    if (!hidden.has(x.path)) return quote(x.path);
    return x.area === "tree" ? "tracked file #" + x.file : "object " + x.oid;
  };
  let where;
  if (f.area === "tree" || f.area === "range") {
    const prefix = f.area === "range" ? "introduced in the range, " : "";
    where = prefix + (f.part === "path" ? "path of " + name(f) : name(f) + " line " + f.line);
  } else if (f.area === "commit messages") where = "commit " + f.commit.slice(0, 12) + " message line " + f.line;
  else where = "branch name";
  return where + ": " + f.rule + (show ? " " + quote(f.match) : "");
}

export function describeReview(r, hidden = new Set()) {
  const where = hidden.has(r.path) ? (r.area === "tree" ? "tracked file #" + r.file : "an object introduced in the range") : JSON.stringify(r.path);
  return "  " + r.oid + " " + where + " (" + r.kind + (r.area === "range" ? ", introduced in the range" : "") + ")";
}

export const USAGE = `usage: node scripts/check_public_boundary.mjs [options]

Scans the tracked files of the repository in the current directory for private information.
Exit status: 0 clean, 1 findings, 2 the scan could not run.

  --patterns-file <file>   add project-specific patterns from <file>, one regular expression per
                           line (blank lines and lines starting with # are skipped; a leading (?i)
                           makes a pattern case-insensitive). PUBLIC_BOUNDARY_PATTERNS_FILE names
                           the same file through the environment. Keep the file outside the
                           repository: a committed list would disclose what it protects.
  --require-private        fail when no project-specific pattern is loaded (for a pre-push hook)
  --show                   print the matched text (local use only)
  --rev <commit>           scan that commit's tree as git objects instead of the working tree
  --commits <range>        also scan the commit messages, paths and blobs introduced in <range>
  --branch <name>          also check a branch name
  --branch-from-event      read the pull request's branch name from GITHUB_EVENT_PATH (CI)
  --reviewed-list <file>   read the opaque-file review list from <file> instead of the scanned tree
  --ci                     public CI: built-in patterns only (project-specific patterns are refused),
                           and the log never shows a matched text or a path that matched
  --help                   print this text

Before pushing, a maintainer can run, for example:
  PUBLIC_BOUNDARY_PATTERNS_FILE=/path/to/patterns.txt \
    node scripts/check_public_boundary.mjs --require-private --commits origin/main..HEAD --branch "$(git branch --show-current)"

Opaque files (binary blobs, Git LFS pointers, submodule links) that are not listed by object id and
path in scripts/public-boundary-reviewed-binaries.txt are printed for review. The list is advisory:
it does not change the exit status.
`;

function main(argv) {
  const args = { show: false, ci: false, commits: null, branch: null, patternsFile: null, requirePrivate: false, branchFromEvent: false, rev: null, reviewedList: null };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === "--help" || a === "-h") {
      console.log(USAGE);
      return 0;
    } else if (a === "--show") args.show = true;
    else if (a === "--ci") args.ci = true;
    else if (a === "--commits") args.commits = argv[++i];
    else if (a === "--branch") args.branch = argv[++i];
    else if (a === "--patterns-file") args.patternsFile = argv[++i];
    else if (a === "--require-private") args.requirePrivate = true;
    else if (a === "--branch-from-event") args.branchFromEvent = true;
    else if (a === "--rev") args.rev = argv[++i];
    else if (a === "--reviewed-list") args.reviewedList = argv[++i];
    else {
      console.error("unknown argument; see --help");
      return 2;
    }
  }
  const patternsFile = args.patternsFile || process.env.PUBLIC_BOUNDARY_PATTERNS_FILE || null;
  if (args.ci && (patternsFile || args.requirePrivate)) {
    console.error("--ci runs the built-in patterns only; project-specific patterns belong to the local scan");
    return 2;
  }
  if (args.ci) args.show = false;
  const root = git(["rev-parse", "--show-toplevel"], process.cwd()).toString("utf8").trim();
  let privateRules = [];
  if (patternsFile) {
    let raw;
    try {
      raw = readFileSync(patternsFile, "utf8");
    } catch {
      console.error("the patterns file could not be read");
      return 2;
    }
    try {
      privateRules = parsePatterns(raw);
    } catch {
      // the message would quote the pattern, which is private
      console.error("a project-specific pattern is not a valid regular expression");
      return 2;
    }
  }
  if (!privateRules.length) {
    if (args.requirePrivate) {
      console.error("no project-specific patterns loaded: set PUBLIC_BOUNDARY_PATTERNS_FILE or pass --patterns-file (--require-private)");
      return 2;
    }
    if (!args.ci) console.log("note: only the built-in patterns are checked; see --help for the project-specific patterns");
  }
  const rules = [...BUILT_IN, ...privateRules];
  let reviewedText = "";
  try {
    reviewedText = args.reviewedList
      ? readFileSync(args.reviewedList, "utf8")
      : args.rev
        ? git(["show", args.rev + ":" + REVIEWED_LIST], root).toString("utf8")
        : readFileSync(root + "/" + REVIEWED_LIST, "utf8");
  } catch {
    reviewedText = "";
  }
  const reviewed = readReviewed(reviewedText);
  let findings;
  let review;
  try {
    const tip = args.rev ? scanRevision(root, args.rev, rules, reviewed) : scanRepository(root, rules, reviewed);
    findings = tip.findings;
    review = tip.review;
    if (args.commits) {
      findings.push(...scanCommits(root, args.commits, rules));
      const range = scanRange(root, args.commits, rules, reviewed, tip.entries);
      findings.push(...range.findings);
      review.push(...range.review);
    }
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
  // in CI, a path that itself matched is never printed, in a finding or in the review list
  const hidden = args.ci ? new Set(findings.filter((f) => f.part === "path").map((f) => f.path)) : new Set();
  if (review.length) {
    console.log("review (advisory): " + review.length + " opaque file(s) not in " + REVIEWED_LIST + "; check each for visible content and metadata, then list it there:");
    for (const r of review) console.log(describeReview(r, hidden));
  }
  if (findings.length) {
    for (const f of findings) console.log(describe(f, { show: args.show, hidden }));
    console.error("public boundary: " + findings.length + " finding(s); see docs/people/README.md");
    return 1;
  }
  console.log("public boundary: clean");
  return 0;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  process.exitCode = main(process.argv.slice(2));
}
