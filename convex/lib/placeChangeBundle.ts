// a release by the lead ends in a frozen export bundle (portal climb, l0-9).
// the bundle follows pow-export-bundle.v1 (docs/development/frozen-exports.md):
// every v1 member is written, empty, because a released change is not a task,
// and the released changes go in the optional member place_changes.jsonl,
// whose serials the manifest names in included_place_change_serials.
// `pow export verify` checks both. rows carry pseudonyms, never user ids,
// and no reviewer or lead note.
import { objectHash, withoutUndefined } from "./canonicalJson";
import { sha256 } from "./sha256";
import { shaFinal, shaInit, shaUpdate } from "./sha256Stream";

export const PLACE_CHANGE_BUNDLE_CONTRACT = "pow-export-bundle.v1" as const;
export const PLACE_CHANGES_FILE = "place_changes.jsonl" as const;

// the fifteen content members of a v1 bundle (convex/exports.ts, requiredBundleMembers)
const V1_MEMBERS = [
  "derived_state_events.jsonl",
  "derived_target_year_functions.jsonl",
  "derived_target_year_states.jsonl",
  "derived_year_locations.jsonl",
  "evidence_drafts.jsonl",
  "evidence_head_changes.jsonl",
  "evidence_versions.jsonl",
  "historical_claims.jsonl",
  "review_decisions.jsonl",
  "review_snapshots.jsonl",
  "site_evidence_wide.csv",
  "site_occupancies.jsonl",
  "task_acceptances.jsonl",
  "task_events.jsonl",
  "tasks.jsonl",
] as const;

export interface ReleasedChangeRow {
  change_serial: number;
  [key: string]: unknown;
}

export interface BundleFile {
  filename: string;
  content_type: string;
  text: string;
}

const utf8Length = (text: string): number => new TextEncoder().encode(text).length;

export function composePlaceChangeBundle(args: {
  bundleId: string;
  countryCode: string;
  createdAt: number;
  frozenAt: number;
  rows: ReleasedChangeRow[];
}): { manifest: Record<string, unknown>; manifestHash: string; files: BundleFile[] } {
  const rows = [...args.rows].sort((a, b) => a.change_serial - b.change_serial);
  const built = composePlaceChangeBundleFromText({ ...args, serials: rows.map((row) => row.change_serial), placeChangesText: rows.map((row) => JSON.stringify(row) + "\n").join("") });
  return { manifest: built.manifest, manifestHash: built.manifestHash, files: built.files };
}

// the same bundle from place_changes.jsonl's text, its rows already in serial
// order (a batch released in steps stages its rows a page at a time)
export function composePlaceChangeBundleFromText(args: {
  bundleId: string;
  countryCode: string;
  createdAt: number;
  frozenAt: number;
  serials: number[];
  placeChangesText: string;
  placeChangesSha?: string;
}): { manifest: Record<string, unknown>; manifestHash: string; files: BundleFile[]; frozenAt: number } {
  const built = composeBundleManifest({ ...args, placeChangesSha: args.placeChangesSha ?? sha256(args.placeChangesText), placeChangesBytes: utf8Length(args.placeChangesText) });
  const files = [...built.files, { filename: PLACE_CHANGES_FILE, content_type: "application/x-ndjson", text: args.placeChangesText }];
  files.sort((a, b) => (a.filename === "export_manifest.json" ? 1 : b.filename === "export_manifest.json" ? -1 : a.filename.localeCompare(b.filename)));
  return { ...built, files };
}

// the manifest and every file but place_changes.jsonl, from that file's
// hash and length: a batch released in steps writes that file a page at a
// time and hashes it as it goes (convex/lib/sha256Stream.ts)
export function composeBundleManifest(args: {
  bundleId: string;
  countryCode: string;
  createdAt: number;
  frozenAt: number;
  serials: number[];
  placeChangesSha: string;
  placeChangesBytes: number;
}): { manifest: Record<string, unknown>; manifestHash: string; files: BundleFile[]; frozenAt: number } {
  const texts: Record<string, string> = Object.fromEntries(V1_MEMBERS.map((name) => [name, ""]));
  const names = [...Object.keys(texts), PLACE_CHANGES_FILE].sort();
  const filesManifest = names.map((filename) => ({
    filename,
    content_type: filename.endsWith(".csv") ? "text/csv" : "application/x-ndjson",
    record_count: filename === PLACE_CHANGES_FILE ? args.serials.length : 0,
    field_count: filename === "site_evidence_wide.csv" ? 0 : undefined,
    field_list_mismatch_count: filename === "site_evidence_wide.csv" ? 0 : undefined,
    sha256: filename === PLACE_CHANGES_FILE ? args.placeChangesSha : sha256(texts[filename]!),
    byte_length: filename === PLACE_CHANGES_FILE ? args.placeChangesBytes : utf8Length(texts[filename]!),
  }));
  const fields = withoutUndefined({
    bundle_contract: PLACE_CHANGE_BUNDLE_CONTRACT,
    hash_contract: "pow-object.v1",
    export_batch_id: args.bundleId,
    country_code: args.countryCode,
    schema_version: "convex-task-layer.v0.1",
    export_format: "bundle",
    created_at: args.createdAt,
    frozen_at: args.frozenAt,
    included_task_ids: [],
    included_review_decision_ids: [],
    included_acceptance_ids: [],
    included_task_count: 0,
    included_evidence_count: 0,
    included_historical_claim_count: 0,
    included_review_decision_count: 0,
    evidence_version_hashes: [],
    review_snapshot_hashes: [],
    included_place_change_serials: args.serials,
    files: filesManifest,
  });
  const manifestHash = objectHash(fields);
  const manifest = { ...fields, manifest_hash: manifestHash };
  const files: BundleFile[] = V1_MEMBERS.map((filename) => ({ filename, content_type: filename.endsWith(".csv") ? "text/csv" : "application/x-ndjson", text: "" }));
  files.push({ filename: "export_manifest.json", content_type: "application/json", text: JSON.stringify(manifest, null, 2) + "\n" });
  return { manifest, manifestHash, files, frozenAt: args.frozenAt };
}

// verifies a reassembled bundle on read: export_manifest.json must parse,
// its canonical object hash must equal expectedManifestHash, and every
// member listed in manifest.files must exist with matching sha256 and UTF-8
// byte length (with no missing or unlisted members)
export function verifyPlaceChangeBundleFiles(files: readonly BundleFile[], expectedManifestHash: string): void {
  const byName = new Map<string, BundleFile>();
  for (const f of files) {
    if (byName.has(f.filename)) throw new Error(`Bundle integrity check failed: duplicate member ${f.filename}.`);
    byName.set(f.filename, f);
  }
  const manifestFile = byName.get("export_manifest.json");
  if (!manifestFile) throw new Error("Bundle integrity check failed: export_manifest.json is missing.");
  let manifest: Record<string, unknown>;
  try {
    manifest = JSON.parse(manifestFile.text) as Record<string, unknown>;
  } catch {
    throw new Error("Bundle integrity check failed: export_manifest.json is not valid JSON.");
  }
  if (!manifest || typeof manifest !== "object" || Array.isArray(manifest)) {
    throw new Error("Bundle integrity check failed: export_manifest.json is not an object.");
  }
  const { manifest_hash: recordedHash, ...withoutHash } = manifest;
  if (typeof recordedHash !== "string" || recordedHash !== expectedManifestHash) {
    throw new Error("Bundle integrity check failed: manifest_hash disagrees with the bundle record.");
  }
  if (objectHash(withoutHash) !== expectedManifestHash) {
    throw new Error("Bundle integrity check failed: export_manifest.json hash does not match manifest_hash.");
  }
  const entries = Array.isArray(manifest.files) ? manifest.files : null;
  if (!entries) throw new Error("Bundle integrity check failed: manifest files list is missing.");
  const expectedNames = new Set<string>(["export_manifest.json"]);
  for (const raw of entries) {
    const e = (raw ?? {}) as { filename?: unknown; sha256?: unknown; byte_length?: unknown };
    if (typeof e.filename !== "string" || typeof e.sha256 !== "string" || typeof e.byte_length !== "number") {
      throw new Error("Bundle integrity check failed: malformed manifest file entry.");
    }
    const member = byName.get(e.filename);
    if (!member) throw new Error(`Bundle integrity check failed: member ${e.filename} is missing.`);
    expectedNames.add(e.filename);
    // stream in 64 KiB slices (preserving UTF-16 surrogate pairs) so verifying
    // large bundles stays well within Convex's 64 MB isolate memory limit
    let state = shaInit();
    let i = 0;
    while (i < member.text.length) {
      let end = Math.min(member.text.length, i + 65536);
      if (end < member.text.length) {
        const code = member.text.charCodeAt(end - 1);
        if (code >= 0xd800 && code <= 0xdbff) end += 1;
      }
      state = shaUpdate(state, member.text.slice(i, end));
      i = end;
    }
    if (state.length !== e.byte_length) {
      throw new Error(`Bundle integrity check failed: ${e.filename} byte length disagrees with manifest.`);
    }
    if (shaFinal(state) !== e.sha256) {
      throw new Error(`Bundle integrity check failed: ${e.filename} sha256 disagrees with manifest.`);
    }
  }
  for (const name of byName.keys()) {
    if (!expectedNames.has(name)) {
      throw new Error(`Bundle integrity check failed: unlisted member ${name} present.`);
    }
  }
}
