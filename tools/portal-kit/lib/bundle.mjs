// a release's frozen bundle, materialised and verified: the files the
// backend stored are written under tools/portal-kit/out/bundles/ (git-ignored,
// never served) after each file's hash is checked against the manifest, and
// `pow export verify` reads the directory. pow runs from POW_BIN when set,
// or else through cargo from the repository
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { KIT_DIR, REPO } from "./backend.mjs";

export function materialiseBundle(bundle, root = join(KIT_DIR, "out", "bundles")) {
  if (!/^[A-Za-z0-9_.-]+$/.test(bundle.bundle_id)) throw new Error(`portal kit: unsafe bundle id ${bundle.bundle_id}`);
  const manifestFile = bundle.files.find((f) => f.filename === "export_manifest.json");
  if (!manifestFile) throw new Error("portal kit: the bundle has no manifest");
  const manifest = JSON.parse(manifestFile.text);
  const dir = join(root, bundle.bundle_id);
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  for (const file of bundle.files) {
    if (!/^[a-z0-9_]+\.(jsonl|csv|json)$/.test(file.filename)) throw new Error(`portal kit: unsafe file name ${file.filename}`);
    if (file.filename !== "export_manifest.json") {
      const entry = manifest.files.find((f) => f.filename === file.filename);
      const digest = createHash("sha256").update(file.text, "utf8").digest("hex");
      if (!entry || entry.sha256 !== digest) throw new Error(`portal kit: ${file.filename} does not match its manifest entry`);
    }
    writeFileSync(join(dir, file.filename), file.text, "utf8");
  }
  return { dir, manifest };
}

// runs `pow export verify <dir> --report json`; resolves the report, valid or not
export function powExportVerify(dir) {
  const [cmd, args] = process.env.POW_BIN
    ? [process.env.POW_BIN, ["export", "verify", dir, "--report", "json"]]
    : ["cargo", ["run", "-q", "-p", "pow-cli", "--", "export", "verify", dir, "--report", "json"]];
  let out;
  try {
    out = execFileSync(cmd, args, { cwd: REPO, encoding: "utf8", stdio: ["ignore", "pipe", "inherit"], maxBuffer: 16 * 1024 * 1024 });
  } catch (error) {
    out = error.stdout || "";
    if (!out.trim()) throw error;
  }
  return JSON.parse(out.trim().split("\n").pop());
}
