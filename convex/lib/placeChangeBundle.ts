// a release by the lead ends in a frozen export bundle (portal climb, l0-9).
// the bundle follows pow-export-bundle.v1 (docs/development/frozen-exports.md):
// every v1 member is written, empty, because a released change is not a task,
// and the released changes go in the optional member place_changes.jsonl,
// whose serials the manifest names in included_place_change_serials.
// `pow export verify` checks both. rows carry pseudonyms, never user ids,
// and no reviewer or lead note.
import { objectHash, withoutUndefined } from "./canonicalJson";
import { sha256 } from "./sha256";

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
  const texts: Record<string, string> = Object.fromEntries(V1_MEMBERS.map((name) => [name, ""]));
  texts[PLACE_CHANGES_FILE] = rows.map((row) => JSON.stringify(row) + "\n").join("");
  const names = Object.keys(texts).sort();
  const filesManifest = names.map((filename) => ({
    filename,
    content_type: filename.endsWith(".csv") ? "text/csv" : "application/x-ndjson",
    record_count: filename === PLACE_CHANGES_FILE ? rows.length : 0,
    field_count: filename === "site_evidence_wide.csv" ? 0 : undefined,
    field_list_mismatch_count: filename === "site_evidence_wide.csv" ? 0 : undefined,
    sha256: sha256(texts[filename]),
    byte_length: utf8Length(texts[filename]),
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
    included_place_change_serials: rows.map((row) => row.change_serial),
    files: filesManifest,
  });
  const manifestHash = objectHash(fields);
  const manifest = { ...fields, manifest_hash: manifestHash };
  const files: BundleFile[] = names.map((filename) => ({ filename, content_type: filename.endsWith(".csv") ? "text/csv" : "application/x-ndjson", text: texts[filename] }));
  files.push({ filename: "export_manifest.json", content_type: "application/json", text: JSON.stringify(manifest, null, 2) + "\n" });
  return { manifest, manifestHash, files };
}
